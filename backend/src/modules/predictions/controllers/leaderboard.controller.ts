import { Controller, Get, Param } from '@nestjs/common';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../../users/types/user.types.js';
import { LeaderboardService } from '../services/leaderboard.service.js';
import type { LeaderboardResponse } from '../types/prediction.types.js';

/** A match's prediction table. Open to anyone; a signed-in fan also gets their own place. */
@Controller('matches/:id/leaderboard')
export class LeaderboardController {
  constructor(private readonly leaderboard: LeaderboardService) {}

  @Authenticate({ optional: true })
  @Get()
  get(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser | null,
  ): Promise<LeaderboardResponse> {
    return this.leaderboard.get(id, user?.id ?? null);
  }
}
