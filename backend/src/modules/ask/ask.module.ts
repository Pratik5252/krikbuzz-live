import { Module } from '@nestjs/common';
import { MatchesModule } from '../matches/matches.module.js';
import { AskController } from './controllers/ask.controller.js';
import { AskService } from './services/ask.service.js';

/**
 * Ask the match: a fan's question answered from the match's stored data.
 * Uses the shared text client from `core/ai` with its own models.
 */
@Module({
  imports: [MatchesModule],
  controllers: [AskController],
  providers: [AskService],
})
export class AskModule {}
