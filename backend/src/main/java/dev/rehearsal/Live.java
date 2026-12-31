package dev.rehearsal;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * Lets browsers watch the rehearsal that is running now.
 * <p>
 * The rehearsal only adds to a list. Everyone who watches reads that list at their own speed, on a thread of their own, so
 * a slow browser cannot hold up the measurements. Whoever comes late, or comes back, first gets what they missed.
 */
// ponytail: kept in memory and one thread per viewer, which is plenty for one computer. With several servers, publish the moments through PostgreSQL.
@Component
class Live {

	private static final long STILL_HERE_MS = 15_000;

	private volatile Run current;
	private volatile boolean closing;

	/** Everything that happened in one rehearsal so far. */
	static class Run {

		private final UUID id;
		/** A rehearsal that is started again after a crash has a new key, so nobody continues in the middle of the old one. */
		private final String key = UUID.randomUUID().toString();
		private final List<Moment> moments = new ArrayList<>();
		private boolean over;

		private Run(UUID id) {
			this.id = id;
		}

		synchronized void add(Moment moment) {
			moments.add(moment);
			notifyAll();
		}

		/** Call when the result can be read. */
		synchronized void end() {
			over = true;
			notifyAll();
		}

		/** Everything after the first moments, waiting for a while if there is nothing new. */
		synchronized List<Moment> after(int seen, long ms) throws InterruptedException {
			if (moments.size() <= seen && !over) {
				wait(ms);
			}
			return List.copyOf(moments.subList(Math.min(seen, moments.size()), moments.size()));
		}

		private synchronized boolean isOver(int seen) {
			return over && seen >= moments.size();
		}

		private synchronized void wake() {
			notifyAll();
		}

		/** How much the sender of this event id has seen. The browser sends it back by itself when it reconnects. */
		private int seen(String lastEventId) {
			if (lastEventId == null || !lastEventId.matches(key + ":\\d{1,9}")) {
				return 0;
			}
			return Integer.parseInt(lastEventId.substring(key.length() + 1)) + 1;
		}
	}

	Run start(UUID id) {
		return current = new Run(id);
	}

	/** Empty if this rehearsal is not the one that is running. */
	Optional<SseEmitter> watch(UUID id, String lastEventId) {
		Run run = current;
		if (run == null || !run.id.equals(id)) {
			return Optional.empty();
		}
		SseEmitter emitter = new SseEmitter(0L); // as long as it takes
		Thread.ofPlatform().daemon().start(() -> send(run, run.seen(lastEventId), emitter));
		return Optional.of(emitter);
	}

	private void send(Run run, int seen, SseEmitter emitter) {
		try {
			while (!closing) {
				if (run.isOver(seen)) {
					emitter.send(SseEmitter.event().name("end").data(""));
					break;
				}
				List<Moment> moments = run.after(seen, STILL_HERE_MS);
				if (moments.isEmpty()) {
					emitter.send(SseEmitter.event().comment("still here")); // also how we notice that nobody is
				}
				for (Moment moment : moments) {
					// "start" tells the browser to forget what it had.
					emitter.send(SseEmitter.event().name(seen == 0 ? "start" : "moment").id(run.key + ":" + seen)
						.data(moment, MediaType.APPLICATION_JSON));
					seen++;
				}
			}
			emitter.complete();
		}
		catch (IOException | IllegalStateException ex) {
			// They closed the page.
		}
		catch (InterruptedException ex) {
			Thread.currentThread().interrupt();
		}
	}

	/** Otherwise the server would wait for everyone who is still watching before it stops. Their browsers will try again. */
	@EventListener(ContextClosedEvent.class)
	void close() {
		closing = true;
		if (current != null) {
			current.wake();
		}
	}
}
