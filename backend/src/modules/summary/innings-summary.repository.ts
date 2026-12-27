import { Inject, Injectable } from '@nestjs/common';
import { DB, type Db } from '../../prisma/prisma.module.js';
import type { InningsSummaryView } from './types/summary.types.js';

/** Stored innings summaries. The only file in the module that talks to the database. */
@Injectable()
export class InningsSummaryRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** The stored summary of one innings, or null. */
  async find(matchId: string, inningsNumber: number): Promise<InningsSummaryView | null> {
    const row = await this.db.orm.public.InningsSummary.where({ matchId, inningsNumber }).first();
    return row ? toView(row) : null;
  }

  /**
   * Stores a summary unless the innings already has one, then returns the
   * stored one: the first writer wins, so a summary is never replaced.
   */
  async insertOnce(input: {
    matchId: string;
    inningsNumber: number;
    summary: string;
    highlights: string[];
    model: string;
  }): Promise<InningsSummaryView> {
    const plan = this.db.raw.sql`
      INSERT INTO innings_summaries (id, match_id, innings_number, summary, highlights, model, created_at)
      VALUES (gen_random_uuid(), ${input.matchId}::uuid, ${input.inningsNumber}::int4,
        ${input.summary}, ${input.highlights.join('\n')}, ${input.model}, now())
      ON CONFLICT (match_id, innings_number) DO NOTHING
    `
      .affectedCount()
      .build();
    await this.db.execute(plan);
    const stored = await this.find(input.matchId, input.inningsNumber);
    if (!stored) throw new Error('innings summary not found after insert');
    return stored;
  }
}

function toView(row: {
  matchId: string;
  inningsNumber: number;
  summary: string;
  highlights: string;
  createdAt: Date;
}): InningsSummaryView {
  return {
    matchId: row.matchId,
    innings: row.inningsNumber,
    summary: row.summary,
    highlights: row.highlights.split('\n'),
    createdAt: row.createdAt.toISOString(),
  };
}
