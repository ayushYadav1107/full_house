import { useQuery } from '@tanstack/react-query'
import { useState, ViewTransition } from 'react'
import { newest, recorded, recordings } from './api.ts'
import { projectOf, upgrades, wentBadly } from './findings.ts'
import { ago, count, duration } from './format.ts'
import QueueLab from './QueueLab.tsx'
import RunChart from './RunChart.tsx'
import { Sql } from './Sql.tsx'
import Sticker, { VerdictSticker } from './Sticker.tsx'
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
            <div className="relative">
              <h1>One line of SQL. {count(blocked.report.during.slow)} requests stuck.</h1>
              <Sticker name="lock" turn={9} floats className="absolute right-0 -top-18 max-lg:hidden" />
            </div>
            <div>
              <p className="text-lg text-pretty text-muted">
                Your tests run in an empty house. Here your database change runs in front of a full one: a throwaway PostgreSQL, while requests keep arriving.
              </p>
              <div className="mt-5 flex items-center justify-between gap-6">
                <a href="#new" className="button-main">{recorded ? 'Try your own SQL' : 'Rehearse a change'}</a>
                <Sticker name="ticket" turn={-8} floats className="-my-6 mr-4 shrink-0" />
              </div>
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-4 sm:mt-12">
            <div role="group" aria-label="Which run to show" className="relative grid grid-cols-2 rounded-lg border border-edge p-0.5 text-center text-sm font-medium">
              <span aria-hidden className={`absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-md bg-action transition-[translate] duration-300 ease-out ${safe ? 'translate-x-full' : ''}`} />
              {[false, true].map((option) => (
                <button key={String(option)} type="button" aria-pressed={safe === option} onClick={() => setSafe(option)}
                  className="relative rounded-md px-3.5 py-1.5 transition-colors duration-300 aria-pressed:text-on-action">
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

      <Tape />
      <div className="page">
        <QueueLab />
        <section className="rises relative mb-16 grid items-center gap-x-14 gap-y-6 border-y border-rule py-12 md:grid-cols-[auto_1fr]">
          <Sticker name="works" turn={9} floats size="size-36" className="absolute right-4 -bottom-7 max-lg:hidden" />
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

/** Moves only when the page scrolls, so nobody needs a way to stop it. */
function Tape() {
  const facts = wentBadly.filter((upgrade) => upgrade.stuck > 0).toSorted((a, b) => b.longest - a.longest)
  return (
    <a href="#upgrades" className="relative z-10 -my-3 block overflow-clip py-7 text-[#0b2422]" aria-label={`${wentBadly.length} of ${upgrades.length} real upgrades went badly. See them all.`}>
      <span aria-hidden className="block w-[110%] -translate-x-[4%] -rotate-1 border-y-4 border-[#0b2422] bg-[#ffc93c] py-2.5 shadow-lg">
        <span className="tape flex w-max items-center gap-6 font-bold whitespace-nowrap tabular-nums">
          {[...facts, ...facts].map((upgrade, i) => (
            <span key={i} className="flex items-center gap-6">
              <span>{projectOf(upgrade)} {upgrade.version} <span className="font-medium">kept someone waiting for {duration(upgrade.longest)}</span></span>
              <span className="h-5 w-10 bg-[repeating-linear-gradient(115deg,#0b2422_0_7px,transparent_7px_14px)]" />
            </span>
          ))}
        </span>
      </span>
    </a>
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
          <li key={r.id} className="rises border-t border-rule">
            <a href={`#${r.id}`} className="group relative -mx-3 grid gap-x-6 gap-y-1 rounded-lg px-3 py-4 hover:bg-ink/4 sm:grid-cols-[1fr_11rem_13rem_7rem] sm:items-baseline">
              <ViewTransition name={`run-${r.id}`} share="title" default="none"><span className="w-fit font-semibold">{r.name}</span></ViewTransition>
              <Badge status={r.status} verdict={r.verdict} />
              <span className="text-sm text-muted tabular-nums">
                {r.failed ? `${count(r.failed)} of ${count(r.requests!)} got an error` : r.slow ? `${count(r.slow)} stuck, up to ${duration(r.worstMs!)}` : r.worstMs !== null && `Longest wait ${duration(r.worstMs)}`}
              </span>
              {!recorded && <span className="text-sm text-muted sm:text-right">{ago(r.createdAt)}</span>}
              {r.verdict && <VerdictSticker verdict={r.verdict} size="size-24" className="pointer-events-none absolute top-1/2 right-6 z-10 -mt-12 hidden rotate-6 lg:group-hover:block lg:group-focus-visible:block" />}
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
