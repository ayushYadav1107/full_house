package dev.rehearsal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.UUID;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.parallel.Execution;
import org.junit.jupiter.api.parallel.ExecutionMode;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.testcontainers.postgresql.PostgreSQLContainer;

@SpringBootTest
@AutoConfigureMockMvc
@Execution(ExecutionMode.SAME_THREAD)
class ApiTest {

	@TestConfiguration(proxyBeanMethods = false)
	static class Database {

		@Bean
		@ServiceConnection
		PostgreSQLContainer postgres() {
			return new PostgreSQLContainer("postgres:18-alpine");
		}
	}

	private static final String PLAN = """
			{"name": "Add a note", "setup": "create table t (id int primary key); insert into t select generate_series(1, :rows)",
			 "migration": "%s", "requests": "select * from t where id = :id", "slowQuery": "", "slowSeconds": 0,
			 "rows": %d, "requestsPerSecond": 50, "inTransaction": true}""";

	@Autowired
	MockMvc mvc;

	@Autowired
	JdbcClient jdbc;

	@Autowired
	RehearsalStore store;

	@MockitoBean
	Advisor advisor;

	private String add(String migration) throws Exception {
		String body = mvc
			.perform(post("/api/rehearsals").contentType(MediaType.APPLICATION_JSON).content(PLAN.formatted(migration, 100)))
			.andExpect(status().isAccepted())
			.andReturn().getResponse().getContentAsString();
		return JsonPath.read(body, "$.id");
	}

	private String waitFor(String id) throws Exception {
		for (int i = 0; i < 120; i++) {
			String body = mvc.perform(get("/api/rehearsals/" + id)).andExpect(status().isOk())
				.andReturn().getResponse().getContentAsString();
			if (!JsonPath.read(body, "$.status").toString().matches("QUEUED|RUNNING")) {
				return body;
			}
			Thread.sleep(500);
		}
		throw new AssertionError("Still not finished after a minute");
	}

	@Test
	void runsARehearsalInTheBackground() throws Exception {
		String id = add("alter table t add column note text");
		String body = waitFor(id);

		assertThat(JsonPath.<String>read(body, "$.status")).as(body).isEqualTo("DONE");
		assertThat(JsonPath.<String>read(body, "$.report.verdict")).isEqualTo("SAFE");
		assertThat(JsonPath.<Integer>read(body, "$.report.timeline.length()")).isGreaterThan(30);
		mvc.perform(get("/api/rehearsals"))
			.andExpect(jsonPath("$[?(@.id == '" + id + "')].name").value("Add a note"))
			.andExpect(jsonPath("$[?(@.id == '" + id + "')].failed").value(0))
			.andExpect(jsonPath("$[?(@.id == '" + id + "')].verdict").value("SAFE"));
	}

	/** The events a viewer got so far, once there are enough of them. */
	private List<String> events(MockHttpServletResponse viewer, String enough) throws Exception {
		for (int i = 0; i < 600 && !viewer.getContentAsString().contains(enough); i++) {
			Thread.sleep(100);
		}
		return List.of(viewer.getContentAsString().split("\n\n"));
	}

	@Test
	void letsPeopleWatchWhileItRuns() throws Exception {
		String id = add("alter table t add column note text");
		String path = "/api/rehearsals/" + id + "/live";
		MockHttpServletResponse early = mvc.perform(get(path)).andReturn().getResponse();
		for (int i = 0; i < 300 && early.getStatus() == 204; i++) { // not started yet
			Thread.sleep(100);
			early = mvc.perform(get(path)).andReturn().getResponse();
		}
		assertThat(early.getContentType()).startsWith("text/event-stream");
		List<String> beginning = events(early, "WARMING_UP");
		assertThat(beginning.getFirst()).contains("event:start", "STARTING");
		assertThat(beginning.get(1)).contains("event:moment", "FILLING");

		// Somebody loses the connection after the first event. Their browser says which one that was.
		String lastSeen = beginning.getFirst().lines().filter(line -> line.startsWith("id:")).findFirst().orElseThrow().substring(3);
		MockHttpServletResponse back = mvc.perform(get(path).header("Last-Event-ID", lastSeen)).andReturn().getResponse();
		MockHttpServletResponse stranger = mvc.perform(get(path).header("Last-Event-ID", "other:7")).andReturn().getResponse();

		List<String> all = events(early, "event:end");
		assertThat(all.getLast()).contains("event:end");
		assertThat(all).anyMatch(event -> event.contains("\"answered\""));
		assertThat(events(back, "event:end")).isEqualTo(all.subList(1, all.size()));
		assertThat(events(stranger, "event:end")).isEqualTo(all);
		mvc.perform(get("/api/rehearsals/" + id)).andExpect(jsonPath("$.status").value("DONE")); // the end means that it can be read
		mvc.perform(get("/api/rehearsals/" + UUID.randomUUID() + "/live")).andExpect(status().isNoContent());
	}

	private ResultActions suggest(String id) throws Exception {
		return mvc.perform(post("/api/rehearsals/" + id + "/suggestion").contentType(MediaType.APPLICATION_JSON).content("{}"));
	}

	@Test
	void rehearsesASaferVersionAndLearnsFromTheOnesThatFailed() throws Exception {
		String id = add("alter table t rename to u"); // breaks every request
		assertThat(JsonPath.<String>read(waitFor(id), "$.report.verdict")).isEqualTo("BREAKS");
		when(advisor.suggest(any(), any())).thenAnswer(call -> switch (call.<List<?>>getArgument(1).size()) {
			case 0 -> new Advisor.Advice("First idea", "alter table t rename to v");
			case 1 -> new Advisor.Advice("Second idea", "create view u as table t");
			default -> new Advisor.Advice("Change the app first", "");
		});

		String first = JsonPath.read(suggest(id).andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString(), "$.id");
		suggest(id).andExpect(status().isConflict()); // already on its way
		assertThat(JsonPath.<String>read(waitFor(first), "$.report.verdict")).isEqualTo("BREAKS");
		suggest(first).andExpect(status().isConflict()); // suggestions are not improved themselves

		String second = JsonPath.read(suggest(id).andReturn().getResponse().getContentAsString(), "$.id");
		waitFor(second);
		mvc.perform(get("/api/rehearsals/" + id))
			.andExpect(jsonPath("$.plan.migration").value("alter table t rename to u"))
			.andExpect(jsonPath("$.suggestion.id").value(second))
			.andExpect(jsonPath("$.suggestion.saferFor").value(id))
			.andExpect(jsonPath("$.suggestion.explanation").value("Second idea"))
			.andExpect(jsonPath("$.suggestion.plan.migration").value("create view u as table t"))
			.andExpect(jsonPath("$.suggestion.plan.inTransaction").value(false))
			.andExpect(jsonPath("$.suggestion.report.verdict").value("SAFE"));

		String third = waitFor(JsonPath.read(suggest(id).andReturn().getResponse().getContentAsString(), "$.id"));
		assertThat(JsonPath.<String>read(third, "$.status")).isEqualTo("FAILED");
		assertThat(JsonPath.<String>read(third, "$.explanation")).isEqualTo("Change the app first");
		mvc.perform(get("/api/rehearsals")).andExpect(jsonPath("$[?(@.id == '" + second + "')]").isEmpty());
	}

	@Test
	void asksForASaferVersionOnlyWhenItMakesSense() throws Exception {
		String safe = add("select 1");
		waitFor(safe);
		suggest(safe).andExpect(status().isConflict());
		suggest(UUID.randomUUID().toString()).andExpect(status().isNotFound());
		mvc.perform(post("/api/rehearsals/" + safe + "/suggestion").contentType(MediaType.APPLICATION_FORM_URLENCODED))
			.andExpect(status().isUnsupportedMediaType()); // what another website could send
	}

	@Test
	void rejectsABadPlan() throws Exception {
		mvc.perform(post("/api/rehearsals").contentType(MediaType.APPLICATION_JSON).content(PLAN.formatted("", 100)))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.detail", containsString("migration")));
		mvc.perform(
				post("/api/rehearsals").contentType(MediaType.APPLICATION_JSON).content(PLAN.formatted("select 1", 999_999_999)))
			.andExpect(status().isBadRequest())
			.andExpect(jsonPath("$.detail", containsString("rows")));
		mvc.perform(get("/api/rehearsals/" + UUID.randomUUID())).andExpect(status().isNotFound());
	}

	@Test
	void retriesAfterACrashButOnlyOnce() {
		String insert = """
				insert into rehearsals (plan, status, attempts, created_at)
				values (cast(? as jsonb), 'RUNNING', ?, now() + interval '1 day') returning id""";
		UUID once = jdbc.sql(insert).param(PLAN.formatted("select 1", 1)).param(1).query(UUID.class).single();
		UUID twice = jdbc.sql(insert).param(PLAN.formatted("select 1", 1)).param(2).query(UUID.class).single();

		store.recover();

		assertThat(store.find(once).orElseThrow().status()).isNotEqualTo("FAILED");
		assertThat(store.find(twice).orElseThrow().error()).contains("twice");
	}
}
