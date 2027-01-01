[Full House](../README.md) / The forecast

# The forecast

The website has no server, on purpose: a rehearsal runs any SQL it is given. It shows recordings of real runs instead. Visitors can
still [try their own SQL](https://ayushyadav1107.github.io/full-house/#new), because [`forecast.ts`](../frontend/src/forecast.ts) predicts a
rehearsal inside their browser.

![The forecast in three steps: run the change alone and note its locks, play traffic against them at three speeds, and only give a verdict if all three agree](images/forecast.svg)

[PostgreSQL compiled for the browser](https://pglite.dev) can only do one thing at a time, so nobody can wait for anybody. But it
does tell which tables and rows a change locks, and for how long. Who would have waited for that is calculated.

```mermaid
flowchart LR
    A["Fill<br/>the tables"] --> C["Try every request:<br/>what does it lock?"] --> D["Run the change:<br/>what does it lock,<br/>and for how long?"]
    D --> E["Try the requests<br/>again: do they<br/>still work?"] --> F["Play the traffic<br/>at three speeds"] --> G{"The same<br/>verdict?"}
    G -- yes --> H(["The verdict"])
    G -- no --> I(["Too close to call"])
```

All of this happens in a web worker, so the page stays usable and SQL that never ends can be stopped. Nothing that is typed leaves the
browser.

## How good is it?

For 15 upgrades of real projects it gave the right answer 14 times, and after I fixed a mistake 15 times. For 12 everyday changes it
was right about 11, and not sure about the other one. It is good at telling who gets locked out, and much less good at telling for how
long. [The comparison, with everything it gets wrong](../findings/forecast.md).

It cannot see:

- a database that is busy or waits for its disk
- what `VACUUM FULL` locks, so it refuses that one
- what some functions lock that commit while they work

---

Next: [Real upgrades](../findings/README.md)
