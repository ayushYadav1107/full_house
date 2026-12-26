import assert from 'node:assert/strict'
import { test } from 'node:test'
import { examples } from './examples.ts'
import { ago, duration, ticks } from './format.ts'
import { tokens } from './sql.ts'

test('durations and dates read naturally', () => {
  assert.deepEqual([0, 999, 1000, 9949, 9950, 12400].map(duration), ['0 ms', '999 ms', '1.0 s', '9.9 s', '10 s', '12 s'])
  const now = Date.parse('2026-12-26T12:00:00Z')
  assert.equal(ago('2026-12-26T11:59:30Z', now), 'just now')
  assert.equal(ago('2026-12-26T09:10:00Z', now), '2 hours ago')
  assert.equal(ago('2026-12-25T11:00:00Z', now), 'yesterday')
})

test('ticks are round and always cover the largest value', () => {
  assert.deepEqual(ticks(3763), [0, 1000, 2000, 3000, 4000])
  assert.deepEqual(ticks(8, 8), [0, 1, 2, 3, 4, 5, 6, 7, 8])
  for (const max of [0, 1, 7, 99, 500, 501, 12_345]) {
    const all = ticks(max)
    assert.ok(all.at(-1)! >= max && all.length <= 6, `${max}: ${all}`)
  }
})

test('colouring SQL never changes it', () => {
  const tricky = ["select 'it''s -- not a comment' -- but this is", "'never closed", '/* nor this', 'x::int, :id', '']
  for (const sql of [...tricky, ...examples.flatMap((e) => [e.setup, e.migration, e.requests])])
    assert.equal(tokens(sql).map((token) => token.text).join(''), sql)
  assert.deepEqual(tokens(tricky[0]).map((token) => token.kind), ['keyword', 'plain', 'literal', 'plain', 'comment'])
})
