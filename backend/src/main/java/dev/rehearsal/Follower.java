package dev.rehearsal;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import dev.rehearsal.Moment.Group;

/** Follows the requests while they are being sent, and tells what is new five times a second. It only looks: no request waits for it. */
class Follower implements AutoCloseable {

	private static final long EVERY_MS = 200;
	/** The same as the shortest point in a report. */
	private static final long GROUP_MS = 100;

	private final Traffic traffic;
	private final Progress progress;
	private final Thread thread;
	private final Map<Long, Group> groups = new HashMap<>();
	private int arrived;
	private int answered;
	private volatile boolean stopped;

	Follower(Traffic traffic, Progress progress) {
		this.traffic = traffic;
		this.progress = progress;
		this.thread = Thread.ofPlatform().daemon().start(this::run);
	}

	private void run() {
		boolean over = false;
		while (!over && !stopped) {
			try {
				Thread.sleep(EVERY_MS);
			}
			catch (InterruptedException ex) {
				// Closed: look one last time.
			}
			over = look();
		}
	}

	/** Returns whether everyone has been served and nobody else will come. */
	private boolean look() {
		boolean closed = traffic.closed();
		Map<Long, Group> changed = new TreeMap<>();
		// Answers first, then arrivals: the other way round, an answer could come before its request.
		List<Traffic.Request> answers = traffic.answeredSince(answered);
		long now = traffic.now();
		for (int until = traffic.arrivedBy(now); arrived < until; arrived++) {
			Group g = group(changed, traffic.arrivalOf(arrived));
			changed.put(g.at(), new Group(g.at(), g.requests() + 1, g.answered(), g.failed(), g.worstMs()));
		}
		for (Traffic.Request r : answers) {
			Group g = group(changed, r.at());
			changed.put(g.at(), new Group(g.at(), g.requests(), g.answered() + 1, g.failed() + (r.failed() ? 1 : 0),
					Math.max(g.worstMs(), r.ms())));
		}
		answered += answers.size();
		groups.putAll(changed);
		progress.moment(Moment.requests(now, arrived - answered, List.copyOf(changed.values())));
		return closed && arrived == answered;
	}

	private Group group(Map<Long, Group> changed, long at) {
		long from = at / GROUP_MS * GROUP_MS;
		return changed.getOrDefault(from, groups.getOrDefault(from, new Group(from, 0, 0, 0, 0)));
	}

	@Override
	public void close() throws InterruptedException {
		stopped = true;
		thread.interrupt();
		thread.join();
	}
}
