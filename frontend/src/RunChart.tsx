import { useEffect, useState } from 'react'
import type { Report, Span } from './api.ts'
import { count, duration, ticks } from './format.ts'

const SLOW_MS = 500

/**
 * Every line is a group of requests, from the moment they arrived to the moment the last of them was answered, on the
 * same clock as the change. It plays at the speed it happened, then stays.
 */
export default function RunChart({ report, playAtOnce = false }: { report: Report; playAtOnce?: boolean }) {
  const { timeline: points, migration, slowQuery, during } = report
  const width = points.length > 1 ? points[1].at - points[0].at : 100
  const end = Math.max(points.length * width, migration.to, slowQuery?.to ?? 0, ...points.map((p) => p.at + p.worstMs))
  const [now, replay] = useReplay(end, playAtOnce)
  const [hovered, setHovered] = useState<number | null>(null)
  const point = hovered === null ? undefined : points[hovered]
  const x = (ms: number) => `${(ms / end) * 100}%`
  const seconds = ticks(end / 1000, 8).filter((second) => second * 1000 <= end)
  const waiting = now === null ? Math.max(...points.map((p) => p.waiting)) : (points[Math.floor(now / width)]?.waiting ?? 0)
  const shown = { clipPath: now === null ? undefined : `inset(0 ${100 - (now / end) * 100}% 0 0)` }

  return (
    <figure>
      <div className="space-y-3">
        {slowQuery && <Lane span={slowQuery} x={x} now={now} className="bg-flow" text={slowQuery.to < points.length * width ? `Slow query, ${duration(slowQuery.to - slowQuery.from)}` : 'Slow query, still running when the rehearsal ended'} />}
        <Lane span={migration} x={x} now={now} className="bg-ink"
          text={`Your change, ${duration(report.migrationMs)}${report.waitedForLockMs >= 100 ? `, ${report.waitedForLockMs > report.migrationMs * 0.9 ? 'almost all' : duration(report.waitedForLockMs)} of it waiting its turn` : ''}`} />
      </div>

      <div
        className="relative mt-4 h-72 border-y border-rule sm:h-88"
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect()
          setHovered(Math.min(points.length - 1, Math.max(0, Math.floor(((event.clientY - box.top) / box.height) * points.length))))
        }}
        onPointerLeave={() => setHovered(null)}
      >
        {seconds.slice(1).map((second) => (
          <div key={second} className="absolute inset-y-0 border-l border-rule/60" style={{ left: x(second * 1000) }} />
        ))}
        <div className="absolute inset-0" style={shown}>
          <div className="absolute inset-y-0 border-l border-dashed border-edge" style={{ left: x(migration.from) }} />
          <div className="absolute inset-y-0 border-l border-dashed border-edge" style={{ left: x(migration.to) }} />
          <svg viewBox={`0 0 ${end} ${points.length}`} preserveAspectRatio="none" className="absolute inset-0 size-full" role="img" aria-label={report.summary}>
            {points.map((p, i) => (
              <rect key={p.at} x={p.at} y={i + 0.14} width={Math.max(p.worstMs, end / 220)} height={0.72}
                className={p.failed > 0 ? 'fill-warn' : p.worstMs >= SLOW_MS ? 'fill-stuck' : 'fill-flow'}
                opacity={hovered === null || hovered === i ? 1 : 0.45} />
            ))}
          </svg>
        </div>

        <p className="pointer-events-none absolute bottom-3 left-0 leading-tight sm:bottom-5">
          <span className={`block text-5xl font-bold tracking-tight tabular-nums sm:text-7xl ${during.slow > 0 && waiting > during.requests / 50 ? 'text-stuck' : ''}`}>
            {count(waiting)}
          </span>
          <span className="text-sm text-muted">{now === null ? 'waiting at the worst moment' : 'waiting right now'}</span>
        </p>

        {point && now === null && (
          <div
            className={`pointer-events-none absolute z-10 w-60 rounded-lg border border-edge bg-raised p-3 text-sm shadow-xl ${hovered! > points.length / 2 ? '-translate-y-[calc(100%+0.75rem)]' : 'translate-y-4'}`}
            style={{ top: `${(hovered! / points.length) * 100}%`, left: `min(${x(point.at)}, 100% - 15rem)` }}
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
          <Key className="bg-flow">Answered in under half a second</Key>
          <Key className="bg-stuck">Waited half a second or longer</Key>
          {points.some((p) => p.failed > 0) && <Key className="bg-warn">Some returned an error</Key>}
        </p>
        <button type="button" className="button-quiet text-ink" onClick={replay}>{now === null ? 'Replay' : 'Start again'}</button>
      </figcaption>
    </figure>
  )
}

const Key = ({ className, children }: { className: string; children: string }) => (
  <span className="flex items-center gap-2 text-ink">
    <span className={`h-1 w-5 ${className}`} aria-hidden />
    {children}
  </span>
)

function Lane({ span, x, now, text, className }: { span: Span; x: (ms: number) => string; now: number | null; text: string; className: string }) {
  const to = Math.max(span.from, Math.min(span.to, now ?? span.to))
  return (
    <div className={`text-sm transition-opacity duration-300 ${now !== null && now < span.from ? 'opacity-0' : ''}`}>
      <p style={{ marginLeft: `min(${x(span.from)}, max(0px, 100% - 21rem))` }}>{text}</p>
      <div className={`mt-1 h-1.5 min-w-1 rounded-full ${className}`} style={{ marginLeft: x(span.from), width: x(to - span.from) }} />
    </div>
  )
}

/** The current moment of a replay in milliseconds, or null when nothing is playing. */
function useReplay(end: number, playAtOnce: boolean): [number | null, () => void] {
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
  const [run, setRun] = useState(playAtOnce && !calm() ? 1 : 0)
  const [now, setNow] = useState<number | null>(run ? 0 : null)
  useEffect(() => {
    if (!run) return
    const start = performance.now()
    let frame = requestAnimationFrame(function step(time) {
      const passed = Math.max(0, time - start)
      setNow(passed < end ? passed : null)
      if (passed < end) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [run, end])
  return [now, () => setRun(run + 1)]
}
