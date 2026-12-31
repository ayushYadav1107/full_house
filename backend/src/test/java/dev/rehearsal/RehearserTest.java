package dev.rehearsal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;

import org.junit.jupiter.api.Test;

import dev.rehearsal.Report.Verdict;

/** Real rehearsals of changes whose behaviour PostgreSQL documents. */
class RehearserTest {

	private static final String SETUP = """
			create table invoices (id bigint primary key, customer_id bigint not null, status text not null, tax_rate numeric(5,2));
			insert into invoices select n, n % 1000, 'paid; closed', 18 from generate_series(1, :rows) n;""";
	private static final String REQUESTS = """
			select * from invoices where id = :id;
			update invoices set status = 'paid' where id = :id;""";
	private static final String REPORT = "select count(*) from invoices";

	private final Rehearser rehearser = new Rehearser();
	private final List<Phase> phases = new ArrayList<>();
	private final List<Moment> moments = Collections.synchronizedList(new ArrayList<>());

	private Report rehearse(String migration, String slowQuery, int rows, boolean inTransaction) {
		return rehearser.rehearse(new Plan("test", SETUP, migration, REQUESTS, slowQuery, 3, rows, 100, inTransaction), new Progress() {

			@Override
			public void phase(Phase phase) {
				phases.add(phase);
			}

			@Override
			public void moment(Moment moment) {
				moments.add(moment);
			}
		});
	}

	@Test
	void anInstantChangeBehindASlowQueryStopsEveryone() {
		Report report = rehearse("alter table invoices add column note text", REPORT, 10_000, true);

		assertThat(report.verdict()).as(report.summary()).isEqualTo(Verdict.BLOCKS);
		assertThat(report.waitedForLockMs()).isBetween(2000L, 5000L);
		assertThat(report.during().slow()).isGreaterThan(150); // about 2.5 s of arrivals, at 100 a second
		assertThat(report.during().worstMs()).isGreaterThan(2000);
		assertThat(report.before().slow()).isZero();
		assertThat(report.summary()).contains("had to wait");
		assertThat(report.timeline()).anyMatch(point -> point.waiting() > 150).last().matches(point -> point.waiting() < 20);
		assertThat(phases).containsExactlyElementsOf(EnumSet.range(Phase.STARTING, Phase.CHECKING));
	}

	@Test
	void whoeverWatchesEndsUpWithTheSamePictureAsTheReport() {
		Report report = rehearse("alter table invoices add column note text", REPORT, 10_000, true);

		Map<Long, Moment.Group> groups = new TreeMap<>();
		for (Moment moment : moments) {
			if (moment.groups() != null) {
				moment.groups().forEach(group -> groups.put(group.at(), group));
			}
		}
		assertThat(groups.values()).extracting(Moment.Group::at, Moment.Group::requests, Moment.Group::answered,
				Moment.Group::failed, Moment.Group::worstMs)
			.containsExactlyElementsOf(report.timeline().stream()
				.map(p -> tuple(p.at(), p.requests(), p.requests(), p.failed(), p.worstMs())).toList());
		assertThat(moments).extracting(Moment::waiting).filteredOn(Objects::nonNull)
			.allMatch(waiting -> waiting >= 0).anyMatch(waiting -> waiting > 150).last().isEqualTo(0);
		assertThat(moments).extracting(Moment::now).filteredOn(Objects::nonNull).isSorted().hasSizeGreaterThan(25);
		assertThat(moments).extracting(Moment::lock).filteredOn(Objects::nonNull).startsWith(Moment.Lock.WAITING)
			.endsWith(Moment.Lock.NONE);
		assertThat(moments).extracting(Moment::migration).filteredOn(Objects::nonNull).last()
			.isEqualTo(new Moment.Stretch(report.migration().from(), report.migration().to()));
		assertThat(moments).extracting(Moment::slowQuery).filteredOn(Objects::nonNull).last()
			.isEqualTo(new Moment.Stretch(report.slowQuery().from(), report.slowQuery().to()));
	}

	@Test
	void theSameChangeOnAQuietDatabaseIsSafe() {
		Report report = rehearse("alter table invoices add column note text", "", 10_000, true);

		assertThat(report.verdict()).as(report.summary()).isEqualTo(Verdict.SAFE);
		assertThat(report.slowQuery()).isNull();
	}

	@Test
	void aLockTimeoutGivesUpInsteadOfBlocking() {
		Report report = rehearse("set lock_timeout = '200ms'; alter table invoices add column note text", REPORT, 10_000,
				true);

		assertThat(report.verdict()).isEqualTo(Verdict.FAILED);
		assertThat(report.migrationError()).contains("lock timeout");
		assertThat(report.during().slow()).as(report.summary()).isZero();
		assertThat(report.schema()).isNull();
		assertThat(report.outcome().schema()).contains("column invoices.note text"); // what it would do on a quiet day
	}

	@Test
	void noticesWhenAFastChangeLosesData() {
		String change = "alter table invoices alter column tax_rate type numeric(6,4)";
		Report honest = rehearse(change, "", 1000, true);
		Report again = rehearse("alter table invoices add tax numeric(6,4); update invoices set tax = tax_rate; "
				+ "alter table invoices drop tax_rate; alter table invoices rename tax to tax_rate", "", 1000, true);
		Report emptied = rehearse("truncate invoices; " + change, "", 1000, true);
		Report blanked = rehearse("alter table invoices drop tax_rate; alter table invoices add tax_rate numeric(6,4)", "", 1000,
				true);

		assertThat(honest.outcome().data()).singleElement().asString().startsWith("data in invoices: 1000 rows");
		assertThat(again.outcome()).isEqualTo(honest.outcome());
		assertThat(emptied.outcome().schema()).isEqualTo(honest.outcome().schema());
		assertThat(emptied.outcome().data()).singleElement().asString().startsWith("data in invoices: 0 rows");
		assertThat(blanked.outcome().schema()).isEqualTo(honest.outcome().schema());
		assertThat(blanked.outcome().data()).isNotEqualTo(honest.outcome().data());
	}

	/** The pattern the instructions for the AI recommend. */
	@Test
	void shortTriesGetThroughBehindASlowQueryWithTheSameResult() {
		Report report = rehearse("""
				do $$
				begin
				  for attempt in 1..200 loop
				    begin
				      set local lock_timeout = '100ms';
				      alter table invoices add column note text;
				      return;
				    exception when lock_not_available then
				      perform pg_sleep(0.3);
				    end;
				  end loop;
				  raise exception 'Could not get the lock';
				end $$;""", REPORT, 10_000, true);

		assertThat(report.verdict()).as(report.summary()).isEqualTo(Verdict.SAFE);
		assertThat(report.migrationMs()).isGreaterThan(2000); // it did have to wait for the report
		assertThat(report.schema()).contains("column invoices.note text", "column invoices.id bigint not null",
				"constraint invoices_pkey on invoices PRIMARY KEY (id)");
	}

	@Test
	void describesWhatAChangeLeavesBehind() {
		List<String> direct = rehearse("alter table invoices add constraint positive check (tax_rate > 0)", "", 10, true).schema();
		List<String> inSteps = rehearse("""
				alter table invoices add constraint positive check (tax_rate > 0) not valid;
				alter table invoices validate constraint positive""", "", 10, false).schema();
		List<String> unfinished = rehearse("alter table invoices add constraint positive check (tax_rate > 0) not valid", "", 10,
				true).schema();

		assertThat(inSteps).isEqualTo(direct);
		assertThat(unfinished).isNotEqualTo(direct).anyMatch(line -> line.endsWith("NOT VALID"));
	}

	@Test
	void rewritingABigTableLocksOutReadersAndWriters() {
		Report report = rehearse("alter table invoices alter column tax_rate type numeric(6,4)", "", 1_000_000, true);

		assertThat(report.verdict()).as(report.summary()).isEqualTo(Verdict.BLOCKS);
		assertThat(report.locks().getFirst().table()).isEqualTo("invoices");
		assertThat(report.locks().getFirst().blocksReads()).isTrue();
	}

	@Test
	void changingEveryRowLocksTheRowsButNotTheTable() {
		Report report = rehearse("update invoices set tax_rate = 19", "", 1_000_000, true);

		assertThat(report.verdict()).as(report.summary()).isEqualTo(Verdict.BLOCKS);
		assertThat(report.locks()).singleElement().matches(lock -> lock.onlyRows() && lock.table().equals("invoices"));
		assertThat(report.locks().getFirst().heldMs()).isBetween(500L, report.migrationMs() + 100);
		assertThat(report.summary()).contains("kept rows of invoices locked");
		assertThat(moments).extracting(Moment::lock).contains(Moment.Lock.HOLDING_ROWS).doesNotContain(Moment.Lock.HOLDING);
	}

	@Test
	void buildingAnIndexConcurrentlyDoesNotLockOutWriters() {
		Report plain = rehearse("create index on invoices (customer_id)", "", 1_000_000, false);
		Report concurrent = rehearse("create index concurrently on invoices (customer_id)", "", 1_000_000, false);

		assertThat(plain.locks()).anyMatch(lock -> lock.mode().equals("SHARE") && !lock.blocksReads());
		assertThat(concurrent.locks()).isEmpty();
		assertThat(concurrent.migrationError()).isNull();
	}

	@Test
	void removingAColumnInUseBreaksRequests() {
		Report report = rehearse("alter table invoices drop column status", "", 10_000, true);

		assertThat(report.verdict()).isEqualTo(Verdict.BREAKS);
		assertThat(report.requestError()).contains("status");
		assertThat(report.before().failed()).isZero();
	}

	@Test
	void explainsMistakesInThePlan() {
		assertThatThrownBy(() -> rehearser.rehearse(
				new Plan("test", SETUP, "select 1", "select nope from invoices", "", 0, 10, 100, true), phases::add))
			.isInstanceOf(RehearsalException.class).hasMessageContaining("before the change").hasMessageContaining("nope");
		assertThatThrownBy(() -> rehearse("select 1", "select nope from invoices", 10, true))
			.isInstanceOf(RehearsalException.class).hasMessageContaining("slow query failed").hasMessageContaining("nope");
	}

	@Test
	void theSqlCannotReachTheServerItRunsOn() {
		Report report = rehearse("copy invoices (status) from program 'id'", "", 10, true);

		assertThat(report.verdict()).isEqualTo(Verdict.FAILED);
		assertThat(report.migrationError()).contains("permission denied");
	}

	@Test
	void stopsSqlThatNeverEndsOrFillsTheDisk() {
		Rehearser impatient = new Rehearser(Duration.ofSeconds(8), 5L << 30);
		Rehearser small = new Rehearser(Duration.ofMinutes(1), 60 << 20);

		assertThatThrownBy(() -> impatient.rehearse(
				new Plan("test", "select 1", "select pg_sleep(600)", "select 1", "", 0, 10, 100, true), phases::add))
			.isInstanceOf(RehearsalException.class).hasMessageContaining("longer than 8 seconds");
		// In the from clause, generate_series would first write all of its rows to temporary files.
		assertThatThrownBy(() -> small.rehearse(new Plan("test",
				"create table t as select generate_series(1, 100000000) n, repeat('x', 500)", "select 1", "select 1", "",
				0, 10, 100, true), phases::add))
			.isInstanceOf(RehearsalException.class).hasMessageContaining("grew past 60 MB");
	}

	@Test
	void splitsAndFillsSql() {
		assertThat(Sql.split("select ';'; -- a; b\n do $$ begin null; end $$;")).hasSize(2);
		assertThat(Sql.fill("select :id::text, x::id, :idle", "id", 7)).isEqualTo("select 7::text, x::id, :idle");
	}
}
