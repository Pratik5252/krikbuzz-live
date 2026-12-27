/*
 * Calls, the table and chat: what the fan does during a match. Reads that
 * change with the signed-in fan go through `authRequest`, which adds the
 * token when there is one and refreshes it once when it has expired.
 */
import { queryOptions } from '@tanstack/react-query'
import { API_URL } from '@/lib/api'
import { authRequest } from '@/modules/auth/auth-store'
import type { BallEvent, MatchSummary } from './live-match'

export type Bucket = '0-5' | '6-10' | '11+'

export const BUCKETS: { value: Bucket; label: string }[] = [
  { value: '0-5', label: 'Tight' },
  { value: '6-10', label: 'Par' },
  { value: '11+', label: 'Big' },
]

/** Points per call: 10 right bucket, 3 the one next to it, 0 otherwise. */
export type CallResult = 10 | 3 | 0

/** An over fans may still call. */
export interface OpenOver {
  innings: 1 | 2
  over: number
}

/** One of the fan's calls. `points` is null until the over is bowled. */
export interface Call {
  innings: number
  over: number
  bucket: Bucket
  points: CallResult | null
  createdAt: string
}

export interface LeaderboardEntry {
  rank: number
  name: string
  points: number
  calls: number
  hits: number
  /** Points of the last 4 scored calls, oldest first. */
  lastCalls: CallResult[]
  you: boolean
}

export interface Standing {
  rank: number
  points: number
  calls: number
  hits: number
  lastCalls: CallResult[]
}

export interface Leaderboard {
  matchId: string
  leaderboard: LeaderboardEntry[]
  totalFans: number
  /** Null signed out or before the fan's first scored over. */
  you: Standing | null
}

export interface ChatMessage {
  id: string
  matchId: string
  userId: string
  name: string
  text: string
  createdAt: string
}

const OVERS: Record<MatchSummary['format'], number> = { T20: 20, ODI: 50 }

/** The over open as the server sees it (null when it is not bowling the match) and the fan's own calls. */
export interface CallsResponse {
  open: OpenOver | null
  predictions: Call[]
}

/** Keyed by fan, so signing in loads their calls. Refetched by the page after each over. */
export const callsQuery = (matchId: string, userId: string | null) =>
  queryOptions({
    queryKey: ['calls', matchId, userId],
    queryFn: () => authRequest<CallsResponse>(`${API_URL}/api/matches/${matchId}/predictions`),
    staleTime: Infinity,
  })

/** The match's table; refetched by the page after each over. */
export const leaderboardQuery = (matchId: string, userId: string | null) =>
  queryOptions({
    queryKey: ['leaderboard', matchId, userId],
    queryFn: () => authRequest<Leaderboard>(`${API_URL}/api/matches/${matchId}/leaderboard`),
    staleTime: Infinity,
  })

export async function placeCall(matchId: string, call: OpenOver & { bucket: Bucket }): Promise<Call> {
  const res = await authRequest<{ prediction: Call }>(`${API_URL}/api/matches/${matchId}/predictions`, {
    method: 'POST',
    body: JSON.stringify(call),
  })
  return res.prediction
}

/** The one answer the server gives when the match data cannot settle a question. */
export const ASK_REFUSAL = "The match data doesn't cover that."

/** Asks a question about the match; the answer comes only from its stored data. */
export async function askMatch(matchId: string, question: string): Promise<string> {
  const res = await authRequest<{ answer: string }>(`${API_URL}/api/matches/${matchId}/ask`, {
    method: 'POST',
    body: JSON.stringify({ question }),
  })
  return res.answer
}

export async function sendChat(matchId: string, text: string): Promise<ChatMessage> {
  const res = await authRequest<{ message: ChatMessage }>(`${API_URL}/api/matches/${matchId}/chat`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  })
  return res.message
}

/**
 * The over open for calls, by the same rule as the server: the over after
 * the latest ball's, the first of the chase after the first innings' last
 * over, nothing once the match is over. The server has the final word.
 */
export function openOver(format: MatchSummary['format'], latest: BallEvent | undefined): OpenOver | null {
  if (!latest) return { innings: 1, over: 1 }
  if (latest.result) return null
  if (latest.inningsComplete) return latest.innings === 1 ? { innings: 2, over: 1 } : null
  const next = latest.over + 1
  if (next <= OVERS[format]) return { innings: latest.innings, over: next }
  return latest.innings === 1 ? { innings: 2, over: 1 } : null
}

/**
 * Legal balls left before the open over starts, 0 when its first ball is
 * next. Wides and no-balls add deliveries, so it is a countdown, not a promise.
 */
export function ballsUntilLock(latest: BallEvent | undefined): number {
  if (!latest || latest.overComplete || latest.inningsComplete) return 0
  return Math.max(0, 6 - latest.ball)
}

/** Runs off one over so far, extras included. */
export function overRunsSoFar(balls: readonly BallEvent[], innings: number, over: number): number {
  let runs = 0
  for (let i = balls.length - 1; i >= 0; i -= 1) {
    const b = balls[i]!
    if (b.innings !== innings || b.over !== over) {
      if (b.innings < innings || (b.innings === innings && b.over < over)) break
      continue
    }
    runs += b.batterRuns + b.extras
  }
  return runs
}
