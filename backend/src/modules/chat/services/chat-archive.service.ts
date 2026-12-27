import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { REDIS, type RedisClient } from '../../../core/redis/redis.constants.js';
import { ChatMessagesRepository } from '../chat-messages.repository.js';
import type { ChatMessage } from '../types/chat.types.js';

/** Redis list of messages waiting to be stored: never trimmed, oldest first. */
export const PENDING_KEY = 'chat:pending';
/** How long a send waits for the insert before it carries on and leaves the message to the retry. */
export const INSERT_TIMEOUT_MS = 2_000;
/** How often waiting messages are tried again. */
export const RETRY_EVERY_MS = 5_000;
/** Messages taken from the Redis queue per retry round. */
const RETRY_BATCH = 100;
/** The most messages the memory queue holds; past it the oldest is dropped and logged. */
export const MEMORY_QUEUE_LIMIT = 10_000;

/**
 * Keeps every chat message in Postgres, without ever holding up chat.
 *
 * A message is inserted as it is sent. If the insert fails or takes longer
 * than `INSERT_TIMEOUT_MS`, it goes to a waiting queue: a Redis list, or
 * memory when Redis is down too. Every `RETRY_EVERY_MS` the queue is tried
 * again until each message is stored. Order is not lost, because a message's
 * id and time are set when it is accepted and history sorts by them; copies
 * are not made, because the insert ignores an id it already has. Messages
 * still in the memory queue are lost if the process restarts first.
 */
@Injectable()
export class ChatArchiveService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChatArchiveService.name);
  private readonly memory: ChatMessage[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private retrying = false;

  constructor(
    private readonly repository: ChatMessagesRepository,
    @Inject(REDIS) private readonly redis: RedisClient,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.retry(), RETRY_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /** Stores a message, or queues it for a retry. Never rejects. */
  async save(message: ChatMessage): Promise<void> {
    try {
      await withTimeout(this.repository.insert(message), INSERT_TIMEOUT_MS);
    } catch (error) {
      this.logger.warn(
        `Chat message ${message.id} not stored yet, queued for retry: ${(error as Error).message}`,
      );
      await this.enqueue(message);
    }
  }

  /** Messages waiting in memory, for logs and tests. */
  get waitingInMemory(): number {
    return this.memory.length;
  }

  /** Puts a message in the Redis queue, or in memory when Redis does not answer. */
  private async enqueue(message: ChatMessage): Promise<void> {
    if (this.redis) {
      try {
        await this.redis.rpush(PENDING_KEY, JSON.stringify(message));
        return;
      } catch {
        // Redis is down too: keep it in memory.
      }
    }
    this.memory.push(message);
    if (this.memory.length > MEMORY_QUEUE_LIMIT) {
      const dropped = this.memory.shift()!;
      this.logger.error(
        `Chat retry queue full: message ${dropped.id} of ${dropped.matchId} dropped unstored`,
      );
    }
  }

  /**
   * One retry round: the memory queue, then a batch of the Redis queue. A
   * message leaves its queue only once stored; the round stops at the first
   * failure, since the database is likely still down.
   */
  async retry(): Promise<void> {
    if (this.retrying) return;
    this.retrying = true;
    try {
      await this.retryMemory();
      await this.retryRedis();
    } finally {
      this.retrying = false;
    }
  }

  private async retryMemory(): Promise<void> {
    let stored = 0;
    while (this.memory.length) {
      const message = this.memory[0]!;
      try {
        await this.repository.insert(message);
        stored += 1;
      } catch (error) {
        if (!this.dropIfPermanent(message, error)) break;
      }
      this.memory.shift();
    }
    if (stored)
      this.logger.log(`Stored ${stored} waiting chat messages from memory`);
  }

  private async retryRedis(): Promise<void> {
    if (!this.redis) return;
    let items: string[];
    try {
      items = await this.redis.lrange(PENDING_KEY, 0, RETRY_BATCH - 1);
    } catch {
      return;
    }
    let done = 0;
    let stored = 0;
    for (const item of items) {
      const message = JSON.parse(item) as ChatMessage;
      try {
        await this.repository.insert(message);
        stored += 1;
      } catch (error) {
        if (!this.dropIfPermanent(message, error)) break;
      }
      done += 1;
    }
    if (!done) return;
    try {
      // Only this process takes from the front; new messages are added at the back.
      await this.redis.ltrim(PENDING_KEY, done, -1);
      if (stored)
        this.logger.log(`Stored ${stored} waiting chat messages from Redis`);
    } catch {
      // Stays queued; the next round inserts them again, which adds nothing.
    }
  }

  /**
   * True, after logging, when retrying `message` can never work: the database
   * refused the row itself (say its fan was deleted meanwhile), not the
   * connection. Without this one such message would hold up the queue forever.
   */
  private dropIfPermanent(message: ChatMessage, error: unknown): boolean {
    if (!isRowRejected(error)) return false;
    this.logger.error(
      `Chat message ${message.id} of ${message.matchId} dropped unstored: ${(error as Error).message}`,
    );
    return true;
  }
}

/**
 * True when Postgres rejected the row's data (SQLSTATE class 22, data
 * exception, or 23, integrity violation), looking through wrapped causes.
 */
export function isRowRejected(error: unknown): boolean {
  for (let e: unknown = error, depth = 0; e && depth < 5; depth += 1) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string' && /^2[23][0-9A-Z]{3}$/.test(code)) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/** Rejects if `promise` has not settled within `ms`. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
