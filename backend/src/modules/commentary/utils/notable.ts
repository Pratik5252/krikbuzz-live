import type { BallEvent } from '../../matches/types/match.types.js';

/**
 * Balls that get an AI line: a boundary, a wicket, the last ball of an over,
 * and the ball that ends an innings or the match. About a third of all balls,
 * so one free model's per-minute quota covers them; every other ball keeps
 * the line built from its own data.
 */
export function isNotable(ball: BallEvent): boolean {
  return (
    ball.batterRuns === 4 ||
    ball.batterRuns === 6 ||
    ball.wicketType !== null ||
    ball.overComplete ||
    ball.inningsComplete ||
    ball.result !== null
  );
}
