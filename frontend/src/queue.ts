/** A simplified lock queue, as a function of time, so that it can be drawn at any moment. Seconds everywhere. */
export type Settings = { report: number; perSecond: number; timeout: boolean }

/** Requests per figure in the drawing. */
export const PER_FIGURE = 10
export const LANES = 6
/** When the change gets in line. */
export const CHANGE_AT = 1.2
const GIVES_UP_AFTER = 0.2
/** Someone waiting this long notices. The same limit as in a real rehearsal. */
const NOTICED = 0.5
const FIGURES_SERVED_PER_SECOND = 110

export function outcome({ report, perSecond, timeout }: Settings) {
  const gaveUp = timeout && report > GIVES_UP_AFTER
  const closed = gaveUp ? GIVES_UP_AFTER : report
  const opens = CHANGE_AT + closed
  const worst = Math.round(closed * perSecond)
  return {
    gaveUp,
    opens,
    /** The most requests waiting at once. */
    worst,
    stuck: Math.round(Math.max(0, closed - NOTICED) * perSecond),
    longestMs: closed * 1000,
    /** When the line is gone. New people keep joining it until then. */
    calm: opens + worst / (PER_FIGURE * FIGURES_SERVED_PER_SECOND - perSecond),
  }
}

export const waitingAt = (time: number, settings: Settings) => {
  const { opens, calm, worst } = outcome(settings)
  if (time < CHANGE_AT || time >= calm) return 0
  return Math.round(time < opens ? (time - CHANGE_AT) * settings.perSecond : worst * ((calm - time) / (calm - opens)))
}

const SPEED = 300
const GAP = 66
const SPACING = 25
const INSIDE = 0.4
/** So that people do not arrive in neat diagonals. */
const MIXED = [2, 5, 0, 4, 1, 3]

export type Figure = { id: number; lane: number; behind: number; mood: 'walking' | 'waiting' | 'stuck'; fade: number }

/** Everyone in the picture. `behind` is how far they are from the door, and below zero for those who are inside. */
export function figures(time: number, settings: Settings, width: number): Figure[] {
  const { opens } = outcome(settings)
  const every = PER_FIGURE / settings.perSecond
  const first = Math.ceil(CHANGE_AT / every) // the first one who finds the door closed
  // The change needs room at the front: everyone behind it slows down a little before it stops.
  const room = (at: number) => GAP * Math.min(1, Math.max(0, (at - CHANGE_AT + 0.8) / 0.8), Math.max(0, 1 - (at - opens) * 2))
  const back = room(time) + (waitingAt(time, settings) / PER_FIGURE / LANES) * SPACING
  const slot = (place: number, at: number) => Math.max(0, room(at) + (Math.floor(place / LANES) - (Math.max(0, at - opens) * FIGURES_SERVED_PER_SECOND) / LANES) * SPACING)
  const shown: Figure[] = []
  for (let id = Math.floor((time - INSIDE) / every) - Math.ceil((opens - CHANGE_AT) / every); id * every < time + width / SPEED; id++) {
    const arrives = id * every
    const place = id - first
    const leaves = place >= 0 ? Math.max(arrives, opens + place / FIGURES_SERVED_PER_SECOND) : arrives
    const lane = MIXED[((id % LANES) + LANES) % LANES]
    const waits = leaves > arrives
    if (time >= leaves) {
      const inside = (time - leaves) / INSIDE
      const from = waits ? slot(place, leaves) : 0
      if (inside < 1) shown.push({ id, lane, behind: from - inside * (70 + from), mood: leaves - arrives >= NOTICED ? 'stuck' : 'walking', fade: 1 - inside })
      continue
    }
    const line = waits ? slot(place, time) : 0
    const behind = Math.max((place >= 0 ? back : 0) + (arrives - time) * SPEED, line)
    if (behind > width) continue
    shown.push({ id, lane, behind, mood: time < arrives ? 'walking' : time - arrives < NOTICED ? 'waiting' : 'stuck', fade: 1 })
  }
  return shown
}
