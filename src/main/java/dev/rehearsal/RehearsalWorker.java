package dev.rehearsal;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Runs waiting rehearsals one at a time, so that they do not slow each other down and spoil the measurements.
 */
@Component
class RehearsalWorker {

	private static final Logger log = LoggerFactory.getLogger(RehearsalWorker.class);

	private final RehearsalStore store;
	private final Rehearser rehearser;
	private volatile boolean ready;

	RehearsalWorker(RehearsalStore store, Rehearser rehearser) {
		this.store = store;
		this.rehearser = rehearser;
	}

	// ponytail: assumes one server. With more, give RUNNING rows a heartbeat and recover only the stale ones.
	@EventListener(ApplicationReadyEvent.class)
	void start() {
		store.recover();
		ready = true;
	}

	@Scheduled(fixedDelay = 500)
	void runNext() {
		if (ready) {
			store.take().ifPresent(this::run);
		}
	}

	private void run(RehearsalStore.Job job) {
		try {
			store.done(job.id(), rehearser.rehearse(job.plan(), phase -> store.progress(job.id(), phase)));
		}
		catch (RehearsalException ex) {
			if (!Thread.currentThread().isInterrupted()) { // shutting down: leave it for the next start
				store.failed(job.id(), ex.getMessage());
			}
		}
		catch (RuntimeException ex) {
			log.error("Rehearsal {} could not run", job.id(), ex);
			store.failed(job.id(), "The rehearsal could not run. Check that Docker is running, then try again.");
		}
	}
}
