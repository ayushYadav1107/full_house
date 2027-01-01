[Full House](../README.md) / Working on the code

# Working on the code

| Folder | What is in it |
| --- | --- |
| [`backend`](../backend/src/main/java/dev/rehearsal) | The rehearsal engine, the server and the pull request check |
| [`frontend`](../frontend/src) | The app and the website, with the forecast and the fixed rules |
| [`findings`](../findings) | The 15 real upgrades: their reports, and how to repeat them |
| [`example`](../example) | A small project that uses the pull request check |
| [`action.yml`](../action.yml) | The GitHub Action |

## The engine

The server and the pull request check are two ways into the same class, `Rehearser`:

```mermaid
flowchart LR
    C["RehearsalController<br/>takes your plan"] --> S[("RehearsalStore<br/>the queue")] --> W["RehearsalWorker<br/>one at a time"] --> R["Rehearser<br/>the six steps"]
    K["Check<br/>on pull requests"] --> R
    R --> T["Traffic<br/>sends the requests"]
    R --> O["LockWatcher<br/>sees who waits"]
    R --> D["Schema<br/>compares the result"]
```

Around it: `Advisor` asks the AI for a safer version, `Live` sends the news to everyone who watches, and `Comment` writes what ends up on
a pull request.

## Tests

| What | Run | In |
| --- | --- | --- |
| Everything about the engine (a few minutes, needs Docker but no AI model) | `./gradlew test` | `backend` |
| The app, the forecast and the rules, and all links in these guides | `npm test` | `frontend` |

The published numbers are tested as well: a test fails if the website, the tables and the reports do not say the same.

## What GitHub does

```mermaid
flowchart LR
    P([Push to main]) --> CI["CI<br/>builds and tests everything"]
    P -- "if the frontend changed" --> W["Website<br/>builds and publishes it"]
    R([Pull request]) --> CI
    R -- "if the example changed" --> E["Rehearse migrations<br/>the action, on this project"]
```

## Recording and publishing

| To | Run in `frontend` |
| --- | --- |
| Record the examples on the website again (needs the server and Ollama) | `npm run record` |
| Update the page about real upgrades after changing `findings` | `npm run findings` |
| Calculate the forecasts of the real upgrades again | `npm run forecast` |
| Build the website | `npm run build:demo` |
