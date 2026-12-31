import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { recorded, SOURCE, type Plan } from './api.ts'
import { examples } from './examples.ts'
import Home from './Home.tsx'
import NewPlan from './NewPlan.tsx'
import Result from './Result.tsx'
import Upgrades from './Upgrades.tsx'

const onHashChange = (listener: () => void) => {
  addEventListener('hashchange', listener)
  return () => removeEventListener('hashchange', listener)
}

/** Four pages: the home page, #new, #upgrades, and #<id> for one rehearsal. Results can be bookmarked and Back works. */
export default function App() {
  const page = useSyncExternalStore(onHashChange, () => location.hash.slice(1))
  const [draft, setDraft] = useState<Plan>(examples[0])
  const main = useRef<HTMLElement>(null)
  const last = useRef(page)
  useEffect(() => {
    if (last.current === page) return
    last.current = page
    scrollTo(0, 0)
    main.current?.focus({ preventScroll: true }) // so keyboards and screen readers start at the new page
  }, [page])

  return (
    <>
      {recorded && (
        <p className="scheme-dark border-b border-rule bg-raised px-5 py-2.5 text-center text-sm text-pretty text-ink">
          You are watching recordings of real runs. To test your own change,{' '}
          <a href={`${SOURCE}#run-it`} className="font-medium underline underline-offset-4">run it on your computer</a>.
        </p>
      )}
      <header className={['', 'upgrades'].includes(page) ? 'scheme-dark bg-paper text-ink' : 'border-b border-rule'}>
        <div className="page flex items-center justify-between gap-4 py-4">
          <a href="#" className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
            <svg viewBox="0 0 24 24" aria-hidden className="size-6">
              <path d="M2 5h4M4 10h16M7 15h13M10 20h10" className="fill-none stroke-stuck stroke-3" />
              <path d="M2 5h4" className="stroke-flow stroke-3" />
            </svg>
            Migration Rehearsal
          </a>
          <nav className="flex items-center gap-4 text-sm font-medium">
            <a href="#upgrades" aria-current={page === 'upgrades' ? 'page' : undefined} className="underline-offset-4 hover:underline aria-[current]:underline max-sm:hidden">Real upgrades</a>
            {recorded && <a href={SOURCE} className="underline-offset-4 hover:underline max-sm:hidden">GitHub</a>}
            {page !== 'new' && <a href="#new" className="button-quiet">{recorded ? 'Examples' : 'New rehearsal'}</a>}
          </nav>
        </div>
      </header>
      <main ref={main} tabIndex={-1}>
        {page === '' ? (
          <Home />
        ) : page === 'new' ? (
          <NewPlan initial={draft} onAdded={(id) => { location.hash = id }} />
        ) : page === 'upgrades' ? (
          <Upgrades />
        ) : (
          <Result key={page} id={page} onEdit={(plan) => { setDraft(plan); location.hash = 'new' }} />
        )}
      </main>
    </>
  )
}
