import { Inject, Injectable } from '@nestjs/common';
import { DB, type Db } from '../../prisma/prisma.module.js';
import type { BucketCode } from './types/prediction.types.js';
import { adjacentTo, POINTS } from './utils/buckets.js';

export interface PredictionRow {
  id: string;
  inningsNumber: number;
  overNumber: number;
  bucket: BucketCode;
  points: number | null;
  createdAt: Date;
}

export interface ScoreRow {
  userId: string;
  name: string;
  points: number;
  calls: number;
  hits: number;
  rank: number;
  /** Points of the fan's last scored calls, oldest first. */
  lastCalls: number[];
}

/** Scored calls shown per fan in the table. */
export const LAST_CALLS = 4;

/** Predictions and the per-match table. The only file in the module that talks to the database. */
@Injectable()
export class PredictionsRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Stores a call. A second call for the same over is a unique violation. */
  async create(input: {
    matchId: string;
    userId: string;
    inningsNumber: number;
    overNumber: number;
    bucket: BucketCode;
  }): Promise<PredictionRow> {
    const row = await this.db.orm.public.Prediction.create(input);
    return toRow(row);
  }

  async delete(id: string): Promise<void> {
    await this.db.orm.public.Prediction.where({ id }).deleteFirst();
  }

  /** A fan's calls for one match, oldest first. */
  async forFan(matchId: string, userId: string): Promise<PredictionRow[]> {
    const rows = await this.db.orm.public.Prediction.where({ matchId, userId })
      .orderBy((p) => p.createdAt.asc())
      .all();
    return rows.map(toRow);
  }

  /**
   * Scores every call for one over and adds the points to each fan's row in
   * the table, in one statement. Only unscored calls are touched, so scoring
   * the same over twice changes nothing. Returns the number of calls scored.
   */
  async scoreOver(
    matchId: string,
    inningsNumber: number,
    overNumber: number,
    actual: BucketCode,
  ): Promise<number> {
    const [near, alsoNear = near] = adjacentTo(actual);
    const plan = this.db.raw.sql`
      WITH scored AS (
        UPDATE predictions
        SET points = CASE
          WHEN bucket = ${actual} THEN ${POINTS.exact}::int4
          WHEN bucket IN (${near}, ${alsoNear}) THEN ${POINTS.adjacent}::int4
          ELSE 0 END
        WHERE match_id = ${matchId}::uuid
          AND innings_number = ${inningsNumber}::int4
          AND over_number = ${overNumber}::int4
          AND points IS NULL
        RETURNING user_id, points
      )
      INSERT INTO match_scores (id, match_id, user_id, points, calls, hits, updated_at)
      SELECT gen_random_uuid(), ${matchId}::uuid, user_id, points, 1, CASE WHEN points = ${POINTS.exact}::int4 THEN 1 ELSE 0 END, now()
      FROM scored
      ON CONFLICT (match_id, user_id) DO UPDATE SET
        points = match_scores.points + EXCLUDED.points,
        calls = match_scores.calls + 1,
        hits = match_scores.hits + EXCLUDED.hits,
        updated_at = now()
    `
      .affectedCount()
      .build();
    const { affectedRows } = await this.db.execute(plan);
    return affectedRows;
  }

  /**
   * The top of a match's table with the total number of fans in it. Ties
   * share a rank; among them more hits, then the earlier score, comes first.
   */
  async top(
    matchId: string,
    limit: number,
  ): Promise<{ rows: ScoreRow[]; total: number }> {
    // Rank first, then fetch the last calls for the rows kept only.
    const plan = this.db.raw.sql`
      WITH ranked AS (
        SELECT s.match_id, s.user_id, u.name, s.points, s.calls, s.hits, s.updated_at,
          (RANK() OVER (ORDER BY s.points DESC))::int4 AS rank,
          (COUNT(*) OVER ())::int4 AS total
        FROM match_scores s JOIN users u ON u.id = s.user_id
        WHERE s.match_id = ${matchId}::uuid
        ORDER BY s.points DESC, s.hits DESC, s.updated_at ASC
        LIMIT ${limit}::int4
      )
      SELECT r.user_id, r.name, r.points, r.calls, r.hits, r.rank, r.total, COALESCE((
          SELECT string_agg(c.points::text, ',' ORDER BY c.innings_number, c.over_number)
          FROM (
            SELECT p.points, p.innings_number, p.over_number FROM predictions p
            WHERE p.match_id = r.match_id AND p.user_id = r.user_id AND p.points IS NOT NULL
            ORDER BY p.innings_number DESC, p.over_number DESC
            LIMIT ${LAST_CALLS}::int4
          ) c
        ), '') AS last_calls
      FROM ranked r
      ORDER BY r.points DESC, r.hits DESC, r.updated_at ASC
    `
      .returnsRow({
        user_id: 'pg/uuid@1',
        name: 'pg/text@1',
        points: 'pg/int4@1',
        calls: 'pg/int4@1',
        hits: 'pg/int4@1',
        rank: 'pg/int4@1',
        total: 'pg/int4@1',
        last_calls: 'pg/text@1',
      })
      .build();
    const rows = await this.db.query(plan);
    return {
      rows: rows.map((r) => ({
        userId: r.user_id,
        name: r.name,
        points: r.points,
        calls: r.calls,
        hits: r.hits,
        rank: r.rank,
        lastCalls: parseCalls(r.last_calls),
      })),
      total: rows[0]?.total ?? 0,
    };
  }

  /** One fan's row and rank in a match's table, or null before their first scored over. */
  async standing(
    matchId: string,
    userId: string,
  ): Promise<Omit<ScoreRow, 'name' | 'userId'> | null> {
    const plan = this.db.raw.sql`
      SELECT s.points, s.calls, s.hits,
        (1 + (SELECT COUNT(*) FROM match_scores o WHERE o.match_id = s.match_id AND o.points > s.points))::int4 AS rank,
        COALESCE((
          SELECT string_agg(c.points::text, ',' ORDER BY c.innings_number, c.over_number)
          FROM (
            SELECT p.points, p.innings_number, p.over_number FROM predictions p
            WHERE p.match_id = s.match_id AND p.user_id = s.user_id AND p.points IS NOT NULL
            ORDER BY p.innings_number DESC, p.over_number DESC
            LIMIT ${LAST_CALLS}::int4
          ) c
        ), '') AS last_calls
      FROM match_scores s
      WHERE s.match_id = ${matchId}::uuid AND s.user_id = ${userId}::uuid
    `
      .returnsRow({
        points: 'pg/int4@1',
        calls: 'pg/int4@1',
        hits: 'pg/int4@1',
        rank: 'pg/int4@1',
        last_calls: 'pg/text@1',
      })
      .build();
    const [row] = await this.db.query(plan);
    if (!row) return null;
    return {
      points: row.points,
      calls: row.calls,
      hits: row.hits,
      rank: row.rank,
      lastCalls: parseCalls(row.last_calls),
    };
  }
}

/** "10,3,0" from the last-calls subquery, as numbers. */
function parseCalls(text: string): number[] {
  return text ? text.split(',').map(Number) : [];
}

function toRow(row: {
  id: string;
  inningsNumber: number;
  overNumber: number;
  bucket: string;
  points: number | null;
  createdAt: Date;
}): PredictionRow {
  return { ...row, bucket: row.bucket as BucketCode };
}
