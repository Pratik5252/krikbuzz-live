import type { Redis } from 'ioredis';

/** Injection token for the shared Redis connection; null when `REDIS_URL` is unset. */
export const REDIS = Symbol('REDIS');

/** What `@Inject(REDIS)` gives: a connection, or null to run without Redis. */
export type RedisClient = Redis | null;
