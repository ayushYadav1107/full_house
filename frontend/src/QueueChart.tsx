import { useState } from 'react'
import type { Verdict } from './api.ts'
import { count, ticks } from './format.ts'
import { Key } from './RunChart.tsx'
import { VerdictSticker } from './Sticker.tsx'
import { useReplay } from './useReplay.ts'

export type Run = { name: string; safer?: boolean; verdict?: Verdict; curve: { began: number; seconds: number; waiting: number[] } }

const LONGEST_REPLAY = 6

/** How many requests were waiting at every moment. Several runs share one clock and one scale. */
export default function QueueChart({ runs, label, playAtOnce = false }: { runs: Run[]; label: string; playAtOnce?: boolean }) {
  const end = Math.max(...runs.map(({ curve }) => curve.seconds))
  const steps = ticks(Math.max(...runs.flatMap(({ curve }) => curve.waiting)), 4)
  const top = steps.at(-1)!
  const seconds = ticks(end, 8).filter((second) => second <= end)
  const replaySeconds = Math.min(end, LONGEST_REPLAY)
  const [passed, replay] = useReplay(replaySeconds * 1000, playAtOnce)
  const now = passed === null ? null : (passed / 1000 / replaySeconds) * end
  const [hovered, setHovered] = useState<number | null>(null)
  const x = (second: number) => `${(second / end) * 100}%`
  /** Undefined after the end of a run. */
  const waitingAt = ({ curve }: Run, second: number): number | undefined => curve.waiting[Math.round((second / curve.seconds) * (curve.waiting.length - 1))]

  return (
    <figure>
      <div className="relative flex flex-wrap gap-x-12 gap-y-5">
        {now === null && runs[0].verdict && <VerdictSticker verdict={runs[0].verdict} className="absolute -top-3 right-0 -rotate-6 max-sm:size-22" />}
        {runs.map((run) => (
          <p key={run.name} className="leading-tight">
            <span className={`block text-5xl font-bold tracking-tight tabular-nums sm:text-7xl ${run.safer ? '' : 'text-stuck'}`}>
              {count(now === null ? Math.max(...run.curve.waiting) : (waitingAt(run, now) ?? 0))}
            </span>
            <span className="mt-1 block text-sm text-muted">{now === null ? 'waiting at the worst moment' : 'waiting right now'}</span>
            {runs.length > 1 && <span className="mt-1.5 block text-sm"><Key className={run.safer ? 'bg-flow' : 'bg-stuck'}>{run.name}</Key></span>}
          </p>
        ))}
      </div>

      <div
        className="relative mt-8 h-60 border-b border-edge sm:h-72"
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setHovered(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * end)
        }}
        onPointerLeave={() => setHovered(null)}
      >
        <div className="absolute inset-y-0 border-l border-dashed border-edge" style={{ left: x(runs[0].curve.began) }} />
        {steps.slice(1).map((step) => (
          <div key={step} className="absolute inset-x-0 border-t border-rule/60 text-xs text-muted tabular-nums" style={{ bottom: `${(step / top) * 100}%` }} aria-hidden>
            <span className="absolute bottom-0.5 left-0 bg-paper pr-1">{count(step)}</span>
          </div>
        ))}
        <svg viewBox={`0 0 ${end} ${top}`} preserveAspectRatio="none" className="absolute inset-0 size-full" role="img" aria-label={label}
          style={{ clipPath: now === null ? undefined : `inset(0 ${100 - (now / end) * 100}% 0 0)` }}>
          {runs.map(({ name, safer, curve: { seconds: last, waiting } }) => {
            const line = waiting.map((value, i) => `${((i / (waiting.length - 1)) * last).toFixed(2)},${top - value}`).join(' ')
            return (
              <g key={name} className={safer ? 'fill-flow stroke-flow' : 'fill-stuck stroke-stuck'}>
                <polygon points={`0,${top} ${line} ${last},${top}`} stroke="none" opacity={0.28} />
                <polyline points={line} fill="none" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              </g>
            )
          })}
        </svg>
        {hovered !== null && now === null && (
          <>
            <div className="pointer-events-none absolute inset-y-0 border-l border-ink/70" style={{ left: x(hovered) }} />
            <div className="pointer-events-none absolute top-2 z-10 rounded-lg border border-edge bg-raised px-3 py-2 text-sm whitespace-nowrap shadow-xl"
              style={hovered > end / 2 ? { right: `calc(${100 - (hovered / end) * 100}% + 0.75rem)` } : { left: `calc(${x(hovered)} + 0.75rem)` }}>
              <p className="text-muted tabular-nums">After {hovered.toFixed(1)} s</p>
              {runs.map((run) => {
                const waiting = waitingAt(run, hovered)
                return waiting !== undefined && (
                  <p key={run.name} className="font-semibold tabular-nums">{count(waiting)} waiting{runs.length > 1 && <span className="font-normal text-muted">, {run.name}</span>}</p>
                )
              })}
            </div>
          </>
        )}
      </div>

      <div className="relative mt-1.5 h-5 text-xs text-muted tabular-nums" aria-hidden>
        {seconds.map((second) => (
          <span key={second} className={`absolute whitespace-nowrap ${second === 0 ? '' : second > end * 0.96 ? '-translate-x-full' : '-translate-x-1/2'}`} style={{ left: x(second) }}>
            {second} s
          </span>
        ))}
      </div>

      <figcaption className="mt-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-3 text-sm text-muted">
        <span>Requests waiting for an answer. The change began at the dashed line.{end > LONGEST_REPLAY && ` The replay shows ${Math.round(end)} seconds in ${LONGEST_REPLAY}.`}</span>
        <button type="button" className="button-quiet text-ink" onClick={replay}>{now === null ? 'Replay' : 'Start again'}</button>
      </figcaption>
    </figure>
  )
}
