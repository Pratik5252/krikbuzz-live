import { Logger } from '@nestjs/common';
import { Redis } from 'ioredis';

/** A command waits this long for a connection before failing. */
const CONNECT_TIMEOUT_MS = 5000;
/** The longest wait between reconnect attempts. */
const MAX_RECONNECT_DELAY_MS = 10_000;
/** A repeated connection error is logged at most this often. */
const ERROR_LOG_EVERY_MS = 30_000;

/**
 * Opens the connection to `url`, or returns null when there is none, so the
 * app runs without Redis. Commands fail at once while Redis is down instead
 * of queueing, so every caller can fall back to memory without waiting; the
 * connection keeps retrying in the background and is used again when it is back.
 */
export function createRedis(
  url: string | undefined,
  logger = new Logger('Redis'),
): Redis | null {
  if (!url) {
    logger.log('REDIS_URL is not set: running without Redis');
    return null;
  }
  const client = new Redis(url, {
    connectTimeout: CONNECT_TIMEOUT_MS,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    retryStrategy: (attempt) => Math.min(attempt * 500, MAX_RECONNECT_DELAY_MS),
  });

  let lastErrorLog = 0;
  // Without an error listener a lost connection would crash the process.
  client.on('error', (error: Error) => {
    if (Date.now() - lastErrorLog < ERROR_LOG_EVERY_MS) return;
    lastErrorLog = Date.now();
    logger.warn(`Redis unavailable: ${error.message}`);
  });
  client.on('ready', () => {
    lastErrorLog = 0;
    logger.log('Redis connected');
  });
  return client;
}
