// Records the two runs that the home page replays. Start the backend, then: npm run record
import { writeFile } from 'node:fs/promises'
import { examples } from '../src/examples.ts'

const url = 'http://127.0.0.1:8080/api/rehearsals'
const recordings = []
for (const plan of examples.slice(0, 2)) {
  const headers = { 'Content-Type': 'application/json' }
  const { id } = await (await fetch(url, { method: 'POST', headers, body: JSON.stringify(plan) })).json()
  let run
  do {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    run = await (await fetch(`${url}/${id}`)).json()
  } while (['QUEUED', 'RUNNING'].includes(run.status))
  if (!run.report) throw new Error(run.error)
  console.log(run.report.summary)
  recordings.push({ plan, report: run.report })
}
await writeFile(new URL('../src/recordings.json', import.meta.url), `${JSON.stringify(recordings)}\n`)
