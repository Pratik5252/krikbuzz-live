import { Injectable, NotFoundException } from '@nestjs/common';
import type { TeamInfo } from '../engine/types.js';
import type { TeamRef } from '../types/match.types.js';
import { MatchesRepository } from '../matches.repository.js';

/**
 * Teams with their line-ups and skills. They change only when the seed is
 * re-run, so each is read once per process and kept.
 */
@Injectable()
export class TeamsService {
  private readonly byId = new Map<string, TeamInfo>();
  private all: TeamRef[] | null = null;

  constructor(private readonly repository: MatchesRepository) {}

  /** Every team, read once: the seed is the only thing that changes them. */
  async list(): Promise<TeamRef[]> {
    this.all ??= await this.repository.listTeams();
    return this.all;
  }

  /** The two teams of a match, in the order given. */
  async pair(teamAId: string, teamBId: string): Promise<[TeamInfo, TeamInfo]> {
    const missing = [teamAId, teamBId].filter((id) => !this.byId.has(id));
    if (missing.length) for (const team of await this.repository.findTeams({ ids: missing })) this.byId.set(team.id, team);
    const a = this.byId.get(teamAId);
    const b = this.byId.get(teamBId);
    if (!a || !b) throw new Error(`Team ${a ? teamBId : teamAId} is missing`);
    return [structuredClone(a), structuredClone(b)];
  }

  /** Looks teams up by code, e.g. IND. 404 for an unknown code. */
  async byCodes(codeA: string, codeB: string): Promise<[TeamInfo, TeamInfo]> {
    const found = await this.repository.findTeams({ codes: [codeA, codeB] });
    for (const team of found) this.byId.set(team.id, team);
    const a = found.find((t) => t.code === codeA);
    const b = found.find((t) => t.code === codeB);
    if (!a || !b) throw new NotFoundException(`Unknown team ${a ? codeB : codeA}`);
    return [structuredClone(a), structuredClone(b)];
  }
}
