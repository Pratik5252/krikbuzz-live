import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRequireAuth } from '@/modules/auth/auth-sheet-context'
import { getAuthState, useAuth } from '@/modules/auth/auth-store'
import { ballsQuery, matchQuery, scoreView, toBall, type MatchDetail, type MatchSummary } from '@/modules/match/live-match'
import { Scorebug } from '@/modules/match/scorebug'
import { useLiveFeed } from '@/modules/match/use-live-feed'

/*
 * Match cards on the home page. The live card is a full scorebug kept live
 * over the WebSocket without a token, so it never asks for AI lines. A
 * finished card loads its scoreboard only once it scrolls near the screen.
 */

/** How long a finished live match stays on its card before the list is asked for the next one. */
const NEXT_MATCH_AFTER_MS = 8000
const DATE = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

const CARD =
  'block rounded-lg border border-border outline-none transition-colors duration-150 hover:border-rule-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background'

/** "IND v AUS". */
function titleOf(match: MatchSummary): string {
  return `${match.teams[0].code} v ${match.teams[1].code}`
}

/**
 * Opening a match needs an account. Signed out, the click opens the sign-in
 * sheet instead and goes to the match once the fan is in.
 */
function useOpenMatch(to: string, title: string) {
  const requireAuth = useRequireAuth()
  const navigate = useNavigate()
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (getAuthState().status !== 'signed-out') return
    event.preventDefault()
    requireAuth(
      { action: `watch ${title}`, detail: 'Ball by ball, AI commentary, over calls and chat are for signed-in fans.' },
      () => navigate(to),
    )
  }
}

/** True once the element has come within `margin` of the screen; stays true. */
function useNearScreen<T extends Element>(margin = '200px') {
  const ref = useRef<T>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element || near) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true)
      },
      { rootMargin: margin },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [near, margin])
  return [ref, near] as const
}

/** The line under the live card: opens the match, or says it needs signing in. */
function CardFooter() {
  const auth = useAuth()
  return (
    <div className="flex items-center justify-end border-t border-border px-3 py-2 text-xs lg:px-5">
      <span className="font-medium whitespace-nowrap text-sightscreen">{auth.status === 'signed-out' ? 'Sign in to open' : 'Open match'}</span>
    </div>
  )
}

/** The match being bowled: the scorebug, live. */
export function LiveMatchCard({ match }: { match: MatchSummary }) {
  const queryClient = useQueryClient()
  const detail = useQuery(matchQuery(match.id))
  const balls = useQuery(ballsQuery(match.id))
  const latest = balls.data?.at(-1)
  const ended = detail.data?.match.status === 'COMPLETED' || Boolean(latest?.result)
  const feed = useLiveFeed(match.id, balls.isSuccess && !ended)
  const to = `/matches/${match.slug}`
  const open = useOpenMatch(to, titleOf(match))

  // Show the result for a moment, then ask the list for the next match.
  useEffect(() => {
    if (!ended) return
    const timer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: ['matches'] }), NEXT_MATCH_AFTER_MS)
    return () => clearTimeout(timer)
  }, [ended, queryClient])

  if (detail.isError || balls.isError) {
    return (
      <Link to={to} onClick={open} className={`${CARD} bg-stand px-4 py-5 text-ink-2`}>
        {titleOf(match)} is on, but its score didn’t load. Open the match to try again.
      </Link>
    )
  }
  if (!detail.data || !balls.data) return <CardSkeleton tall />

  const score = scoreView(detail.data, latest)
  const thisOver = latest
    ? balls.data.filter((b) => b.innings === latest.innings && b.overBall.split('.')[0] === latest.overBall.split('.')[0]).map(toBall)
    : []

  return (
    <Link to={to} onClick={open} className={`${CARD} bg-stand-raised`}>
      <Scorebug variant="card" score={score} thisOver={thisOver} feed={feed} />
      <CardFooter />
    </Link>
  )
}

/**
 * A finished match: both sides' scores and the result. Its scoreboard loads only when the card nears the screen.
 * `index` staggers the entrance, capped so cards added by scrolling never wait long.
 */
export function FinishedMatchCard({ match, index = 0 }: { match: MatchSummary; index?: number }) {
  const [ref, near] = useNearScreen<HTMLLIElement>()
  const detail = useQuery({ ...matchQuery(match.id), enabled: near })
  const auth = useAuth()
  const to = `/matches/${match.id}`
  const open = useOpenMatch(to, titleOf(match))
  const result = detail.data?.scoreboard.result

  return (
    <li ref={ref} className="flex animate-rise-in" style={{ animationDelay: `${Math.min(index, 5) * 40}ms` }}>
      <Link to={to} onClick={open} className={`${CARD} flex w-full flex-col bg-stand`}>
        <div className="flex flex-1 flex-col gap-3 px-4 pt-3.5 pb-4">
          <p className="flex items-center gap-2 text-xs text-ink-3">
            <span className="font-semibold text-ink-2">{match.resultTeamId ? 'Result' : 'Ended'}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {match.format} · {DATE.format(new Date(match.createdAt))}
            </span>
          </p>
          {detail.data ? (
            <FinishedScores detail={detail.data} />
          ) : detail.isError ? (
            <p className="text-sm text-ink-2">{titleOf(match)}: the scores didn’t load. Open the match to see them.</p>
          ) : (
            <div aria-hidden="true" className="flex flex-col gap-2.5">
              <span className="h-7 w-full animate-pulse rounded-sm bg-stand-raised" />
              <span className="h-7 w-full animate-pulse rounded-sm bg-stand-raised" />
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-xs">
          <span className={result?.winnerTeamId ? 'font-medium text-sightscreen' : 'text-ink-3'}>
            {detail.data ? (result?.text ?? 'No result') : '\u00a0'}
          </span>
          <span className="font-medium whitespace-nowrap text-ink-2">{auth.status === 'signed-out' ? 'Sign in to open' : 'Open match'}</span>
        </div>
      </Link>
    </li>
  )
}

/** One line per side: name and code, then the score; the winner bright, a side that never batted marked. */
function FinishedScores({ detail }: { detail: MatchDetail }) {
  const { teams, innings, result } = detail.scoreboard
  // Batting order first; a side that never batted comes last.
  const sides = [
    ...innings.map((inn) => ({ team: teams.find((t) => t.id === inn.battingTeamId), inn })),
    ...teams.filter((t) => !innings.some((inn) => inn.battingTeamId === t.id)).map((team) => ({ team, inn: undefined })),
  ]
  return (
    <dl className="flex flex-col gap-1.5">
      {sides.map(({ team, inn }) => {
        const won = Boolean(team) && result?.winnerTeamId === team?.id
        return (
          <div key={team?.id ?? inn?.number} className="flex items-baseline justify-between gap-3 tabular-nums">
            <dt className="flex min-w-0 items-baseline gap-2">
              <span className={`text-xs font-semibold ${won ? 'text-sightscreen' : 'text-ink-3'}`}>{team?.code}</span>
              <span className={`truncate text-sm ${won ? 'font-medium text-sightscreen' : 'text-ink-2'}`}>{team?.name}</span>
            </dt>
            <dd className="flex shrink-0 items-baseline gap-1.5">
              {inn ? (
                <>
                  <span className={`font-display text-h2 font-semibold ${won ? 'text-sightscreen' : 'text-ink-2'}`}>
                    {inn.runs}/{inn.wickets}
                  </span>
                  <span className="text-xs text-ink-3">({inn.overs})</span>
                </>
              ) : (
                <span className="text-xs text-ink-3">Did not bat</span>
              )}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

/** A card-shaped placeholder while a card's match loads. */
export function CardSkeleton({ tall = false }: { tall?: boolean }) {
  return (
    <div aria-hidden="true" className={`rounded-lg border border-border bg-stand ${tall ? 'h-48 lg:h-36' : 'h-28'} animate-pulse`} />
  )
}
