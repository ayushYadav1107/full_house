[Full House](../README.md) / [Real upgrades](README.md) / Safer versions

# Do the fixed rules help?

The [website](https://ayushyadav1107.github.io/full-house/#new) can rewrite a change that would go badly. [The rules](../frontend/src/rewrite.ts) work without AI. A forecast of my own rules proves little, so I rehearsed eight changes to the same table with the real tool, as written and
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
