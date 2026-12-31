import { useRef, useState } from 'react'
import type { Verdict } from './api.ts'

/*
 * Die-cut stickers, drawn for this project. Each has a silhouette, which also becomes the pale edge, and the art on top.
 * Their colours are printed: they stay the same on light and dark pages.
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
const Eyes = ({ x, y, gap = 20, r = 3.6 }: { x: number; y: number; gap?: number; r?: number }) => (
  <>
    <circle cx={x - gap / 2} cy={y} r={r} fill={INK} />
    <circle cx={x + gap / 2} cy={y} r={r} fill={INK} />
  </>
)
const star = (points: number, outer: number, inner: number) =>
  `M${Array.from({ length: points * 2 }, (_, i) => {
    const [angle, radius] = [(i * Math.PI) / points - Math.PI / 2, i % 2 ? inner : outer]
    return `${(70 + radius * Math.cos(angle)).toFixed(1)} ${(70 + radius * Math.sin(angle)).toFixed(1)}`
  }).join('L')}Z`

const OCTAGON = 'M46 12H94L128 46V94L94 128H46L12 94V46Z'
const BURST = star(12, 60, 44)
const SEAL = star(18, 59, 51)
const TICKET = 'M10 40H130V58A12 12 0 0 0 130 82V100H10V82A12 12 0 0 0 10 58Z'
const OVAL = 'M70 28C108 28 130 46 130 70S108 112 70 112S10 94 10 70S32 28 70 28Z'
const ELEPHANT = 'M58 26C84 18 112 30 116 58C122 62 126 70 124 80C122 90 114 92 108 90V118H88V104H66V118H46V92C40 90 37 84 36 78C34 90 34 100 26 108C20 113 12 110 13 103C22 98 20 84 20 70C20 44 34 30 58 26Z'
const LOCK = 'M44 60V44A26 26 0 0 1 96 44V60H102A10 10 0 0 1 112 70V112A12 12 0 0 1 100 124H40A12 12 0 0 1 28 112V70A10 10 0 0 1 38 60Z'
const CLOCK = 'M60 10H80V22A50 50 0 1 1 60 22Z'
const REQUEST = 'M36 26H104A16 16 0 0 1 120 42V84A16 16 0 0 1 104 100H98L104 126H88L82 100H58L52 126H36L42 100H36A16 16 0 0 1 20 84V42A16 16 0 0 1 36 26Z'
const CONE = 'M62 14H78L104 104H122V122H18V104H36Z'

const ART = {
  blocked: {
    shape: OCTAGON,
    art: (
      <>
        <path d={OCTAGON} fill={CORAL} />
        <path d="M49 20H91L120 49V91L91 120H49L20 91V49Z" fill="none" stroke={CREAM} strokeWidth={3} />
        <text {...word} x={70} y={79} fontSize={25} textLength={92} lengthAdjust="spacingAndGlyphs" fill={CREAM}>BLOCKED</text>
      </>
    ),
  },
  broken: {
    shape: BURST,
    art: (
      <>
        <path d={BURST} fill={SUN} />
        <text {...word} x={70} y={71} fontSize={25} fill={INK}>IT</text>
        <text {...word} x={70} y={93} fontSize={25} fill={INK}>BROKE</text>
        <path {...line} strokeWidth={3} d="M50 40L60 46L56 34L68 42L70 30L78 42L88 34L84 46L92 42" />
      </>
    ),
  },
  notDone: {
    shape: TICKET,
    art: (
      <>
        <path d={TICKET} fill={SKY} />
        <path d="M34 46V94" stroke={INK} strokeWidth={2.5} strokeDasharray="4 5" />
        <text {...word} x={80} y={68} fontSize={19} fill={INK}>MAYBE</text>
        <text {...word} x={80} y={88} fontSize={19} fill={INK}>LATER</text>
      </>
    ),
  },
  slow: {
    shape: OVAL,
    art: (
      <>
        <path d={OVAL} fill={SUN} />
        <text {...word} x={70} y={80} fontSize={28} fill={INK}>SLOOOW</text>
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
        <text {...word} x={70} y={95} fontSize={27} fill={INK}>SAFE</text>
      </>
    ),
  },
  elephant: {
    shape: ELEPHANT,
    art: (
      <>
        <path d={ELEPHANT} fill={SKY} />
        <path d="M74 40C94 34 108 46 104 64C101 78 84 82 74 72Z" fill="#8fb2f5" {...{ stroke: INK, strokeWidth: 4 }} strokeLinejoin="round" />
        <path {...line} d={ELEPHANT} />
        <circle cx={48} cy={58} r={4.5} fill={INK} />
        <path {...line} strokeWidth={3} d="M42 46L52 44" />
      </>
    ),
  },
  lock: {
    shape: LOCK,
    art: (
      <>
        <path d="M44 62V44A26 26 0 0 1 96 44V62" fill="none" stroke={INK} strokeWidth={16} />
        <path d="M44 62V44A26 26 0 0 1 96 44V62" fill="none" stroke={CREAM} strokeWidth={8} />
        <rect x={28} y={60} width={84} height={64} rx={12} fill={SUN} stroke={INK} strokeWidth={4} />
        <Eyes x={70} y={86} gap={32} r={4.5} />
        <path {...line} d="M44 77L58 81M96 77L82 81M60 107C66 101 74 101 80 107" />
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
  request: {
    shape: REQUEST,
    art: (
      <>
        <path {...line} strokeWidth={7} d="M50 98L45 122M90 98L95 122" />
        <rect x={20} y={26} width={100} height={74} rx={16} fill={MINT} stroke={INK} strokeWidth={4} />
        <path {...line} strokeWidth={3} d="M20 44H120" />
        <circle cx={33} cy={35} r={2.6} fill={INK} />
        <circle cx={42} cy={35} r={2.6} fill={INK} />
        <Eyes x={70} y={66} gap={34} r={5} />
        <path {...line} d="M60 80C66 86 74 86 80 80" />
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
        <text {...word} x={81} y={84} fontSize={13} textLength={66} lengthAdjust="spacingAndGlyphs" fill={CREAM}>REHEARSAL</text>
      </>
    ),
  },
  cone: {
    shape: CONE,
    art: (
      <>
        <path d="M62 14H78L104 106H36Z" fill={CORAL} stroke={INK} strokeWidth={4} strokeLinejoin="round" />
        <path d="M55 40H85L90 58H50ZM45 76H95L100 92H40Z" fill={CREAM} />
        <rect x={18} y={104} width={104} height={18} rx={4} fill={CORAL} stroke={INK} strokeWidth={4} />
      </>
    ),
  },
} satisfies Record<string, { shape: string; art: React.ReactNode }>
type Name = keyof typeof ART

const VERDICT: Record<Verdict, Name> = { BLOCKS: 'blocked', BREAKS: 'broken', FAILED: 'notDone', SLOWS: 'slow', SAFE: 'safe' }

const Art = ({ name }: { name: Name }) => (
  <svg viewBox="0 0 140 140" className="size-full overflow-visible drop-shadow-[0_3px_5px_rgb(0_0_0/0.35)]">
    <path d={ART[name].shape} fill={CREAM} stroke={CREAM} strokeWidth={13} strokeLinejoin="round" />
    {ART[name].art}
  </svg>
)

/** Only for the eye, so it is hidden from screen readers. With a mouse it can be picked up and stuck somewhere else. */
export default function Sticker({ name, size = 'size-28', className = '', turn = 0, floats = false }: { name: Name; size?: string; className?: string; turn?: number; floats?: boolean }) {
  const [moved, setMoved] = useState({ x: 0, y: 0 })
  const start = useRef({ x: 0, y: 0 })
  return (
    <span aria-hidden className={`sticker block ${size} select-none ${className}`} style={{ translate: `${moved.x}px ${moved.y}px`, rotate: `${turn}deg` }}
      onPointerDown={(event) => {
        if (event.pointerType === 'touch') return // that is how people scroll
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = { x: event.clientX - moved.x, y: event.clientY - moved.y }
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) setMoved({ x: event.clientX - start.current.x, y: event.clientY - start.current.y })
      }}>
      <span className={`block size-full ${floats ? 'floats' : ''}`} style={{ animationDelay: `${turn * -130}ms` }}><Art name={name} /></span>
    </span>
  )
}

/** Slapped on a result once it is known. The text next to it says the same. */
export const VerdictSticker = ({ verdict, className = '' }: { verdict: Verdict; className?: string }) => (
  <span aria-hidden className={`slap pointer-events-none block size-28 sm:size-36 ${className}`}><Art name={VERDICT[verdict]} /></span>
)
