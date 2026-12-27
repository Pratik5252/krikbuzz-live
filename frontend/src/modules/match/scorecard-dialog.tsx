import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Tabs } from 'radix-ui'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { InningsSummaryCard } from './innings-summary'
import { scorecardQuery, type InningsCard } from './scorecard'

interface ScorecardDialogProps {
  matchId: string
  /** The latest ball the page has: the card refetches when it changes. */
  lastSeq: number
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * The full scorecard in a popup: one tab per innings with the batting card,
 * extras and total, fall of wickets and the bowling card. Fetched only while
 * open, once per ball.
 */
export function ScorecardDialog({ matchId, lastSeq, open, onOpenChange }: ScorecardDialogProps) {
  const card = useQuery({ ...scorecardQuery(matchId, lastSeq), enabled: open })
  const innings = card.data?.innings ?? []
  const latest = innings.at(-1)?.number ?? 1
  // Follows the latest innings until the fan picks one.
  const [picked, setPicked] = useState<string | null>(null)
  const tab = picked ?? String(latest)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={card.data ? 'scorecard-summary' : undefined}>
        <div className="flex flex-col gap-0.5 border-b border-border px-4 pt-4 pb-3 pr-14">
          <DialogTitle>Scorecard</DialogTitle>
          {card.data && (
            <DialogDescription id="scorecard-summary">
              {card.data.match}, {card.data.format}. {card.data.result ?? card.data.toss}.
            </DialogDescription>
          )}
        </div>

        {card.isPending ? (
          <div className="flex flex-col gap-3 px-4 py-4">
            <span role="status" className="sr-only">
              Loading the scorecard…
            </span>
            <Skeleton className="h-8 w-48" />
            {['w-36', 'w-28', 'w-32', 'w-24', 'w-36', 'w-28'].map((width, i) => (
              <div key={i} aria-hidden="true" className="flex items-center justify-between gap-4">
                <Skeleton className={`h-3.5 ${width}`} />
                <Skeleton className="h-3.5 w-24" />
              </div>
            ))}
          </div>
        ) : card.isError ? (
          <div className="flex flex-col items-start gap-3 px-4 py-8">
            <p className="text-ink-2">The scorecard didn’t load. Check your connection and try again.</p>
            <Button variant="secondary" size="sm" onClick={() => void card.refetch()}>
              Try again
            </Button>
          </div>
        ) : innings.length === 0 ? (
          <p className="px-4 py-8 text-ink-2">No ball bowled yet. The scorecard fills in from the first delivery.</p>
        ) : (
          <Tabs.Root value={tab} onValueChange={setPicked} className="flex min-h-0 flex-1 flex-col">
            <Tabs.List aria-label="Innings" className="flex shrink-0 border-b border-border">
              {innings.map((inn) => (
                <Tabs.Trigger
                  key={inn.number}
                  value={String(inn.number)}
                  className="flex h-11 flex-1 items-center justify-center gap-2 text-sm font-medium text-ink-3 outline-none transition-colors duration-150 hover:text-ink-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[state=active]:text-sightscreen data-[state=active]:shadow-[inset_0_-2px_0_var(--live)]"
                >
                  <span>{inn.batting}</span>
                  <span className="tabular-nums">{inn.score}</span>
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            {innings.map((inn) => (
              <Tabs.Content key={inn.number} value={String(inn.number)} className="min-h-0 overflow-y-auto outline-none">
                <InningsPanel matchId={matchId} inn={inn} />
              </Tabs.Content>
            ))}
          </Tabs.Root>
        )}
      </DialogContent>
    </Dialog>
  )
}

const TH_BASE = 'px-2 py-2 text-caption font-medium tracking-[0.06em] text-ink-3 uppercase'
const TH = `${TH_BASE} text-right`
const TH_LEFT = `${TH_BASE} text-left`
const TD = 'px-2 py-2 text-right tabular-nums text-ink-2'

/** One innings: batting, extras and total, still to bat, fall of wickets, bowling, phases. */
function InningsPanel({ matchId, inn }: { matchId: string; inn: InningsCard }) {
  const onStrike = inn.current?.striker
  const notBatted = inn.yetToBat ?? inn.didNotBat ?? []
  const extras = [
    inn.extras.wides && `wd ${inn.extras.wides}`,
    inn.extras.noBalls && `nb ${inn.extras.noBalls}`,
    inn.extras.byes && `b ${inn.extras.byes}`,
    inn.extras.legByes && `lb ${inn.extras.legByes}`,
  ].filter(Boolean)

  return (
    <div className="flex flex-col gap-5 px-2 py-3 pb-[max(1rem,env(safe-area-inset-bottom))] lg:px-4">
      {inn.complete && <InningsSummaryCard matchId={matchId} innings={inn.number} batting={inn.batting} />}
      <table className="w-full text-sm">
        <caption className="sr-only">
          {inn.batting} batting, {inn.score} in {inn.overs} overs
        </caption>
        <thead className="border-b border-border">
          <tr>
            <th scope="col" className={TH_LEFT}>
              Batter
            </th>
            <th scope="col" className={TH}>
              R
            </th>
            <th scope="col" className={TH}>
              B
            </th>
            <th scope="col" className={TH}>
              4s
            </th>
            <th scope="col" className={TH}>
              6s
            </th>
            <th scope="col" className={TH}>
              SR
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {inn.battingCard.map((row) => {
            const notOut = row.status === 'not out'
            return (
              <tr key={row.name}>
                <th scope="row" className="px-2 py-2 text-left font-normal">
                  <span className={notOut ? 'font-semibold text-sightscreen' : 'text-ink-2'}>
                    {row.name}
                    {row.name === onStrike && (
                      <>
                        <span aria-hidden="true">*</span>
                        <span className="sr-only"> on strike</span>
                      </>
                    )}
                  </span>
                  <span className="block text-caption text-ink-3">{row.status}</span>
                </th>
                <td className={`${TD} font-semibold ${notOut ? 'text-sightscreen' : ''}`}>{row.runs}</td>
                <td className={TD}>{row.balls}</td>
                <td className={TD}>{row.fours}</td>
                <td className={TD}>{row.sixes}</td>
                <td className={TD}>{row.strikeRate.toFixed(2)}</td>
              </tr>
            )
          })}
        </tbody>
        <tfoot className="border-t border-border">
          <tr>
            <th scope="row" className="px-2 py-2 text-left font-normal text-ink-2">
              Extras
              {extras.length > 0 && <span className="text-ink-3"> ({extras.join(', ')})</span>}
            </th>
            <td colSpan={5} className={TD}>
              {inn.extras.total}
            </td>
          </tr>
          <tr>
            <th scope="row" className="px-2 py-2 text-left font-semibold text-sightscreen">
              Total
              <span className="font-normal text-ink-3">
                {' '}
                ({inn.overs} ov, RR {inn.runRate.toFixed(2)})
              </span>
            </th>
            <td colSpan={5} className={`${TD} font-display text-base font-semibold text-sightscreen`}>
              {inn.score}
            </td>
          </tr>
        </tfoot>
      </table>

      {inn.required && (
        <p className="px-2 text-xs text-ink-2">
          <span className="font-semibold text-sightscreen tabular-nums">Need {inn.required.runs}</span> off{' '}
          <span className="tabular-nums">{inn.required.balls}</span> balls. Target {inn.target}.
        </p>
      )}

      {notBatted.length > 0 && (
        <Section title={inn.yetToBat ? 'Yet to bat' : 'Did not bat'}>
          <p className="text-ink-2">{notBatted.join(', ')}</p>
        </Section>
      )}

      {inn.fallOfWickets.length > 0 && (
        <Section title="Fall of wickets">
          <ol className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
            {inn.fallOfWickets.map((w) => (
              <li key={w.wicket} className="tabular-nums">
                <span className="font-semibold text-sightscreen">{w.score}</span> {w.batter}, {w.over} ov
              </li>
            ))}
          </ol>
        </Section>
      )}

      <table className="w-full text-sm">
        <caption className="sr-only">{inn.bowling} bowling</caption>
        <thead className="border-b border-border">
          <tr>
            <th scope="col" className={TH_LEFT}>
              Bowler
            </th>
            <th scope="col" className={TH}>
              O
            </th>
            <th scope="col" className={TH}>
              R
            </th>
            <th scope="col" className={TH}>
              W
            </th>
            <th scope="col" className={TH}>
              Econ
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {inn.bowlingCard.map((row) => (
            <tr key={row.name}>
              <th scope="row" className="px-2 py-2 text-left font-normal text-ink-2">
                {row.name}
                {row.name === inn.current?.bowler && <span className="sr-only"> bowling now</span>}
              </th>
              <td className={TD}>{row.overs}</td>
              <td className={TD}>{row.runs}</td>
              <td className={`${TD} font-semibold ${row.wickets > 0 ? 'text-sightscreen' : ''}`}>{row.wickets}</td>
              <td className={TD}>{row.economy.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {inn.phases.length > 0 && (
        <Section title="By phase">
          <dl className="grid grid-cols-[auto_1fr_auto] gap-x-4 gap-y-1 text-xs tabular-nums">
            {inn.phases.map((p) => (
              <div key={p.phase} className="contents">
                <dt className="text-ink-2 capitalize">{p.phase}</dt>
                <dd className="text-ink-3">overs {p.overs}</dd>
                <dd className="text-right font-semibold text-sightscreen">
                  {p.runs}/{p.wickets}
                </dd>
              </div>
            ))}
          </dl>
        </Section>
      )}
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5 px-2">
      <h3 className="text-caption font-medium tracking-[0.06em] text-ink-3 uppercase">{title}</h3>
      {children}
    </section>
  )
}
