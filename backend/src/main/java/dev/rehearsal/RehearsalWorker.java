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
	private final Advisor advisor;
	private final Live live;
	private volatile boolean ready;

	RehearsalWorker(RehearsalStore store, Rehearser rehearser, Advisor advisor, Live live) {
		this.store = store;
		this.rehearser = rehearser;
		this.advisor = advisor;
		this.live = live;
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
		Live.Run run = live.start(job.id());
		Progress progress = new Progress() {

			@Override
			public void phase(Phase phase) {
				store.progress(job.id(), phase);
				run.add(Moment.phase(phase));
			}

			@Override
			public void moment(Moment moment) {
				run.add(moment);
			}
		};
		try {
			Plan plan = job.saferFor() != null && job.explanation() == null ? saferPlan(job, progress) : job.plan();
			store.done(job.id(), rehearser.rehearse(plan, progress));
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
		finally {
			run.end();
		}
	}

	private Plan saferPlan(RehearsalStore.Job job, Progress progress) {
		progress.phase(Phase.SUGGESTING);
		Advisor.Advice advice = advisor.suggest(store.find(job.saferFor()).orElseThrow(),
				store.suggestions(job.saferFor()).stream().filter(earlier -> earlier.explanation() != null).toList());
		if (advice.migration().isBlank()) {
			store.suggested(job.id(), job.plan(), advice.explanation());
			throw new RehearsalException("No SQL can make this change safe on its own.");
		}
		Plan plan = job.plan().withMigration(advice.migration(), false);
		store.suggested(job.id(), plan, advice.explanation());
		return plan;
	}
}
