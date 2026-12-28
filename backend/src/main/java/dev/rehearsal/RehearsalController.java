package dev.rehearsal;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/rehearsals")
class RehearsalController {

	private final RehearsalStore store;

	RehearsalController(RehearsalStore store) {
		this.store = store;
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

	/** Keeps an AI busy, which may cost money, so it only takes JSON: that stops other websites from sending it with a plain form. */
	@PostMapping(path = "/{id}/suggestion", consumes = MediaType.APPLICATION_JSON_VALUE)
	@ResponseStatus(HttpStatus.ACCEPTED)
	Map<String, UUID> suggest(@PathVariable UUID id) {
		one(id);
		return Map.of("id", store.suggest(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT,
				"There is nothing to improve here, or a safer version is already on its way.")));
	}
}
