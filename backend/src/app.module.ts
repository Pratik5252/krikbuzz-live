import { Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthController } from './modules/health/controllers/health.controller.js';
import { MatchesModule } from './modules/matches/matches.module.js';

// Roles: put @Roles('admin') on admin-only routes. A route without it is
// open to any signed-in user.
@Module({
  imports: [PrismaModule, AuthModule, MatchesModule],
  controllers: [HealthController],
})
export class AppModule {}
