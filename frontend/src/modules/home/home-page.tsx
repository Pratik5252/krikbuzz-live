import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AppHeader } from '@/components/app-header'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/modules/auth/auth-store'
import { matchesQuery } from '@/modules/match/live-match'
import { CardSkeleton, FinishedMatchCard, LiveMatchCard } from './match-card'

/*
 * `/`: match cards for everyone, the match being bowled first and finished
 * ones below. Opening a match needs an account; the cards do not.
 */

const SECTION_HEAD = 'text-caption font-semibold tracking-[0.06em] text-ink-2 uppercase'
/** Finished cards added each time the end of the list comes into view. */
const PAGE = 4

/**
 * Grows `shown` by `PAGE` while the sentinel is on screen, so the list fills
 * the screen first and grows as the fan scrolls. The observer is recreated
 * after each step: if the sentinel is still visible, it fires again.
 */
function useGrowOnScroll(total: number) {
  const sentinel = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(PAGE)
  useEffect(() => {
    const element = sentinel.current
    if (!element || shown >= total) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setShown((n) => n + PAGE)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [shown, total])
  return [sentinel, shown] as const
}

export function HomePage() {
  const auth = useAuth()
  const matches = useQuery(matchesQuery())
  const live = matches.data?.filter((m) => m.status !== 'COMPLETED') ?? []
  const finished = matches.data?.filter((m) => m.status === 'COMPLETED') ?? []
  const [sentinel, shown] = useGrowOnScroll(finished.length)

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 pt-4 pb-16 lg:px-6 lg:pt-6">
        {auth.status === 'signed-out' && (
          <p className="text-sm text-ink-2">
            Scores are open to everyone. Sign in to follow a match ball by ball, call each over and chat with other fans.
          </p>
        )}

        {matches.isPending ? (
          <div role="status" aria-label="Loading matches" className="flex flex-col gap-6">
            <CardSkeleton tall />
            <CardSkeleton />
          </div>
        ) : matches.isError ? (
          <div className="flex flex-col items-start gap-3 py-10">
            <h1 className="text-h2 font-semibold">Couldn’t load the matches</h1>
            <p className="text-ink-2">The match centre didn’t answer. Check your connection and try again.</p>
            <Button onClick={() => void matches.refetch()}>Try again</Button>
          </div>
        ) : matches.data.length === 0 ? (
          <div className="flex flex-col gap-2 py-10">
            <h1 className="text-h2 font-semibold">No matches yet</h1>
            <p className="text-ink-2">The next match shows up here as soon as it starts.</p>
          </div>
        ) : (
          <>
            <h1 className="sr-only">Matches</h1>
            {live.length > 0 && (
              <section aria-labelledby="live-heading" className="flex flex-col gap-2">
                <h2 id="live-heading" className={SECTION_HEAD}>
                  On now
                </h2>
                <ul className="flex flex-col gap-3">
                  {live.map((m) => (
                    <li key={m.id}>
                      <LiveMatchCard match={m} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {finished.length > 0 && (
              <section aria-labelledby="earlier-heading" className="flex flex-col gap-2">
                <h2 id="earlier-heading" className={SECTION_HEAD}>
                  Earlier matches
                </h2>
                <ul className="grid gap-3 sm:grid-cols-2">
                  {finished.slice(0, shown).map((m) => (
                    <FinishedMatchCard key={m.id} match={m} />
                  ))}
                </ul>
                {/* More cards are added when this comes into view. */}
                {shown < finished.length && <div ref={sentinel} aria-hidden="true" className="h-px" />}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  )
}
