import { Lock, Timer } from 'lucide-react'
import { RadioGroup } from 'radix-ui'
import { BUCKETS, type Bucket, type CallResult, type OpenOver } from './fan-api'

/** Runs at which the meter is full; 11+ fills from 11 to here. */
const METER_MAX = 16
const BAND_WIDTH: Record<Bucket, number> = { '0-5': 6, '6-10': 5, '11+': 5 }

/** The over being bowled (or just finished), with the fan's call for it. */
export interface CurrentOver {
  over: number
  runsSoFar: number
  call: Bucket | null
  /** Set once the over is scored. */
  points: CallResult | null
  done: boolean
}

interface CallOverCardProps {
  /** The over open for calls; null while play is paused or once no over is left. */
  open: OpenOver | null
  /** Why `open` is null: play stopped for now, or the match has no over left. */
  paused: boolean
  /** True when the open over is the first of the chase. */
  chase: boolean
  /** Legal balls before the open over starts and locks. */
  ballsLeft: number
  /** The fan's call for the open over, once made. Calls are final. */
  call: Bucket | null
  /** The bucket being sent, until the server answers. */
  sending: Bucket | null
  error: string | null
  onPick: (bucket: Bucket) => void
  current: CurrentOver | null
}

/**
 * Pinned at the top of the feed: call the next over's runs bucket while
 * the current over plays out on the runs meter. One tap is the call.
 */
export function CallOverCard({ open, paused, chase, ballsLeft, call, sending, error, onPick, current }: CallOverCardProps) {
  const headingId = 'call-over-heading'
  const chosen = call ?? sending
  const title = !open ? (paused ? 'Calls paused' : 'Calls closed') : chase ? `Call over ${open.over} of the chase` : `Call over ${open.over}`
  return (
    <section aria-labelledby={headingId} className="rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between gap-3 px-3 pt-3">
        <h2 id={headingId} className="text-caption font-semibold tracking-[0.06em] text-ink-2 uppercase">
          {title}
        </h2>
        {open && (
          <p className="flex items-center gap-1 text-xs text-ink-3 tabular-nums">
            <Timer className="size-3.5" aria-hidden="true" />
            {ballsLeft === 0 ? 'Locks at the next ball' : `Open for ${ballsLeft} more ${ballsLeft === 1 ? 'ball' : 'balls'}`}
          </p>
        )}
      </div>

      {open ? (
        <>
          <RadioGroup.Root
            aria-labelledby={headingId}
            value={chosen ?? ''}
            onValueChange={(value) => onPick(value as Bucket)}
            disabled={chosen !== null}
            className="grid grid-cols-3 gap-1.5 px-3 pt-2.5"
          >
            {BUCKETS.map(({ value, label }) => (
              <RadioGroup.Item
                key={value}
                value={value}
                aria-label={`${value} runs, ${label.toLowerCase()} over`}
                className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-md border border-border bg-stand-raised outline-none transition-[background-color,border-color,transform,opacity] duration-150 ease-broadcast hover:bg-stand-high focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card active:scale-[0.97] disabled:cursor-default disabled:hover:bg-stand-raised disabled:active:scale-100 data-[state=checked]:border-live data-[state=checked]:bg-stand-high data-[disabled]:data-[state=unchecked]:opacity-50"
              >
                <span className="font-display text-h2 leading-none font-bold tabular-nums">{value}</span>
                <span className="text-caption text-ink-3">{label}</span>
              </RadioGroup.Item>
            ))}
          </RadioGroup.Root>

          <p aria-live="polite" className={`px-3 pt-2 pb-3 text-xs ${error ? 'text-destructive' : 'text-ink-3'}`}>
            {error ? (
              error
            ) : call ? (
              <>
                <span className="font-medium text-ink-2">Your call: {call}.</span> It’s locked in.
              </>
            ) : sending ? (
              `Calling ${sending}…`
            ) : (
              'One tap is your call. Right bucket scores 10, the one next to it 3.'
            )}
          </p>
        </>
      ) : (
        <p className="px-3 pt-2 pb-3 text-xs text-ink-3">
          {paused ? 'Play is stopped. Calls open again when the next ball is on its way.' : 'There is no over left to call in this match.'}
        </p>
      )}

      {current && (
        <div className="flex flex-col gap-2 border-t border-border px-3 py-2.5">
          <div className="flex items-center justify-between gap-3 text-xs">
            <p className="flex min-w-0 items-center gap-1.5 text-ink-3">
              <Lock className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                Over {current.over} {current.done ? 'done' : 'locked'}
                {current.call && (
                  <>
                    {' · '}
                    <span className="text-ink-2">
                      your call <span className="font-semibold text-sightscreen tabular-nums">{current.call}</span>
                      {current.points !== null && <span className="tabular-nums">, {current.points} pts</span>}
                    </span>
                  </>
                )}
              </span>
            </p>
            <p className="shrink-0 text-ink-2 tabular-nums">
              <span className="font-semibold text-sightscreen">{current.runsSoFar}</span> {current.done ? 'runs' : 'so far'}
            </p>
          </div>
          <RunsMeter runs={current.runsSoFar} pick={current.call} label={`Over ${current.over}: ${current.runsSoFar} runs ${current.done ? '' : 'so far'}`.trim()} />
        </div>
      )}
    </section>
  )
}

/** Three bucket bands with a marker at the runs scored so far in the over. */
function RunsMeter({ runs, pick, label }: { runs: number; pick: Bucket | null; label: string }) {
  const at = (Math.min(runs, METER_MAX) / METER_MAX) * 100
  return (
    <div role="meter" className="overflow-x-clip" aria-label={label} aria-valuemin={0} aria-valuemax={METER_MAX} aria-valuenow={Math.min(runs, METER_MAX)}>
      <div className="relative flex h-1.5 gap-0.5">
        {BUCKETS.map(({ value }) => (
          <span
            key={value}
            style={{ flexGrow: BAND_WIDTH[value] }}
            className={`basis-0 rounded-sm ${value === pick ? 'bg-ink-3' : 'bg-stand-high'}`}
          />
        ))}
        {/* Full-width layer moved by transform, so the marker animates without layout. */}
        <span
          aria-hidden="true"
          style={{ transform: `translateX(${at}%)` }}
          className="pointer-events-none absolute inset-x-0 -top-1 transition-transform duration-200 ease-broadcast"
        >
          <span className="block h-3.5 w-0.5 -translate-x-1/2 rounded-full bg-sightscreen" />
        </span>
      </div>
      <div aria-hidden="true" className="mt-1 flex gap-0.5 text-caption text-ink-3 tabular-nums">
        {BUCKETS.map(({ value }) => (
          <span key={value} style={{ flexGrow: BAND_WIDTH[value] }} className={`basis-0 ${value === pick ? 'font-medium text-ink-2' : ''}`}>
            {value}
          </span>
        ))}
      </div>
    </div>
  )
}
