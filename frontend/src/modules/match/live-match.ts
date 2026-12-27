/*
 * The live match as the backend sends it, and the shapes the match screen
 * draws from it. `GET /api/matches/:id` gives the scoreboard on load,
 * `GET /api/matches/:id/balls` the balls so far, and every ball after that
 * arrives on the WebSocket with the figures the scorebug needs.
 */
import { queryOptions } from '@tanstack/react-query'
import { API_URL, ApiError, apiRequest } from '@/lib/api'

// ---------- What the API sends ----------

export type MatchStatus = 'UPCOMING' | 'LIVE' | 'COMPLETED'
export type ExtraType = 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE'
export type WicketType = 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED' | 'HIT_WICKET'

export interface PlayerRef {
  id: string
  name: string
}

export interface TeamRef {
  id: string
  code: string
  name: string
}

export interface BatterFigures {
  playerId: string
  name: string
  runs: number
  balls: number
  fours: number
  sixes: number
  strikeRate: number
}

export interface BowlerFigures {
  playerId: string
  name: string
  overs: string
  runs: number
  wickets: number
  economy: number
}

export interface Required {
  runs: number
  balls: number
  runRate: number | null
}

export interface MatchResult {
  winnerTeamId: string | null
  text: string
}

/** Figures after a ball, for that ball's innings. `striker` faces the next ball. */
export interface ScorebugFigures {
  striker: BatterFigures
  nonStriker: BatterFigures
  bowler: BowlerFigures | null
  partnership: { runs: number; balls: number }
  runRate: number
  projected: number | null
  target: number | null
  required: Required | null
  freeHit: boolean
}

/** One delivery, from `GET .../balls` and from the WebSocket alike. */
export interface BallEvent {
  type: 'ball'
  seq: number
  matchId: string
  innings: 1 | 2
  /** 1-based over number. */
  over: number
  ball: number
  /** "11.3" as commentary numbers it. */
  overBall: string
  bowler: PlayerRef
  batter: PlayerRef
  nonStriker: PlayerRef
  batterRuns: number
  extras: number
  extraType: ExtraType | null
  isValidDelivery: boolean
  wicketType: WicketType | null
  dismissed: PlayerRef | null
  freeHit: boolean
  /** The chip text: 0, 1, 4, 6, W, wd, nb, 1b, 1lb. */
  label: string
  /** A plain line built from the ball data alone, e.g. "11.3 Bumrah to Head, FOUR". */
  text: string
  /** The AI line, once one is written; null until then or when none was. */
  commentary: string | null
  score: { runs: number; wickets: number; overs: string }
  scorebug: ScorebugFigures
  overComplete: boolean
  inningsComplete: boolean
  result: MatchResult | null
  createdAt: string
}

export interface MatchSummary {
  id: string
  slug: string
  status: MatchStatus
  format: 'T20' | 'ODI'
  teams: [TeamRef, TeamRef]
  tossWonId: string | null
  resultTeamId: string | null
  createdAt: string
  simulation: { running: boolean; minDelayMs: number; maxDelayMs: number } | null
}

interface InningsScore {
  number: 1 | 2
  battingTeamId: string
  bowlingTeamId: string
  runs: number
  wickets: number
  overs: string
  legalBalls: number
  extras: number
  runRate: number
  projected: number | null
  target: number | null
  required: Required | null
  complete: boolean
}

export interface Scoreboard {
  status: MatchStatus
  format: 'T20' | 'ODI'
  teams: TeamRef[]
  innings: InningsScore[]
  current: {
    inningsNumber: 1 | 2
    overNumber: number
    striker: BatterFigures
    nonStriker: BatterFigures
    bowler: BowlerFigures | null
    freeHit: boolean
    partnership: { runs: number; balls: number }
  }
  result: MatchResult | null
}

export interface MatchDetail {
  match: MatchSummary
  scoreboard: Scoreboard
  /** The newest ball's seq, 0 before the first. */
  lastSeq: number
}

// ---------- Requests ----------

/** The match by id or slug (`demo`). A finished match never changes, so it is read once. */
export const matchQuery = (idOrSlug: string) =>
  queryOptions({
    queryKey: ['match', idOrSlug],
    queryFn: () => apiRequest<MatchDetail>(`${API_URL}/api/matches/${encodeURIComponent(idOrSlug)}`),
    staleTime: Infinity,
    // A 404 will not change on retry; a network blip might.
    retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status === 404),
  })

/** Live and upcoming matches first, then the latest finished ones. Scores are not in it: each card loads its match. */
export const matchesQuery = () =>
  queryOptions({
    queryKey: ['matches'],
    queryFn: async () => (await apiRequest<{ matches: MatchSummary[] }>(`${API_URL}/api/matches`)).matches,
    staleTime: 30_000,
  })

/** Every ball of a match so far. The WebSocket appends to this cache entry, so it never refetches. */
export const ballsQuery = (matchId: string) =>
  queryOptions({
    queryKey: ['match-balls', matchId],
    queryFn: async () => (await apiRequest<{ balls: BallEvent[] }>(`${API_URL}/api/matches/${matchId}/balls?since=0`)).balls,
    staleTime: Infinity,
  })

/**
 * Adds balls to a list kept in `seq` order, skipping any already there.
 * A reconnect can replay a ball the list holds, and that ball must not show twice.
 */
export function mergeBalls(current: BallEvent[] | undefined, incoming: BallEvent[]): BallEvent[] {
  const list = current ?? []
  const last = list.at(-1)?.seq ?? 0
  const fresh = incoming.filter((b) => b.seq > last).sort((a, b) => a.seq - b.seq)
  return fresh.length ? [...list, ...fresh] : list
}

/** The AI summary of a finished innings: one sentence and three highlights. */
export interface InningsSummary {
  matchId: string
  innings: number
  summary: string
  highlights: string[]
  createdAt: string
}

/** Pushed on `/ws` once a summary is written. */
export interface InningsSummaryFrame extends InningsSummary {
  type: 'innings-summary'
}

/** A summary never changes once written, so it is fetched once and kept. */
export const inningsSummaryQuery = (matchId: string, innings: number) =>
  queryOptions({
    queryKey: ['innings-summary', matchId, innings],
    queryFn: async () =>
      (
        await apiRequest<{ summary: InningsSummary }>(
          `${API_URL}/api/matches/${encodeURIComponent(matchId)}/innings/${innings}/summary`,
        )
      ).summary,
    staleTime: Infinity,
    // The server already waited for an attempt; asking again at once would only hit its cooldown.
    retry: false,
  })

/** A ball's AI line as the live socket sends it, after the ball itself. */
export interface CommentaryFrame {
  type: 'commentary'
  matchId: string
  ballSeq: number
  text: string
}

/** Puts an AI line on the ball whose seq it names; a line for a ball not in the list is dropped. */
export function applyCommentary(list: BallEvent[] | undefined, frame: CommentaryFrame): BallEvent[] | undefined {
  if (!list) return list
  const index = list.findLastIndex((b) => b.seq === frame.ballSeq)
  if (index === -1 || list[index]!.commentary === frame.text) return list
  const next = list.slice()
  next[index] = { ...list[index]!, commentary: frame.text }
  return next
}

// ---------- What the screen draws ----------

/** What happened on one delivery, as drawn on a ball chip. */
export type BallKind = 'dot' | 'run' | 'four' | 'six' | 'wicket' | 'wide' | 'noball' | 'bye' | 'legbye'

export interface Ball {
  seq: number
  innings: 1 | 2
  /** Completed overs before this ball, e.g. 16 for the 17th over. */
  over: number
  /** The ball number commentary uses (an extra keeps the number of the ball it preceded). */
  ball: number
  kind: BallKind
  /** Chip text. */
  label: string
  /** Runs off the ball, extras included. */
  runs: number
  bowler: string
  batter: string
  commentary: string
  /** True when the line was written by AI; the plain line built from the ball data is not. */
  ai: boolean
  /** Team score after the ball. */
  score: { runs: number; wickets: number }
  /** True for the ball that ended its innings. */
  inningsEnd: boolean
}

function kindOf(e: BallEvent): BallKind {
  if (e.wicketType) return 'wicket'
  switch (e.extraType) {
    case 'WIDE':
      return 'wide'
    case 'NO_BALL':
      return 'noball'
    case 'BYE':
      return 'bye'
    case 'LEG_BYE':
      return 'legbye'
  }
  if (e.batterRuns === 4) return 'four'
  if (e.batterRuns === 6) return 'six'
  return e.batterRuns === 0 ? 'dot' : 'run'
}

/** A ball event as the feed and the over strip draw it. */
export function toBall(e: BallEvent): Ball {
  const [overs, number] = e.overBall.split('.')
  return {
    seq: e.seq,
    innings: e.innings,
    over: Number(overs),
    ball: Number(number),
    kind: kindOf(e),
    label: e.label,
    runs: e.batterRuns + e.extras,
    bowler: e.bowler.name,
    batter: e.batter.name,
    // The AI line when there is one; otherwise "11.3 Bumrah to Head, FOUR" without the 11.3 the row already shows.
    commentary: e.commentary ?? (e.text.startsWith(`${e.overBall} `) ? e.text.slice(e.overBall.length + 1) : e.text),
    ai: e.commentary !== null,
    score: { runs: e.score.runs, wickets: e.score.wickets },
    inningsEnd: e.inningsComplete,
  }
}

/** Words for screen readers: "four", "wicket", "2 byes". */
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
      return ball.runs > 1 ? `${ball.runs} wides` : 'wide'
    case 'noball':
      return 'no-ball'
    case 'bye':
      return `${ball.runs} bye${ball.runs > 1 ? 's' : ''}`
    case 'legbye':
      return `${ball.runs} leg bye${ball.runs > 1 ? 's' : ''}`
  }
}

/** Everything the scorebug shows, from the newest ball or, before any arrives, the loaded scoreboard. */
export interface ScoreView {
  title: string
  format: string
  status: MatchStatus
  /** The simulator is bowling this match right now. */
  bowling: boolean
  innings: 1 | 2
  batting: TeamRef
  fielding: TeamRef
  runs: number
  wickets: number
  overs: string
  runRate: number
  projected: number | null
  target: number | null
  required: Required | null
  striker: BatterFigures
  nonStriker: BatterFigures
  bowler: BowlerFigures | null
  partnership: { runs: number; balls: number }
  freeHit: boolean
  /** The innings shown has ended and the next has not started. */
  inningsBreak: boolean
  result: MatchResult | null
}

/** The team batting in innings `n`: the first innings' batting side, or the other one. */
export function battingTeam(detail: MatchDetail, n: 1 | 2): TeamRef {
  const { teams, innings } = detail.scoreboard
  const firstId = innings[0]?.battingTeamId ?? teams[0]!.id
  const id = n === 1 ? firstId : teams.find((t) => t.id !== firstId)!.id
  return teams.find((t) => t.id === id)!
}

export function scoreView(detail: MatchDetail, latest: BallEvent | undefined): ScoreView {
  const { match, scoreboard } = detail
  const [a, b] = scoreboard.teams
  const base = {
    title: `${a!.code} v ${b!.code}`,
    format: scoreboard.format,
    bowling: Boolean(match.simulation?.running),
  }

  // Balls on the socket are newer than the loaded scoreboard.
  if (latest && latest.seq > detail.lastSeq) {
    const batting = battingTeam(detail, latest.innings)
    const bug = latest.scorebug
    return {
      ...base,
      status: latest.result ? 'COMPLETED' : 'LIVE',
      innings: latest.innings,
      batting,
      fielding: scoreboard.teams.find((t) => t.id !== batting.id)!,
      runs: latest.score.runs,
      wickets: latest.score.wickets,
      overs: latest.score.overs,
      runRate: bug.runRate,
      projected: bug.projected,
      target: bug.target,
      required: bug.required,
      striker: bug.striker,
      nonStriker: bug.nonStriker,
      bowler: bug.bowler,
      partnership: bug.partnership,
      freeHit: bug.freeHit,
      inningsBreak: latest.inningsComplete && !latest.result,
      result: latest.result,
    }
  }

  const current = scoreboard.current
  const innings = scoreboard.innings[current.inningsNumber - 1]!
  const batting = scoreboard.teams.find((t) => t.id === innings.battingTeamId)!
  // The engine opens the chase as soon as the first innings ends, so 0/0 in innings 2 is the break.
  const atBreak = current.inningsNumber === 2 && innings.legalBalls === 0 && scoreboard.status !== 'COMPLETED'
  return {
    ...base,
    status: scoreboard.status,
    innings: current.inningsNumber,
    batting,
    fielding: scoreboard.teams.find((t) => t.id !== batting.id)!,
    runs: innings.runs,
    wickets: innings.wickets,
    overs: innings.overs,
    runRate: innings.runRate,
    projected: innings.projected,
    target: innings.target,
    required: innings.required,
    striker: current.striker,
    nonStriker: current.nonStriker,
    bowler: current.bowler,
    partnership: current.partnership,
    freeHit: current.freeHit,
    inningsBreak: atBreak,
    result: scoreboard.result,
  }
}
