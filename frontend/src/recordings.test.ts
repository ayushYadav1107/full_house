import assert from 'node:assert/strict'
import { test } from 'node:test'
import { examples } from './examples.ts'
import recordings from './recordings.json' with { type: 'json' }

test('every example has a recording of exactly its plan', () => {
  // Fails after changing an example: run "npm run record" again.
  assert.deepEqual(recordings.map((run) => run.plan), examples)
  for (const run of recordings) {
    assert.ok(run.report, run.id)
    assert.ok(run.report.verdict === 'SAFE' || run.suggestion, `${run.id} went badly but has no version by the AI`)
  }
  assert.equal(new Set(recordings.map((run) => run.id)).size, examples.length)
})
