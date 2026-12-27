/*
 * The AI summary of a finished innings: one sentence and three highlights.
 * The Highlights view lists every finished innings, newest first; the
 * scorecard shows the summary at the top of the innings tab. It arrives on the
 * live socket when written; a fan who missed that reads it over HTTP, which
 * also retries a summary that failed.
 */
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api'
import { AiTag } from './ball-feed'
import { inningsSummaryQuery } from './live-match'

/** True when the server has summaries turned off: 503 with no time to come back. */
function switchedOff(error: unknown): boolean {
  return error instanceof ApiError && error.status === 503 && error.retryAfterS === null
}

/** Words for a summary that is not there, by status. */
function missingText(error: unknown): string {
  if (error instanceof ApiError && error.status === 0) return 'You’re offline, so the innings summary can’t load.'
  if (switchedOff(error)) return 'Innings summaries are switched off for this match.'
  return 'The innings summary isn’t ready yet. Check back in a minute.'
}

interface InningsSummaryProps {
  matchId: string
  innings: 1 | 2
  /** Team that batted, for the heading. */
  batting: string
}

function useInningsSummary(matchId: string, innings: 1 | 2) {
  return useQuery(inningsSummaryQuery(matchId, innings))
}

/** The sentence and highlights, or a skeleton, or why they are missing with a retry. */
function SummaryBody({ query }: { query: ReturnType<typeof useInningsSummary> }) {
  if (query.isPending) {
    return (
      <div className="flex flex-col gap-1.5" aria-hidden="true">
        <Skeleton className="h-3.5 w-11/12" />
        <Skeleton className="h-3 w-3/4" />
        <Skeleton className="h-3 w-2/3" />
        <Skeleton className="h-3 w-4/5" />
        <span role="status" className="sr-only">
          Loading the innings summary…
        </span>
      </div>
    )
  }
  if (query.data) {
    return (
      <>
        <p className="text-sightscreen">{query.data.summary}</p>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ink-2 marker:text-ink-3">
          {query.data.highlights.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
      </>
    )
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-ink-3">{missingText(query.error)}</p>
      <Button variant="secondary" size="sm" onClick={() => void query.refetch()} disabled={query.isFetching}>
        {query.isFetching ? 'Checking…' : 'Try again'}
      </Button>
    </div>
  )
}

/** One innings' summary as a card, for the Highlights view and the scorecard. */
export function InningsSummaryCard({ matchId, innings, batting }: InningsSummaryProps) {
  const query = useInningsSummary(matchId, innings)

  return (
    <section
      aria-label={`${batting} innings summary`}
      className="flex flex-col gap-2 rounded-lg border border-border bg-stand p-3"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-caption font-medium tracking-[0.06em] text-ink-3 uppercase">{batting} innings summary</h3>
        {query.data && <AiTag />}
      </div>
      <SummaryBody query={query} />
    </section>
  )
}

interface HighlightsPanelProps {
  matchId: string
  /** Finished innings, newest first. */
  finished: (1 | 2)[]
  /** Team code batting in each innings. */
  battingShort: Record<1 | 2, string>
  /** True while the balls are still loading, so nothing is known yet. */
  loading: boolean
}

/** The Highlights view: a summary card per finished innings, newest first. */
export function HighlightsPanel({ matchId, finished, battingShort, loading }: HighlightsPanelProps) {
  if (loading) {
    return (
      <div className="flex flex-col gap-2 p-4" aria-hidden="true">
        <Skeleton className="h-3 w-1/3" />
        <Skeleton className="h-3.5 w-11/12" />
        <Skeleton className="h-3 w-3/4" />
      </div>
    )
  }
  if (finished.length === 0) {
    return (
      <p className="px-4 py-10 text-center text-ink-3">
        Highlights appear here when an innings ends: a summary and three key moments.
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-3 p-4">
      {finished.map((innings) => (
        <InningsSummaryCard key={innings} matchId={matchId} innings={innings} batting={battingShort[innings]} />
      ))}
    </div>
  )
}
