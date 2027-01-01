[Full House](../README.md) / Safer versions

# Safer versions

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

## An example

Changing the type of a column makes PostgreSQL write the whole table again, while nobody can use it. Done in parts, the table is
only closed for two short moments. [Play with it on the website](https://ayushyadav1107.github.io/full-house/#how-it-works).

![Four steps: add an empty column with the new type, copy every new write into it, fill in the old rows 5,000 at a time, and swap the two columns](images/safe-change.svg)

Measured twice with a million rows: 47 and 130 requests were stuck when done directly, and none when done like this. It took
about six seconds instead of one.

## With fixed rules, on the website

[`rewrite.ts`](../frontend/src/rewrite.ts) needs no AI, so the same change always gives the same answer. It first makes the change on
a small copy, because the text alone does not tell whether PostgreSQL has to write the whole table again. Where no rule fits, the
page says so.

| The change | What the rules do instead |
| --- | --- |
| Needs the table for a moment | Try for 0.1 seconds, let the others through, try again |
| Adds or drops an index | `concurrently` |
| Adds a check or a foreign key | `not valid` first, then `validate` |
| Updates or deletes many rows | 5,000 rows at a time |
| Changes the type of a column | Fill a new column next to the old one, then swap the two at once |

I rehearsed eight changes that were rewritten like this, twice each, and nobody was stuck in any of the 16 runs. The price is time:
changing or filling rows in small steps took 1.5 to 8 times as long.
[All eight, and what the rules cannot do](../findings/safer-versions.md).

## With an AI model, on your computer

The model gets your plan and the measured result, and returns new SQL. If that is not good enough, the next try is told what was
tried and what happened. [How to set it up](getting-started.md#add-an-ai-model).

```mermaid
sequenceDiagram
    participant Y as You
    participant S as Server
    participant A as AI model
    participant D as Throwaway PostgreSQL
    Y->>S: Find a safer version
    S->>A: Your SQL, what was measured, and earlier tries
    A-->>S: New SQL, and why it should be better
    Note over S: Saved first, so a crash<br/>does not ask twice
    S->>D: The same rehearsal again
    D-->>S: Who waited, and what the tables look like
    S-->>Y: Both results next to each other
```

Measured with `qwen2.5-coder:7b` on a laptop with a 6 GB graphics card, asking three separate times per example. "Solved" means
that the new version was rehearsed, nobody waited, and it left the same tables and data behind:

| Change | Solved on the first try | Waited half a second or longer, before | After |
| --- | :---: | ---: | ---: |
| Add a column while a 4-second report is running | 3 of 3 | 728 to 738 requests | 0 |
| Change the type of a column | 3 of 3 | 93 to 177 requests | 0 |
| Add an index (4,000,000 rows) | 3 of 3 | 86 to 130 requests | 0 |

For the fourth example, removing a column that is still used, it said all three times that the application has to stop
using the column first, which is right. The instructions to the model were tuned on these same examples, so expect less on
changes of your own. A wrong answer is caught by the rehearsal, and you can ask for another version.

---

Next: [The forecast](forecast.md)
