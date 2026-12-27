import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Tabs } from 'radix-ui'
import { AppHeader } from '@/components/app-header'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { useRequireAuth } from '@/modules/auth/auth-sheet-context'
import { getAuthState, useAuth } from '@/modules/auth/auth-store'
import { AskSheet } from './ask-sheet'
import { BallFeed } from './ball-feed'
import { CallOverCard, type CurrentOver } from './call-over-card'
import { ChatPanel } from './chat-panel'
import {
  ballsUntilLock,
  callsQuery,
  leaderboardQuery,
  openOver,
  overRunsSoFar,
  placeCall,
  type Bucket,
  type Call,
  type CallsResponse,
  type OpenOver,
} from './fan-api'
import { Leaderboard } from './leaderboard'
import { ballsQuery, battingTeam, matchQuery, scoreView, toBall } from './live-match'
import { Scorebug } from './scorebug'
import { ScorecardDialog } from './scorecard-dialog'
import { useChat } from './use-chat'
import { useLiveFeed } from './use-live-feed'

/*
 * Match centre layout (system.md, Layout). The match and its balls load over
 * HTTP, then the WebSocket adds each new ball. The open over for calls is
 * worked out from the latest ball; the table and the fan's calls are
 * refetched after each over. Chat has its own socket, open only while the
 * chat is on screen.
 */

const DESKTOP = '(min-width: 1024px)'
/** How long a finished demo match stays on screen before the next one takes over. */
const NEXT_DEMO_AFTER_MS = 8000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Tab = 'live' | 'table' | 'chat'

/** "1-8": which over a pending call or its error belongs to. */
const overKey = (over: OpenOver) => `${over.innings}-${over.over}`

/** The fan's call for one over, if any. */
function callFor(calls: Call[] | undefined, innings: number, over: number): Call | undefined {
  return calls?.find((c) => c.innings === innings && c.over === over)
}

/** Words for a refused call. The server's 409 message already says why. */
function callError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) return error.message
    if (error.status === 0) return 'You’re offline, so the call wasn’t made. Try again.'
  }
  return 'The call didn’t go through. Try again.'
}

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

/** `/matches/:id`: signed-in fans only. Signed out, the visitor signs in first and comes back here. */
export function MatchRoute() {
  const auth = useAuth()
  const location = useLocation()
  if (auth.status === 'loading') return <PageState title="Loading the match…" busy />
  if (auth.status === 'signed-out') {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
  }
  return <MatchPage />
}

function MatchPage() {
  const { matchId: routeId = 'demo' } = useParams()
  const requireAuth = useRequireAuth()
  const desktop = useMediaQuery(DESKTOP)
  const [tab, setTab] = useState<Tab>('live')
  const [sending, setSending] = useState<{ key: string; bucket: Bucket } | null>(null)
  const [refused, setRefused] = useState<{ key: string; text: string } | null>(null)
  const [scorecardOpen, setScorecardOpen] = useState(false)
  const queryClient = useQueryClient()
  const auth = useAuth()
  const isAdmin = auth.status === 'signed-in' && auth.user.role === 'admin'
  const userId = auth.status === 'signed-in' ? auth.user.id : null

  // A slug such as `demo` is looked up once; from then on everything goes by the match's id.
  const detail = useQuery(matchQuery(routeId))
  const id = detail.data?.match.id
  const balls = useQuery({ ...ballsQuery(id ?? ''), enabled: Boolean(id) })
  const ended = detail.data?.match.status === 'COMPLETED' || Boolean(balls.data?.at(-1)?.result)
  const feedStatus = useLiveFeed(id, Boolean(id) && balls.isSuccess && !ended, auth.status === 'signed-in')
  const calls = useQuery({ ...callsQuery(id ?? '', userId), enabled: Boolean(id) })
  const table = useQuery({ ...leaderboardQuery(id ?? '', userId), enabled: Boolean(id) })
  const chat = useChat(id, desktop || tab === 'chat')

  // An over just ended: it has been scored (or is being scored; the server waits), so reload the table and the calls.
  const latest = balls.data?.at(-1)
  const overEnded = Boolean(latest && (latest.overComplete || latest.inningsComplete))
  useEffect(() => {
    if (!id || !overEnded) return
    void queryClient.invalidateQueries({ queryKey: ['leaderboard', id] })
    void queryClient.invalidateQueries({ queryKey: ['calls', id] })
  }, [id, overEnded, latest?.seq, queryClient])

  // Play resumed after a pause: ask the server again which over is open.
  const serverClosed = calls.data?.open === null && !ended
  useEffect(() => {
    if (id && serverClosed) void queryClient.invalidateQueries({ queryKey: ['calls', id] })
  }, [id, serverClosed, latest?.seq, queryClient])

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
      <PageState title="No match here" body={`There is no match called “${routeId}”.`} action={<Link to="/">See the matches</Link>} />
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

  const matchId = data.match.id
  // The latest ball moves the open over at once; the server's answer closes it when no one is bowling this match.
  const nextOver = ended ? null : openOver(data.match.format, latest)
  const paused = nextOver !== null && calls.data?.open === null
  const open = paused ? null : nextOver
  const openKey = open ? overKey(open) : ''
  const myCall = open ? callFor(calls.data?.predictions, open.innings, open.over) : undefined
  const latestCall = latest ? callFor(calls.data?.predictions, latest.innings, latest.over) : undefined
  const current: CurrentOver | null = latest
    ? {
        over: latest.over,
        runsSoFar: overRunsSoFar(balls.data ?? [], latest.innings, latest.over),
        call: latestCall?.bucket ?? null,
        points: latestCall?.points ?? null,
        done: latest.overComplete || latest.inningsComplete,
      }
    : null

  /** Sends the call for the over shown when the fan tapped; the server refuses it if that over has started. */
  function submit(target: OpenOver, bucket: Bucket): void {
    const key = overKey(target)
    setSending({ key, bucket })
    setRefused(null)
    placeCall(matchId, { ...target, bucket })
      .then((made) => {
        const state = getAuthState()
        const me = state.status === 'signed-in' ? state.user.id : null
        queryClient.setQueryData<CallsResponse>(callsQuery(matchId, me).queryKey, (res) =>
          res ? { ...res, predictions: [...res.predictions, made] } : { open: target, predictions: [made] },
        )
      })
      .catch((error: unknown) => {
        setRefused({ key, text: callError(error) })
        // A 409 may mean this fan already called it (another tab): show that call.
        void queryClient.invalidateQueries({ queryKey: ['calls', matchId] })
      })
      .finally(() => setSending(null))
  }

  function choose(bucket: Bucket): void {
    if (!open) return
    const target = open
    requireAuth(
      { action: 'call this over', detail: `Your call of ${bucket} runs for over ${target.over} goes in as soon as you're in.` },
      () => submit(target, bucket),
    )
  }

  const call = (
    <CallOverCard
      open={open}
      paused={paused}
      chase={Boolean(open && latest && open.innings !== latest.innings)}
      ballsLeft={ballsUntilLock(latest)}
      call={myCall?.bucket ?? null}
      sending={sending?.key === openKey ? sending.bucket : null}
      error={refused?.key === openKey ? refused.text : null}
      onPick={choose}
      current={current}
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
  const tablePanel = (
    <Leaderboard table={table.data} loading={table.isPending} failed={table.isError} retry={() => void table.refetch()} />
  )
  const chatPanel = <ChatPanel matchId={matchId} messages={chat.messages} status={chat.status} onSent={chat.add} open={!ended} />

  return (
    // Wide screens fit the page to the window; each column scrolls on its own under the scorebug.
    <div className={desktop ? 'flex h-dvh flex-col overflow-hidden' : 'flex min-h-dvh flex-col'}>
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
      <Scorebug score={score} thisOver={thisOver} feed={feedStatus} onOpenScorecard={() => setScorecardOpen(true)} />
      <ScorecardDialog matchId={matchId} lastSeq={latest?.seq ?? 0} open={scorecardOpen} onOpenChange={setScorecardOpen} />

      {desktop ? (
        <main className="mx-auto grid min-h-0 w-full max-w-screen-2xl flex-1 grid-cols-[minmax(0,1fr)_360px_360px] grid-rows-[minmax(0,1fr)] divide-x divide-border">
          <section aria-label="Live" className="flex min-h-0 flex-col">
            <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-1.5">
              <h2 className="text-caption font-semibold tracking-[0.06em] text-ink-2 uppercase">Ball by ball</h2>
              <AskSheet matchId={matchId} inline />
            </div>
            {/* Focusable so the feed scrolls from the keyboard too. */}
            <div
              tabIndex={0}
              aria-label="Ball by ball feed"
              className="min-h-0 flex-1 overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {feed}
            </div>
          </section>
          <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pt-3">
            <div className="px-4">{call}</div>
            {tablePanel}
          </div>
          <div className="flex min-h-0 flex-col">{chatPanel}</div>
        </main>
      ) : (
        <Tabs.Root value={tab} onValueChange={(value) => setTab(value as Tab)} className="flex flex-1 flex-col">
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
            {tablePanel}
          </Tabs.Content>
          <Tabs.Content value="chat" className="flex flex-1 flex-col outline-none">
            {chatPanel}
          </Tabs.Content>
        </Tabs.Root>
      )}

      {/* Bottom padding keeps the floating Ask button off the last row. */}
      {!desktop && <div aria-hidden="true" className="pb-20" />}
      {!desktop && <AskSheet matchId={matchId} />}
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
