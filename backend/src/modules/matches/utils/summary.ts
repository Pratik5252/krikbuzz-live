import type { TeamInfo } from '../engine/types.js';
import type { MatchRow, MatchSummary, SimulationInfo } from '../types/match.types.js';

/** The list and admin view of a match. */
export function toSummary(row: MatchRow, teams: [TeamInfo, TeamInfo], simulation: SimulationInfo | null): MatchSummary {
  return {
    id: row.id,
    slug: row.slug,
    status: row.status,
    format: row.format,
    teams: [teams[0], teams[1]].map((t) => ({ id: t.id, code: t.code, name: t.name })) as MatchSummary['teams'],
    tossWonId: row.tossWonId,
    resultTeamId: row.resultTeamId,
    createdAt: row.createdAt.toISOString(),
    simulation,
  };
}
