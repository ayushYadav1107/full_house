import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import type { Plan, Rehearsal } from './api.ts'
import { examples } from './examples.ts'
import { forecast, observe, split, type Facts } from './forecast.ts'
import recordings from './recordings.json' with { type: 'json' }

const see = async (plan: Plan) => forecast(await observe(() => new PGlite(), plan), plan)

test('splits scripts like PostgreSQL does', () => {
  assert.deepEqual(split(`select ';', "a;b", E'it\\'s;' -- no; really\n; /* ; */ do $x$ begin; $$;$$ end $x$;;\nselect $1`), [
    `select ';', "a;b", E'it\\'s;'`,
    'do $x$ begin; $$;$$ end $x$',
    'select $1',
  ])
  assert.deepEqual(split('-- nothing\n;'), [])
})

// Few rows, so that this is quick. Changes that depend on the size of the table are checked below, without a database.
for (const { plan, report } of (recordings as Rehearsal[]).flatMap((run) => (run.suggestion ? [run, run.suggestion] : run))) {
  if (!report || (report.verdict === 'BLOCKS' && !plan.slowSeconds)) continue
  test(`forecasts what was measured: ${plan.name}${plan.inTransaction ? '' : ', without a transaction'}`, async () => {
    const { report: expected } = await see({ ...plan, rows: 5000 })
    assert.equal(expected.verdict, report.verdict)
    assert.ok(Math.abs(expected.during.slow - report.during.slow) <= 40, `${expected.during.slow} instead of ${report.during.slow}`)
    assert.ok(Math.abs(expected.during.failed - report.during.failed) <= 10, `${expected.during.failed} instead of ${report.during.failed}`)
  })
}

test('sees every lock, also the ones that are taken without telling', async () => {
  const [example] = examples
  const locks = async (migration: string, inTransaction = true) => {
    const { transactions, error } = await observe(() => new PGlite(), { ...example, rows: 100, slowQuery: '', migration, inTransaction })
    assert.equal(error, null)
    return transactions.flatMap((one) => one.locks.map((lock) => `${lock.name} ${lock.mode}`))
  }
  assert.ok((await locks('alter table orders alter column tax_rate type numeric(6,4)')).includes('orders 7'))
  assert.ok((await locks('truncate orders', false)).includes('orders 7'))
  assert.ok((await locks('do $$ begin lock table orders in share mode; end $$', false)).includes('orders 4'))
  await assert.rejects(locks('vacuum (full) orders', false), /VACUUM FULL/)
  assert.ok((await locks('set local statement_timeout = 0; lock table orders in share mode')).includes('orders 4'))
  assert.ok((await locks('do $$ begin create index on orders (status); commit; end $$', false)).includes('orders 4'))
  assert.ok((await locks('do $$ begin alter table orders add a int; commit; alter table orders add b int; end $$', false)).length === 2, 'two transactions')
  assert.deepEqual(await locks('create index concurrently i on orders (status); drop index concurrently i', false), ['orders 3'])
  assert.deepEqual(await locks('create table more (id int); create index on more (id)'), [])
})

const orders = { relation: 1, name: 'orders' }
const plan = { requestsPerSecond: 200, slowSeconds: 0 } as Plan
/** One request that reads, one that writes, and a change that holds one lock. */
const facts = (mode: number, ms: number): Facts => ({
  requests: [
    { sql: 'select', locks: [{ ...orders, mode: 0 }], changes: [], ms: 1 },
    { sql: 'update', locks: [{ ...orders, mode: 2 }], changes: [orders.relation], ms: 1 },
  ],
  slowQuery: null, steps: [], error: null, retriesAfter: null,
  transactions: [{ to: ms, timeout: 0, locks: [{ ...orders, mode, at: 0 }], errors: [null, null] }],
})

test('a lock keeps out those it conflicts with, for as long as it is held', () => {
  const { report, sure } = forecast(facts(7, 2000), plan)
  assert.equal(report.verdict, 'BLOCKS')
  assert.ok(sure)
  assert.equal(report.during.worstMs, 2001)
  assert.ok(Math.abs(report.during.slow - 300) <= 20, `${report.during.slow}`) // everyone from the first 1.5 of 2 seconds
  assert.equal(report.timeline.reduce((sum, point) => sum + point.requests, 0), report.before.requests + report.during.requests)
  assert.deepEqual(report.locks, [{ table: 'orders', mode: 'ACCESS EXCLUSIVE', blocksReads: true, heldMs: 2000 }])
  assert.equal(forecast(facts(3, 2000), plan).report.verdict, 'SAFE') // as for CREATE INDEX CONCURRENTLY
})

test('writers that wait use up the connections, so readers wait as well', () => {
  const { report, requests } = forecast(facts(4, 5000), plan)
  assert.ok(report.during.slow > 800, `${report.during.slow}`)
  assert.deepEqual(requests.map((request) => request.waitsFor), [{ what: 'connection' }, { what: 'table', table: 'orders' }])
})

test('whoever wants to change an updated row has to wait, readers do not', async () => {
  const [example] = examples
  const { transactions, requests } = await observe(() => new PGlite(), { ...example, rows: 1000, slowQuery: '', migration: 'update orders set tax_rate = 19 where id <= 500' })
  assert.deepEqual(transactions[0].locks.map((lock) => lock.rows?.share), [undefined, undefined, 0.5]) // the table, its index, half of the rows
  assert.deepEqual(requests.map((request) => request.changes.length), [0, 1])

  const seen = facts(2, 1000)
  seen.transactions[0].locks.push({ ...orders, mode: 2, at: 0, rows: { share: 0.1, until: 0 } })
  const { report, requests: [select, update] } = forecast(seen, plan)
  assert.equal(select.worstMs, 1)
  assert.deepEqual(update.waitsFor, { what: 'rows', table: 'orders' })
  assert.ok(update.slow > 0 && update.slow < 20, `${update.slow}`) // a tenth of the writers from the first half second
  assert.match(report.summary, /rows it touches in orders locked for up to 1.0 s/)
  assert.deepEqual(report.locks, [{ table: 'orders', mode: 'ROWS', blocksReads: false, heldMs: 1000 }])
})

test('says so when a faster or slower server would change the answer', () => {
  assert.deepEqual([facts(7, 400), facts(7, 600), facts(7, 100)].map((one) => forecast(one, plan).sure), [false, false, true])
})
