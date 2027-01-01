import { useState } from 'react'
import { Story, Wide, type Scene } from './HowItWorks.tsx'

type Part = { x: number; y: number; w: number; h: number; title: string; text: string; store?: boolean }
const PARTS = {
  pr: { x: 10, y: 24, w: 180, h: 70, title: 'Pull request', text: 'adds a migration' },
  action: { x: 265, y: 24, w: 190, h: 70, title: 'GitHub Action', text: 'no server needed' },
  app: { x: 10, y: 134, w: 180, h: 70, title: 'The app', text: 'React, TypeScript' },
  api: { x: 265, y: 134, w: 190, h: 70, title: 'The server', text: 'Java, Spring Boot' },
  saved: { x: 265, y: 244, w: 190, h: 70, title: 'PostgreSQL', text: 'plans and reports' },
  traffic: { x: 530, y: 24, w: 190, h: 60, title: 'Traffic', text: '200 requests a second' },
  change: { x: 530, y: 100, w: 190, h: 60, title: 'Your change', text: 'as you wrote it' },
  watcher: { x: 530, y: 176, w: 190, h: 60, title: 'Lock watcher', text: 'looks every 25 ms' },
  ai: { x: 530, y: 252, w: 190, h: 62, title: 'AI model', text: 'if you want one' },
  db: { x: 800, y: 24, w: 190, h: 212, title: 'Throwaway', text: 'PostgreSQL 18', store: true },
  site: { x: 10, y: 10, w: 180, h: 70, title: 'The website', text: 'nothing to install' },
  pglite: { x: 265, y: 10, w: 190, h: 70, title: 'PostgreSQL', text: 'inside your browser' },
  forecast: { x: 530, y: 10, w: 190, h: 70, title: 'Forecast', text: 'who would have waited' },
  rules: { x: 800, y: 10, w: 190, h: 70, title: 'Fixed rules', text: 'write a safer version' },
} satisfies Record<string, Part>
type Name = keyof typeof PARTS
/** These have nothing to do with the others, so they get a picture of their own. */
const IN_BROWSER: Name[] = ['site', 'pglite', 'forecast', 'rules']
type Step = Scene & { on: Name[]; flow?: [Name, Name][] }

const WAYS: { name: string; steps: Step[] }[] = [
  {
    name: 'On your computer',
    steps: [
      { title: 'You describe it', on: ['app', 'api'], flow: [['app', 'api']], text: 'Your tables, the SQL you want to run, and what your app normally asks the database. Or you pick an example.' },
      { title: 'It waits its turn', on: ['api', 'saved'], flow: [['api', 'saved']], text: 'The plan is saved first, so a crash loses nothing. Rehearsals run one at a time, because two at once would slow each other down and spoil the numbers.' },
      { title: 'The house fills up', on: ['traffic', 'db'], flow: [['traffic', 'db']], text: 'A new PostgreSQL starts in a container and gets a million rows. Then requests arrive, 200 a second over 20 connections, like those of a real app.' },
      { title: 'Your change runs', on: ['change', 'traffic', 'db'], flow: [['change', 'db'], ['traffic', 'db']], text: 'The requests keep coming. Each one is timed from the moment it was due, so nobody who is stuck gets forgotten.' },
      { title: 'Somebody watches', on: ['db', 'watcher', 'api', 'app'], flow: [['db', 'watcher'], ['watcher', 'api'], ['api', 'app']], text: 'Which tables and rows are locked right now, and how many requests are stuck? You see it live, five times a second. Watching cannot slow the rehearsal down.' },
      { title: 'You get a verdict', on: ['api', 'saved', 'app'], flow: [['api', 'saved'], ['api', 'app']], text: 'Safe, slow, blocked, broken, or not gone through. The database is deleted, and the report stays.' },
      { title: 'AI tries it better', on: ['api', 'ai', 'change'], flow: [['api', 'ai'], ['ai', 'change']], text: 'If you want, a model rewrites your SQL. Its version goes through the same rehearsal, and only counts if nobody waits and the same tables and rows are left behind.' },
    ],
  },
  {
    name: 'On a pull request',
    steps: [
      { title: 'Somebody adds a migration', on: ['pr', 'action'], flow: [['pr', 'action']], text: 'The check starts by itself on GitHub. If nothing new can be tested, it says so.' },
      { title: 'The tables of today', on: ['action', 'db'], flow: [['action', 'db']], text: 'It builds the database as it is on the main branch, because that is what is running while the migration is made, and fills it with your rows.' },
      { title: 'The migration runs', on: ['traffic', 'change', 'db'], flow: [['traffic', 'db'], ['change', 'db']], text: 'Only the new files, under the same traffic as on your computer.' },
      { title: 'Somebody watches', on: ['db', 'watcher', 'action'], flow: [['db', 'watcher'], ['watcher', 'action']], text: 'The same engine and the same lock watcher, just without the app.' },
      { title: 'The team sees it', on: ['action', 'pr'], flow: [['action', 'pr']], text: 'A comment shows who would have been stuck, and what to do about it. The check fails if users would be blocked or the app would break.' },
    ],
  },
  {
    name: 'On the website',
    steps: [
      { title: 'Your SQL stays here', on: ['site', 'pglite'], flow: [['site', 'pglite']], text: 'PostgreSQL itself runs inside your browser. Nothing that you type is sent anywhere.' },
      { title: 'The change runs alone', on: ['pglite'], text: 'In a browser there is only one connection, so nobody can wait for anybody. But it does show which locks the change takes, on which rows, and for how long.' },
      { title: 'Who would have waited?', on: ['pglite', 'forecast'], flow: [['pglite', 'forecast']], text: 'The same traffic is played against those locks: once as fast as your device, once twice as fast, and once half as fast. If they disagree, it is too close to call.' },
      { title: 'Rules try it better', on: ['forecast', 'rules', 'pglite'], flow: [['forecast', 'rules'], ['rules', 'pglite']], text: 'Without AI, so the same change always gives the same answer. The new version gets its own forecast, and has to leave the same tables and rows behind.' },
      { title: 'You see both', on: ['forecast', 'site'], flow: [['forecast', 'site']], text: 'Before and after in one chart, with SQL to copy. It is a forecast and not a measurement: for 15 upgrades of real projects it gave the right answer 14 times, and after a correction 15 times.' },
    ],
  },
]

/** From the edge of one part to the edge of the other. Goes around whatever is in between. */
function route(from: Part, to: Part): string {
  const [a, b] = [from.y + from.h / 2, to.y + to.h / 2]
  const [left, right] = from.x < to.x ? [from, to] : [to, from]
  if (left.x === right.x) return from.y < to.y ? `M${from.x + from.w / 2} ${from.y + from.h}V${to.y - 7}` : `M${from.x + from.w / 2} ${from.y}V${to.y + to.h + 7}`
  if (right.x - left.x > 300) {
    const below = !from.store && !to.store
    const edge = (part: Part) => (below ? part.y + part.h : part.y)
    const bend = below ? 62 : -58
    return `M${from.x + from.w / 2} ${edge(from)}C${from.x + from.w / 2} ${edge(from) + bend} ${to.x + to.w / 2} ${edge(to) + bend} ${to.x + to.w / 2} ${edge(to) + (below ? 7 : -7)}`
  }
  const [start, end] = from.x < to.x ? [from.x + from.w, to.x - 7] : [from.x, to.x + to.w + 7]
  // A database is tall: meet it at the height of the part next to it.
  const [y1, y2] = [from.store ? b : a, to.store ? a : b]
  return `M${start} ${y1}C${(start + end) / 2} ${y1} ${(start + end) / 2} ${y2} ${end} ${y2}`
}

export default function SystemMap() {
  const [way, setWay] = useState(0)
  const [at, setAt] = useState(0)
  const { steps } = WAYS[way]
  const { on, flow = [] } = steps[at]
  const used = new Set(steps.flatMap((step) => step.on))
  const website = IN_BROWSER.some((name) => used.has(name))
  const middle = on.reduce((sum, name) => sum + PARTS[name].x + PARTS[name].w / 2, 0) / on.length / 1000
  /** Goes to the step that explains this part. */
  const find = (name: Name) => {
    const here = steps.findIndex((step) => step.on.includes(name))
    if (here >= 0) return setAt(here)
    const other = WAYS.findIndex((one) => one.steps.some((step) => step.on.includes(name)))
    setWay(other)
    setAt(WAYS[other].steps.findIndex((step) => step.on.includes(name)))
  }

  return (
    <div className="mt-10">
      <div role="group" aria-label="Where it runs" className="inline-flex flex-wrap rounded-lg border border-edge p-0.5 text-sm font-medium">
        {WAYS.map(({ name }, i) => (
          <button key={name} type="button" aria-pressed={i === way} onClick={() => { setWay(i); setAt(0) }} className="rounded-md px-3.5 py-1.5 transition-colors duration-300 aria-pressed:bg-action aria-pressed:text-on-action">{name}</button>
        ))}
      </div>
      <div className="mt-7"><Story scenes={steps} at={at} onStep={setAt} label={WAYS[way].name} /></div>
      <div className="mt-6">
        <Wide focus={middle}>
          <svg viewBox={website ? '0 0 1000 140' : '0 -36 1000 356'} className="block w-full min-w-3xl select-none" role="img" aria-label={`${WAYS[way].name}, step ${at + 1}: ${on.map((name) => PARTS[name].title).join(', ')}`}>
            <defs>
              <marker id="tip" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" className="fill-flow" /></marker>
            </defs>
            {(Object.keys(PARTS) as Name[]).filter((name) => website === IN_BROWSER.includes(name)).map((name) => {
              const { x, y, w, h, title, text, store }: Part = PARTS[name]
              const active = on.includes(name)
              const box = `transition-[fill,stroke] duration-500 ${active ? 'fill-flow/20 stroke-flow' : 'fill-raised stroke-rule'}`
              return (
                <g key={name} onClick={() => find(name)} className="cursor-pointer transition-opacity duration-500" opacity={active ? 1 : used.has(name) ? 0.75 : 0.28}>
                  {store ? (
                    <>
                      <path d={`M${x} ${y + 20}c0-12 ${w * 0.22}-20 ${w / 2}-20s${w / 2} 8 ${w / 2} 20v${h - 40}c0 12-${w * 0.22} 20-${w / 2} 20s-${w / 2}-8-${w / 2}-20z`} className={box} strokeWidth={2} />
                      <path d={`M${x} ${y + 20}c0 12 ${w * 0.22} 20 ${w / 2} 20s${w / 2}-8 ${w / 2}-20`} className={`fill-none transition-[stroke] duration-500 ${active ? 'stroke-flow' : 'stroke-rule'}`} strokeWidth={2} />
                    </>
                  ) : <rect x={x} y={y} width={w} height={h} rx={10} className={box} strokeWidth={2} />}
                  <text x={store ? x + w / 2 : x + 16} y={y + h / 2 - 3} textAnchor={store ? 'middle' : 'start'} className="fill-ink text-[17px] font-semibold">{title}</text>
                  <text x={store ? x + w / 2 : x + 16} y={y + h / 2 + 18} textAnchor={store ? 'middle' : 'start'} className="fill-muted text-[14px]">{text}</text>
                </g>
              )
            })}
            {flow.map(([from, to]) => {
              const line = route(PARTS[from], PARTS[to])
              return (
                <g key={`${way}${at}${from}${to}`}>
                  <path d={line} className="fill-none stroke-flow" strokeWidth={2.5} markerEnd="url(#tip)" />
                  {[0, 1, 2].map((i) => <circle key={i} r={4.5} className="fill-action motion-reduce:hidden"><animateMotion dur="1.8s" begin={`${-0.6 * i}s`} repeatCount="indefinite" path={line} /></circle>)}
                </g>
              )
            })}
          </svg>
        </Wide>
      </div>
    </div>
  )
}
