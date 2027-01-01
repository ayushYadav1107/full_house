import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import type { Plan } from './api.ts'
import { examples } from './examples.ts'
import { DESCRIBE, rewrite } from './rewrite.ts'

const [shop] = examples
const first = new PGlite()
await first.waitReady
const empty = await first.dumpDataDir('none') // starting from this takes less time than making a new database
await first.close()
const safer = (migration: string, change: Partial<Plan> = {}) => rewrite(() => new PGlite({ loadDataDir: empty }), { ...shop, migration, ...change })
const people = "\ncreate table customers (id int primary key, email text, name varchar(9) not null default 'x');\ninsert into customers select n, n || '@example.com' from generate_series(0, 1999) n;"

/** What to do, and what the safer version must look like. All of them must leave the same tables and rows behind. */
const cases: [string, RegExp, RegExp?][] = [
  ['alter table orders add column note text', /^do \$\$[^;]*;?[\s\S]*set local lock_timeout[\s\S]*add column note text;\n {6}return/],
  ["set lock_timeout = '200ms'; begin; alter table orders add a int, add b int; alter table orders rename status to state; commit", /add a int, add b int;\n {6}alter table orders rename status to state;/],
  ['create unique index on orders (customer_id, id)', /^create unique index concurrently on orders/],
  ['drop index orders_status', /^drop index concurrently orders_status;$/],
  ['alter table orders add constraint positive check (tax_rate >= 0), add a int', /check \(tax_rate >= 0\) not valid;[\s\S]*validate constraint positive;[\s\S]*add a int/],
  ['alter table orders add check (id > 0)', /add constraint orders_id_check check \(id > 0\) not valid/],
  ['alter table orders add foreign key (customer_id) references customers', /add constraint orders_customer_id_fkey foreign key \(customer_id\) references customers not valid/],
  ['alter table customers add unique (email)', /^CREATE UNIQUE INDEX CONCURRENTLY customers_email_key ON customers[\s\S]*unique using index customers_email_key/],
  ['alter table customers drop constraint customers_pkey, add primary key (email)', /email is not null\) not valid[\s\S]*CONCURRENTLY customers_pkey[\s\S]*primary key using index customers_pkey/],
  ['alter table orders alter column tax_rate set not null', /check \(tax_rate is not null\) not valid;[\s\S]*validate[\s\S]*set not null;\n {6}alter table orders drop constraint/],
  ['update orders set tax_rate = 19', /update orders set tax_rate = 19\n {4}where id > _from and id <= _to;\n {4}commit;/],
  ["update orders o set status = 'a, where (b' where o.tax_rate = 18 or id = 3", /and \(o\.tax_rate = 18 or id = 3\);/],
  ['delete from orders where id % 2 = 0', /delete from orders\n {4}where id > _from and id <= _to and \(id % 2 = 0\);/],
  ['alter table orders alter tax_rate type numeric(6,4)', /create trigger orders_copy_tax_rate[\s\S]*set tax_rate_new = tax_rate[\s\S]*rename column tax_rate_new to tax_rate/],
  ['alter table orders alter customer_id type int', /customer_id_new is not null[\s\S]*rename column customer_id_new to customer_id/],
  ['alter table orders add column code uuid not null default gen_random_uuid()', /set default gen_random_uuid\(\);[\s\S]*where id > _from and id <= _to and code is null;[\s\S]*set not null/],
  ['create table notes (id int, order_id bigint references orders); insert into notes values (1, 1); update orders set status = null where false', /^do[\s\S]*insert into notes/],
]

test('every rule leaves the same tables and rows behind', async () => {
  for (const [migration, expected] of cases) {
    const { migration: sql, before, after, reasons } = await safer(migration, { setup: `${shop.setup}${people}\ncreate index orders_status on orders (status);` })
    assert.match(sql, expected, migration)
    assert.deepEqual(after, before, migration)
    assert.ok(reasons.length, migration)
  }
})

test('says so when there is no rule, instead of guessing', async () => {
  for (const [migration, reason] of [
    ['update orders set tax_rate = (select avg(tax_rate) from orders)', /reads other rows/],
    ['update orders set id = -id', /primary key/],
    ['alter table orders alter tax_rate type text using tax_rate || $$%$$', /no rule/],
    ['alter table orders add column n serial', /no rule/],
    ['alter table orders alter status type varchar(9)', /index, a rule/],
    ['do $$ begin end $$', /no rule/],
    ['insert into orders values (0, 1, 1, 1)', /None of the rules/],
    ['alter table orders drop column nope', /does not exist/],
  ] as const) await assert.rejects(safer(migration, { setup: `${shop.setup} create index on orders (status)` }), reason, migration)
  await assert.rejects(safer('update t set b = 1', { setup: 'create table t (a uuid primary key, b int); insert into t select gen_random_uuid(), 0 from generate_series(1, 100)' }), /whole number/)
})

test('compares tables the same way as the real rehearsal', () => {
  const java = readFileSync(new URL('../../backend/src/main/java/dev/rehearsal/Schema.java', import.meta.url), 'utf8')
  const plain = (text: string) => text.replace(/\s+/g, ' ').trim()
  assert.ok(plain(java).includes(plain(DESCRIBE)))
})
