// Records the runs that the website shows and the home page replays. Start the backend and Ollama, then: npm run record
import { writeFile } from 'node:fs/promises'
import { examples } from '../src/examples.ts'

const url = 'http://127.0.0.1:8080/api/rehearsals'
const send = async (path, body) => {
  const response = await fetch(url + path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!response.ok) throw new Error(`${path} answered ${response.status}: ${await response.text()}`)
  return response.json()
}
const finished = async (id, part = (run) => run) => {
  for (;;) {
    const run = await send(`/${id}`)
    if (!['QUEUED', 'RUNNING'].includes(part(run).status)) return run
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
}

const recordings = []
for (const plan of examples) {
  const { id } = await send('', plan)
  let run = await finished(id)
  if (!run.report) throw new Error(run.error)
  console.log(`${plan.name}: ${run.report.summary}`)
  if (run.report.verdict !== 'SAFE') {
    // The first answer of the AI is kept, good or bad.
    await send(`/${id}/suggestion`, {})
    run = await finished(id, (original) => original.suggestion)
    console.log(`  AI: ${run.suggestion.report?.summary ?? run.suggestion.error}`)
  }
  // Readable addresses that stay the same when the runs are recorded again.
  run.id = plan.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  if (run.suggestion) Object.assign(run.suggestion, { id: `${run.id}-ai`, saferFor: run.id })
  recordings.push(run)
}
await writeFile(new URL('../src/recordings.json', import.meta.url), `${JSON.stringify(recordings)}\n`)
