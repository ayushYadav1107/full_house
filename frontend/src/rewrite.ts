import type { PGlite } from '@electric-sql/pglite'
import type { Plan, Report } from './api.ts'
import { fill, PART, split } from './forecast.ts'

/*
 * Rewrites a change with fixed rules, so that nobody has to wait for it. There is no AI in here: the same change always gives
 * the same answer, and where no rule fits it says so. It tries the change on a small copy first, because the text alone does
 * not tell what PostgreSQL will do, such as whether it has to write the whole table again.
 */

const COPY = 1000
const STEP = 5000
const NAME = '(?:"[^"]+"|[\\w$]+)(?:\\.(?:"[^"]+"|[\\w$]+))?'

const WHY = {
  brief: 'Waits at most 0.1 seconds for the table, lets everyone else through, and tries again. That way nobody queues up behind it.',
  index: 'Builds the index while others keep writing.',
  dropIndex: 'Removes the index without stopping anyone.',
  rule: 'Adds the rule for new rows at once, then checks the old ones while everyone keeps working.',
  unique: 'Builds the index while others keep writing, then turns it into the rule at once.',
  required: 'Checks for empty values while everyone keeps working. After that, making the column required takes no time.',
  steps: `Changes ${STEP.toLocaleString('en')} rows at a time, so nobody waits longer than one step.`,
  fill: 'Adds the column empty, which takes no time, and then fills it in small steps.',
  type: 'Fills a new column next to the old one while everyone keeps working, then swaps the two at once. The column ends up last in the table.',
}

type Piece = { sql: string; /** Needs its lock for only a moment, if it does not have to wait for it. */ brief?: boolean; why?: string }
type Outcome = NonNullable<Report['outcome']>
export type Rewritten = { migration: string; reasons: string[]; before: Outcome; after: Outcome }

/** @throws if no rule fits, with a reason that can be shown */
export async function rewrite(create: () => PGlite, plan: Plan): Promise<Rewritten> {
  const few = (sql: string) => fill(sql, 'rows', Math.min(plan.rows, COPY))
  const small = (sql: string) => split(few(sql))
  const original = create()
  let twin: Awaited<ReturnType<PGlite['clone']>> | undefined
  try {
    for (const sql of small(plan.setup)) await original.exec(sql)
    twin = await original.clone() // the same rows, even if the setup makes them up
    const pieces: Piece[] = []
    for (const sql of split(plan.migration)) pieces.push(...(await safer(original, sql, few(sql), plan.rows)))
    const reasons = [...new Set(pieces.flatMap(({ why }) => why ?? []))]
    if (!reasons.length) throw new Error('None of the rules fits this change.')
    const migration = write(pieces)
    for (const sql of small(migration.replaceAll(`limit ${STEP}`, 'limit 300'))) await twin.exec(sql) // so that there is more than one step
    const compared = async (db: Pick<PGlite, 'query'>) => {
      const outcome = await describe(db)
      // Random values and times differ every time, so then only the rows are counted.
      return VOLATILE.test(plan.migration) ? { ...outcome, data: outcome.data.map((line) => line.replace(/, checksum .*/, '')) } : outcome
    }
    return { migration, reasons, before: await compared(original), after: await compared(twin) }
  } finally {
    await original.close()
    await twin?.close()
  }
}

const VOLATILE = /\b(?:now|random\w*|uuid\w*|gen_random_uuid|\w+_timestamp|timeofday)\s*\(|\bcurrent_(?:date|time)|\blocaltime/i

/**
 * Makes one statement of the change on the small copy, and gives what to do instead.
 * @param filled the same for the small copy
 * @param rows how many the real table has
 */
async function safer(db: PGlite, sql: string, filled: string, rows: number): Promise<Piece[]> {
  const run = async () => (await db.exec(filled)).at(-1)?.affectedRows ?? 0
  const is = (pattern: string) => new RegExp(`^${pattern}`.replaceAll(' ', '\\s+'), 'i').test(sql)

  if (is('(begin|start transaction|commit|end)\\b') || is('set .*\\block_timeout\\b')) return [] // every step commits by itself, and has its own limit
  if (is('create (unique )?index ')) {
    await run()
    return is('create (unique )?index concurrently ') ? [{ sql }] : [{ sql: sql.replace(/\bindex\b/i, '$& concurrently'), why: WHY.index }]
  }
  if (is('drop index ')) {
    await run()
    const alone = !is('drop index concurrently ') && !/,|\bcascade\b/i.test(sql)
    return [alone ? { sql: sql.replace(/\bindex\b/i, '$& concurrently'), why: WHY.dropIndex } : { sql }]
  }
  if (is('(update|delete from) ')) {
    const [, table] = new RegExp(`^(?:update|delete\\s+from)\\s+(?:only\\s+)?(${NAME})`, 'i').exec(sql) ?? []
    if (!table) throw new Error(`This is not something the rules can read: ${start(sql)}`)
    const { key, count } = await look(db, await oid(db, table))
    const changed = await run()
    if (!changed || (changed / count) * rows <= STEP) return [{ sql }] // that is one small step already
    const flat = mask(sql.replace(/^delete\s+from/i, (words) => words.replace(/from/i, '____')))
    if (/\bselect\b/i.test(sql) || /(?<!\bdistinct\s+)\bfrom\b|\b(?:using|returning)\b/i.test(flat)) throw new Error('This change reads other rows while it changes some. Done in steps, it could give another result.')
    if (!key) throw new Error(`To change ${table} in steps, it needs a primary key that is one whole number.`)
    const at = flat.search(/\bwhere\b/i)
    const head = at < 0 ? sql : sql.slice(0, at).trim()
    if (commas(head.replace(/^[\s\S]*?\bset\s+/i, '')).some((set) => set.startsWith('(') || new RegExp(`^${key}\\s*=`, 'i').test(set)) && is('update ')) throw new Error('This change also changes the primary key, which the steps need.')
    return [{ sql: steps(table, key, (step) => `${head}\n    where ${step}${at < 0 ? '' : ` and (${sql.slice(at + 'where'.length).trim()})`}`), why: WHY.steps }]
  }
  const [alter, name] = new RegExp(`^alter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?(${NAME})\\s+`, 'i').exec(sql) ?? []
  if (alter) {
    const pieces: Piece[] = []
    const table = await oid(db, name)
    for (const action of commas(sql.slice(alter.length))) pieces.push(...(await alterTable(db, table, alter, action)))
    return pieces.every(({ brief, why }) => brief && why === WHY.brief) ? [{ sql, brief: true, why: WHY.brief }] : pieces
  }
  const waits = is('(alter|drop|truncate|comment|grant|revoke) ') || is('create (or replace )?(constraint )?(trigger|rule|policy) ') || (is('create ') && /\breferences\b/i.test(sql))
  if (!waits && !is('(create|insert|set|reset) ')) throw new Error(`There is no rule for this part: ${start(sql)}`)
  await run()
  return [waits ? { sql, brief: true, why: WHY.brief } : { sql }]
}

async function alterTable(db: PGlite, id: number, alter: string, action: string): Promise<Piece[]> {
  const before = await look(db, id)
  await db.exec(alter + action)
  const after = await look(db, id)
  const { table, key } = before
  const brief = (sql: string, why = WHY.brief): Piece => ({ sql, brief: true, why })
  const required = (column: Column, name = column.quoted): Piece[] => {
    const check = quote(`${column.name}_filled`)
    return [
      brief(`alter table ${table} add constraint ${check} check (${name} is not null) not valid`, WHY.required),
      { sql: `alter table ${table} validate constraint ${check}` },
      brief(`alter table ${table} alter column ${name} set not null`, WHY.required), // in a command of its own, or it would not use the check
      brief(`alter table ${table} drop constraint ${check}`, WHY.required),
    ]
  }

  const [rule] = after.rules.filter((one) => !before.rules.some((other) => other.name === one.name))
  if (rule && /^add\s+(?:constraint|check|foreign|unique|primary)\b/i.test(action) && !/\b(?:not\s+valid|using\s+index)\b/i.test(mask(action))) {
    if (rule.type === 'c' || rule.type === 'f') {
      const what = action.replace(new RegExp(`^add\\s+(?:constraint\\s+${NAME}\\s+)?`, 'i'), '')
      return [brief(`${alter}add constraint ${rule.quoted} ${what} not valid`, WHY.rule), { sql: `alter table ${table} validate constraint ${rule.quoted}` }]
    }
    if (rule.type === 'u' || rule.type === 'p') {
      const empty = before.columns.filter((column) => rule.type === 'p' && !column.required && rule.columns.includes(column.id))
      const [, later = ''] = /( DEFERRABLE.*)$/.exec(rule.text) ?? []
      return [
        ...empty.flatMap((column) => required(column)),
        { sql: rule.index.replace(' INDEX ', ' INDEX CONCURRENTLY ').replace(' ON public.', ' ON '), why: WHY.unique },
        brief(`alter table ${table} add constraint ${rule.quoted} ${rule.type === 'p' ? 'primary key' : 'unique'} using index ${rule.quoted}${later.toLowerCase()}`, WHY.unique),
      ]
    }
  }

  const changed = after.columns.find((column) => {
    const old = before.columns.find((other) => other.id === column.id)
    return !old || old.type !== column.type || old.required !== column.required
  })
  const old = before.columns.find((column) => column.id === changed?.id)
  if (before.file === after.file) return old && changed?.required && !old.required ? required(old) : [brief(alter + action)]

  // PostgreSQL wrote the whole table again, and nobody can use it in the meantime.
  if (!changed || changed.special || /\bcollate\b/i.test(mask(action))) throw new Error(`This writes all of ${table} again, and there is no rule to avoid it: ${start(action)}`)
  if (!key) throw new Error(`To fill a column of ${table} in steps, it needs a primary key that is one whole number.`)
  if (!old) {
    if (rule || !changed.default || /\bnextval\(/.test(changed.default)) throw new Error(`There is no rule for a new column like this: ${start(action)}`)
    const column = changed.quoted
    return [
      brief(`alter table ${table} add column ${column} ${changed.type}`, WHY.fill),
      brief(`alter table ${table} alter column ${column} set default ${changed.default}`, WHY.fill),
      { sql: steps(table, key, (step) => `update ${table} set ${column} = ${changed.default}\n    where ${step} and ${column} is null`), why: WHY.steps },
      ...(changed.required ? required(changed) : []),
    ]
  }
  if (old.used || old.default || /\busing\b/i.test(mask(action))) throw new Error(`An index, a rule, a view or a default uses ${old.quoted}. The new column would need all of that too, and there is no rule for it.`)
  const next = quote(`${old.name}_new`)
  const copy = quote(`${before.name}_copy_${old.name}`)
  return [
    { sql: `create function ${copy}() returns trigger language plpgsql as $$\nbegin\n  new.${next} := new.${old.quoted};\n  return new;\nend $$`, why: WHY.type },
    brief(`alter table ${table} add column ${next} ${changed.type}`, WHY.type),
    brief(`create trigger ${copy} before insert or update on ${table}\n  for each row execute function ${copy}()`, WHY.type),
    { sql: steps(table, key, (step) => `update ${table} set ${next} = ${old.quoted}\n    where ${step}`), why: WHY.steps },
    ...(old.required ? required(old, next) : []),
    brief(`drop trigger ${copy} on ${table}`, WHY.type),
    brief(`alter table ${table} drop column ${old.quoted}`, WHY.type),
    brief(`alter table ${table} rename column ${next} to ${old.quoted}`, WHY.type),
    { sql: `drop function ${copy}()` },
  ]
}

/** Whatever is brief and next to each other happens at once, so nobody sees it half done. */
function write(pieces: Piece[]): string {
  const parts: string[] = []
  for (let i = 0; i < pieces.length; i++) {
    if (!pieces[i].brief) {
      parts.push(`${pieces[i].sql};`)
      continue
    }
    const together = [pieces[i].sql]
    while (pieces[i + 1]?.brief) together.push(pieces[++i].sql)
    const body = together.map((sql) => `      ${sql.replaceAll('\n', '\n      ')};`).join('\n')
    const tag = body.includes('$$') ? '$patiently$' : '$$'
    parts.push(`do ${tag}
begin
  for attempt in 1..200 loop
    begin
      set local lock_timeout = '100ms';
${body}
      return;
    exception when lock_not_available then
      perform pg_sleep(0.3);
    end;
  end loop;
  raise exception 'Could not get the lock';
end ${tag};`)
  }
  return parts.join('\n\n')
}

const steps = (table: string, key: string, change: (step: string) => string) => {
  const body = change(`${key} > _from and ${key} <= _to`)
  const tag = body.includes('$$') ? '$steps$' : '$$'
  return `do ${tag}
declare
  _from bigint := (select min(${key}) - 1 from ${table});
  _to bigint;
  _end bigint := (select max(${key}) from ${table});
begin
  loop
    select max(${key}) into _to from (
      select ${key} from ${table} where ${key} > _from and ${key} <= _end order by ${key} limit ${STEP}
    ) step;
    exit when _to is null;
    ${body};
    commit;
    _from := _to;
  end loop;
end ${tag}`
}

const start = (sql: string) => (sql.length > 60 ? `${sql.slice(0, 60)}…` : sql)
const quote = (name: string) => (/^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name.replaceAll('"', '""')}"`)

/** The same length, with everything in texts, names in quotes and brackets blotted out. */
function mask(sql: string): string {
  let depth = 0
  return sql.replace(new RegExp(`${PART.source}|[\\s\\S]`, 'gi'), (part) => {
    if (part === ')') depth--
    const seen = part.length > 1 || depth > 0 ? '_'.repeat(part.length) : part
    if (part === '(') depth++
    return seen
  })
}

function commas(sql: string): string[] {
  const flat = mask(sql)
  const ends = [...flat.matchAll(/,/g)].map(({ index }) => index)
  return [...ends, sql.length].map((end, i) => sql.slice(i ? ends[i - 1] + 1 : 0, end).trim())
}

const oid = async (db: PGlite, table: string) => (await db.query<{ id: number }>('select $1::regclass::oid::int as id', [table])).rows[0].id

type Column = { id: number; name: string; quoted: string; type: string; required: boolean; default: string | null; /** Identity or generated. */ special: boolean; /** By an index, a rule, a view or another column. */ used: boolean }
type Rule = { name: string; quoted: string; type: string; text: string; columns: number[]; index: string }
type Table = { table: string; name: string; /** Changes when the whole table is written again. */ file: number; count: number; /** The primary key, if it is one whole number. */ key: string | null; columns: Column[]; rules: Rule[] }

async function look(db: PGlite, id: number): Promise<Table> {
  const { rows: [found] } = await db.query<Table>(`
    select c.oid::regclass::text as table, c.relname as name, pg_relation_filenode(c.oid)::int as file,
      (select quote_ident(a.attname) from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
        where i.indrelid = c.oid and i.indisprimary and i.indnkeyatts = 1 and a.atttypid in ('int2'::regtype, 'int4'::regtype, 'int8'::regtype)) as key,
      (select json_agg(json_build_object('id', a.attnum, 'name', a.attname, 'quoted', quote_ident(a.attname), 'type', format_type(a.atttypid, a.atttypmod),
          'required', a.attnotnull, 'default', pg_get_expr(d.adbin, d.adrelid), 'special', a.attidentity <> '' or a.attgenerated <> '',
          'used', exists (select from pg_depend u left join pg_constraint r on u.classid = 'pg_constraint'::regclass and r.oid = u.objid
            where u.refclassid = 'pg_class'::regclass and u.refobjid = c.oid and u.refobjsubid = a.attnum
              and u.objid is distinct from d.oid and r.contype is distinct from 'n')) order by a.attnum)
        from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns,
      (select coalesce(json_agg(json_build_object('name', r.conname, 'quoted', quote_ident(r.conname), 'type', r.contype, 'text', pg_get_constraintdef(r.oid),
          'columns', r.conkey, 'index', pg_get_indexdef(nullif(r.conindid, 0)))), '[]')
        from pg_constraint r where r.conrelid = c.oid and r.contype <> 'n') as rules
    from pg_class c where c.oid = $1`, [id])
  const { rows: [{ count }] } = await db.query<{ count: number }>(`select count(*)::int as count from ${found.table}`)
  return { ...found, count }
}

/** The same as in Schema.java, which does this for real rehearsals. A test compares the two. */
export const DESCRIBE = `
with mine as (select oid from pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema')
select 'column ' || c.oid::regclass || '.' || quote_ident(a.attname) || ' ' || format_type(a.atttypid, a.atttypmod)
    || case when a.attnotnull then ' not null' else '' end
    || case when a.attidentity <> '' then ' identity' when a.attgenerated <> '' then ' generated' else '' end
    || coalesce(' default ' || pg_get_expr(d.adbin, d.adrelid), '')
  from pg_class c join pg_attribute a on a.attrelid = c.oid
  left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
  where c.relnamespace in (table mine) and c.relkind in ('r', 'p', 'f', 'v', 'm') and a.attnum > 0 and not a.attisdropped
union all
select 'view ' || oid::regclass || ' ' || pg_get_viewdef(oid)
  from pg_class where relnamespace in (table mine) and relkind in ('v', 'm')
union all
select 'sequence ' || oid::regclass from pg_class where relnamespace in (table mine) and relkind = 'S'
union all
select pg_get_indexdef(i.indexrelid) || case when i.indisvalid then '' else ' (invalid)' end
  from pg_index i join pg_class c on c.oid = i.indexrelid where c.relnamespace in (table mine)
union all
select 'constraint ' || quote_ident(conname) || ' on ' || conrelid::regclass || ' ' || pg_get_constraintdef(oid)
  from pg_constraint
  where connamespace in (table mine) and conrelid <> 0 and (contype <> 'n' or not convalidated)
union all
select pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid = t.tgrelid
  where c.relnamespace in (table mine) and not t.tgisinternal
union all
select 'function ' || oid::regprocedure from pg_proc where pronamespace in (table mine)
union all
select 'enum ' || enumtypid::regtype || ' ' || string_agg(enumlabel, ', ' order by enumsortorder)
  from pg_enum group by enumtypid`

async function describe(db: Pick<PGlite, 'query'>): Promise<Outcome> {
  const lines = async (sql: string) => (await db.query<string[]>(sql, [], { rowMode: 'array' })).rows.map(([line]) => line).sort()
  const tables = await lines(`select c.oid::regclass::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'`)
  const data: string[] = []
  for (const table of tables) {
    data.push(...(await lines(`select 'data in ' || $q$${table}$q$ || ': ' || count(*) || ' rows, checksum ' || coalesce(sum(hashtextextended(to_jsonb(t)::text, 0)), 0) from ${table} t`)))
  }
  return { schema: await lines(DESCRIBE), data }
}
