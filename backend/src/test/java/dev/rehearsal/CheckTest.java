package dev.rehearsal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.DefaultApplicationArguments;
import tools.jackson.databind.json.JsonMapper;

import dev.rehearsal.Report.Lock;
import dev.rehearsal.Report.Point;
import dev.rehearsal.Report.Span;
import dev.rehearsal.Report.Stats;
import dev.rehearsal.Report.Verdict;

/** What happens on a pull request, up to the text of the comment. */
class CheckTest {

	@TempDir
	private Path folder;

	@BeforeEach
	void aShopWithOneTable() throws IOException {
		for (String branch : new String[] { "before", "after" }) {
			write(branch + "/db/V1__orders.sql", "create table orders (id bigint primary key, status text)");
			write(branch + "/rehearsal/seed.sql", "insert into orders select n, 'paid' from generate_series(1, :rows) n;");
			write(branch + "/rehearsal/requests.sql", "select * from orders where id = :id");
		}
	}

	private void write(String file, String text) throws IOException {
		Files.createDirectories(folder.resolve(file).getParent());
		Files.writeString(folder.resolve(file), text);
	}

	private String[] arguments(Map<String, String> changed) {
		return Map.of("before", folder + "/before", "after", folder + "/after", "comment", folder + "/comment.md", "migrations", "db",
				"files", "rehearsal", "rows", "10000", "requests-per-second", "100", "slow-seconds", "3")
			.entrySet()
			.stream()
			.map(option -> "--" + option.getKey() + "=" + changed.getOrDefault(option.getKey(), option.getValue()))
			.toArray(String[]::new);
	}

	private Check.Change read() throws IOException {
		return Check.read(new DefaultApplicationArguments(arguments(Map.of())));
	}

	@Test
	void rehearsesOnlyTheNewFilesInTheOrderOfTheirNumbers() throws IOException {
		for (String branch : new String[] { "before", "after" }) {
			write(branch + "/db/V10__c.sql", "select 10 -- no semicolon");
			write(branch + "/db/V2.1__b.sql", "select 21");
			write(branch + "/db/V2__a.sql", "select 2");
		}
		write("after/db/R__view.sql", "select 'last'");
		write("after/db/V12__index.sql", "create index concurrently i on orders (status);");
		write("after/db/V11__note.sql", "alter table orders add note text;");
		write("after/db/U11__note.sql", "alter table orders drop note;");
		write("after/db/V11__note.down.sql", "alter table orders drop note;");
		write("after/rehearsal/seed.sql", "insert into a table that only exists after the change");

		Check.Change change = read();

		assertThat(change.files()).containsExactly("V11__note.sql", "V12__index.sql", "R__view.sql");
		assertThat(Sql.split(change.plan().setup())).hasSize(5).element(4).asString().startsWith("insert into orders");
		assertThat(change.plan().setup()).containsSubsequence("select 2\n", "select 21\n", "select 10 ");
		assertThat(Sql.split(change.plan().migration())).containsExactly("begin", "alter table orders add note text", "commit",
				"create index concurrently i on orders (status)", "begin", "select 'last'", "commit");
		assertThat(change.plan().slowSeconds()).isZero();
	}

	@Test
	void hasNothingToDoWithoutANewMigrationOrWithoutTables() throws IOException {
		assertThat(Check.run(arguments(Map.of()))).isZero();
		assertThat(folder.resolve("comment.md")).doesNotExist();

		Files.delete(folder.resolve("before/db/V1__orders.sql"));
		assertThat(read()).extracting(Check.Change::plan, Check.Change::untested).containsOnlyNulls();
	}

	@Test
	void leavesOutThePartThatUndoesAMigration() throws IOException {
		for (String branch : new String[] { "before", "after" }) {
			write(branch + "/db/V2__goose.sql", "-- +goose Up\nselect 2;\n\n-- +goose Down\ndrop table orders;\n");
		}
		write("after/db/V3__goose.sql", "-- +goose NO TRANSACTION\n-- +goose Up\nselect 3;\n-- +goose Down\ndrop table three;");
		write("after/db/V4__dbmate.sql", "-- migrate:up\r\nselect 4;\r\n  -- migrate:down\r\ndrop table four; commit;\r\n");
		write("after/db/V5__sql-migrate.sql", "-- +migrate Down\ndrop table five;\n-- +migrate Up\nselect 5;");

		Plan plan = read().plan();

		assertThat(plan.setup() + plan.migration()).contains("select 2", "insert into orders").doesNotContain("drop table");
		assertThat(Sql.split(plan.migration())).map(sql -> sql.replaceAll("--.*\\R", "").strip())
			.containsExactly("select 3", "begin", "select 4", "commit", "begin", "select 5", "commit");
	}

	@Test
	void saysWhenNothingWasTested() throws IOException {
		write("before/db/0001_first.py", "class Migration: pass");
		write("after/db/0001_first.py", "class Migration: pass");
		assertThat(Check.run(arguments(Map.of()))).isZero();
		assertThat(folder.resolve("comment.md")).doesNotExist(); // nothing is new

		write("after/db/0002_note.py", "class Migration: pass");
		assertThat(Check.run(arguments(Map.of()))).isZero();
		assertThat(folder.resolve("comment.md")).content()
			.startsWith("<!-- migration-rehearsal -->\n## 🟡 Nothing was tested")
			.contains("something else: 0002\\_note.py.");

		Files.delete(folder.resolve("before/db/V1__orders.sql"));
		assertThat(read().untested()).contains("no .sql files in db on the branch"); // V1 is new now, but the tables of 0001 are unknown

		Files.delete(folder.resolve("after/db/V1__orders.sql"));
		Files.delete(folder.resolve("after/db/0002_note.py"));
		assertThat(read().untested()).contains("there are none in db");
	}

	@Test
	void onlyWritesDownThePlanWhenAsked() throws IOException {
		write("after/db/V2__note.sql", "alter table orders add note text;");
		String[] arguments = Arrays.copyOf(arguments(Map.of()), 9);
		arguments[8] = "--plan=" + folder + "/plan.json";

		assertThat(Check.run(arguments)).isZero();
		assertThat(new JsonMapper().readValue(folder.resolve("plan.json").toFile(), Plan.class)).isEqualTo(read().plan());
		assertThat(folder.resolve("comment.md")).doesNotExist();
	}

	@Test
	void explainsWrongSettings() throws IOException {
		assertThat(Check.run(arguments(Map.of("migrations", "typo")))).isEqualTo(1);
		assertThat(folder.resolve("comment.md")).content().contains("could not be rehearsed", "no folder called typo");

		write("after/db/V2__a.sql", "select 2");
		assertThatThrownBy(() -> Check.read(new DefaultApplicationArguments(arguments(Map.of("rows", "many")))))
			.hasMessageContaining("rows must be a whole number");
		assertThatThrownBy(() -> Check.read(new DefaultApplicationArguments(arguments(Map.of("rows", "5000001")))))
			.hasMessageContaining("rows must be less than or equal to 5000000");
		Files.delete(folder.resolve("before/rehearsal/requests.sql"));
		assertThatThrownBy(this::read).hasMessageContaining("Add a file called requests.sql to the folder rehearsal");
	}

	@Test
	void commentsOnAChangeThatBlocksUsers() throws IOException {
		write("before/rehearsal/slow.sql", "select count(*) from orders");
		write("after/db/V2__note.sql", "alter table orders add note text;");

		assertThat(Check.run(arguments(Map.of()))).isEqualTo(1);

		assertThat(folder.resolve("comment.md")).content()
			.startsWith("<!-- migration-rehearsal -->\n## 🔴 This change would block your users")
			.contains("`V2__note.sql` ran on 10,000 rows while 100 requests a second", "had to wait", "```mermaid", "%%{init: ", "#when-a-change-has-to-wait");
	}

	@Test
	void givesAdviceForWhatWentWrong() {
		String longLock = "The change itself takes too long";
		String queue = "Do not let the change wait in line";
		String busy = "keeping the disk or the processor busy";
		String rows = "Change the rows in small steps";
		assertThat(comment(Verdict.BREAKS, 700, 1000, 70_000)).contains("block your users and break your app", "- The app that is running now", "- " + longLock)
			.doesNotContain(queue);
		assertThat(comment(Verdict.BREAKS, 0, 0, 5)).contains("would break your app", "**What to do:** The app that is running now").doesNotContain(longLock);
		assertThat(comment(Verdict.BLOCKS, 700, 4100, 5)).contains(queue).doesNotContain(longLock);
		assertThat(comment(Verdict.SLOWS, 700, 0, 228)).contains(busy).doesNotContain(longLock, queue);
		assertThat(comment(Verdict.BLOCKS, 700, 0, Lock.ROWS, 2300)).contains(rows).doesNotContain(longLock, queue, busy);
		assertThat(comment(Verdict.BLOCKS, 700, 0, Lock.ROWS, 40)).contains(busy).doesNotContain(rows);
		assertThat(comment(Verdict.SAFE, 0, 100, 5)).doesNotContain("What to do");
	}

	private static String comment(Verdict verdict, int slow, long waitedMs, long heldMs) {
		return comment(verdict, slow, waitedMs, "ACCESS EXCLUSIVE", heldMs);
	}

	private static String comment(Verdict verdict, int slow, long waitedMs, String mode, long heldMs) {
		Stats stats = new Stats(1000, slow, 0, 1, 1);
		return Comment.result(List.of("V2.sql"), new Plan("p", "s", "m", "r", "", 0, 1000, 100, false),
				new Report(verdict, "", null, null, 1, waitedMs, 1, List.of(), List.of(new Lock("orders", mode, !mode.equals(Lock.ROWS), heldMs)),
						stats, stats, List.of(new Point(0, 1, 0, 0, 1, 0)), new Span(0, 1), null, null, null));
	}

	@Test
	void keepsErrorMessagesFromChangingTheComment() throws IOException {
		write("after/db/V2__loud.sql", "do $$ begin raise exception '</sub> @everyone | `*'; end $$");

		assertThat(Check.run(arguments(Map.of()))).isEqualTo(1);

		assertThat(folder.resolve("comment.md")).content()
			.contains("The change did not go through", "\\</sub\\> @\u200beveryone \\| \\`\\*")
			.doesNotContain("mermaid", "What to do");
	}
}
