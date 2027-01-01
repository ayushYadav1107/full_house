import { CONFLICTS, MODES } from './forecast.ts'

const [READ, WRITE] = [MODES.indexOf('AccessShareLock'), MODES.indexOf('RowExclusiveLock')]

export type Change = {
  name: string
  sql: string
  /** The strongest lock it takes on the table. A test asks PostgreSQL. */
  lock: string
  /** Changes rows, and keeps those to itself until it is done. */
  rows?: boolean
  /** How long the lock is kept. */
  until: string
  brief?: boolean
  why: string
  /** The name of a change that does the same, or the rest of it, without stopping anyone. */
  instead?: string
}

/** For the page that explains how it works. */
export const changes: Change[] = [
  {
    name: 'Add a column', sql: 'alter table orders add column note text;', lock: 'AccessExclusiveLock', until: 'A few milliseconds', brief: true,
    why: 'It only writes down that there is a new column. But it needs the table to itself for that, so if a slow query is reading, it waits, and everyone else waits behind it.',
  },
  {
    name: 'Change the type of a column', sql: 'alter table orders alter column tax_rate type numeric(6,4);', lock: 'AccessExclusiveLock', until: 'Until every row is written again',
    why: 'PostgreSQL writes the whole table again. In the meantime, nobody can even read it. The diagram below shows a way around that.',
  },
  {
    name: 'Add an index', sql: 'create index on orders (customer_id);', lock: 'ShareLock', until: 'Until the index is built',
    why: 'Reading goes on, so a quick look at the site tells you that all is well. But nobody can place an order.', instead: 'Add an index concurrently',
  },
  {
    name: 'Add an index concurrently', sql: 'create index concurrently on orders (customer_id);', lock: 'ShareUpdateExclusiveLock', until: 'Until the index is built',
    why: 'It goes through the table twice and takes longer, but nobody notices. It cannot run inside a transaction, which many migration tools open by themselves.',
  },
  {
    name: 'Add a rule', sql: 'alter table orders add constraint positive check (tax_rate >= 0);', lock: 'AccessExclusiveLock', until: 'Until every row is checked',
    why: 'It reads all rows to see whether they follow the rule, and keeps everyone out while it does. Add “not valid” to skip that, and check the rows afterwards.', instead: 'Check a rule afterwards',
  },
  {
    name: 'Check a rule afterwards', sql: 'alter table orders validate constraint positive;', lock: 'ShareUpdateExclusiveLock', until: 'Until every row is checked',
    why: 'The same work as before, but this time everyone else keeps going.',
  },
  {
    name: 'Update every row', sql: 'update orders set tax_rate = 19;', lock: 'RowExclusiveLock', rows: true, until: 'Until the last row is done',
    why: 'The table stays open, but every row that it has changed is locked until the whole update is done. Whoever wants to change one of those waits. In steps of 5,000 rows, nobody waits long.',
  },
]

const meets = ({ lock }: Change, other: number) => CONFLICTS[MODES.indexOf(lock)].includes(other)
export const stopsReading = (change: Change) => meets(change, READ)
export const stopsWriting = (change: Change) => meets(change, WRITE) || Boolean(change.rows)
/** As in the manual of PostgreSQL: ACCESS EXCLUSIVE. */
export const nameOf = ({ lock }: Change) => lock.replace(/Lock$/, '').replace(/(?!^)[A-Z]/g, ' $&').toUpperCase()
