import { createRedis } from './redis.factory.js';

describe('createRedis', () => {
  it('returns null without a URL, so the app runs without Redis', () => {
    expect(createRedis(undefined, { log: vi.fn() } as never)).toBeNull();
  });
});
