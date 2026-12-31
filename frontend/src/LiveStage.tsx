import type { Phase, Plan, Rehearsal } from './api.ts'
import { count, duration } from './format.ts'
import { BEHIND_MS, GROUP_MS, seenAt, waitingAt, type Live } from './live.ts'
import { Chart } from './RunChart.tsx'
import { useClock, useLive } from './useLive.ts'

const PHASES: Phase[] = ['STARTING', 'FILLING', 'WARMING_UP', 'CHANGING', 'SETTLING', 'CHECKING']

/** A rehearsal while it runs. */
export default function LiveStage({ rehearsal: { id, plan, phase: saved, saferFor } }: { rehearsal: Rehearsal }) {
  const live = useLive(id)
  const phase = live?.phase ?? saved
  const phases: Phase[] = saferFor ? ['SUGGESTING', ...PHASES] : PHASES
  const step = phase ? phases.indexOf(phase) + 1 : 0
  const crowd = !!live && waitingAt(live, live.now - BEHIND_MS) > plan.requestsPerSecond / 4

  return (
    <section aria-label="The rehearsal, live" className="scheme-dark -mx-5 mt-8 border-rule bg-paper px-5 py-7 text-ink sm:mx-0 sm:rounded-2xl sm:border sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <p className="min-h-21 max-w-[46ch] sm:min-h-14 text-lg leading-7 font-semibold text-pretty" aria-live="polite">{sentence(phase, live, crowd, plan)}</p>
        <p className="flex items-center gap-4 text-sm text-muted tabular-nums">
          Step {Math.max(1, step)} of {phases.length}
          <span className="flex items-center gap-2 rounded-full border border-stuck/60 px-2.5 py-0.5 font-semibold text-ink">
            <span className="size-2 rounded-full bg-stuck motion-safe:animate-pulse" aria-hidden />Live
          </span>
        </p>
      </div>
      <Steps done={step} of={phases.length} />
      <LiveChart live={live} plan={plan} />
    </section>
  )
}

/** The last one that is done is still going on. */
export const Steps = ({ done, of }: { done: number; of: number }) => (
  <div className="mt-2 mb-7 flex gap-1.5" aria-hidden>
    {Array.from({ length: of }, (_, i) => (
      <span key={i} className="h-1 flex-1 overflow-hidden rounded-full bg-rule">
        <span className={`block h-full bg-flow transition-[width] duration-500 ${i < done ? 'w-full' : 'w-0'} ${i === done - 1 ? 'motion-safe:animate-pulse' : ''}`} />
      </span>
    ))}
  </div>
)

function sentence(phase: Phase | null, live: Live | null, crowd: boolean, { rows, requestsPerSecond }: Plan) {
  switch (phase) {
    case 'SUGGESTING': return 'The AI is looking for another way. That can take a few minutes.'
    case 'FILLING': return `Creating your tables and filling them with ${count(rows)} rows.`
    case 'WARMING_UP': return `${count(requestsPerSecond)} requests a second are arriving. This is how fast they normally are.`
    case 'CHANGING':
      if (live && live.tries > 1 && !crowd) return 'Your change waits for a moment, steps aside for everyone else, and tries again.'
      if (live?.lock === 'WAITING') return crowd ? 'Your change is waiting for its turn, and everyone else is waiting behind it.' : 'Your change is waiting for its turn.'
      if (live?.lock === 'HOLDING') return crowd ? 'Your change has locked the table, and everyone is waiting for it.' : 'Your change has locked the table.'
      if (live?.lock === 'HOLDING_ROWS') return 'Your change has locked the rows it touched. Whoever wants to change one of them is waiting.'
      return 'Your change is running, and so are the requests.'
    case 'SETTLING': return crowd ? 'Your change is done. Now everyone who waited is served.' : 'Your change is done. Requests keep arriving for two more seconds.'
    case 'CHECKING': return 'Everyone has been served. Your change runs once more without requests, to see what it does to the data.'
    default: return 'Starting an empty PostgreSQL.'
  }
}

const NOT_YET: Pick<Live, 'now' | 'began'> = { now: 0, began: 0 }

function LiveChart({ live, plan }: { live: Live | null; plan: Plan }) {
  const now = useClock(live ?? NOT_YET)
  // The slow query, two seconds before and after, and a little for the start. If it takes longer, the picture makes room.
  const end = Math.max((plan.slowQuery.trim() ? plan.slowSeconds * 1000 : 1000) + 4300, now * 1.02)
  const width = GROUP_MS * Math.ceil(end / (300 * GROUP_MS)) // as in the report: at most 300 lines
  const waiting = live ? waitingAt(live, now) : 0
  const so = ({ from, to }: { from: number; to: number | null }) => duration(Math.max(0, Math.min(to ?? now, now) - from))
  const { slowQuery, migration } = live ?? {}
  const nowhere = { from: end, to: null }

  return (
    <Chart bars={live ? seenAt(live, now, width) : []} width={width} rows={end / width} end={end} now={now} label="Requests that are arriving now, and how long they wait" waiting={waiting} alarming={waiting > plan.requestsPerSecond / 4}
      slowQuery={plan.slowQuery.trim() ? { ...(slowQuery ?? nowhere), text: slowQuery ? `Slow query, ${so(slowQuery)}` : '…' } : null}
      migration={{ ...(migration ?? nowhere), text: migration ? `Your change, ${so(migration)}` : '…' }} />
  )
}
