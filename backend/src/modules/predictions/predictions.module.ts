import { Module } from '@nestjs/common';
import { MatchesModule } from '../matches/matches.module.js';
import { LeaderboardController } from './controllers/leaderboard.controller.js';
import { PredictionsController } from './controllers/predictions.controller.js';
import { PredictionsRepository } from './predictions.repository.js';
import { LeaderboardService } from './services/leaderboard.service.js';
import { PredictionsService } from './services/predictions.service.js';
import { ScoringService } from './services/scoring.service.js';

/** Over calls, their scoring after each over, and each match's table. */
@Module({
  imports: [MatchesModule],
  controllers: [PredictionsController, LeaderboardController],
  providers: [
    PredictionsRepository,
    PredictionsService,
    ScoringService,
    LeaderboardService,
  ],
})
export class PredictionsModule {}
