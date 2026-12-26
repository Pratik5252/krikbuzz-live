import { Controller, Get, Param, Query } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { BallsQueryDto } from '../dto/balls-query.dto.js';
import { MatchesService } from '../services/matches.service.js';
import type { BallEvent, MatchDetailResponse, MatchSummary } from '../types/match.types.js';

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

  /** The match and its scoreboard. 404 for an unknown id. */
  @Public()
  @Get(':id')
  detail(@Param('id') id: string): Promise<MatchDetailResponse> {
    return this.matches.detail(id);
  }

  /** Every ball after `since`, in seq order. 400 for a bad `since`. */
  @Public()
  @Get(':id/balls')
  async balls(@Param('id') id: string, @Query() query: BallsQueryDto): Promise<{ balls: BallEvent[] }> {
    return { balls: await this.matches.ballsSince(id, query.since ?? 0) };
  }
}
