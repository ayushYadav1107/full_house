package dev.rehearsal;

/** The rehearsal could not be carried out. The message is shown to the user. */
class RehearsalException extends RuntimeException {

	RehearsalException(String message) {
		super(message);
	}
}
