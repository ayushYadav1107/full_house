import { useState, type ReactNode } from 'react'
import type { Report } from './api.ts'
import { count, duration, ticks } from './format.ts'
import type { Stretch } from './live.ts'
import { VerdictSticker } from './Sticker.tsx'
import { useReplay } from './useReplay.ts'

const SLOW_MS = 500

/** A finished run. It plays at the speed it happened, then stays. */
export default function RunChart({ report, playAtOnce = false, sticker = true }: { report: Report; playAtOnce?: boolean; sticker?: boolean }) {
  const { timeline: points, migration, slowQuery, during } = report
  const width = points.length > 1 ? points[1].at - points[0].at : 100
  const end = Math.max(points.length * width, migration.to, slowQuery?.to ?? 0, ...points.map((p) => p.at + p.worstMs))
  const [now, replay] = useReplay(end, playAtOnce)
  const waiting = now === null ? Math.max(...points.map((p) => p.waiting)) : (points[Math.floor(now / width)]?.waiting ?? 0)

  return (
    <Chart bars={points} width={width} rows={points.length} end={end} now={now} label={report.summary} waiting={waiting} alarming={during.slow > 0 && waiting > during.requests / 50}
      slowQuery={slowQuery && { ...slowQuery, text: slowQuery.to < points.length * width ? `Slow query, ${duration(slowQuery.to - slowQuery.from)}` : 'Slow query, still running when the rehearsal ended' }}
      migration={{ ...migration, text: `Your change, ${duration(report.migrationMs)}${report.waitedForLockMs >= 100 ? `, ${report.waitedForLockMs > report.migrationMs * 0.9 ? 'almost all' : duration(report.waitedForLockMs)} of it waiting its turn` : ''}` }}
      action={<button type="button" className="button-quiet text-ink" onClick={replay}>{now === null ? 'Replay' : 'Start again'}</button>}>
      {now !== null && (
        <svg viewBox={`0 0 ${end} ${points.length}`} preserveAspectRatio="none" className="absolute inset-0 size-full fill-ink opacity-6" aria-hidden>
          {points.map((p, i) => <rect key={p.at} x={p.at} y={i + 0.14} width={Math.max(p.worstMs, end / 220)} height={0.72} />)}
        </svg>
      )}
      {now === null && sticker && <VerdictSticker verdict={report.verdict} className="max-sm:size-22 absolute top-3 right-1 rotate-6" />}
    </Chart>
  )
}

type Bar = { at: number; requests: number; failed: number; worstMs: number }

/**
 * Every line is a group of requests, from the moment they arrived to the moment the last of them was answered, on the
 * same clock as the change. The same picture serves a finished run, a replay, and a run that is happening right now.
 *
 * @param now how far we are, or null to show everything
 */
export function Chart({ bars, width, rows, end, now, label, waiting, alarming, slowQuery, migration, action, children }: {
  bars: Bar[]
  width: number
  rows: number
  end: number
  now: number | null
  label: string
  waiting: number
  alarming: boolean
  slowQuery: (Stretch & { text: string }) | null
  migration: Stretch & { text: string }
  action?: ReactNode
  children?: ReactNode
}) {
  const [hovered, setHovered] = useState<number | null>(null)
  const point = hovered === null ? undefined : bars[hovered]
  const x = (ms: number) => `${(ms / end) * 100}%`
  const seconds = ticks(end / 1000, 8).filter((second) => second * 1000 <= end)

  return (
    <figure>
      <div className="space-y-3">
        {slowQuery && <Lane {...slowQuery} x={x} now={now} className="bg-flow" />}
        <Lane {...migration} x={x} now={now} className="bg-ink" />
      </div>

      <div
        className="relative mt-4 h-72 border-y border-rule sm:h-88"
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setHovered(Math.min(rows - 1, Math.max(0, Math.floor(((event.clientY - box.top) / box.height) * rows))))
        }}
        onPointerLeave={() => setHovered(null)}
      >
        {seconds.slice(1).map((second) => (
          <div key={second} className="absolute inset-y-0 border-l border-rule/60" style={{ left: x(second * 1000) }} />
        ))}
        {[migration.from, migration.to].map((time, i) => time !== null && (now ?? end) >= time && (
          <div key={i} className="absolute inset-y-0 border-l border-dashed border-edge" style={{ left: x(time) }} />
        ))}
        <svg viewBox={`0 0 ${end} ${rows}`} preserveAspectRatio="none" className="absolute inset-0 size-full" role="img" aria-label={label}>
          {bars.map((bar, i) => {
            const waited = Math.min(bar.worstMs, (now ?? Infinity) - bar.at)
            return waited >= 0 && (
              <rect key={bar.at} x={bar.at} y={bar.at / width + 0.14} width={Math.max(waited, end / 220)} height={0.72}
                className={bar.failed > 0 && waited === bar.worstMs ? 'fill-warn' : waited >= SLOW_MS ? 'fill-stuck' : 'fill-flow'}
                opacity={now !== null || hovered === null || hovered === i ? 1 : 0.45} />
            )
          })}
        </svg>
        {children}
        <p className="pointer-events-none absolute bottom-3 left-0 leading-tight sm:bottom-5">
          <span className={`block text-5xl font-bold tracking-tight tabular-nums sm:text-7xl ${alarming ? 'text-stuck' : ''}`}>{count(waiting)}</span>
          <span className="text-sm text-muted">{now === null ? 'waiting at the worst moment' : 'waiting right now'}</span>
        </p>

        {point && now === null && (
          <div
            className={`pointer-events-none absolute z-10 w-60 rounded-lg border border-edge bg-raised p-3 text-sm shadow-xl ${hovered! > rows / 2 ? '-translate-y-[calc(100%+0.75rem)]' : 'translate-y-4'}`}
            style={{ top: `${(hovered! / rows) * 100}%`, left: `min(${x(point.at)}, 100% - 15rem)` }}
          >
            <p className="font-semibold">Waited up to {duration(point.worstMs)}</p>
            <p className="mt-0.5 text-muted">
              {count(point.requests)} requests, arriving at {(point.at / 1000).toFixed(1)} s
              {point.failed > 0 && <span className="block text-bad">{count(point.failed)} returned an error</span>}
            </p>
          </div>
        )}
      </div>

      <div className="relative mt-1.5 h-5 text-xs text-muted tabular-nums" aria-hidden>
        {seconds.map((second) => (
          <span key={second} className={`absolute whitespace-nowrap ${second === 0 ? '' : second * 1000 > end * 0.96 ? '-translate-x-full' : '-translate-x-1/2'}`} style={{ left: x(second * 1000) }}>
            {second} s
          </span>
        ))}
      </div>

      <figcaption className="mt-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-3 text-sm text-muted">
        <p className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
          <span>Each line is {duration(width)} of requests, from arriving to being answered.</span>
          <Key className="bg-flow">Under half a second</Key>
          <Key className="bg-stuck">Half a second or longer</Key>
          {bars.some((bar) => bar.failed > 0) && <Key className="bg-warn">Some returned an error</Key>}
        </p>
        {action}
      </figcaption>
    </figure>
  )
}

/** A finished run at the size of a stamp. */
export function Thumbnail({ report: { timeline: points } }: { report: Report }) {
  const width = points[1].at - points[0].at
  const end = Math.max(points.length * width, ...points.map((p) => p.at + p.worstMs))
  return (
    <svg viewBox={`0 0 ${end} ${points.length}`} preserveAspectRatio="none" className="thumbnail size-full" aria-hidden>
      {points.map((p, i) => (
        <rect key={p.at} x={p.at} y={i + 0.1} width={Math.max(p.worstMs, end / 60)} height={0.8} className={p.failed > 0 ? 'fill-warn' : p.worstMs >= SLOW_MS ? 'fill-stuck' : 'fill-flow'} />
      ))}
    </svg>
  )
}

export const Key = ({ className, children }: { className: string; children: string }) => (
  <span className="flex items-center gap-2 text-ink">
    <span className={`h-1 w-5 ${className}`} aria-hidden />
    {children}
  </span>
)

function Lane({ from, to, x, now, text, className }: Stretch & { x: (ms: number) => string; now: number | null; text: string; className: string }) {
  const until = Math.max(from, Math.min(to ?? Infinity, now ?? Infinity))
  return (
    <div className={`text-sm transition-opacity duration-300 ${now !== null && now < from ? 'opacity-0' : ''}`}>
      <p className="tabular-nums" style={{ marginLeft: `min(${x(from)}, max(0px, 100% - 21rem))` }}>{text}</p>
      <div className={`mt-1 h-1.5 min-w-1 rounded-full ${className}`} style={{ marginLeft: x(from), width: x(until - from) }} />
    </div>
  )
}
