import { CallChip } from './over-strip'
import type { TableRow } from './sample-match'

interface LeaderboardProps {
  rows: TableRow[]
  you: TableRow | null
  totalFans: number
}

/** Live table: exact points and each fan's last calls as chips. */
export function Leaderboard({ rows, you, totalFans }: LeaderboardProps) {
  const youInTop = you && rows.some((r) => r.rank === you.rank)
  return (
    <section aria-labelledby="table-heading" className="flex flex-col">
      <div className="flex items-baseline justify-between px-4 pt-3 pb-2">
        <h2 id="table-heading" className="text-caption font-semibold tracking-[0.06em] text-ink-2 uppercase">
          Table
        </h2>
        <p className="text-xs text-ink-3 tabular-nums">{totalFans.toLocaleString('en-IN')} fans calling</p>
      </div>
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
        {rows.map((row) => (
          <Row key={row.rank} row={row} />
        ))}
      </ol>
      {you && !youInTop && (
        <ol aria-label="Your position" className="mt-2 border-t border-rule-strong">
          <Row row={you} />
        </ol>
      )}
    </section>
  )
}

function Row({ row }: { row: TableRow }) {
  return (
    <li
      className={`grid min-h-11 grid-cols-[2rem_1fr_6.25rem_3rem] items-center gap-x-3 border-b border-border px-4 ${
        row.you ? 'bg-stand-raised shadow-[inset_2px_0_0_var(--floodlight)]' : ''
      }`}
    >
      <span className="text-xs text-ink-3 tabular-nums">{row.rank}</span>
      <span className={`truncate ${row.you ? 'font-semibold text-sightscreen' : 'text-ink-2'}`}>{row.name}</span>
      <span role="group" className="flex gap-1" aria-label="Last calls, oldest first">
        {row.lastCalls.map((result, i) => (
          <CallChip key={i} result={result} />
        ))}
      </span>
      <span className="text-right font-semibold text-sightscreen tabular-nums">{row.points}</span>
    </li>
  )
}
