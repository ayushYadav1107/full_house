package dev.rehearsal;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;

@Repository
class RehearsalStore {

	record Rehearsal(UUID id, String status, String phase, Plan plan, Report report, String error, OffsetDateTime createdAt) {
	}

	record Summary(UUID id, String name, String status, String verdict, Integer requests, Integer slow, Integer failed, Long worstMs,
			OffsetDateTime createdAt) {
	}

	record Job(UUID id, Plan plan) {
	}

	private final JdbcClient jdbc;
	private final JsonMapper json;

	RehearsalStore(JdbcClient jdbc, JsonMapper json) {
		this.jdbc = jdbc;
		this.json = json;
	}

	UUID add(Plan plan) {
		return jdbc.sql("insert into rehearsals (plan) values (cast(? as jsonb)) returning id")
			.param(json.writeValueAsString(plan))
			.query(UUID.class)
			.single();
	}

	Optional<Rehearsal> find(UUID id) {
		return jdbc.sql("select * from rehearsals where id = ?").param(id).query((row, i) -> {
			String report = row.getString("report");
			return new Rehearsal(id, row.getString("status"), row.getString("phase"), json.readValue(row.getString("plan"), Plan.class),
					report == null ? null : json.readValue(report, Report.class), row.getString("error"),
					row.getObject("created_at", OffsetDateTime.class));
		}).optional();
	}

	List<Summary> newest() {
		return jdbc.sql("""
				select id, plan ->> 'name' as name, status, report ->> 'verdict' as verdict,
					cast(report -> 'during' ->> 'requests' as int) as requests,
					cast(report -> 'during' ->> 'slow' as int) as slow,
					cast(report -> 'during' ->> 'failed' as int) as failed,
					cast(report -> 'during' ->> 'worstMs' as bigint) as worst_ms, created_at
				from rehearsals order by created_at desc limit 50""").query(Summary.class).list();
	}

	/** Takes the oldest waiting rehearsal. Two workers can never take the same one. */
	Optional<Job> take() {
		return jdbc.sql("""
				update rehearsals set status = 'RUNNING', attempts = attempts + 1
				where id = (select id from rehearsals where status = 'QUEUED'
					order by created_at limit 1 for update skip locked)
				returning id, plan""")
			.query((row, i) -> new Job(row.getObject("id", UUID.class), json.readValue(row.getString("plan"), Plan.class)))
			.optional();
	}

	void progress(UUID id, Phase phase) {
		jdbc.sql("update rehearsals set phase = ? where id = ?").param(phase.name()).param(id).update();
	}

	void done(UUID id, Report report) {
		jdbc.sql("update rehearsals set status = 'DONE', report = cast(? as jsonb) where id = ?")
			.param(json.writeValueAsString(report))
			.param(id)
			.update();
	}

	void failed(UUID id, String error) {
		jdbc.sql("update rehearsals set status = 'FAILED', error = ? where id = ?").param(error).param(id).update();
	}

	/** Puts back what a stopped server left half done, unless it was already tried twice. */
	void recover() {
		jdbc.sql("""
				update rehearsals set status = case when attempts < 2 then 'QUEUED' else 'FAILED' end,
					error = case when attempts < 2 then null else 'The server stopped twice during this rehearsal.' end
				where status = 'RUNNING'""").update();
	}
}
