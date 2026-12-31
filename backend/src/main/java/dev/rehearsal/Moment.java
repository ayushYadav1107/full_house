package dev.rehearsal;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * What is new in a running rehearsal. Whatever is null has not changed, so all moments put on top of each other give the
 * whole picture. Times are in milliseconds since the first request, as in the report.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
record Moment(Phase phase, Long now, Integer waiting, List<Group> groups, Stretch slowQuery, Stretch migration, Lock lock) {

	/** Requests that arrived in the same tenth of a second, and how many of them have been answered. */
	record Group(long at, int requests, int answered, int failed, long worstMs) {
	}

	/** Not over yet while the end is null. */
	record Stretch(long from, Long to) {
	}

	/** How the change and everyone else are in each other's way. */
	enum Lock {
		/** The change waits for somebody, and whoever comes later may have to wait for the change. */
		WAITING,
		/** The change holds a lock that keeps others from writing, or from reading as well. */
		HOLDING,
		/** Somebody waits for a row that the change has changed. */
		HOLDING_ROWS, NONE
	}

	static Moment phase(Phase phase) {
		return new Moment(phase, null, null, null, null, null, null);
	}

	static Moment requests(long now, int waiting, List<Group> groups) {
		return new Moment(null, now, waiting, groups, null, null, null);
	}

	static Moment slowQuery(long from, Long to) {
		return new Moment(null, null, null, null, new Stretch(from, to), null, null);
	}

	static Moment migration(long from, Long to) {
		return new Moment(null, null, null, null, null, new Stretch(from, to), null);
	}

	static Moment lock(Lock lock) {
		return new Moment(null, null, null, null, null, null, lock);
	}
}
