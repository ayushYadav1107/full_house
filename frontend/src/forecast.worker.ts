import { PGlite } from '@electric-sql/pglite'
import type { Plan } from './api.ts'
import { forecast, observe } from './forecast.ts'
import { rewrite } from './rewrite.ts'
import type { State } from './useForecast.ts'

const tell = (state: State) => postMessage(state)

/** In a thread of its own: the page stays usable, and SQL that never ends can be stopped by ending the thread. */
onmessage = async ({ data: { plan, safer } }: MessageEvent<{ plan: Plan; safer: boolean }>) => {
  const create = () => new PGlite()
  try {
    if (safer) tell({ step: 'REWRITING' })
    const rewritten = safer ? await rewrite(create, plan) : undefined
    const tried = rewritten ? { ...plan, name: `${plan.name}, safer`, migration: rewritten.migration, inTransaction: false } : plan
    const facts = await observe(create, tried, (step) => tell({ step }))
    tell({ forecast: forecast(facts, tried), ...(rewritten && { safer: { ...rewritten, plan: tried } }) })
  } catch (error) {
    tell({ error: error instanceof Error ? error.message : String(error) })
  }
}
