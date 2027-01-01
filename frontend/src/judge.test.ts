import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Report, Verdict } from './api.ts'
import { judge } from './judge.ts'

const DATA = ['data in t: 9 rows']
const report = (verdict: Verdict, slow: number, schema: string[] | null, { failed = 0, data = DATA } = {}) =>
  ({ verdict, schema, outcome: schema && { schema, data }, summary: 'Why', during: { slow, failed } }) as Report
const before = report('BLOCKS', 700, ['column t.id', 'column t.note'])

test('a suggestion only counts as good when nobody waits and it does the same job', () => {
  assert.equal(judge(before, report('SAFE', 0, ['column t.id', 'column t.note'])).title, 'Same result, and nobody waits')

  const different = judge(before, report('SAFE', 0, ['column t.id', 'column t.memo']))
  assert.equal(different.tone, 'warn')
  assert.deepEqual([different.missing, different.extra], [['column t.note'], ['column t.memo']])

  assert.equal(judge(before, report('BLOCKS', 60, before.schema!)).title, 'Better, but not safe yet')
  assert.equal(judge(before, report('BREAKS', 0, before.schema!, { failed: 700 })).tone, 'bad')
  assert.equal(judge(before, report('FAILED', 0, null)).tone, 'warn')
})

test('emptying the table is not a safer version', () => {
  const emptied = judge(before, report('SAFE', 0, before.schema!, { data: ['data in t: 0 rows'] }))
  assert.equal(emptied.tone, 'warn')
  assert.deepEqual([emptied.missing, emptied.extra], [DATA, ['data in t: 0 rows']])
})

test('giving up quietly under traffic is not a safer version', () => {
  const gaveUp = { ...report('SAFE', 0, before.schema!), schema: ['column t.id'] }
  assert.deepEqual(judge(before, gaveUp).missing, ['column t.note'])
})

test('a change that ran out of time can still be compared, and one without a result cannot', () => {
  const { tone, text } = judge({ ...before, verdict: 'FAILED', schema: null }, report('SAFE', 0, before.schema!))
  assert.equal(tone, 'good')
  assert.match(text, /^Your change did not go through. This one does/)
  assert.match(judge({ ...before, outcome: undefined }, report('SAFE', 0, before.schema!)).title, /could not be checked/)
})
