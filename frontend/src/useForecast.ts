import { useEffect, useState } from 'react'
import type { Plan } from './api.ts'
import type { Forecast, Step } from './forecast.ts'
import type { Rewritten } from './rewrite.ts'

export type State = { step?: Step | 'REWRITING'; forecast?: Forecast; safer?: Rewritten & { plan: Plan }; error?: string }

/** So that Back and Forward do not calculate it again. The second one is for the safer versions. */
const known = [new WeakMap<Plan, State>(), new WeakMap<Plan, State>()]
export const isKnown = (plan: Plan, safer: boolean) => known[Number(safer)].has(plan)

/**
 * Starts at once, and stops when the page is left.
 * @param safer rewrite the change first, and forecast that
 */
export function useForecast(plan: Plan, safer = false): State {
  const [state, setState] = useState<State>(() => known[Number(safer)].get(plan) ?? { step: safer ? 'REWRITING' : 'STARTING' })
  useEffect(() => {
    if (isKnown(plan, safer)) return
    const worker = new Worker(new URL('./forecast.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<State>) => {
      if (data.forecast) known[Number(safer)].set(plan, data)
      if (!data.step) worker.terminate() // gives the memory back
      setState(data)
    }
    worker.onerror = () => setState({ error: 'The database in your browser stopped. It may have run out of memory: try again with fewer rows.' })
    worker.postMessage({ plan, safer })
    return () => worker.terminate()
  }, [plan, safer])
  return state
}
