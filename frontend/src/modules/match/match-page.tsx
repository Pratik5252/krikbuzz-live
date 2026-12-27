import { useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { Link, Navigate, useLocation, useParams } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageCircleQuestion, MessagesSquare, PanelRightOpen, Radio, Star, Trophy } from 'lucide-react'
import { Tabs } from 'radix-ui'
import { AppHeader } from '@/components/app-header'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api'
import { useRequireAuth } from '@/modules/auth/auth-sheet-context'
import { getAuthState, useAuth } from '@/modules/auth/auth-store'
import { AskPanel } from './ask-panel'
import { HighlightsPanel } from './innings-summary'
import { BallFeed, BallFeedSkeleton } from './ball-feed'
import { CallOverCard, CallOverCardSkeleton, CallOverDock, CallOverDockSkeleton, type CurrentOver } from './call-over-card'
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
import { Scorebug, ScorebugSkeleton } from './scorebug'
import { ScorecardDialog } from './scorecard-dialog'
import { useChat } from './use-chat'
import { useLiveFeed } from './use-live-feed'

/*
 * Match centre layout (system.md, Layout). The match and its balls load over
 * HTTP, then the WebSocket adds each new ball. The open over for calls is
 * worked out from the latest ball; the table and the fan's calls are
 * refetched after each over. Chat has its own socket: always open on wide
 * screens (so a folded chat can count new messages), open only on the chat
 * tab on mobile.
 */

const DESKTOP = '(min-width: 1024px)'
/** How long a finished demo match stays on screen before the next one takes over. */
const NEXT_DEMO_AFTER_MS = 8000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Remembers whether the fan folded the chat away on wide screens. */
const CHAT_OPEN_KEY = 'krikbuzz.chatOpen'

/** Mobile views, one per bottom-bar tab. */
type Tab = 'live' | 'table' | 'chat' | 'highlights' | 'ask'
/** Wide-screen views of the main column. */
type MainTab = 'live' | 'highlights' | 'ask'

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
  if (auth.status === 'loading') return <MatchSkeleton />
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
  const [mainTab, setMainTab] = useState<MainTab>('live')
  const [chatOpen, setChatOpen] = useState(() => localStorage.getItem(CHAT_OPEN_KEY) !== 'false')
  // When the chat was last folded away (or the page opened folded): newer messages count as unread.
  const [chatClosedAt, setChatClosedAt] = useState(() => Date.now())
  const chatColumn = useRef<HTMLDivElement>(null)
  const chatRail = useRef<HTMLButtonElement>(null)
  const chatToggled = useRef(false)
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

  // After the fan folds or opens the chat, keep focus on what replaced the button they pressed.
  useEffect(() => {
    if (!chatToggled.current) return
    chatToggled.current = false
    if (chatOpen) chatColumn.current?.querySelector('input')?.focus()
    else chatRail.current?.focus()
  }, [chatOpen])

  /** Folds the chat into its strip or opens it again, and remembers the choice. */
  function toggleChat(open: boolean): void {
    chatToggled.current = true
    if (!open) setChatClosedAt(Date.now())
    setChatOpen(open)
    localStorage.setItem(CHAT_OPEN_KEY, String(open))
  }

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

  if (detail.isPending) return <MatchSkeleton />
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

  const callProps = {
    open,
    paused,
    chase: Boolean(open && latest && open.innings !== latest.innings),
    ballsLeft: ballsUntilLock(latest),
    call: myCall?.bucket ?? null,
    sending: sending?.key === openKey ? sending.bucket : null,
    error: refused?.key === openKey ? refused.text : null,
    onPick: choose,
    current,
  }
  const call = balls.isPending ? <CallOverCardSkeleton /> : <CallOverCard {...callProps} />
  // Mobile: the call sits in a dock above the bottom bar, on the Live tab.
  const callDock = balls.isPending ? <CallOverDockSkeleton /> : <CallOverDock {...callProps} />
  const feed = balls.isError ? (
    <div className="flex flex-col items-start gap-3 px-4 py-10">
      <p className="text-ink-2">The balls didn’t load.</p>
      <Button variant="outline" onClick={() => void balls.refetch()}>
        Try again
      </Button>
    </div>
  ) : balls.isPending ? (
    <BallFeedSkeleton />
  ) : (
    <BallFeed balls={feedBalls} battingShort={battingShort} />
  )
  const tablePanel = (
    <Leaderboard table={table.data} loading={table.isPending} failed={table.isError} retry={() => void table.refetch()} />
  )
  const chatPanel = (
    <ChatPanel
      matchId={matchId}
      messages={chat.messages}
      status={chat.status}
      onSent={chat.add}
      open={!ended}
      onCollapse={desktop ? () => toggleChat(false) : undefined}
    />
  )
  const askPanel = <AskPanel matchId={matchId} />
  // Innings whose last ball is in, newest first, like the feed.
  const finished = feedBalls
    .filter((b) => b.inningsEnd)
    .map((b) => b.innings)
    .reverse()
  const highlightsPanel = (
    <HighlightsPanel matchId={matchId} finished={finished} battingShort={battingShort} loading={balls.isPending} />
  )
  // Messages from other fans since the chat was folded away, for the badge on the strip.
  const unread = chatOpen ? 0 : chat.messages.filter((m) => m.userId !== userId && Date.parse(m.createdAt) > chatClosedAt).length

  return (
    // The page fits the window: header and scorebug stay put, and only the content under them scrolls.
    <div className="flex h-dvh flex-col overflow-hidden">
      <AppHeader back />
      {isAdmin && (
        <p className="shrink-0 border-b border-border bg-stand px-4 py-2 text-xs text-ink-2 lg:px-6">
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
        // Centre stage: your game on the left (the over call, then the table), the match in the
        // middle, the crowd on the right. Widths are in step with the scorebug's columns.
        <main
          className={`grid min-h-0 w-full flex-1 grid-rows-[minmax(0,1fr)] divide-x divide-border ${
            chatOpen
              ? 'grid-cols-[300px_minmax(0,1fr)_320px] xl:grid-cols-[340px_minmax(0,1fr)_380px] 2xl:grid-cols-[400px_minmax(0,1fr)_440px]'
              : 'grid-cols-[300px_minmax(0,1fr)_3rem] xl:grid-cols-[340px_minmax(0,1fr)_3rem] 2xl:grid-cols-[400px_minmax(0,1fr)_3rem]'
          }`}
        >
          <aside aria-label="Your over calls" className="flex min-h-0 flex-col gap-3 overflow-y-auto pt-3">
            <div className="px-4">{call}</div>
            {tablePanel}
          </aside>
          {/* --stage-offset: with the chat folded, the feed and tabs stay where they were with it open,
              so they keep lining up with the scorebug. Where the feed is narrower than its cap, it widens instead. */}
          <Tabs.Root
            value={mainTab}
            onValueChange={(value) => setMainTab(value as MainTab)}
            className={`flex min-h-0 flex-col [--stage-offset:0px] ${chatOpen ? '' : 'xl:[--stage-offset:332px] 2xl:[--stage-offset:392px]'}`}
          >
            {/* The tabs line up with the centred feed under them. */}
            <Tabs.List
              aria-label="Match view"
              className="flex h-11 shrink-0 gap-1 border-b border-border pr-[calc(max(0.5rem,calc((100%_-_var(--stage-offset)_-_48rem)/2))_+_var(--stage-offset))] pl-[max(0.5rem,calc((100%_-_var(--stage-offset)_-_48rem)/2))]"
            >
              <ViewTab value="live" icon={<Radio />} label="Live" />
              <ViewTab value="highlights" icon={<Star />} label="Highlights" />
              <ViewTab value="ask" icon={<MessageCircleQuestion />} label="Ask the match" />
            </Tabs.List>
            {/* Both views stay mounted, so the feed keeps its place and Ask keeps its answers. */}
            <Tabs.Content
              value="live"
              forceMount
              aria-label="Ball by ball feed"
              className="min-h-0 flex-1 overflow-y-auto pr-(--stage-offset) outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[state=inactive]:hidden data-[state=active]:animate-view-in"
            >
              <div className="mx-auto w-full max-w-3xl">{feed}</div>
            </Tabs.Content>
            <Tabs.Content
              value="highlights"
              className="min-h-0 flex-1 overflow-y-auto pr-(--stage-offset) outline-none data-[state=active]:animate-view-in"
            >
              <div className="mx-auto w-full max-w-3xl">{highlightsPanel}</div>
            </Tabs.Content>
            <Tabs.Content
              value="ask"
              forceMount
              className="flex min-h-0 flex-1 flex-col pr-(--stage-offset) outline-none data-[state=inactive]:hidden data-[state=active]:animate-view-in"
            >
              {askPanel}
            </Tabs.Content>
          </Tabs.Root>
          <div ref={chatColumn} id="match-chat" className="flex min-h-0 flex-col [&>*]:animate-view-in">
            {chatOpen ? chatPanel : <ChatRail ref={chatRail} unread={unread} onOpen={() => toggleChat(true)} />}
          </div>
        </main>
      ) : (
        <Tabs.Root value={tab} onValueChange={(value) => setTab(value as Tab)} className="flex min-h-0 flex-1 flex-col">
          <div className="relative flex min-h-0 flex-1 flex-col">
            {/* Every tab stays mounted: the feed keeps its scroll, Ask its answers, chat what was typed. */}
            <Tabs.Content
              value="live"
              forceMount
              className="min-h-0 flex-1 overflow-y-auto outline-none data-[state=inactive]:hidden data-[state=active]:animate-view-in"
            >
              {feed}
              {/* Room to scroll the last balls out from under the floating call card. */}
              <div aria-hidden="true" className="h-40" />
            </Tabs.Content>
            <Tabs.Content value="table" forceMount className="min-h-0 flex-1 overflow-y-auto outline-none data-[state=inactive]:hidden data-[state=active]:animate-view-in">
              {tablePanel}
            </Tabs.Content>
            <Tabs.Content value="chat" forceMount className="flex min-h-0 flex-1 flex-col outline-none data-[state=inactive]:hidden data-[state=active]:animate-view-in">
              {chatPanel}
            </Tabs.Content>
            <Tabs.Content value="highlights" className="min-h-0 flex-1 overflow-y-auto outline-none data-[state=active]:animate-view-in">
              {highlightsPanel}
            </Tabs.Content>
            <Tabs.Content value="ask" forceMount className="flex min-h-0 flex-1 flex-col outline-none data-[state=inactive]:hidden data-[state=active]:animate-view-in">
              {askPanel}
            </Tabs.Content>
            {tab === 'live' && callDock}
          </div>
          <BottomBar />
        </Tabs.Root>
      )}
    </div>
  )
}

const BOTTOM_TABS = [
  { value: 'live', label: 'Live', icon: Radio },
  { value: 'table', label: 'Table', icon: Trophy },
  { value: 'chat', label: 'Chat', icon: MessagesSquare },
  { value: 'highlights', label: 'Highlights', icon: Star },
  { value: 'ask', label: 'Ask', icon: MessageCircleQuestion },
] as const

/** Mobile navigation between the match views, pinned to the bottom like an app's tab bar. */
function BottomBar() {
  return (
    <Tabs.List
      aria-label="Match"
      className="grid shrink-0 grid-cols-5 border-t border-border bg-stand pb-[env(safe-area-inset-bottom)]"
    >
      {BOTTOM_TABS.map(({ value, label, icon: Icon }) => (
        <Tabs.Trigger
          key={value}
          value={value}
          className="group flex h-14 flex-col items-center justify-center gap-1 text-caption font-medium text-ink-3 outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[state=active]:text-sightscreen data-[state=active]:shadow-[inset_0_2px_0_var(--live)]"
        >
          <Icon aria-hidden="true" className="size-5 group-data-[state=active]:text-live" />
          {label}
        </Tabs.Trigger>
      ))}
    </Tabs.List>
  )
}

/** One view tab in the main column's header on wide screens. */
function ViewTab({ value, icon, label }: { value: MainTab; icon: ReactNode; label: string }) {
  return (
    <Tabs.Trigger
      value={value}
      className="flex items-center gap-1.5 px-3 text-sm font-medium text-ink-3 outline-none transition-colors duration-150 hover:text-ink-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[state=active]:text-sightscreen data-[state=active]:shadow-[inset_0_-2px_0_var(--live)] [&_svg]:size-4"
    >
      <span aria-hidden="true">{icon}</span>
      {label}
    </Tabs.Trigger>
  )
}

interface ChatRailProps {
  unread: number
  onOpen: () => void
  ref: Ref<HTMLButtonElement>
}

/** The chat folded away on wide screens: a slim strip that opens it again and counts new messages. */
function ChatRail({ unread, onOpen, ref }: ChatRailProps) {
  return (
    <button
      ref={ref}
      type="button"
      aria-expanded="false"
      aria-controls="match-chat"
      aria-label={unread > 0 ? `Show chat, ${unread} new ${unread === 1 ? 'message' : 'messages'}` : 'Show chat'}
      onClick={onOpen}
      className="flex h-full w-full flex-col items-center gap-3 pt-3 text-ink-3 outline-none transition-colors duration-150 hover:bg-stand hover:text-ink-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <PanelRightOpen aria-hidden="true" className="size-4" />
      <span className="relative">
        <MessagesSquare aria-hidden="true" className="size-5" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-1.5 -right-2 min-w-4 rounded-full bg-live px-1 text-center text-[10px] leading-4 font-semibold text-floodlight-ink tabular-nums"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </span>
      <span aria-hidden="true" className="text-caption font-semibold tracking-[0.06em] uppercase [writing-mode:vertical-rl]">
        Fan chat
      </span>
    </button>
  )
}

/** The match page while the match loads: the scorebug and the views in their real shape. */
function MatchSkeleton() {
  const desktop = useMediaQuery(DESKTOP)
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <AppHeader back />
      <span role="status" className="sr-only">
        Loading the match…
      </span>
      <ScorebugSkeleton />
      {desktop ? (
        <div className="grid min-h-0 w-full flex-1 grid-cols-[300px_minmax(0,1fr)_320px] divide-x divide-border xl:grid-cols-[340px_minmax(0,1fr)_380px] 2xl:grid-cols-[400px_minmax(0,1fr)_440px]">
          <div className="px-4 pt-3">
            <CallOverCardSkeleton />
          </div>
          <div className="flex flex-col">
            <div className="h-11 border-b border-border" />
            <div className="mx-auto w-full max-w-3xl">
              <BallFeedSkeleton />
            </div>
          </div>
          <div className="h-11 border-b border-border" />
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div className="flex-1 overflow-hidden">
            <BallFeedSkeleton />
          </div>
          <CallOverDockSkeleton />
          <div className="h-14 shrink-0 border-t border-border bg-stand" />
        </div>
      )}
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
      <AppHeader back />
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
