import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { newest, recorded, recordings } from './api.ts'
import { upgrades, wentBadly } from './findings.ts'
import { ago, count, duration } from './format.ts'
import RunChart from './RunChart.tsx'
import { Sql } from './Sql.tsx'
import { Badge } from './verdicts.tsx'

const [blocked, timedOut] = recordings

export default function Home() {
  const [safe, setSafe] = useState(false)
  const { plan, report } = safe ? timedOut : blocked
  const { slow, requests, worstMs } = report.during

  return (
    <>
      <section className="scheme-dark -mt-px bg-paper pt-8 pb-14 text-ink sm:pt-14">
        <div className="page">
          <div className="grid items-end gap-x-14 gap-y-6 lg:grid-cols-[1fr_23rem]">
            <h1>One line of SQL. {count(blocked.report.during.slow)} requests stuck.</h1>
            <div>
              <p className="text-lg text-pretty text-muted">
                Migration Rehearsal runs your database change on a throwaway PostgreSQL while requests keep arriving, so you find out before your users do.
              </p>
              <a href="#new" className="button-main mt-5">{recorded ? 'Try an example' : 'Rehearse a change'}</a>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-4 sm:mt-12">
            <div role="group" aria-label="Which run to show" className="flex rounded-lg border border-edge p-0.5 text-sm font-medium">
              {[false, true].map((option) => (
                <button key={String(option)} type="button" aria-pressed={safe === option} onClick={() => setSafe(option)}
                  className="rounded-md px-3.5 py-1.5 aria-pressed:bg-action aria-pressed:text-on-action">
                  {option ? 'With a lock timeout' : 'As written'}
                </button>
              ))}
            </div>
            <code className="font-mono text-sm wrap-anywhere"><Sql text={plan.migration.replaceAll('\n', ' ')} /></code>
          </div>
          <div className="mt-7">
            <RunChart key={String(safe)} report={report} playAtOnce />
          </div>
          <p className="mt-6 max-w-[75ch] text-pretty">
            {safe
              ? `The change gave up after 0.2 seconds, so nobody waited longer than ${duration(worstMs)}. It did not go through, and can be tried again once the slow query is done.`
              : `${count(slow)} of ${count(requests)} requests waited half a second or longer, and the slowest took ${duration(worstMs)}.`}{' '}
            <span className="text-muted">
              A real run at its real speed: {count(plan.rows)} rows, {plan.requestsPerSecond} requests a second, on one laptop.
            </span>
          </p>
        </div>
      </section>

      <div className="page">
        <section className="py-16">
          <h2 className="text-3xl font-bold">How a harmless change stops a site</h2>
          <ol className="mt-8 grid gap-x-10 gap-y-8 md:grid-cols-3">
            {[
              ['A slow query is reading the table', 'A report, an export, a backup. On its own it bothers nobody.'],
              ['The change waits for it', 'Adding a column needs the table to itself for a moment, so it gets in line.'],
              ['Everyone else waits for the change', 'PostgreSQL serves the line in order. Requests that would have been fine now queue too.'],
            ].map(([title, text], i) => (
              <li key={title} className="border-t-2 border-ink pt-4">
                <p className="font-semibold"><span className="mr-2 text-muted tabular-nums">{i + 1}.</span>{title}</p>
                <p className="mt-1.5 text-pretty text-muted">{text}</p>
              </li>
            ))}
          </ol>
        </section>
        <section className="mb-16 grid items-center gap-x-14 gap-y-6 border-y border-rule py-12 md:grid-cols-[auto_1fr]">
          <p className="text-7xl font-bold tracking-tight text-bad tabular-nums sm:text-8xl">
            {wentBadly.length}<span className="ml-3 text-3xl text-muted">of {upgrades.length}</span>
          </p>
          <div>
            <h2 className="text-3xl font-bold">It happens in real projects</h2>
            <p className="mt-3 max-w-[60ch] text-lg text-pretty text-muted">
              Umami and Mattermost are open-source tools that people run on their own servers. Rehearsed with their own SQL, {wentBadly.length} of {upgrades.length} upgrades made people wait or broke the version that was still running.
            </p>
            <a href="#upgrades" className="button-quiet mt-5">See all {upgrades.length}</a>
          </div>
        </section>
        <Past />
      </div>
    </>
  )
}

function Past() {
  const { data, error } = useQuery({
    queryKey: ['newest'],
    queryFn: newest,
    refetchInterval: ({ state }) => (state.data?.some((r) => ['QUEUED', 'RUNNING'].includes(r.status)) ? 2000 : false),
  })
  return (
    <section className="pb-20">
      <div className="flex items-end justify-between gap-4">
        <h2 className="text-3xl font-bold">{recorded ? 'Every recorded run' : 'Your rehearsals'}</h2>
        {!recorded && <a href="#new" className="button-quiet">New rehearsal</a>}
      </div>
      {error && <p role="alert" className="mt-6 text-bad">{error.message}</p>}
      {data?.length === 0 && <p className="mt-6 text-muted">None yet. Pick one of the examples to see your first result in about ten seconds.</p>}
      <ul className="mt-6 border-b border-rule">
        {data?.map((r) => (
          <li key={r.id} className="border-t border-rule">
            <a href={`#${r.id}`} className="-mx-3 grid gap-x-6 gap-y-1 rounded-lg px-3 py-4 hover:bg-ink/4 sm:grid-cols-[1fr_11rem_13rem_7rem] sm:items-baseline">
              <span className="font-semibold">{r.name}</span>
              <Badge status={r.status} verdict={r.verdict} />
              <span className="text-sm text-muted tabular-nums">
                {r.failed ? `${count(r.failed)} of ${count(r.requests!)} got an error` : r.slow ? `${count(r.slow)} stuck, up to ${duration(r.worstMs!)}` : r.worstMs !== null && `Longest wait ${duration(r.worstMs)}`}
              </span>
              {!recorded && <span className="text-sm text-muted sm:text-right">{ago(r.createdAt)}</span>}
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
