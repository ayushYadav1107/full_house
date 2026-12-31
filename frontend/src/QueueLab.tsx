import { useEffect, useRef, useState, type RefObject } from 'react'
import { count, duration } from './format.ts'
import { CHANGE_AT, figures, outcome, PER_FIGURE, waitingAt, type Settings } from './queue.ts'
import { Sql } from './Sql.tsx'
import { VerdictSticker } from './Sticker.tsx'

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
/** Just before the door opens: the longest line. Shown when nothing moves. */
const worstMoment = (settings: Settings) => Math.max(CHANGE_AT, outcome(settings).opens - 0.05)

/** Shows why one change makes everyone wait, and lets you make it better or worse. */
export default function QueueLab() {
  const [settings, setSettings] = useState<Settings>({ report: 4, perSecond: 200, timeout: false })
  const { opens, calm: served, worst, stuck, longestMs, gaveUp } = outcome(settings)
  const stage = useRef<HTMLDivElement>(null)
  const [time, setTime, playing, setPlaying] = useClock(stage, served + 2, () => worstMoment(settings))
  const change = (part: Partial<Settings>) => {
    const next = { ...settings, ...part }
    setSettings(next)
    setTime(playing ? CHANGE_AT - 0.6 : worstMoment(next))
  }
  const verdict = gaveUp ? 'FAILED' : stuck ? 'BLOCKS' : 'SAFE'
  const steps = [
    { title: 'A slow query is reading the table', text: 'A report, an export, a backup. On its own it bothers nobody.', on: time < CHANGE_AT + settings.report },
    { title: 'The change waits for it', text: 'Adding a column needs the table to itself for a moment, so it gets in line.', on: time >= CHANGE_AT && time < opens },
    { title: 'Everyone else waits for the change', text: 'PostgreSQL serves the line in order. Requests that would have been fine now queue too.', on: time >= CHANGE_AT + 0.2 && time < served },
  ]
  const slider = (key: 'report' | 'perSecond', label: string, value: string, max: number, step: number, min = 0) => (
    <label className="block text-sm font-semibold">
      <span className="flex justify-between gap-4">{label}<span className="tabular-nums">{value}</span></span>
      <input type="range" min={min} max={max} step={step} value={settings[key]} aria-valuetext={value} onChange={(event) => change({ [key]: event.target.valueAsNumber })}
        className="mt-2 block h-6 w-full cursor-pointer accent-action" />
    </label>
  )

  return (
    <section className="py-16" aria-labelledby="lab">
      <h2 id="lab" className="text-3xl font-bold sm:text-4xl">Stop a site yourself</h2>
      <p className="mt-3 max-w-[60ch] text-lg text-pretty text-muted">
        Somebody runs a report. You add one column. Make the report slower, and watch what happens to everyone else.
      </p>

      <div className="scheme-dark -mx-5 mt-8 overflow-hidden border-rule bg-paper text-ink sm:mx-0 sm:rounded-2xl sm:border">
        <div ref={stage} className="relative h-72 overflow-hidden sm:h-88 bg-[radial-gradient(42rem_20rem_at_78%_0%,var(--color-raised),transparent)]">
          <Scene time={time} settings={settings} />
          <p className="pointer-events-none absolute top-5 left-5 leading-tight sm:top-7 sm:left-8">
            <span className={`block text-5xl font-bold tracking-tight tabular-nums sm:text-7xl ${waitingAt(time, settings) > settings.perSecond / 2 ? 'text-stuck' : ''}`}>{count(waitingAt(time, settings))}</span>
            <span className="text-sm text-muted">waiting right now</span>
          </p>
        </div>

        <div className="grid gap-x-12 gap-y-8 border-t border-rule p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-4">
              <p className="text-sm text-muted">Each figure is {PER_FIGURE} requests.</p>
              <button type="button" className="button-quiet" onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</button>
            </div>
            {slider('report', 'The report needs another', settings.report ? duration(settings.report * 1000) : 'nothing, it is done', 10, 0.5)}
            {slider('perSecond', 'Requests a second', count(settings.perSecond), 500, 50, 50)}
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-action" checked={settings.timeout} onChange={(event) => change({ timeout: event.target.checked })} />
              <span><span className="font-semibold">Give up after 0.2 seconds</span><br /><span className="text-muted">The change leaves the line, and tries again later.</span></span>
            </label>
            <pre className="font-mono text-sm leading-6 whitespace-pre-wrap"><Sql text={`${settings.timeout ? "set lock_timeout = '200ms';\n" : ''}alter table orders add column note text;`} /></pre>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-6">
            <dl className="grid min-w-52 flex-1 gap-y-3" aria-live="polite">
              {[['Waiting at the worst moment', count(worst)], ['Waited half a second or longer', count(stuck)], ['Longest wait', duration(longestMs)]].map(([name, value]) => (
                <div key={name} className="flex items-baseline justify-between gap-4 border-b border-rule pb-3">
                  <dt className="text-sm text-muted">{name}</dt>
                  <dd className="text-2xl font-bold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <VerdictSticker key={verdict} verdict={verdict} className="-rotate-6" />
          </div>
        </div>
      </div>

      <ol className="mt-8 grid gap-x-10 gap-y-8 md:grid-cols-3">
        {steps.map(({ title, text, on }, i) => (
          <li key={title} className="relative border-t-2 border-rule pt-4">
            <span aria-hidden className={`absolute -top-0.5 left-0 h-0.5 bg-stuck transition-[width] duration-500 ${on ? 'w-full' : 'w-0'}`} />
            <p className="font-semibold"><span className="mr-2 text-muted tabular-nums">{i + 1}.</span>{title}</p>
            <p className="mt-1.5 text-pretty text-muted">{text}</p>
          </li>
        ))}
      </ol>
      <p className="mt-6 max-w-[75ch] text-sm text-pretty text-muted">
        This is a simplified model that runs in your browser. It stays within 5% of the real run it copies: for a 4-second report and 200 requests a second it says 800 waiting, and <a href="#add-a-column-while-a-report-is-running" className="text-ink underline underline-offset-4">the recording</a> had 786.
      </p>
    </section>
  )
}

/** Seconds that pass only while the box is on screen, and start again after the end. */
function useClock(box: RefObject<HTMLElement | null>, end: number, still: () => number) {
  const [playing, setPlaying] = useState(() => !calm())
  const [time, setTime] = useState(() => (calm() ? still() : 0))
  useEffect(() => {
    if (!playing) return
    let frame = 0
    let last = 0
    const step = (now: number) => {
      const passed = last ? Math.min(0.1, (now - last) / 1000) : 0
      last = now
      setTime((time) => (time + passed) % end)
      frame = requestAnimationFrame(step)
    }
    const seen = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame)
      last = 0
      if (entry.isIntersecting) frame = requestAnimationFrame(step)
    })
    seen.observe(box.current!)
    return () => {
      seen.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [box, playing, end])
  return [time, setTime, playing, setPlaying] as const
}

const WIDTH = 1100
const HEIGHT = 352
const DOOR = 852
const INK = '#0b2422'
const outline = { stroke: INK, strokeWidth: 2.5, strokeLinejoin: 'round' } as const
const ground = (lane: number) => 196 + lane * 25
const between = (value: number) => Math.min(1, Math.max(0, value))
const PERSON = 'M0 -24A5.5 5.5 0 1 1 0 -13A5.5 5.5 0 1 1 0 -24ZM-9 0V-2A9 9 0 0 1 9 -2V0Z'
/** How full each cell of the table looks. */
const ROWS = [[14, 26, 20, 24], [14, 19, 26, 15], [14, 28, 17, 24], [14, 22, 24, 15], [14, 25, 19, 24]]

/** On a narrow screen only the right side shows: the door and what is behind it. */
function Scene({ time, settings }: { time: number; settings: Settings }) {
  const { opens, gaveUp } = outcome(settings)
  const everyone = figures(time, settings, DOOR + 30).sort((a, b) => a.lane - b.lane)
  const closed = time < opens ? between((time - CHANGE_AT) / 0.12) : 1 - between((time - opens) / 0.12)
  const left = CHANGE_AT + settings.report - time
  const after = time - opens
  const changeX = DOOR - 34 - Math.max(0, CHANGE_AT - time) * 300 + (after < 0 ? 0 : gaveUp ? -after * 90 : after * 200)
  const changeShown = after < 0 ? 1 : 1 - between(after / (gaveUp ? 1.4 : 0.4))
  const added = !gaveUp && after > 0.1

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="xMaxYMid slice" className="absolute inset-y-0 left-0 h-full w-full max-w-none max-sm:w-[calc(100%+2.5rem)]" role="img"
      aria-label={`${count(waitingAt(worstMoment(settings), settings))} requests wait in line behind a change, which waits for a report that is reading the table.`}>
      {/* The table, and the report that is reading it. */}
      <rect x={DOOR} y={62} width={232} height={274} rx={10} className="fill-raised stroke-edge" strokeWidth={2} />
      <rect x={DOOR + 62} y={46} width={108} height={32} rx={7} fill="#fff7e6" />
      <text x={DOOR + 116} y={68} textAnchor="middle" fill={INK} className="font-mono text-[17px] font-bold">orders</text>
      {['id', 'user', 'total', 'paid'].map((name, i) => <text key={name} x={DOOR + 18 + i * 40} y={104} className="fill-muted font-mono text-[11px]">{name}</text>)}
      {ROWS.map((cells, row) => (
        <g key={row}>
          <path d={`M${DOOR + 16} ${112 + row * 21}H${DOOR + 172}`} className="stroke-rule" strokeWidth={1.5} />
          {cells.map((width, i) => <rect key={i} x={DOOR + 18 + i * 40} y={119 + row * 21} width={width} height={6} rx={2} className="fill-edge" opacity={0.55} />)}
        </g>
      ))}
      <g className="transition-[opacity,translate] duration-500" style={{ opacity: added ? 1 : 0, translate: added ? 0 : '0 -14px' }}>
        <rect x={DOOR + 177} y={88} width={43} height={130} rx={5} className="fill-good" />
        <text x={DOOR + 198.5} y={104} textAnchor="middle" fill={INK} className="font-mono text-[11px] font-bold">note</text>
      </g>
      <g opacity={left > 0 ? 1 : 0.35} className="transition-opacity duration-300">
        <path d={`M${DOOR + 20} 244H${DOOR + 56}L${DOOR + 70} 258V322H${DOOR + 20}Z`} fill="#fff7e6" {...outline} />
        <path d={`M${DOOR + 56} 244V258H${DOOR + 70}`} fill="none" {...outline} />
        {[0, 1, 2, 3, 4].map((i) => <path key={i} d={`M${DOOR + 28} ${270 + i * 10}h${i % 2 ? 26 : 33}`} strokeWidth={3.5} stroke={left > 0 && Math.floor(time * 6) % 5 === i ? '#ff5a3c' : '#c3cfc9'} />)}
        <text x={DOOR + 82} y={266} className="fill-ink font-mono text-[13px] font-bold">report.sql</text>
        <text x={DOOR + 82} y={285} className="fill-muted text-[13px] tabular-nums">{left > 0 ? `${left.toFixed(1)} s to go` : 'finished'}</text>
        <rect x={DOOR + 82} y={297} width={104} height={6} rx={3} className="fill-rule" />
        <rect x={DOOR + 82} y={297} width={104 * (1 - between(left / (CHANGE_AT + settings.report)))} height={6} rx={3} fill="#a9c8ff" />
      </g>

      {everyone.map(({ id, lane, behind, mood, fade }) => (
        <path key={id} d={PERSON} opacity={fade} className={mood === 'stuck' ? 'fill-stuck' : mood === 'waiting' ? 'fill-warn' : 'fill-flow'}
          transform={`translate(${DOOR - 14 - behind} ${ground(lane) + (id % 3) * 2 - (mood === 'walking' ? Math.abs(Math.sin(time * 11 + id)) * 2.5 : 0)})`} />
      ))}

      {/* The barrier comes down behind the change: nobody may pass it. */}
      <g transform={`translate(0 ${(closed - 1) * 186})`}>
        <rect x={DOOR - 7} y={150} width={14} height={186} rx={3} className="fill-stuck" />
        {[0, 1, 2, 3, 4].map((i) => <path key={i} d={`M${DOOR - 7} ${182 + i * 34}l14 -14v14l-14 14z`} fill="#fff7e6" />)}
      </g>
      <rect x={DOOR - 13} y={58} width={26} height={98} rx={6} className="fill-raised stroke-edge" strokeWidth={2} />
      <circle cx={DOOR} cy={84} r={7} className={closed > 0.5 ? 'fill-stuck' : 'fill-rule'} />
      <circle cx={DOOR} cy={110} r={7} className={closed > 0.5 ? 'fill-rule' : 'fill-good'} />

      {/* The change, in a hard hat. */}
      <g transform={`translate(${changeX} 328) scale(2.1)`} opacity={changeShown}>
        <path d={PERSON} fill="#ffc93c" stroke={INK} strokeWidth={1.4} />
        <path d="M-8.5 -19.5H8.5M-6.5 -19.5A6.5 7 0 0 1 6.5 -19.5Z" fill="#fff7e6" stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
      </g>
      {time > CHANGE_AT - 0.9 && changeShown > 0.25 && !added && (
        <Label right={changeX + 26} y={262} text={after > 0 ? 'gave up, tries again later' : `alter table${time > CHANGE_AT ? `, waiting ${(time - CHANGE_AT).toFixed(1)} s` : ''}`} />
      )}
    </svg>
  )
}

function Label({ right, y, text }: { right: number; y: number; text: string }) {
  const width = text.length * 7.3 + 20
  return (
    <g>
      <rect x={right - width} y={y - 17} width={width} height={25} rx={6} className="fill-paper stroke-edge" strokeWidth={1.5} />
      <text x={right - width + 10} y={y} className="fill-ink font-mono text-[12px]">{text}</text>
    </g>
  )
}
