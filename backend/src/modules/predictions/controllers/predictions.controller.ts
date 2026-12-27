import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../../users/types/user.types.js';
import { CreatePredictionDto } from '../dto/create-prediction.dto.js';
import { PredictionsService } from '../services/predictions.service.js';
import type {
  PredictionView,
  PredictionsResponse,
} from '../types/prediction.types.js';

/** Over calls for a match. `:id` is a match id or a slug such as `demo`. */
@Controller('matches/:id/predictions')
export class PredictionsController {
  constructor(private readonly predictions: PredictionsService) {}

  /**
   * Calls the runs of the open over. 201 with the call; 409 when the over is
   * not open or already called; 401 signed out.
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body() body: CreatePredictionDto,
  ): Promise<{ prediction: PredictionView }> {
    return { prediction: await this.predictions.place(id, user, body) };
  }

  /** The over open for calls and, when signed in, the fan's own calls. */
  @Authenticate({ optional: true })
  @Get()
  list(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser | null,
  ): Promise<PredictionsResponse> {
    return this.predictions.forFan(id, user);
  }
}
