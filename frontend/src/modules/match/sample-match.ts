/*
 * SAMPLE DATA until the live feed is wired. Shapes are close to what
 * the API will send, so the components can switch to real data with little change.
 * Players and fans are fictional.
 */

/** What happened on one delivery, as drawn on a ball chip. */
export type BallKind = 'dot' | 'run' | 'four' | 'six' | 'wicket' | 'wide' | 'noball' | 'bye' | 'legbye'

export interface Ball {
  seq: number
  /** Completed overs before this ball, e.g. 16 for the 17th over. */
  over: number
  /** Legal ball number within the over (1–6); an extra keeps the number of the ball it preceded. */
  ball: number
  kind: BallKind
  runs: number
  bowler: string
  batter: string
  /** AI commentary line. */
  commentary: string
  /** Dismissal text for wickets, e.g. "Desai c Walsh b Lyle 18 (15)". */
  dismissal?: string
}

/** Words for screen readers: "four runs", "wicket", "wide". */
export function ballSpoken(ball: Pick<Ball, 'kind' | 'runs'>): string {
  switch (ball.kind) {
    case 'dot':
      return 'no run'
    case 'run':
      return ball.runs === 1 ? '1 run' : `${ball.runs} runs`
    case 'four':
      return 'four'
    case 'six':
      return 'six'
    case 'wicket':
      return 'wicket'
    case 'wide':
      return 'wide'
    case 'noball':
      return 'no-ball'
    case 'bye':
      return `${ball.runs} bye${ball.runs > 1 ? 's' : ''}`
    case 'legbye':
      return `${ball.runs} leg bye${ball.runs > 1 ? 's' : ''}`
  }
}

export interface BatterLine {
  name: string
  runs: number
  balls: number
  onStrike: boolean
}

export interface MatchSnapshot {
  title: string
  format: string
  innings: number
  batting: { short: string; name: string }
  bowling: { short: string; name: string }
  runs: number
  wickets: number
  /** Legal balls bowled in this innings. */
  legalBalls: number
  target: number
  totalBalls: number
  batters: BatterLine[]
  bowler: { name: string; overs: string; maidens: number; runs: number; wickets: number }
  partnership: { runs: number; balls: number }
  lastWicket: string
}

export const SNAPSHOT: MatchSnapshot = {
  title: 'IND v AUS',
  format: 'T20',
  innings: 2,
  batting: { short: 'IND', name: 'India' },
  bowling: { short: 'AUS', name: 'Australia' },
  runs: 142,
  wickets: 3,
  legalBalls: 98,
  target: 169,
  totalBalls: 120,
  batters: [
    { name: 'Mehta', runs: 54, balls: 38, onStrike: false },
    { name: 'Rao', runs: 21, balls: 14, onStrike: true },
  ],
  bowler: { name: 'Carter', overs: '3.2', maidens: 0, runs: 31, wickets: 1 },
  partnership: { runs: 20, balls: 12 },
  lastWicket: 'Desai 18 (15) at 122/3',
}

/** Newest last. Overs 15, 16 and the first two balls of 17. */
export const BALLS: Ball[] = [
  { seq: 84, over: 14, ball: 1, kind: 'run', runs: 1, bowler: 'Lyle', batter: 'Desai', commentary: 'Worked off the pads to deep square, one.' },
  { seq: 85, over: 14, ball: 2, kind: 'wicket', runs: 0, bowler: 'Lyle', batter: 'Desai', commentary: 'Top-edged pull, Walsh settles under it at fine leg.', dismissal: 'Desai c Walsh b Lyle 18 (15)' },
  { seq: 86, over: 14, ball: 3, kind: 'dot', runs: 0, bowler: 'Lyle', batter: 'Rao', commentary: 'Back of a length, defended to point.' },
  { seq: 87, over: 14, ball: 4, kind: 'four', runs: 4, bowler: 'Lyle', batter: 'Rao', commentary: 'Short and wide, cut hard past point for four.' },
  { seq: 88, over: 14, ball: 5, kind: 'run', runs: 1, bowler: 'Lyle', batter: 'Rao', commentary: 'Dabbed to third man, single.' },
  { seq: 89, over: 14, ball: 6, kind: 'run', runs: 1, bowler: 'Lyle', batter: 'Mehta', commentary: 'Pushed to long-on, they keep strike rotating.' },
  { seq: 90, over: 15, ball: 1, kind: 'run', runs: 1, bowler: 'Shaw', batter: 'Rao', commentary: 'Full on off, driven to mid-off for one.' },
  { seq: 91, over: 15, ball: 2, kind: 'wide', runs: 1, bowler: 'Shaw', batter: 'Mehta', commentary: 'Slides down leg, called wide.' },
  { seq: 92, over: 15, ball: 2, kind: 'dot', runs: 0, bowler: 'Shaw', batter: 'Mehta', commentary: 'Slower ball, Mehta through the shot early.' },
  { seq: 93, over: 15, ball: 3, kind: 'four', runs: 4, bowler: 'Shaw', batter: 'Mehta', commentary: 'Lofted over extra cover, one bounce into the rope.' },
  { seq: 94, over: 15, ball: 4, kind: 'run', runs: 2, bowler: 'Shaw', batter: 'Mehta', commentary: 'Clipped into the gap at midwicket, two.' },
  { seq: 95, over: 15, ball: 5, kind: 'dot', runs: 0, bowler: 'Shaw', batter: 'Mehta', commentary: 'Yorker, jammed back to the bowler.' },
  { seq: 96, over: 15, ball: 6, kind: 'run', runs: 1, bowler: 'Shaw', batter: 'Mehta', commentary: 'Squeezed to backward point, single to keep strike.' },
  { seq: 97, over: 16, ball: 1, kind: 'four', runs: 4, bowler: 'Carter', batter: 'Mehta', commentary: 'Overpitched, driven straight back past the bowler for four.' },
  { seq: 98, over: 16, ball: 2, kind: 'run', runs: 1, bowler: 'Carter', batter: 'Mehta', commentary: 'Tapped into the off side, quick single.' },
]

/** Score at the end of each completed over, for end-of-over rows. */
export const OVER_TOTALS: Record<number, { runs: number; wickets: number }> = {
  14: { runs: 128, wickets: 3 },
  15: { runs: 137, wickets: 3 },
}

export type Bucket = '0-5' | '6-10' | '11+'

export const BUCKETS: { value: Bucket; label: string }[] = [
  { value: '0-5', label: 'Tight' },
  { value: '6-10', label: 'Par' },
  { value: '11+', label: 'Big' },
]

/** The over being bowled now, with the fan's locked call for it. */
export const CURRENT_CALL = { over: 17, pick: '6-10' as Bucket, runsSoFar: 5 }
/** The next over: calls are open until it starts. */
export const NEXT_CALL = { over: 18, ballsUntilLock: 4 }

/** Points per call: 10 right bucket, 3 adjacent, 0 otherwise. */
export type CallResult = 10 | 3 | 0

export interface TableRow {
  rank: number
  name: string
  points: number
  lastCalls: CallResult[]
  you?: boolean
}

export const TABLE: TableRow[] = [
  { rank: 1, name: 'cover_drive_88', points: 86, lastCalls: [10, 10, 3, 10] },
  { rank: 2, name: 'Ananya P', points: 79, lastCalls: [3, 10, 10, 3] },
  { rank: 3, name: 'deepfinelegs', points: 73, lastCalls: [10, 0, 10, 10] },
  { rank: 4, name: 'Rohan K', points: 70, lastCalls: [10, 3, 3, 10] },
  { rank: 5, name: 'yorkerqueen', points: 66, lastCalls: [0, 10, 10, 3] },
  { rank: 6, name: 'Sam T', points: 61, lastCalls: [3, 3, 10, 0] },
  { rank: 7, name: 'midwicket_mo', points: 58, lastCalls: [10, 0, 3, 10] },
  { rank: 8, name: 'Priya S', points: 55, lastCalls: [0, 3, 10, 3] },
]

export const YOUR_ROW: TableRow = { rank: 37, name: 'You', points: 34, lastCalls: [3, 10, 0, 3], you: true }
export const TABLE_SIZE = 1284

export interface ChatMessage {
  id: number
  name: string
  text: string
  /** Over and ball the message was sent at, e.g. "16.1". */
  at: string
}

export const CHAT: ChatMessage[] = [
  { id: 1, name: 'Ananya P', text: 'Walsh took that well, swirling in the lights.', at: '14.2' },
  { id: 2, name: 'Rohan K', text: '27 off 22 with seven in hand. This is ours.', at: '15.6' },
  { id: 3, name: 'deepfinelegs', text: 'Carter has one more after this. Keep him to singles.', at: '16.1' },
  { id: 4, name: 'Sam T', text: 'That straight drive though.', at: '16.1' },
  { id: 5, name: 'cover_drive_88', text: 'Calling 6-10 for the 18th, Lyle is back.', at: '16.2' },
]
