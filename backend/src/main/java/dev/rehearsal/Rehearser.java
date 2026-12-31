package dev.rehearsal;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Properties;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import org.postgresql.PGConnection;
import org.springframework.stereotype.Component;
import org.testcontainers.postgresql.PostgreSQLContainer;

import dev.rehearsal.Report.Lock;
import dev.rehearsal.Report.Outcome;
import dev.rehearsal.Report.Span;
import dev.rehearsal.Report.Stats;
import dev.rehearsal.Report.Step;
import dev.rehearsal.Report.Verdict;

/** Runs a change against a throwaway PostgreSQL while requests keep arriving, and reports who got stuck. */
@Component
class Rehearser {

	private static final int CONNECTIONS = 20;
	private static final long BEFORE_MS = 2000;
	private static final long AFTER_MS = 2000;

	private final Duration timeLimit;
	private final long byteLimit;

	Rehearser() {
		this(Duration.ofMinutes(5), 5L << 30);
	}

	Rehearser(Duration timeLimit, long byteLimit) {
		this.timeLimit = timeLimit;
		this.byteLimit = byteLimit;
	}

	Report rehearse(Plan plan, Progress progress) {
		return rehearse(plan, true, progress);
	}

	/** @param compare fill in the report's outcome as well, which takes filling the tables and making the change once more */
	Report rehearse(Plan plan, boolean compare, Progress progress) {
		List<String> requests = Sql.split(Sql.fill(plan.requests(), "rows", plan.rows()));
		if (requests.isEmpty()) {
			throw new RehearsalException("Add at least one request to send while the change runs.");
		}
		// The database's port is reachable from this machine, so its password must not be guessable.
		String password = UUID.randomUUID().toString();
		AtomicReference<String> stopped = new AtomicReference<>();
		// Closing the guard waits for it. Never interrupt it: that can leave it stuck halfway through stopping the database.
		try (PostgreSQLContainer database = database(password); ScheduledExecutorService guard = Executors
				.newSingleThreadScheduledExecutor(Thread.ofPlatform().daemon().factory())) {
			progress.phase(Phase.STARTING);
			database.start();
			try (Connection admin = connect(database, "postgres", password)) {
				run(admin, "create role app login password '" + password + "'");
				run(admin, "alter database app owner to app");
				guardAgainstRunaways(guard, database, password, stopped);
				Report report = rehearse(plan, requests, database, admin, password, progress);
				if (!compare) {
					return report;
				}
				progress.phase(Phase.CHECKING);
				return report.with(outcome(plan, database, admin, password));
			}
		}
		catch (SQLException ex) {
			throw new RehearsalException(
					stopped.get() != null ? stopped.get() : "The database stopped unexpectedly: " + Sql.message(ex));
		}
		catch (RehearsalException ex) {
			throw stopped.get() != null ? new RehearsalException(stopped.get()) : ex;
		}
		catch (InterruptedException ex) {
			Thread.currentThread().interrupt();
			throw new RehearsalException("The rehearsal was interrupted.");
		}
	}

	private Report rehearse(Plan plan, List<String> requests, PostgreSQLContainer database, Connection admin,
			String password, Progress progress) throws SQLException, InterruptedException {
		List<Connection> pool = new ArrayList<>();
		try (Connection migration = connect(database, "app", password);
				Connection slow = connect(database, "app", password)) {
			progress.phase(Phase.FILLING);
			try {
				for (String sql : Sql.split(Sql.fill(plan.setup(), "rows", plan.rows()))) {
					run(migration, sql);
				}
				run(migration, "vacuum analyze");
			}
			catch (SQLException ex) {
				throw new RehearsalException("The setup SQL failed: " + Sql.message(ex));
			}
			run(migration, "discard all"); // the change starts with a clean session

			for (int i = 0; i < CONNECTIONS; i++) {
				pool.add(connect(database, "app", password));
			}
			try (Traffic traffic = new Traffic(pool, requests, plan.rows(), plan.requestsPerSecond());
					Follower follower = new Follower(traffic, progress)) {
				progress.phase(Phase.WARMING_UP);
				Thread.sleep(BEFORE_MS);
				if (traffic.firstError() != null) {
					throw new RehearsalException("A request failed before the change even started: " + traffic.firstError());
				}

				int slowPid = slow.unwrap(PGConnection.class).getBackendPID();
				long slowStart = traffic.now();
				CompletableFuture<Long> slowQuery = plan.slowQuery().isBlank() ? null
						: startSlowQuery(plan, slow, traffic, admin, slowPid);
				if (slowQuery != null) {
					progress.moment(Moment.slowQuery(slowStart, null));
					slowQuery.thenAccept(end -> progress.moment(Moment.slowQuery(slowStart, end)));
				}

				LockWatcher watcher = new LockWatcher(admin, migration.unwrap(PGConnection.class).getBackendPID(), slowPid,
						lock -> progress.moment(Moment.lock(lock)));
				progress.phase(Phase.CHANGING);
				List<Step> steps = new ArrayList<>();
				long start = traffic.now();
				progress.moment(Moment.migration(start, null));
				String error = migrate(plan, migration, steps);
				long end = traffic.now();
				progress.moment(Moment.migration(start, end));
				progress.phase(Phase.SETTLING);
				Thread.sleep(AFTER_MS);
				traffic.finish();
				watcher.finish();

				long finish = traffic.now();
				Span slowSpan = slowQuery == null ? null : new Span(slowStart, slowQuery.getNow(finish));
				Stats before = traffic.stats(0, slowStart);
				Stats during = traffic.stats(slowStart, Long.MAX_VALUE);
				Verdict verdict = verdict(error, during, watcher.mostBlocked());
				return new Report(verdict,
						summary(verdict, error, traffic.firstError(), during, watcher.waitedMs(), watcher.locks()), error,
						traffic.firstError(), end - start, watcher.waitedMs(), watcher.mostBlocked(), steps, watcher.locks(),
						before, during, traffic.timeline(), new Span(start, end), slowSpan,
						error == null ? Schema.describe(admin) : null, null);
			}
		}
		catch (CompletionException ex) {
			throw new RehearsalException("The slow query failed: " + ex.getCause().getMessage());
		}
		finally {
			for (Connection connection : pool) {
				connection.close();
			}
		}
	}

	/**
	 * What the change does to the tables when nobody else is around. The live run cannot tell: its requests change rows too,
	 * and a change that gives up behind a lock says nothing about what it was meant to do.
	 */
	private static Outcome outcome(Plan plan, PostgreSQLContainer database, Connection admin, String password) {
		try {
			run(admin, "create database quiet owner app");
			try (Connection quiet = connect(database, "quiet", "app", password)) {
				run(quiet, "select setseed(0)"); // so that setups with random() fill in the same values every time
				for (String sql : Sql.split(Sql.fill(plan.setup(), "rows", plan.rows()))) {
					run(quiet, sql);
				}
				run(quiet, "discard all");
				return migrate(plan, quiet, new ArrayList<>()) != null ? null
						: new Outcome(Schema.describe(quiet), Schema.describeData(quiet));
			}
		}
		catch (SQLException ex) {
			return null; // the live run is still worth showing
		}
	}

	/** Returns once the query holds its locks. The future gives the time its transaction ended. */
	private static CompletableFuture<Long> startSlowQuery(Plan plan, Connection connection, Traffic traffic,
			Connection admin, int pid) throws SQLException, InterruptedException {
		CompletableFuture<Long> done = new CompletableFuture<>();
		Thread.ofPlatform().daemon().start(() -> {
			try {
				connection.setAutoCommit(false);
				for (String sql : Sql.split(Sql.fill(plan.slowQuery(), "rows", plan.rows()))) {
					run(connection, sql);
				}
				run(connection, "select pg_sleep(" + plan.slowSeconds() + ")");
				connection.commit();
				done.complete(traffic.now());
			}
			catch (SQLException ex) {
				done.completeExceptionally(new RehearsalException(Sql.message(ex)));
			}
			catch (RuntimeException ex) {
				done.completeExceptionally(ex);
			}
		});
		for (int i = 0; i < 50 && !done.isDone(); i++) {
			Thread.sleep(20);
			try (Statement statement = admin.createStatement(); ResultSet row = statement.executeQuery(
					"select exists (select from pg_locks where locktype = 'relation' and granted and pid = " + pid + ")")) {
				row.next();
				if (row.getBoolean(1)) {
					break;
				}
			}
		}
		return done;
	}

	/** Returns the error that stopped the change, or null. */
	private static String migrate(Plan plan, Connection connection, List<Step> steps) {
		try {
			connection.setAutoCommit(!plan.inTransaction());
			for (String sql : Sql.split(Sql.fill(plan.migration(), "rows", plan.rows()))) {
				long start = System.nanoTime();
				try {
					run(connection, sql);
				}
				finally {
					steps.add(new Step(sql, (System.nanoTime() - start) / 1_000_000));
				}
			}
			if (plan.inTransaction()) {
				connection.commit();
			}
			return null;
		}
		catch (SQLException ex) {
			try {
				// Also ends a transaction that the change opened itself and never closed.
				connection.setAutoCommit(true);
				run(connection, "rollback");
			}
			catch (SQLException ignored) {
				// The connection is gone, and its locks with it.
			}
			return Sql.message(ex);
		}
	}

	private static Verdict verdict(String error, Stats during, int mostBlocked) {
		if (error != null) {
			return Verdict.FAILED;
		}
		if (during.failed() > 0) {
			return Verdict.BREAKS;
		}
		if (during.slow() > 0) {
			return mostBlocked > 0 ? Verdict.BLOCKS : Verdict.SLOWS;
		}
		return Verdict.SAFE;
	}

	private static String summary(Verdict verdict, String error, String requestError, Stats during, long waitedMs,
			List<Lock> locks) {
		List<String> parts = new ArrayList<>();
		if (error != null) {
			parts.add("PostgreSQL stopped the change: " + error + ".");
		}
		if (during.failed() > 0) {
			parts.add("%,d of %,d requests returned an error, starting with: %s."
				.formatted(during.failed(), during.requests(), requestError));
		}
		if (during.slow() > 0) {
			parts.add("%,d of %,d requests waited half a second or longer. The longest took %s."
				.formatted(during.slow(), during.requests(), seconds(during.worstMs())));
		}
		else if (verdict == Verdict.SAFE || error != null) {
			parts.add("No request waited half a second. The longest took %s.".formatted(seconds(during.worstMs())));
			if (!locks.isEmpty()) {
				parts.add("The change did hold a lock on %s%s for %s. That can take longer on a bigger table, so try your real size."
					.formatted(locks.getFirst().onlyRows() ? "rows of " : "", locks.getFirst().table(), seconds(locks.getFirst().heldMs())));
			}
		}
		if (during.slow() > 0 && waitedMs >= Traffic.SLOW_MS) {
			parts.add("The change had to wait %s for another transaction to finish, and new requests queued up behind it."
				.formatted(seconds(waitedMs)));
		}
		if (during.slow() > 0 && !locks.isEmpty() && locks.getFirst().heldMs() >= Traffic.SLOW_MS) {
			Lock lock = locks.getFirst();
			parts.add(lock.onlyRows()
					? "The change kept rows of %s locked for %s, and nobody else could change those in that time.".formatted(lock.table(),
							seconds(lock.heldMs()))
					: "The change held a lock on %s for %s, and nobody could %s the table in that time.".formatted(lock.table(),
							seconds(lock.heldMs()), lock.blocksReads() ? "read or write" : "write to"));
		}
		if (verdict == Verdict.SLOWS) {
			parts.add("No lock was involved: the change was keeping the database busy.");
		}
		return String.join(" ", parts);
	}

	static String seconds(long ms) {
		return ms < 1000 ? ms + " ms" : "%.1f s".formatted(ms / 1000.0);
	}

	private static PostgreSQLContainer database(String password) {
		return new PostgreSQLContainer("postgres:18-alpine").withDatabaseName("app")
			.withUsername("postgres")
			.withPassword(password)
			// Testcontainers turns fsync off by default, which would make every write look faster than it is.
			.withCommand("postgres", "-c", "max_connections=40", "-c", "shared_buffers=256MB", "-c", "max_wal_size=2GB",
					"-c", "temp_file_limit=2GB")
			.withSharedMemorySize(256L << 20)
			.withCreateContainerCmdModifier(command -> command.getHostConfig()
				.withMemory(1536L << 20)
				.withNanoCPUs(2_000_000_000L)
				.withPidsLimit(200L)
				.withSecurityOpts(List.of("no-new-privileges")));
	}

	/** The SQL is not ours: it may loop forever or fill the disk. Stopping the container ends everything at once. */
	private void guardAgainstRunaways(ScheduledExecutorService guard, PostgreSQLContainer database,
			String password, AtomicReference<String> stopped) throws SQLException {
		Connection connection = connect(database, "postgres", password);
		long deadline = System.nanoTime() + timeLimit.toNanos();
		guard.scheduleWithFixedDelay(() -> {
			String reason = null;
			if (System.nanoTime() > deadline) {
				reason = "Stopped: the rehearsal took longer than " + timeLimit.toSeconds() + " seconds.";
			}
			else {
				try (Statement statement = connection.createStatement();
						ResultSet row = statement.executeQuery("select sum(pg_database_size(oid)) from pg_database")) {
					row.next();
					if (row.getLong(1) > byteLimit) {
						reason = "Stopped: the database grew past " + (byteLimit >> 20) + " MB.";
					}
				}
				catch (SQLException ex) {
					return; // the main thread sees a broken database for itself
				}
			}
			if (reason != null && stopped.compareAndSet(null, reason)) {
				database.stop();
			}
		}, 1, 1, TimeUnit.SECONDS);
	}

	private static Connection connect(PostgreSQLContainer database, String user, String password) throws SQLException {
		return connect(database, "app", user, password);
	}

	private static Connection connect(PostgreSQLContainer database, String name, String user, String password)
			throws SQLException {
		Properties properties = new Properties();
		properties.setProperty("user", user);
		properties.setProperty("password", password);
		return DriverManager.getConnection("jdbc:postgresql://%s:%d/%s".formatted(database.getHost(),
				database.getMappedPort(PostgreSQLContainer.POSTGRESQL_PORT), name), properties);
	}

	private static void run(Connection connection, String sql) throws SQLException {
		try (Statement statement = connection.createStatement()) {
			statement.setEscapeProcessing(false);
			statement.execute(sql);
		}
	}
}
