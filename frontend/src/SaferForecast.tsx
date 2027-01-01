import { useRef, useState } from 'react'
import { SOURCE, type Plan, type Report } from './api.ts'
import { Stage } from './ForecastPage.tsx'
import { judge, TONES } from './judge.ts'
import QueueChart from './QueueChart.tsx'
import { Code } from './Result.tsx'
import { Comparison, Differences } from './Safer.tsx'
import { isKnown, useForecast } from './useForecast.ts'
import { Icon } from './verdicts.tsx'

type Props = { plan: Plan; report: Report; onEdit: (plan: Plan) => void }

/** Rewrites a change that went badly, with fixed rules, and shows both forecasts next to each other. */
export default function SaferForecast(props: Props) {
  const [asked, setAsked] = useState(() => isKnown(props.plan, true))
  const section = useRef<HTMLElement>(null)
  const ask = (now: boolean) => {
    setAsked(now)
    section.current?.focus({ preventScroll: true }) // the button that was pressed goes away
  }
  return (
    <section ref={section} tabIndex={-1} className="mt-14 border-t-2 border-ink pt-8 outline-none" aria-labelledby="safer">
      {asked ? (
        <Answer {...props} onStop={() => ask(false)} />
      ) : (
        <>
          <h2 id="safer" className="text-3xl font-bold">Is there a safer way?</h2>
          <p className="mt-3 max-w-[62ch] text-lg text-pretty">
            Often there is. Fixed rules rewrite your change, without AI. The new version gets the same forecast, and both run on a small copy to check that they leave the same tables and rows behind.
          </p>
          <button type="button" className="button-main mt-6" onClick={() => ask(true)}>Write a safer version</button>
        </>
      )}
    </section>
  )
}

const curveOf = ({ migration, timeline }: Report) => ({ began: migration.from / 1000, seconds: timeline.at(-1)!.at / 1000, waiting: timeline.map((point) => point.waiting) })

function Answer({ plan, report, onEdit, onStop }: Props & { onStop: () => void }) {
  const { step, forecast, safer, error } = useForecast(plan, true)
  if (step)
    return (
      <>
        <h2 id="safer" className="text-3xl font-bold">{step === 'REWRITING' ? 'Writing a safer version' : 'Trying the safer version'}</h2>
        <Stage step={step} plan={plan} safer />
        <button type="button" className="button-quiet mt-6" onClick={onStop}>Stop</button>
      </>
    )
  if (!forecast || !safer)
    return (
      <div role="status">
        <h2 id="safer" className="text-3xl font-bold">No safer version from here</h2>
        <p className="mt-3 max-w-[62ch] text-lg text-pretty">{error}</p>
      </div>
    )

  const judged = judge({ ...report, outcome: safer.before }, { ...forecast.report, schema: safer.after.schema, outcome: safer.after })
  const { tone, title, text } = judged.tone === 'good' && !forecast.sure ? { tone: 'warn' as const, title: 'Better, but too close to call', text: 'It does the same job. On a slower server, some requests could still wait half a second or longer.' } : judged
  const counted = !safer.after.data.some((line) => line.includes('checksum'))
  return (
    <>
      <div role="status">
        <h2 id="safer" className={`text-3xl font-bold ${TONES[tone]}`}>{title}</h2>
        <p className="mt-3 max-w-[62ch] text-lg text-pretty">{text}{counted && ' Random values and times are different every time, so the rows were only counted.'}</p>
      </div>
      <div className="scheme-dark -mx-5 mt-8 border-rule bg-paper px-5 py-7 text-ink sm:mx-0 sm:rounded-2xl sm:border sm:p-8">
        <QueueChart runs={[{ name: 'Your version', curve: curveOf(report) }, { name: 'The safer version', safer: true, curve: curveOf(forecast.report) }]}
          label={`Your version: ${report.summary} The safer version: ${forecast.report.summary}`} playAtOnce />
      </div>
      <Differences name="The safer one" missing={judged.missing} extra={judged.extra} />
      <div className="mt-10 grid items-start gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 max-lg:order-last">
          <Code title="The safer version" text={safer.migration} copy note="Run it without a transaction around it. If it stops halfway, the steps that are done stay done." />
          <button type="button" className="button-quiet mt-4" onClick={() => onEdit(safer.plan)}>Edit this version</button>
        </div>
        <div>
          <h3 className="font-semibold">What it does differently</h3>
          <ul className="mt-3 mb-8 space-y-3">
            {safer.reasons.map((reason) => <li key={reason} className="flex gap-2.5 text-pretty"><span className="mt-1 text-good"><Icon name="good" /></span>{reason}</li>)}
          </ul>
          <Comparison name="The safer one" before={report} after={forecast.report} />
          <p className="mt-3 text-sm text-pretty text-muted">
            Both are forecasts, and the tables and rows were compared on copies with at most 1,000 rows. I also <a href={`${SOURCE}/blob/main/findings/README.md#safer-versions-without-ai`} className="text-ink underline underline-offset-4">measured eight changes that were rewritten like this</a>: nobody was stuck.
          </p>
        </div>
      </div>
    </>
  )
}
