package dev.rehearsal;

/** Whoever wants to know how a rehearsal is going. Moments come from several threads, and must not be kept waiting. */
interface Progress {

	void phase(Phase phase);

	default void moment(Moment moment) {
	}
}
