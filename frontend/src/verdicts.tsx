import type { Status, Verdict } from './api.ts'

const CROSS = 'M5 5l10 10M15 5L5 15'
const MARK = 'M10 4v7.5M10 16v.01'
const TICK = 'M4 10.5l4 4 8-9'
const VERDICTS: Record<Verdict, { lead: string; title: string; short: string; colour: string; icon: string }> = {
  BLOCKS: { lead: 'This change would ', title: 'block your users', short: 'Blocks users', colour: 'text-bad', icon: CROSS },
  BREAKS: { lead: 'This change would ', title: 'break your app', short: 'Breaks the app', colour: 'text-bad', icon: CROSS },
  FAILED: { lead: 'The change ', title: 'did not go through', short: 'Did not go through', colour: 'text-warn', icon: MARK },
  SLOWS: { lead: 'This change would ', title: 'slow your users down', short: 'Slows users', colour: 'text-warn', icon: MARK },
  SAFE: { lead: 'Users would ', title: 'not notice this change', short: 'Safe', colour: 'text-good', icon: TICK },
}
const STATUSES: Record<Status, string> = { QUEUED: 'Waiting to start', RUNNING: 'Running now', FAILED: 'Could not run', DONE: 'Done' }

export const VerdictTitle = ({ verdict }: { verdict: Verdict }) => (
  <>
    {VERDICTS[verdict].lead}
    <span className={VERDICTS[verdict].colour}>{VERDICTS[verdict].title}</span>
  </>
)

export const Icon = ({ name }: { name: 'bad' | 'good' }) => (
  <svg viewBox="0 0 20 20" aria-hidden className="size-4 shrink-0 fill-none stroke-current stroke-3" strokeLinecap="round">
    <path d={name === 'bad' ? CROSS : TICK} />
  </svg>
)

export function Badge({ status, verdict }: { status: Status; verdict: Verdict | null }) {
  if (!verdict)
    return (
      <span className="inline-flex items-center gap-2 text-muted">
        {status === 'RUNNING' && <span className="size-2 rounded-full bg-stuck motion-safe:animate-pulse" aria-hidden />}
        {STATUSES[status]}
      </span>
    )
  const { short, colour, icon } = VERDICTS[verdict]
  return (
    <span className={`inline-flex items-center gap-1.5 font-semibold ${colour}`}>
      <svg viewBox="0 0 20 20" aria-hidden className="size-4 shrink-0 fill-none stroke-current stroke-3" strokeLinecap="round">
        <path d={icon} />
      </svg>
      {short}
    </span>
  )
}
