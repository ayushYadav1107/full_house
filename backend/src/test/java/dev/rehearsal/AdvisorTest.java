package dev.rehearsal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import dev.rehearsal.RehearsalStore.Rehearsal;
import dev.rehearsal.Report.Stats;
import dev.rehearsal.Report.Verdict;

/** Talks to a pretend AI service, so it needs no model. */
class AdvisorTest {

	private static final String ADVICE = "It gives up quickly.\\n\\n```sql\\nselect 1;\\nselect 2;\\n```";

	private final JsonMapper json = new JsonMapper();
	private HttpServer server;
	private Advisor advisor;
	private int status = 200;
	private String answer;
	private String secondAnswer;
	private String key;
	private JsonNode asked;

	@BeforeEach
	void start() throws IOException {
		server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
		server.createContext("/", exchange -> {
			asked = json.readTree(exchange.getRequestBody().readAllBytes());
			key = exchange.getRequestHeaders().getFirst("Authorization");
			byte[] body = (secondAnswer != null && asked.at("/messages").size() > 2 ? secondAnswer : answer).getBytes();
			exchange.getResponseHeaders().add("Content-Type", "application/json");
			exchange.sendResponseHeaders(status, body.length);
			exchange.getResponseBody().write(body);
			exchange.close();
		});
		server.start();
		advisor = new Advisor(json, "http://127.0.0.1:" + server.getAddress().getPort() + "/v1", "some-model", "none", "not-a-real-key");
	}

	@AfterEach
	void stop() {
		server.stop(0);
	}

	private void answers(String finishReason, String text) {
		answer = """
				{"choices": [{"index": 0, "finish_reason": "%s", "message": {"role": "assistant", "content": "%s"}}]}"""
			.formatted(finishReason, text);
	}

	private static Rehearsal rehearsal(String migration, String summary) {
		Plan plan = new Plan("test", "create table t (id int)", migration, "select 1", "", 0, 10, 100, true);
		Stats stats = new Stats(1, 1, 0, 1, 1);
		Report report = new Report(Verdict.BLOCKS, summary, null, null, 1, 1, 1, List.of(), List.of(), stats, stats, List.of(),
				new Report.Span(0, 1), null, null,
				new Report.Outcome(List.of("column t.id integer"), List.of("data in t: 10 rows")));
		return new Rehearsal(UUID.randomUUID(), "DONE", null, plan, report, null, OffsetDateTime.now(), null, null, null);
	}

	@Test
	void sendsTheMeasuredResultAndReadsTheAnswer() {
		answers("stop", ADVICE);

		Advisor.Advice advice = advisor.suggest(rehearsal("alter table t add a int", "Everyone waited."),
				List.of(rehearsal("alter table t add b int", "Half of them waited.")));

		assertThat(advice).isEqualTo(new Advisor.Advice("It gives up quickly.", "select 1;\nselect 2;"));
		assertThat(asked.at("/model").asString()).isEqualTo("some-model");
		assertThat(asked.at("/reasoning_effort").asString()).isEqualTo("none");
		assertThat(key).isEqualTo("Bearer not-a-real-key");
		assertThat(asked.at("/messages").toString()).contains("alter table t add a int", "Everyone waited.", "column t.id integer", "data in t: 10 rows",
				"not good enough", "alter table t add b int", "Half of them waited.");
	}

	@Test
	void tellsNoSqlCanHelpFromForgottenSql() {
		answers("stop", "NO SQL\\nChange the app first.");
		assertThat(advisor.suggest(rehearsal("select 1", ""), List.of())).isEqualTo(new Advisor.Advice("Change the app first.", ""));

		answers("stop", "Requests use it.\\n```sql\\nNO SQL\\nChange the app first.\\n```");
		assertThat(advisor.suggest(rehearsal("select 1", ""), List.of()))
			.isEqualTo(new Advisor.Advice("Requests use it.\n\nChange the app first.", ""));

		answers("stop", "My version fills a new column in small steps.");
		assertThatThrownBy(() -> advisor.suggest(rehearsal("select 1", ""), List.of())).hasMessageContaining("left out the SQL");
	}

	@Test
	void asksOnceMoreForForgottenSql() {
		answers("stop", "Here it is: ```sql\\nselect 1;\\n```");
		secondAnswer = answer;
		answers("stop", "It gives up quickly.");
		assertThat(advisor.suggest(rehearsal("select 1", ""), List.of())).isEqualTo(new Advisor.Advice("It gives up quickly.", "select 1;"));
		assertThat(asked.at("/messages/2").toString()).contains("It gives up quickly.");
	}

	@Test
	void showsHowToRewriteATableOnlyWhenTheChangeNeedsIt() {
		answers("stop", ADVICE);
		advisor.suggest(rehearsal("alter table t add a int", ""), List.of());
		assertThat(asked.at("/messages/0").toString()).doesNotContain("example_copy_size");
		advisor.suggest(rehearsal("ALTER TABLE t\n  ALTER COLUMN id TYPE bigint", ""), List.of());
		assertThat(asked.at("/messages/0").toString()).contains("example_copy_size");
	}

	@Test
	void explainsWhyThereIsNoAnswer() {
		Rehearsal original = rehearsal("select 1", "");

		answers("content_filter", "");
		assertThatThrownBy(() -> advisor.suggest(original, List.of())).isInstanceOf(RehearsalException.class)
			.hasMessageContaining("did not finish");
		for (String wrong : List.of("", ADVICE + ADVICE, ADVICE.substring(0, ADVICE.length() - 3))) {
			answers("stop", wrong);
			assertThatThrownBy(() -> advisor.suggest(original, List.of())).hasMessageContaining("not in the form");
		}
		answer = "not json";
		assertThatThrownBy(() -> advisor.suggest(original, List.of())).hasMessageContaining("could not be read");

		answer = """
				{"type": "error", "error": {"type": "some_error", "message": "Something to know"}}""";
		status = 401;
		assertThatThrownBy(() -> advisor.suggest(original, List.of())).hasMessageContaining("did not accept the key");
		status = 404;
		assertThatThrownBy(() -> advisor.suggest(original, List.of())).hasMessageContaining("ollama pull some-model");
		status = 429;
		assertThatThrownBy(() -> advisor.suggest(original, List.of())).hasMessageContaining("limit");
		status = 500;
		assertThatThrownBy(() -> advisor.suggest(original, List.of())).isInstanceOf(RehearsalException.class)
			.hasMessageContaining("error 500");
		server.stop(0);
		assertThatThrownBy(() -> advisor.suggest(original, List.of())).hasMessageContaining("check that it is running");
	}
}
