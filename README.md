# Migration Rehearsal

Stops database changes from taking websites down.

**[Watch it online](https://ayushyadav1107.github.io/migration_rehearsal/)**: recordings of real runs, nothing to install.
Or **[try your own SQL](https://ayushyadav1107.github.io/migration_rehearsal/#new)** there and get a forecast in a few seconds.

[![The home page replaying a real rehearsal: 722 requests stuck behind one line of SQL](frontend/public/preview.png)](https://ayushyadav1107.github.io/migration_rehearsal/)

A database change can pass every test and still cause an outage, because test databases are tiny and nobody is using
them. This tool runs your change on a throwaway PostgreSQL full of rows while requests keep arriving, then shows how
many of those requests would have been stuck, for how long, and why.

## Why this is needed

Adding a column takes milliseconds. It also needs a lock that nobody else may hold, so if a slow report is reading the
table, the change waits for it. Every new request then queues behind the change, and the site stops.

Measured with the first example in the app (1,000,000 rows, 200 requests a second, one laptop, one run each):

| Change | Requests that waited half a second or longer | Longest wait |
| --- | --- | --- |
| Add a column while a 4-second report is running | 722 of 1,214 | 4.0 s |
| The same, giving up after 0.2 seconds with `lock_timeout` | 0 of 453 | 0.2 s |

The second change did not go through, so it has to be tried again later, but no user noticed.

### It happens in real projects

I rehearsed 15 upgrades of [Umami](https://github.com/umami-software/umami) and
[Mattermost](https://github.com/mattermost/mattermost) with their own SQL. 9 of them made people wait or broke the version
that was still running. The slowest one, Umami 2.18, locked its largest table for 70 seconds, and for 113 seconds when I
repeated it. **[See all 15 as charts](https://ayushyadav1107.github.io/migration_rehearsal/#upgrades)** or [read what was found](findings/README.md), including where my
own safer version still falls short.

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

Open http://localhost:5173 and pick an example. You watch the rehearsal while it happens: who is waiting right now, and for
what.

![A live rehearsal: a one-line change waits for a slow query, hundreds of requests pile up behind it, and the verdict appears](docs/live.gif)

### Safer versions

When a change goes badly, the app can ask an AI model for a safer version and rehearse that one too. By default the model
runs on your own computer with [Ollama](https://ollama.com): free, no account, and your SQL stays on your machine.
Everything else works without it. With Ollama running, get the model once:

```sh
ollama pull qwen2.5-coder:7b
```

Measured with this model on a laptop with a 6 GB graphics card, asking three separate times per example. "Solved" means
that the new version was rehearsed, nobody waited, and it left the same tables and data behind:

| Change | Solved on the first try | Waited half a second or longer, before | After |
| --- | --- | --- | --- |
| Add a column while a 4-second report is running | 3 of 3 | 728 to 738 requests | 0 |
| Change the type of a column | 3 of 3 | 93 to 177 requests | 0 |
| Add an index (4,000,000 rows) | 3 of 3 | 86 to 130 requests | 0 |

For the fourth example, removing a column that is still used, it said all three times that the application has to stop
using the column first, which is right. The instructions to the model were tuned on these same examples, so expect less on
changes of your own. A wrong answer is caught by the rehearsal, and you can ask for another version.

Any service with an OpenAI-style chat API works, such as Google Gemini or Groq, which
both have a free plan with limits. Create a key there and set these before you start the backend. Your SQL and the measured
result are then sent to that company, under its terms.

| | `AI_URL` | `AI_MODEL` | `AI_KEY` |
| --- | --- | --- | --- |
| Ollama (default) | `http://localhost:11434/v1` | `qwen2.5-coder:7b` | not needed |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | a model from their list | your key |
| Groq | `https://api.groq.com/openai/v1` | a model from their list | your key |

The app asks the model to answer without thinking first, because on a laptop that takes minutes. With a faster service, set
`AI_EFFORT` to `low`, `medium` or `high`, or to `default` if the service does not accept the setting.

### On pull requests

The rehearsal also runs as a GitHub Action. When a pull request adds a migration, the action builds the database as it is
on the main branch, rehearses the new migration under traffic, and comments with the result. The check fails if users
would be blocked, requests would break, or the migration does not go through. A new push updates the same comment. It
needs no server and no account.

[![The comment on a pull request: 736 of 1,220 requests waited half a second or longer](docs/comment.png)](https://github.com/ayushYadav1107/migration_rehearsal/pull/5)

That is a real run. See it on [the pull request](https://github.com/ayushYadav1107/migration_rehearsal/pull/5), which stays open as a demo.

Add `.github/workflows/rehearse.yml` to your project, with the path to your own migrations:

```yaml
on:
  pull_request:
    paths: ['db/migrations/**']
permissions:
  contents: read
  pull-requests: write
jobs:
  rehearse:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 2
      - uses: ayushYadav1107/migration_rehearsal@main
        with:
          migrations: db/migrations
```

Then add a folder called `rehearsal` with these files. There is a complete example in [`example`](example).

| File | What it holds |
| --- | --- |
| `seed.sql` | Fills the tables. `:rows` is the number of rows, 1,000,000 unless you set `rows` in the workflow |
| `requests.sql` | What your app normally asks the database. `:id` becomes a random number from 1 to `:rows` |
| `slow.sql` | Optional: a slow query, such as a report, that is already running when the migration starts |

[`action.yml`](action.yml) lists the other settings. Good to know:

- Migrations have to be plain `.sql` files. They run in the order of the numbers in their names, each in its own
  transaction, unless the file uses `CONCURRENTLY`, `COMMIT` or `VACUUM`. Files that undo a migration are skipped, and
  changes to old migrations are ignored.
- Your three files are read from the main branch, because that is what is running while the migration is made.
- On pull requests from forks, GitHub does not allow a comment. The result is on the summary page of the run instead.
- Every run builds the action from source first, which adds some time.

### When a change has to wait

Many changes need a table for only a moment, but wait behind whatever is using it, and everyone else then waits behind
them. This gives up after 0.1 seconds, lets the others through, and tries again. Replace the `alter table` line with
your own:

```sql
do $$
begin
  for attempt in 1..200 loop
    begin
      set local lock_timeout = '100ms';
      alter table orders add column note text;
      return;
    exception when lock_not_available then
      perform pg_sleep(0.3);
    end;
  end loop;
  raise exception 'Could not get the lock';
end $$;
```

Measured with the pull request check on [`example`](example), one run each on one laptop: 735 of 1,226 requests waited
half a second or longer with the plain `alter table`, and 0 of 1,218 with this version.

## Tests

`./gradlew test` in `backend` (a few minutes, needs Docker but no AI model) and `npm test` in `frontend`.

## How it works

1. The API saves the plan in PostgreSQL. A worker takes one at a time, so rehearsals do not slow each other down.
2. It starts a new PostgreSQL 18 container and runs your setup SQL to create and fill the tables.
3. Requests start arriving at a steady rate over 20 connections, like an app with a connection pool. After two quiet
   seconds the optional slow query starts, then your change.
4. A watcher checks every 25 ms which tables and rows the change has locked and how many requests are stuck. Browsers get
   what is new five times a second over server-sent events.
5. The change runs once more on a fresh copy without requests, to record which tables and data it is meant to leave behind.
   Pull requests skip this, because there is nothing to compare with.
6. The container is deleted and the report is saved.

For a safer version, the AI gets the plan and the measured result, and returns new SQL. That SQL goes through the same six
steps. If it is not good enough, the next try is told what was tried and what happened.

Choices worth knowing about:

- **The AI is never taken at its word.** A suggestion only counts as good if no request was held up or failed, and if it
  leaves the same tables and the same data behind as the original. This is not theory: while this was being built, a small
  model "fixed" a slow change by emptying the table first. It was fast, nobody waited, and every row was gone.
- **Waits are timed from when a request was due, not from when it was sent.** Users keep arriving while a database is
  stuck. Timing only the requests that got through would hide most of the problem.
- **Watching does not change the result.** The rehearsal only adds to a list in memory, and every viewer reads that list on
  a thread of its own, so a slow browser cannot hold up a measurement. Whoever joins late or reconnects first gets what they
  missed. A test checks that the live updates add up to exactly the final report.
- **`fsync` stays on.** Testcontainers turns it off by default, which makes writes look faster than they are.
- **The SQL is treated as hostile.** It runs as an ordinary database user, in a container with limits on memory,
  processors and processes. The rehearsal is stopped after 5 minutes or 5 GB.
- **A crash loses nothing.** Interrupted rehearsals run again when the server restarts, but only once, in case the
  rehearsal itself caused the crash.

The website is the same frontend without a server (`npm run build:demo`). It shows one real run of every example and the
AI's first answer, good or bad, saved in `frontend/src/recordings.json`. To record them again, start the backend and Ollama,
then run `npm run record` in `frontend`. There is no public server on purpose: it runs any SQL it is given.

Visitors can still try their own SQL, because `frontend/src/forecast.ts` predicts a rehearsal without a server. It runs the
change in [PostgreSQL compiled for the browser](https://pglite.dev), which can only do one thing at a time. So it notes every
lock the change takes and which rows it touches, and calculates who would have waited for that. It runs in a web worker:
the page stays usable, and SQL that never ends can be stopped. Nothing that is typed leaves the browser. If a server twice
as fast or half as fast would get another answer, the page says "too close to call" instead of giving one.
[I compared it with the 15 real upgrades](findings/README.md#can-it-be-predicted-in-a-browser).

The page about real upgrades is made from the reports in `findings`. After changing them, run `npm run findings` in
`frontend`. A test fails if the two differ.

## Limits

- Results come from your machine and the data you describe, not your production server. Use them to compare changes and
  find locks, not to predict exact times.
- Locks held for less than about 25 ms can be missed.
- There is no sign-in, so the server only accepts connections from the same computer.
- Two versions are compared by their columns, constraints, indexes, triggers, functions and rows. Function bodies,
  permissions and storage settings are not compared. If a change fills in random values or the current time, the data
  differs on every run and is reported as different.
- You write the setup SQL and the requests yourself.

## Roadmap

- [x] 1. Rehearse a change under traffic and show the result
- [x] 2. Suggest a safer version with AI, and rehearse that too, to prove it is better
- [x] 3. Run on GitHub pull requests and comment with the result
- [x] 4. Test changes from real open-source projects and [publish what was found](findings/README.md)
- [x] 5. [Put it online](https://ayushyadav1107.github.io/migration_rehearsal/), as recordings of real runs
- [x] 6. [Show the upgrades of real projects](https://ayushyadav1107.github.io/migration_rehearsal/#upgrades) there too
- [x] 7. [Let visitors try their own SQL](https://ayushyadav1107.github.io/migration_rehearsal/#new) there, with a forecast
