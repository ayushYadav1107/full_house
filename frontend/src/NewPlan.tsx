import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { add, recorded, recordingOf, SOURCE, type Plan } from './api.ts'
import { examples } from './examples.ts'
import { day } from './format.ts'
import { SqlEditor } from './Sql.tsx'

export default function NewPlan({ initial, onAdded }: { initial: Plan; onAdded: (id: string) => void }) {
  const [plan, setPlan] = useState(initial)
  const queries = useQueryClient()
  const save = useMutation({
    mutationFn: add,
    onSuccess: ({ id }) => {
      queries.invalidateQueries({ queryKey: ['newest'] })
      onAdded(id)
    },
  })
  const recording = recorded ? recordingOf(plan) : undefined
  const set = (change: Partial<Plan>) => setPlan({ ...plan, ...change })
  const number = (key: 'rows' | 'requestsPerSecond' | 'slowSeconds', label: string, min: number, max: number) => (
    <label className="block text-sm font-semibold">
      {label}
      <input type="number" required min={min} max={max} className="field text-base"
        value={Number.isNaN(plan[key]) ? '' : plan[key]} onChange={(e) => set({ [key]: e.target.valueAsNumber })} />
    </label>
  )

  return (
    <div className="page py-10 sm:py-14">
      <h1 className="sm:text-5xl">What do you want to change?</h1>
      <fieldset className="mt-8">
        <legend className="text-sm text-muted">{recorded ? 'Pick an example to see what happened' : 'Start from an example, or write your own below'}</legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {examples.map((example) => (
            <button key={example.name} type="button" aria-pressed={example.name === plan.name} onClick={() => setPlan(example)}
              className="button-quiet aria-pressed:border-action aria-pressed:bg-action aria-pressed:text-on-action">
              {example.name}
            </button>
          ))}
        </div>
      </fieldset>
      {recording && <button type="button" className="button-main mt-6 lg:hidden" onClick={() => onAdded(recording.id)}>Watch the recorded run</button>}

      <form
        className="mt-10 grid items-start gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_17rem]"
        onSubmit={(event) => {
          event.preventDefault()
          if (recording) onAdded(recording.id)
          else if (!recorded) save.mutate(plan)
        }}
      >
        <div className="space-y-6">
          <SqlEditor id="migration" label="The change" hint="The migration you are about to run." lines={3} value={plan.migration} onChange={(migration) => set({ migration })} />
          <SqlEditor id="setup" label="Your tables" hint=":rows becomes the number of rows you choose." lines={6} value={plan.setup} onChange={(setup) => set({ setup })} />
          <SqlEditor id="requests" label="What your app normally does" hint="Sent in turn, over and over. :id becomes a random row." value={plan.requests} onChange={(requests) => set({ requests })} />
          <SqlEditor id="slowQuery" label="A slow query that is already running" hint="Optional. This is what turns harmless changes into outages." required={false} value={plan.slowQuery} onChange={(slowQuery) => set({ slowQuery })} />
        </div>
        <div className="space-y-5 lg:sticky lg:top-6">
          <label className="block text-sm font-semibold">
            Name
            <input required maxLength={100} className="field text-base" value={plan.name} onChange={(e) => set({ name: e.target.value })} />
          </label>
          {number('rows', 'Rows', 1, 5_000_000)}
          {number('requestsPerSecond', 'Requests per second', 10, 1000)}
          {number('slowSeconds', 'Seconds the slow query stays open', 0, 30)}
          <label className="flex items-start gap-2.5 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-action" checked={plan.inTransaction} onChange={(e) => set({ inTransaction: e.target.checked })} />
            <span><span className="font-semibold">Run in one transaction</span><br /><span className="text-muted">Turn off for CREATE INDEX CONCURRENTLY.</span></span>
          </label>
          {save.error && <p role="alert" className="font-medium text-bad">{save.error.message}</p>}
          <button className="button-main w-full" disabled={save.isPending || (recorded && !recording)}>
            {recorded ? 'Watch the recorded run' : save.isPending ? 'Sending…' : 'Rehearse this change'}
          </button>
          <p className="text-sm text-muted" aria-live="polite">
            {!recorded ? (
              'Runs in a new database that is deleted afterwards. Your own is never touched.'
            ) : recording ? (
              `Recorded ${day(recording.createdAt)} with exactly these settings.`
            ) : (
              <>You changed this example, and there is no recording of that. <a href={`${SOURCE}#run-it`} className="text-ink underline underline-offset-4">Run it on your computer</a> to find out.</>
            )}
          </p>
        </div>
      </form>
    </div>
  )
}
