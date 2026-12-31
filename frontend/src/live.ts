import type { Phase } from './api.ts'

/** Requests that arrived in the same tenth of a second. */
export type Group = { at: number; requests: number; answered: number; failed: number; worstMs: number }
/** Not over yet while the end is null. */
export type Stretch = { from: number; to: number | null }
export type Lock = 'WAITING' | 'HOLDING' | 'HOLDING_ROWS' | 'NONE'
/** What the server says is new. Whatever is missing has not changed. */
export type Moment = { phase?: Phase; now?: number; waiting?: number; groups?: Group[]; slowQuery?: Stretch; migration?: Stretch; lock?: Lock }
/** Everything the server has told so far. Times are in milliseconds since the first request. */
export type Live = {
  phase: Phase | null
  now: number
  /** What our own clock said at time 0. */
  began: number
  groups: Group[]
  waiting: { at: number; count: number }[]
  slowQuery: Stretch | null
  migration: Stretch | null
  lock: Lock
  /** How often the change began to wait. More than once means that it gives up and tries again. */
  tries: number
}

export const GROUP_MS = 100
/**
 * We watch this far behind, like a video that buffers. The server tells what is new every 200 ms, so by then we know who
 * was answered, and no line has to become shorter again.
 */
export const BEHIND_MS = 350
const NOTHING: Live = { phase: null, now: 0, began: Infinity, groups: [], waiting: [], slowQuery: null, migration: null, lock: 'NONE', tries: 0 }

/** @param clock the time on our own clock when this came in */
export function merge(live: Live | null, { now, waiting, groups, ...changed }: Moment, clock: number): Live {
  const before = live ?? NOTHING
  const after = { ...before, ...changed }
  if (changed.lock === 'WAITING') after.tries++
  if (now === undefined) return after
  after.now = now
  after.began = Math.min(before.began, clock - now) // the quickest message says it best
  after.waiting = [...before.waiting, { at: now, count: waiting! }]
  after.groups = [...before.groups]
  for (const group of groups!) after.groups[group.at / GROUP_MS] = group
  return after
}

export const waitingAt = (live: Live, time: number) => live.waiting.findLast(({ at }) => at <= time)?.count ?? 0

/** What there was to see at this time: who had arrived, and how long they had waited by then. */
export const seenAt = ({ groups }: Live, time: number, width: number) => {
  const bars: { at: number; requests: number; failed: number; worstMs: number }[] = []
  groups.forEach((group) => {
    if (group.at > time) return
    const at = group.at - (group.at % width)
    const waited = Math.min(time - group.at, group.answered < group.requests ? Infinity : group.worstMs)
    const bar = bars.at(-1)?.at === at ? bars.at(-1)! : { at, requests: 0, failed: 0, worstMs: 0 }
    if (bars.at(-1) !== bar) bars.push(bar)
    bar.requests += group.requests
    bar.failed += group.failed
    bar.worstMs = Math.max(bar.worstMs, waited)
  })
  return bars
}
