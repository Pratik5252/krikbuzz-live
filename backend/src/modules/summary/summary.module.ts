import { Module } from '@nestjs/common';
import { MatchesModule } from '../matches/matches.module.js';
import { InningsSummaryController } from './controllers/innings-summary.controller.js';
import { InningsSummaryRepository } from './innings-summary.repository.js';
import { InningsSummaryService } from './services/innings-summary.service.js';

/** AI summaries of finished innings: written once, stored, pushed on `/ws`, readable over HTTP. */
@Module({
  imports: [MatchesModule],
  controllers: [InningsSummaryController],
  providers: [InningsSummaryRepository, InningsSummaryService],
})
export class SummaryModule {}
