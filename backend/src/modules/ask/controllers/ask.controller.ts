import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { UserThrottlerGuard } from '../../chat/guards/user-throttler.guard.js';
import { AskQuestionDto } from '../dto/ask-question.dto.js';
import { AskService, AskUnavailableError } from '../services/ask.service.js';

/** Questions about a match. `:id` is a match id or a slug such as `demo`. */
@Controller('matches/:id/ask')
export class AskController {
  constructor(private readonly asks: AskService) {}

  /**
   * Answers a question from the match's stored data. 200 with `{ answer }`,
   * which is the refusal when the data cannot answer; 400 for an empty or
   * over-long question; 401 signed out; 404 no such match; 429 with
   * `Retry-After` past 5 questions a minute; 503 when Ask is off or the
   * models are busy, with `Retry-After` when waiting will help.
   */
  @Post()
  @HttpCode(HttpStatus.OK)
  @UseGuards(UserThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async ask(
    @Param('id') id: string,
    @Body() body: AskQuestionDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ answer: string }> {
    try {
      return { answer: await this.asks.ask(id, body.question) };
    } catch (error) {
      if (!(error instanceof AskUnavailableError)) throw error;
      if (error.retryAfterS !== null)
        res.setHeader('Retry-After', String(error.retryAfterS));
      throw new ServiceUnavailableException(error.message);
    }
  }
}
