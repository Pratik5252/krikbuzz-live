import { useState } from 'react'
import { useParams } from 'react-router'
import { AppHeader } from '@/components/app-header'
import { useRequireAuth } from '@/modules/auth/auth-sheet-context'

/*
 * PLACEHOLDER until the match centre is built (live feed, M2/M3). The score is
 * static and the pick is kept only in this component: it exists to exercise the
 * sign-in-when-you-act flow (D34). Replace it with the real page.
 */

const BUCKETS = [
  { value: '0-5', label: 'Tight over' },
  { value: '6-10', label: 'Par over' },
  { value: '11+', label: 'Big over' },
] as const
type Bucket = (typeof BUCKETS)[number]['value']

export function MatchPage() {
  const { matchId } = useParams()
  const requireAuth = useRequireAuth()
  const [pick, setPick] = useState<Bucket | null>(null)

  function choose(bucket: Bucket): void {
    requireAuth(
      { action: 'call this over', detail: `Your pick of ${bucket} runs for over 17 is kept until you're in.` },
      () => setPick(bucket),
    )
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col">
      <AppHeader />

      <main className="flex flex-1 flex-col gap-8 px-4 pb-10">
        <section aria-label="Score" className="flex flex-col gap-4 pt-4">
          <span className="inline-flex w-fit items-center gap-2 rounded-full bg-live px-2.5 py-1 text-xs font-semibold text-live-foreground">
            {/* The one ambient motion on the page: it says the match is live. */}
            <span className="relative flex size-2" aria-hidden="true">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-live-foreground/60" />
              <span className="relative inline-flex size-2 rounded-full bg-live-foreground" />
            </span>
            Live
          </span>
          <div className="flex items-end justify-between gap-4 border-b border-pitch/40 pb-4">
            <div>
              <p className="text-sm text-muted-foreground">India, batting</p>
              <p className="font-heading text-6xl leading-none font-bold tabular-nums">142/3</p>
            </div>
            <p className="pb-1 text-right text-sm text-muted-foreground">
              <span className="font-heading text-2xl font-bold text-foreground tabular-nums">16.2</span> overs
              <br />
              Australia 168/7
            </p>
          </div>
          <p className="text-xs text-muted-foreground">Sample score for match “{matchId}”. The live feed is not connected yet.</p>
        </section>

        <section aria-labelledby="predict-heading" className="flex flex-col gap-3">
          <h2 id="predict-heading" className="text-2xl font-bold tracking-tight">
            How many runs in over 17?
          </h2>
          {/* One control with three options, not three cards: it is a single decision. */}
          <div role="group" aria-label="Runs in over 17" className="grid grid-cols-3 gap-1 rounded-2xl bg-card p-1">
            {BUCKETS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={pick === value}
                onClick={() => choose(value)}
                className="group flex min-h-20 flex-col items-center justify-center gap-0.5 rounded-xl outline-none transition-[background-color,color,transform] duration-150 ease-out hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/60 active:scale-[0.97] aria-pressed:bg-live aria-pressed:text-live-foreground"
              >
                <span className="font-heading text-3xl leading-none font-bold tabular-nums">{value}</span>
                <span className="text-xs text-muted-foreground group-aria-pressed:text-live-foreground/75">{label}</span>
              </button>
            ))}
          </div>
          <p aria-live="polite" className="min-h-5 text-sm text-muted-foreground">
            {pick && `You picked ${pick}. It locks when the over starts.`}
          </p>
        </section>
      </main>
    </div>
  )
}
