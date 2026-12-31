import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CHANGE_AT, figures, outcome, PER_FIGURE, waitingAt } from './queue.ts'
import recordings from './recordings.json' with { type: 'json' }

const close = (model: number, real: number, what: string) => assert.ok(Math.abs(model - real) <= real * 0.05, `${what}: the model says ${model}, the real run ${real}`)

test('the model agrees with the real runs', () => {
  const [blocked, gaveUp] = recordings
  const settings = { report: blocked.plan.slowSeconds, perSecond: blocked.plan.requestsPerSecond, timeout: false }
  close(outcome(settings).worst, Math.max(...blocked.report.timeline.map((point) => point.waiting)), 'waiting at once')
  close(outcome(settings).stuck, blocked.report.during.slow, 'stuck')
  close(outcome(settings).longestMs, blocked.report.during.worstMs, 'longest wait')
  const careful = outcome({ ...settings, timeout: true })
  assert.equal(careful.stuck, gaveUp.report.during.slow)
  close(careful.longestMs, gaveUp.report.during.worstMs, 'longest wait with a timeout')
})

test('the picture shows as many as are waiting, and nobody jumps the line', () => {
  for (const settings of [{ report: 3, perSecond: 200, timeout: false }, { report: 6, perSecond: 500, timeout: false }, { report: 3, perSecond: 200, timeout: true }])
    for (let time = 0; time < outcome(settings).calm + 1; time += 0.05) {
      const inLine = figures(time, settings, 9999).filter((figure) => figure.fade === 1)
      const waiting = inLine.filter((figure) => figure.mood !== 'walking')
      assert.ok(Math.abs(waiting.length * PER_FIGURE - waitingAt(time, settings)) <= 2 * PER_FIGURE, `${waiting.length} figures for ${waitingAt(time, settings)} at ${time} s`)
      const last = Math.max(0, ...waiting.map((figure) => figure.behind))
      const walkers = inLine.filter((figure) => figure.mood === 'walking' && figure.id * PER_FIGURE >= CHANGE_AT * settings.perSecond)
      assert.ok(walkers.every((figure) => figure.behind >= last - 1), `someone walks through the line at ${time} s`)
    }
  assert.equal(outcome({ report: 0, perSecond: 200, timeout: false }).worst, 0)
})
