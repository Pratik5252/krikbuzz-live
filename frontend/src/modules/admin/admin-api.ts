/*
 * The admin's calls: the match list, the teams, and the simulator controls.
 * Reads are public; creating and controlling matches need an admin token,
 * so they go through `authRequest`, which refreshes an expired token once.
 */
import { queryOptions } from '@tanstack/react-query'
import { API_URL, apiRequest } from '@/lib/api'
import { authRequest } from '@/modules/auth/auth-store'
import type { MatchSummary, TeamRef } from '@/modules/match/live-match'

export type Format = 'T20' | 'ODI'
export type SimulateAction = 'start' | 'stop' | 'restart'

export interface Pace {
  minDelayMs?: number
  maxDelayMs?: number
}

export interface NewMatch extends Pace {
  teamA: string
  teamB: string
  format: Format
  /** `<teamA>-v-<teamB>` when absent. */
  slug?: string
  start: boolean
}

/** Every live and upcoming match, then the latest finished ones. Polled so a match that ends shows it. */
export const adminMatchesQuery = queryOptions({
  queryKey: ['admin-matches'],
  queryFn: async () => (await apiRequest<{ matches: MatchSummary[] }>(`${API_URL}/api/matches`)).matches,
  refetchInterval: 10_000,
})

export const teamsQuery = queryOptions({
  queryKey: ['teams'],
  queryFn: async () => (await apiRequest<{ teams: TeamRef[] }>(`${API_URL}/api/teams`)).teams,
  staleTime: Infinity,
})

export function createMatch(input: NewMatch): Promise<{ match: MatchSummary }> {
  return authRequest(`${API_URL}/api/matches`, { method: 'POST', body: JSON.stringify(input) })
}

/** Starts or resumes (also sets the pace), pauses, or restarts a match, in a new format if given. */
export function simulate(matchId: string, action: SimulateAction, options: Pace & { format?: Format } = {}): Promise<{ match: MatchSummary }> {
  return authRequest(`${API_URL}/api/matches/${matchId}/simulate`, {
    method: 'POST',
    body: JSON.stringify({ action, ...options }),
  })
}

/** How a match stands for the simulator, in words. */
export function simulationState(match: MatchSummary): { label: string; bowling: boolean } {
  if (match.status === 'COMPLETED') return { label: 'Finished', bowling: false }
  if (match.status === 'UPCOMING') return { label: 'Upcoming', bowling: false }
  if (!match.simulation) return { label: 'Live, not bowled on this server', bowling: false }
  return match.simulation.running ? { label: 'Bowling', bowling: true } : { label: 'Paused', bowling: false }
}

/** "2.0–2.8 s" from a pace in milliseconds. */
export function paceText(pace: { minDelayMs: number; maxDelayMs: number }): string {
  const s = (ms: number) => (ms / 1000).toFixed(1)
  return pace.minDelayMs === pace.maxDelayMs ? `${s(pace.minDelayMs)} s` : `${s(pace.minDelayMs)}–${s(pace.maxDelayMs)} s`
}
