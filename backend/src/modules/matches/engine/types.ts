import type { Format } from './formats.js';

export type ExtraType = 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';
export type WicketType = 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED' | 'HIT_WICKET';
export type BowlingStyle = 'PACE' | 'SPIN';

export interface PlayerInfo {
  id: string;
  name: string;
  battingOrder: number;
  /** Null when the player does not bowl in this line-up. */
  bowlingOrder: number | null;
  batting: number;
  aggression: number;
  bowling: number;
  control: number;
  bowlingStyle: BowlingStyle;
}

export interface TeamInfo {
  id: string;
  code: string;
  name: string;
  /** Sorted by batting order. */
  players: PlayerInfo[];
}

/**
 * What happened on one delivery. Everything else (balls faced, strike, overs,
 * free hit) is derived from it by the rules, so a stored ball row replays exactly.
 */
export interface Delivery {
  /** Runs off the bat. */
  batterRuns: number;
  /** All extra runs, including the one-run penalty for a wide or no-ball. */
  extras: number;
  extraType: ExtraType | null;
  wicketType: WicketType | null;
  dismissed: 'striker' | 'non-striker' | null;
}

export interface BatterLine {
  playerId: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
}

export interface BowlerLine {
  playerId: string;
  legalBalls: number;
  runs: number;
  wickets: number;
}

export interface LastWicket {
  playerId: string;
  runs: number;
  balls: number;
  wicketType: WicketType;
  bowlerId: string;
  teamRuns: number;
  teamWickets: number;
}

export interface InningsState {
  number: 1 | 2;
  battingTeamId: string;
  bowlingTeamId: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  extras: number;
  strikerId: string;
  nonStrikerId: string;
  /** Index into the batting team's players of the next batter in. */
  nextBatterIndex: number;
  batters: Record<string, BatterLine>;
  bowlers: Record<string, BowlerLine>;
  /** Overs started per bowler, the current one included. */
  oversByBowler: Record<string, number>;
  /** 1-based number of the current over; 0 before the first ball. */
  overNumber: number;
  /** Legal balls bowled in the current over. */
  ballsInOver: number;
  /** Bowler of the current over; null between overs. */
  bowlerId: string | null;
  lastOverBowlerId: string | null;
  /** Short labels of this over's deliveries, e.g. ["1", "4", "wd", "W"]. */
  thisOver: string[];
  freeHit: boolean;
  partnership: { runs: number; balls: number };
  lastWicket: LastWicket | null;
  /** Runs needed to win; only in the second innings. */
  target: number | null;
  complete: boolean;
}

export interface MatchResult {
  winnerTeamId: string | null;
  /** e.g. "IND won by 5 wickets", "AUS won by 12 runs", "Match tied". */
  text: string;
}

export interface MatchState {
  format: Format;
  teams: [TeamInfo, TeamInfo];
  tossWinnerId: string;
  innings: InningsState[];
  status: 'LIVE' | 'COMPLETED';
  result: MatchResult | null;
}

/** The facts of one bowled delivery, for storage and broadcast. */
export interface BallFacts {
  inningsNumber: 1 | 2;
  overNumber: number;
  /** Legal balls in the over after this delivery (a wide or no-ball does not advance it). */
  ballInOver: number;
  batterId: string;
  nonStrikerId: string;
  bowlerId: string;
  delivery: Delivery;
  isValidDelivery: boolean;
  dismissedPlayerId: string | null;
  label: string;
  scoreAfter: { runs: number; wickets: number; legalBalls: number };
  /** True when this delivery was a free hit. */
  wasFreeHit: boolean;
  /** True when the next delivery is a free hit. */
  nextIsFreeHit: boolean;
}

export interface StepEvents {
  overStarted?: { overNumber: number; bowlerId: string };
  overCompleted?: { overNumber: number };
  inningsCompleted?: { inningsNumber: 1 | 2 };
  inningsStarted?: { inningsNumber: 2; battingTeamId: string; bowlingTeamId: string };
  matchCompleted?: MatchResult;
}

/** What `applyDelivery()` reports. The state itself is updated in place. */
export interface StepResult {
  ball: BallFacts;
  events: StepEvents;
}
