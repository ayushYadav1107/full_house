package dev.rehearsal;

/** How far a running rehearsal has got. */
enum Phase {

	/** Starting an empty database. */
	STARTING,
	/** Creating and filling the tables. */
	FILLING,
	/** Sending requests to see how fast they normally are. */
	WARMING_UP,
	/** Running the change while requests keep arriving. */
	CHANGING,
	/** Waiting for things to go back to normal. */
	SETTLING
}
