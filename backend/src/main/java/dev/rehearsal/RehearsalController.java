package dev.rehearsal;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@RequestMapping("/api/rehearsals")
class RehearsalController {

	private final RehearsalStore store;
	private final Live live;

	RehearsalController(RehearsalStore store, Live live) {
		this.store = store;
		this.live = live;
	}

	@PostMapping
	@ResponseStatus(HttpStatus.ACCEPTED)
	Map<String, UUID> add(@Valid @RequestBody Plan plan) {
		return Map.of("id", store.add(plan));
	}

	@GetMapping
	List<RehearsalStore.Summary> newest() {
		return store.newest();
	}

	@GetMapping("/{id}")
	RehearsalStore.Rehearsal one(@PathVariable UUID id) {
		return store.find(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
	}

	/** The rehearsal while it runs. "No content" if it is not running, which also tells the browser not to try again. */
	@GetMapping(path = "/{id}/live", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
	ResponseEntity<SseEmitter> live(@PathVariable UUID id, @RequestHeader(name = "Last-Event-ID", required = false) String lastEventId) {
		return live.watch(id, lastEventId).map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
	}

	/** Keeps an AI busy, which may cost money, so it only takes JSON: that stops other websites from sending it with a plain form. */
	@PostMapping(path = "/{id}/suggestion", consumes = MediaType.APPLICATION_JSON_VALUE)
	@ResponseStatus(HttpStatus.ACCEPTED)
	Map<String, UUID> suggest(@PathVariable UUID id) {
		one(id);
		return Map.of("id", store.suggest(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT,
				"There is nothing to improve here, or a safer version is already on its way.")));
	}
}
