import type { PGlite } from '@electric-sql/pglite'
import type { Plan, Report, Stats, Verdict } from './api.ts'
import { count, duration } from './format.ts'

/*
 * Predicts a rehearsal without a server. PostgreSQL also runs in a browser, but there it can only do one thing at a time,
 * so nobody can wait for anybody. What it can do is run the change and tell which locks that took, and for how long.
 * Who would have waited is calculated from that, so this is a forecast and not a measurement.
 *
 * It does not see: requests that wait for a row that the change has updated, a database that is busy or waits for its
 * disk, and tables that are locked inside a function that also commits, unless a command like ALTER TABLE does it.
 */

/** From weak to strong, with the ones that each of them has to wait for: https://www.postgresql.org/docs/18/explicit-locking.html */
const MODES = ['AccessShareLock', 'RowShareLock', 'RowExclusiveLock', 'ShareUpdateExclusiveLock', 'ShareLock', 'ShareRowExclusiveLock', 'ExclusiveLock', 'AccessExclusiveLock']
const CONFLICTS = [[7], [6, 7], [4, 5, 6, 7], [3, 4, 5, 6, 7], [2, 3, 5, 6, 7], [2, 3, 4, 5, 6, 7], [1, 2, 3, 4, 5, 6, 7], [0, 1, 2, 3, 4, 5, 6, 7]]
const WRITES = 2
const EXCLUSIVE = 7

type Lock = { relation: number; name: string; mode: number }
/** Times are milliseconds since the change began, as if it never had to wait. Its locks are kept until the end. */
type Transaction = { to: number; timeout: number; locks: (Lock & { at: number })[]; /** The error each request gets from here on, if any. */ errors: (string | null)[] | null }
export type Facts = {
  requests: { locks: Lock[]; ms: number }[]
  slowQuery: { locks: Lock[]; ms: number } | null
  steps: { sql: string; ms: number }[]
  transactions: Transaction[]
  error: string | null
  /** How long the change pauses before it tries again when it does not get a lock. Null if it gives up. */
  retriesAfter: number | null
}

const conflict = (a: Lock, b: Lock) => a.relation === b.relation && CONFLICTS[a.mode].includes(b.mode)
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const fill = (sql: string, name: string, value: number) => sql.replace(new RegExp(`(?<!:):${name}\\b`, 'g'), String(value))

// ponytail: does not know nested comments or BEGIN ATOMIC. PostgreSQL reports a syntax error for those, so nothing goes wrong silently.
const PART = /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\be'(?:[^'\\]|\\.|'')*'?|'(?:[^']|'')*'?|"[^"]*"?|(?<![\w$])\$([a-z_]\w*)?\$[\s\S]*?(?:\$\1\$|$)|;/gi

/** The statements of a script. Semicolons in texts, comments and function bodies do not count. */
export function split(script: string): string[] {
  const found: string[] = []
  let sql = ''
  let end = 0
  const next = () => {
    if (sql.trim()) found.push(sql.trim())
    sql = ''
  }
  for (const { 0: part, index } of script.matchAll(PART)) {
    sql += script.slice(end, index)
    end = index + part.length
    if (part === ';') next()
    else sql += /^(--|\/\*)/.test(part) ? ' ' : part
  }
  sql += script.slice(end)
  next()
  return found
}

/** Reports the locks when a command starts and ends, also inside functions, where we cannot look from outside. */
const SPY = `
create schema rehearsal;
create sequence rehearsal.tries;
create function rehearsal.locks() returns json language sql set search_path = pg_catalog as $$
  select coalesce(json_agg(json_build_array(c.oid::bigint, c.relname, l.mode)), '[]')
  from pg_locks l join pg_class c on c.oid = l.relation
  where l.granted and c.oid >= 16384 and c.relnamespace not in ('pg_toast'::regnamespace, 'rehearsal'::regnamespace)
$$;
create function rehearsal.report(event text) returns void language plpgsql as $$
begin
  raise info 'rehearsal %', json_build_object('event', event, 'at', extract(epoch from clock_timestamp()) * 1000,
    -- Not pg_current_xact_id(): that counts as an action, and some commands have to be the first one.
    'id', (select l.virtualxid from pg_catalog.pg_locks l where l.locktype = 'virtualxid' and l.pid = pg_backend_pid()),
    'locks', rehearsal.locks(),
    'timeout', (select setting::int from pg_catalog.pg_settings where name = 'lock_timeout'));
end $$;
create function rehearsal.watch() returns event_trigger language plpgsql as $$
begin
  perform rehearsal.report(tg_event);
  if tg_event = 'ddl_command_start' and current_setting('rehearsal.refuse', true) = 'on' and current_setting('lock_timeout') <> '0' then
    if nextval('rehearsal.tries') = 1 then -- a sequence remembers this even if the transaction is undone
      raise lock_not_available using message = 'canceling statement due to lock timeout';
    end if;
  end if;
end $$;
create event trigger rehearsal_start on ddl_command_start execute function rehearsal.watch();
create event trigger rehearsal_end on ddl_command_end execute function rehearsal.watch();`

type Event = { event: string; at: number; id: string; timeout: number; locks: [number, string, string][] }
const readLocks = (locks: Event['locks']): Lock[] => locks.map(([relation, name, mode]) => ({ relation, name, mode: MODES.indexOf(mode) }))

/** Runs a statement, and tells what was seen during it. */
async function run(db: PGlite, sql: string) {
  const events: (Event & { ms: number })[] = []
  const began = Date.now()
  const start = performance.now()
  let error: string | null = null
  try {
    await db.exec(sql, {
      onNotice: ({ message = '' }) => {
        if (!message.startsWith('rehearsal ')) return
        const event = JSON.parse(message.slice('rehearsal '.length)) as Event
        events.push({ ...event, ms: Math.max(0, event.at - began) })
      },
    })
  } catch (problem) {
    error = message(problem)
  }
  const ms = performance.now() - start
  return { ms, error, events: events.map((event) => ({ ...event, ms: Math.min(event.ms, ms) })) }
}

async function prepare(db: PGlite, plan: Plan, rows: number) {
  try {
    for (const sql of split(fill(plan.setup, 'rows', rows))) await db.exec(sql)
    await db.exec('vacuum analyze')
  } catch (error) {
    throw new Error(`The setup SQL failed: ${message(error)}`, { cause: error })
  }
  await db.exec('discard all') // the change starts with a clean session
  await db.exec(SPY)
}

/** Runs something as another session would, and undoes it. */
async function attempt(db: PGlite, sqls: string[]) {
  await db.exec('begin; set local search_path to default; set local lock_timeout to default; set local statement_timeout to default')
  try {
    const start = performance.now()
    for (const sql of sqls) await db.exec(sql)
    const ms = performance.now() - start
    const { rows } = await db.query<{ locks: Event['locks'] }>('select rehearsal.locks() as locks')
    return { locks: readLocks(rows[0].locks), ms, error: null }
  } catch (error) {
    return { locks: [], ms: 0, error: message(error) }
  } finally {
    await db.exec('rollback')
  }
}

/** @param create gives a new, empty database */
export async function observe(create: () => PGlite, plan: Plan): Promise<Facts> {
  const using = async <T>(work: (db: PGlite, plan: Plan) => Promise<T>) => {
    const db = create()
    try {
      return await work(db, plan)
    } finally {
      await db.close()
    }
  }
  const retriesAfter = /lock_timeout/i.test(plan.migration) ? await using(pause) : null
  return { ...(await using(watch)), retriesAfter }
}

async function watch(db: PGlite, plan: Plan): Promise<Omit<Facts, 'retriesAfter'>> {
  const statements = split(fill(plan.migration, 'rows', plan.rows))
  const requests = split(fill(fill(plan.requests, 'rows', plan.rows), 'id', Math.ceil(plan.rows / 2)))
  const slow = split(fill(plan.slowQuery, 'rows', plan.rows))

  await prepare(db, plan, plan.rows)
  const { rows } = await db.query<{ oid: number }>('select oid::int8 as oid from pg_class')
  const existing = new Set(rows.map((row) => Number(row.oid))) // nobody can wait for a table or index that is new

  const facts: Omit<Facts, 'retriesAfter'> = { requests: [], slowQuery: null, steps: [], transactions: [], error: null }
  for (const request of requests) {
    const first = await attempt(db, [request])
    if (first.error) throw new Error(`A request failed before the change even started: ${first.error}`)
    facts.requests.push({ locks: first.locks, ms: Math.min(first.ms, (await attempt(db, [request])).ms) })
  }
  if (slow.length) {
    const { locks, ms, error } = await attempt(db, slow)
    if (error) throw new Error(`The slow query failed: ${error}`)
    facts.slowQuery = { locks, ms: ms + plan.slowSeconds * 1000 }
  }

  let clock = 0 // our own, so that looking around takes no time
  const byId = new Map<string, Transaction>()
  const transaction = (id: string) => {
    if (!byId.has(id)) {
      byId.set(id, { to: clock, timeout: 0, locks: [], errors: null })
      facts.transactions.push(byId.get(id)!)
    }
    return byId.get(id)!
  }
  if (plan.inTransaction) await db.exec('begin')
  for (const sql of statements) {
    if (/^vacuum\b.*\bfull\b/is.test(sql)) throw new Error('This forecast cannot see what VACUUM FULL locks. It keeps everyone out of the table until it is done.')
    // These lock a table without telling, so look before they are done.
    const alone = !db.isInTransaction() && /^(truncate|cluster|insert|update|delete|merge|with|do)\b/i.test(sql) && !/\b(commit|rollback)\b/i.test(sql)
    if (alone) await db.exec('begin')
    const { ms, error, events } = await run(db, sql)
    facts.steps.push({ sql, ms: Math.round(ms) })
    if (!error && db.isInTransaction() && !/^(begin|start|set|savepoint)\b/i.test(sql)) {
      events.push(...(await run(db, `select rehearsal.report('after')`)).events.map((event) => ({ ...event, ms })))
    }
    let began = 0
    for (const { event, id, ms: at, timeout, locks } of events) {
      const current = transaction(id)
      current.to = clock + at
      current.timeout = timeout
      if (event === 'ddl_command_start') began = at
      for (const lock of readLocks(locks)) {
        const known = current.locks.some((other) => other.relation === lock.relation && other.mode === lock.mode)
        if (!known && existing.has(lock.relation)) current.locks.push({ ...lock, at: clock + began })
      }
    }
    if (alone) await db.exec(error ? 'rollback' : 'commit')
    clock += ms
    if (error) {
      facts.error = error
      break
    }
    if (!db.isInTransaction()) await committed()
  }
  if (plan.inTransaction && !facts.error) await db.exec('commit')
  if (db.isInTransaction()) await db.exec('rollback')
  if (!facts.error) await committed()
  else if (facts.transactions.at(-1)?.errors === null) facts.transactions.at(-1)!.to = clock
  return facts

  /** From here on, the requests meet the changed tables. */
  async function committed() {
    const last = facts.transactions.at(-1)
    if (!last || last.errors) return
    last.to = clock
    last.errors = []
    for (const request of requests) last.errors.push((await attempt(db, [request])).error)
  }
}

/** Refuses the first lock, on a small copy, to see what the change does then. */
async function pause(db: PGlite, plan: Plan): Promise<number | null> {
  await prepare(db, plan, Math.min(plan.rows, 1000))
  await db.exec(`set rehearsal.refuse = 'on'`)
  if (plan.inTransaction) await db.exec('begin')
  const starts: number[] = []
  for (const sql of split(fill(plan.migration, 'rows', Math.min(plan.rows, 1000)))) {
    const { error, events } = await run(db, sql)
    if (error) return null
    starts.push(...events.filter((event) => event.event === 'ddl_command_start' && event.timeout > 0).map((event) => event.at))
  }
  return starts.length > 1 ? starts[1] - starts[0] : null
}

const BEFORE_MS = 2000
const AFTER_MS = 2000
const SLOW_MS = 500
const CONNECTIONS = 20

/** What a rehearsal would show, in the same form. `sure` is false if a server twice as fast or as slow would give another verdict. */
export function forecast(facts: Facts, plan: Plan): { report: Report; sure: boolean } {
  const report = play(facts, plan, 1)
  return { report, sure: [0.5, 2].every((speed) => play(facts, plan, speed).verdict === report.verdict) }
}

function play({ requests, slowQuery, steps, transactions, error: failure, retriesAfter }: Facts, plan: Plan, slowness: number): Report {
  const slow = slowQuery && { ...slowQuery, to: BEFORE_MS + plan.slowSeconds * 1000 + (slowQuery.ms - plan.slowSeconds * 1000) * slowness }
  /** When a lock is held or waited for. Both keep others out, because PostgreSQL serves everyone in the order they came. */
  const closed: { from: number; to: number; lock: Lock }[] = []
  const commits: { at: number; errors: (string | null)[] }[] = []
  const held = new Map<string, Report['locks'][number]>()
  let error = failure
  let shift = BEFORE_MS
  let waited = 0
  let end = shift

  changing: for (const { locks, timeout, to, errors } of transactions) {
    const taken: typeof closed = []
    for (const { at, ...lock } of locks) {
      let now = shift + at * slowness
      const from = now
      if (slow && now < slow.to && slow.locks.some((other) => conflict(lock, other))) {
        while (timeout && slow.to - now > timeout) {
          closed.push({ from: now, to: now + timeout, lock })
          waited += timeout
          if (retriesAfter === null) {
            error = 'canceling statement due to lock timeout'
            for (const other of taken) other.to = now + timeout
            closed.push(...taken)
            end = now + timeout
            break changing
          }
          now += timeout + retriesAfter
        }
        if (now < slow.to) {
          waited += slow.to - now
          taken.push({ from: now, to: slow.to, lock })
          now = slow.to
        }
        shift += now - from
      }
      taken.push({ from: now, to: now, lock })
    }
    end = shift + to * slowness
    for (const { lock, from, to } of taken) {
      closed.push({ from, to: Math.max(to, end), lock })
      if (to > from || !CONFLICTS[lock.mode].includes(WRITES)) continue
      const mode = MODES[lock.mode].replace(/Lock$/, '').replace(/(?!^)([A-Z])/g, ' $1').toUpperCase()
      const total = held.get(lock.name + mode) ?? { table: lock.name, mode, blocksReads: lock.mode === EXCLUSIVE, heldMs: 0 }
      held.set(lock.name + mode, { ...total, heldMs: total.heldMs + Math.round(end - from) })
    }
    if (errors) commits.push({ at: end, errors })
  }

  const inTheWay = requests.map(({ locks }) => closed.filter(({ lock }) => locks.some((need) => conflict(need, lock))).sort((a, b) => a.from - b.from))
  const free = Array<number>(CONNECTIONS).fill(0)
  const done: { at: number; ms: number; error: string | null }[] = []
  for (let i = 0; ; i++) {
    const at = (i * 1000) / plan.requestsPerSecond
    if (at >= end + AFTER_MS) break
    const kind = i % requests.length
    const connection = free.indexOf(Math.min(...free))
    let now = Math.max(at, free[connection])
    for (const { from, to } of inTheWay[kind]) if (from <= now && now < to) now = to
    const problem = commits.findLast((commit) => commit.at <= now)?.errors[kind] ?? null
    now += Math.max(1, requests[kind].ms * slowness)
    free[connection] = now
    done.push({ at: Math.floor(at), ms: Math.round(now - at), error: problem })
  }

  const during = stats(done.filter((request) => request.at >= BEFORE_MS))
  const locks = [...held.values()].sort((a, b) => b.heldMs - a.heldMs || Number(b.blocksReads) - Number(a.blocksReads))
  const verdict: Verdict = error ? 'FAILED' : during.failed ? 'BREAKS' : during.slow ? 'BLOCKS' : 'SAFE'
  const requestError = done.find((request) => request.error)?.error ?? null
  return {
    verdict,
    summary: summary(error, requestError, during, waited, locks),
    migrationError: error,
    requestError,
    migrationMs: Math.round(end - BEFORE_MS),
    waitedForLockMs: Math.round(waited),
    mostBlocked: during.slow ? CONNECTIONS : 0,
    steps,
    locks,
    before: stats(done.filter((request) => request.at < BEFORE_MS)),
    during,
    timeline: timeline(done),
    migration: { from: BEFORE_MS, to: Math.round(end) },
    slowQuery: slow && { from: BEFORE_MS, to: Math.round(slow.to) },
  }
}

function summary(error: string | null, requestError: string | null, during: Stats, waited: number, [lock]: Report['locks']) {
  const parts: string[] = []
  if (error) parts.push(`PostgreSQL would stop the change: ${error}.`)
  if (during.failed) parts.push(`${count(during.failed)} of ${count(during.requests)} requests would return an error, starting with: ${requestError}.`)
  if (during.slow) parts.push(`${count(during.slow)} of ${count(during.requests)} requests would wait half a second or longer. The longest would take ${duration(during.worstMs)}.`)
  else if (!during.failed) parts.push('No request would wait half a second.')
  if (during.slow && waited >= SLOW_MS) parts.push(`The change has to wait ${duration(waited)} for another transaction to finish, and new requests queue up behind it.`)
  if (during.slow && lock?.heldMs >= SLOW_MS) parts.push(`The change locks ${lock.table} for ${duration(lock.heldMs)}, and nobody can ${lock.blocksReads ? 'read or write' : 'write to'} the table in that time.`)
  return parts.join(' ')
}

function stats(done: { ms: number; error: string | null }[]): Stats {
  const ms = done.map((request) => request.ms).sort((a, b) => a - b)
  return {
    requests: ms.length,
    slow: ms.filter((wait) => wait >= SLOW_MS).length,
    failed: done.filter((request) => request.error).length,
    p99Ms: ms[Math.ceil(ms.length * 0.99) - 1] ?? 0,
    worstMs: ms.at(-1) ?? 0,
  }
}

/** The same points as in a measured report: at most 300, each covering at least 100 ms. */
function timeline(done: { at: number; ms: number; error: string | null }[]): Report['timeline'] {
  const width = Math.max(100, Math.ceil((done.at(-1)!.at + 1) / 300))
  const points = Array.from({ length: Math.ceil((done.at(-1)!.at + 1) / width) }, (_, i) => ({ at: i * width, requests: 0, slow: 0, failed: 0, worstMs: 0, waiting: 0 }))
  for (const { at, ms, error } of done) {
    const i = Math.floor(at / width)
    points[i].requests++
    if (ms >= SLOW_MS) points[i].slow++
    if (error) points[i].failed++
    points[i].worstMs = Math.max(points[i].worstMs, ms)
    for (let later = i + 1; later < points.length && later * width < at + ms; later++) points[later].waiting++
  }
  return points
}
