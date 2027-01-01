import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { SOURCE } from './api.ts'
import { changes, nameOf, stopsReading, stopsWriting } from './locks.ts'
import { Sql } from './Sql.tsx'
import Sticker from './Sticker.tsx'
import SystemMap from './SystemMap.tsx'
import { Icon } from './verdicts.tsx'

/** Three diagrams to play with. The README links here, because a page on GitHub cannot do this. */
export default function HowItWorks() {
  useEffect(() => {
    document.title = 'How it works · Full House'
    return () => {
      document.title = 'Full House'
    }
  }, [])

  return (
    <>
      <section className="scheme-dark -mt-px bg-paper pt-8 pb-14 text-ink sm:pt-14">
        <div className="page">
          <div className="grid items-end gap-x-14 gap-y-6 lg:grid-cols-[1fr_25rem]">
            <div className="relative">
              <h1>See how it works.</h1>
              <Sticker name="ticket" turn={-8} floats className="absolute right-0 -top-16 max-lg:hidden" />
            </div>
            <p className="text-lg text-pretty text-muted">
              Most tests run in an empty house: a tiny table, and nobody using it. This is what it takes to rehearse in front of a full one.
            </p>
          </div>
          <SystemMap />
        </div>
      </section>
      <div className="page">
        <WhoWaits />
        <SafeChange />
        <section className="mt-16 grid gap-x-14 gap-y-5 border-t border-rule py-14 md:grid-cols-2">
          <div>
            <h2 className="text-2xl font-bold">Stop a site yourself</h2>
            <p className="mt-2 max-w-[52ch] text-pretty text-muted">The home page has one more: make a report slower, and watch the line behind your change grow.</p>
            <a href="#" className="button-quiet mt-4">Go to the home page</a>
          </div>
          <div>
            <h2 className="text-2xl font-bold">All the details</h2>
            <p className="mt-2 max-w-[52ch] text-pretty text-muted">What is measured, how the verdict is decided, and the choices behind it.</p>
            <a href={`${SOURCE}/blob/main/docs/how-it-works.md`} className="button-quiet mt-4">Read it on GitHub</a>
          </div>
        </section>
      </div>
    </>
  )
}

export type Scene = { title: string; text: string }

/** What happens now, with a button for every step. The picture that belongs to it is up to the caller. */
export function Story({ scenes, at, onStep, label }: { scenes: Scene[]; at: number; onStep: (at: number) => void; label: string }) {
  const last = at === scenes.length - 1
  return (
    <div>
      <ol className="flex gap-1.5" aria-label={label}>
        {scenes.map(({ title }, i) => (
          <li key={title} className="min-w-0 flex-1">
            <button type="button" aria-current={i === at ? 'step' : undefined} onClick={() => onStep(i)} className="group/step block w-full pb-1 text-left">
              <span className={`block h-1.5 rounded-full transition-colors duration-300 ${i <= at ? 'bg-flow' : 'bg-rule group-hover/step:bg-edge'}`} />
              <span className={`mt-2 block text-sm leading-tight text-pretty transition-colors max-lg:sr-only ${i === at ? 'font-semibold' : 'text-muted group-hover/step:text-ink'}`}>{title}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="mt-5 flex flex-wrap items-start justify-between gap-x-10 gap-y-5">
        <div aria-live="polite" className="min-h-26 max-w-[62ch] flex-1 basis-72 max-sm:min-h-40">
          <p className="text-xl font-bold"><span className="mr-2 text-flow tabular-nums">{at + 1}</span>{scenes[at].title}</p>
          <p className="mt-1.5 text-pretty text-muted">{scenes[at].text}</p>
        </div>
        <div className="flex gap-3">
          <button type="button" className="button-quiet px-4 py-2.5 disabled:opacity-40" disabled={at === 0} onClick={() => onStep(at - 1)}>Back</button>
          <button type="button" className="button-main min-w-32" onClick={() => onStep(last ? 0 : at + 1)}>{last ? 'Start again' : 'Next'}</button>
        </div>
      </div>
    </div>
  )
}

function WhoWaits() {
  const [name, setName] = useState(changes[0].name)
  const change = changes.find((one) => one.name === name)!
  const [reading, writing] = [stopsReading(change), stopsWriting(change)]
  return (
    <section className="pt-16" aria-labelledby="waits">
      <h2 id="waits" className="text-3xl font-bold sm:text-4xl">Who has to wait?</h2>
      <p className="mt-3 max-w-[62ch] text-lg text-pretty text-muted">
        Every change locks the table in its own way. Some stop everyone, some stop only those who want to write, and some stop nobody. Pick one.
      </p>
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] items-start gap-x-8 gap-y-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div role="group" aria-label="The change" className="grid gap-1.5 sm:max-lg:grid-cols-2">
          {changes.map((one) => (
            <button key={one.name} type="button" aria-pressed={one.name === name} onClick={() => setName(one.name)}
              className="flex items-center justify-between gap-3 rounded-lg border border-transparent px-3.5 py-2.5 text-left font-medium transition-colors hover:bg-ink/5 aria-pressed:border-edge aria-pressed:bg-raised">
              {one.name}
              <span className="flex gap-1" aria-hidden>
                {[stopsReading(one), stopsWriting(one)].map((stops, i) => <span key={i} className={`size-2.5 rounded-full ${stops ? 'bg-stuck' : 'bg-flow'}`} />)}
              </span>
            </button>
          ))}
        </div>
        <div className="scheme-dark -mx-5 border-rule bg-paper p-5 text-ink sm:mx-0 sm:rounded-2xl sm:border sm:p-8">
          <pre className="font-mono text-sm leading-6 whitespace-pre-wrap"><Sql text={change.sql} /></pre>
          <div key={name} className="mt-6 grid gap-3">
            <Lane who="Reading" example="Show me my order" stops={reading} />
            <Lane who="Writing" example={change.rows ? 'Change a row it has touched' : 'Place an order'} stops={writing} />
          </div>
          <dl className="mt-7 grid gap-x-10 gap-y-4 border-t border-rule pt-6 sm:grid-cols-2" aria-live="polite">
            <div><dt className="text-sm text-muted">PostgreSQL calls this lock</dt><dd className="mt-0.5 font-mono font-bold">{nameOf(change)}</dd></div>
            <div><dt className="text-sm text-muted">It is kept</dt><dd className="mt-0.5 font-semibold">{change.until}</dd></div>
            <div className="sm:col-span-2">
              <dt className="sr-only">Why</dt>
              <dd className="max-w-[66ch] text-pretty">{change.why}</dd>
            </div>
          </dl>
          {change.instead && <button type="button" className="button-quiet mt-5" onClick={() => setName(change.instead!)}>Better: {change.instead.toLowerCase()}</button>}
        </div>
      </div>
      <p className="mt-4 text-sm text-pretty text-muted">The two dots are for reading and writing. A test asks PostgreSQL 18 whether these are really the locks it takes.</p>
    </section>
  )
}

const REQUESTS = 14

/** Requests on their way to the table. They get through, or pile up in front of it. */
function Lane({ who, example, stops }: { who: string; example: string; stops: boolean }) {
  return (
    <div className="grid items-center gap-x-5 gap-y-2 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <p className="leading-tight">
        <span className="font-semibold">{who}</span>
        <span className="block text-sm text-muted">{example}</span>
      </p>
      <div className="flex items-center gap-3">
        <div className="relative h-14 flex-1 overflow-hidden rounded-lg border border-rule bg-raised" aria-hidden>
          {Array.from({ length: REQUESTS }, (_, i) => (
            <span key={i} className={`absolute top-1/2 -mt-1.5 size-3 rounded-full ${stops ? 'queues bg-stuck' : 'passes bg-flow'}`} style={{ '--i': i } as CSSProperties} />
          ))}
          {stops && <span className="absolute inset-y-0 right-14 w-2.5 bg-[repeating-linear-gradient(135deg,var(--color-stuck)_0_7px,#fff7e6_7px_14px)]" />}
          <span className="absolute inset-y-2 right-2 grid w-10 grid-rows-4 gap-1 rounded-sm">{[0, 1, 2, 3].map((i) => <span key={i} className="rounded-xs bg-edge/70" />)}</span>
        </div>
        <p className={`flex w-24 items-center gap-1.5 text-sm font-semibold ${stops ? 'text-bad' : 'text-good'}`}><Icon name={stops ? 'bad' : 'good'} />{stops ? 'Waits' : 'Goes on'}</p>
      </div>
    </div>
  )
}

const SAFE: (Scene & { sql: string; closed: string })[] = [
  {
    title: 'The problem', closed: 'The direct way: until all rows are written again',
    text: 'The tax rate needs more decimals. Done directly, PostgreSQL writes all rows again and keeps everyone out until it is done. So we do it in parts that each take a moment.',
    sql: 'alter table orders\n  alter column tax_rate type numeric(6,4);',
  },
  {
    title: 'Add an empty column', closed: 'A few milliseconds',
    text: 'A second column with the new type, next to the old one. It is empty, so there is nothing to write.',
    sql: 'alter table orders\n  add column tax_rate_new numeric(6,4);',
  },
  {
    title: 'Copy what is new', closed: 'A few milliseconds, together with step 2',
    text: 'The app does not know the new column. A trigger fills it in whenever somebody adds or changes a row, so nothing that happens from now on gets lost.',
    sql: 'create trigger orders_copy_tax_rate\n  before insert or update on orders\n  for each row execute function orders_copy_tax_rate();',
  },
  {
    title: 'Fill in the old rows', closed: 'Never. At most 5,000 rows are busy at once',
    text: 'In small steps. After each one the rows are free again, so nobody waits longer than one step. This is the long part, but nobody notices.',
    sql: 'update orders set tax_rate_new = tax_rate\n  where id > _from and id <= _to; -- 5,000 rows\ncommit; -- and on to the next',
  },
  {
    title: 'Swap the two', closed: 'A few milliseconds',
    text: 'All at once: the trigger goes, the old column goes, and the new one gets its name. The app never sees anything in between.',
    sql: 'drop trigger orders_copy_tax_rate on orders;\nalter table orders drop column tax_rate;\nalter table orders rename column tax_rate_new to tax_rate;',
  },
  {
    title: 'The result', closed: 'Only for moments',
    text: 'I measured both ways twice, with a million rows. The direct way took about a second, and 47 and 130 requests were stuck. This one took about six seconds, and nobody was stuck.',
    sql: '-- The website writes these steps for you:\n-- choose “Try your own SQL”.',
  },
]
const RATES = ['18.00', '18.00', '5.50', '18.00', '0.00', '18.00', '5.50', '18.00']
/** The row that somebody changes while all of this is going on. */
const TOUCHED = 5

function SafeChange() {
  const [at, setAt] = useState(0)
  const [added, trigger, filled, swapped] = [at >= 1, at >= 2, at >= 3, at >= 4]
  const cell = 'flex h-8 items-center rounded-sm px-2.5 transition-all duration-500'
  return (
    <section className="pt-20" aria-labelledby="safe">
      <h2 id="safe" className="text-3xl font-bold sm:text-4xl">Change a table without closing it</h2>
      <p className="mt-3 max-w-[62ch] text-lg text-pretty text-muted">
        The worst kind of change is one that writes the whole table again. This is how it can be done while everyone keeps working.
      </p>
      <div className="scheme-dark -mx-5 mt-8 border-rule bg-paper p-5 text-ink sm:mx-0 sm:rounded-2xl sm:border sm:p-8">
        <Story scenes={SAFE} at={at} onStep={setAt} label="Steps of the change" />
        <div className="mt-8 grid grid-cols-[minmax(0,1fr)] items-center gap-x-12 gap-y-7 border-t border-rule pt-7 lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)]">
          <div aria-hidden className="font-mono text-sm">
            <p className="mb-2 font-bold">orders</p>
            {['', ...RATES].map((rate, row) => {
              const touched = row === TOUCHED + 1 && trigger && !swapped
              const full = swapped || filled || touched
              return (
                <div key={row} className={`flex gap-1.5 ${row ? 'mt-1.5' : 'text-muted'}`}>
                  <span className={`${cell} w-14 ${row ? 'bg-raised' : ''}`}>{row ? row : 'id'}</span>
                  <span className={`${cell} justify-end overflow-hidden ${row ? 'bg-raised' : ''} ${swapped ? 'w-0 px-0 opacity-0' : 'w-28'} ${touched && !filled ? 'outline-2 outline-warn' : ''}`}>{row ? rate : 'tax_rate'}</span>
                  <span style={{ transitionDelay: at === 3 && row && row !== TOUCHED + 1 ? `${Math.floor((row - 1) / 2) * 450}ms` : undefined }}
                    className={`${cell} justify-end overflow-hidden whitespace-nowrap ${added ? 'w-36' : 'w-0 px-0 opacity-0'} ${!row ? '' : full ? 'bg-flow font-bold text-paper' : 'border border-dashed border-edge text-transparent'} ${touched && !filled ? 'outline-2 outline-warn' : ''}`}>
                    {row ? `${rate}00` : swapped ? 'tax_rate' : 'tax_rate_new'}
                  </span>
                </div>
              )
            })}
            <p className={`mt-3 font-sans text-sm text-warn transition-opacity duration-500 ${trigger && !filled ? '' : 'opacity-0'}`}>Somebody changes row {TOUCHED + 1} right now. Both columns get it.</p>
          </div>
          <div>
            <p className="text-sm text-muted">The table is closed</p>
            <p className={`text-lg font-semibold ${at ? 'text-good' : 'text-bad'}`}>{SAFE[at].closed}</p>
            <pre className="mt-5 min-h-28 overflow-x-auto rounded-lg border border-rule bg-raised p-4 font-mono text-sm leading-6" tabIndex={0} aria-label="The SQL of this step"><Sql text={SAFE[at].sql} /></pre>
          </div>
        </div>
      </div>
    </section>
  )
}

/** Scrolls a wide picture on a narrow screen, so that what matters now is in view. */
export function Wide({ focus, children }: { /** The middle of it, from 0 to 1. */ focus: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const { scrollWidth, clientWidth } = box.current!
    box.current!.scrollTo({ left: scrollWidth * focus - clientWidth / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }, [focus])
  return <div ref={box} className="overflow-x-auto">{children}</div>
}
