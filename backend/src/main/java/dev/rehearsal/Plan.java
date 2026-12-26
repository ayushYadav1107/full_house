package dev.rehearsal;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * What to rehearse. In every SQL field {@code :rows} becomes the row count; in the requests {@code :id} becomes a
 * random number from 1 to the row count.
 *
 * @param setup creates the tables and fills them
 * @param migration the change being rehearsed
 * @param requests what the application normally runs, one statement per request
 * @param slowQuery optional: a query, such as a report, already running when the change starts
 * @param slowSeconds how long that query's transaction stays open after it returns
 * @param inTransaction run the whole change in one transaction, as most migration tools do
 */
record Plan(
		@NotBlank @Size(max = 100) String name,
		@NotBlank @Size(max = 100_000) String setup,
		@NotBlank @Size(max = 100_000) String migration,
		@NotBlank @Size(max = 20_000) String requests,
		@NotNull @Size(max = 20_000) String slowQuery,
		@Min(0) @Max(30) int slowSeconds,
		@Min(1) @Max(5_000_000) int rows,
		@Min(10) @Max(1000) int requestsPerSecond,
		boolean inTransaction) {

	Plan withMigration(String migration, boolean inTransaction) {
		return new Plan(name, setup, migration, requests, slowQuery, slowSeconds, rows, requestsPerSecond, inTransaction);
	}
}
