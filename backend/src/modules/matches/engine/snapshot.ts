/**
 * The scoreboard as the API returns it, computed from the match state after
 * each ball. Overs count legal balls only; rates round to 2 decimals.
 */
import { FORMATS } from './formats.js';
import type { InningsState, MatchState, WicketType } from './types.js';

export interface InningsSnapshot {
  number: 1 | 2;
  battingTeamId: string;
  bowlingTeamId: string;
  runs: number;
  wickets: number;
  /** Completed overs and balls, e.g. "12.3". */
  overs: string;
  legalBalls: number;
  extras: number;
  runRate: number;
  /** First innings only: today's run rate carried to the last over. */
  projected: number | null;
  target: number | null;
  required: { runs: number; balls: number; runRate: number | null } | null;
  complete: boolean;
}

export interface MatchSnapshot {
  status: MatchState['status'];
  format: MatchState['format'];
  teams: { id: string; code: string; name: string }[];
  tossWinnerId: string;
  innings: InningsSnapshot[];
  /** The live view of the current innings: who is in, who bowls, this over. */
  current: {
    inningsNumber: 1 | 2;
    overNumber: number;
    striker: BatterSnapshot;
    nonStriker: BatterSnapshot;
    bowler: BowlerSnapshot | null;
    thisOver: string[];
    freeHit: boolean;
    partnership: { runs: number; balls: number };
    lastWicket: { playerId: string; name: string; runs: number; balls: number; wicketType: WicketType; bowlerName: string; teamRuns: number; teamWickets: number } | null;
  };
  result: MatchState['result'];
}

export interface BatterSnapshot {
  playerId: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
}

export interface BowlerSnapshot {
  playerId: string;
  name: string;
  overs: string;
  runs: number;
  wickets: number;
  economy: number;
}

/** "12.3" for 75 legal balls. */
export function oversText(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

/** Runs per six legal balls, 0 before the first. */
export function runRate(runs: number, legalBalls: number): number {
  return legalBalls === 0 ? 0 : round2((runs * 6) / legalBalls);
}

export function snapshotOf(state: MatchState): MatchSnapshot {
  const rules = FORMATS[state.format];
  const name = nameLookup(state);
  const innings = state.innings[state.innings.length - 1]!;
  const last = innings.lastWicket;

  return {
    status: state.status,
    format: state.format,
    teams: state.teams.map((t) => ({ id: t.id, code: t.code, name: t.name })),
    tossWinnerId: state.tossWinnerId,
    innings: state.innings.map((i) => inningsSnapshot(i, rules.overs)),
    current: {
      inningsNumber: innings.number,
      overNumber: innings.overNumber,
      striker: batterOf(innings, innings.strikerId, name),
      nonStriker: batterOf(innings, innings.nonStrikerId, name),
      bowler: bowlerOf(innings, name),
      thisOver: [...innings.thisOver],
      freeHit: innings.freeHit,
      partnership: { ...innings.partnership },
      lastWicket: last ? { ...last, name: name(last.playerId), bowlerName: name(last.bowlerId) } : null,
    },
    result: state.result,
  };
}

/**
 * The figures a live scorebug shows after a ball, for that ball's innings:
 * the batters at the crease (striker for the next ball first), the bowler,
 * the partnership and the rates. Sent with every ball, so a fan's scorebug
 * moves with the feed and needs no extra request.
 */
export interface Scorebug {
  striker: BatterSnapshot;
  nonStriker: BatterSnapshot;
  bowler: BowlerSnapshot | null;
  partnership: { runs: number; balls: number };
  runRate: number;
  /** First innings only. */
  projected: number | null;
  /** Second innings only. */
  target: number | null;
  required: InningsSnapshot['required'];
  /** The next ball is a free hit. */
  freeHit: boolean;
}

/** The scorebug for innings `inningsNumber` as the state stands now. */
export function scorebugOf(state: MatchState, inningsNumber: 1 | 2): Scorebug {
  const name = nameLookup(state);
  const innings = state.innings[inningsNumber - 1]!;
  const totals = inningsSnapshot(innings, FORMATS[state.format].overs);
  return {
    striker: batterOf(innings, innings.strikerId, name),
    nonStriker: batterOf(innings, innings.nonStrikerId, name),
    bowler: bowlerOf(innings, name),
    partnership: { ...innings.partnership },
    runRate: totals.runRate,
    projected: totals.projected,
    target: totals.target,
    required: totals.required,
    freeHit: innings.freeHit,
  };
}

type NameOf = (id: string) => string;

function nameLookup(state: MatchState): NameOf {
  const names = new Map(state.teams.flatMap((t) => t.players.map((p) => [p.id, p.name] as const)));
  return (id) => names.get(id) ?? 'Unknown';
}

function batterOf(innings: InningsState, id: string, name: NameOf): BatterSnapshot {
  const line = innings.batters[id]!;
  return {
    playerId: id,
    name: name(id),
    runs: line.runs,
    balls: line.balls,
    fours: line.fours,
    sixes: line.sixes,
    strikeRate: line.balls === 0 ? 0 : round2((line.runs * 100) / line.balls),
  };
}

/** The bowler of the current over; between overs, the one who just finished. */
function bowlerOf(innings: InningsState, name: NameOf): BowlerSnapshot | null {
  const bowlerId = innings.bowlerId ?? innings.lastOverBowlerId;
  const line = bowlerId ? innings.bowlers[bowlerId] : undefined;
  if (!line) return null;
  return {
    playerId: line.playerId,
    name: name(line.playerId),
    overs: oversText(line.legalBalls),
    runs: line.runs,
    wickets: line.wickets,
    economy: runRate(line.runs, line.legalBalls),
  };
}

function inningsSnapshot(i: InningsState, overs: number): InningsSnapshot {
  const ballsLeft = overs * 6 - i.legalBalls;
  const crr = runRate(i.runs, i.legalBalls);
  let required: InningsSnapshot['required'] = null;
  if (i.target !== null) {
    const runs = Math.max(0, i.target - i.runs);
    required = { runs, balls: ballsLeft, runRate: ballsLeft > 0 ? round2((runs * 6) / ballsLeft) : null };
  }
  return {
    number: i.number,
    battingTeamId: i.battingTeamId,
    bowlingTeamId: i.bowlingTeamId,
    runs: i.runs,
    wickets: i.wickets,
    overs: oversText(i.legalBalls),
    legalBalls: i.legalBalls,
    extras: i.extras,
    runRate: crr,
    projected: i.number === 1 && !i.complete && i.legalBalls > 0 ? Math.round(i.runs + (crr * ballsLeft) / 6) : null,
    target: i.target,
    required,
    complete: i.complete,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
