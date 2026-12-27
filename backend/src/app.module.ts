import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { HttpErrorFilter } from './core/http/http-error.filter.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { RedisModule } from './core/redis/redis.module.js';
import { AiModule } from './core/ai/ai.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthController } from './modules/health/controllers/health.controller.js';
import { MatchesModule } from './modules/matches/matches.module.js';
import { ChatModule } from './modules/chat/chat.module.js';
import { CommentaryModule } from './modules/commentary/commentary.module.js';
import { AskModule } from './modules/ask/ask.module.js';
import { SummaryModule } from './modules/summary/summary.module.js';
import { PredictionsModule } from './modules/predictions/predictions.module.js';

// Roles: put @Roles('admin') on admin-only routes. A route without it is
// open to any signed-in user.
@Module({
  imports: [
    PrismaModule,
    RedisModule,
    AiModule,
    AuthModule,
    MatchesModule,
    PredictionsModule,
    ChatModule,
    CommentaryModule,
    AskModule,
    SummaryModule,
  ],
  controllers: [HealthController],
  // One JSON shape for every error response.
  providers: [{ provide: APP_FILTER, useClass: HttpErrorFilter }],
})
export class AppModule {}
