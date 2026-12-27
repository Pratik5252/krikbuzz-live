import {
  Global,
  Inject,
  Injectable,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { REDIS, type RedisClient } from './redis.constants.js';
import { createRedis } from './redis.factory.js';

/** Closes the connection when the app shuts down. */
@Injectable()
class RedisLifecycle implements OnApplicationShutdown {
  constructor(@Inject(REDIS) private readonly redis: RedisClient) {}

  async onApplicationShutdown(): Promise<void> {
    if (!this.redis) return;
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect();
    }
  }
}

/**
 * One Redis connection for the whole process, from `REDIS_URL`, injected
 * with `@Inject(REDIS)`. Optional: without `REDIS_URL` the token holds null
 * and each feature uses its in-memory fallback.
 */
@Global()
@Module({
  providers: [
    { provide: REDIS, useFactory: () => createRedis(process.env['REDIS_URL']) },
    RedisLifecycle,
  ],
  exports: [REDIS],
})
export class RedisModule {}
