import type { Redis } from 'ioredis';
import type { ChatMessage } from '../types/chat.types.js';
import { MemoryChatStore } from './memory-chat.store.js';
import { chatKey, RedisChatStore } from './redis-chat.store.js';

/** The list commands the store uses, on a Map; `down` makes every command fail as Redis does without a connection. */
class FakeRedis {
  lists = new Map<string, string[]>();
  ttls = new Map<string, number>();
  down = false;

  multi() {
    const ops: (() => void)[] = [];
    const chain = {
      lpush: (key: string, value: string) => (
        ops.push(() =>
          this.lists.set(key, [value, ...(this.lists.get(key) ?? [])]),
        ),
        chain
      ),
      ltrim: (key: string, start: number, stop: number) => (
        ops.push(() =>
          this.lists.set(
            key,
            (this.lists.get(key) ?? []).slice(start, stop + 1),
          ),
        ),
        chain
      ),
      expire: (key: string, seconds: number) => (
        ops.push(() => this.ttls.set(key, seconds * 1000)),
        chain
      ),
      exec: async () => {
        this.fail();
        ops.forEach((op) => op());
        return ops.map(() => [null, 'OK']);
      },
    };
    return chain;
  }

  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    this.fail();
    return (this.lists.get(key) ?? []).slice(start, stop + 1);
  }

  async pexpire(key: string, ms: number): Promise<number> {
    this.fail();
    this.ttls.set(key, ms);
    return 1;
  }

  private fail(): void {
    if (this.down)
      throw new Error(
        "Stream isn't writeable and enableOfflineQueue options is false",
      );
  }
}

const message = (n: number, matchId = 'm1'): ChatMessage => ({
  id: `id${n}`,
  matchId,
  userId: 'u',
  name: 'Fan',
  text: `msg ${n}`,
  createdAt: '',
});

function setup(limit = 3) {
  const redis = new FakeRedis();
  const store = new RedisChatStore(
    redis as unknown as Redis,
    new MemoryChatStore(limit),
    limit,
  );
  return { redis, store };
}

describe('RedisChatStore', () => {
  it('keeps the latest messages in one list per match, read back oldest first', async () => {
    const { redis, store } = setup();
    for (let n = 1; n <= 5; n += 1) await store.push(message(n));
    expect(redis.lists.get(chatKey('m1'))).toHaveLength(3);
    expect((await store.recent('m1')).map((m) => m.id)).toEqual([
      'id3',
      'id4',
      'id5',
    ]);
    expect(redis.ttls.get(chatKey('m1'))).toBe(24 * 60 * 60 * 1000);
  });

  it('carries on from memory while Redis is down', async () => {
    const { redis, store } = setup();
    await store.push(message(1));
    redis.down = true;
    await expect(store.push(message(2))).resolves.toBeUndefined();
    expect((await store.recent('m1')).map((m) => m.id)).toEqual(['id1', 'id2']);
  });

  it('sets the expiry of a finished match in Redis', async () => {
    const { redis, store } = setup();
    await store.push(message(1));
    await store.expire('m1', 3_600_000);
    expect(redis.ttls.get(chatKey('m1'))).toBe(3_600_000);
  });
});
