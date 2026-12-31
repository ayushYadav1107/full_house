import assert from 'node:assert/strict'
import { test } from 'node:test'
import { merge, seenAt, waitingAt, type Live, type Moment } from './live.ts'

const group = (at: number, requests: number, answered: number, worstMs = 0, failed = 0) => ({ at, requests, answered, failed, worstMs })
const story: Moment[] = [
  { phase: 'STARTING' },
  { phase: 'WARMING_UP' },
  { now: 200, waiting: 0, groups: [group(0, 20, 20, 3), group(100, 20, 20, 5)] },
  { phase: 'CHANGING' },
  { migration: { from: 210, to: null } },
  { lock: 'WAITING' },
  { now: 400, waiting: 38, groups: [group(200, 20, 2, 4), group(300, 20, 0)] },
  { now: 900, waiting: 0, groups: [group(200, 20, 20, 650), group(300, 20, 20, 580, 3), group(400, 1, 1, 2)] },
  { migration: { from: 210, to: 850 } },
  { lock: 'NONE' },
]
const after = (count: number) => story.slice(0, count).reduce<Live | null>((live, moment) => merge(live, moment, 5000 + (moment.now ?? 0) + count), null)!

test('moments add up to the whole picture', () => {
  const live = after(story.length)
  assert.deepEqual([live.phase, live.now, live.lock, live.migration], ['CHANGING', 900, 'NONE', { from: 210, to: 850 }])
  assert.equal(live.slowQuery, null)
  assert.equal(live.tries, 1)
  assert.equal(merge(live, { lock: 'WAITING' }, 0).tries, 2)
  assert.equal(live.groups.length, 5)
  assert.deepEqual(live.groups[2], group(200, 20, 20, 650))
  assert.equal(live.began, 5000 + story.length)
})

test('people wait until they are answered, and no line gets shorter', () => {
  const live = after(7)
  assert.deepEqual(seenAt(live, 350, 100).map((bar) => bar.worstMs), [3, 5, 150, 50])
  assert.equal(waitingAt(live, 350), 0) // told at 400
  assert.equal(waitingAt(live, 400), 38)
  const done = after(story.length)
  const lines = [250, 400, 700, 900].map((time) => seenAt(done, time, 100)[2].worstMs)
  assert.deepEqual(lines, [50, 200, 500, 650])
})

test('a long rehearsal gets fewer, wider lines', () => {
  assert.deepEqual(seenAt(after(story.length), 900, 200), [
    { at: 0, requests: 40, failed: 0, worstMs: 5 },
    { at: 200, requests: 40, failed: 3, worstMs: 650 },
    { at: 400, requests: 1, failed: 0, worstMs: 2 },
  ])
})
