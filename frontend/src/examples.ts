import type { Plan } from './api.ts'

const shop: Plan = {
  name: 'Add a column while a report is running',
  setup: `create table orders (
  id bigint primary key,
  customer_id bigint not null,
  status text not null,
  tax_rate numeric(5,2)
);
insert into orders
select n, n % 1000, 'paid', 18
from generate_series(1, :rows) n;`,
  requests: `select * from orders where id = :id;
update orders set status = 'shipped' where id = :id;`,
  migration: 'alter table orders add column note text;',
  slowQuery: 'select status, count(*) from orders group by status;',
  slowSeconds: 4,
  rows: 1_000_000,
  requestsPerSecond: 200,
  inTransaction: true,
}

/** The same shop each time, so only the change differs. The first one is what the form starts with. */
export const examples: Plan[] = [
  shop,
  {
    ...shop,
    name: 'The same, but give up after 0.2 seconds',
    migration: "set lock_timeout = '200ms';\nalter table orders add column note text;",
  },
  {
    ...shop,
    name: 'Change the type of a column',
    migration: 'alter table orders alter column tax_rate type numeric(6,4);',
    slowQuery: '',
    slowSeconds: 0,
  },
  {
    ...shop,
    name: 'Add an index',
    migration: 'create index orders_customer on orders (customer_id);',
    slowQuery: '',
    slowSeconds: 0,
  },
  {
    ...shop,
    name: 'Add an index concurrently',
    migration: 'create index concurrently orders_customer on orders (customer_id);',
    slowQuery: '',
    slowSeconds: 0,
    inTransaction: false,
  },
  {
    ...shop,
    name: 'Remove a column that is still used',
    migration: 'alter table orders drop column status;',
    slowQuery: '',
    slowSeconds: 0,
  },
]
