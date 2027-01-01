<div align="center">

# Migration Rehearsal

**Stops database changes from taking websites down.**

[![CI](https://github.com/ayushYadav1107/migration_rehearsal/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ayushYadav1107/migration_rehearsal/actions/workflows/ci.yml)
![Java 21](https://img.shields.io/badge/Java-21-0b6b5e)
![Spring Boot 4](https://img.shields.io/badge/Spring_Boot-4-0b6b5e)
![React 19](https://img.shields.io/badge/React-19-0b6b5e)
![TypeScript](https://img.shields.io/badge/TypeScript-7-0b6b5e)
![PostgreSQL 18](https://img.shields.io/badge/PostgreSQL-18-0b6b5e)

**[Watch it online](https://ayushyadav1107.github.io/migration_rehearsal/)** ·
**[Try your own SQL](https://ayushyadav1107.github.io/migration_rehearsal/#new)** ·
[Start it](#start-it-on-your-computer) ·
[Use it on pull requests](#use-it-on-pull-requests) ·
[How it works](#how-it-works) ·
[What I found](findings/README.md)

[![The home page replaying a real rehearsal: 722 requests stuck behind one line of SQL](frontend/public/preview.png)](https://ayushyadav1107.github.io/migration_rehearsal/)

</div>

A database change can pass every test and still cause an outage, because test databases are tiny and nobody is using
them. This tool runs your change on a throwaway PostgreSQL full of rows while requests keep arriving, then shows how
many of those requests would have been stuck, for how long, and why.

## The problem

Adding a column takes milliseconds. It also needs a lock that nobody else may hold, so if a slow report is reading the
table, the change waits for it. Every new request then queues behind the change, and the site stops.

```mermaid
sequenceDiagram
    participant R as Slow report
    participant T as Table "orders"
    participant C as Your change
    participant U as Your users
    R->>T: Reads for 4 seconds
    C->>T: alter table orders add column note text
    Note over T,C: Needs the table for itself,<br/>so it waits for the report
    U->>T: select, update, select, ...
    Note over T,U: Nobody may overtake the change,<br/>so everyone waits behind it
    T-->>R: Done
    T-->>C: Done, after a few milliseconds of work
    T-->>U: Answers, up to 4 seconds late
```

Measured with the first example in the app (1,000,000 rows, 200 requests a second, one laptop, one run each):

| Change | Requests that waited half a second or longer | Longest wait |
| --- | ---: | ---: |
| Add a column while a 4-second report is running | **722** of 1,214 | 4.0 s |
| The same, giving up after 0.2 seconds with `lock_timeout` | **0** of 453 | 0.2 s |

The second change did not go through, so it has to be [tried again](#when-a-change-has-to-wait), but no user noticed.

**It happens in real projects.** I rehearsed 15 upgrades of [Umami](https://github.com/umami-software/umami) and
[Mattermost](https://github.com/mattermost/mattermost) with their own SQL. 9 of them made people wait or broke the version
that was still running. The slowest one, Umami 2.18, locked its largest table for 70 seconds, and for 113 seconds when I
repeated it. [See all 15 as charts](https://ayushyadav1107.github.io/migration_rehearsal/#upgrades) or
[read what was found](findings/README.md), including where my own safer version still falls short.

## Three ways to use it

| | On the website | On your computer | On pull requests |
| --- | --- | --- | --- |
| **Good for** | A first look | Trying a change before you commit it | Catching every risky change of a team |
| **You need** | Nothing | Docker, Java 21, Node 26 | A repository on GitHub |
| **The numbers are** | A forecast | Measured | Measured |
| **Safer version** | Written by fixed rules | Written by an AI model, then rehearsed | Advice in the comment |
| **Start here** | [Try your own SQL](https://ayushyadav1107.github.io/migration_rehearsal/#new) | [Start it](#start-it-on-your-computer) | [Set it up](#use-it-on-pull-requests) |

## Start it on your computer

You need [Docker](https://www.docker.com/products/docker-desktop/) (running), Java 21 and Node 26. Start every step in the
folder of this project.

**1. The database that stores the results**

```sh
docker compose up -d --wait
```

**2. The backend.** It is ready when it says `Started Application`. Leave it running.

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

![A live rehearsal: a one-line change waits for a slow query, hundreds of requests pile up behind it, and the verdict appears](docs/live.gif)

To stop, press <kbd>Ctrl</kbd> + <kbd>C</kbd> in both terminals, then run `docker compose down`. Your results are kept.

## Use it on pull requests

The rehearsal also runs as a GitHub Action, without a server or an account. It builds the database as it is on the main
branch, rehearses the new migration under traffic, and comments with the result. A new push updates the same comment.

```mermaid
flowchart LR
    PR([Pull request]) --> NEW{Adds a .sql<br/>migration?}
    NEW -- no --> SKIP["Nothing to test.<br/>🟡 Warns if other files<br/>were added"] --> PASS
    NEW -- yes --> BUILD[Build the database<br/>of the main branch] --> RUN[Run the new migration<br/>under traffic]
    RUN --> OK["🟢 Nobody notices<br/>🟡 Slower, without a lock"] --> PASS([Check passes])
    RUN --> BAD["🔴 Blocks users<br/>🔴 Breaks the app<br/>🟡 Does not go through"] --> FAIL([Check fails])
    classDef good fill:#0b6b5e,stroke:#0b6b5e,color:#ffffff
    classDef bad fill:#b3341c,stroke:#b3341c,color:#ffffff
    class PASS good
    class FAIL bad
```

[![The comment on a pull request: 736 of 1,220 requests waited half a second or longer](docs/comment.png)](https://github.com/ayushYadav1107/migration_rehearsal/pull/5)

That is a real run. See it on [the pull request](https://github.com/ayushYadav1107/migration_rehearsal/pull/5), which stays open as a demo.

### Which pull requests it works on

Any pull request that adds a migration for **PostgreSQL** as a plain **`.sql` file**, in a repository that has this action.

| Your project | Works? | |
| --- | :---: | --- |
| Flyway, Prisma, Drizzle, golang-migrate | ✅ | Set `migrations` to their folder. Files that undo a migration are skipped |
| goose, dbmate | ✅ | Both keep up and down in one file. Only the part that goes up is run |
| Plain numbered `.sql` files | ✅ | They run in the order of the numbers in their names |
| A pull request without a new migration | ✅ | Nothing to rehearse, so the check passes. Changes to old files are ignored |
| Migrations in code, such as Django | ❌ | The check only reads `.sql` files. It passes, but warns in a comment that **nothing was tested**. Let your tool write the SQL of every migration to a file |
| Another database, such as MySQL | ❌ | The change runs on PostgreSQL 18, which does not understand its SQL |
| Extensions that PostgreSQL does not come with, such as `vector` | ❌ | The change does not go through. Included ones such as `pgcrypto` work |

I checked this with a small sample project for every tool, database and extension named here.

### Set it up

**1.** Add `.github/workflows/rehearse.yml` to your project, with the path to your own migrations:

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

**2.** Add a folder called `rehearsal` with these files. There is a complete example in [`example`](example).

| File | What it holds |
| --- | --- |
| `seed.sql` | Fills the tables. `:rows` is the number of rows, 1,000,000 unless you set `rows` in the workflow |
| `requests.sql` | What your app normally asks the database. `:id` becomes a random number from 1 to `:rows` |
| `slow.sql` | Optional: a slow query, such as a report, that is already running when the migration starts |

**3.** Merge both into your main branch. From then on, every pull request that adds a migration is rehearsed.

<details>
<summary><b>Good to know</b></summary>

- [`action.yml`](action.yml) lists the other settings.
- Each migration runs in its own transaction, unless the file uses `CONCURRENTLY`, `COMMIT` or `VACUUM`, or asks for no
  transaction the way goose and dbmate do.
- Your three files are read from the main branch, because that is what is running while the migration is made.
- On pull requests from forks, GitHub does not allow a comment. The result is on the summary page of the run instead.
- Every run builds the action from source first, which adds some time.

</details>

## How it works

![Architecture: pull requests and the app hand a change to the rehearsal engine, which runs it on a throwaway PostgreSQL under traffic. The website makes a forecast inside the browser instead](docs/architecture.svg)

Every rehearsal has six steps. This one is drawn from a real run:

![One rehearsal, second by second: the change waits 4 seconds for a report, and up to 786 requests wait for the change](docs/rehearsal.svg)

1. **Start.** The API saves the plan in PostgreSQL. A worker takes one at a time, so rehearsals do not slow each other
   down, and starts a new PostgreSQL 18 container.
2. **Fill.** Your setup SQL creates and fills the tables.
3. **Warm up.** Requests arrive at a steady rate over 20 connections, like an app with a connection pool.
4. **Change.** After two quiet seconds the optional slow query starts, then your change. A watcher checks every 25 ms which
   tables and rows the change has locked and how many requests are stuck. Browsers get what is new five times a second over
   server-sent events.
5. **Settle.** Requests keep arriving for two more seconds, to see whether everyone recovers.
6. **Compare.** The change runs once more on a fresh copy without requests, to record which tables and data it is meant to
   leave behind. Pull requests skip this, because there is nothing to compare with. Then the container is deleted and the
   report is saved.

The verdict follows from what was measured:

```mermaid
flowchart LR
    A{Did the change<br/>go through?} -- no --> F["🟡 Did not go through"]
    A -- yes --> B{Did requests<br/>get errors?}
    B -- yes --> E["🔴 Breaks the app"]
    B -- no --> C{Did any wait half<br/>a second or longer?}
    C -- no --> S["🟢 Safe"]
    C -- yes --> D{Were any stuck<br/>behind a lock?}
    D -- yes --> L["🔴 Blocks users"]
    D -- no --> W["🟡 Slows users"]
```

### Choices worth knowing about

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

### The website

The website is the same frontend without a server (`npm run build:demo`). There is no public server on purpose: it runs any
SQL it is given. It shows one real run of every example and the AI's first answer, good or bad.

Visitors can still try their own SQL, because [`forecast.ts`](frontend/src/forecast.ts) predicts a rehearsal. It runs the
change in [PostgreSQL compiled for the browser](https://pglite.dev), which can only do one thing at a time. So it notes every
lock the change takes and which rows it touches, and calculates who would have waited for that. Nothing that is typed leaves
the browser. If a server twice as fast or half as fast would get another answer, the page says "too close to call" instead of
giving one. [I compared it with the 15 real upgrades](findings/README.md#can-it-be-predicted-in-a-browser).

## Safer versions

When a change goes badly, the next question is how to do it better. Whoever writes the new version, an AI model or fixed
rules, it has to prove itself the same way:

```mermaid
flowchart LR
    A[Your change<br/>goes badly] --> B[New version<br/>of the SQL]
    B --> C[The same rehearsal,<br/>or the same forecast]
    C --> D{Nobody waits, and<br/>the same tables<br/>and rows?}
    D -- yes --> E([Safer version])
    D -- no --> F[You see what<br/>is different]
    F -. "with AI: try another" .-> B
    classDef good fill:#0b6b5e,stroke:#0b6b5e,color:#ffffff
    class E good
```

### With fixed rules, on the website

[`rewrite.ts`](frontend/src/rewrite.ts) needs no AI, so the same change always gives the same answer. Where no rule fits, the
page says so.

| The change | What the rules do instead |
| --- | --- |
| Needs the table for a moment | Try for 0.1 seconds, let the others through, try again |
| Adds or drops an index | `concurrently` |
| Adds a check or a foreign key | `not valid` first, then `validate` |
| Updates or deletes many rows | 5,000 rows at a time |
| Changes the type of a column | Fill a new column next to the old one, then swap the two at once |

I rehearsed eight of these with the real tool, twice each, and nobody was stuck in any of the 16 runs. The price is time:
changing or filling rows in small steps took 1.5 to 8 times as long. [All eight, and what the rules cannot do](findings/README.md#safer-versions-without-ai).

### With an AI model, on your computer

By default the model runs on your own computer with [Ollama](https://ollama.com): free, no account, and your SQL stays on
your machine. Everything else works without it. With Ollama running, get the model once:

```sh
ollama pull qwen2.5-coder:7b
```

Measured with this model on a laptop with a 6 GB graphics card, asking three separate times per example. "Solved" means
that the new version was rehearsed, nobody waited, and it left the same tables and data behind:

| Change | Solved on the first try | Waited half a second or longer, before | After |
| --- | :---: | ---: | ---: |
| Add a column while a 4-second report is running | 3 of 3 | 728 to 738 requests | 0 |
| Change the type of a column | 3 of 3 | 93 to 177 requests | 0 |
| Add an index (4,000,000 rows) | 3 of 3 | 86 to 130 requests | 0 |

For the fourth example, removing a column that is still used, it said all three times that the application has to stop
using the column first, which is right. The instructions to the model were tuned on these same examples, so expect less on
changes of your own. A wrong answer is caught by the rehearsal, and you can ask for another version.

<details>
<summary><b>Use another AI service</b></summary>

Any service with an OpenAI-style chat API works, such as Google Gemini or Groq, which both have a free plan with limits.
Create a key there and set these before you start the backend. Your SQL and the measured result are then sent to that
company, under its terms.

| | `AI_URL` | `AI_MODEL` | `AI_KEY` |
| --- | --- | --- | --- |
| Ollama (default) | `http://localhost:11434/v1` | `qwen2.5-coder:7b` | not needed |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | a model from their list | your key |
| Groq | `https://api.groq.com/openai/v1` | a model from their list | your key |

The app asks the model to answer without thinking first, because on a laptop that takes minutes. With a faster service, set
`AI_EFFORT` to `low`, `medium` or `high`, or to `default` if the service does not accept the setting.

</details>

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

## Limits

- Results come from your machine and the data you describe, not your production server. Use them to compare changes and
  find locks, not to predict exact times.
- Locks held for less than about 25 ms can be missed.
- There is no sign-in, so the server only accepts connections from the same computer.
- Two versions are compared by their columns, constraints, indexes, triggers, functions and rows. Function bodies,
  permissions and storage settings are not compared. If a change fills in random values or the current time, the data
  differs on every run and is reported as different.
- You write the setup SQL and the requests yourself.

## Working on the code

| Folder | What is in it |
| --- | --- |
| [`backend`](backend/src/main/java/dev/rehearsal) | The rehearsal engine, the API and the pull request check |
| [`frontend`](frontend/src) | The app and the website, with the forecast and the fixed rules |
| [`findings`](findings) | The 15 real upgrades: their reports, and how to repeat them |
| [`example`](example) | A small project that uses the pull request check |
| [`action.yml`](action.yml) | The GitHub Action |

| To | Run | In |
| --- | --- | --- |
| Test the backend (a few minutes, needs Docker but no AI model) | `./gradlew test` | `backend` |
| Test the frontend | `npm test` | `frontend` |
| Record the examples on the website again (needs the backend and Ollama) | `npm run record` | `frontend` |
| Update the page about real upgrades after changing `findings` | `npm run findings` | `frontend` |

<details>
<summary><b>What is done so far</b></summary>

- [x] 1. Rehearse a change under traffic and show the result
- [x] 2. Suggest a safer version with AI, and rehearse that too, to prove it is better
- [x] 3. Run on GitHub pull requests and comment with the result
- [x] 4. Test changes from real open-source projects and [publish what was found](findings/README.md)
- [x] 5. [Put it online](https://ayushyadav1107.github.io/migration_rehearsal/), as recordings of real runs
- [x] 6. [Show the upgrades of real projects](https://ayushyadav1107.github.io/migration_rehearsal/#upgrades) there too
- [x] 7. [Let visitors try their own SQL](https://ayushyadav1107.github.io/migration_rehearsal/#new) there, with a forecast
- [x] 8. Write a safer version of it with fixed rules, without AI

</details>
