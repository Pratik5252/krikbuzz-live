import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import type { Response } from 'express';
import { BallsQueryDto } from '../dto/balls-query.dto.js';
import { MatchesService } from '../services/matches.service.js';
import type { BallEvent, MatchDetailResponse, MatchSummary } from '../types/match.types.js';
import type { Scorecard } from '../utils/scorecard.js';

/** How long a browser may reuse a finished match read by id without asking again. */
const FINISHED_MAX_AGE_S = 24 * 60 * 60;

/**
 * Public match reads: anyone may watch without an account. `:id` is a
 * match id or a slug; `demo` is the always-live match.
 */
@Controller('matches')
export class MatchesController {
  constructor(private readonly matches: MatchesService) {}

  /** Live and upcoming matches, then the 20 most recent finished ones. */
  @Public()
  @Get()
  async list(): Promise<{ matches: MatchSummary[] }> {
    return { matches: await this.matches.list() };
  }

  /**
   * The match and its scoreboard. 404 for an unknown id. A finished match
   * read by its id never changes, so browsers may keep it: a reload then
   * costs no request. A slug can point at a newer match later, so a read by
   * slug is never cached.
   */
  @Public()
  @Get(':id')
  async detail(@Param('id') id: string, @Res({ passthrough: true }) res: Response): Promise<MatchDetailResponse> {
    const detail = await this.matches.detail(id);
    if (detail.match.status === 'COMPLETED' && detail.match.id === id) {
      res.setHeader('Cache-Control', `public, max-age=${FINISHED_MAX_AGE_S}, immutable`);
    }
    return detail;
  }

  /**
   * The full scorecard: batting and bowling cards, fall of wickets, extras,
   * runs per over and per phase. 404 for an unknown id. A finished match read
   * by its id is cached like its detail.
   */
  @Public()
  @Get(':id/scorecard')
  async scorecard(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ matchId: string; lastSeq: number; scorecard: Scorecard }> {
    const result = await this.matches.scorecard(id);
    if (result.scorecard.status === 'COMPLETED' && result.matchId === id) {
      res.setHeader('Cache-Control', `public, max-age=${FINISHED_MAX_AGE_S}, immutable`);
    }
    return result;
  }

  /** Every ball after `since`, in seq order. 400 for a bad `since`. */
  @Public()
  @Get(':id/balls')
  async balls(@Param('id') id: string, @Query() query: BallsQueryDto): Promise<{ balls: BallEvent[] }> {
    return { balls: await this.matches.ballsSince(id, query.since ?? 0) };
  }
}
