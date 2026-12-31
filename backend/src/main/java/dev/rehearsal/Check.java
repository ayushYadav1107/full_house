package dev.rehearsal;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import jakarta.validation.Validation;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.DefaultApplicationArguments;
import tools.jackson.databind.json.JsonMapper;

import dev.rehearsal.Report.Verdict;

/**
 * Rehearses the migrations that a pull request adds, without a server. Started by action.sh.
 * <p>
 * Everything but the new migrations comes from the branch the pull request goes into, because that is what is running
 * while the change is made.
 */
final class Check {

	/** Files that take a migration back. */
	private static final Pattern UNDO = Pattern.compile("(.*\\.)?down\\.sql|U\\d.*");
	// ponytail: also finds these words in comments. Then the file runs without a transaction, which only shortens its locks.
	private static final Pattern NO_TRANSACTION = Pattern.compile("\\b(concurrently|commit|vacuum)\\b", Pattern.CASE_INSENSITIVE);
	private static final Pattern NUMBER = Pattern.compile("\\d+");

	/** @param plan null if there is nothing to rehearse */
	record Change(List<String> files, Plan plan) {
	}

	private Check() {
	}

	/** Writes the comment to a file, and returns 1 if the change should not be merged like this. */
	static int run(String... args) throws IOException {
		var options = new DefaultApplicationArguments(args);
		Path comment = Path.of(option(options, "comment"));
		try {
			Change change = read(options);
			if (change.plan() == null) {
				System.out.println("There is no new migration to rehearse.");
				return 0;
			}
			if (options.containsOption("plan")) { // only write down what would be rehearsed
				Files.writeString(Path.of(option(options, "plan")), new JsonMapper().writeValueAsString(change.plan()));
				return 0;
			}
			System.out.println("Rehearsing " + String.join(", ", change.files()));
			Report report = new Rehearser().rehearse(change.plan(), false, phase -> System.out.println("- " + phase));
			System.out.println(report.verdict() + ": " + report.summary());
			Files.writeString(comment, Comment.result(change.files(), change.plan(), report));
			// Slow without a lock says more about the machine than about the change, so that is only worth a comment.
			return report.verdict() == Verdict.SAFE || report.verdict() == Verdict.SLOWS ? 0 : 1;
		}
		catch (RehearsalException ex) {
			System.out.println(ex.getMessage());
			Files.writeString(comment, Comment.problem(ex.getMessage()));
			return 1;
		}
	}

	static Change read(ApplicationArguments options) throws IOException {
		Path before = Path.of(option(options, "before"));
		Path after = Path.of(option(options, "after"));
		String folder = option(options, "migrations");
		if (!Files.isDirectory(after.resolve(folder))) {
			throw new RehearsalException("There is no folder called " + folder + ". Check the migrations setting of the action.");
		}
		List<String> existing = migrations(before.resolve(folder));
		List<String> added = migrations(after.resolve(folder)).stream().filter(file -> !existing.contains(file)).toList();
		if (existing.isEmpty() || added.isEmpty()) { // the very first migration has no tables that anyone could be using
			return new Change(added, null);
		}

		String files = option(options, "files");
		Path sql = (Files.isDirectory(before.resolve(files)) ? before : after).resolve(files);
		String setup = join(before.resolve(folder), existing) + required(sql.resolve("seed.sql"), "It fills the tables with rows.");
		String requests = required(sql.resolve("requests.sql"), "It holds what your app normally asks the database.");
		String slow = Files.exists(sql.resolve("slow.sql")) ? Files.readString(sql.resolve("slow.sql")) : "";

		// Migration tools run each file in a transaction of its own, so one flag for the whole change would not do.
		StringBuilder change = new StringBuilder();
		for (String file : added) {
			String text = Files.readString(after.resolve(folder).resolve(file));
			change.append(NO_TRANSACTION.matcher(text).find() ? text + "\n;\n" : "begin;\n" + text + "\n;\ncommit;\n");
		}
		Plan plan = new Plan("Pull request", setup, change.toString(), requests, slow,
				slow.isBlank() ? 0 : number(options, "slow-seconds"), number(options, "rows"),
				number(options, "requests-per-second"), false);
		try (var validation = Validation.buildDefaultValidatorFactory()) {
			Stream.of("slowSeconds", "rows", "requestsPerSecond")
				.flatMap(name -> validation.getValidator().validateProperty(plan, name).stream())
				.findFirst()
				.ifPresent(wrong -> {
					throw new RehearsalException(wrong.getPropertyPath() + " " + wrong.getMessage() + ".");
				});
		}
		return new Change(added, plan);
	}

	/** In the order a migration tool runs them: 2 before 2.1 before 10, and Flyway's repeatable ones last. */
	private static List<String> migrations(Path folder) throws IOException {
		if (!Files.isDirectory(folder)) {
			return List.of();
		}
		try (Stream<Path> files = Files.walk(folder)) {
			return files.filter(file -> Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS))
				.filter(file -> file.toString().endsWith(".sql") && !UNDO.matcher(file.getFileName().toString()).matches())
				.map(file -> folder.relativize(file).toString().replace('\\', '/'))
				.sorted(Comparator.comparing((String file) -> file.startsWith("R__"))
					.thenComparing(file -> NUMBER.matcher(file.replace("__", " "))
						.replaceAll(number -> "0".repeat(Math.max(0, 30 - number.group().length())) + number.group())))
				.toList();
		}
	}

	private static String join(Path folder, List<String> files) throws IOException {
		StringBuilder all = new StringBuilder();
		for (String file : files) {
			all.append(Files.readString(folder.resolve(file))).append("\n;\n");
		}
		return all.toString();
	}

	private static String required(Path file, String why) throws IOException {
		if (!Files.exists(file)) {
			throw new RehearsalException("Add a file called " + file.getFileName() + " to the folder " + file.getParent().getFileName() + ". " + why);
		}
		return Files.readString(file);
	}

	private static String option(ApplicationArguments options, String name) {
		List<String> values = options.getOptionValues(name);
		if (values == null || values.isEmpty() || values.getFirst().isBlank()) {
			throw new IllegalArgumentException("--" + name + " is missing");
		}
		return values.getFirst();
	}

	private static int number(ApplicationArguments options, String name) {
		try {
			return Integer.parseInt(option(options, name));
		}
		catch (NumberFormatException ex) {
			throw new RehearsalException(name + " must be a whole number, such as 1000.");
		}
	}
}
