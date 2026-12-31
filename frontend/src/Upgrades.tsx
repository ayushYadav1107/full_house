import { useEffect, useState } from 'react'
import { SOURCE } from './api.ts'
import { projectOf, projects, safer, upgrades, wentBadly, type Upgrade } from './findings.ts'
import { count, duration } from './format.ts'
import QueueChart from './QueueChart.tsx'
import Sticker from './Sticker.tsx'
import { Badge } from './verdicts.tsx'

const worst = upgrades.reduce((a, b) => (b.longest > a.longest ? b : a))
const theirs = upgrades.find((upgrade) => safer.file === upgrade.file.replace('.md', '-safer.md'))!
const nameOf = (upgrade: Upgrade) => `${projectOf(upgrade)} ${upgrade.version}`
const verdictOf = ({ result }: Upgrade) => (result.includes('blocks') ? 'BLOCKS' : result === 'breaks' ? 'BREAKS' : 'SAFE')

/** Fifteen upgrades of real projects, from the findings folder: npm run findings. */
export default function Upgrades() {
  useEffect(() => {
    document.title = 'Real upgrades · Migration Rehearsal'
    return () => {
      document.title = 'Migration Rehearsal'
    }
  }, [])

  return (
    <>
      <section className="scheme-dark -mt-px bg-paper pt-8 pb-14 text-ink sm:pt-14">
        <div className="page">
          <div className="grid items-end gap-x-14 gap-y-6 lg:grid-cols-[1fr_25rem]">
            <div className="relative">
              <h1>{upgrades.length} real upgrades. {wentBadly.length} went badly.</h1>
              <Sticker name="clock" turn={10} floats className="absolute right-0 -top-18 max-lg:hidden" />
            </div>
            <p className="text-lg text-pretty text-muted">
              Umami counts website visits and Mattermost is a team chat. Their own database changes ran here on a million rows, while 200 requests a second kept arriving.
            </p>
          </div>
          <h2 className="mt-12 text-2xl">The worst one: {nameOf(worst)}</h2>
          <p className="mt-2 max-w-[68ch] text-pretty text-muted">
            {count(worst.stuck)} of {count(worst.requests)} requests waited half a second or longer. The longest took {duration(worst.longest)}, and in the first round {duration(worst.rounds[0])}.
          </p>
          <div className="mt-7">
            <QueueChart runs={[{ name: nameOf(worst), verdict: verdictOf(worst), curve: worst.curve! }]} label={worst.summary} playAtOnce />
          </div>
        </div>
      </section>

      <div className="page">
        <section className="pt-16">
          <h2 className="text-3xl font-bold">All {upgrades.length}, rehearsed twice</h2>
          <p className="mt-3 max-w-[68ch] text-lg text-pretty">
            The two dots are the longest wait in each round. Every line is ten times longer than the one before it. Open an upgrade to see what happened.
          </p>
          <p className="mt-3 max-w-[68ch] text-pretty text-muted">
            “Breaks the app” means that the version that was still running got errors. That only matters if it keeps running during the upgrade. If you stop it first there are no errors, but it is down until the change is done.
          </p>
          {projects.map((project) => (
            <section key={project.name} className="mt-12">
              <div className={`${ROW} items-end`}>
                <div>
                  <h3 className="text-2xl font-bold">{project.name}</h3>
                  <p className="mt-1.5 max-w-[60ch] text-sm text-pretty text-muted">
                    {project.about}. <a href={project.sql} className="text-ink underline underline-offset-4">Read their SQL</a>
                  </p>
                </div>
                <Scale />
              </div>
              <div className="mt-2 border-b border-rule">
                {project.upgrades.map((upgrade) => <Row key={upgrade.version} upgrade={upgrade} />)}
              </div>
            </section>
          ))}
        </section>

        <section className="mt-20 border-t-2 border-ink pt-8">
          <h2 className="text-3xl font-bold">Can it be done better?</h2>
          <p className="mt-3 max-w-[68ch] text-lg text-pretty">
            Much better, but not perfectly. {nameOf(theirs)} fills a new column in one go. <a href={`${SOURCE}/blob/main/findings/umami/safer/v2.11.0-safer.sql`} className="underline underline-offset-4">The safer version</a> gives
            the same result in small steps: {count(safer.stuck)} stuck requests instead of {count(theirs.stuck)}, no errors instead of {count(theirs.errors)}, and a longest wait of {duration(safer.longest)} instead of {duration(theirs.longest)}.
          </p>
          <Stage>
            <QueueChart runs={[{ name: 'Their version', curve: theirs.curve! }, { name: 'The safer version', safer: true, curve: safer.curve! }]}
              label={`Their version: ${theirs.summary} The safer version: ${safer.summary}`} />
          </Stage>
          <p className="mt-5 max-w-[68ch] text-pretty text-muted">
            Everything still stood still twice, for a few seconds each time, in all four runs. By then nobody was waiting for a lock: they were waiting for the disk. So even this one is best run at a quiet time.
          </p>
        </section>

        <section className="mt-16 pb-20">
          <h2 className="text-2xl font-bold">What this does not tell you</h2>
          <ul className="mt-4 max-w-[68ch] list-disc space-y-2 pl-5 text-pretty marker:text-muted">
            <li>A small installation will hardly notice any of this.</li>
            <li>It ran on one laptop. Your times will differ, but which upgrades lock a table will not.</li>
            <li>The tables and the changes are real. The rows and the requests are made up, and only go to the biggest tables.</li>
          </ul>
          <a href={`${SOURCE}/tree/main/findings#readme`} className="button-quiet mt-7">How it was measured, and how to repeat it</a>
        </section>
      </div>
    </>
  )
}

const Stage = ({ children }: { children: React.ReactNode }) => (
  <div className="scheme-dark -mx-5 mt-7 border-rule bg-paper px-5 py-7 text-ink sm:mx-0 sm:rounded-2xl sm:border sm:p-8">{children}</div>
)

const ROW = 'grid gap-x-8 gap-y-3 md:grid-cols-[minmax(0,1fr)_minmax(0,24rem)_1.25rem]'
/** From 10 ms to 160 s, where every step is ten times longer. */
const at = (ms: number) => `${((Math.log10(ms) - 1) / 4.2) * 100}%`

const Scale = () => (
  <div className="relative mr-16 h-10 text-xs text-muted tabular-nums" aria-hidden>
    <span className="absolute top-0 -translate-x-1/2 font-medium whitespace-nowrap text-ink" style={{ left: at(500) }}>half a second</span>
    {[10, 100, 1000, 10_000, 100_000].map((ms) => (
      <span key={ms} className={`absolute bottom-0 whitespace-nowrap ${ms > 10 ? '-translate-x-1/2' : ''}`} style={{ left: at(ms) }}>{duration(ms)}</span>
    ))}
  </div>
)

function Row({ upgrade }: { upgrade: Upgrade }) {
  const [seen, setSeen] = useState(false) // stays there, so that closing can be animated too
  const { version, result, rounds, why, summary, curve } = upgrade
  const [shortest, longest] = [Math.min(...rounds), Math.max(...rounds)]
  const colour = result === 'safe' ? 'bg-flow' : 'bg-stuck'
  return (
    <details className="group border-t border-rule" onToggle={() => setSeen(true)}>
      <summary onClick={() => setSeen(true)} className={`${ROW} -mx-3 cursor-pointer list-none rounded-lg px-3 py-4 hover:bg-ink/4 [&::-webkit-details-marker]:hidden`}>
        <div>
          <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="text-lg font-bold tabular-nums">{version}</span>
            <span className="flex flex-wrap gap-x-4 text-sm">
              {result.includes('blocks') && <Badge status="DONE" verdict="BLOCKS" />}
              {result.includes('breaks') && <Badge status="DONE" verdict="BREAKS" />}
              {result === 'safe' && <Badge status="DONE" verdict="SAFE" />}
            </span>
          </p>
          <p className="mt-1 text-pretty text-muted">{why.split('`').map((part, i) => (i % 2 ? <code key={i} className="font-mono text-sm">{part}</code> : part))}</p>
        </div>
        <div className="relative mr-16 min-h-7 md:-my-4" role="img" aria-label={`Longest wait: ${duration(rounds[0])} in the first round, ${duration(rounds[1])} in the second.`}>
          {[10, 100, 1000, 10_000, 100_000].map((ms) => <span key={ms} className="absolute inset-y-0 border-l border-rule" style={{ left: at(ms) }} />)}
          <span className="absolute inset-y-0 border-l border-dashed border-ink" style={{ left: at(500) }} />
          <span className={`absolute top-1/2 h-0.5 -translate-y-1/2 ${colour}`} style={{ left: at(shortest), right: `calc(100% - ${at(longest)})` }} />
          {rounds.map((ms, i) => <span key={i} className={`arrives absolute top-1/2 size-3 -translate-1/2 rounded-full ring-2 ring-paper ${colour}`} style={{ left: at(ms) }} />)}
          <span className="arrives absolute top-1/2 ml-3.5 -translate-y-1/2 bg-paper px-0.5 text-sm font-semibold whitespace-nowrap tabular-nums group-hover:bg-transparent" style={{ left: at(longest) }}>{duration(longest)}</span>
        </div>
        <svg viewBox="0 0 20 20" aria-hidden className="size-5 self-center fill-none stroke-muted stroke-2 transition-transform group-open:rotate-180 max-md:hidden">
          <path d="M5 8l5 5 5-5" />
        </svg>
      </summary>
      {seen && (
        <div className="pb-7">
          <div className="scheme-dark rounded-2xl border border-rule bg-paper p-5 text-ink sm:p-8">
            <p className="max-w-[72ch] text-pretty wrap-anywhere">{summary}</p>
            {curve && <div className="mt-7"><QueueChart runs={[{ name: nameOf(upgrade), verdict: verdictOf(upgrade), curve }]} label={summary} playAtOnce /></div>}
            <a href={`${SOURCE}/blob/main/findings/${upgrade.file}`} className="mt-5 inline-block text-sm font-medium underline underline-offset-4">Read the full report</a>
          </div>
        </div>
      )}
    </details>
  )
}
