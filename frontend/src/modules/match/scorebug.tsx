import { ClipboardList } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { Ball, ScoreView } from './live-match'
import { OverStrip } from './over-strip'
import type { FeedStatus } from './use-live-feed'

/** Two decimals, as broadcasts show rates. */
function rate(value: number | null): string {
  return value === null ? '–' : value.toFixed(2)
}

/** The pulsing dot that says the match is live: the only ambient motion on the page. */
export function LiveIndicator() {
  return (
    <span className="inline-flex items-center gap-1.5 text-caption font-semibold tracking-[0.06em] text-live uppercase">
      <span className="size-1.5 animate-live-pulse rounded-full bg-live" aria-hidden="true" />
      Live
    </span>
  )
}

interface ScorebugProps {
  score: ScoreView
  thisOver: Ball[]
  feed: FeedStatus
  /** `page`: sticky across the top of the match page. `card`: inside a match card on the home page. */
  variant?: 'page' | 'card'
  /** When set, the score is a button that opens the full scorecard. */
  onOpenScorecard?: () => void
}

/** The state of play in words: live, paused, innings break or the result. */
function MatchState({ score, feed }: { score: ScoreView; feed: FeedStatus }) {
  if (score.result) return <span className="font-semibold text-sightscreen">Result</span>
  if (score.status === 'UPCOMING') return <span>Starts soon</span>
  if (!score.bowling) return <span>Paused</span>
  return (
    <>
      <LiveIndicator />
      {feed === 'reconnecting' && (
        <span role="status" className="whitespace-nowrap text-ink-2">
          Reconnecting…
        </span>
      )}
    </>
  )
}

/**
 * Sticky broadcast scorebug: score first, then rates, batters, bowler and the
 * over being bowled. Always visible while the feed scrolls under it.
 */
export function Scorebug({ score, thisOver, feed, variant = 'page', onOpenScorecard }: ScorebugProps) {
  const overRuns = thisOver.reduce((sum, b) => sum + b.runs, 0)
  const lastBall = thisOver[thisOver.length - 1]
  const chasing = score.innings === 2 && score.target !== null
  const rates = [
    { label: 'CRR', value: rate(score.runRate) },
    ...(chasing
      ? [
          { label: 'RRR', value: rate(score.required?.runRate ?? null) },
          { label: 'Target', value: String(score.target) },
        ]
      : score.projected !== null
        ? [{ label: 'Proj', value: String(score.projected) }]
        : []),
  ]

  const page = variant === 'page'

  return (
    <section aria-label="Scoreboard" className={page ? 'sticky top-0 z-20 border-b border-border bg-stand-raised' : 'relative'}>
      {/* Page, wide screens: the same three columns as the match page under it (keep the widths in
          step with match-page.tsx), so the score sits over the over call, the batters and this over
          over the feed, and the rates over the chat. */}
      <div
        className={`relative grid gap-x-8 gap-y-3 py-3 ${
          page
            ? 'px-4 lg:grid-cols-[300px_minmax(0,1fr)_320px] lg:gap-0 lg:p-0 xl:grid-cols-[340px_minmax(0,1fr)_380px] 2xl:grid-cols-[400px_minmax(0,1fr)_440px]'
            : 'mx-auto max-w-screen-2xl px-3 lg:grid-cols-[auto_1fr_auto] lg:items-end lg:px-5'
        }`}
      >
        {/* Score: the focal point. min-w-0 lets the meta line truncate instead of widening the page. */}
        <div className={`flex min-w-0 flex-col gap-1 ${page ? 'lg:justify-center lg:border-r lg:border-border lg:px-6 lg:py-4' : ''}`}>
          {/* On mobile the Scorecard button shares this line, so it never covers the rates below it. */}
          <div className="flex items-center justify-between gap-2 text-xs text-ink-3">
            <div className="flex min-w-0 items-center gap-2">
              <MatchState score={score} feed={feed} />
              <span aria-hidden="true">·</span>
              <span className="truncate">
                {score.title} · {score.format} · Innings {score.innings}
              </span>
            </div>
            {onOpenScorecard && (
              <Button variant="secondary" size="sm" onClick={onOpenScorecard} className="-my-1.5 shrink-0 lg:hidden">
                <ClipboardList aria-hidden="true" />
                Scorecard
              </Button>
            )}
          </div>
          <div className="flex items-end justify-between gap-4">
            <p>
              <ScoreLine score={score} />
            </p>
            <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 pb-1.5 text-right text-xs tabular-nums lg:hidden">
              {rates.map((r) => (
                <RateRow key={r.label} label={r.label} value={r.value} />
              ))}
            </dl>
          </div>
          <SituationLine score={score} />
        </div>

        {/* Middle: batters and bowler, then this over. On mobile and in the card these stay separate rows. */}
        <div className={page ? 'contents lg:flex lg:min-w-0 lg:items-center lg:px-6 lg:py-4' : 'contents'}>
          <div className={page ? 'contents lg:mx-auto lg:flex lg:w-full lg:max-w-3xl lg:flex-col lg:gap-3' : 'contents'}>
            {/* Batters and bowler */}
            <div
              className={`grid grid-cols-2 gap-x-4 border-t border-border pt-2.5 text-xs ${
                page ? 'lg:border-t-0 lg:pt-0 lg:text-sm' : 'lg:max-w-lg lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8'
              }`}
            >
              <dl className="flex flex-col gap-1">
                <dt className="sr-only">Batters</dt>
                {[
                  { b: score.striker, onStrike: !score.inningsBreak && !score.result },
                  { b: score.nonStriker, onStrike: false },
                ].map(({ b, onStrike }) => (
                  <dd key={b.playerId} className="flex items-baseline justify-between gap-2 tabular-nums">
                    <span className={onStrike ? 'font-semibold text-sightscreen' : 'text-ink-2'}>
                      {b.name}
                      {onStrike && (
                        <>
                          <span aria-hidden="true">*</span>
                          <span className="sr-only"> on strike</span>
                        </>
                      )}
                    </span>
                    <span>
                      <span className="font-semibold text-sightscreen">{b.runs}</span>{' '}
                      <span className="text-ink-3">({b.balls})</span>
                    </span>
                  </dd>
                ))}
              </dl>
              <dl className="flex flex-col gap-1 border-l border-border pl-4">
                <dt className="sr-only">Bowler</dt>
                {score.bowler ? (
                  <>
                    <dd className="flex items-baseline justify-between gap-2 tabular-nums">
                      <span className="text-ink-2">{score.bowler.name}</span>
                      <span className="font-semibold text-sightscreen">
                        {score.bowler.wickets}-{score.bowler.runs}
                      </span>
                    </dd>
                    <dd className="flex items-baseline justify-between gap-2 text-ink-3 tabular-nums">
                      <span>{score.bowler.overs} ov</span>
                      <span>
                        P'ship {score.partnership.runs} ({score.partnership.balls})
                      </span>
                    </dd>
                  </>
                ) : (
                  <dd className="text-ink-3">First ball to come</dd>
                )}
              </dl>
            </div>

            {/* This over: the signature, filling in live */}
            <div
              className={`flex items-center justify-between gap-3 ${
                page ? 'lg:justify-start lg:border-t lg:border-border lg:pt-3' : 'lg:flex-col lg:items-end lg:gap-2'
              }`}
            >
              {!page && (
                <dl className="hidden grid-cols-[repeat(6,auto)] gap-x-3 text-xs tabular-nums lg:grid">
                  {rates.map((r) => (
                    <RateRow key={r.label} label={r.label} value={r.value} />
                  ))}
                </dl>
              )}
              <div className="flex items-center gap-3">
                <span className="text-caption font-medium tracking-[0.06em] whitespace-nowrap text-ink-3 uppercase">
                  {score.freeHit ? 'Free hit next' : 'This over'}
                </span>
                <OverStrip
                  balls={thisOver}
                  size={page ? 'lg' : 'md'}
                  showRemaining
                  animateLast
                  label={`This over: ${overRuns} runs so far`}
                />
                <span className="text-sm font-semibold text-sightscreen tabular-nums">{overRuns}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Page, wide screens: the rates as figures, and the full scorecard. */}
        {page && (
          <div className="hidden min-w-0 flex-col justify-center gap-3 border-l border-border px-6 py-4 lg:flex">
            <dl className="flex items-end gap-6 tabular-nums">
              {rates.map((r) => (
                <div key={r.label} className="flex flex-col gap-0.5">
                  <dt className="text-caption font-medium tracking-[0.06em] text-ink-3 uppercase">{r.label}</dt>
                  <dd className="font-display text-h2 font-semibold text-sightscreen">{r.value}</dd>
                </div>
              ))}
            </dl>
            {onOpenScorecard && (
              <Button variant="secondary" size="sm" onClick={onOpenScorecard} className="self-start">
                <ClipboardList aria-hidden="true" />
                Full scorecard
              </Button>
            )}
          </div>
        )}
      </div>
      {/* A wicket flashes the lower edge once; keyed on the ball so each wicket plays it again. */}
      {variant === 'page' && lastBall?.kind === 'wicket' && (
        <span
          key={lastBall.seq}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -bottom-px h-0.5 animate-wicket-flash bg-ball-wicket"
        />
      )}
    </section>
  )
}

/** The big score: batting side, runs and wickets, overs. */
function ScoreLine({ score }: { score: ScoreView }) {
  return (
    <span className="flex items-baseline gap-2">
      <span className="text-xs font-medium text-ink-2">{score.batting.code}</span>
      <span className="sr-only">
        {score.batting.name} {score.runs} for {score.wickets} after {score.overs} overs
      </span>
      {/* Keyed on the score, so a change brightens in without any movement. */}
      <span
        key={`${score.runs}/${score.wickets}`}
        aria-hidden="true"
        className="animate-score-tick font-display text-score font-bold tracking-tight tabular-nums lg:text-score-lg"
      >
        {score.runs}/{score.wickets}
      </span>
      <span aria-hidden="true" className="font-display text-h2 font-semibold text-ink-2 tabular-nums">
        {score.overs}
      </span>
    </span>
  )
}

/** One line under the score: the result, the break, or what the chase needs. */
function SituationLine({ score }: { score: ScoreView }) {
  if (score.result) {
    return <p className="text-xs font-semibold text-sightscreen">{score.result.text}</p>
  }
  if (score.inningsBreak) {
    // At the break the score shown is either the finished first innings or the chase at 0/0.
    const target = score.innings === 1 ? score.runs + 1 : score.target
    const chasers = score.innings === 1 ? score.fielding : score.batting
    return (
      <p className="text-xs text-ink-2">
        Innings break. <span className="font-semibold text-sightscreen">{chasers.code} need {target}</span> to win
      </p>
    )
  }
  if (score.innings === 2 && score.required) {
    return (
      <p className="text-xs text-ink-2">
        <span className="font-semibold text-sightscreen tabular-nums">Need {score.required.runs}</span> off{' '}
        <span className="tabular-nums">{score.required.balls}</span> balls
      </p>
    )
  }
  return null
}

function RateRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-ink-3">{label}</dt>
      <dd className="font-semibold text-sightscreen">{value}</dd>
    </>
  )
}

/** The page scorebug while the match loads: blocks where the score, batters, bowler and over will be. */
export function ScorebugSkeleton() {
  return (
    <div aria-hidden="true" className="sticky top-0 z-20 border-b border-border bg-stand-raised">
      <div className="mx-auto grid max-w-screen-2xl gap-x-8 gap-y-3 px-4 py-3 lg:grid-cols-[auto_1fr_auto] lg:items-end lg:px-6 lg:py-4">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-3 w-48" />
          <div className="flex items-end gap-3">
            <Skeleton className="h-12 w-40 lg:h-16 lg:w-52" />
            <Skeleton className="mb-1 h-5 w-10" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-4 border-t border-border pt-2.5 lg:max-w-lg lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-3 w-24" />
          </div>
          <div className="flex flex-col gap-2 border-l border-border pl-4">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-3 w-16" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="size-6.5 rounded-full" />
          ))}
        </div>
      </div>
    </div>
  )
}
