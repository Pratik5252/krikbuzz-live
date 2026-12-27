import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { DB, type Db } from '../../prisma/prisma.module.js';
import { isUniqueViolation } from '../../prisma/pg-errors.js';
import type { Format } from './engine/formats.js';
import type { BowlingStyle, ExtraType, PlayerInfo, TeamInfo, WicketType } from './engine/types.js';
import type { BallRow, MatchHistory, MatchRow, MatchStatus, TeamRef } from './types/match.types.js';

/** The fields of a ball the simulator writes. */
export interface NewBall {
  matchId: string;
  /** Null when this is the innings' first ball: the row is created with it. */
  inningsId: string | null;
  inningsNumber: number;
  battingTeamId: string;
  bowlingTeamId: string;
  /** Null when this ball starts an over: the row is created with it. */
  overId: string | null;
  overNumber: number;
  bowlerId: string;
  batterId: string;
  nonStrikerId: string;
  batterRuns: number;
  extras: number;
  extraType: ExtraType | null;
  isValidDelivery: boolean;
  wicketType: WicketType | null;
  dismissedPlayerId: string | null;
  overCompleted: boolean;
  /** Set on the last ball: the match is marked completed in the same transaction. */
  matchCompleted: { resultTeamId: string | null } | null;
}

export interface SavedBall {
  seq: number;
  createdAt: Date;
  inningsId: string;
  overId: string;
}

export interface NewMatch {
  slug: string;
  format: Format;
  teamAId: string;
  teamBId: string;
  tossWonId: string;
  battingFirstId: string;
  status: MatchStatus;
}

/**
 * Matches, innings, overs and ball records. The only file in the module that
 * talks to the database.
 */
@Injectable()
export class MatchesRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Active teams with their players (in batting order) and skills, by id or by code. */
  /** Every team, by name, without line-ups: for pickers. */
  async listTeams(): Promise<TeamRef[]> {
    const teams = await this.db.orm.public.Team.orderBy((t) => t.name.asc()).all();
    return teams.map((t) => ({ id: t.id, code: t.code, name: t.name }));
  }

  async findTeams(filter: { ids: string[] } | { codes: string[] }): Promise<TeamInfo[]> {
    const teams =
      'ids' in filter
        ? await this.db.orm.public.Team.where((t) => t.id.in(filter.ids)).all()
        : await this.db.orm.public.Team.where((t) => t.code.in(filter.codes)).all();
    if (teams.length === 0) return [];
    const players = await this.db.orm.public.Player.where((p) => p.teamId.in(teams.map((t) => t.id)))
      .where({ active: true })
      .orderBy((p) => p.battingOrder.asc())
      .all();
    const skills = players.length
      ? await this.db.orm.public.PlayerSkill.where((s) => s.playerId.in(players.map((p) => p.id))).all()
      : [];
    const skillsById = new Map(skills.map((s) => [s.playerId, s]));

    return teams.map((team) => ({
      id: team.id,
      code: team.code,
      name: team.name,
      players: players
        .filter((p) => p.teamId === team.id)
        .map((p): PlayerInfo => {
          const skill = skillsById.get(p.id);
          if (!skill) throw new Error(`Player ${p.name} has no player_skills row (run seed/seed.sql)`);
          return {
            id: p.id,
            name: p.name,
            battingOrder: p.battingOrder,
            bowlingOrder: p.bowlingOrder,
            batting: skill.batting,
            aggression: skill.aggression,
            bowling: skill.bowling,
            control: skill.control,
            bowlingStyle: skill.bowlingStyle as BowlingStyle,
          };
        }),
    }));
  }

  /** Creates the match and its first innings. 409 when the slug already has a live match. */
  async createMatch(input: NewMatch): Promise<MatchRow> {
    const bowlingFirstId = input.battingFirstId === input.teamAId ? input.teamBId : input.teamAId;
    try {
      return await this.db.transaction(async (tx) => {
        const match = await tx.orm.public.Match.create({
          slug: input.slug,
          format: input.format,
          teamAId: input.teamAId,
          teamBId: input.teamBId,
          tossWonId: input.tossWonId,
          status: input.status,
        });
        await tx.orm.public.Innings.create({
          matchId: match.id,
          inningPhase: 1,
          battingTeamId: input.battingFirstId,
          bowlingTeamId: bowlingFirstId,
        });
        return toMatchRow(match);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`A match with slug "${input.slug}" is already live`);
      throw error;
    }
  }

  /** Sets the status (and the winner, when it ends). 409 when going live would make two live matches for one slug. */
  async setStatus(id: string, status: MatchStatus, resultTeamId: string | null = null): Promise<void> {
    try {
      await this.db.orm.public.Match.where({ id }).updateFirst({ status, resultTeamId });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('Another match with this slug is already live');
      throw error;
    }
  }

  /**
   * Writes one ball, plus the innings and over rows it opens and the over or
   * match it closes, in one transaction: all of it is stored or none.
   * `seq` comes from the database.
   */
  async saveBall(ball: NewBall): Promise<SavedBall> {
    return this.db.transaction(async (tx) => {
      const now = new Date();
      let inningsId = ball.inningsId;
      if (!inningsId) {
        const innings = await tx.orm.public.Innings.create({
          matchId: ball.matchId,
          inningPhase: ball.inningsNumber,
          battingTeamId: ball.battingTeamId,
          bowlingTeamId: ball.bowlingTeamId,
        });
        inningsId = innings.id;
      }
      let overId = ball.overId;
      if (!overId) {
        const over = await tx.orm.public.Over.create({
          inningsId,
          overNumber: ball.overNumber,
          bowlerId: ball.bowlerId,
          status: 'LIVE',
          startedAt: now,
        });
        overId = over.id;
      }
      const row = await tx.orm.public.BallRecord.create({
        matchId: ball.matchId,
        inningsId,
        overId,
        batterId: ball.batterId,
        nonStrikerId: ball.nonStrikerId,
        batterRuns: ball.batterRuns,
        extras: ball.extras,
        extraType: ball.extraType,
        isValidDelivery: ball.isValidDelivery,
        wicketType: ball.wicketType,
        dismissedPlayerId: ball.dismissedPlayerId,
      });
      if (ball.overCompleted) {
        await tx.orm.public.Over.where({ id: overId }).updateFirst({ status: 'COMPLETED', completedAt: now });
      }
      if (ball.matchCompleted) {
        await tx.orm.public.Match.where({ id: ball.matchId }).updateFirst({
          status: 'COMPLETED',
          resultTeamId: ball.matchCompleted.resultTeamId,
        });
      }
      return { seq: row.seq, createdAt: row.createdAt, inningsId, overId };
    });
  }

  /**
   * Stores a ball's AI line. Only a ball with no line yet is written, so a
   * line is never replaced. Returns false when nothing was written.
   */
  async setCommentary(matchId: string, seq: number, line: string): Promise<boolean> {
    const plan = this.db.raw.sql`
      UPDATE ball_records SET commentary = ${line}::text
      WHERE seq = ${seq}::int4 AND match_id = ${matchId}::uuid AND commentary IS NULL`
      .affectedCount()
      .build();
    const { affectedRows } = await this.db.execute(plan);
    return affectedRows > 0;
  }

  async findById(id: string): Promise<MatchRow | null> {
    const row = await this.db.orm.public.Match.where({ id }).first();
    return row ? toMatchRow(row) : null;
  }

  /** The live match for a slug, else the newest one with it. */
  async findBySlug(slug: string): Promise<MatchRow | null> {
    const live = await this.db.orm.public.Match.where({ slug, status: 'LIVE' }).first();
    if (live) return toMatchRow(live);
    const latest = await this.db.orm.public.Match.where({ slug }).orderBy((m) => m.createdAt.desc()).first();
    return latest ? toMatchRow(latest) : null;
  }

  /** The match with this slug created just before `before`: the previous demo loop. */
  async findPreviousBySlug(slug: string, before: Date): Promise<MatchRow | null> {
    const row = await this.db.orm.public.Match.where({ slug })
      .where((m) => m.createdAt.lt(before))
      .orderBy((m) => m.createdAt.desc())
      .first();
    return row ? toMatchRow(row) : null;
  }

  async findByStatus(status: MatchStatus): Promise<MatchRow[]> {
    const rows = await this.db.orm.public.Match.where({ status }).orderBy((m) => m.createdAt.desc()).all();
    return rows.map(toMatchRow);
  }

  /** Live and upcoming matches, then the most recent finished ones. */
  async listRecent(completedLimit: number): Promise<MatchRow[]> {
    const open = await this.db.orm.public.Match.where((m) => m.status.in(['LIVE', 'UPCOMING']))
      .orderBy((m) => m.createdAt.desc())
      .all();
    const done = await this.db.orm.public.Match.where({ status: 'COMPLETED' })
      .orderBy((m) => m.createdAt.desc())
      .limit(completedLimit)
      .all();
    return [...open, ...done].map(toMatchRow);
  }

  /** Every innings, over and ball of a match, balls in `seq` order. */
  async loadHistory(matchId: string): Promise<MatchHistory> {
    const innings = await this.db.orm.public.Innings.where({ matchId }).all();
    const overs = innings.length
      ? await this.db.orm.public.Over.where((o) => o.inningsId.in(innings.map((i) => i.id))).all()
      : [];
    const balls = await this.db.orm.public.BallRecord.where({ matchId }).orderBy((b) => b.seq.asc()).all();
    return {
      innings: innings.map((i) => ({ id: i.id, inningPhase: i.inningPhase, battingTeamId: i.battingTeamId, bowlingTeamId: i.bowlingTeamId })),
      overs: overs.map((o) => ({ id: o.id, inningsId: o.inningsId, overNumber: o.overNumber, bowlerId: o.bowlerId })),
      balls: balls.map(
        (b): BallRow => ({
          seq: b.seq,
          inningsId: b.inningsId,
          overId: b.overId,
          batterId: b.batterId,
          nonStrikerId: b.nonStrikerId,
          batterRuns: b.batterRuns,
          extras: b.extras,
          extraType: b.extraType as ExtraType | null,
          isValidDelivery: b.isValidDelivery,
          wicketType: b.wicketType as WicketType | null,
          dismissedPlayerId: b.dismissedPlayerId,
          commentary: b.commentary,
          createdAt: b.createdAt,
        }),
      ),
    };
  }
}

/** The columns every match query reads, narrowed to the module's types. */
interface MatchColumns {
  id: string;
  slug: string;
  status: string;
  format: string;
  teamAId: string;
  teamBId: string;
  tossWonId: string | null;
  resultTeamId: string | null;
  createdAt: Date;
}

function toMatchRow(m: MatchColumns): MatchRow {
  return {
    id: m.id,
    slug: m.slug,
    status: m.status as MatchStatus,
    format: m.format as Format,
    teamAId: m.teamAId,
    teamBId: m.teamBId,
    tossWonId: m.tossWonId,
    resultTeamId: m.resultTeamId,
    createdAt: m.createdAt,
  };
}
