/**
 * Turns a scored delivery into the ball event fans receive, with a plain
 * commentary line built from the ball data alone. The AI line comes
 * later and never holds this up.
 */
import { oversText, scorebugOf } from '../engine/snapshot.js';
import type { BallFacts, MatchState, WicketType } from '../engine/types.js';
import type { BallEvent, PlayerRef } from '../types/match.types.js';

/** The stored facts the engine does not know: the row's seq, time and AI line. */
export interface StoredBall {
  seq: number;
  matchId: string;
  createdAt: Date;
  /** Null for a ball just bowled, or one no AI line was written for. */
  commentary: string | null;
}

/** Builds the event for a ball the state has just applied. */
export function toBallEvent(state: MatchState, facts: BallFacts, stored: StoredBall, done: { overComplete: boolean; inningsComplete: boolean }): BallEvent {
  const ref = playerLookup(state);
  const displayBall = facts.isValidDelivery ? facts.ballInOver : facts.ballInOver + 1;
  const overBall = `${facts.overNumber - 1}.${displayBall}`;
  const d = facts.delivery;
  const event: BallEvent = {
    type: 'ball',
    seq: stored.seq,
    matchId: stored.matchId,
    innings: facts.inningsNumber,
    over: facts.overNumber,
    ball: facts.ballInOver,
    overBall,
    bowler: ref(facts.bowlerId),
    batter: ref(facts.batterId),
    nonStriker: ref(facts.nonStrikerId),
    batterRuns: d.batterRuns,
    extras: d.extras,
    extraType: d.extraType,
    isValidDelivery: facts.isValidDelivery,
    wicketType: d.wicketType,
    dismissed: facts.dismissedPlayerId ? ref(facts.dismissedPlayerId) : null,
    freeHit: facts.wasFreeHit,
    label: facts.label,
    text: '',
    commentary: stored.commentary,
    score: { runs: facts.scoreAfter.runs, wickets: facts.scoreAfter.wickets, overs: oversText(facts.scoreAfter.legalBalls) },
    scorebug: scorebugOf(state, facts.inningsNumber),
    overComplete: done.overComplete,
    inningsComplete: done.inningsComplete,
    result: done.inningsComplete && facts.inningsNumber === 2 ? state.result : null,
    createdAt: stored.createdAt.toISOString(),
  };
  event.text = commentaryLine(event);
  return event;
}

/** "11.3 Bumrah to Head, FOUR". Only facts from the ball, nothing invented. */
export function commentaryLine(e: BallEvent): string {
  const line = `${e.overBall} ${e.bowler.name} to ${e.batter.name}, ${outcomeText(e)}`;
  return e.freeHit ? `${line} (free hit)` : line;
}

function outcomeText(e: BallEvent): string {
  if (e.wicketType) return wicketText(e.wicketType, e);
  switch (e.extraType) {
    case 'WIDE':
      return e.extras === 1 ? 'wide' : `${e.extras} wides`;
    case 'NO_BALL':
      return e.batterRuns > 0 ? `no-ball, ${runsText(e.batterRuns)} off the bat` : 'no-ball';
    case 'BYE':
      return e.extras === 1 ? '1 bye' : `${e.extras} byes`;
    case 'LEG_BYE':
      return e.extras === 1 ? '1 leg bye' : `${e.extras} leg byes`;
    default:
      return runsText(e.batterRuns);
  }
}

function runsText(runs: number): string {
  if (runs === 0) return 'no run';
  if (runs === 4) return 'FOUR';
  if (runs === 6) return 'SIX';
  return runs === 1 ? '1 run' : `${runs} runs`;
}

const HOW_OUT: Record<Exclude<WicketType, 'RUN_OUT'>, string> = {
  BOWLED: 'bowled',
  CAUGHT: 'caught',
  LBW: 'lbw',
  STUMPED: 'stumped',
  HIT_WICKET: 'hit wicket',
};

function wicketText(type: WicketType, e: BallEvent): string {
  const out = e.dismissed?.name ?? e.batter.name;
  if (type !== 'RUN_OUT') return `OUT! ${out} ${HOW_OUT[type]}`;
  const ran = e.batterRuns > 0 ? `, ${runsText(e.batterRuns)} completed` : '';
  return `OUT! ${out} run out${ran}`;
}

function playerLookup(state: MatchState): (id: string) => PlayerRef {
  const names = new Map(state.teams.flatMap((t) => t.players.map((p) => [p.id, p.name] as const)));
  return (id) => ({ id, name: names.get(id) ?? 'Unknown' });
}
