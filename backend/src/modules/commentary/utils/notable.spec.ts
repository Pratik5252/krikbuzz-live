import { describe, expect, it } from 'vitest';
import type { BallEvent } from '../../matches/types/match.types.js';
import { isNotable } from './notable.js';

/** Only the fields `isNotable` reads; a dot ball mid-over by default. */
function ball(fields: Partial<BallEvent> = {}): BallEvent {
  return {
    batterRuns: 0,
    wicketType: null,
    overComplete: false,
    inningsComplete: false,
    result: null,
    ...fields,
  } as BallEvent;
}

describe('isNotable', () => {
  it('picks boundaries, wickets and the balls that end an over, an innings or the match', () => {
    expect(isNotable(ball({ batterRuns: 4 }))).toBe(true);
    expect(isNotable(ball({ batterRuns: 6 }))).toBe(true);
    expect(isNotable(ball({ wicketType: 'BOWLED' }))).toBe(true);
    expect(isNotable(ball({ overComplete: true }))).toBe(true);
    expect(isNotable(ball({ inningsComplete: true }))).toBe(true);
    expect(
      isNotable(ball({ result: { winnerTeamId: null, text: 'Match tied' } })),
    ).toBe(true);
  });

  it('leaves out dots, singles, twos and threes mid-over', () => {
    for (const runs of [0, 1, 2, 3])
      expect(isNotable(ball({ batterRuns: runs }))).toBe(false);
  });
});
