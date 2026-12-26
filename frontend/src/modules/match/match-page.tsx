import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { Tabs } from 'radix-ui'
import { AppHeader } from '@/components/app-header'
import { useRequireAuth } from '@/modules/auth/auth-sheet-context'
import { AskSheet } from './ask-sheet'
import { BallFeed } from './ball-feed'
import { CallOverCard } from './call-over-card'
import { ChatPanel } from './chat-panel'
import { Leaderboard } from './leaderboard'
import { Scorebug } from './scorebug'
import {
  BALLS,
  CHAT,
  CURRENT_CALL,
  NEXT_CALL,
  OVER_TOTALS,
  SNAPSHOT,
  TABLE,
  TABLE_SIZE,
  YOUR_ROW,
  type Bucket,
} from './sample-match'

/*
 * Match centre layout (system.md, Layout). Runs on SAMPLE data until the live
 * feed is wired; the pick is kept only in this component to exercise the
 * sign-in-when-you-act flow.
 */

const DESKTOP = '(min-width: 1024px)'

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
  const { matchId } = useParams()
  const requireAuth = useRequireAuth()
  const desktop = useMediaQuery(DESKTOP)
  const [pick, setPick] = useState<Bucket | null>(null)

  function choose(bucket: Bucket): void {
    requireAuth(
      { action: 'call this over', detail: `Your call of ${bucket} runs for over ${NEXT_CALL.over} is kept until you're in.` },
      () => setPick(bucket),
    )
  }

  const thisOver = BALLS.filter((b) => b.over === Math.floor(SNAPSHOT.legalBalls / 6))

  const call = (
    <CallOverCard
      nextOver={NEXT_CALL.over}
      ballsUntilLock={NEXT_CALL.ballsUntilLock}
      pick={pick}
      onPick={choose}
      current={CURRENT_CALL}
    />
  )
  const feed = <BallFeed balls={BALLS} overTotals={OVER_TOTALS} battingShort={SNAPSHOT.batting.short} />
  const table = <Leaderboard rows={TABLE} you={YOUR_ROW} totalFans={TABLE_SIZE} />
  const chat = <ChatPanel messages={CHAT} />

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <Scorebug match={SNAPSHOT} thisOver={thisOver} />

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
      <p className="px-4 pt-3 pb-20 text-caption text-ink-3">
        Sample data for match “{matchId}”. The live feed is not connected yet.
      </p>
      {!desktop && <AskSheet />}
    </div>
  )
}
