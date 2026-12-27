import { describe, expect, it } from 'vitest';
import { uuid7 } from './uuid7.js';

describe('uuid7', () => {
  it('is a version 7, variant 10 UUID carrying the time in ms', () => {
    const id = uuid7(Date.UTC(2026, 11, 27, 12));
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(parseInt(id.replace(/-/g, '').slice(0, 12), 16)).toBeGreaterThanOrEqual(
      Date.UTC(2026, 11, 27, 12),
    );
  });

  it('sorts in creation order, even within one millisecond or if the clock steps back', () => {
    const t = Date.UTC(2030, 0, 1);
    const ids = [uuid7(t), uuid7(t), uuid7(t), uuid7(t - 5), uuid7(t + 1)];
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('stays ordered past 4,096 ids in one millisecond', () => {
    const t = Date.UTC(2031, 0, 1);
    const ids = Array.from({ length: 5_000 }, () => uuid7(t));
    expect([...ids].sort()).toEqual(ids);
  });
});
