import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Subscription } from 'rxjs';
import { LruCache } from '../../../core/cache/lru-cache.js';
import { MatchesService } from '../../matches/services/matches.service.js';
import {
  PredictionsRepository,
  type ScoreRow,
} from '../predictions.repository.js';
import type {
  LeaderboardResponse,
  YourStanding,
} from '../types/prediction.types.js';
import { ScoringService } from './scoring.service.js';

/** Rows shown at the top of a match's table. */
export const TOP_ROWS = 20;
/** Matches whose top rows are kept in memory. */
const CACHED_MATCHES = 200;

type Top = { rows: ScoreRow[]; total: number };

/**
 * A match's table. The top rows change only when an over is scored, so they
 * are read once per scored over and shared by every request until the next
 * one; a fan's own rank outside the top is one indexed query.
 */
@Injectable()
export class LeaderboardService implements OnModuleInit, OnModuleDestroy {
  private readonly tops = new LruCache<string, Promise<Top>>(CACHED_MATCHES);
  private subscription: Subscription | null = null;

  constructor(
    private readonly matches: MatchesService,
    private readonly scoring: ScoringService,
    private readonly repository: PredictionsRepository,
  ) {}

  onModuleInit(): void {
    this.subscription = this.scoring.overs.subscribe(({ matchId }) =>
      this.tops.delete(matchId),
    );
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
  }

  /** 404 for an unknown match. Waits for an over being scored, so a fan never sees the table before it. */
  async get(
    idOrSlug: string,
    userId: string | null,
  ): Promise<LeaderboardResponse> {
    const matchId = (
      this.matches.liveView(idOrSlug) ?? (await this.matches.view(idOrSlug))
    ).row.id;
    await this.scoring.settled(matchId);
    const top = await this.top(matchId);
    const mine = userId
      ? top.rows.find((row) => row.userId === userId)
      : undefined;
    let you: YourStanding | null = null;
    if (mine)
      you = {
        rank: mine.rank,
        points: mine.points,
        calls: mine.calls,
        hits: mine.hits,
        lastCalls: mine.lastCalls,
      };
    else if (userId) you = await this.repository.standing(matchId, userId);
    return {
      matchId,
      leaderboard: top.rows.map((row) => ({
        rank: row.rank,
        name: row.name,
        points: row.points,
        calls: row.calls,
        hits: row.hits,
        lastCalls: row.lastCalls,
        you: row.userId === userId,
      })),
      totalFans: top.total,
      you,
    };
  }

  private top(matchId: string): Promise<Top> {
    const cached = this.tops.get(matchId);
    if (cached) return cached;
    const loading = this.repository.top(matchId, TOP_ROWS);
    this.tops.set(matchId, loading);
    // A failed read is not kept.
    loading.catch(() => {
      if (this.tops.get(matchId) === loading) this.tops.delete(matchId);
    });
    return loading;
  }
}
