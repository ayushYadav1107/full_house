# What happens when real projects upgrade

I rehearsed 15 upgrades of two open-source projects on a million rows, while 200 requests a second kept arriving.
**9 of the 15 made people wait or broke the version that was still running.** The worst one stopped everyone for more than a minute, twice out of two tries.

The changes and the tables are theirs, taken from their repositories. The rows and the requests are made up. They follow what the
version before each upgrade sends to its database.

**[See them as charts](https://ayushyadav1107.github.io/migration_rehearsal/#upgrades)**

## Umami

A web analytics tool. Its page views, visitors and their details grow with every visit. These are all upgrades since 2.0 that
changed those tables ([their SQL](https://github.com/umami-software/umami/tree/71b7be542490e6b7b342e4cf6873af592fbc1833/prisma/migrations)):

| Upgrade to | Result | Stuck requests | Errors | Longest wait, in both rounds | Why |
| --- | --- | ---: | ---: | ---: | --- |
| [2.3.0](umami/v2.3.0.md) | 🔴 blocks and breaks | 373 of 745 | 148 | 1.6 s, 1.9 s | Renames columns that the old version still writes to |
| [2.5.0](umami/v2.5.0.md) | 🔴 blocks | 2,678 of 2,999 | 0 | 8.2 s, 13.0 s | Builds 17 indexes while nobody can write |
| [2.11.0](umami/v2.11.0.md) | 🔴 blocks and breaks | 8,576 of 8,622 | 1,436 | 34.2 s, 41.1 s | Fills a new column in one go and makes it required, which the old version does not know |
| [2.11.2](umami/v2.11.2.md) | 🔴 breaks | 0 of 485 | 160 | 719 ms, 376 ms | Renames columns that the old version still uses |
| [2.14.0](umami/v2.14.0.md) | 🔴 blocks | 103 of 639 | 0 | 1.2 s, 1.2 s | Builds an index while the table is locked |
| [2.18.0](umami/v2.18.0.md) | 🔴 blocks and breaks | 22,948 of 23,051 | 3,819 | 70.2 s, 112.8 s | Copies a value into every page view, and removes columns that the old version still uses |
| [3.1.0](umami/v3.1.0.md) | 🔴 blocks and breaks | 20 of 537 | 88 | 493 ms, 598 ms | Moves a column that the old version still reads |
| [3.3.0](umami/v3.3.0.md) | 🟢 safe | 0 of 482 | 0 | 149 ms, 147 ms | Small changes |

A request is "stuck" when it waits half a second or longer. "Blocks" means that a lock made requests wait, "breaks" that the old version got
errors. Click a version for its report.

The errors come from the old version, which does not know the changed tables. They only matter if it keeps running during the
upgrade, as on Vercel, where Umami changes the database while the new version is being built. If you stop Umami first, there
are no errors, but it is down for as long as the change takes.

People had reported the two slowest ones:

- **2.11.0** [ran for hours](https://github.com/umami-software/umami/issues/2941) on about 10 million rows.
- **2.18.0** [timed out](https://github.com/umami-software/umami/issues/3428) for one person and
  [ended in a deadlock](https://github.com/umami-software/umami/issues/3462) for another.

### Can it be done better?

Much better, but not perfectly. I wrote [another version of the 2.11.0 change](umami/safer/v2.11.0-safer.sql) that works in small steps:

| | Stuck requests | Errors | Longest wait |
| --- | ---: | ---: | ---: |
| [Theirs](umami/v2.11.0.md) | 8,576 of 8,622 | 1,436 | 41.1 s |
| [Mine](umami/v2.11.0-safer.md) | 2,221 of 8,741 | 0 | 5.4 s |

It gives the same result and never locks the table for long. Still, everything stood still for a few seconds in five of seven runs,
and in the other two nobody was stuck. It was not a lock, neither on the table nor on its rows: they were waiting for the disk.
Pauses between the steps did not cure it, and neither did more memory. So I would still run this one at a quiet time.

Rehearsing also caught a mistake of mine. My last step looked instant, but PostgreSQL read the whole table while everyone waited,
because I removed the check that would have saved it the work in the same command.

## Mattermost

A team chat. Its largest table holds the messages. These are all upgrades with a migration file that changed it
([their SQL](https://github.com/mattermost/mattermost/tree/9822009f4e66348d0fb9dfeee116f7a8a854ce2e/server/channels/db/migrations/postgres)):

| Upgrade to | Result | Stuck requests | Errors | Longest wait, in both rounds | Why |
| --- | --- | ---: | ---: | ---: | --- |
| [6.0.0](mattermost/v6.0.0.md) | 🔴 blocks and breaks | 3,913 of 4,329 | 1,067 | 13.3 s, 19.3 s | Rewrites the whole table, and removes a column that the old version still uses |
| [6.7.0](mattermost/v6.7.0.md) | 🔴 blocks | 80 of 600 | 0 | 612 ms, 956 ms | Builds an index while nobody can write |
| [7.5.0](mattermost/v7.5.0.md) | 🟢 safe | 0 of 417 | 0 | 29 ms, 51 ms | Removes a column that is no longer used |
| [7.9.0](mattermost/v7.9.0.md) | 🟢 safe | 0 of 473 | 0 | 336 ms, 283 ms | Builds an index while nobody can write, which is quick at this size |
| [9.0.0](mattermost/v9.0.0.md) | 🟢 safe | 0 of 410 | 0 | 120 ms, 76 ms | Changes settings only |
| [11.8.0](mattermost/v11.8.0.md) | 🟢 safe | 0 of 779 | 0 | 29 ms, 80 ms | Changes settings only |
| [12.0.0](mattermost/v12.0.0.md) | 🟢 safe | 0 of 487 | 0 | 36 ms, 49 ms | Builds an index with `CONCURRENTLY` |

After 6.7 none of them was noticeable, and that is no accident. A
[comment in 12.0.0](https://github.com/mattermost/mattermost/blob/9822009f4e66348d0fb9dfeee116f7a8a854ce2e/server/channels/db/migrations/postgres/000217_resize_message_columns.up.sql)
explains which slow change they avoid on purpose.

## How it was measured

- **Data:** 1,000,000 page views by 250,000 visitors for Umami, 1,000,000 messages for Mattermost.
- **Database:** PostgreSQL 18 in a container with 2 processors and 1.5 GB of memory, on a laptop, one upgrade at a time.
- **Two rounds:** every upgrade got the same colour both times. The times differ, by up to about 60% for the long ones.
  The reports and the other columns show the second round.
- **A slow query** is running when the change starts: the dashboard for the last twelve months in Umami, the number of
  messages in Mattermost.
- **Transactions:** each file runs in one, as both projects do it, unless the file asks for something else.

What this does not tell you:

- A small installation will hardly notice any of this.
- Your server has other hardware, so your times will differ. Which upgrades lock a table will not.
- Only requests to the big tables were sent. Problems with other tables would not show up.
- The SQL is from 29 December 2026. A file may have been edited since its release.

To run it again you need Docker, Java 21 and git, and about 25 minutes:

```sh
bash findings/run.sh umami
bash findings/run.sh mattermost
```

## Can it be predicted in a browser?

A rehearsal needs Docker and a few minutes. PostgreSQL also runs inside a browser, but only for one connection, so nobody can
wait for anybody. It can still run a change and tell which tables it locked, and for how long.
[The forecast](../frontend/src/forecast.ts) calculates from that who would have waited.

I wrote its rules with the six examples of this project, and then let it predict the 15 upgrades. The first time, it was right about
14. It said that Mattermost 12.0.0 would fail, because the code that watches the locks got in the way of the change. With that
mistake fixed, it gives the same answer as the measurement for **15 of 15**. Always answering "safe" would get 6.

| Upgrade | Measured, second round | Forecast | Same answer? |
| --- | --- | --- | --- |
| Umami 2.3.0 | blocks and breaks, 373 stuck, 1.9 s | blocks and breaks, 153 stuck, 1.6 s | ✅ |
| Umami 2.5.0 | blocks, 2,678 stuck, 13 s | blocks, 1,348 stuck, 7.6 s | ✅ |
| Umami 2.11.0 | blocks and breaks, 8,576 stuck, 41 s | blocks and breaks, 6,430 stuck, 33 s | ✅ |
| Umami 2.11.2 | breaks, 0 stuck, 376 ms | breaks, 0 stuck, 421 ms | ✅ |
| Umami 2.14.0 | blocks, 103 stuck, 1.2 s | blocks, 206 stuck, 1.7 s | ✅ |
| Umami 2.18.0 | blocks and breaks, 22,948 stuck, 113 s | blocks and breaks, 8,078 stuck, 41 s | ✅ |
| Umami 3.1.0 | blocks and breaks, 20 stuck, 598 ms | blocks and breaks, 13 stuck, 694 ms | ✅ |
| Umami 3.3.0 | safe, 0 stuck, 147 ms | safe, 0 stuck, 87 ms | ✅ |
| Mattermost 6.0.0 | blocks and breaks, 3,913 stuck, 19 s | blocks and breaks, 16,193 stuck, 81 s | ✅ |
| Mattermost 6.7.0 | blocks, 80 stuck, 956 ms | blocks, 1 stuck, 501 ms | ✅ close |
| Mattermost 7.5.0 | safe, 0 stuck, 51 ms | safe, 0 stuck, 50 ms | ✅ |
| Mattermost 7.9.0 | safe, 0 stuck, 283 ms | safe, 0 stuck, 280 ms | ✅ close |
| Mattermost 9.0.0 | safe, 0 stuck, 76 ms | safe, 0 stuck, 1 ms | ✅ |
| Mattermost 11.8.0 | safe, 0 stuck, 80 ms | safe, 0 stuck, 2 ms | ✅ |
| Mattermost 12.0.0 | safe, 0 stuck, 49 ms | safe, 0 stuck, 1 ms | ✅ |

The time is the longest wait. "Close" means that a server twice as fast or as slow would get another answer. The website does not
give a verdict on those.

What it gets wrong:

- **How long it takes.** It predicted 81 seconds for Mattermost 6.0.0, which took 13 and 19. For Umami 2.18.0 it predicted 41 seconds,
  which took 70 and 113. It is good at telling which tables get locked, not at telling for how long.
- **Waiting for the disk.** It says nobody has to wait with [my version of 2.11.0](umami/v2.11.0-safer.md). In reality 2,221 requests did.
- **Mattermost 6.7.0 was luck.** It predicted a wait of 501 ms, and anything below 500 would have been the wrong answer.

### Everyday changes

The upgrades did not show one blind spot: a change that updates many rows keeps them locked until it is done, and whoever wants to
change one of them has to wait. The forecast now counts those rows as well. To check it, I rehearsed 12 changes to the table with a
million orders from the first example, and compared:

| Change | Measured | Forecast | Same answer? |
| --- | --- | --- | --- |
| `update orders set tax_rate = 19` | blocks, 234 stuck, 2.3 s | blocks, 344 stuck, 3.2 s | ✅ |
| `update orders set tax_rate = 19 where customer_id < 100` | safe, 0 stuck, 19 ms | safe, 0 stuck, 249 ms | ✅ close |
| The first one, in 100 steps that each commit | safe, 0 stuck, 168 ms | safe, 0 stuck, 1 ms | ✅ |
| `delete from orders where id % 2 = 0` | safe, 0 stuck, 51 ms | safe, 0 stuck, 181 ms | ✅ |
| `alter table orders rename column status to state` | breaks, 0 stuck, 6 ms | breaks, 0 stuck, 1 ms | ✅ |
| `alter table orders add column note text not null default 'none'` | safe, 0 stuck, 5 ms | safe, 0 stuck, 1 ms | ✅ |
| `alter table orders add column code uuid not null default gen_random_uuid()` | blocks, 179 stuck, 1.4 s | blocks, 815 stuck, 4.5 s | ✅ |
| `alter table orders add column note text; update orders set note = status` | blocks, 443 stuck, 2.7 s | blocks, 586 stuck, 3.4 s | ✅ |
| `alter table orders add constraint positive check (tax_rate >= 0)` | safe, 0 stuck, 48 ms | safe, 0 stuck, 69 ms | ✅ |
| A new table with customers, and a foreign key to it | safe, 0 stuck, 48 ms | safe, 0 stuck, 78 ms | ✅ |
| `create unique index on orders (customer_id, id)` | safe, 0 stuck, 286 ms | blocks, 6 stuck, 559 ms | ❌ close |
| `truncate orders`, while a query is open for 3 seconds | blocks, 511 stuck, 3.0 s | blocks, 527 stuck, 3.1 s | ✅ |

11 of 12 are the same, and it was not sure about the other one.

Both were done on the same laptop, so on another device the times can be further off. After the plans are written down with
`PLANS=1 bash findings/run.sh umami` and `PLANS=1 bash findings/run.sh mattermost`, run `npm run forecast` in `frontend`. That
takes about a quarter of an hour.

### Safer versions without AI

The page can also rewrite a change that would go badly. [The rules](../frontend/src/rewrite.ts) do what this page recommends, without
AI. A forecast of my own rules proves little, so I rehearsed eight changes to the same table with the real tool, as written and
as rewritten, twice each:

| Change | As written | Rewritten | It took | Rewritten |
| --- | --- | --- | --- | --- |
| `alter table orders add column note text`, while a report is running | 718 and 727 stuck, up to 4.0 s | 0 stuck, up to 103 ms and 106 ms | 4.0 s | 4.0 s |
| `alter table orders add constraint positive check (tax_rate >= 0)`, while a report is running | 731 and 737 stuck, up to 4.1 s | 0 stuck, up to 103 ms and 108 ms | 4.1 s | 4.1 s |
| `truncate orders`, while a report is running | 716 and 715 stuck, up to 4.0 s | 0 stuck, up to 102 ms and 128 ms | 4.0 s | 4.0 s |
| `alter table orders alter column tax_rate type numeric(6,4)` | 47 and 130 stuck, up to 724 ms and 1.1 s | 0 stuck, up to 44 ms and 120 ms | 736 ms and 1.1 s | 5.9 s and 6.4 s |
| `update orders set tax_rate = 19` | 292 and 317 stuck, up to 2.7 s and 2.9 s | 0 stuck, up to 43 ms and 42 ms | 2.8 s and 3.0 s | 4.4 s and 4.5 s |
| `alter table orders add column code uuid not null default gen_random_uuid()` | 217 and 226 stuck, up to 1.5 s and 1.6 s | 0 stuck, up to 85 ms and 88 ms | 1.6 s | 5.3 s and 5.7 s |
| `alter table orders add column note text; update orders set note = status` | 558 and 550 stuck, up to 3.2 s | 0 stuck, up to 141 ms and 166 ms | 3.2 s | 4.8 s and 5.1 s |
| `alter table orders add constraint one_each unique (customer_id, id)` | 0 stuck, up to 347 ms and 410 ms | 0 stuck, up to 55 ms and 85 ms | 347 ms and 414 ms | 448 ms and 509 ms |

Nobody was stuck in any of the 16 rehearsals of a rewritten change. They left the same tables and rows behind, except for the random
values of the sixth one, which are different every time. The price is time: changing or filling rows in small steps took 1.5 to 8 times as long.

What the rules cannot do: the steps need a primary key that is one whole number, and a column with an index, a default or a rule does not
get a new type. For those the page says that it has no rule. A column with a new type ends up last in the table. And
because the steps commit one by one, a change that stops halfway stays half done.
