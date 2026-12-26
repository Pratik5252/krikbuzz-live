import { BallChip, OverStrip } from './over-strip'
import { ballSpoken, type Ball } from './sample-match'

type FeedItem =
  | { type: 'ball'; ball: Ball }
  | { type: 'over-end'; over: number; balls: Ball[]; total?: { runs: number; wickets: number } }

/** Newest first, with an end-of-over row above each completed over's balls. */
function toFeed(balls: Ball[], totals: Record<number, { runs: number; wickets: number }>): FeedItem[] {
  const byOver = new Map<number, Ball[]>()
  for (const ball of balls) byOver.set(ball.over, [...(byOver.get(ball.over) ?? []), ball])

  const items: FeedItem[] = []
  for (const over of [...byOver.keys()].sort((a, b) => b - a)) {
    const overBalls = byOver.get(over) ?? []
    const legal = overBalls.filter((b) => b.kind !== 'wide' && b.kind !== 'noball').length
    if (legal === 6) items.push({ type: 'over-end', over, balls: overBalls, total: totals[over] })
    for (const ball of [...overBalls].reverse()) items.push({ type: 'ball', ball })
  }
  return items
}

interface BallFeedProps {
  balls: Ball[]
  overTotals: Record<number, { runs: number; wickets: number }>
  battingShort: string
}

/** Ball-by-ball feed with AI commentary, newest first. */
export function BallFeed({ balls, overTotals, battingShort }: BallFeedProps) {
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
        {toFeed(balls, overTotals).map((item, i) =>
          item.type === 'ball' ? (
            <BallRow key={item.ball.seq} ball={item.ball} fresh={i === 0} />
          ) : (
            <OverEndRow key={`over-${item.over}`} item={item} battingShort={battingShort} />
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
        {ball.dismissal && <p className="font-semibold text-sightscreen">{ball.dismissal}</p>}
        <p className="text-sightscreen">{ball.commentary}</p>
        <p className="flex items-center gap-1.5 text-xs text-ink-3">
          <span>
            {ball.bowler} to {ball.batter}
          </span>
          <AiTag />
        </p>
      </div>
    </li>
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
          {item.total && ` · ${battingShort} ${item.total.runs}/${item.total.wickets}`}
        </span>
      </div>
      <OverStrip balls={item.balls} size="sm" label={`Over ${item.over + 1}: ${runs} runs`} />
    </li>
  )
}
