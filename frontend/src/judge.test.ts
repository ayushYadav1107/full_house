import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Report, Verdict } from './api.ts'
import { judge } from './judge.ts'

const report = (verdict: Verdict, slow: number, schema: Report['schema'], failed = 0) =>
  ({ verdict, schema, summary: 'Why', during: { slow, failed } }) as Report

test('a suggestion only counts as good when nobody waits and it does the same job', () => {
  const before = report('BLOCKS', 700, ['column t.id', 'column t.note'])
  assert.equal(judge(before, report('SAFE', 0, ['column t.id', 'column t.note'])).title, 'Same result, and nobody waits')

  const different = judge(before, report('SAFE', 0, ['column t.id', 'column t.memo']))
  assert.equal(different.tone, 'warn')
  assert.deepEqual([different.missing, different.extra], [['column t.note'], ['column t.memo']])

  assert.equal(judge(before, report('BLOCKS', 60, before.schema)).title, 'Better, but not safe yet')
  assert.equal(judge(before, report('BREAKS', 0, before.schema, 700)).tone, 'bad')
  assert.equal(judge(before, report('FAILED', 0, null)).tone, 'warn')
})

test('does not claim the same result when there was nothing to compare', () => {
  assert.match(judge(report('FAILED', 0, null), report('SAFE', 0, ['column t.id'])).text, /never finished/)
  assert.match(judge({ ...report('BLOCKS', 9, null), schema: undefined }, report('SAFE', 0, [])).text, /never finished/)
})
