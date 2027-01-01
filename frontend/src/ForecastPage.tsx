import { useEffect, useState, type ReactNode } from 'react'
import { recordingOf, SOURCE, type Plan, type Report, type Stats } from './api.ts'
import type { Forecast, Outcome, Step } from './forecast.ts'
import { count, duration } from './format.ts'
import { Steps } from './LiveStage.tsx'
import { Details, Setup } from './Result.tsx'
import RunChart from './RunChart.tsx'
import SaferForecast from './SaferForecast.tsx'
import { Sql } from './Sql.tsx'
import { useForecast, type State } from './useForecast.ts'
import { Icon, VerdictTitle } from './verdicts.tsx'

/** What a change would probably do, calculated in the browser. */
export default function ForecastPage({ plan, onEdit }: { plan: Plan; onEdit: (plan: Plan) => void }) {
  const { step, forecast, error } = useForecast(plan)
  return (
    <article className="page py-10 sm:py-14">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="font-semibold">{plan.name}</span>
        <span className="rounded-full border border-dashed border-edge px-2.5 py-0.5 text-sm font-medium">Forecast</span>
      </p>
      <div aria-live="polite" className="mt-3">
        {forecast ? (
          <Title forecast={forecast} />
        ) : error ? (
          <>
            <h1 className="sm:text-5xl">This change could not be tried</h1>
            <p className="mt-5 max-w-[68ch] text-lg text-pretty">{error}</p>
          </>
        ) : (
          <h1 className="sm:text-5xl">Trying your change</h1>
        )}
      </div>
      {step && <Stage step={step} plan={plan} />}
      <a href="#new" className="button-quiet mt-6" onClick={() => onEdit(plan)}>{step ? 'Stop' : 'Change it and try again'}</a>
      {forecast && <Found forecast={forecast} plan={plan} onEdit={onEdit} />}
      <Setup plan={plan} title="What was tried" />
    </article>
  )
}

function Title({ forecast: { report, faster, slower, sure } }: { forecast: Forecast }) {
  if (sure)
    return (
      <>
        <h1 className="sm:text-5xl"><VerdictTitle verdict={report.verdict} /></h1>
        <p className="mt-5 max-w-[68ch] text-lg text-pretty">{report.summary}</p>
      </>
    )
  const stuck = ({ slow }: Stats) => (slow ? `${count(slow)} request${slow === 1 ? '' : 's'} would wait half a second or longer` : 'nobody would wait half a second')
  return (
    <>
      <h1 className="sm:text-5xl">Too close to call</h1>
      <p className="mt-5 max-w-[68ch] text-lg text-pretty">
        It depends on how fast the server is. On one twice as fast as this browser, {stuck(faster.during)}. On one half as fast, {stuck(slower.during)}.
      </p>
    </>
  )
}

const STEPS: Step[] = ['STARTING', 'FILLING', 'TRYING', 'CHANGING']

export function Stage({ step, plan, safer = false }: { step: NonNullable<State['step']>; plan: Plan; safer?: boolean }) {
  const steps: (typeof step)[] = safer ? ['REWRITING', ...STEPS] : STEPS
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 20_000)
    return () => clearTimeout(timer)
  }, [step])
  const sentence = {
    REWRITING: 'Trying your change on a small copy, and applying the rules to each part of it.',
    STARTING: safer ? 'Starting a new, empty PostgreSQL.' : 'Starting PostgreSQL in this tab. The first time, it has to be downloaded.',
    FILLING: `Creating your tables and filling them with ${count(plan.rows)} rows.`,
    TRYING: 'Sending each of your requests once, to see which locks they need.',
    CHANGING: `Running ${safer ? 'the safer version' : 'your change'}, and writing down every lock it takes.`,
  }[step]
  return (
    <section aria-label="Progress" className="scheme-dark -mx-5 mt-8 border-rule bg-paper px-5 py-7 text-ink sm:mx-0 sm:rounded-2xl sm:border sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <p className="min-h-14 max-w-[46ch] text-lg leading-7 font-semibold text-pretty" aria-live="polite">{sentence}</p>
        <p className="text-sm text-muted tabular-nums">Step {steps.indexOf(step) + 1} of {steps.length}</p>
      </div>
      <Steps done={steps.indexOf(step) + 1} of={steps.length} />
      {!safer && <pre className="overflow-x-auto font-mono text-sm leading-6" tabIndex={0} aria-label="The change"><Sql text={plan.migration} /></pre>}
      {late && <p role="status" className="mt-5 text-sm text-muted">This takes longer than usual. Keep waiting, or stop it and try fewer rows.</p>}
    </section>
  )
}

function Found({ forecast: { report, requests, sure }, plan, onEdit }: { forecast: Forecast; plan: Plan; onEdit: (plan: Plan) => void }) {
  const real = recordingOf(plan)
  // If the app needs what is gone, or the SQL itself is wrong, no other way of running it helps.
  const curable = !report.during.failed && (report.verdict === 'FAILED' ? report.waitedForLockMs > 0 : report.verdict !== 'SAFE' || !sure)
  return (
    <>
      <section aria-label="What would happen" className="scheme-dark -mx-5 mt-10 border-rule bg-paper px-5 py-7 text-ink sm:mx-0 sm:rounded-2xl sm:border sm:p-8">
        <RunChart report={report} playAtOnce sticker={sure} />
      </section>

      <section className="mt-14">
        <h2 className="text-3xl font-bold">What your app would notice</h2>
        <ul className="mt-5 border-b border-rule">
          {requests.map((request, i) => <Request key={i} request={request} />)}
        </ul>
        <Advice report={report} sure={sure} />
      </section>

      {curable && (
        <>
          <SaferForecast plan={plan} report={report} onEdit={onEdit} />
          <h2 className="mt-14 border-t-2 border-ink pt-8 text-3xl font-bold">Your change in detail</h2>
        </>
      )}

      {real?.report && (
        <section className="mt-14">
          <h2>How close is it?</h2>
          <p className="mt-2 max-w-[68ch] text-pretty text-muted">
            You did not change this example, so there is <a href={`#${real.id}`} className="text-ink underline underline-offset-4">a recording of a real run</a> to compare with.
          </p>
          <Comparison rows={[['Waited half a second or longer', (s) => count(s.slow)], ['Returned an error', (s) => count(s.failed)], ['Longest wait', (s) => duration(s.worstMs)]]} forecast={report.during} real={real.report.during} />
        </section>
      )}

      <Details report={report} />

      <section className="mt-14 rounded-2xl border border-dashed border-edge p-6 sm:p-8">
        <h2>How far to trust this</h2>
        <p className="mt-2 max-w-[75ch] text-pretty">
          Your change really ran, in a PostgreSQL inside this tab, and nothing you typed was sent anywhere. Only one connection fits in there, so who would have waited is calculated from the locks it took.
          For <a href={`${SOURCE}/blob/main/findings/forecast.md`} className="underline underline-offset-4">15 upgrades of real projects</a> it gave the right answer 14 times, and after a correction all 15 times.
          Its times were up to six times too long, or three times too short, and it cannot see waits for a busy disk.
        </p>
        <a href={`${SOURCE}#run-it`} className="button-quiet mt-5">Measure it for real on your computer</a>
      </section>
    </>
  )
}

function Request({ request: { sql, requests, slow, failed, worstMs, error, waitsFor } }: { request: Outcome }) {
  const [kind, title] = failed ? ['bad', 'Returns an error'] as const : slow ? ['bad', `Waits up to ${duration(worstMs)}`] as const : ['good', worstMs >= 100 ? `Waits ${duration(worstMs)} at most` : 'Keeps working'] as const
  const why = !waitsFor ? '' : {
    table: 'table' in waitsFor && <>Needs <code className="font-mono">{waitsFor.table}</code>, which your change has locked or is waiting for.</>,
    rows: 'table' in waitsFor && <>Wants to change rows of <code className="font-mono">{waitsFor.table}</code> that your change has already touched.</>,
    connection: 'Needs nothing that is locked, but the requests that wait take up all 20 connections.',
  }[waitsFor.what]
  return (
    <li className="grid gap-x-10 gap-y-2 border-t border-rule py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <code className="font-mono text-sm leading-6 wrap-anywhere"><Sql text={sql} /></code>
      <div>
        <p className={`flex items-center gap-1.5 font-semibold ${kind === 'bad' ? 'text-bad' : 'text-good'}`}><Icon name={kind} />{title}</p>
        {error && <p className="mt-1 text-sm">{count(failed)} of {count(requests)} fail with: <span className="font-mono wrap-anywhere">{error}</span></p>}
        {slow > 0 && <p className="mt-1 text-sm">{count(slow)} of {count(requests)} wait half a second or longer.</p>}
        {(slow > 0 || worstMs >= 100) && why && <p className="mt-1 text-sm text-muted">{why}</p>}
      </div>
    </li>
  )
}

/** The same advice as in the comment on a pull request (Comment.java). */
function Advice({ report, sure }: { report: Report; sure: boolean }) {
  const advice: ReactNode[] = []
  const link = (to: string, text: string) => <a href={SOURCE + to} className="underline underline-offset-4">{text}</a>
  if (report.during.failed) advice.push('First release a version of your app that works with the old and the new tables. Then make this change.')
  if (report.verdict === 'FAILED' && report.waitedForLockMs) advice.push(<>Giving up is right, because nobody has to wait. Now let it try again until it works: {link('/blob/main/docs/locks.md#when-a-change-has-to-wait', 'copy the loop that does this')}.</>)
  else if (report.during.slow && report.waitedForLockMs > (report.locks[0]?.heldMs ?? 0)) advice.push(<>Do not let the change wait in line. Give up after a moment and try again: {link('/blob/main/docs/locks.md#when-a-change-has-to-wait', 'copy the loop that does this')}.</>)
  else if (report.during.slow && report.locks[0]?.mode === 'ROWS') advice.push('Change the rows in small steps, each in a transaction of its own. Then nobody waits longer than one step.')
  else if (report.during.slow) advice.push(<>The change keeps others out of the table for as long as it takes. Add indexes with <code className="font-mono text-sm">CREATE INDEX CONCURRENTLY</code>. To fill or change a column, add a new one and fill it in small steps, {link('/blob/main/findings/umami/safer/v2.11.0-safer.sql', 'like this')}.</>)
  return advice.length > 0 && (
    <div className="mt-8 max-w-[75ch] border-l-4 border-stuck pl-5">
      <h3 className="font-semibold">{sure ? 'What to do' : 'To be on the safe side'}</h3>
      {advice.map((text, i) => <p key={i} className="mt-1.5 text-pretty">{text}</p>)}
    </div>
  )
}

function Comparison({ rows, forecast, real }: { rows: [string, (stats: Stats) => string][]; forecast: Stats; real: Stats }) {
  return (
    <table className="mt-3 w-full max-w-2xl">
      <thead className="text-sm text-muted">
        <tr>
          <td />
          <th scope="col" className="py-2 pr-4 text-right font-normal">Forecast</th>
          <th scope="col" className="py-2 text-right font-normal">Real run</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label} className="border-t border-rule">
            <th scope="row" className="py-2.5 pr-4 text-left font-normal">{label}</th>
            <td className="py-2.5 pr-4 text-right font-semibold tabular-nums">{value(forecast)}</td>
            <td className="py-2.5 text-right font-semibold tabular-nums">{value(real)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
