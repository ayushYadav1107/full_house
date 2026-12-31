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
const dark = { stroke: INK, strokeWidth: 2.5, strokeLinejoin: 'round', strokeLinecap: 'round' } as const
const ground = (lane: number) => 196 + lane * 25
const between = (value: number) => Math.min(1, Math.max(0, value))

/** On a narrow screen only the right side shows: the door and what is behind it. */
function Scene({ time, settings }: { time: number; settings: Settings }) {
  const { opens, gaveUp } = outcome(settings)
  const everyone = figures(time, settings, DOOR + 30).sort((a, b) => a.lane - b.lane)
  const closed = time < opens ? between((time - CHANGE_AT) / 0.12) : 1 - between((time - opens) / 0.12)
  const reporting = time < CHANGE_AT + settings.report
  const after = time - opens
  const changeX = DOOR - 34 - Math.max(0, CHANGE_AT - time) * 300 + (after < 0 ? 0 : gaveUp ? -after * 90 : after * 200)
  const changeShown = after < 0 ? 1 : 1 - between(after / (gaveUp ? 1.4 : 0.4))
  const added = !gaveUp && after > 0.1

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="xMaxYMid slice" className="absolute inset-y-0 left-0 h-full w-full max-sm:w-[calc(100%+2.5rem)] max-w-none" role="img"
      aria-label={`${count(waitingAt(worstMoment(settings), settings))} requests wait in line behind a change, which waits for a report that is reading the table.`}>
      <defs>
        {(['walking', 'waiting', 'stuck'] as const).map((mood) => [0, 1].map((foot) => (
          <g key={mood + foot} id={`figure-${mood}-${foot}`}>
            <path d={mood !== 'walking' ? 'M-4 -7V0M4 -7V0' : foot ? 'M-4 -7L-8 -1M4 -7L6 0' : 'M-4 -7L-2 0M4 -7L0 -1'} fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" />
            <rect x={-10} y={-24} width={20} height={17} rx={5} fill="currentColor" />
            <circle cx={0} cy={-15.5} r={1.8} fill={INK} />
            <circle cx={6} cy={-15.5} r={1.8} fill={INK} />
            {mood === 'stuck' && <path d="M-3 -20.5L1.5 -18.5M9 -20.5L4.5 -18.5M0.5 -10Q3 -12.5 5.5 -10" fill="none" stroke={INK} strokeWidth={1.5} strokeLinecap="round" />}
          </g>
        )))}
      </defs>

      {/* The table: a room with rows and columns on its wall. */}
      <g>
        <rect x={DOOR} y={62} width={232} height={274} rx={10} className="fill-raised stroke-edge" strokeWidth={2} />
        {[0, 1, 2, 3, 4, 5].map((row) => <path key={row} d={`M${DOOR + 16} ${112 + row * 22}H${DOOR + 172}`} className="stroke-rule" strokeWidth={2} />)}
        {[0, 1, 2, 3, 4].map((column) => <path key={column} d={`M${DOOR + 16 + column * 39} 90V222`} className="stroke-rule" strokeWidth={2} />)}
        <rect x={DOOR + 175} y={88} width={42} height={136} rx={4} className="fill-good transition-opacity duration-300" opacity={added ? 0.9 : 0} />
        <text x={DOOR + 196} y={160} textAnchor="middle" fill={INK} opacity={added ? 1 : 0} className="font-mono text-[13px] font-bold">note</text>
        <rect x={DOOR + 62} y={44} width={108} height={34} rx={7} fill="#fff7e6" />
        <text x={DOOR + 116} y={67} textAnchor="middle" fill={INK} className="font-mono text-[17px] font-bold">orders</text>
      </g>

      {/* The report, with a very long list. */}
      <g transform={`translate(${DOOR + 128} 318)`} className="transition-opacity duration-300" opacity={reporting ? 1 : 0}>
        <path d="M-14 -20V0M12 -20V0" {...dark} stroke="#a9c8ff" strokeWidth={7} />
        <rect x={-30} y={-96} width={58} height={78} rx={16} fill="#a9c8ff" {...dark} />
        <path d={`M-52 ${-62 + Math.sin(time * 5) * 1.5}H-8V-4Q-18 -10 -30 -4T-52 -4Z`} fill="#fff7e6" {...dark} />
        {[0, 1, 2, 3, 4].map((i) => {
          const y = -54 + ((i * 10 + (reporting ? time * 14 : 0)) % 48)
          return <path key={i} d={`M-46 ${y}H-${i % 2 ? 20 : 15}`} stroke={INK} strokeWidth={2} opacity={0.5} />
        })}
        <circle cx={-14} cy={-76} r={8} fill="#fff7e6" {...dark} />
        <circle cx={7} cy={-76} r={8} fill="#fff7e6" {...dark} />
        <path d="M-6 -76H-1" {...dark} />
        <circle cx={-16} cy={-73} r={2.4} fill={INK} />
        <circle cx={5} cy={-73} r={2.4} fill={INK} />
      </g>
      {reporting && <Bubble x={DOOR + 134} y={204} text={time > CHANGE_AT + settings.report - 0.7 ? 'Nearly done' : 'Still counting…'} />}

      {everyone.map(({ id, lane, behind, mood, fade }) => (
        <use key={id} href={`#figure-${mood}-${Math.floor(time * 9 + id) % 2}`} opacity={fade}
          className={mood === 'stuck' ? 'text-stuck' : mood === 'waiting' ? 'text-warn' : 'text-flow'}
          x={DOOR - 14 - behind} y={ground(lane) + (id % 3) * 2 - (mood === 'walking' ? Math.abs(Math.sin(time * 14 + id)) * 3 : mood === 'stuck' ? Math.max(0, Math.sin(time * 7 + id * 2.3)) * 1.6 : 0)} />
      ))}

      {/* The door shuts behind the change: nobody may pass it. */}
      <g transform={`translate(0 ${(closed - 1) * 186})`}>
        <rect x={DOOR - 7} y={150} width={14} height={186} rx={3} className="fill-stuck" />
        {[0, 1, 2, 3, 4].map((i) => <path key={i} d={`M${DOOR - 7} ${182 + i * 34}l14 -14v14l-14 14z`} fill="#fff7e6" />)}
      </g>
      <rect x={DOOR - 13} y={58} width={26} height={98} rx={6} className="fill-raised stroke-edge" strokeWidth={2} />
      <circle cx={DOOR} cy={84} r={7} className={closed > 0.5 ? 'fill-stuck' : 'fill-rule'} />
      <circle cx={DOOR} cy={110} r={7} className={closed > 0.5 ? 'fill-rule' : 'fill-good'} />

      {/* The change: a builder with one small job. */}
      <g transform={`translate(${changeX} 326)`} opacity={changeShown}>
        <g transform={gaveUp && after > 0 ? 'scale(-1 1)' : undefined}>
          <path d={Math.floor(time * 9) % 2 && (time < CHANGE_AT || after > 0) ? 'M-9 -14L-14 0M9 -14L12 0' : 'M-9 -14V0M9 -14V0'} {...dark} stroke="#ffc93c" strokeWidth={6} fill="none" />
          <rect x={-22} y={-58} width={44} height={46} rx={11} fill="#ffc93c" {...dark} />
          <path d="M-25 -54Q-22 -76 0 -76T25 -54Z" fill="#ff5a3c" {...dark} />
          <path d="M-29 -54H31" {...dark} strokeWidth={4} />
          <circle cx={1} cy={-40} r={3} fill={INK} />
          <circle cx={13} cy={-40} r={3} fill={INK} />
          <path d="M3 -28Q8 -24 13 -28" {...dark} fill="none" />
        </g>
      </g>
      {time > CHANGE_AT - 0.9 && changeShown > 0.25 && !added && <Bubble x={changeX - 26} y={232} text={gaveUp && after > 0 ? 'I will come back later' : 'Just one new column!'} left />}
    </svg>
  )
}

function Bubble({ x, y, text, left = false }: { x: number; y: number; text: string; left?: boolean }) {
  const width = text.length * 7.1 + 22
  const start = left ? x - width + 34 : x - width / 2
  return (
    <g>
      <path d={`M${x - 6} ${y + 11}L${x + (left ? 10 : -14)} ${y + 24}L${x + 8} ${y + 11}Z`} fill="#fff7e6" />
      <rect x={start} y={y - 14} width={width} height={27} rx={13} fill="#fff7e6" />
      <text x={start + width / 2} y={y + 4.5} textAnchor="middle" fill={INK} className="text-[13px] font-semibold">{text}</text>
    </g>
  )
}
