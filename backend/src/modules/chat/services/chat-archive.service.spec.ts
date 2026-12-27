import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';
import type { ChatMessagesRepository } from '../chat-messages.repository.js';
import type { ChatMessage } from '../types/chat.types.js';
import {
  ChatArchiveService,
  INSERT_TIMEOUT_MS,
  MEMORY_QUEUE_LIMIT,
  PENDING_KEY,
  isRowRejected,
} from './chat-archive.service.js';

function message(n: number): ChatMessage {
  return {
    id: `id-${n}`,
    matchId: 'm1',
    userId: 'u1',
    name: 'Fan',
    text: `message ${n}`,
    createdAt: new Date(Date.UTC(2026, 11, 27, 12, 0, n)).toISOString(),
  };
}

/** A table keyed by id, like the real one, that can be switched off. */
class FakeRepository {
  readonly rows = new Map<string, ChatMessage>();
  down = false;
  hang = false;
  rejectRow: ((m: ChatMessage) => boolean) | null = null;

  async insert(m: ChatMessage): Promise<boolean> {
    if (this.hang) return new Promise(() => {});
    if (this.down) throw new Error('connection refused');
    if (this.rejectRow?.(m))
      throw Object.assign(new Error('violates foreign key'), { code: '23503' });
    if (this.rows.has(m.id)) return false;
    this.rows.set(m.id, m);
    return true;
  }
}

/** The three list commands the archive uses, on one in-memory list. */
class FakeRedis {
  list: string[] = [];
  down = false;
  async rpush(key: string, value: string): Promise<number> {
    if (this.down) throw new Error('redis down');
    expect(key).toBe(PENDING_KEY);
    return this.list.push(value);
  }
  async lrange(_key: string, start: number, stop: number): Promise<string[]> {
    if (this.down) throw new Error('redis down');
    return this.list.slice(start, stop + 1);
  }
  async ltrim(_key: string, start: number): Promise<'OK'> {
    if (this.down) throw new Error('redis down');
    this.list = this.list.slice(start);
    return 'OK';
  }
}

function archive(repo: FakeRepository, redis: FakeRedis | null): ChatArchiveService {
  return new ChatArchiveService(
    repo as unknown as ChatMessagesRepository,
    redis as unknown as Redis | null,
  );
}

describe('ChatArchiveService', () => {
  let repo: FakeRepository;
  let redis: FakeRedis;
  beforeEach(() => {
    repo = new FakeRepository();
    redis = new FakeRedis();
  });
  afterEach(() => vi.useRealTimers());

  it('stores a message straight away when the database answers', async () => {
    await archive(repo, redis).save(message(1));
    expect([...repo.rows.keys()]).toEqual(['id-1']);
    expect(redis.list).toEqual([]);
  });

  it('queues in Redis when the insert fails, and stores everything on a later retry', async () => {
    const a = archive(repo, redis);
    repo.down = true;
    await a.save(message(1));
    await a.save(message(2));
    expect(redis.list).toHaveLength(2);

    await a.retry(); // still down: nothing leaves the queue
    expect(redis.list).toHaveLength(2);

    repo.down = false;
    await a.retry();
    expect([...repo.rows.keys()]).toEqual(['id-1', 'id-2']);
    expect(redis.list).toEqual([]);
  });

  it('falls back to memory when Redis is down too', async () => {
    const a = archive(repo, redis);
    repo.down = true;
    redis.down = true;
    await a.save(message(1));
    expect(a.waitingInMemory).toBe(1);

    repo.down = false;
    await a.retry();
    expect(a.waitingInMemory).toBe(0);
    expect(repo.rows.has('id-1')).toBe(true);
  });

  it('works with no Redis at all', async () => {
    const a = archive(repo, null);
    repo.down = true;
    await a.save(message(1));
    expect(a.waitingInMemory).toBe(1);
    repo.down = false;
    await a.retry();
    expect(repo.rows.has('id-1')).toBe(true);
  });

  it('gives up waiting on a hung insert, queues the message, and a retry makes no copy', async () => {
    vi.useFakeTimers();
    const a = archive(repo, redis);
    repo.hang = true;
    const saving = a.save(message(1));
    await vi.advanceTimersByTimeAsync(INSERT_TIMEOUT_MS);
    await saving;
    expect(redis.list).toHaveLength(1);

    // The hung insert did land after all; the retry adds nothing.
    repo.hang = false;
    repo.rows.set('id-1', message(1));
    await a.retry();
    expect(repo.rows.size).toBe(1);
    expect(redis.list).toEqual([]);
  });

  it('drops a message the database will never accept instead of blocking the queue behind it', async () => {
    const a = archive(repo, redis);
    repo.down = true;
    await a.save(message(1));
    await a.save(message(2));
    repo.down = false;
    repo.rejectRow = (m) => m.id === 'id-1';
    await a.retry();
    expect([...repo.rows.keys()]).toEqual(['id-2']);
    expect(redis.list).toEqual([]);
  });

  it('caps the memory queue, dropping the oldest', async () => {
    const a = archive(repo, null);
    repo.down = true;
    for (let n = 0; n <= MEMORY_QUEUE_LIMIT; n += 1) await a.save(message(n));
    expect(a.waitingInMemory).toBe(MEMORY_QUEUE_LIMIT);
  });
});

describe('isRowRejected', () => {
  it('spots integrity and data errors, also when wrapped', () => {
    expect(isRowRejected(Object.assign(new Error('fk'), { code: '23503' }))).toBe(true);
    expect(
      isRowRejected(new Error('wrapped', { cause: Object.assign(new Error('bad'), { code: '22P02' }) })),
    ).toBe(true);
  });

  it('leaves connection failures to the retry', () => {
    expect(isRowRejected(Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }))).toBe(false);
    expect(isRowRejected(Object.assign(new Error('down'), { code: '57P01' }))).toBe(false);
    expect(isRowRejected(new Error('timed out'))).toBe(false);
  });
});
