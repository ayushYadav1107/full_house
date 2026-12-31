package dev.rehearsal;

import java.util.List;

/**
 * What happened. All times are in milliseconds; points in time count from the first request.
 *
 * @param schema what the tables look like afterwards, or null if the change did not go through
 * @param outcome what the change does when nobody else is around, or null if it fails even then or nobody asked
 */
record Report(Verdict verdict, String summary, String migrationError, String requestError, long migrationMs,
		long waitedForLockMs, int mostBlocked, List<Step> steps, List<Lock> locks, Stats before, Stats during,
		List<Point> timeline, Span migration, Span slowQuery, List<String> schema, Outcome outcome) {

	Report with(Outcome outcome) {
		return new Report(verdict, summary, migrationError, requestError, migrationMs, waitedForLockMs, mostBlocked, steps, locks,
				before, during, timeline, migration, slowQuery, schema, outcome);
	}

	enum Verdict {
		/** The change itself did not finish. */
		FAILED,
		/** Requests that worked before the change now return errors. */
		BREAKS,
		/** Requests were stuck behind a lock. */
		BLOCKS,
		/** Requests were slow, but no lock was seen: the change was using up the database. */
		SLOWS, SAFE
	}

	record Step(String sql, long ms) {
	}

	/**
	 * A lock the change took that stops other sessions from writing, or from reading as well.
	 *
	 * @param mode as PostgreSQL calls it, or ROWS if only the rows it changed were locked. Those are only noticed when
	 * somebody needs one, so then the time is the longest that anybody waited for one.
	 */
	record Lock(String table, String mode, boolean blocksReads, long heldMs) {

		static final String ROWS = "ROWS";

		boolean onlyRows() {
			return mode.equals(ROWS);
		}
	}

	record Stats(int requests, int slow, int failed, long p99Ms, long worstMs) {
	}

	/** Requests that arrived in one short stretch of time. Waiting counts everyone unanswered when it began. */
	record Point(long at, int requests, int slow, int failed, long worstMs, int waiting) {
	}

	/** Both have one line per thing, so that two changes with the same outcome have the same lines. */
	record Outcome(List<String> schema, List<String> data) {
	}

	record Span(long from, long to) {
	}
}
