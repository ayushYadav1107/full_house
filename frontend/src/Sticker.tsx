import { useId, type PointerEvent, type ReactNode } from 'react'
import type { Verdict } from './api.ts'

/*
 * Die-cut stickers, drawn for this project: labels an engineer would put on a laptop. Each has a silhouette, which also
 * becomes the pale edge, and the art on top. Their colours are printed: they stay the same on light and dark pages.
 */
const INK = '#0b2422'
const CREAM = '#fff7e6'
const CORAL = '#ff5a3c'
const MINT = '#8fe3c4'
const TEAL = '#1f8f7f'
const SUN = '#ffc93c'
const SKY = '#a9c8ff'

const line = { fill: 'none', stroke: INK, strokeWidth: 4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const
const word = { fontFamily: 'var(--font-sans)', fontWeight: 800, textAnchor: 'middle', style: { fontStretch: '100%', letterSpacing: '-0.02em' } } as const
const code = { fontFamily: 'var(--font-mono)', fontWeight: 700 } as const
const fit = (width: number) => ({ textLength: width, lengthAdjust: 'spacingAndGlyphs' }) as const
const star = (points: number, outer: number, inner: number) =>
  `M${Array.from({ length: points * 2 }, (_, i) => {
    const [angle, radius] = [(i * Math.PI) / points - Math.PI / 2, i % 2 ? inner : outer]
    return `${(70 + radius * Math.cos(angle)).toFixed(1)} ${(70 + radius * Math.sin(angle)).toFixed(1)}`
  }).join('L')}Z`

const OCTAGON = 'M46 12H94L128 46V94L94 128H46L12 94V46Z'
const BURST = star(12, 60, 44)
const SEAL = star(18, 59, 51)
const TICKET = 'M10 40H130V58A12 12 0 0 0 130 82V100H10V82A12 12 0 0 0 10 58Z'
const DIAMOND = 'M64 13Q70 8 76 13L127 64Q132 70 127 76L76 127Q70 132 64 127L13 76Q8 70 13 64Z'
const ROUND = 'M70 10A60 60 0 1 1 69.9 10Z'
const LOCK = 'M44 58V42A26 26 0 0 1 96 42V58H112A8 8 0 0 1 120 66V116A8 8 0 0 1 112 124H28A8 8 0 0 1 20 116V66A8 8 0 0 1 28 58Z'
const CLOCK = 'M60 10H80V22A50 50 0 1 1 60 22Z'
const LABEL = 'M8 34H132V106H8Z'
const CHIP = 'M20 44H120A12 12 0 0 1 132 56V84A12 12 0 0 1 120 96H20A12 12 0 0 1 8 84V56A12 12 0 0 1 20 44Z'

/** Words that follow the edge of the round sticker. */
function Around({ children }: { children: string }) {
  const id = useId()
  return (
    <>
      <path id={id} d="M70 118A48 48 0 1 1 70.1 118" fill="none" />
      <text {...word} fontSize={16} fill={CREAM} style={{ letterSpacing: '0.1em' }}><textPath href={`#${id}`} startOffset="50%">{children}</textPath></text>
    </>
  )
}

const ART = {
  blocked: {
    shape: OCTAGON,
    art: (
      <>
        <path d={OCTAGON} fill={CORAL} />
        <path d="M49 20H91L120 49V91L91 120H49L20 91V49Z" fill="none" stroke={CREAM} strokeWidth={3} />
        <text {...word} {...fit(92)} x={70} y={79} fontSize={25} fill={CREAM}>BLOCKED</text>
      </>
    ),
  },
  broken: {
    shape: BURST,
    art: (
      <>
        <path d={BURST} fill={SUN} />
        <text {...word} x={70} y={66} fontSize={25} fill={INK}>IT</text>
        <text {...word} x={70} y={88} fontSize={25} fill={INK}>BROKE</text>
      </>
    ),
  },
  notDone: {
    shape: TICKET,
    art: (
      <>
        <path d={TICKET} fill={SKY} />
        <path d="M34 46V94" stroke={INK} strokeWidth={2.5} strokeDasharray="4 5" />
        <text {...word} x={80} y={67} fontSize={22} fill={INK}>NOT</text>
        <text {...word} x={80} y={86} fontSize={16} fill={INK}>APPLIED</text>
      </>
    ),
  },
  slow: {
    shape: DIAMOND,
    art: (
      <>
        <path d={DIAMOND} fill={SUN} />
        <path d="M66 21Q70 17 74 21L119 66Q123 70 119 74L74 119Q70 123 66 119L21 74Q17 70 21 66Z" fill="none" stroke={INK} strokeWidth={3} />
        <text {...word} x={70} y={79} fontSize={27} fill={INK}>SLOW</text>
      </>
    ),
  },
  safe: {
    shape: SEAL,
    art: (
      <>
        <path d={SEAL} fill={MINT} />
        <circle cx={70} cy={70} r={43} fill="none" stroke={INK} strokeWidth={2.5} strokeDasharray="1 6" strokeLinecap="round" />
        <path {...line} strokeWidth={6} d="M54 52L66 62L88 38" />
        <text {...word} x={70} y={93} fontSize={24} fill={INK}>SAFE</text>
      </>
    ),
  },
  /** The strongest lock in PostgreSQL, by its own name. */
  lock: {
    shape: LOCK,
    art: (
      <>
        <path d="M44 62V42A26 26 0 0 1 96 42V62" fill="none" stroke={INK} strokeWidth={15} />
        <path d="M44 62V42A26 26 0 0 1 96 42V62" fill="none" stroke="#b9c9c5" strokeWidth={8} />
        <rect x={20} y={58} width={100} height={66} rx={8} fill={SUN} stroke={INK} strokeWidth={4} />
        <rect x={28} y={66} width={84} height={34} rx={3} fill={INK} />
        <text {...code} {...fit(72)} x={34} y={80} fontSize={12} fill={SUN}>ACCESS</text>
        <text {...code} {...fit(72)} x={34} y={94} fontSize={12} fill={SUN}>EXCLUSIVE</text>
        <path d="M30 112H110" stroke={INK} strokeWidth={5} strokeDasharray="10 6" />
      </>
    ),
  },
  clock: {
    shape: CLOCK,
    art: (
      <>
        <path d="M60 10H80V24H60Z" fill={CORAL} stroke={INK} strokeWidth={4} />
        <circle cx={70} cy={70} r={48} fill={CREAM} stroke={INK} strokeWidth={4} />
        <path d="M70 70V34A36 36 0 1 1 38 87Z" fill={CORAL} />
        <path {...line} strokeWidth={5} d="M70 70V34M70 70L38 87" />
        <circle cx={70} cy={70} r={5} fill={INK} />
      </>
    ),
  },
  /** The usual last words before an outage. */
  works: {
    shape: ROUND,
    art: (
      <>
        <circle cx={70} cy={70} r={60} fill={TEAL} />
        <Around>WORKED FINE ON MY</Around>
        <circle cx={70} cy={70} r={39} fill={CREAM} />
        <text {...word} x={70} y={72} fontSize={31} fill={INK}>40</text>
        <text {...word} x={70} y={89} fontSize={14} fill={INK}>ROWS</text>
      </>
    ),
  },
  timeout: {
    shape: CHIP,
    art: (
      <>
        <path d={CHIP} fill={SKY} />
        <text {...code} {...fit(100)} x={20} y={66} fontSize={13} fill={INK}>lock_timeout</text>
        <text {...code} {...fit(68)} x={20} y={84} fontSize={13} fill={INK}>= '200ms'</text>
      </>
    ),
  },
  ticket: {
    shape: TICKET,
    art: (
      <>
        <path d={TICKET} fill={CREAM} stroke={INK} strokeWidth={3} />
        <rect x={42} y={48} width={78} height={44} rx={3} fill={TEAL} />
        <path d="M32 46V94" stroke={INK} strokeWidth={2.5} strokeDasharray="4 5" />
        <text {...word} x={81} y={68} fontSize={14} fill={CREAM}>DRESS</text>
        <text {...word} {...fit(66)} x={81} y={84} fontSize={13} fill={CREAM}>REHEARSAL</text>
      </>
    ),
  },
  caution: {
    shape: LABEL,
    art: (
      <>
        <path d={LABEL} fill={SUN} />
        <path d="M8 34H132V46H8ZM8 94H132V106H8Z" fill={INK} />
        {[0, 1, 2, 3, 4, 5].map((i) => <path key={i} d={`M${9 + i * 21} 46l8 -12h9l-8 12ZM${9 + i * 21} 106l8 -12h9l-8 12Z`} fill={SUN} />)}
        <text {...word} {...fit(104)} x={70} y={66} fontSize={16} fill={INK}>MIGRATION</text>
        <text {...word} {...fit(104)} x={70} y={84} fontSize={16} fill={INK}>IN PROGRESS</text>
      </>
    ),
  },
} satisfies Record<string, { shape: string; art: ReactNode }>
type Name = keyof typeof ART

const VERDICT: Record<Verdict, Name> = { BLOCKS: 'blocked', BREAKS: 'broken', FAILED: 'notDone', SLOWS: 'slow', SAFE: 'safe' }

/** Leans towards the pointer and catches the light, like a sticker in your hand. The movement itself is in the styles. */
function lean(event: PointerEvent<HTMLElement>) {
  const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
  event.currentTarget.style.setProperty('--x', `${(event.clientX - left) / width}`)
  event.currentTarget.style.setProperty('--y', `${(event.clientY - top) / height}`)
}

const Art = ({ name }: { name: Name }) => {
  const { shape, art } = ART[name]
  const id = useId()
  return (
    <svg viewBox="0 0 140 140" className="lean size-full overflow-visible drop-shadow-[0_3px_5px_rgb(0_0_0/0.35)]">
      <defs>
        <clipPath id={`${id}c`}><path d={shape} /></clipPath>
        <linearGradient id={`${id}b`} gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={90} y2={42} spreadMethod="repeat">
          {['#ff9ad5', '#ffe58a', '#8dffce', '#8ac6ff', '#d7a0ff', '#ff9ad5'].map((colour, i) => <stop key={i} offset={i / 5} stopColor={colour} />)}
        </linearGradient>
        <radialGradient id={`${id}l`}><stop stopColor="#fff" stopOpacity={0.85} /><stop offset={1} stopColor="#fff" stopOpacity={0} /></radialGradient>
      </defs>
      <path d={shape} fill={CREAM} stroke={CREAM} strokeWidth={13} strokeLinejoin="round" />
      {art}
      <g clipPath={`url(#${id}c)`} className="foil">
        <rect x={-140} y={-140} width={420} height={420} fill={`url(#${id}b)`} />
        <circle r={62} fill={`url(#${id}l)`} />
      </g>
    </svg>
  )
}

/** Only for the eye, so it is hidden from screen readers. */
export default function Sticker({ name, size = 'size-28', className = '', turn = 0, floats = false }: { name: Name; size?: string; className?: string; turn?: number; floats?: boolean }) {
  return (
    <span aria-hidden onPointerMove={lean} className={`sticker block ${size} ${className}`} style={{ rotate: `${turn}deg` }}>
      <span className={`block size-full ${floats ? 'floats' : ''}`} style={{ animationDelay: `${turn * -130}ms` }}><Art name={name} /></span>
    </span>
  )
}

/** Slapped on a result once it is known. The text next to it says the same. */
export const VerdictSticker = ({ verdict, size = 'size-28 sm:size-36', className = '' }: { verdict: Verdict; size?: string; className?: string }) => (
  <span aria-hidden onPointerMove={lean} className={`sticker slap block ${size} ${className}`}><Art name={VERDICT[verdict]} /></span>
)
