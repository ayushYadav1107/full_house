import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { BEHIND_MS, merge, type Live, type Moment } from './live.ts'

/** Follows a rehearsal that is running. Null until the server has told something. */
export function useLive(id: string): Live | null {
  const [live, setLive] = useState<Live | null>(null)
  const queries = useQueryClient()
  useEffect(() => {
    let source: EventSource
    let again: ReturnType<typeof setTimeout> | undefined
    const open = () => {
      source = new EventSource(`/api/rehearsals/${encodeURIComponent(id)}/live`)
      const told = ({ type, data }: MessageEvent<string>) => {
        const [moment, clock] = [JSON.parse(data) as Moment, performance.now()]
        const add = () => setLive((live) => merge(type === 'start' ? null : live, moment, clock))
        // Requests are drawn a moment later, so whatever else we say has to wait as well.
        if (type === 'start' || moment.now !== undefined) add()
        else setTimeout(add, BEHIND_MS)
      }
      source.addEventListener('start', told)
      source.addEventListener('moment', told)
      source.addEventListener('end', () => {
        source.close()
        queries.invalidateQueries({ queryKey: ['rehearsal'] })
      })
      // The browser reconnects by itself, and gets what it missed, unless the server says that nothing is running (yet).
      source.onerror = () => {
        if (source.readyState === EventSource.CLOSED) again = setTimeout(open, 1000)
      }
    }
    open()
    return () => {
      clearTimeout(again)
      source.close()
    }
  }, [id, queries])
  return live
}

/** The time we are looking at, which moves smoothly between two messages and never runs ahead of them. */
export function useClock({ now, began }: Pick<Live, 'now' | 'began'>): number {
  const [time, setTime] = useState(0)
  const [calm] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    if (calm) return
    let frame = requestAnimationFrame(function step() {
      const next = Math.min(now, Math.max(0, performance.now() - began - BEHIND_MS))
      setTime(next)
      if (next < now) frame = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(frame)
  }, [calm, now, began])
  return calm ? now : time
}
