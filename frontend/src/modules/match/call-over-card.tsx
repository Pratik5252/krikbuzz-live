import { useState } from 'react'
import { ChevronDown, ChevronUp, Lock, Timer } from 'lucide-react'
import { RadioGroup } from 'radix-ui'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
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
            {lockText(ballsLeft)}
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

/** Words for when the open over locks. */
function lockText(ballsLeft: number): string {
  return ballsLeft === 0 ? 'Locks at the next ball' : `Open for ${ballsLeft} more ${ballsLeft === 1 ? 'ball' : 'balls'}`
}

/** Remembers whether the fan minimised the floating call card. */
const DOCK_MIN_KEY = 'krikbuzz.callDockMinimised'

/** One line for the minimised card: what matters about calls right now. */
function dockSummary({ open, paused, ballsLeft, call, sending, current }: CallOverCardProps): string {
  if (open && (call ?? sending)) return `Over ${open.over} · your call ${call ?? sending}`
  if (open) return `Call over ${open.over} · ${ballsLeft === 0 ? 'locks next ball' : `${ballsLeft} ${ballsLeft === 1 ? 'ball' : 'balls'} left`}`
  if (paused) return 'Calls paused'
  if (current) return `Over ${current.over} · ${current.runsSoFar} so far`
  return 'Over calls'
}

/**
 * Mobile: the over call as a card floating above the bottom bar, over the
 * feed. It shows only what the moment needs: before the fan calls, the three
 * buckets; after, one line with their call and when it locks. The over being
 * bowled shows its runs meter only when the fan called it. The fan can
 * minimise it to a small pill (remembered); the pill shows a dot while an
 * over is open and not yet called. Hidden once no over is left to call.
 */
export function CallOverDock(props: CallOverCardProps) {
  const { open, paused, chase, ballsLeft, call, sending, error, onPick, current } = props
  const headingId = 'call-over-dock-heading'
  const [minimised, setMinimised] = useState(() => localStorage.getItem(DOCK_MIN_KEY) === 'true')
  const chosen = call ?? sending
  const showCurrent = current !== null && current.call !== null
  if (!open && !paused && !showCurrent) return null

  function toggle(next: boolean): void {
    setMinimised(next)
    localStorage.setItem(DOCK_MIN_KEY, String(next))
  }

  if (minimised) {
    const waiting = open !== null && chosen === null
    return (
      <button
        type="button"
        aria-expanded="false"
        aria-label={`Show over calls: ${dockSummary(props)}`}
        onClick={() => toggle(false)}
        className="absolute right-3 bottom-3 z-10 flex h-10 origin-bottom-right animate-pop-in items-center gap-2 rounded-full border border-rule-strong bg-stand-high pr-3 pl-3.5 text-xs font-medium text-sightscreen shadow-lg outline-none transition-transform duration-150 ease-broadcast focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97]"
      >
        {waiting && <span aria-hidden="true" className="size-1.5 animate-live-pulse rounded-full bg-live" />}
        <span className="tabular-nums">{dockSummary(props)}</span>
        <ChevronUp aria-hidden="true" className="size-4 text-ink-3" />
      </button>
    )
  }

  // One header line carries the state, so the card has no separate title row.
  const title = open
    ? chosen === null
      ? chase
        ? `Call over ${open.over} of the chase`
        : `Call over ${open.over}`
      : null
    : paused
      ? 'Calls paused'
      : 'Over calls'

  return (
    <section
      aria-labelledby={headingId}
      className="absolute inset-x-3 bottom-3 z-10 flex animate-rise-in flex-col gap-2.5 rounded-xl border border-rule-strong bg-stand px-3 pt-2 pb-3 shadow-lg"
    >
      <div aria-live="polite" className="-mr-1.5 flex min-h-8 items-center justify-between gap-2">
        <h2 id={headingId} className="min-w-0 truncate text-xs">
          {title !== null ? (
            <span className="text-caption font-semibold tracking-[0.06em] text-ink-2 uppercase">{title}</span>
          ) : (
            <span className="text-ink-3">
              Over {open?.over} ·{' '}
              {call ? (
                <>
                  your call <span className="font-semibold text-sightscreen tabular-nums">{call}</span>
                </>
              ) : (
                `calling ${sending}…`
              )}
            </span>
          )}
        </h2>
        <div className="flex shrink-0 items-center gap-1">
          {open && (
            <p className="flex items-center gap-1 text-xs text-ink-3 tabular-nums">
              <Timer className="size-3.5" aria-hidden="true" />
              {lockText(ballsLeft)}
            </p>
          )}
          <Button variant="ghost" size="icon-sm" aria-label="Minimise over calls" aria-expanded="true" onClick={() => toggle(true)}>
            <ChevronDown />
          </Button>
        </div>
      </div>

      {open && chosen === null && (
        <>
          <RadioGroup.Root
            aria-labelledby={headingId}
            value=""
            onValueChange={(value) => onPick(value as Bucket)}
            className="grid grid-cols-3 gap-1.5"
          >
            {BUCKETS.map(({ value, label }) => (
              <RadioGroup.Item
                key={value}
                value={value}
                aria-label={`${value} runs, ${label.toLowerCase()} over`}
                className="flex h-11 items-baseline justify-center gap-1.5 rounded-md border border-border bg-stand-raised pt-2.5 outline-none transition-[background-color,transform] duration-150 ease-broadcast hover:bg-stand-high focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-stand active:scale-[0.97]"
              >
                <span className="font-display text-lg leading-none font-bold tabular-nums">{value}</span>
                <span className="text-caption text-ink-3">{label}</span>
              </RadioGroup.Item>
            ))}
          </RadioGroup.Root>
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
        </>
      )}

      {showCurrent && (
        <div className={`flex flex-col gap-1.5 ${open && chosen === null ? 'border-t border-border pt-2.5' : ''}`}>
          <div className="flex items-center justify-between gap-3 text-xs">
            <p className="min-w-0 truncate text-ink-3">
              Over {current.over} · your call <span className="font-semibold text-sightscreen tabular-nums">{current.call}</span>
              {current.points !== null && <span className="text-ink-2 tabular-nums"> · {current.points} pts</span>}
            </p>
            <p className="shrink-0 text-ink-2 tabular-nums">
              <span className="font-semibold text-sightscreen">{current.runsSoFar}</span> {current.done ? 'runs' : 'so far'}
            </p>
          </div>
          <RunsMeter
            runs={current.runsSoFar}
            pick={current.call}
            compact
            label={`Over ${current.over}: ${current.runsSoFar} runs ${current.done ? '' : 'so far'}`.trim()}
          />
        </div>
      )}

      {!open && paused && !showCurrent && <p className="-mt-1 text-xs text-ink-3">They open again when the next ball is on its way.</p>}
    </section>
  )
}

/** The dock while the balls load. */
export function CallOverDockSkeleton() {
  return (
    <div aria-hidden="true" className="absolute inset-x-3 bottom-3 z-10 flex flex-col gap-2 rounded-xl border border-rule-strong bg-stand p-3">
      <div className="flex justify-between">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-3 w-28" />
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-11 rounded-md" />
        ))}
      </div>
    </div>
  )
}

/** Three bucket bands with a marker at the runs scored so far in the over. `compact` drops the labels under the bands. */
function RunsMeter({ runs, pick, label, compact = false }: { runs: number; pick: Bucket | null; label: string; compact?: boolean }) {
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
      <div aria-hidden="true" className={`mt-1 flex gap-0.5 text-caption text-ink-3 tabular-nums ${compact ? 'hidden' : ''}`}>
        {BUCKETS.map(({ value }) => (
          <span key={value} style={{ flexGrow: BAND_WIDTH[value] }} className={`basis-0 ${value === pick ? 'font-medium text-ink-2' : ''}`}>
            {value}
          </span>
        ))}
      </div>
    </div>
  )
}

/** The call card while the balls load, so the feed below does not jump when it appears. */
export function CallOverCardSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3">
      <div className="flex justify-between">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-3 w-20" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-14 rounded-md" />
        ))}
      </div>
    </div>
  )
}
