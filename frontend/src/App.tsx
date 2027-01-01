import { startTransition, useEffect, useLayoutEffect, useRef, useState, ViewTransition } from 'react'
import { recorded, SOURCE, type Plan } from './api.ts'
import { examples } from './examples.ts'
import ForecastPage from './ForecastPage.tsx'
import Home from './Home.tsx'
import HowItWorks from './HowItWorks.tsx'
import NewPlan from './NewPlan.tsx'
import Result from './Result.tsx'
import Sticker from './Sticker.tsx'
import Upgrades from './Upgrades.tsx'

const address = () => location.hash.slice(1)
const saved = (name: string): Plan => JSON.parse(sessionStorage.getItem(name) ?? 'null') ?? examples[0]

/** Six pages: the home page, #new, #forecast, #upgrades, #how-it-works, and #<id> for one rehearsal. Results can be bookmarked and Back works. */
export default function App() {
  const [page, setPage] = useState(address)
  useEffect(() => {
    const follow = () => startTransition(() => setPage(address())) // a transition, so that ViewTransition animates it
    addEventListener('hashchange', follow)
    return () => removeEventListener('hashchange', follow)
  }, [])
  const [draft, setDraft] = useState(() => saved('draft')) // in the form
  const [tried, setTried] = useState(() => saved('tried')) // on the page with the forecast, so that Back finds it again
  const go = (page: string, plan: Plan) => {
    setDraft(plan)
    sessionStorage.setItem('draft', JSON.stringify(plan)) // so that reloading does not lose what somebody wrote
    if (page === 'forecast') {
      setTried(plan)
      sessionStorage.setItem('tried', JSON.stringify(plan))
    }
    location.hash = page
  }
  const main = useRef<HTMLElement>(null)
  const last = useRef(page)
  useLayoutEffect(() => {
    if (last.current === page) return
    last.current = page
    scrollTo(0, 0)
    main.current?.focus({ preventScroll: true }) // so keyboards and screen readers start at the new page
  }, [page])

  return (
    <>
      {recorded && (
        <p className="scheme-dark border-b border-rule bg-raised px-5 py-2.5 text-center text-sm text-pretty text-ink">
          These are recordings of real runs. You can also{' '}
          <a href="#new" className="font-medium underline underline-offset-4">try your own SQL</a>: you get a forecast, and a safer version if it needs one.
        </p>
      )}
      <header className={['', 'upgrades', 'how-it-works'].includes(page) ? 'scheme-dark bg-paper text-ink' : 'border-b border-rule'}>
        <div className="page flex items-center justify-between gap-4 py-4">
          <a href="#" className="logo flex items-center gap-2.5 text-lg font-bold tracking-tight">
            <svg viewBox="0 0 24 24" aria-hidden className="size-6">
              <path d="M2 5h4M4 10h16M7 15h13M10 20h10" className="fill-none stroke-stuck stroke-3" />
              <path d="M2 5h4" className="stroke-flow stroke-3" />
            </svg>
            Full House
          </a>
          <nav className="flex items-center gap-4 text-sm font-medium">
            <a href="#how-it-works" aria-current={page === 'how-it-works' ? 'page' : undefined} className="underline-offset-4 hover:underline aria-[current]:underline max-sm:hidden">How it works</a>
            <a href="#upgrades" aria-current={page === 'upgrades' ? 'page' : undefined} className="underline-offset-4 hover:underline aria-[current]:underline max-sm:hidden">Real upgrades</a>
            {recorded && <a href={SOURCE} className="underline-offset-4 hover:underline max-sm:hidden">GitHub</a>}
            <a href="#new" aria-current={page === 'new' ? 'page' : undefined} className="button-quiet aria-[current]:border-action">{recorded ? 'Try your SQL' : 'New rehearsal'}</a>
          </nav>
        </div>
      </header>
      <main ref={main} tabIndex={-1}>
        <ViewTransition key={page} enter="page" exit="page" default="none">
          <div>
            {page === '' ? (
              <Home />
            ) : page === 'new' ? (
              <NewPlan initial={draft} onAdded={(id) => { location.hash = id }} onForecast={(plan) => go('forecast', plan)} />
            ) : page === 'forecast' ? (
              <ForecastPage plan={tried} onEdit={(plan) => go('new', plan)} />
            ) : page === 'upgrades' ? (
              <Upgrades />
            ) : page === 'how-it-works' ? (
              <HowItWorks />
            ) : (
              <Result id={page} onEdit={(plan) => go('new', plan)} />
            )}
          </div>
        </ViewTransition>
      </main>
      <Footer />
    </>
  )
}

function Footer() {
  return (
    <footer className="scheme-dark overflow-hidden border-t border-rule bg-paper text-ink">
      <div className="page relative flex flex-wrap items-center justify-between gap-x-10 gap-y-8 py-12">
        <div>
          <p className="text-2xl font-bold tracking-tight">Break it here, not in production.</p>
          <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
            <a href={SOURCE} className="underline-offset-4 hover:underline">Source on GitHub</a>
            <a href="#how-it-works" className="underline-offset-4 hover:underline">How it works</a>
            <a href="#upgrades" className="underline-offset-4 hover:underline">Real upgrades</a>
            <a href={SOURCE.replace(/\/[^/]+$/, '')} className="underline-offset-4 hover:underline">Made by Ayush Yadav</a>
          </p>
        </div>
        <div className="flex -space-x-5">
          <Sticker name="caution" turn={-7} className="max-sm:size-20" />
          <Sticker name="works" turn={9} className="max-sm:size-20" />
          <Sticker name="timeout" turn={-5} className="max-sm:size-20" />
          <Sticker name="clock" turn={11} className="max-sm:size-20" />
        </div>
      </div>
    </footer>
  )
}
