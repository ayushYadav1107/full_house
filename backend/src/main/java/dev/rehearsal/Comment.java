package dev.rehearsal;

import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import dev.rehearsal.Report.Point;
import dev.rehearsal.Report.Verdict;

/** A rehearsal as a GitHub comment. */
final class Comment {

	private static final String HOME = "https://github.com/ayushYadav1107/migration_rehearsal";
	/** Invisible. action.sh looks for it, so that a new push updates the comment instead of adding another. */
	private static final String MARKER = "<!-- migration-rehearsal -->\n";
	private static final int CHART_POINTS = 60;

	private Comment() {
	}

	static String result(List<String> files, Plan plan, Report report) {
		String title = switch (report.verdict()) {
			case BLOCKS -> "🔴 This change would block your users";
			case BREAKS -> "🔴 This change would break your app";
			case FAILED -> "🟡 The change did not go through";
			case SLOWS -> "🟡 This change would slow your users down";
			case SAFE -> "🟢 Users would not notice this change";
		};
		String text = MARKER + """
				## %s

				%s ran on %,d rows while %,d requests a second kept arriving.

				%s

				| | Before the change | Once it began |
				| --- | ---: | ---: |
				| Requests | %,d | %,d |
				| Waited half a second or longer | %,d | **%,d** |
				| Returned an error | %,d | **%,d** |
				| Longest wait | %s | **%s** |
				""".formatted(title, files.stream().map(file -> "`" + file.replace("`", "") + "`").collect(Collectors.joining(", ")),
				plan.rows(), plan.requestsPerSecond(), escape(report.summary()), report.before().requests(), report.during().requests(),
				report.before().slow(), report.during().slow(), report.before().failed(), report.during().failed(),
				Rehearser.seconds(report.before().worstMs()), Rehearser.seconds(report.during().worstMs()));
		if (report.during().slow() > 0) {
			text += chart(report);
		}
		return text + advice(report) + """

				<sub>Measured on a throwaway PostgreSQL, not on your server: use it to find locks, not to predict exact times. \
				Made by [Migration Rehearsal](%s).</sub>
				""".formatted(HOME);
	}

	static String problem(String message) {
		return MARKER + "## 🟡 The migration could not be rehearsed\n\n" + escape(message) + "\n";
	}

	private static String chart(Report report) {
		List<Point> timeline = report.timeline();
		int size = Math.ceilDiv(timeline.size(), CHART_POINTS);
		String line = IntStream.iterate(0, i -> i < timeline.size(), i -> i + size)
			.mapToObj(i -> timeline.subList(i, Math.min(i + size, timeline.size())).stream().mapToInt(Point::waiting).max().orElse(0))
			.map(String::valueOf)
			.collect(Collectors.joining(", "));
		return """

				Requests waiting for an answer. The change began after %s.

				```mermaid
				xychart-beta
				    x-axis "Seconds" 0 --> %.1f
				    y-axis "Waiting"
				    line [%s]
				```
				""".formatted(Rehearser.seconds(report.migration().from()), timeline.getLast().at() / 1000.0, line);
	}

	private static String advice(Report report) {
		String advice = "";
		if (report.verdict() == Verdict.BREAKS) {
			advice = "The app that is running now does not work with the changed tables. First release a version that works with both, "
					+ "then make this change in a later pull request.";
		}
		else if (report.verdict() == Verdict.BLOCKS && report.waitedForLockMs() >= Traffic.SLOW_MS) {
			advice = "Do not let the change wait in line. Give up after a moment and try again: "
					+ "[copy the loop that does this](" + HOME + "#when-a-change-has-to-wait).";
		}
		else if (report.verdict() == Verdict.BLOCKS) {
			advice = "The change itself takes too long while nobody else can use the table. Add an index with `CREATE INDEX CONCURRENTLY`. "
					+ "To change a type, fill a new column in small steps and then swap the two.";
		}
		return advice.isEmpty() ? "" : "\n**What to do:** " + advice + "\n";
	}

	/** Error messages can contain anything. Without this, GitHub would read some of it as formatting, links or names. */
	private static String escape(String text) {
		String some = text.length() > 3000 ? text.substring(0, 3000) + "…" : text;
		return some.replaceAll("[\\\\`*_{}\\[\\]<>#|~&]", "\\\\$0").replace("@", "@\u200b");
	}
}
