import type { PGlite } from '@electric-sql/pglite'
import type { Plan, Report, Stats, Verdict } from './api.ts'
import { count, duration } from './format.ts'

/*
 * Predicts a rehearsal without a server. PostgreSQL also runs in a browser, but there it can only do one thing at a time,
 * so nobody can wait for anybody. What it can do is run the change and tell which locks that took, and for how long.
 * Who would have waited is calculated from that, so this is a forecast and not a measurement.
 *
 * It does not see: a database that is busy or waits for its disk, and what a function locks that also commits, unless a
 * command like ALTER TABLE does it.
 */

/** From weak to strong, with the ones that each of them has to wait for: https://www.postgresql.org/docs/18/explicit-locking.html */
const MODES = ['AccessShareLock', 'RowShareLock', 'RowExclusiveLock', 'ShareUpdateExclusiveLock', 'ShareLock', 'ShareRowExclusiveLock', 'ExclusiveLock', 'AccessExclusiveLock']
const CONFLICTS = [[7], [6, 7], [4, 5, 6, 7], [3, 4, 5, 6, 7], [2, 3, 5, 6, 7], [2, 3, 4, 5, 6, 7], [1, 2, 3, 4, 5, 6, 7], [0, 1, 2, 3, 4, 5, 6, 7]]
const WRITES = 2
const EXCLUSIVE = 7

type Lock = { relation: number; name: string; mode: number }
/** Rows that were updated or deleted. Nobody else can change them until the transaction ends. */
type Rows = { /** How many of the table, from 0 to 1. */ share: number; /** When the last one was done. */ until: number }
/** Times are milliseconds since the change began, as if it never had to wait. Its locks are kept until the end. */
type Transaction = { to: number; timeout: number; locks: (Lock & { at: number; rows?: Rows })[]; /** The error each request gets from here on, if any. */ errors: (string | null)[] | null }
export type Facts = {
  requests: { sql: string; locks: Lock[]; /** The tables in which it updates or deletes rows. */ changes: number[]; ms: number }[]
  slowQuery: { locks: Lock[]; ms: number } | null
  steps: { sql: string; ms: number }[]
  transactions: Transaction[]
  error: string | null
  /** How long the change pauses before it tries again when it does not get a lock. Null if it gives up. */
  retriesAfter: number | null
}

/** What happens to one of the app's requests. */
export type Outcome = Stats & { sql: string; error: string | null; /** What it waits for. A free connection only if there is nothing else. */ waitsFor: { what: 'table' | 'rows'; table: string } | { what: 'connection' } | null }
export type Forecast = {
  report: Report
  requests: Outcome[]
  /** The rows that stay locked the longest after the change has touched them, if any. */
  rows: { table: string; ms: number } | null
  /** What a server twice as fast, and one half as fast, would show. */
  faster: Report
  slower: Report
  /** False if one of those gets another verdict. */
  sure: boolean
}
export type Step = 'STARTING' | 'FILLING' | 'TRYING' | 'CHANGING'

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
create function rehearsal.changed() returns json language sql set search_path = pg_catalog as $$
  select coalesce(json_agg(json_build_array(relid::bigint, relname, n_tup_upd + n_tup_del)), '[]')
  from pg_stat_xact_user_tables where n_tup_upd + n_tup_del > 0
$$;
create function rehearsal.report(event text) returns void language plpgsql as $$
begin
  raise info 'rehearsal %', json_build_object('event', event, 'at', extract(epoch from clock_timestamp()) * 1000,
    -- Not pg_current_xact_id(): that counts as an action, and some commands have to be the first one.
    'id', (select l.virtualxid from pg_catalog.pg_locks l where l.locktype = 'virtualxid' and l.pid = pg_backend_pid()),
    'locks', rehearsal.locks(), 'changed', rehearsal.changed(),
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

type Event = { event: string; at: number; id: string; timeout: number; locks: [number, string, string][]; /** Rows, since the transaction began. */ changed: [number, string, number][] }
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
  await db.exec(FORGET)
}

/** Starts counting changed rows from zero again. Works only between transactions. */
const FORGET = 'select pg_stat_force_next_flush()'

/** Runs something as another session would, and undoes it. */
async function attempt(db: PGlite, sqls: string[]) {
  await db.exec('begin; set local search_path to default; set local lock_timeout to default; set local statement_timeout to default')
  try {
    const start = performance.now()
    for (const sql of sqls) await db.exec(sql)
    const ms = performance.now() - start
    const { rows } = await db.query<Pick<Event, 'locks' | 'changed'>>('select rehearsal.locks() as locks, rehearsal.changed() as changed')
    return { locks: readLocks(rows[0].locks), changes: rows[0].changed.map(([relation]) => relation), ms, error: null }
  } catch (error) {
    return { locks: [], changes: [], ms: 0, error: message(error) }
  } finally {
    await db.exec('rollback')
    await db.exec(FORGET)
  }
}

/**
 * @param create gives a new, empty database
 * @param tell is called when the next step begins
 */
export async function observe(create: () => PGlite, plan: Plan, tell: (step: Step) => void = () => {}): Promise<Facts> {
  if (!split(plan.requests).length) throw new Error('Add at least one request to send while the change runs.')
  if (!split(plan.migration).length) throw new Error('Write the change you want to try.')
  tell('STARTING')
  const using = async <T>(work: (db: PGlite, plan: Plan, tell: (step: Step) => void) => Promise<T>) => {
    const db = create()
    try {
      return await work(db, plan, tell)
    } finally {
      await db.close()
    }
  }
  const retriesAfter = /lock_timeout/i.test(plan.migration) ? await using(pause) : null
  return { ...(await using(watch)), retriesAfter }
}

async function watch(db: PGlite, plan: Plan, tell: (step: Step) => void): Promise<Omit<Facts, 'retriesAfter'>> {
  const statements = split(fill(plan.migration, 'rows', plan.rows))
  const requests = split(fill(fill(plan.requests, 'rows', plan.rows), 'id', Math.ceil(plan.rows / 2)))
  const slow = split(fill(plan.slowQuery, 'rows', plan.rows))

  await db.waitReady
  tell('FILLING')
  await prepare(db, plan, plan.rows)
  tell('TRYING')
  const { rows } = await db.query<{ oid: number; rows: number }>('select oid::int8 as oid, reltuples::float8 as rows from pg_class')
  const existing = new Map(rows.map((row) => [Number(row.oid), row.rows])) // nobody can wait for a table or index that is new

  const facts: Omit<Facts, 'retriesAfter'> = { requests: [], slowQuery: null, steps: [], transactions: [], error: null }
  const written = split(plan.requests)
  for (const [i, request] of requests.entries()) {
    const first = await attempt(db, [request])
    if (first.error) throw new Error(`A request failed before the change even started: ${first.error}`)
    facts.requests.push({ sql: written[i], locks: first.locks, changes: first.changes, ms: Math.min(first.ms, (await attempt(db, [request])).ms) })
  }
  if (slow.length) {
    const { locks, ms, error } = await attempt(db, slow)
    if (error) throw new Error(`The slow query failed: ${error}`)
    facts.slowQuery = { locks, ms: ms + plan.slowSeconds * 1000 }
  }

  tell('CHANGING')
  let clock = 0 // our own, so that looking around takes no time
  let counted = new Map<number, number>()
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
    let since = 0
    for (const { event, id, ms: at, timeout, locks, changed } of events) {
      const current = transaction(id)
      current.to = clock + at
      current.timeout = timeout
      if (event === 'ddl_command_start') began = at
      for (const lock of readLocks(locks)) {
        const known = current.locks.some((other) => other.relation === lock.relation && other.mode === lock.mode)
        if (!known && existing.has(lock.relation)) current.locks.push({ ...lock, at: clock + began })
      }
      for (const [relation, name, rows] of changed) {
        const more = rows - (counted.get(relation) ?? 0)
        counted.set(relation, rows)
        if (more <= 0 || !existing.has(relation)) continue
        const share = Math.min(1, more / Math.max(1, existing.get(relation)!))
        current.locks.push({ relation, name, mode: WRITES, at: clock + since, rows: { share, until: clock + at } })
      }
      since = at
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
    await db.exec(FORGET)
    counted = new Map()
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

/** What a rehearsal would show, in the same form. */
export function forecast(facts: Facts, plan: Plan): Forecast {
  const [{ report, requests, rows }, { report: faster }, { report: slower }] = [1, 0.5, 2].map((slowness) => play(facts, plan, slowness))
  return { report, requests, rows, faster, slower, sure: faster.verdict === report.verdict && slower.verdict === report.verdict }
}

function play({ requests, slowQuery, steps, transactions, error: failure, retriesAfter }: Facts, plan: Plan, slowness: number): Pick<Forecast, 'report' | 'requests' | 'rows'> {
  const slow = slowQuery && { ...slowQuery, to: BEFORE_MS + plan.slowSeconds * 1000 + (slowQuery.ms - plan.slowSeconds * 1000) * slowness }
  /** When a lock is held or waited for. Both keep others out, because PostgreSQL serves everyone in the order they came. */
  const closed: { from: number; to: number; lock: Lock; rows?: Rows }[] = []
  const commits: { at: number; errors: (string | null)[] }[] = []
  const held = new Map<string, Report['locks'][number]>()
  const heldRows = { table: '', ms: 0 }
  let error = failure
  let shift = BEFORE_MS
  let waited = 0
  let end = shift

  changing: for (const { locks, timeout, to, errors } of transactions) {
    const taken: typeof closed = []
    // Of the locks that a command takes at once, the strongest is the one it waits for.
    for (const { at, rows, ...lock } of locks.toSorted((a, b) => a.at - b.at || b.mode - a.mode)) {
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
      taken.push({ from: now, to: now, lock, rows: rows && { share: rows.share, until: now + (rows.until - at) * slowness } })
    }
    end = shift + to * slowness
    for (const { lock, from, to, rows } of taken) {
      closed.push({ from, to: Math.max(to, end), lock, rows })
      if (rows && end - from > heldRows.ms) Object.assign(heldRows, { table: lock.name, ms: end - from })
      if (to > from || !CONFLICTS[lock.mode].includes(WRITES)) continue
      const mode = MODES[lock.mode].replace(/Lock$/, '').replace(/(?!^)([A-Z])/g, ' $1').toUpperCase()
      const total = held.get(lock.name + mode) ?? { table: lock.name, mode, blocksReads: lock.mode === EXCLUSIVE, heldMs: 0 }
      held.set(lock.name + mode, { ...total, heldMs: total.heldMs + Math.round(end - from) })
    }
    if (errors) commits.push({ at: end, errors })
  }

  const inTheWay = requests.map(({ locks, changes }) => closed
    .filter(({ lock, rows }) => (rows ? changes.includes(lock.relation) : locks.some((need) => conflict(need, lock))))
    .sort((a, b) => a.from - b.from))
  const free = Array<number>(CONNECTIONS).fill(0)
  const done: { kind: number; at: number; ms: number; error: string | null }[] = []
  const waits = requests.map(() => new Map<string, { ms: number; waitsFor: NonNullable<Outcome['waitsFor']> }>())
  for (let i = 0; ; i++) {
    const at = (i * 1000) / plan.requestsPerSecond
    if (at >= end + AFTER_MS) break
    const kind = i % requests.length
    const connection = free.indexOf(Math.min(...free))
    let now = Math.max(at, free[connection])
    const wait = (ms: number, waitsFor: NonNullable<Outcome['waitsFor']>) => {
      const key = JSON.stringify(waitsFor)
      waits[kind].set(key, { ms: ms + (waits[kind].get(key)?.ms ?? 0), waitsFor })
    }
    if (now > at) wait(now - at, { what: 'connection' })
    const row = (i * 0.618034) % 1 // where in the table its row is: anywhere, but the same every time
    for (const { from, to, lock, rows } of inTheWay[kind]) {
      const locked = !rows ? from : row < rows.share ? from + (row / rows.share) * (rows.until - from) : Infinity
      if (now < locked || now >= to) continue
      wait(to - now, { what: rows ? 'rows' : 'table', table: lock.name })
      now = to
    }
    const problem = commits.findLast((commit) => commit.at <= now)?.errors[kind] ?? null
    now += Math.max(1, requests[kind].ms * slowness)
    free[connection] = now
    done.push({ kind, at: Math.floor(at), ms: Math.round(now - at), error: problem })
  }

  const since = done.filter((request) => request.at >= BEFORE_MS)
  const during = stats(since)
  const locks = [...held.values()].sort((a, b) => b.heldMs - a.heldMs || Number(b.blocksReads) - Number(a.blocksReads))
    .filter((lock, i, all) => !all.slice(0, i).some((stronger) => stronger.table === lock.table)) // a second lock on the same table adds nothing
  const verdict: Verdict = error ? 'FAILED' : during.failed ? 'BREAKS' : during.slow ? 'BLOCKS' : 'SAFE'
  const requestError = done.find((request) => request.error)?.error ?? null
  const outcomes = requests.map(({ sql }, kind): Outcome => {
    const mine = since.filter((request) => request.kind === kind)
    const [longest] = [...waits[kind].values()].sort((a, b) => Number(a.waitsFor.what === 'connection') - Number(b.waitsFor.what === 'connection') || b.ms - a.ms)
    return { ...stats(mine), sql, error: mine.find((request) => request.error)?.error ?? null, waitsFor: longest?.waitsFor ?? null }
  })
  const report: Report = {
    verdict,
    summary: summary(error, requestError, during, waited, locks, heldRows),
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
  return { report, requests: outcomes, rows: heldRows.ms ? heldRows : null }
}

function summary(error: string | null, requestError: string | null, during: Stats, waited: number, [lock]: Report['locks'], rows: { table: string; ms: number }) {
  const parts: string[] = []
  if (error) parts.push(`PostgreSQL would stop the change: ${error}.`)
  if (during.failed) parts.push(`${count(during.failed)} of ${count(during.requests)} requests would return an error, starting with: ${requestError}.`)
  if (during.slow) parts.push(`${count(during.slow)} of ${count(during.requests)} requests would wait half a second or longer. The longest would take ${duration(during.worstMs)}.`)
  else if (!during.failed) parts.push('No request would wait half a second.')
  if (during.slow && waited >= SLOW_MS) parts.push(`The change has to wait ${duration(waited)} for another transaction to finish, and new requests queue up behind it.`)
  if (during.slow && lock?.heldMs >= SLOW_MS) parts.push(`The change locks ${lock.table} for ${duration(lock.heldMs)}, and nobody can ${lock.blocksReads ? 'read or write' : 'write to'} the table in that time.`)
  else if (during.slow && rows.ms >= SLOW_MS) parts.push(`The change keeps the rows it touches in ${rows.table} locked for up to ${duration(rows.ms)}, and nobody else can change them in that time.`)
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
