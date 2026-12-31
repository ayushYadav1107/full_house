import file from './recordings.json'

export type Plan = {
  name: string
  setup: string
  migration: string
  requests: string
  slowQuery: string
  slowSeconds: number
  rows: number
  requestsPerSecond: number
  inTransaction: boolean
}
export type Verdict = 'FAILED' | 'BREAKS' | 'BLOCKS' | 'SLOWS' | 'SAFE'
export type Status = 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED'
export type Stats = { requests: number; slow: number; failed: number; p99Ms: number; worstMs: number }
export type Point = { at: number; requests: number; slow: number; failed: number; worstMs: number; waiting: number }
export type Phase = 'SUGGESTING' | 'STARTING' | 'FILLING' | 'WARMING_UP' | 'CHANGING' | 'SETTLING' | 'CHECKING'
export type Span = { from: number; to: number }
export type Report = {
  verdict: Verdict
  summary: string
  migrationError: string | null
  requestError: string | null
  migrationMs: number
  waitedForLockMs: number
  mostBlocked: number
  steps: { sql: string; ms: number }[]
  /** The mode is ROWS if only the rows were locked that the change has changed. */
  locks: { table: string; mode: string; blocksReads: boolean; heldMs: number }[]
  before: Stats
  during: Stats
  timeline: Point[]
  migration: Span
  slowQuery: Span | null
  /** What the tables look like afterwards. Not there if the change did not go through, or in older reports. */
  schema?: string[] | null
  /** What the change does when nobody else is around. Not there if it fails even then, or in older reports. */
  outcome?: { schema: string[]; data: string[] } | null
}
export type Rehearsal = {
  id: string
  status: Status
  phase: Phase | null
  plan: Plan
  report: Report | null
  error: string | null
  createdAt: string
  saferFor: string | null
  explanation: string | null
  suggestion: Rehearsal | null
}
export type Summary = {
  id: string
  name: string
  status: Status
  verdict: Verdict | null
  requests: number | null
  slow: number | null
  failed: number | null
  worstMs: number | null
  createdAt: string
}

/** The public website has no server (vite --mode demo). It shows these recordings of real runs instead of running new ones. */
export const recorded = import.meta.env.MODE === 'demo'
export const SOURCE = 'https://github.com/ayushYadav1107/migration_rehearsal'
export const recordings = file as (Rehearsal & { report: Report })[]
const everyRecording = recordings.flatMap((run) => (run.suggestion ? [run, run.suggestion] : [run]))

/** The recording of exactly this plan. The name does not matter. */
export const recordingOf = (plan: Plan) =>
  everyRecording.find((run) => (Object.keys(plan) as (keyof Plan)[]).every((key) => key === 'name' || run.plan[key] === plan[key]))

async function call<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/rehearsals${path}`, {
    ...(body !== undefined && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => {
    throw new Error('Could not reach the server. Check that it is running.')
  })
  if (!response.ok) {
    const problem = await response.json().catch(() => null)
    if (response.status === 404) throw new Error('This rehearsal does not exist.')
    throw new Error([400, 409].includes(response.status) && problem?.detail ? problem.detail : 'The server had a problem. Try again.')
  }
  return response.json()
}

export const add = (plan: Plan) => call<{ id: string }>('', plan)
export const suggest = (id: string) => call<{ id: string }>(`/${encodeURIComponent(id)}/suggestion`, {})
export const newest = async (): Promise<Summary[]> =>
  recorded
    ? recordings.map(({ id, status, createdAt, plan: { name }, report: { verdict, during: { requests, slow, failed, worstMs } } }) =>
        ({ id, name, status, verdict, requests, slow, failed, worstMs, createdAt }))
    : call('')
export const recordingById = (id: string): Rehearsal | undefined => everyRecording.find((run) => run.id === id)
export async function one(id: string): Promise<Rehearsal> {
  if (!recorded) return call(`/${encodeURIComponent(id)}`)
  const run = recordingById(id)
  if (!run) throw new Error('This recording does not exist.')
  return run
}
