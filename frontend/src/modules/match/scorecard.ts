/*
 * The full scorecard of a match, as `GET /api/matches/:id/scorecard` sends it.
 * Ask the match answers from this same object.
 */
import { keepPreviousData, queryOptions } from '@tanstack/react-query'
import { API_URL, ApiError, apiRequest } from '@/lib/api'

export interface BattingRow {
  name: string
  runs: number
  balls: number
  fours: number
  sixes: number
  strikeRate: number
  /** "not out", "bowled Bumrah", "caught off Starc", "run out". */
  status: string
}

export interface BowlingRow {
  name: string
  overs: string
  runs: number
  wickets: number
  economy: number
}

export interface InningsCard {
  number: 1 | 2
  batting: string
  bowling: string
  score: string
  overs: string
  runRate: number
  complete: boolean
  target: number | null
  required: { runs: number; balls: number } | null
  fours: number
  sixes: number
  extras: { total: number; wides: number; noBalls: number; byes: number; legByes: number }
  battingCard: BattingRow[]
  yetToBat?: string[]
  didNotBat?: string[]
  bowlingCard: BowlingRow[]
  fallOfWickets: { wicket: number; score: string; over: string; batter: string; how: string; bowler: string }[]
  byOver: { over: number; runs: number; wickets: number }[]
  phases: { phase: string; overs: string; runs: number; wickets: number }[]
  current: { striker: string; nonStriker: string; partnership: string; bowler: string | null } | null
}

export interface Scorecard {
  match: string
  format: string
  status: 'LIVE' | 'COMPLETED'
  toss: string
  result: string | null
  innings: InningsCard[]
}

/**
 * The scorecard as of ball `lastSeq`. A new ball is a new key, so an open
 * popup refetches once per ball and keeps showing the previous card meanwhile.
 */
export const scorecardQuery = (matchId: string, lastSeq: number) =>
  queryOptions({
    queryKey: ['scorecard', matchId, lastSeq],
    queryFn: async () =>
      (await apiRequest<{ scorecard: Scorecard }>(`${API_URL}/api/matches/${encodeURIComponent(matchId)}/scorecard`)).scorecard,
    staleTime: Infinity,
    placeholderData: keepPreviousData,
    retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status === 404),
  })
