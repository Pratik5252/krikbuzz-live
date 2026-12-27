import { FORMATS } from '../../matches/engine/formats.js';
import type { MatchState } from '../../matches/engine/types.js';
import type { OpenOver } from '../types/prediction.types.js';

/**
 * The one over fans may call now: the over after the one being bowled (or
 * the first, before a ball). During the last over of the first innings that
 * is the first over of the chase. Null once the match is over or no over is
 * left. An over locks when its first ball is bowled.
 */
export function openOver(state: MatchState): OpenOver | null {
  if (state.status === 'COMPLETED') return null;
  const innings = state.innings.at(-1);
  if (!innings || innings.complete) return null;
  const next = innings.overNumber + 1;
  if (next <= FORMATS[state.format].overs)
    return { innings: innings.number, over: next };
  return innings.number === 1 ? { innings: 2, over: 1 } : null;
}

/** Runs off one over, extras included, from the balls bowled so far. */
export function overRuns(
  events: readonly {
    innings: number;
    over: number;
    batterRuns: number;
    extras: number;
  }[],
  innings: number,
  over: number,
): number {
  let runs = 0;
  // The over's balls are the last ones; stop at the first ball of an earlier over.
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ball = events[i]!;
    if (ball.innings !== innings || ball.over !== over) {
      if (
        ball.innings < innings ||
        (ball.innings === innings && ball.over < over)
      )
        break;
      continue;
    }
    runs += ball.batterRuns + ball.extras;
  }
  return runs;
}
