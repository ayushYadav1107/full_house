import { useEffect, useState } from 'react'
import type { Plan } from './api.ts'
import type { Forecast, Step } from './forecast.ts'

type State = { step?: Step; forecast?: Forecast; error?: string }
const known = new WeakMap<Plan, Forecast>() // so that Back and Forward do not calculate it again

/** Starts at once, and stops when the page is left. */
export function useForecast(plan: Plan): State {
  const [state, setState] = useState<State>(() => (known.has(plan) ? { forecast: known.get(plan) } : { step: 'STARTING' }))
  useEffect(() => {
    if (known.has(plan)) return
    const worker = new Worker(new URL('./forecast.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<State>) => {
      if (data.forecast) known.set(plan, data.forecast)
      if (!data.step) worker.terminate() // gives the memory back
      setState(data)
    }
    worker.onerror = () => setState({ error: 'The database in your browser stopped. It may have run out of memory: try again with fewer rows.' })
    worker.postMessage(plan)
    return () => worker.terminate()
  }, [plan])
  return state
}
