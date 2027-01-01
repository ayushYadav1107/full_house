[Full House](../README.md) / How it works

# How it works

**[Click through it, step by step](https://ayushyadav1107.github.io/full-house/#how-it-works)** on the website, or read on.

[![Architecture: pull requests and the app hand a change to the rehearsal engine, which runs it on a throwaway PostgreSQL under traffic. The website makes a forecast inside the browser instead](images/architecture.svg)](https://ayushyadav1107.github.io/full-house/#how-it-works)

## The six steps of a rehearsal

This one is drawn from a real run:

![One rehearsal, second by second: the change waits 4 seconds for a report, and up to 786 requests wait for the change](images/rehearsal.svg)

1. **Start.** The server saves the plan in PostgreSQL. A worker takes one at a time, so rehearsals do not slow each other
   down, and starts a new PostgreSQL 18 container.
2. **Fill.** Your setup SQL creates and fills the tables.
3. **Warm up.** Requests arrive at a steady rate over 20 connections, like an app with a connection pool.
4. **Change.** After two quiet seconds the optional slow query starts, then your change. A watcher checks every 25 ms which
   tables and rows the change has locked and how many requests are stuck.
5. **Settle.** Requests keep arriving for two more seconds, to see whether everyone recovers.
6. **Compare.** The change runs once more on a fresh copy without requests, to record which tables and data it is meant to
   leave behind. Pull requests skip this, because there is nothing to compare with. Then the container is deleted and the
   report is saved.

## The verdict

It follows from what was measured:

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

## Nothing gets lost

Every rehearsal is a row in PostgreSQL, and the queue is that same table. If the server stops in the middle, the rehearsal runs
again at the next start, but only once, in case the rehearsal itself caused the crash.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Queued: plan saved
    Queued --> Running: oldest first
    Running --> Done: report saved
    Running --> Queued: server stopped once
    Running --> Failed: server stopped twice,<br/>or it cannot be rehearsed
    Done --> [*]
    Failed --> [*]
```

<details>
<summary><b>What is stored</b></summary>

```mermaid
erDiagram
    rehearsals ||--o{ rehearsals : "has safer versions"
    rehearsals {
        uuid id PK
        jsonb plan "tables, change, requests, traffic"
        text status "queued, running, done or failed"
        text phase "how far it has got"
        int attempts "two at most"
        jsonb report "only when it is done"
        text error "only when it failed"
        uuid safer_for FK "the rehearsal it should improve on"
        text explanation "what the AI did differently"
        timestamptz created_at
    }
```

</details>

## Watching it live

Whoever watches must not change the result. So the rehearsal only adds to a list in memory, and every viewer reads that list on a
thread of its own. A slow browser cannot hold up a measurement, and whoever joins late or reconnects first gets what they missed.

```mermaid
sequenceDiagram
    participant R as Rehearsal
    participant L as List in memory
    participant T as Thread of one viewer
    participant B as Browser
    R->>L: What is new, five times a second
    Note over R,L: Never waits for anybody
    B->>T: I want to watch
    T->>L: Everything so far
    T-->>B: Numbered events
    Note over T,B: The connection breaks
    B->>T: I have seen number 41
    T->>L: Everything after 41
    T-->>B: What was missed, then the rest
```

A test checks that the live updates add up to exactly the final report.

## Choices worth knowing about

- **The AI is never taken at its word.** A suggestion only counts as good if no request was held up or failed, and if it
  leaves the same tables and the same data behind as the original. This is not theory: while this was being built, a small
  model "fixed" a slow change by emptying the table first. It was fast, nobody waited, and every row was gone.
- **Waits are timed from when a request was due, not from when it was sent.** Users keep arriving while a database is
  stuck. Timing only the requests that got through would hide most of the problem.
- **`fsync` stays on.** Testcontainers turns it off by default, which makes writes look faster than they are.
- **The SQL is treated as hostile.** It runs as an ordinary database user, in a container with limits on memory,
  processors and processes. The rehearsal is stopped after 5 minutes or 5 GB.

## Limits

- Results come from your machine and the data you describe, not your production server. Use them to compare changes and
  find locks, not to predict exact times.
- Locks held for less than about 25 ms can be missed.
- There is no sign-in, so the server only accepts connections from the same computer.
- Two versions are compared by their columns, constraints, indexes, triggers, functions and rows. Function bodies,
  permissions and storage settings are not compared. If a change fills in random values or the current time, the data
  differs on every run and is reported as different.
- You write the setup SQL and the requests yourself.

---

Next: [Who has to wait](locks.md)
