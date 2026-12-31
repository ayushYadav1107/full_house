package dev.rehearsal;

import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.atomic.AtomicLong;

import dev.rehearsal.Report.Point;
import dev.rehearsal.Report.Stats;

/**
 * Sends requests at a steady rate over a fixed set of connections, like a web application with a connection pool.
 * <p>
 * Requests have a planned arrival time and are timed from it, not from when a connection was free. Users keep
 * arriving while the database is stuck, and their wait counts.
 */
class Traffic implements AutoCloseable {

	/** A wait this long is one a user notices. */
	static final long SLOW_MS = 500;

	record Request(long at, long ms, boolean failed) {
	}

	private final List<String> statements;
	private final int rows;
	private final double nanosPerRequest;
	private final long start = System.nanoTime();
	private final AtomicLong next = new AtomicLong();
	private final List<Request> done = Collections.synchronizedList(new ArrayList<>());
	private final List<Thread> threads = new ArrayList<>();
	private volatile long stopAt = Long.MAX_VALUE;
	private volatile String firstError;

	Traffic(List<Connection> connections, List<String> statements, int rows, int requestsPerSecond) {
		this.statements = statements;
		this.rows = rows;
		this.nanosPerRequest = 1e9 / requestsPerSecond;
		connections.forEach(connection -> threads.add(Thread.ofPlatform().daemon().start(() -> run(connection))));
	}

	/** Milliseconds since the first request. */
	long now() {
		return (System.nanoTime() - start) / 1_000_000;
	}

	private long due(long number) {
		return (long) (number * nanosPerRequest);
	}

	/** When a request arrives, or arrived, counting both requests and milliseconds from the first one. */
	long arrivalOf(long number) {
		return due(number) / 1_000_000;
	}

	/** How many requests have arrived by then, answered or not. */
	int arrivedBy(long ms) {
		long until = Math.min(ms * 1_000_000 + 1, stopAt); // one that is due at this very moment counts
		int number = (int) (until / nanosPerRequest);
		while (due(number) < until) {
			number++;
		}
		while (number > 0 && due(number - 1) >= until) {
			number--;
		}
		return number;
	}

	/** Requests that were answered after the first so many answers. */
	List<Request> answeredSince(int count) {
		synchronized (done) {
			return List.copyOf(done.subList(count, done.size()));
		}
	}

	/** Whether no more requests will arrive. */
	boolean closed() {
		return stopAt != Long.MAX_VALUE;
	}

	private void run(Connection connection) {
		while (true) {
			long number = next.getAndIncrement();
			long due = due(number);
			try {
				long early = due - (System.nanoTime() - start);
				if (early > 0) {
					Thread.sleep(early / 1_000_000, (int) (early % 1_000_000));
				}
			}
			catch (InterruptedException ex) {
				return;
			}
			if (due >= stopAt) {
				return;
			}
			String sql = Sql.fill(statements.get((int) (number % statements.size())), "id",
					ThreadLocalRandom.current().nextLong(1, rows + 1L));
			boolean failed = false;
			try (Statement statement = connection.createStatement()) {
				statement.execute(sql);
			}
			catch (SQLException ex) {
				failed = true;
				if (firstError == null) {
					firstError = Sql.message(ex);
				}
			}
			done.add(new Request(due / 1_000_000, (System.nanoTime() - start - due) / 1_000_000, failed));
		}
	}

	/** Stops new arrivals, then waits until everyone who already arrived has been served. */
	void finish() throws InterruptedException {
		stopAt = System.nanoTime() - start;
		for (Thread thread : threads) {
			thread.join();
		}
	}

	/** Stops at once, leaving anyone still waiting unserved. */
	@Override
	public void close() {
		stopAt = 0;
	}

	String firstError() {
		return firstError;
	}

	Stats stats(long from, long to) {
		List<Request> some = done.stream().filter(r -> r.at >= from && r.at < to).toList();
		long[] ms = some.stream().mapToLong(Request::ms).sorted().toArray();
		return new Stats(ms.length, (int) Arrays.stream(ms).filter(m -> m >= SLOW_MS).count(),
				(int) some.stream().filter(Request::failed).count(),
				ms.length == 0 ? 0 : ms[(int) Math.ceil(ms.length * 0.99) - 1], ms.length == 0 ? 0 : ms[ms.length - 1]);
	}

	/** At most 300 points, each covering at least 100 ms. */
	List<Point> timeline() {
		long end = done.stream().mapToLong(Request::at).max().orElse(0) + 1;
		int width = (int) Math.max(100, Math.ceilDiv(end, 300));
		int[][] counts = new int[(int) Math.ceilDiv(end, width)][3];
		long[] worst = new long[counts.length];
		int[] waiting = new int[counts.length];
		for (Request r : done) {
			int i = (int) (r.at / width);
			counts[i][0]++;
			counts[i][1] += r.ms >= SLOW_MS ? 1 : 0;
			counts[i][2] += r.failed ? 1 : 0;
			worst[i] = Math.max(worst[i], r.ms);
			for (int later = i + 1; later < waiting.length && (long) later * width < r.at + r.ms; later++) {
				waiting[later]++;
			}
		}
		List<Point> points = new ArrayList<>();
		for (int i = 0; i < counts.length; i++) {
			points.add(new Point((long) i * width, counts[i][0], counts[i][1], counts[i][2], worst[i], waiting[i]));
		}
		return points;
	}
}
