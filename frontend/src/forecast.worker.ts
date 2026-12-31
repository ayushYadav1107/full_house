import { PGlite } from '@electric-sql/pglite'
import type { Plan } from './api.ts'
import { forecast, observe } from './forecast.ts'

/** In a thread of its own: the page stays usable, and SQL that never ends can be stopped by ending the thread. */
onmessage = async ({ data: plan }: MessageEvent<Plan>) => {
  try {
    const facts = await observe(() => new PGlite(), plan, (step) => postMessage({ step }))
    postMessage({ forecast: forecast(facts, plan) })
  } catch (error) {
    postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
}
