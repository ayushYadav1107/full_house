[Full House](../README.md) / Who has to wait

# Who has to wait

A change locks the table it works on. How strongly, and for how long, decides whether anybody notices.
**[Try each of these yourself](https://ayushyadav1107.github.io/full-house/#how-it-works)**.

![Seven changes and who has to wait for them. Adding a column stops reading and writing for a few milliseconds, changing a type stops both until every row is written again, and adding an index stops only writing](images/locks.svg)

A test asks PostgreSQL 18 whether these are really the locks it takes.

## Why a quick change can stop everything

Adding a column is done in milliseconds. But it needs the table to itself, so it has to wait for whatever is using it. And
PostgreSQL serves the line in order: everyone who comes after the change waits behind it, even those who only want to read.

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

The second change did not go through, but no user noticed. So the cure is to give up early, and to try again.

## When a change has to wait

This gives up after 0.1 seconds, lets the others through, and tries again. Replace the `alter table` line with your own:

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

Measured with the pull request check on [`example`](../example), one run each on one laptop: 735 of 1,226 requests waited
half a second or longer with the plain `alter table`, and 0 of 1,218 with this version.

It helps with changes that need the table only for a moment. For those that keep it until every row is done, read on.

---

Next: [Safer versions](safer-versions.md)
