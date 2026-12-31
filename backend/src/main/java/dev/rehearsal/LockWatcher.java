package dev.rehearsal;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

import dev.rehearsal.Report.Lock;

/** Looks every 25 ms at which locks the change holds and who is stuck. Locks held for less than that can be missed. */
class LockWatcher {

	private static final long EVERY_MS = 25;

	/** The lock modes that stop ordinary reads or writes. */
	private static final Map<String, String> MODES = Map.of("AccessExclusiveLock", "ACCESS EXCLUSIVE", "ExclusiveLock",
			"EXCLUSIVE", "ShareRowExclusiveLock", "SHARE ROW EXCLUSIVE", "ShareLock", "SHARE");

	private record Key(String table, String mode) {
	}

	private final Thread thread;
	private final Map<Key, Double> held = new LinkedHashMap<>();
	private double waitedMs;
	private int mostBlocked;
	private SQLException error;
	private volatile boolean stopped;

	/** @param changes is told whenever the change starts or stops waiting for others, or keeping them out */
	LockWatcher(Connection connection, int migrationPid, int slowQueryPid, Consumer<Moment.Lock> changes) {
		thread = Thread.ofPlatform().daemon().start(() -> run(connection, migrationPid, slowQueryPid, changes));
	}

	private void run(Connection connection, int migrationPid, int slowQueryPid, Consumer<Moment.Lock> changes) {
		try (PreparedStatement sessions = connection.prepareStatement("""
				select coalesce(bool_or(pid = ?), false), count(*) filter (where pid not in (?, ?))
				from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'""");
				PreparedStatement locks = connection.prepareStatement("""
						select distinct c.relname, l.mode from pg_locks l
						join pg_class c on c.oid = l.relation join pg_namespace n on n.oid = c.relnamespace
						where l.pid = ? and l.granted and c.relkind in ('r', 'p', 'm') and n.nspname !~ '^pg_'""")) {
			sessions.setInt(1, migrationPid);
			sessions.setInt(2, migrationPid);
			sessions.setInt(3, slowQueryPid);
			locks.setInt(1, migrationPid);
			long last = System.nanoTime();
			Moment.Lock told = Moment.Lock.NONE;
			while (!stopped) {
				Thread.sleep(EVERY_MS);
				long now = System.nanoTime();
				double elapsed = (now - last) / 1e6;
				last = now;
				Moment.Lock state = Moment.Lock.NONE;
				boolean waiting;
				try (ResultSet row = sessions.executeQuery()) {
					row.next();
					waiting = row.getBoolean(1);
					waitedMs += waiting ? elapsed : 0;
					mostBlocked = Math.max(mostBlocked, row.getInt(2));
				}
				try (ResultSet row = locks.executeQuery()) {
					while (row.next()) {
						if (MODES.containsKey(row.getString(2))) {
							held.merge(new Key(row.getString(1), row.getString(2)), elapsed, Double::sum);
							state = Moment.Lock.HOLDING;
						}
					}
				}
				state = waiting ? Moment.Lock.WAITING : state;
				if (state != told) {
					changes.accept(state);
					told = state;
				}
			}
		}
		catch (SQLException ex) {
			error = ex;
		}
		catch (InterruptedException ex) {
			Thread.currentThread().interrupt();
		}
	}

	/** Call before reading any results. */
	void finish() throws InterruptedException, SQLException {
		stopped = true;
		thread.join();
		if (error != null) {
			throw error;
		}
	}

	long waitedMs() {
		return Math.round(waitedMs);
	}

	int mostBlocked() {
		return mostBlocked;
	}

	List<Lock> locks() {
		return held.entrySet().stream()
			.map(e -> new Lock(e.getKey().table, MODES.get(e.getKey().mode), e.getKey().mode.equals("AccessExclusiveLock"),
					Math.round(e.getValue())))
			.sorted(Comparator.comparingLong(Lock::heldMs).reversed())
			.toList();
	}
}
