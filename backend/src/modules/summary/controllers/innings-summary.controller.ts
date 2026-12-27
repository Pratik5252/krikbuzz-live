import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Res,
  ServiceUnavailableException,
  BadRequestException,
} from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import type { Response } from 'express';
import {
  InningsSummaryService,
  SummaryUnavailableError,
} from '../services/innings-summary.service.js';
import type { InningsSummaryView } from '../types/summary.types.js';

/** Innings summaries. `:id` is a match id or a slug such as `demo`. */
@Controller('matches/:id/innings/:n/summary')
export class InningsSummaryController {
  constructor(private readonly summaries: InningsSummaryService) {}

  /**
   * The AI summary of a finished innings. 200 with `{ summary }`; 400 for an
   * innings other than 1 or 2; 404 for no such match or an innings still in
   * play; 503 while there is none to show, with `Retry-After` when asking
   * again later can help.
   */
  @Public()
  @Get()
  async get(
    @Param('id') id: string,
    @Param('n', ParseIntPipe) n: number,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ summary: InningsSummaryView }> {
    if (n !== 1 && n !== 2) throw new BadRequestException('innings must be 1 or 2');
    try {
      return { summary: await this.summaries.get(id, n) };
    } catch (error) {
      if (!(error instanceof SummaryUnavailableError)) throw error;
      if (error.retryAfterS !== null)
        res.setHeader('Retry-After', String(error.retryAfterS));
      throw new ServiceUnavailableException(error.message);
    }
  }
}
