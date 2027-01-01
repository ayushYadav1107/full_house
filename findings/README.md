# What happens when real projects upgrade

I rehearsed 15 upgrades of two open-source projects on a million rows, while 200 requests a second kept arriving.
**9 of the 15 made people wait or broke the version that was still running.** The worst one stopped everyone for more than a minute, twice out of two tries.

The changes and the tables are theirs, taken from their repositories. The rows and the requests are made up. They follow what the
version before each upgrade sends to its database.

**[See them as charts](https://ayushyadav1107.github.io/full-house/#upgrades)**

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

## More measurements

- [Can it be predicted in a browser?](forecast.md) The forecast of the website, compared with these 15 upgrades and 12 everyday changes.
- [Do the fixed rules help?](safer-versions.md) Eight changes as written and as the website rewrites them, measured twice.
