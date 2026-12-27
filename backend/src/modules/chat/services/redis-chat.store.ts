import type { Redis } from 'ioredis';
import type { ChatMessage, ChatStore } from '../types/chat.types.js';
import type { MemoryChatStore } from './memory-chat.store.js';

/** A list nobody writes to for this long is dropped, even if its match never ended cleanly. */
const IDLE_EXPIRY_S = 24 * 60 * 60;

/** `chat:<matchId>`: newest message first. */
export function chatKey(matchId: string): string {
  return `chat:${matchId}`;
}

/**
 * The latest messages of each match in a Redis list: shared by every
 * instance and kept across a deploy. Every message is also kept in the
 * memory store, so when Redis does not answer, sending and reading carry on
 * from memory; only history from other instances is missing meanwhile.
 */
export class RedisChatStore implements ChatStore {
  constructor(
    private readonly redis: Redis,
    private readonly memory: MemoryChatStore,
    private readonly limit: number,
  ) {}

  /**
   * LPUSH, LTRIM and EXPIRE in one round trip. A Redis failure is not an
   * error here: the message is already in memory, and the connection logs
   * the outage once instead of once per message.
   */
  async push(message: ChatMessage): Promise<void> {
    await this.memory.push(message);
    const key = chatKey(message.matchId);
    try {
      await this.redis
        .multi()
        .lpush(key, JSON.stringify(message))
        .ltrim(key, 0, this.limit - 1)
        .expire(key, IDLE_EXPIRY_S)
        .exec();
    } catch {
      // Served from memory until Redis is back.
    }
  }

  async recent(matchId: string): Promise<ChatMessage[]> {
    try {
      const items = await this.redis.lrange(
        chatKey(matchId),
        0,
        this.limit - 1,
      );
      return items.reverse().map((item) => JSON.parse(item) as ChatMessage);
    } catch {
      return this.memory.recent(matchId);
    }
  }

  async expire(matchId: string, ttlMs: number): Promise<void> {
    await this.memory.expire(matchId, ttlMs);
    await this.redis.pexpire(chatKey(matchId), ttlMs);
  }
}
