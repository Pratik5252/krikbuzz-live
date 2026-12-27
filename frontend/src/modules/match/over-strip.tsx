import { ballSpoken, type Ball, type BallKind } from './live-match'
import type { CallResult } from './fan-api'

/*
 * The signature element (system.md): balls are round chips carrying their
 * value as text, so colour is never the only signal.
 */

const KIND_STYLE: Record<BallKind, string> = {
  dot: 'bg-stand-raised text-ink-3',
  run: 'bg-stand-raised text-sightscreen',
  four: 'bg-ball-four text-night',
  six: 'bg-ball-six text-night',
  wicket: 'bg-ball-wicket text-night',
  wide: 'border border-ball-extra text-ball-extra',
  noball: 'border border-ball-extra text-ball-extra',
  bye: 'border border-ball-extra text-ball-extra',
  legbye: 'border border-ball-extra text-ball-extra',
}

/** Round for one or two characters; a longer label such as "3wd" widens the chip into a pill. */
const SIZE = {
  sm: 'h-5.5 min-w-5.5 px-1 text-caption',
  md: 'h-6.5 min-w-6.5 px-1 text-caption',
  lg: 'h-7 min-w-7 px-1 text-xs',
} as const

interface BallChipProps {
  ball: Pick<Ball, 'kind' | 'runs' | 'label'>
  size?: keyof typeof SIZE
  /** Slide in as it arrives (a new ball). */
  fresh?: boolean
}

/** One delivery as a round chip. */
export function BallChip({ ball, size = 'md', fresh = false }: BallChipProps) {
  return (
    <span
      role="img"
      aria-label={ballSpoken(ball)}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold tabular-nums ${SIZE[size]} ${KIND_STYLE[ball.kind]} ${fresh ? 'animate-chip-in' : ''}`}
    >
      {ball.label}
    </span>
  )
}

/** Legal deliveries count towards the six balls of an over. */
function isLegal(kind: BallKind): boolean {
  return kind !== 'wide' && kind !== 'noball'
}

interface OverStripProps {
  balls: Pick<Ball, 'kind' | 'runs' | 'label' | 'seq'>[]
  size?: keyof typeof SIZE
  /** Draw empty slots for balls still to come (the live over). */
  showRemaining?: boolean
  /** Animate the newest chip. */
  animateLast?: boolean
  label: string
}

/** A row of ball chips: the over as it was, or as it is being bowled. */
export function OverStrip({ balls, size = 'md', showRemaining = false, animateLast = false, label }: OverStripProps) {
  const legal = balls.filter((b) => isLegal(b.kind)).length
  const remaining = showRemaining ? Math.max(0, 6 - legal) : 0
  const slot = size === 'sm' ? 'size-5.5' : size === 'lg' ? 'size-7' : 'size-6.5'

  return (
    <ol aria-label={label} className="flex items-center gap-1.5">
      {balls.map((ball, i) => (
        <li key={ball.seq} className="flex">
          <BallChip ball={ball} size={size} fresh={animateLast && i === balls.length - 1} />
        </li>
      ))}
      {Array.from({ length: remaining }, (_, i) => (
        <li key={`slot-${i}`} aria-hidden="true" className={`${slot} shrink-0 rounded-full border border-dashed border-rule-strong`} />
      ))}
    </ol>
  )
}

const CALL_STYLE: Record<CallResult, { className: string; spoken: string }> = {
  10: { className: 'bg-call-hit text-night', spoken: 'right, 10 points' },
  3: { className: 'border border-call-near text-call-near', spoken: 'next bucket, 3 points' },
  0: { className: 'bg-stand-raised text-call-miss', spoken: 'missed, 0 points' },
}

/** A fan's past call as a small chip: 10 hit, 3 near, 0 miss. */
export function CallChip({ result }: { result: CallResult }) {
  const style = CALL_STYLE[result]
  return (
    <span
      role="img"
      aria-label={style.spoken}
      className={`inline-flex size-5.5 shrink-0 items-center justify-center rounded-full text-caption font-semibold tabular-nums ${style.className}`}
    >
      {result}
    </span>
  )
}
