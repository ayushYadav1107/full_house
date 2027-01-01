import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { examples } from './examples.ts'
import { fill, MODES, observe } from './forecast.ts'
import { changes, nameOf, stopsReading, stopsWriting } from './locks.ts'

/** This command commits while it works, so its locks are gone when it ends. Here the index itself tells which ones it has. */
async function lockOfConcurrentIndex() {
  const db = new PGlite()
  const seen = new Set<string>()
  await db.exec(`${fill(examples[0].setup, 'rows', 10)}
    create function spy(value bigint) returns bigint immutable language plpgsql as $$ begin
      raise info '%', (select string_agg(mode, ' ') from pg_catalog.pg_locks where relation = 'public.orders'::regclass);
      return value;
    end $$`)
  await db.exec('create index concurrently on orders (spy(customer_id))', { onNotice: ({ message = '' }) => message.split(' ').forEach((mode) => seen.add(mode)) })
  await db.close()
  return [...seen].sort((a, b) => MODES.indexOf(b) - MODES.indexOf(a))[0]
}

test('the page that explains locks says what PostgreSQL does', async () => {
  const setup = `${examples[0].setup}\nalter table orders add constraint positive check (tax_rate >= 0) not valid;`
  for (const { name, sql, lock, rows = false } of changes) {
    const { transactions, error } = await observe(() => new PGlite(), {
      ...examples[0], rows: 100, slowQuery: '', migration: sql, inTransaction: !sql.includes('concurrently'),
      setup: sql.includes('add constraint') ? examples[0].setup : setup,
    })
    assert.equal(error, null, name)
    const locks = transactions.flatMap((one) => one.locks).filter((one) => one.name === 'orders')
    const strongest = sql.includes('concurrently') ? await lockOfConcurrentIndex() : MODES[Math.max(...locks.map((one) => one.mode))]
    assert.equal(strongest, lock, name)
    assert.equal(locks.some((one) => one.rows), rows, name)
  }
  const [column, , index, concurrently] = changes
  assert.deepEqual([column, index, concurrently].map((change) => [nameOf(change), stopsReading(change), stopsWriting(change)]), [
    ['ACCESS EXCLUSIVE', true, true], ['SHARE', false, true], ['SHARE UPDATE EXCLUSIVE', false, false],
  ])
  for (const { instead } of changes) assert.ok(!instead || changes.some((change) => change.name === instead && !stopsWriting(change)), instead)
})
