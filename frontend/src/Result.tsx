import { useQuery } from '@tanstack/react-query'
import { useEffect, useState, ViewTransition } from 'react'
import { one, recorded, recordingById, type Phase, type Plan, type Rehearsal, type Report, type Stats } from './api.ts'
import { ago, count, day, duration } from './format.ts'
import RunChart from './RunChart.tsx'
import Safer from './Safer.tsx'
import { Sql } from './Sql.tsx'
import Sticker from './Sticker.tsx'
import { VerdictTitle } from './verdicts.tsx'

const working = (rehearsal: Rehearsal | null | undefined) => !!rehearsal && ['QUEUED', 'RUNNING'].includes(rehearsal.status)

export default function Result({ id, onEdit }: { id: string; onEdit: (plan: Plan) => void }) {
  const { data, error } = useQuery({
    queryKey: ['rehearsal', id],
    queryFn: () => one(id),
    initialData: () => (recorded ? recordingById(id) : undefined),
    refetchInterval: ({ state }) => (working(state.data) || working(state.data?.suggestion) ? 700 : false),
  })
  const name = data?.plan.name
  useEffect(() => {
    if (name) document.title = `${name} · Migration Rehearsal`
    return () => {
      document.title = 'Migration Rehearsal'
    }
  }, [name])
  // Someone who watched it run sees it play. Someone who opens an old result sees it finished.
  const [watched, setWatched] = useState(false)
  if (data && !data.report && !watched) setWatched(true)

  if (!data)
    return (
      <div className="page flex min-h-[55vh] flex-col items-start justify-center gap-6 py-14">
        {error && <Sticker name="lock" turn={-6} floats size="size-36" />}
        <p role="status" className="text-lg">{error ? error.message : 'Loading…'}</p>
        {error && <a href="#new" className="button-main">Pick an example</a>}
      </div>
    )
  const { plan, report, status } = data

  return (
    <article className="page py-10 sm:py-14">
      <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <ViewTransition name={`run-${id}`} share="title" default="none"><span className="font-semibold">{plan.name}{data.saferFor && ', the AI’s version'}</span></ViewTransition>
        <span className="text-sm text-muted">{recorded ? `Recorded ${day(data.createdAt)}` : ago(data.createdAt)}</span>
        {data.saferFor && <a href={`#${data.saferFor}`} className="text-sm underline underline-offset-4">Back to the original</a>}
      </p>
      <div aria-live="polite" className="mt-3">
        {report ? (
          <>
            <h1 className="sm:text-5xl"><VerdictTitle verdict={report.verdict} /></h1>
            <p className="mt-5 max-w-[68ch] text-lg text-pretty">{report.summary}</p>
          </>
        ) : status === 'FAILED' ? (
          <>
            <h1 className="sm:text-5xl">This rehearsal could not run</h1>
            <p className="mt-5 max-w-[68ch] text-lg text-pretty">{data.error}</p>
          </>
        ) : (
          <Progress rehearsal={data} />
        )}
      </div>
      <button type="button" className="button-quiet mt-6" onClick={() => onEdit(plan)}>{recorded ? 'See how it was set up' : 'Edit and run again'}</button>

      {report && (
        <>
          <section aria-label="What happened" className="scheme-dark -mx-5 mt-10 border-rule bg-paper px-5 py-7 text-ink sm:mx-0 sm:rounded-2xl sm:border sm:p-8">
            <RunChart report={report} playAtOnce={watched || recorded} />
          </section>
          {!data.saferFor && report.verdict !== 'SAFE' && (
            <>
              <Safer original={data} report={report} />
              <h2 className="mt-14 border-t-2 border-ink pt-8 text-3xl font-bold">Your change in detail</h2>
            </>
          )}
          <Details report={report} />
        </>
      )}

      <section className="mt-14">
        <h2>What was rehearsed</h2>
        <p className="mt-2 text-muted">
          {count(plan.rows)} rows, {count(plan.requestsPerSecond)} requests a second, {plan.inTransaction ? 'in one transaction' : 'without a transaction'}
          {plan.slowQuery.trim() && `, with a slow query open for ${plan.slowSeconds} s`}.
        </p>
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <Code title="The change" text={plan.migration} />
          <Code title="Normal requests" text={plan.requests} />
        </div>
      </section>
    </article>
  )
}

const SUGGESTING: [Phase, string] = ['SUGGESTING', 'Ask the AI for another way, which can take a few minutes']
const PHASES: [Phase, string][] = [
  ['STARTING', 'Start an empty PostgreSQL'],
  ['FILLING', 'Create your tables and fill them'],
  ['WARMING_UP', 'Send requests to see their normal speed'],
  ['CHANGING', 'Run your change while requests keep arriving'],
  ['SETTLING', 'Wait for things to go back to normal'],
  ['CHECKING', 'Run it once more without requests, to check the data'],
]

/** With a heading id it is a section of a page, about a suggestion. Without one it is the page. */
export function Progress({ rehearsal: { status, phase, saferFor }, heading }: { rehearsal: Rehearsal; heading?: string }) {
  const title = (text: string) => (heading ? <h2 id={heading} className="text-3xl font-bold">{text}</h2> : <h1 className="sm:text-5xl">{text}</h1>)
  if (status === 'QUEUED')
    return (
      <>
        {title('Waiting for its turn')}
        <p className="mt-5 text-lg">Rehearsals run one at a time, so they do not slow each other down.</p>
      </>
    )
  const phases = saferFor ? [SUGGESTING, ...PHASES] : PHASES
  const current = phases.findIndex(([key]) => key === phase)
  return (
    <>
      {title(!saferFor ? 'Rehearsing your change' : phase === 'SUGGESTING' ? 'Writing a safer version' : 'Rehearsing the safer version')}
      <ol className="mt-7 space-y-3 text-lg">
        {phases.map(([key, text], i) => (
          <li key={key} aria-current={i === current ? 'step' : undefined}
            className={`flex items-center gap-3.5 ${i === current ? 'font-semibold' : i > current ? 'text-muted' : ''}`}>
            {i === current ? (
              <Sticker name="request" floats size="size-11" className="-mx-4 -my-3 shrink-0" />
            ) : (
              <span aria-hidden className={`size-3 shrink-0 rounded-full border-2 ${i < current ? 'border-flow bg-flow' : 'border-edge'}`} />
            )}
            {text}
            {i < current && <span className="sr-only">, done</span>}
          </li>
        ))}
      </ol>
    </>
  )
}

export function Code({ title, text, note, copy = false }: { title: string; text: string; note?: string; copy?: boolean }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-rule bg-raised">
      <div className="flex items-center justify-between gap-4 border-b border-rule px-4 py-2 text-sm">
        <h3 className="font-semibold">{title}</h3>
        {copy && (
          <button type="button" className="font-medium underline underline-offset-4" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}>
            <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
          </button>
        )}
      </div>
      <pre className="overflow-x-auto px-4 py-3 font-mono text-sm leading-6" tabIndex={0} aria-label={title}><Sql text={text} /></pre>
      {note && <p className="border-t border-rule px-4 py-2 text-sm text-muted">{note}</p>}
    </div>
  )
}

function Details({ report }: { report: Report }) {
  const row = (label: string, value: (stats: Stats) => string) => (
    <tr className="border-t border-rule">
      <th scope="row" className="py-2.5 pr-4 text-left font-normal">{label}</th>
      <td className="py-2.5 pr-4 text-right text-muted tabular-nums">{value(report.before)}</td>
      <td className="py-2.5 text-right font-semibold tabular-nums">{value(report.during)}</td>
    </tr>
  )
  return (
    <>
      <div className="mt-10 grid gap-x-14 gap-y-12 md:grid-cols-2">
        <section>
          <h2>For your users</h2>
          <table className="mt-3 w-full">
            <thead className="text-sm text-muted">
              <tr>
                <td />
                <th scope="col" className="py-2 pr-4 text-right font-normal">Before</th>
                <th scope="col" className="py-2 text-right font-normal">Once it began</th>
              </tr>
            </thead>
            <tbody>
              {row('Requests', (s) => count(s.requests))}
              {row('Waited half a second or longer', (s) => count(s.slow))}
              {row('Returned an error', (s) => count(s.failed))}
              {row('99% were answered within', (s) => duration(s.p99Ms))}
              {row('Longest wait', (s) => duration(s.worstMs))}
            </tbody>
          </table>
        </section>
        <section>
          <h2>Inside the database</h2>
          <ul className="mt-3 border-b border-rule">
            {report.steps.map((step, i) => (
              <Fact key={i} value={duration(step.ms)} label={<code className="font-mono text-sm wrap-anywhere"><Sql text={step.sql} /></code>} />
            ))}
            {report.waitedForLockMs > 0 && <Fact value={duration(report.waitedForLockMs)} label="Spent waiting for others to finish" />}
            {report.locks.map((lock) => (
              <Fact key={lock.table + lock.mode} value={duration(lock.heldMs)}
                label={<>Held a lock on <code className="font-mono text-sm">{lock.table}</code> <span className="block text-sm text-muted">{lock.mode}: nobody else could {lock.blocksReads ? 'read or write' : 'write'}</span></>} />
            ))}
          </ul>
          {report.locks.length === 0 && <p className="mt-3 text-sm text-muted">It held no lock that stopped others for long enough to be seen.</p>}
        </section>
      </div>
      <details className="mt-10">
        <summary className="cursor-pointer font-medium">See the chart as a table</summary>
        <div className="mt-3 max-h-80 overflow-auto rounded-lg border border-rule" tabIndex={0} role="region" aria-label="Chart data">
          <table className="w-full text-right text-sm tabular-nums">
            <thead className="sticky top-0 bg-raised">
              <tr>{['Arrived at', 'Requests', 'Stuck', 'Failed', 'Longest wait', 'Waiting'].map((h) => <th key={h} scope="col" className="px-3 py-2 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {report.timeline.map((p) => (
                <tr key={p.at} className="border-t border-rule">
                  {[`${(p.at / 1000).toFixed(1)} s`, p.requests, p.slow, p.failed, duration(p.worstMs), p.waiting].map((cell, i) => <td key={i} className="px-3 py-1">{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  )
}

const Fact = ({ label, value }: { label: React.ReactNode; value: string }) => (
  <li className="flex items-baseline justify-between gap-6 border-t border-rule py-2.5">
    <span className="min-w-0">{label}</span>
    <span className="shrink-0 font-semibold tabular-nums">{value}</span>
  </li>
)
