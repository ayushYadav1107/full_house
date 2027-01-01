[Full House](../README.md) / [Real upgrades](README.md) / The forecast

# Can it be predicted in a browser?

A rehearsal needs Docker and a few minutes. PostgreSQL also runs inside a browser, but only for one connection, so nobody can
wait for anybody. It can still run a change and tell which tables it locked, and for how long.
[The forecast](../frontend/src/forecast.ts) calculates from that who would have waited.

I wrote its rules with the six examples of this project, and then let it predict the [15 upgrades](README.md). The first time, it was right about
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

## Everyday changes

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
