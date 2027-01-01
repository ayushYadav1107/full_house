[Full House](../README.md) / Getting started

# Getting started

You need [Docker](https://www.docker.com/products/docker-desktop/) (running), Java 21 and Node 26. Start every step in the
folder of this project.

```mermaid
flowchart LR
    B([Your browser]) --> F["The app<br/>localhost:5173"] --> S["The server<br/>localhost:8080"]
    S --> P[("PostgreSQL<br/>saved results")]
    S -- "starts one per rehearsal" --> T[("PostgreSQL<br/>throwaway")]
    S -. "optional" .-> A["AI model<br/>localhost:11434"]
```

## Start it

**1. The database that stores the results**

```sh
docker compose up -d --wait
```

**2. The server.** It is ready when it says `Started Application`. Leave it running.

```powershell
# Windows
cd backend
.\gradlew.bat bootRun
```

```sh
# macOS and Linux
cd backend
./gradlew bootRun
```

**3. The app, in a second terminal**

```sh
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173** and pick an example. You watch the rehearsal while it happens: who is waiting right now, and
for what.

![A live rehearsal: a one-line change waits for a slow query, hundreds of requests pile up behind it, and the verdict appears](images/live.gif)

## Stop it

Press <kbd>Ctrl</kbd> + <kbd>C</kbd> in both terminals, then run `docker compose down`. Your results are kept.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "The rehearsal could not run. Check that Docker is running" | Docker Desktop needs a moment after it opens. Wait until it says that it is running, and try again |
| The first rehearsal takes much longer | It downloads PostgreSQL 18 once |
| A port is already in use | Another program uses 5173, 8080 or 5434. Stop that one first |

## Add an AI model

When a change goes badly, the app can ask an AI model for a [safer version](safer-versions.md#with-an-ai-model-on-your-computer).
Everything else works without one. By default the model runs on your own computer with [Ollama](https://ollama.com): free, no
account, and your SQL stays on your machine. With Ollama running, get the model once:

```sh
ollama pull qwen2.5-coder:7b
```

Any service with an OpenAI-style chat API works too, such as Google Gemini or Groq, which both have a free plan with limits.
Create a key there and set these before you start the server. Your SQL and the measured result are then sent to that
company, under its terms.

| | `AI_URL` | `AI_MODEL` | `AI_KEY` |
| --- | --- | --- | --- |
| Ollama (default) | `http://localhost:11434/v1` | `qwen2.5-coder:7b` | not needed |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | a model from their list | your key |
| Groq | `https://api.groq.com/openai/v1` | a model from their list | your key |

The app asks the model to answer without thinking first, because on a laptop that takes minutes. With a faster service, set
`AI_EFFORT` to `low`, `medium` or `high`, or to `default` if the service does not accept the setting.

---

Next: [Use it on pull requests](pull-requests.md)
