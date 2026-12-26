import { OverStrip } from './over-strip'
import type { Ball, MatchSnapshot } from './sample-match'

/** "16.2" from legal balls bowled. */
function oversText(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`
}

/** Runs per six legal balls, two decimals. */
function rate(runs: number, balls: number): string {
  return balls > 0 ? ((runs * 6) / balls).toFixed(2) : '0.00'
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
  match: MatchSnapshot
  thisOver: Ball[]
}

/**
 * Sticky broadcast scorebug: score first, then rates, batters, bowler and the
 * over being bowled. Always visible while the feed scrolls under it.
 */
export function Scorebug({ match, thisOver }: ScorebugProps) {
  const overs = oversText(match.legalBalls)
  const need = match.target - match.runs
  const ballsLeft = match.totalBalls - match.legalBalls
  const overRuns = thisOver.reduce((sum, b) => sum + b.runs, 0)
  const [striker, other] = [...match.batters].sort((a, b) => Number(b.onStrike) - Number(a.onStrike))

  return (
    <section aria-label="Scoreboard" className="sticky top-0 z-20 border-b border-border bg-stand-raised">
      <div className="mx-auto grid max-w-screen-2xl gap-x-8 gap-y-3 px-4 py-3 lg:grid-cols-[auto_1fr_auto] lg:items-end lg:px-6 lg:py-4">
        {/* Score: the focal point */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-xs text-ink-3">
            <LiveIndicator />
            <span aria-hidden="true">·</span>
            <span>
              {match.title} · {match.format} · Innings {match.innings}
            </span>
          </div>
          <div className="flex items-end justify-between gap-4">
            <p className="flex items-baseline gap-2">
              <span className="text-xs font-medium text-ink-2">{match.batting.short}</span>
              <span className="sr-only">
                {match.batting.name} {match.runs} for {match.wickets} after {overs} overs
              </span>
              <span aria-hidden="true" className="font-display text-score font-bold tracking-tight tabular-nums lg:text-score-lg">
                {match.runs}/{match.wickets}
              </span>
              <span aria-hidden="true" className="font-display text-h2 font-semibold text-ink-2 tabular-nums">
                {overs}
              </span>
            </p>
            <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 pb-1.5 text-right text-xs tabular-nums lg:hidden">
              <RateRow label="CRR" value={rate(match.runs, match.legalBalls)} />
              <RateRow label="RRR" value={rate(need, ballsLeft)} />
              <RateRow label="Target" value={String(match.target)} />
            </dl>
          </div>
          <p className="text-xs text-ink-2">
            <span className="font-semibold text-sightscreen tabular-nums">Need {need}</span> off{' '}
            <span className="tabular-nums">{ballsLeft}</span> balls
          </p>
        </div>

        {/* Batters and bowler */}
        <div className="grid grid-cols-2 gap-x-4 border-t border-border pt-2.5 text-xs lg:max-w-lg lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8">
          <dl className="flex flex-col gap-1">
            <dt className="sr-only">Batters</dt>
            {[striker, other].map((b) => (
              <dd key={b.name} className="flex items-baseline justify-between gap-2 tabular-nums">
                <span className={b.onStrike ? 'font-semibold text-sightscreen' : 'text-ink-2'}>
                  {b.name}
                  {b.onStrike && (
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
            <dd className="flex items-baseline justify-between gap-2 tabular-nums">
              <span className="text-ink-2">{match.bowler.name}</span>
              <span className="font-semibold text-sightscreen">
                {match.bowler.wickets}-{match.bowler.runs}
              </span>
            </dd>
            <dd className="flex items-baseline justify-between gap-2 text-ink-3 tabular-nums">
              <span>{match.bowler.overs} ov</span>
              <span>P'ship {match.partnership.runs} ({match.partnership.balls})</span>
            </dd>
          </dl>
        </div>

        {/* This over: the signature, filling in live */}
        <div className="flex items-center justify-between gap-3 lg:flex-col lg:items-end lg:gap-2">
          <dl className="hidden grid-cols-[auto_auto_auto_auto_auto_auto] gap-x-3 text-xs tabular-nums lg:grid">
            <RateRow label="CRR" value={rate(match.runs, match.legalBalls)} />
            <RateRow label="RRR" value={rate(need, ballsLeft)} />
            <RateRow label="Target" value={String(match.target)} />
          </dl>
          <div className="flex items-center gap-3">
            <span className="text-caption font-medium tracking-[0.06em] text-ink-3 uppercase">This over</span>
            <OverStrip balls={thisOver} showRemaining animateLast label={`This over: ${overRuns} runs so far`} />
            <span className="text-xs font-semibold text-sightscreen tabular-nums">{overRuns}</span>
          </div>
        </div>
      </div>
    </section>
  )
}

function RateRow({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-ink-3">{label}</dt>
      <dd className="font-semibold text-sightscreen">{value}</dd>
    </>
  )
}
