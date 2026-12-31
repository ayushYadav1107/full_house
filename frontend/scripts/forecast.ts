// Forecasts the real upgrades, to compare that with what was measured. First write down what to forecast, in the main folder:
//   PLANS=1 bash findings/run.sh umami && PLANS=1 bash findings/run.sh mattermost
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import type { Plan } from '../src/api.ts'
import { forecast, observe } from '../src/forecast.ts'

const findings = new URL('../../findings/', import.meta.url)
const file = new URL('forecasts.json', findings)
const only = process.argv[2] ?? ''
for (const project of ['umami', 'mattermost']) {
  const work = new URL(`.work/${project}/`, findings)
  for (const name of readdirSync(work).filter((name) => name.endsWith('.json'))) {
    const id = `${project}/${name.replace('.json', '.md')}`
    if (!id.includes(only)) continue
    const plan = JSON.parse(readFileSync(new URL(name, work), 'utf8')) as Plan
    const start = performance.now()
    let result: object
    try {
      const { report, sure } = forecast(await observe(() => new PGlite({ extensions: { pgcrypto } }), plan), plan)
      const { requests, slow, failed, worstMs } = report.during
      result = { verdict: report.verdict, sure, requests, stuck: slow, errors: failed, longest: worstMs, summary: report.summary }
    } catch (error) {
      result = { problem: String(error) }
    }
    console.log(id, `${Math.round((performance.now() - start) / 1000)} s`, JSON.stringify(result))
    const all = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
    all[id] = result
    writeFileSync(file, `${JSON.stringify(Object.fromEntries(Object.entries(all).sort()), null, 2)}\n`)
  }
}
