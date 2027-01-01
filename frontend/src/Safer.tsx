import { useMutation, useQueryClient } from '@tanstack/react-query'
import { recorded, suggest, type Rehearsal, type Report, type Stats } from './api.ts'
import { Code, Working } from './Result.tsx'
import { count, duration } from './format.ts'
import { judge, TONES } from './judge.ts'
import LiveStage from './LiveStage.tsx'
import RunChart from './RunChart.tsx'

/** Offers a rewritten change for a rehearsal that went badly, and shows how that one did in its own rehearsal. */
export default function Safer({ original, report }: { original: Rehearsal; report: Report }) {
  const queries = useQueryClient()
  const ask = useMutation({
    mutationFn: () => suggest(original.id),
    onSettled: () => queries.invalidateQueries({ queryKey: ['rehearsal', original.id] }),
  })
  const { suggestion } = original
  const working = suggestion?.status === 'QUEUED' || suggestion?.status === 'RUNNING'
  const judgement = suggestion?.report ? judge(report, suggestion.report) : null

  return (
    <section className="mt-14 border-t-2 border-ink pt-8" aria-labelledby="safer">
      <div aria-live="polite">
        {!suggestion ? (
          <>
            <h2 id="safer" className="text-3xl font-bold">Is there a safer way?</h2>
            <p className="mt-3 max-w-[62ch] text-lg text-pretty">
              An AI model rewrites your change. The new version then goes through the same rehearsal, so you see whether it really is better.
            </p>
          </>
        ) : working ? (
          <Working rehearsal={suggestion} heading="safer" />
        ) : judgement ? (
          <>
            <h2 id="safer" className={`text-3xl font-bold ${TONES[judgement.tone]}`}>{judgement.title}</h2>
            <p className="mt-3 max-w-[62ch] text-lg text-pretty">{judgement.text}</p>
          </>
        ) : (
          <>
            <h2 id="safer" className="text-3xl font-bold">No safer version yet</h2>
            <p className="mt-3 max-w-[62ch] text-lg text-pretty">{suggestion.error}</p>
          </>
        )}
      </div>

      {suggestion?.status === 'RUNNING' && <LiveStage rehearsal={suggestion} />}
      {suggestion && !working && (
        <>
          {suggestion.explanation && (
            <figure className="mt-5 max-w-[62ch] text-muted">
              <figcaption className="text-sm font-semibold text-ink">In the AI’s own words. They can be wrong: only its SQL is tested.</figcaption>
              <blockquote className="mt-1.5 whitespace-pre-line text-pretty">{suggestion.explanation}</blockquote>
            </figure>
          )}
          {suggestion.report && (
            <div className="mt-8 grid items-start gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
              <Code title="The AI’s version" text={suggestion.plan.migration} copy
                note={suggestion.plan.inTransaction ? 'Run it in one transaction.' : 'Run it without a transaction around it.'} />
              <Comparison name="The AI’s" before={report} after={suggestion.report} />
            </div>
          )}
          {judgement && <Differences name="The AI’s" missing={judgement.missing} extra={judgement.extra} />}
          {suggestion.report && (
            <>
              <div role="group" aria-label="Rehearsal of the AI’s version" className="scheme-dark -mx-5 mt-8 border-rule bg-paper px-5 py-7 text-ink sm:mx-0 sm:rounded-2xl sm:border sm:p-8">
                <RunChart report={suggestion.report} />
              </div>
              <a href={`#${suggestion.id}`} className="mt-4 inline-block font-medium underline underline-offset-4">See every detail of this rehearsal</a>
            </>
          )}
        </>
      )}

      {!recorded && !working && judgement?.tone !== 'good' && (
        <div className="mt-6">
          <button type="button" className={suggestion ? 'button-quiet' : 'button-main'} disabled={ask.isPending} onClick={() => ask.mutate()}>
            {ask.isPending ? 'Sending…' : suggestion ? 'Try another version' : 'Find a safer version'}
          </button>
          {ask.error && <p role="alert" className="mt-3 font-medium text-bad">{ask.error.message}</p>}
          <p className="mt-3 max-w-[62ch] text-sm text-muted">Your SQL and this result go to the AI model your server is set up with. Unless you changed it, that runs on this computer.</p>
        </div>
      )}
    </section>
  )
}

export function Comparison({ name, before, after }: { name: string; before: Report; after: Report }) {
  const row = (label: string, value: (stats: Stats, report: Report) => string) => (
    <tr className="border-t border-rule">
      <th scope="row" className="py-2.5 pr-3 text-left font-normal">{label}</th>
      <td className="py-2.5 pr-3 text-right text-muted tabular-nums">{value(before.during, before)}</td>
      <td className="py-2.5 text-right font-semibold tabular-nums">{value(after.during, after)}</td>
    </tr>
  )
  return (
    <table className="w-full border-b border-rule">
      <thead className="text-sm text-muted">
        <tr>
          <td />
          <th scope="col" className="py-2 pr-3 text-right font-normal">Yours</th>
          <th scope="col" className="py-2 text-right font-normal">{name}</th>
        </tr>
      </thead>
      <tbody>
        {row('Held up half a second or longer', (s) => count(s.slow))}
        {row('Returned an error', (s) => count(s.failed))}
        {row('Longest wait', (s) => duration(s.worstMs))}
        {row('The change took', (_, r) => duration(r.migrationMs))}
      </tbody>
    </table>
  )
}

export function Differences({ name, missing, extra }: { name: string; missing: string[]; extra: string[] }) {
  if (!missing.length && !extra.length) return null
  return (
    <div className="mt-6">
      <h3 className="font-semibold">Differences in the result</h3>
      <ul className="mt-2 space-y-1.5 font-mono text-sm wrap-anywhere">
        {missing.map((line) => <li key={`-${line}`}><span className="font-sans font-semibold text-warn">Only yours:</span> {line}</li>)}
        {extra.map((line) => <li key={`+${line}`}><span className="font-sans font-semibold text-warn">Only {name.replace('The', 'the')}:</span> {line}</li>)}
      </ul>
    </div>
  )
}
