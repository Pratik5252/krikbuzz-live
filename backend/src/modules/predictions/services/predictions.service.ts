import { ConflictException, Injectable } from '@nestjs/common';
import { isUniqueViolation } from '../../../prisma/pg-errors.js';
import { MatchesService } from '../../matches/services/matches.service.js';
import type { AuthUser } from '../../users/types/user.types.js';
import type { CreatePredictionDto } from '../dto/create-prediction.dto.js';
import {
  PredictionsRepository,
  type PredictionRow,
} from '../predictions.repository.js';
import type {
  OpenOver,
  PredictionView,
  PredictionsResponse,
} from '../types/prediction.types.js';
import { toBucket, toCode } from '../utils/buckets.js';
import { openOver } from '../utils/open-over.js';

/**
 * Over calls. Only the next over is open, and it locks when its first ball
 * is bowled. The lock is read from the match the simulator is bowling in
 * this process, so a call reaches the instance that bowls the match.
 */
@Injectable()
export class PredictionsService {
  constructor(
    private readonly matches: MatchesService,
    private readonly repository: PredictionsRepository,
  ) {}

  /**
   * Stores a fan's call. 409 when the over is not open or the fan already
   * called it, 404 for an unknown match.
   */
  async place(
    idOrSlug: string,
    user: AuthUser,
    input: CreatePredictionDto,
  ): Promise<PredictionView> {
    const matchId = await this.requireOpen(idOrSlug, input);
    let row: PredictionRow;
    try {
      row = await this.repository.create({
        matchId,
        userId: user.id,
        inningsNumber: input.innings,
        overNumber: input.over,
        bucket: toCode(input.bucket),
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw new ConflictException('You have already called this over');
      throw error;
    }
    // The first ball of the over may have landed while the row was written.
    if (!sameOver(this.openNow(matchId), input)) {
      await this.repository.delete(row.id);
      throw new ConflictException(
        `Over ${input.over} has started; calls for it are closed`,
      );
    }
    return toView(row);
  }

  /** The open over and the fan's own calls; no calls for a signed-out visitor. */
  async forFan(
    idOrSlug: string,
    user: AuthUser | null,
  ): Promise<PredictionsResponse> {
    const live = this.matches.liveView(idOrSlug);
    const matchId = live?.row.id ?? (await this.matches.view(idOrSlug)).row.id;
    const open = live ? openOver(live.state) : null;
    const rows = user ? await this.repository.forFan(matchId, user.id) : [];
    return { open, predictions: rows.map(toView) };
  }

  private async requireOpen(
    idOrSlug: string,
    input: CreatePredictionDto,
  ): Promise<string> {
    const live = this.matches.liveView(idOrSlug);
    if (!live) {
      await this.matches.view(idOrSlug); // 404 for an unknown match
      throw new ConflictException(
        'Calls are closed: this match is not being played',
      );
    }
    const open = openOver(live.state);
    if (!sameOver(open, input)) {
      throw new ConflictException(
        open
          ? `Calls are open for innings ${open.innings} over ${open.over} only`
          : 'Calls are closed for this match',
      );
    }
    return live.row.id;
  }

  private openNow(matchId: string): OpenOver | null {
    const live = this.matches.liveView(matchId);
    return live ? openOver(live.state) : null;
  }
}

function sameOver(
  open: OpenOver | null,
  input: { innings: number; over: number },
): boolean {
  return (
    open !== null && open.innings === input.innings && open.over === input.over
  );
}

function toView(row: PredictionRow): PredictionView {
  return {
    innings: row.inningsNumber,
    over: row.overNumber,
    bucket: toBucket(row.bucket),
    points: row.points,
    createdAt: row.createdAt.toISOString(),
  };
}
