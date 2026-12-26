import './types/auth.types.js';
import { Module } from '@nestjs/common';
import { AuthenticationModule } from '@nestjs/authentication';
import { ThrottlerModule } from '@nestjs/throttler';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './controllers/auth.controller.js';
import { AuthSessionStore } from './auth-session.store.js';
import { CredentialsService } from './services/credentials.service.js';
import { JwtAuth } from './jwt-auth.provider.js';

/**
 * Sign-up, login, refresh and logout. `AuthenticationModule` installs a
 * global guard: every route needs a valid bearer token unless it is `@Public()`.
 */
@Module({
  imports: [
    AuthenticationModule.forRootAsync({
      useFactory: () => {
        const key = process.env['JWT_SECRET'];
        if (!key || Buffer.byteLength(key) < 32) {
          throw new Error('JWT_SECRET must be set and at least 32 bytes (see .env.example)');
        }
        return {
          accessToken: { key, ttl: '15m' },
          refreshToken: { ttl: '7d', absoluteTtl: '30d' },
          password: { logN: 15 }, // about 32 MiB and ~0.1 s per hash
        };
      },
    }),
    // Storage for @Throttle on signup and login. In memory, so per instance.
    ThrottlerModule.forRoot([{ name: 'default', limit: 10, ttl: 60_000 }]),
    UsersModule,
  ],
  controllers: [AuthController],
  providers: [AuthSessionStore, JwtAuth, CredentialsService],
})
export class AuthModule {}
