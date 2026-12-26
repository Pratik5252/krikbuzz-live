import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AppHeader } from '@/components/app-header'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiError } from '@/lib/api'
import { useAuth } from '@/modules/auth/auth-store'
import { DEFAULT_NEXT } from '@/modules/auth/safe-next'
import { matchQuery, scoreView, type MatchSummary } from '@/modules/match/live-match'
import {
  adminMatchesQuery,
  createMatch,
  paceText,
  simulate,
  simulationState,
  teamsQuery,
  type Format,
  type NewMatch,
  type Pace,
  type SimulateAction,
} from './admin-api'

/*
 * The admin's home: every match the simulator knows, with controls to start,
 * pause, re-pace and restart it, and a form for a new one. Fans never see it;
 * the server checks the admin role on every control as well.
 */

const SELECT =
  'h-11 w-full rounded-sm border border-input bg-field px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50'

/** The message to show for a failed call: the server's own words when it sent some. */
function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Your session ended. Sign in again.'
    if (error.status === 403) return 'Only admins can control matches.'
    return error.details[0] ?? error.message
  }
  return 'Something went wrong. Try again.'
}

/** `/admin`: signed-out visitors go to sign in, fans to the match. */
export function AdminRoute() {
  const auth = useAuth()
  const location = useLocation()
  if (auth.status === 'loading') return <AdminFrame busy title="Checking your account…" />
  if (auth.status === 'signed-out') return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />
  if (auth.user.role !== 'admin') {
    return (
      <AdminFrame title="Admins only">
        <p className="text-ink-2">The simulator controls are for admins. The live match is open to everyone.</p>
        <Button asChild size="lg" className="mt-2 self-start">
          <Link to={DEFAULT_NEXT}>Go to the live match</Link>
        </Button>
      </AdminFrame>
    )
  }
  return <AdminPage />
}

function AdminFrame({ title, busy = false, children }: { title: string; busy?: boolean; children?: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-3 px-4 pb-24">
        <h1 role={busy ? 'status' : undefined} className={busy ? 'text-ink-2' : 'text-h1 font-semibold'}>
          {title}
        </h1>
        {children}
      </main>
    </div>
  )
}

function AdminPage() {
  const matches = useQuery(adminMatchesQuery)

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <main className="mx-auto grid w-full max-w-screen-xl flex-1 gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:px-6">
        <section aria-labelledby="matches-heading" className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h1 id="matches-heading" className="text-h1 font-semibold tracking-tight">
              Simulator
            </h1>
            <p className="text-ink-2">Start, pause, pace and restart matches. Fans follow them on the match page.</p>
          </div>

          {matches.isPending && (
            <p role="status" className="py-6 text-ink-3">
              Loading matches…
            </p>
          )}
          {matches.isError && (
            <div className="flex flex-col items-start gap-3 py-6">
              <p className="text-ink-2">The match list didn’t load. {errorText(matches.error)}</p>
              <Button variant="outline" onClick={() => void matches.refetch()}>
                Try again
              </Button>
            </div>
          )}
          {matches.isSuccess && matches.data.length === 0 && (
            <p className="py-6 text-ink-3">No matches yet. Create one with the form.</p>
          )}
          {matches.isSuccess && (
            <ul className="flex flex-col gap-2">
              {matches.data.map((match) => (
                <MatchControls key={match.id} match={match} />
              ))}
            </ul>
          )}
        </section>

        <NewMatchForm />
      </main>
    </div>
  )
}

/** The score line for a match: live figures while it is bowled, the result once it ends. */
function ScoreLine({ match, bowling }: { match: MatchSummary; bowling: boolean }) {
  const detail = useQuery({
    ...matchQuery(match.id),
    staleTime: 0,
    refetchInterval: bowling ? 5000 : false,
    enabled: match.status !== 'UPCOMING',
  })
  if (match.status === 'UPCOMING') return <p className="text-xs text-ink-3">Not started</p>
  if (!detail.data) return <p className="text-xs text-ink-3">Loading score…</p>
  const score = scoreView(detail.data, undefined)
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-ink-2">
      <span>{score.batting.code}</span>
      <span className="font-display text-h2 font-semibold text-sightscreen tabular-nums">
        {score.runs}/{score.wickets}
      </span>
      <span className="tabular-nums">({score.overs} ov)</span>
      {score.result && <span className="font-semibold text-sightscreen">{score.result.text}</span>}
    </p>
  )
}

function MatchControls({ match }: { match: MatchSummary }) {
  const queryClient = useQueryClient()
  const { label, bowling } = simulationState(match)
  const [confirmRestart, setConfirmRestart] = useState(false)
  const [format, setFormat] = useState<Format>(match.format)
  const [pace, setPace] = useState<Pace>({})

  const control = useMutation({
    mutationFn: ({ action, options }: { action: SimulateAction; options?: Pace & { format?: Format } }) =>
      simulate(match.id, action, options),
    onSuccess: async () => {
      setConfirmRestart(false)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminMatchesQuery.queryKey }),
        queryClient.invalidateQueries({ queryKey: matchQuery(match.id).queryKey }),
      ])
    },
  })
  const busy = control.isPending
  const [teamA, teamB] = match.teams

  return (
    <li className="flex flex-col gap-3 rounded-[10px] border border-border bg-stand p-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="font-semibold">
            {teamA.code} v {teamB.code} <span className="font-normal text-ink-3">· {match.format}</span>
          </h2>
          <p className="text-xs text-ink-3">
            <span className="font-mono">{match.slug}</span>
            {match.simulation && <> · ball every {paceText(match.simulation)}</>}
          </p>
        </div>
        <p className={`text-xs font-semibold ${bowling ? 'text-live' : 'text-ink-2'}`}>{label}</p>
      </div>

      <ScoreLine match={match} bowling={bowling} />

      <div className="flex flex-wrap items-center gap-2">
        {match.status !== 'COMPLETED' &&
          (bowling ? (
            <Button variant="secondary" disabled={busy} onClick={() => control.mutate({ action: 'stop' })}>
              Pause
            </Button>
          ) : (
            <Button variant="secondary" disabled={busy} onClick={() => control.mutate({ action: 'start' })}>
              {match.status === 'UPCOMING' ? 'Start' : 'Resume'}
            </Button>
          ))}
        {!confirmRestart && (
          <Button variant="ghost" disabled={busy} onClick={() => setConfirmRestart(true)}>
            {match.status === 'COMPLETED' ? 'Play again' : 'Restart'}
          </Button>
        )}
        <Button asChild variant="ghost">
          <Link to={`/matches/${match.id}`}>Watch</Link>
        </Button>
      </div>

      {confirmRestart && (
        <div className="flex flex-col gap-2 rounded-sm border border-rule-strong p-3">
          <p className="text-sm text-ink-2">
            {match.status === 'COMPLETED'
              ? 'Start a new match with these teams under the same name.'
              : 'Abandon this match and start a new one with these teams. Its balls stay stored.'}
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`format-${match.id}`} className="text-xs text-ink-2">
                Format
              </Label>
              <select
                id={`format-${match.id}`}
                className={`${SELECT} w-28`}
                value={format}
                onChange={(e) => setFormat(e.target.value as Format)}
              >
                <option value="T20">T20</option>
                <option value="ODI">ODI</option>
              </select>
            </div>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => control.mutate({ action: 'restart', options: { format: format === match.format ? undefined : format } })}
            >
              {match.status === 'COMPLETED' ? 'Start new match' : 'Abandon and restart'}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setConfirmRestart(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {match.status !== 'COMPLETED' && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            control.mutate({ action: 'start', options: pace })
          }}
        >
          <PaceFields id={match.id} pace={pace} onChange={setPace} />
          <Button type="submit" variant="outline" disabled={busy || (pace.minDelayMs === undefined && pace.maxDelayMs === undefined)}>
            {bowling ? 'Set pace' : 'Set pace and bowl'}
          </Button>
        </form>
      )}

      {control.isError && (
        <p role="alert" className="text-sm text-ball-wicket">
          {errorText(control.error)}
        </p>
      )}
    </li>
  )
}

/** Seconds between balls, entered in seconds and sent in milliseconds. Empty keeps the current value. */
function PaceFields({ id, pace, onChange }: { id: string; pace: Pace; onChange: (pace: Pace) => void }) {
  const toMs = (value: string) => (value === '' ? undefined : Math.round(Number(value) * 1000))
  const toS = (ms: number | undefined) => (ms === undefined ? '' : String(ms / 1000))
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`min-${id}`} className="text-xs text-ink-2">
          Fastest gap (s)
        </Label>
        <Input
          id={`min-${id}`}
          type="number"
          inputMode="decimal"
          min={0.5}
          max={60}
          step={0.1}
          placeholder="2"
          className="w-28 tabular-nums"
          value={toS(pace.minDelayMs)}
          onChange={(e) => onChange({ ...pace, minDelayMs: toMs(e.target.value) })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`max-${id}`} className="text-xs text-ink-2">
          Slowest gap (s)
        </Label>
        <Input
          id={`max-${id}`}
          type="number"
          inputMode="decimal"
          min={0.5}
          max={60}
          step={0.1}
          placeholder="2.8"
          className="w-28 tabular-nums"
          value={toS(pace.maxDelayMs)}
          onChange={(e) => onChange({ ...pace, maxDelayMs: toMs(e.target.value) })}
        />
      </div>
    </>
  )
}

function NewMatchForm() {
  const queryClient = useQueryClient()
  const teams = useQuery(teamsQuery)
  const [teamA, setTeamA] = useState('')
  const [teamB, setTeamB] = useState('')
  const [format, setFormat] = useState<Format>('T20')
  const [slug, setSlug] = useState('')
  const [start, setStart] = useState(true)
  const [pace, setPace] = useState<Pace>({})

  const codes = teams.data?.map((t) => t.code) ?? []
  const a = teamA || codes[0] || ''
  const b = teamB || codes.find((c) => c !== a) || ''

  const create = useMutation({
    mutationFn: (input: NewMatch) => createMatch(input),
    onSuccess: async () => {
      setSlug('')
      setPace({})
      await queryClient.invalidateQueries({ queryKey: adminMatchesQuery.queryKey })
    },
  })

  function submit(event: FormEvent): void {
    event.preventDefault()
    create.mutate({ teamA: a, teamB: b, format, slug: slug.trim() || undefined, start, ...pace })
  }

  return (
    <section aria-labelledby="new-match-heading" className="self-start rounded-[10px] border border-border bg-stand p-3">
      <h2 id="new-match-heading" className="text-caption font-semibold tracking-[0.06em] text-ink-2 uppercase">
        New match
      </h2>
      {teams.isError ? (
        <p className="mt-3 text-sm text-ink-2">The teams didn’t load. {errorText(teams.error)}</p>
      ) : (
        <form className="mt-3 flex flex-col gap-3" onSubmit={submit}>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ['team-a', 'Team', a, setTeamA],
                ['team-b', 'Against', b, setTeamB],
              ] as const
            ).map(([id, label, value, set]) => (
              <div key={id} className="flex flex-col gap-1.5">
                <Label htmlFor={id} className="text-xs text-ink-2">
                  {label}
                </Label>
                <select id={id} className={SELECT} value={value} disabled={!teams.data} onChange={(e) => set(e.target.value)}>
                  {teams.data?.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.code} · {t.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <p className="-mt-1 text-xs text-ink-3">The toss decides who bats first; the order here only names the match.</p>

          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="format" className="text-xs text-ink-2">
                Format
              </Label>
              <select id="format" className={SELECT} value={format} onChange={(e) => setFormat(e.target.value as Format)}>
                <option value="T20">T20 · 20 overs</option>
                <option value="ODI">ODI · 50 overs</option>
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="slug" className="text-xs text-ink-2">
                Name in the link
              </Label>
              <Input
                id="slug"
                value={slug}
                placeholder={a && b ? `${a}-v-${b}`.toLowerCase() : 'ind-v-aus'}
                onChange={(e) => setSlug(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <PaceFields id="new" pace={pace} onChange={setPace} />
          </div>

          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-floodlight" checked={start} onChange={(e) => setStart(e.target.checked)} />
            Start bowling at once
          </label>

          {a === b && a !== '' && <p className="text-sm text-ink-2">Pick two different teams.</p>}
          {create.isError && (
            <p role="alert" className="text-sm text-ball-wicket">
              {errorText(create.error)}
            </p>
          )}
          {create.isSuccess && (
            <p role="status" className="text-sm text-call-hit">
              Created {create.data.match.slug}.
            </p>
          )}

          <Button type="submit" size="lg" disabled={create.isPending || !a || !b || a === b}>
            Create match
          </Button>
        </form>
      )}
    </section>
  )
}
