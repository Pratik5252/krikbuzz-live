/**
 * Shapes the matches module stores, sends and passes around. Engine types
 * (MatchState, BallFacts) stay in ../engine/types.ts; these wrap them for the
 * database, the API and the WebSocket.
 */
import type { Format } from '../engine/formats.js';
import type { MatchSnapshot, Scorebug } from '../engine/snapshot.js';
import type { ExtraType, MatchResult, MatchState, WicketType } from '../engine/types.js';

export type MatchStatus = 'UPCOMING' | 'LIVE' | 'COMPLETED';

/** A `matches` row as the repository returns it. */
export interface MatchRow {
  id: string;
  slug: string;
  status: MatchStatus;
  format: Format;
  teamAId: string;
  teamBId: string;
  tossWonId: string | null;
  resultTeamId: string | null;
  createdAt: Date;
}

/** A `ball_records` row, the event log every score is derived from. */
export interface BallRow {
  seq: number;
  inningsId: string;
  overId: string;
  batterId: string;
  nonStrikerId: string;
  batterRuns: number;
  extras: number;
  extraType: ExtraType | null;
  isValidDelivery: boolean;
  wicketType: WicketType | null;
  dismissedPlayerId: string | null;
  /** The AI line, null until one is written. */
  commentary: string | null;
  createdAt: Date;
}

/** Everything stored about a match's play, enough to rebuild its state. */
export interface MatchHistory {
  innings: { id: string; inningPhase: number; battingTeamId: string; bowlingTeamId: string }[];
  overs: { id: string; inningsId: string; overNumber: number; bowlerId: string }[];
  /** Ordered by `seq`. */
  balls: BallRow[];
}

export interface PlayerRef {
  id: string;
  name: string;
}

/**
 * One delivery as the API and the WebSocket send it: `type: "ball"`, an
 * increasing `seq`, and what the feed shows.
 */
export interface BallEvent {
  type: 'ball';
  seq: number;
  matchId: string;
  innings: 1 | 2;
  /** 1-based over number. */
  over: number;
  /** Legal balls bowled in the over after this delivery. */
  ball: number;
  /** "11.3" as commentary numbers it: an extra takes the number of the legal ball it precedes. */
  overBall: string;
  bowler: PlayerRef;
  batter: PlayerRef;
  nonStriker: PlayerRef;
  batterRuns: number;
  extras: number;
  extraType: ExtraType | null;
  isValidDelivery: boolean;
  wicketType: WicketType | null;
  dismissed: PlayerRef | null;
  freeHit: boolean;
  /** The over-strip chip: 0, 1, 4, 6, W, wd, nb, 1b, 1lb. */
  label: string;
  /** A plain line built from the ball data alone, e.g. "11.3 Bumrah to Head, FOUR". */
  text: string;
  /** The AI line for this ball, written once after the ball is sent; null when there is none. */
  commentary: string | null;
  score: { runs: number; wickets: number; overs: string };
  /** Batters, bowler, partnership and rates after this ball, for its innings. */
  scorebug: Scorebug;
  overComplete: boolean;
  inningsComplete: boolean;
  /** Set on the last ball of the match. */
  result: MatchResult | null;
  createdAt: string;
}

/** How fast a running match bowls, and whether it is bowling right now. */
export interface SimulationInfo {
  running: boolean;
  minDelayMs: number;
  maxDelayMs: number;
}

export interface TeamRef {
  id: string;
  code: string;
  name: string;
}

/** A match in lists and admin responses. */
export interface MatchSummary {
  id: string;
  slug: string;
  status: MatchStatus;
  format: Format;
  teams: [TeamRef, TeamRef];
  tossWonId: string | null;
  resultTeamId: string | null;
  createdAt: string;
  /** Null when no simulator runs the match. */
  simulation: SimulationInfo | null;
}

/** A match with its state and every ball, the unit the read side caches. */
export interface MatchView {
  row: MatchRow;
  state: MatchState;
  /** Ordered by `seq`. */
  events: BallEvent[];
  simulation: SimulationInfo | null;
}

/** `GET /api/matches/:id`. */
export interface MatchDetailResponse {
  match: MatchSummary;
  scoreboard: MatchSnapshot;
  /** The newest ball's seq, 0 before the first: pass it as `since` to follow on. */
  lastSeq: number;
}

/**
 * The frame that carries a ball's AI line on `/ws`. It names its ball with
 * `ballSeq`, never `seq`, so nothing that follows the ball stream by `seq`
 * takes it for a ball.
 */
export interface CommentaryFrame {
  type: 'commentary';
  matchId: string;
  ballSeq: number;
  text: string;
}

/** What the simulator publishes inside the process, for the WebSocket hub and the read cache. */
export type LiveEvent =
  | { kind: 'ball'; matchId: string; slug: string; event: BallEvent }
  | { kind: 'completed'; view: MatchView }
  | { kind: 'commentary'; slug: string; frame: CommentaryFrame }
  /** A frame for every socket of the match, signed in or not, such as an innings summary. */
  | { kind: 'frame'; matchId: string; slug: string; frame: { type: string } };
