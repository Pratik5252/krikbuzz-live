import { Module } from '@nestjs/common';
import { MatchesModule } from '../matches/matches.module.js';
import { CommentaryService } from './services/commentary.service.js';

/**
 * AI commentary: one line per ball, stored on the ball and pushed on `/ws`.
 * Uses the shared text model from `core/ai`.
 */
@Module({
  imports: [MatchesModule],
  providers: [CommentaryService],
})
export class CommentaryModule {}
