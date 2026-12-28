package dev.rehearsal;

/** How far a running rehearsal has got. */
enum Phase {

	/** Asking for a safer version. Only suggestions start with this. */
	SUGGESTING,
	/** Starting an empty database. */
	STARTING,
	/** Creating and filling the tables. */
	FILLING,
	/** Sending requests to see how fast they normally are. */
	WARMING_UP,
	/** Running the change while requests keep arriving. */
	CHANGING,
	/** Waiting for things to go back to normal. */
	SETTLING,
	/** Running the change once more without requests, to record what it does to the data. */
	CHECKING
}
