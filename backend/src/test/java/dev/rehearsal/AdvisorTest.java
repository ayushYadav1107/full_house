package dev.rehearsal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

import com.anthropic.client.okhttp.AnthropicOkHttpClient;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import dev.rehearsal.RehearsalStore.Rehearsal;
import dev.rehearsal.Report.Stats;
import dev.rehearsal.Report.Verdict;

/** Talks to a pretend Claude, so it needs no account and costs nothing. */
class AdvisorTest {

	private static final String ADVICE = """
			{\\"explanation\\": \\"It gives up quickly.\\", \\"migration\\": \\"select 1\\", \\"inTransaction\\": false}""";

	private final JsonMapper json = new JsonMapper();
	private HttpServer server;
	private Advisor advisor;
	private int status = 200;
	private String answer;
	private String version;
	private JsonNode asked;

	@BeforeEach
	void start() throws IOException {
		server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
		server.createContext("/", exchange -> {
			asked = json.readTree(exchange.getRequestBody().readAllBytes());
			version = exchange.getRequestHeaders().getFirst("anthropic-beta");
			byte[] body = answer.getBytes();
			exchange.getResponseHeaders().add("Content-Type", "application/json");
			exchange.sendResponseHeaders(status, body.length);
			exchange.getResponseBody().write(body);
			exchange.close();
		});
		server.start();
		advisor = new Advisor(AnthropicOkHttpClient.builder()
			.baseUrl("http://127.0.0.1:" + server.getAddress().getPort())
			.apiKey("not-a-real-key")
			.maxRetries(0)
			.build());
	}

	@AfterEach
	void stop() {
		server.stop(0);
	}

	private void answers(String stopReason, String text) {
		answer = """
				{"id": "msg_1", "type": "message", "role": "assistant", "model": "claude-opus-5-6", "stop_reason": "%s",
				 "stop_sequence": null, "usage": {"input_tokens": 1, "output_tokens": 1},
				 "content": [{"type": "text", "text": "%s", "citations": null}]}""".formatted(stopReason, text);
	}

	private static Rehearsal rehearsal(String migration, String summary) {
		Plan plan = new Plan("test", "create table t (id int)", migration, "select 1", "", 0, 10, 100, true);
		Stats stats = new Stats(1, 1, 0, 1, 1);
		Report report = new Report(Verdict.BLOCKS, summary, null, null, 1, 1, 1, List.of(), List.of(), stats, stats, List.of(),
				new Report.Span(0, 1), null, List.of("column t.id integer"));
		return new Rehearsal(UUID.randomUUID(), "DONE", null, plan, report, null, OffsetDateTime.now(), null, null, null);
	}

	@Test
	void sendsTheMeasuredResultAndReadsTheAnswer() {
		answers("end_turn", ADVICE);

		Advisor.Advice advice = advisor.suggest(rehearsal("alter table t add a int", "Everyone waited."),
				List.of(rehearsal("alter table t add b int", "Half of them waited.")));

		assertThat(advice).isEqualTo(new Advisor.Advice("It gives up quickly.", "select 1", false));
		assertThat(asked.at("/model").asString()).isEqualTo("claude-opus-5-6");
		assertThat(asked.at("/fallbacks").asString()).isEqualTo("default");
		assertThat(version).contains("server-side-fallback");
		assertThat(asked.at("/output_config/format/schema/required").size()).isEqualTo(3);
		assertThat(asked.at("/messages").toString()).contains("alter table t add a int", "Everyone waited.", "column t.id integer",
				"not good enough", "alter table t add b int", "Half of them waited.");
	}

	@Test
	void explainsWhyThereIsNoAnswer() {
		Rehearsal original = rehearsal("select 1", "");

		answers("refusal", "");
		assertThatThrownBy(() -> advisor.suggest(original, List.of())).isInstanceOf(RehearsalException.class)
			.hasMessageContaining("did not finish");
		answers("max_tokens", ADVICE.substring(0, 30).replace("\\", ""));
		assertThatThrownBy(() -> advisor.suggest(original, List.of())).isInstanceOf(RehearsalException.class);
		answers("end_turn", "not json");
		assertThatThrownBy(() -> advisor.suggest(original, List.of())).isInstanceOf(RehearsalException.class)
			.hasMessageContaining("could not be read");

		answer = """
				{"type": "error", "error": {"type": "some_error", "message": "Something to know"}}""";
		status = 401;
		assertThatThrownBy(() -> advisor.suggest(original, List.of())).hasMessageContaining("not signed in");
		status = 429;
		assertThatThrownBy(() -> advisor.suggest(original, List.of())).hasMessageContaining("busy");
		status = 400;
		assertThatThrownBy(() -> advisor.suggest(original, List.of())).isInstanceOf(RehearsalException.class)
			.hasMessageContaining("Something to know");
		server.stop(0);
		assertThatThrownBy(() -> advisor.suggest(original, List.of())).hasMessageContaining("Could not reach");
	}
}
