import { useEffect, useState } from 'react'

/** The current moment of a replay in milliseconds, or null when nothing is playing. */
export function useReplay(end: number, playAtOnce: boolean): [number | null, () => void] {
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
