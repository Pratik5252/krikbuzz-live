/**
 * Picks each over's bowler: weighted by phase (pace with the new ball and at
 * the death, spin in the middle), never the bowler of the previous over, never
 * past the format's quota, and never a pick that would leave the rest of the
 * innings impossible to bowl. Five bowlers with a 4-over quota cover exactly
 * 20 overs (10 for 50 in an ODI), so that last check is what keeps a full
 * innings legal.
 */
import { FORMATS, phaseOf, type Phase } from './formats.js';
import { pickWeighted, type Rng } from './rng.js';
import type { MatchState, PlayerInfo } from './types.js';

/** Style preference per phase. */
const STYLE_WEIGHT: Readonly<Record<Phase['name'], Readonly<Record<PlayerInfo['bowlingStyle'], number>>>> = {
  powerplay: { PACE: 1.4, SPIN: 0.7 },
  middle: { PACE: 0.8, SPIN: 1.5 },
  death: { PACE: 1.5, SPIN: 0.6 },
};

/**
 * True when `remaining` overs can still be shared among bowlers with these
 * capacities, no bowler twice in a row, and `blocked` not bowling the first of
 * them. A bowler can bowl at most every other over: ceil(n/2) of n, or
 * floor(n/2) when barred from the first.
 */
export function canComplete(capacities: ReadonlyMap<string, number>, remaining: number, blocked: string | null): boolean {
  if (remaining <= 0) return true;
  let usable = 0;
  for (const [id, capacity] of capacities) {
    const cap = id === blocked ? Math.floor(remaining / 2) : Math.ceil(remaining / 2);
    usable += Math.min(capacity, cap);
  }
  return usable >= remaining;
}

/** The bowler for the next over of the current innings. */
export function chooseBowler(state: MatchState, rng: Rng): string {
  const innings = state.innings[state.innings.length - 1]!;
  const rules = FORMATS[state.format];
  const team = state.teams.find((t) => t.id === innings.bowlingTeamId)!;
  const nextOver = innings.overNumber + 1;
  const phase = phaseOf(rules, nextOver);
  const oversAfterThis = rules.overs - nextOver;

  const bowlers = team.players.filter((p) => p.bowlingOrder !== null);
  const capacity = new Map(bowlers.map((p) => [p.id, rules.maxOversPerBowler - (innings.oversByBowler[p.id] ?? 0)]));

  const weights: Record<string, number> = {};
  for (const p of bowlers) {
    const left = capacity.get(p.id)!;
    if (p.id === innings.lastOverBowlerId || left < 1) continue;
    const after = new Map(capacity).set(p.id, left - 1);
    if (!canComplete(after, oversAfterThis, p.id)) continue;
    weights[p.id] = bowlerWeight(p, phase, left / rules.maxOversPerBowler);
  }
  if (Object.keys(weights).length > 0) return pickWeighted(rng, weights);

  // Only with fewer than five frontline bowlers: the best part-timer with overs left.
  const fallback = team.players
    .filter((p) => p.id !== innings.lastOverBowlerId && (innings.oversByBowler[p.id] ?? 0) < rules.maxOversPerBowler)
    .sort((a, b) => b.bowling - a.bowling)[0];
  if (!fallback) throw new Error(`Team ${team.code} has no bowler for over ${nextOver}`);
  return fallback.id;
}

/** How likely a captain is to throw this bowler the ball now. */
function bowlerWeight(p: PlayerInfo, phase: Phase, quotaLeft: number): number {
  let weight = STYLE_WEIGHT[phase.name][p.bowlingStyle] * (p.bowling / 80) ** 2;
  const strike = p.bowlingOrder !== null && p.bowlingOrder <= 2;
  if (strike && phase.name !== 'middle') weight *= 1.5; // the two best open and close
  if (strike && phase.name === 'middle') weight *= 0.6; // and are saved for the death
  return weight * (quotaLeft + 0.25); // spread the overs rather than bowl one bowler out
}
