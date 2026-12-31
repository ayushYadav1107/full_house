package dev.rehearsal;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import org.junit.jupiter.api.Test;

class LiveTest {

	private final Live live = new Live();

	@Test
	void givesLatecomersWhatTheyMissedAndWaitsForMore() throws Exception {
		Live.Run run = live.start(UUID.randomUUID());
		Moment first = Moment.phase(Phase.STARTING);
		Moment second = Moment.phase(Phase.FILLING);
		run.add(first);
		run.add(second);

		assertThat(run.after(0, 0)).containsExactly(first, second);
		assertThat(run.after(1, 0)).containsExactly(second);
		assertThat(run.after(2, 10)).as("nothing new yet").isEmpty();

		CompletableFuture<List<Moment>> waiting = CompletableFuture.supplyAsync(() -> {
			try {
				return run.after(2, 60_000);
			}
			catch (InterruptedException ex) {
				throw new IllegalStateException(ex);
			}
		});
		Moment third = Moment.phase(Phase.CHANGING);
		run.add(third);
		assertThat(waiting).succeedsWithin(Duration.ofSeconds(5)).isEqualTo(List.of(third));

		run.end();
		assertThat(run.after(3, 60_000)).as("does not wait once it is over").isEmpty();
	}

	@Test
	void showsOnlyTheRehearsalThatIsRunning() {
		UUID id = UUID.randomUUID();
		assertThat(live.watch(id, null)).isEmpty();
		live.start(id).end();
		assertThat(live.watch(id, "rubbish")).isPresent();
		live.start(UUID.randomUUID());
		assertThat(live.watch(id, null)).isEmpty();
	}

	@Test
	void countsArrivalsLikeTheRequestsThemselves() {
		for (int perSecond : List.of(10, 70, 200, 300, 1000)) {
			try (Traffic traffic = new Traffic(List.of(), List.of("select 1"), 1, perSecond)) {
				for (int ms = 0; ms < 3000; ms += 7) {
					int arrived = traffic.arrivedBy(ms);
					assertThat(traffic.arrivalOf(arrived - 1)).isLessThanOrEqualTo(ms);
					assertThat(traffic.arrivalOf(arrived)).isGreaterThanOrEqualTo(ms);
				}
			}
		}
	}
}
