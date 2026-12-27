import type { InningsState, MatchState } from '../../matches/engine/types.js';
import { openOver, overRuns } from './open-over.js';

function state(
  innings: Partial<InningsState>[],
  status: MatchState['status'] = 'LIVE',
): MatchState {
  return {
    format: 'T20',
    status,
    innings: innings.map(
      (i, index) =>
        ({
          number: (index + 1) as 1 | 2,
          overNumber: 0,
          complete: false,
          ...i,
        }) as InningsState,
    ),
  } as MatchState;
}

describe('openOver', () => {
  it('opens over 1 before the first ball', () => {
    expect(openOver(state([{}]))).toEqual({ innings: 1, over: 1 });
  });

  it('opens the over after the one being bowled', () => {
    expect(openOver(state([{ overNumber: 7 }]))).toEqual({
      innings: 1,
      over: 8,
    });
  });

  it('opens the first over of the chase during the last over of the first innings', () => {
    expect(openOver(state([{ overNumber: 20 }]))).toEqual({
      innings: 2,
      over: 1,
    });
  });

  it('opens nothing during the last over of the chase, or after the match', () => {
    expect(
      openOver(state([{ overNumber: 20, complete: true }, { overNumber: 20 }])),
    ).toBeNull();
    expect(
      openOver(
        state(
          [{ complete: true }, { overNumber: 3, complete: true }],
          'COMPLETED',
        ),
      ),
    ).toBeNull();
  });
});

describe('overRuns', () => {
  const ball = (
    innings: number,
    over: number,
    batterRuns: number,
    extras = 0,
  ) => ({ innings, over, batterRuns, extras });

  it('adds the runs of one over, extras included', () => {
    const events = [
      ball(1, 1, 4),
      ball(1, 2, 1),
      ball(1, 2, 0, 1),
      ball(1, 2, 6),
    ];
    expect(overRuns(events, 1, 2)).toBe(8);
    expect(overRuns(events, 1, 1)).toBe(4);
  });

  it('keeps the innings apart', () => {
    expect(overRuns([ball(1, 1, 2), ball(2, 1, 3)], 2, 1)).toBe(3);
  });
});
