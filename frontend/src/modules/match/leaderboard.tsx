import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { CallResult, Leaderboard as Table, LeaderboardEntry } from './fan-api'
import { CallChip } from './over-strip'

interface LeaderboardProps {
  table: Table | undefined
  loading: boolean
  failed: boolean
  retry: () => void
}

interface RowData {
  rank: number
  name: string
  points: number
  lastCalls: CallResult[]
  you: boolean
}

/** The table while it loads: rows in the shape of table rows (rank, name, call chips, points). */
function TableSkeleton() {
  return (
    <div>
      <span role="status" className="sr-only">
        Loading the table…
      </span>
      <ul aria-hidden="true" className="flex flex-col">
        {['w-24', 'w-32', 'w-20', 'w-28', 'w-24'].map((width, i) => (
          <li key={i} className="grid min-h-11 grid-cols-[2rem_1fr_6.25rem_3rem] items-center gap-x-3 border-b border-border px-4">
            <Skeleton className="h-3 w-4" />
            <Skeleton className={`h-3.5 ${width}`} />
            <div className="flex gap-1">
              {[0, 1, 2].map((c) => (
                <Skeleton key={c} className="size-5.5 rounded-full" />
              ))}
            </div>
            <Skeleton className="ml-auto h-3.5 w-6" />
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Live table: exact points and each fan's last calls as chips. Updated after every over. */
export function Leaderboard({ table, loading, failed, retry }: LeaderboardProps) {
  const rows: RowData[] = table?.leaderboard ?? []
  const you = table?.you && !rows.some((r) => r.you) ? { ...table.you, name: 'You', you: true } : null
  return (
    <section aria-labelledby="table-heading" className="flex flex-col">
      <div className="flex items-baseline justify-between px-4 pt-3 pb-2">
        <h2 id="table-heading" className="text-caption font-semibold tracking-[0.06em] text-ink-2 uppercase">
          Table
        </h2>
        {table && table.totalFans > 0 && (
          <p className="text-xs text-ink-3 tabular-nums">
            {table.totalFans.toLocaleString('en-IN')} {table.totalFans === 1 ? 'fan' : 'fans'} on the table
          </p>
        )}
      </div>

      {failed ? (
        <div className="flex flex-col items-start gap-3 px-4 py-6">
          <p className="text-ink-2">The table didn’t load.</p>
          <Button variant="outline" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : loading ? (
        <TableSkeleton />
      ) : rows.length === 0 ? (
        <p className="px-4 py-6 text-ink-3">No over scored yet. Call the next over to get on the table.</p>
      ) : (
        <>
          <div
            aria-hidden="true"
            className="grid grid-cols-[2rem_1fr_6.25rem_3rem] gap-x-3 border-b border-border px-4 pb-1.5 text-caption tracking-[0.06em] text-ink-3 uppercase"
          >
            <span>#</span>
            <span>Fan</span>
            <span>Last calls</span>
            <span className="text-right">Pts</span>
          </div>
          <ol aria-label="Leaderboard" className="flex flex-col">
            {rows.map((row, i) => (
              // Tied fans share a rank, so the rank alone is not a key.
              <Row key={`${i}-${row.name}`} row={row} />
            ))}
          </ol>
          {you && (
            <ol aria-label="Your position" className="mt-2 border-t border-rule-strong">
              <Row row={you} />
            </ol>
          )}
        </>
      )}
    </section>
  )
}

function Row({ row }: { row: RowData | LeaderboardEntry }) {
  return (
    <li
      className={`grid min-h-11 grid-cols-[2rem_1fr_6.25rem_3rem] items-center gap-x-3 border-b border-border px-4 ${
        row.you ? 'bg-stand-raised shadow-[inset_2px_0_0_var(--live)]' : ''
      }`}
    >
      <span className="text-xs text-ink-3 tabular-nums">{row.rank}</span>
      <span className={`truncate ${row.you ? 'font-semibold text-sightscreen' : 'text-ink-2'}`}>
        {row.name}
        {row.you && row.name !== 'You' && <span className="sr-only"> (you)</span>}
      </span>
      <span role="group" className="flex gap-1" aria-label="Last calls, oldest first">
        {row.lastCalls.map((result, i) => (
          <CallChip key={i} result={result} />
        ))}
      </span>
      <span className="text-right font-semibold text-sightscreen tabular-nums">{row.points}</span>
    </li>
  )
}
