/**
 * One step of a simulated match: start an over if one is due, then bowl the
 * next ball. The simulator calls this once per tick; tests call it in a loop.
 */
import { chooseBowler } from './bowler-selection.js';
import { applyDelivery, beginOver, needsNewOver } from './match-engine.js';
import { drawDelivery } from './outcome-model.js';
import type { Rng } from './rng.js';
import type { MatchState, StepResult } from './types.js';

/** The next ball of a live match, with any over, innings or match events it caused. */
export function playBall(state: MatchState, rng: Rng): StepResult {
  if (state.status !== 'LIVE') throw new Error('The match is over');
  const overStarted = needsNewOver(state) ? beginOver(state, chooseBowler(state, rng)) : undefined;
  const result = applyDelivery(state, drawDelivery(state, rng));
  if (overStarted) result.events.overStarted = overStarted;
  return result;
}

/** Plays a match to the end. For tests and the range check. */
export function playToEnd(state: MatchState, rng: Rng): StepResult[] {
  const steps: StepResult[] = [];
  while (state.status === 'LIVE') steps.push(playBall(state, rng));
  return steps;
}
