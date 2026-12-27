import type { ChatMessage } from '../types/chat.types.js';
import { MemoryChatStore } from './memory-chat.store.js';

const message = (matchId: string, n: number): ChatMessage => ({
  id: `m${n}`,
  matchId,
  userId: 'u',
  name: 'Fan',
  text: `hello ${n}`,
  createdAt: new Date(0).toISOString(),
});

describe('MemoryChatStore', () => {
  afterEach(() => vi.useRealTimers());

  it('keeps only the latest messages of each match, oldest first', async () => {
    const store = new MemoryChatStore(3);
    for (let n = 1; n <= 5; n += 1) await store.push(message('a', n));
    await store.push(message('b', 9));
    expect((await store.recent('a')).map((m) => m.id)).toEqual([
      'm3',
      'm4',
      'm5',
    ]);
    expect((await store.recent('b')).map((m) => m.id)).toEqual(['m9']);
  });

  it('forgets a finished match after its expiry', async () => {
    vi.useFakeTimers();
    const store = new MemoryChatStore(10);
    await store.push(message('a', 1));
    await store.expire('a', 1000);
    vi.advanceTimersByTime(999);
    expect(await store.recent('a')).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(await store.recent('a')).toEqual([]);
  });
});
