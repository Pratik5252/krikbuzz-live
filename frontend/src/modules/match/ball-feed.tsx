import { Skeleton } from '@/components/ui/skeleton'
import { BallChip, OverStrip } from './over-strip'
import { ballSpoken, type Ball } from './live-match'

type FeedItem =
  | { type: 'ball'; ball: Ball }
  | { type: 'over-end'; innings: 1 | 2; over: number; balls: Ball[]; total: { runs: number; wickets: number } }

/**
 * Newest first, with an end-of-over row above each completed over's balls.
 * Balls arrive in order, so each over is a run of neighbours in the list.
 */
function toFeed(balls: Ball[]): FeedItem[] {
  const overs: Ball[][] = []
  for (const ball of balls) {
    const group = overs.at(-1)
    if (group && group[0]!.innings === ball.innings && group[0]!.over === ball.over) group.push(ball)
    else overs.push([ball])
  }

  const items: FeedItem[] = []
  for (const overBalls of overs.reverse()) {
    const first = overBalls[0]!
    const legal = overBalls.filter((b) => b.kind !== 'wide' && b.kind !== 'noball').length
    if (legal === 6) {
      items.push({ type: 'over-end', innings: first.innings, over: first.over, balls: overBalls, total: overBalls.at(-1)!.score })
    }
    for (const ball of [...overBalls].reverse()) items.push({ type: 'ball', ball })
  }
  return items
}

interface BallFeedProps {
  balls: Ball[]
  /** Team code batting in each innings, for end-of-over totals. */
  battingShort: Record<1 | 2, string>
}

/** Ball-by-ball feed, newest first. */
export function BallFeed({ balls, battingShort }: BallFeedProps) {
  const latest = balls.at(-1)

  if (balls.length === 0) {
    return (
      <p className="px-4 py-10 text-center text-ink-3">
        No balls bowled yet. The feed starts with the first delivery.
      </p>
    )
  }

  return (
    <>
      {/* One sentence per new ball for screen readers (system.md, Accessibility). */}
      <p aria-live="polite" className="sr-only">
        {latest && `${latest.over}.${latest.ball}, ${latest.bowler} to ${latest.batter}, ${ballSpoken(latest)}`}
      </p>
      <ol aria-label="Ball by ball" className="flex flex-col">
        {toFeed(balls).map((item, i) =>
          item.type === 'ball' ? (
            <BallRow key={item.ball.seq} ball={item.ball} fresh={i === 0} />
          ) : (
            <OverEndRow key={`over-${item.innings}-${item.over}`} item={item} battingShort={battingShort[item.innings]} />
          ),
        )}
      </ol>
    </>
  )
}

function BallRow({ ball, fresh }: { ball: Ball; fresh: boolean }) {
  return (
    <li
      className={`grid grid-cols-[2.25rem_auto_1fr] items-start gap-x-3 border-b border-border px-4 py-2.5 ${fresh ? 'animate-ball-in' : ''}`}
    >
      <span className="pt-1 text-xs text-ink-3 tabular-nums">
        {ball.over}.{ball.ball}
      </span>
      <BallChip ball={ball} />
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className={ball.kind === 'wicket' ? 'font-semibold text-sightscreen' : 'text-sightscreen'}>{ball.commentary}</p>
        {ball.ai && (
          <p className="flex items-center gap-1.5 text-xs text-ink-3">
            <span>
              {ball.bowler} to {ball.batter}
            </span>
            <AiTag />
          </p>
        )}
      </div>
    </li>
  )
}

/** Widths of the commentary lines in the loading rows, so they read as text, not bars. */
const SKELETON_LINES = ['w-4/5', 'w-3/5', 'w-11/12', 'w-2/3', 'w-3/4', 'w-1/2']

/** The feed while its balls load: rows in the shape of ball rows. */
export function BallFeedSkeleton() {
  return (
    <div>
      <span role="status" className="sr-only">
        Loading the balls…
      </span>
      <ul aria-hidden="true" className="flex flex-col">
        {SKELETON_LINES.map((width, i) => (
          <li key={i} className="grid grid-cols-[2.25rem_auto_1fr] items-start gap-x-3 border-b border-border px-4 py-3">
            <Skeleton className="mt-1 h-3 w-7" />
            <Skeleton className="size-6.5 rounded-full" />
            <div className="flex flex-col gap-1.5 pt-0.5">
              <Skeleton className={`h-3.5 ${width}`} />
              <Skeleton className="h-3 w-32" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Marks AI-written text (system.md): commentary is generated from the ball data. */
export function AiTag() {
  return (
    <abbr
      title="Written by AI from the ball data"
      className="rounded-sm border border-input px-1 text-caption font-medium tracking-[0.06em] text-ink-3 no-underline"
    >
      AI
    </abbr>
  )
}

function OverEndRow({ item, battingShort }: { item: Extract<FeedItem, { type: 'over-end' }>; battingShort: string }) {
  const runs = item.balls.reduce((sum, b) => sum + b.runs, 0)
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border bg-stand px-4 py-2.5">
      <div className="flex flex-col">
        <span className="text-caption font-medium tracking-[0.06em] text-ink-3 uppercase">End of over {item.over + 1}</span>
        <span className="text-xs text-ink-2 tabular-nums">
          <span className="font-semibold text-sightscreen">{runs} runs</span>
          {` · ${battingShort} ${item.total.runs}/${item.total.wickets}`}
        </span>
      </div>
      <OverStrip balls={item.balls} size="sm" label={`Over ${item.over + 1}: ${runs} runs`} />
    </li>
  )
}
