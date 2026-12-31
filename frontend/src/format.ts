export const duration = (ms: number) =>
  ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 9950 ? 1 : 0)} s`

export const count = (value: number) => value.toLocaleString('en')

/** Round values from 0 up to and including the first one that is not below max, in at most `steps` steps. */
export function ticks(max: number, steps = 5): number[] {
  const rough = Math.max(max, 1) / steps
  const size = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((n) => n * size).find((n) => n >= rough)!
  return Array.from({ length: Math.ceil(Math.max(max, 1) / step) + 1 }, (_, i) => i * step)
}

export const day = (date: string) => `on ${new Date(date).toLocaleDateString('en', { dateStyle: 'long' })}`

const UNITS = [['day', 86_400_000], ['hour', 3_600_000], ['minute', 60_000]] as const
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

export function ago(date: string, now = Date.now()): string {
  const ms = now - Date.parse(date)
  const [unit, size] = UNITS.find(([, size]) => ms >= size) ?? []
  return unit ? relative.format(-Math.floor(ms / size!), unit) : 'just now'
}
