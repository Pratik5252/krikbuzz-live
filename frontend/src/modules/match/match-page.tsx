import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Tabs } from 'radix-ui'
import { AppHeader } from '@/components/app-header'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { useRequireAuth } from '@/modules/auth/auth-sheet-context'
import { useAuth } from '@/modules/auth/auth-store'
import { AskSheet } from './ask-sheet'
import { BallFeed } from './ball-feed'
import { CallOverCard } from './call-over-card'
import { ChatPanel } from './chat-panel'
import { Leaderboard } from './leaderboard'
import { ballsQuery, battingTeam, matchQuery, scoreView, toBall } from './live-match'
import { Scorebug } from './scorebug'
import { CHAT, CURRENT_CALL, NEXT_CALL, TABLE, TABLE_SIZE, YOUR_ROW, type Bucket } from './sample-match'
import { useLiveFeed } from './use-live-feed'

/*
 * Match centre layout (system.md, Layout). The scoreboard and the feed are
 * live: the match and its balls load over HTTP, then the WebSocket adds each
 * new ball. Calls, the table and chat still run on SAMPLE data; the pick is
 * kept only in this component to exercise the sign-in-when-you-act flow.
 */

const DESKTOP = '(min-width: 1024px)'
/** How long a finished demo match stays on screen before the next one takes over. */
const NEXT_DEMO_AFTER_MS = 8000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** True while the media query matches; follows resizes. */
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const list = window.matchMedia(query)
    const onChange = () => setMatches(list.matches)
    list.addEventListener('change', onChange)
    return () => list.removeEventListener('change', onChange)
  }, [query])
  return matches
}

export function MatchPage() {
  const { matchId: routeId = 'demo' } = useParams()
  const requireAuth = useRequireAuth()
  const desktop = useMediaQuery(DESKTOP)
  const [pick, setPick] = useState<Bucket | null>(null)
  const queryClient = useQueryClient()
  const auth = useAuth()
  const isAdmin = auth.status === 'signed-in' && auth.user.role === 'admin'

  // A slug such as `demo` is looked up once; from then on everything goes by the match's id.
  const detail = useQuery(matchQuery(routeId))
  const id = detail.data?.match.id
  const balls = useQuery({ ...ballsQuery(id ?? ''), enabled: Boolean(id) })
  const ended = detail.data?.match.status === 'COMPLETED' || Boolean(balls.data?.at(-1)?.result)
  const feedStatus = useLiveFeed(id, Boolean(id) && balls.isSuccess && !ended)

  // The demo loops: once a match ends, show its result for a moment, then load the next one.
  useEffect(() => {
    if (!ended || UUID.test(routeId) || detail.data?.match.status === 'COMPLETED') return
    const timer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: matchQuery(routeId).queryKey }), NEXT_DEMO_AFTER_MS)
    return () => clearTimeout(timer)
  }, [ended, routeId, detail.data?.match.status, queryClient])

  const feedBalls = useMemo(() => (balls.data ?? []).map(toBall), [balls.data])

  if (detail.isPending) return <PageState title="Loading the match…" busy />
  if (detail.isError) {
    const missing = detail.error instanceof ApiError && detail.error.status === 404
    return missing ? (
      <PageState title="No match here" body={`There is no match called “${routeId}”.`} action={<Link to="/matches/demo">Go to the live match</Link>} />
    ) : (
      <PageState
        title="Couldn’t load the match"
        body="The match centre didn’t answer. Check your connection and try again."
        retry={() => void detail.refetch()}
      />
    )
  }

  const data = detail.data
  const score = scoreView(data, balls.data?.at(-1))
  const last = feedBalls.at(-1)
  const thisOver = last ? feedBalls.filter((b) => b.innings === last.innings && b.over === last.over) : []
  const battingShort = { 1: battingTeam(data, 1).code, 2: battingTeam(data, 2).code }

  function choose(bucket: Bucket): void {
    requireAuth(
      { action: 'call this over', detail: `Your call of ${bucket} runs for over ${NEXT_CALL.over} is kept until you're in.` },
      () => setPick(bucket),
    )
  }

  const call = (
    <CallOverCard
      nextOver={NEXT_CALL.over}
      ballsUntilLock={NEXT_CALL.ballsUntilLock}
      pick={pick}
      onPick={choose}
      current={CURRENT_CALL}
    />
  )
  const feed = balls.isError ? (
    <div className="flex flex-col items-start gap-3 px-4 py-10">
      <p className="text-ink-2">The balls didn’t load.</p>
      <Button variant="outline" onClick={() => void balls.refetch()}>
        Try again
      </Button>
    </div>
  ) : balls.isPending ? (
    <p role="status" className="px-4 py-10 text-center text-ink-3">
      Loading the balls…
    </p>
  ) : (
    <BallFeed balls={feedBalls} battingShort={battingShort} />
  )
  const table = <Leaderboard rows={TABLE} you={YOUR_ROW} totalFans={TABLE_SIZE} />
  const chat = <ChatPanel messages={CHAT} />

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      {isAdmin && (
        <p className="border-b border-border bg-stand px-4 py-2 text-xs text-ink-2 lg:px-6">
          You’re seeing the fan screen. Calls and chat are for fans;{' '}
          <Link to="/admin" className="font-medium text-sightscreen underline underline-offset-4">
            control this match in the simulator
          </Link>
          .
        </p>
      )}
      <Scorebug score={score} thisOver={thisOver} feed={feedStatus} />

      {desktop ? (
        <main className="mx-auto grid w-full max-w-screen-2xl flex-1 grid-cols-[minmax(0,1fr)_360px_360px] divide-x divide-border">
          <section aria-label="Live" className="flex flex-col">
            <div className="flex items-center justify-between border-b border-border px-4 py-1.5">
              <h2 className="text-caption font-semibold tracking-[0.06em] text-ink-2 uppercase">Ball by ball</h2>
              <AskSheet inline />
            </div>
            {feed}
          </section>
          <div className="flex flex-col gap-3 pt-3">
            <div className="px-4">{call}</div>
            {table}
          </div>
          <div className="flex max-h-[44rem] flex-col">{chat}</div>
        </main>
      ) : (
        <Tabs.Root defaultValue="live" className="flex flex-1 flex-col">
          <Tabs.List aria-label="Match" className="flex border-b border-border">
            {(['live', 'table', 'chat'] as const).map((tab) => (
              <Tabs.Trigger
                key={tab}
                value={tab}
                className="h-11 flex-1 text-sm font-medium text-ink-3 capitalize outline-none transition-colors duration-150 hover:text-ink-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[state=active]:text-sightscreen data-[state=active]:shadow-[inset_0_-2px_0_var(--floodlight)]"
              >
                {tab}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          <Tabs.Content value="live" className="flex flex-col outline-none">
            <div className="px-4 pt-3 pb-1">{call}</div>
            {feed}
          </Tabs.Content>
          <Tabs.Content value="table" className="outline-none">
            {table}
          </Tabs.Content>
          <Tabs.Content value="chat" className="flex flex-1 flex-col outline-none">
            {chat}
          </Tabs.Content>
        </Tabs.Root>
      )}

      {/* Bottom padding keeps the floating Ask button off the last row. */}
      <p className="px-4 pt-3 pb-20 text-caption text-ink-3">Calls, the table and chat show sample data for now.</p>
      {!desktop && <AskSheet />}
    </div>
  )
}

interface PageStateProps {
  title: string
  body?: string
  /** Shown while loading: announced as a status, no actions. */
  busy?: boolean
  retry?: () => void
  action?: ReactNode
}

/** A whole-page loading or error state, under the usual header. */
function PageState({ title, body, busy = false, retry, action }: PageStateProps) {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-start justify-center gap-3 px-4 pb-24">
        <h1 role={busy ? 'status' : undefined} className={busy ? 'text-ink-2' : 'text-h1 font-semibold'}>
          {title}
        </h1>
        {body && <p className="text-ink-2">{body}</p>}
        {retry && (
          <Button size="lg" className="mt-2" onClick={retry}>
            Try again
          </Button>
        )}
        {action && (
          <Button asChild size="lg" className="mt-2">
            {action}
          </Button>
        )}
      </main>
    </div>
  )
}
