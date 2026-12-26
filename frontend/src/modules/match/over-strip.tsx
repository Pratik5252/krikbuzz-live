import { ballSpoken, type Ball, type BallKind, type CallResult } from './sample-match'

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

/** Short text on the chip: 0, 1, 4, W, 6, wd, nb, 1b, 1lb. */
function ballLabel(ball: Pick<Ball, 'kind' | 'runs'>): string {
  switch (ball.kind) {
    case 'wicket':
      return 'W'
    case 'wide':
      return ball.runs > 1 ? `${ball.runs}wd` : 'wd'
    case 'noball':
      return ball.runs > 1 ? `${ball.runs}nb` : 'nb'
    case 'bye':
      return `${ball.runs}b`
    case 'legbye':
      return `${ball.runs}lb`
    default:
      return String(ball.runs)
  }
}

const SIZE = {
  sm: 'size-5.5 text-caption',
  md: 'size-6.5 text-caption',
  lg: 'size-7 text-xs',
} as const

interface BallChipProps {
  ball: Pick<Ball, 'kind' | 'runs'>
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
      {ballLabel(ball)}
    </span>
  )
}

/** Legal deliveries count towards the six balls of an over. */
function isLegal(kind: BallKind): boolean {
  return kind !== 'wide' && kind !== 'noball'
}

interface OverStripProps {
  balls: Pick<Ball, 'kind' | 'runs' | 'seq'>[]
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
