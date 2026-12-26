# Migration Rehearsal

Stops database changes from taking websites down.

![The home page replaying a real rehearsal: 722 requests stuck behind one line of SQL](docs/home.jpg)

A database change can pass every test and still cause an outage, because test databases are tiny and nobody is using
them. This tool runs your change on a throwaway PostgreSQL full of rows while requests keep arriving, then shows how
many of those requests would have been stuck, for how long, and why.

## Why this is needed

Adding a column takes milliseconds. It also needs a lock that nobody else may hold, so if a slow report is reading the
table, the change waits for it. Every new request then queues behind the change, and the site stops.

Measured with the first example in the app (1,000,000 rows, 200 requests a second, one laptop, one run each):

| Change | Requests that waited half a second or longer | Longest wait |
| --- | --- | --- |
| Add a column while a 4-second report is running | 722 of 1,218 | 4.0 s |
| The same, giving up after 0.2 seconds with `lock_timeout` | 0 of 450 | 0.2 s |

The second change did not go through, so it has to be tried again later, but no user noticed.

## Run it

You need Docker, Java 21 and Node 26. From this folder:

```sh
docker compose up -d --wait
cd backend && ./gradlew bootRun
```

In a second terminal:

```sh
cd frontend && npm install && npm run dev
```

Open http://localhost:5173 and pick an example.

Tests: `./gradlew test` in `backend` (about a minute and a half, needs Docker) and `npm test` in `frontend`.

## How it works

1. The API saves the plan in PostgreSQL. A worker takes one at a time, so rehearsals do not slow each other down.
2. It starts a new PostgreSQL 18 container and runs your setup SQL to create and fill the tables.
3. Requests start arriving at a steady rate over 20 connections, like an app with a connection pool. After two quiet
   seconds the optional slow query starts, then your change.
4. A watcher checks every 25 ms which locks the change holds and how many requests are stuck.
5. The container is deleted and the report is saved.

Choices worth knowing about:

- **Waits are timed from when a request was due, not from when it was sent.** Users keep arriving while a database is
  stuck. Timing only the requests that got through would hide most of the problem.
- **`fsync` stays on.** Testcontainers turns it off by default, which makes writes look faster than they are.
- **The SQL is treated as hostile.** It runs as an ordinary database user, in a container with limits on memory,
  processors and processes. The rehearsal is stopped after 5 minutes or 5 GB.
- **A crash loses nothing.** Interrupted rehearsals run again when the server restarts, but only once, in case the
  rehearsal itself caused the crash.

The home page replays two real runs, saved in `frontend/src/recordings.json`. To record them again, start the backend and
run `npm run record` in `frontend`.

## Limits

- Results come from your machine and the data you describe, not your production server. Use them to compare changes and
  find locks, not to predict exact times.
- Locks held for less than about 25 ms can be missed.
- There is no sign-in, so the server only accepts connections from the same computer.
- You write the setup SQL and the requests yourself.

## Roadmap

- [x] 1. Rehearse a change under traffic and show the result
- [ ] 2. Suggest a safer version with AI, and rehearse that too, to prove it is better
- [ ] 3. Run on GitHub pull requests and comment with the result
- [ ] 4. Test changes from real open-source projects and publish what was found
- [ ] 5. Put it online
