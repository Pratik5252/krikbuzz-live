/**
 * The probability of each delivery outcome: phase base rates, scaled by
 * batter-versus-bowler skill and by the match situation, then drawn with the
 * seeded RNG. Multiplying rates by exp(linear terms) and renormalising is a
 * multinomial logit, so no outcome ever reaches 0 or 1: a weak batter can
 * still hit a six and a great one can still get out first ball.
 */
import { FORMATS, phaseOf, type BaseRates, type OutcomeKey } from './formats.js';
import { pickWeighted, type Rng } from './rng.js';
import type { BowlingStyle, Delivery, InningsState, MatchState, PlayerInfo, WicketType } from './types.js';

/** What the model needs to know about the moment, beyond the two players. */
export interface Situation {
  wicketsDown: number;
  /** Legal balls left in the innings. */
  ballsLeft: number;
  /** Runs still needed in a chase; null in the first innings. */
  runsNeeded: number | null;
  /** The format's par run rate, to measure chase pressure against. */
  parRunRate: number;
  freeHit: boolean;
}

/** Share of dismissals by type, per bowling style. Run outs are not the bowler's wicket. */
const WICKET_TYPES: Readonly<Record<BowlingStyle, Readonly<Record<WicketType, number>>>> = {
  PACE: { CAUGHT: 0.58, BOWLED: 0.19, LBW: 0.14, RUN_OUT: 0.07, STUMPED: 0.01, HIT_WICKET: 0.01 },
  SPIN: { CAUGHT: 0.55, BOWLED: 0.15, LBW: 0.14, RUN_OUT: 0.06, STUMPED: 0.09, HIT_WICKET: 0.01 },
};

/** Runs added to a wide's one-run penalty: none, run, run two, or it beats the keeper to the rope. */
const WIDE_RUNS = { '0': 0.86, '1': 0.07, '2': 0.02, '4': 0.05 } as const;
/** Runs off the bat on a no-ball (the penalty run is separate). */
const NO_BALL_BAT_RUNS = { '0': 0.45, '1': 0.3, '2': 0.06, '4': 0.13, '6': 0.06 } as const;
/** Runs on a bye or leg bye. */
const BYE_RUNS = { '1': 0.75, '2': 0.1, '4': 0.15 } as const;

/** Share of wickets a free hit keeps: only a run out can dismiss on one (Law 21.18). */
const FREE_HIT_WICKET_SHARE = 0.07;

/**
 * Outcome weights for one delivery. They are relative: `pickWeighted` divides
 * by their sum.
 */
export function outcomeWeights(rates: BaseRates, striker: PlayerInfo, bowler: PlayerInfo, s: Situation): Record<OutcomeKey, number> {
  const w: Record<OutcomeKey, number> = { ...rates };

  // Skill: positive edge favours the batter. Both terms run from about -1 to 1.
  const edge = (striker.batting - bowler.bowling) / 100;
  const aggr = (striker.aggression - 50) / 50;
  const ctrl = (bowler.control - 50) / 50;
  w.wicket *= Math.exp(-0.8 * edge + 0.25 * aggr);
  w.four *= Math.exp(0.8 * edge + 0.5 * aggr - 0.4 * ctrl);
  w.six *= Math.exp(0.9 * edge + 0.9 * aggr - 0.4 * ctrl);
  w.dot *= Math.exp(-0.6 * edge - 0.4 * aggr + 0.3 * ctrl);
  const running = Math.exp(0.3 * edge);
  w.one *= running;
  w.two *= running;
  w.three *= running;
  w.wide *= Math.exp(-0.4 * ctrl);
  w.noBall *= Math.exp(-0.4 * ctrl);

  // Chase pressure: a required rate above par makes batters swing, and get out, more.
  if (s.runsNeeded !== null && s.ballsLeft > 0) {
    const requiredRate = (s.runsNeeded * 6) / s.ballsLeft;
    const pressure = clamp((requiredRate - s.parRunRate) / s.parRunRate, -0.8, 1.5);
    w.six *= Math.exp(0.6 * pressure);
    w.four *= Math.exp(0.4 * pressure);
    w.wicket *= Math.exp(0.45 * pressure);
    w.dot *= Math.exp(-0.2 * pressure);
  }

  // Caution: with the tail exposed and overs to bat, batters protect their wicket.
  if (s.ballsLeft > 30) {
    const caution = Math.max(0, s.wicketsDown - 4) / 6;
    w.four *= Math.exp(-0.5 * caution);
    w.six *= Math.exp(-0.5 * caution);
    w.wicket *= Math.exp(-0.3 * caution);
  }

  if (s.freeHit) {
    w.wicket *= FREE_HIT_WICKET_SHARE;
    w.six *= 1.6;
    w.four *= 1.25;
  }
  return w;
}

/** Turns a drawn outcome into the runs, extras and dismissal of a delivery. */
export function resolveOutcome(key: OutcomeKey, rng: Rng, bowler: PlayerInfo, freeHit: boolean): Delivery {
  const plain = (batterRuns: number): Delivery => ({ batterRuns, extras: 0, extraType: null, wicketType: null, dismissed: null });
  switch (key) {
    case 'dot':
      return plain(0);
    case 'one':
      return plain(1);
    case 'two':
      return plain(2);
    case 'three':
      return plain(3);
    case 'four':
      return plain(4);
    case 'six':
      return plain(6);
    case 'wide':
      return { batterRuns: 0, extras: 1 + Number(pickWeighted(rng, WIDE_RUNS)), extraType: 'WIDE', wicketType: null, dismissed: null };
    case 'noBall':
      return { batterRuns: Number(pickWeighted(rng, NO_BALL_BAT_RUNS)), extras: 1, extraType: 'NO_BALL', wicketType: null, dismissed: null };
    case 'bye':
      return { batterRuns: 0, extras: Number(pickWeighted(rng, BYE_RUNS)), extraType: 'BYE', wicketType: null, dismissed: null };
    case 'legBye':
      return { batterRuns: 0, extras: Number(pickWeighted(rng, BYE_RUNS)), extraType: 'LEG_BYE', wicketType: null, dismissed: null };
    case 'wicket': {
      const wicketType: WicketType = freeHit ? 'RUN_OUT' : pickWeighted(rng, WICKET_TYPES[bowler.bowlingStyle]);
      if (wicketType !== 'RUN_OUT') return { ...plain(0), wicketType, dismissed: 'striker' };
      // A run out can come after a completed run, at either end.
      return {
        batterRuns: rng.next() < 0.5 ? 0 : 1,
        extras: 0,
        extraType: null,
        wicketType,
        dismissed: rng.next() < 0.7 ? 'striker' : 'non-striker',
      };
    }
  }
}

/** Draws the next delivery of the current innings. The over must have a bowler. */
export function drawDelivery(state: MatchState, rng: Rng): Delivery {
  const innings = state.innings[state.innings.length - 1]!;
  if (!innings.bowlerId) throw new Error('No bowler: begin the over first');
  const rules = FORMATS[state.format];
  const striker = findPlayer(state, innings.battingTeamId, innings.strikerId);
  const bowler = findPlayer(state, innings.bowlingTeamId, innings.bowlerId);
  const weights = outcomeWeights(phaseOf(rules, innings.overNumber).rates, striker, bowler, situationOf(innings, rules.overs, rules.parRunRate));
  return resolveOutcome(pickWeighted(rng, weights), rng, bowler, innings.freeHit);
}

/** The situation the model reads, from the innings so far. */
export function situationOf(innings: InningsState, overs: number, parRunRate: number): Situation {
  return {
    wicketsDown: innings.wickets,
    ballsLeft: overs * 6 - innings.legalBalls,
    runsNeeded: innings.target === null ? null : innings.target - innings.runs,
    parRunRate,
    freeHit: innings.freeHit,
  };
}

/** A player of the given team. Throws when the id is not in that team. */
export function findPlayer(state: MatchState, teamId: string, playerId: string): PlayerInfo {
  const team = state.teams.find((t) => t.id === teamId);
  const player = team?.players.find((p) => p.id === playerId);
  if (!player) throw new Error(`Player ${playerId} is not in team ${teamId}`);
  return player;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
