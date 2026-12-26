/**
 * The laws of the game, applied one delivery at a time. Nothing here is random:
 * `drawDelivery()` and `chooseBowler()` make the choices, and this file only
 * scores them. So the same stored balls always rebuild the same match, which is
 * how a restart recovers a live match from the database.
 *
 * ICC playing conditions covered: legal balls only count toward the over; a
 * wide is not a ball faced, a no-ball is; the next ball after a no-ball is a
 * free hit (a wide in between keeps it); odd runs swap the batters, and so does
 * the end of an over; a new batter after a catch takes strike unless the over
 * ended (2022); run outs are not the bowler's wicket; an innings ends at ten
 * wickets, the last over, or the target.
 */
import { FORMATS, type Format } from './formats.js';
import type {
  BallFacts,
  BatterLine,
  Delivery,
  InningsState,
  MatchResult,
  MatchState,
  StepEvents,
  StepResult,
  TeamInfo,
} from './types.js';

export interface NewMatchInput {
  format: Format;
  teams: [TeamInfo, TeamInfo];
  tossWinnerId: string;
  battingFirstId: string;
}

/** A match ready for its first over. */
export function createMatchState(input: NewMatchInput): MatchState {
  const batting = input.teams.find((t) => t.id === input.battingFirstId);
  const bowling = input.teams.find((t) => t.id !== input.battingFirstId);
  if (!batting || !bowling) throw new Error('battingFirstId must be one of the two teams');
  for (const team of input.teams) {
    if (team.players.length < 2) throw new Error(`Team ${team.code} needs at least two players`);
  }
  return {
    format: input.format,
    teams: input.teams,
    tossWinnerId: input.tossWinnerId,
    innings: [newInnings(1, batting, bowling.id, null)],
    status: 'LIVE',
    result: null,
  };
}

/** The innings being played, or the last one when the match is over. */
export function currentInnings(state: MatchState): InningsState {
  return state.innings[state.innings.length - 1]!;
}

/** True when the next delivery needs a new over (and so a bowler) first. */
export function needsNewOver(state: MatchState): boolean {
  const innings = currentInnings(state);
  return state.status === 'LIVE' && !innings.complete && innings.bowlerId === null;
}

/** Starts the next over with the given bowler. */
export function beginOver(state: MatchState, bowlerId: string): NonNullable<StepEvents['overStarted']> {
  const innings = currentInnings(state);
  const rules = FORMATS[state.format];
  if (!needsNewOver(state)) throw new Error('An over is already in progress, or the innings is over');
  if (bowlerId === innings.lastOverBowlerId) throw new Error('A bowler cannot bowl two overs in a row');
  if ((innings.oversByBowler[bowlerId] ?? 0) >= rules.maxOversPerBowler) throw new Error('Bowler has no overs left');
  const team = state.teams.find((t) => t.id === innings.bowlingTeamId)!;
  if (!team.players.some((p) => p.id === bowlerId)) throw new Error('Bowler is not in the bowling side');

  innings.overNumber += 1;
  innings.ballsInOver = 0;
  innings.thisOver = [];
  innings.bowlerId = bowlerId;
  innings.oversByBowler[bowlerId] = (innings.oversByBowler[bowlerId] ?? 0) + 1;
  innings.bowlers[bowlerId] ??= { playerId: bowlerId, legalBalls: 0, runs: 0, wickets: 0 };
  return { overNumber: innings.overNumber, bowlerId };
}

/** Scores one delivery of the current over, updating the state in place. */
export function applyDelivery(state: MatchState, d: Delivery): StepResult {
  const innings = currentInnings(state);
  const rules = FORMATS[state.format];
  const bowlerId = innings.bowlerId;
  if (state.status !== 'LIVE' || innings.complete || !bowlerId) throw new Error('No over in progress');
  validateDelivery(d);

  const strikerId = innings.strikerId;
  const nonStrikerId = innings.nonStrikerId;
  const isWideOrNoBall = d.extraType === 'WIDE' || d.extraType === 'NO_BALL';
  const legal = !isWideOrNoBall;
  const total = d.batterRuns + d.extras;
  const wasFreeHit = innings.freeHit;
  if (wasFreeHit && d.wicketType && d.wicketType !== 'RUN_OUT') throw new Error('Only a run out can dismiss on a free hit');

  innings.runs += total;
  innings.extras += d.extras;
  innings.partnership.runs += total;

  const batter = innings.batters[strikerId]!;
  batter.runs += d.batterRuns;
  if (d.extraType !== 'WIDE') batter.balls += 1;
  if (d.batterRuns === 4) batter.fours += 1;
  if (d.batterRuns === 6) batter.sixes += 1;

  // Byes and leg byes are not the bowler's runs; wides and no-balls are.
  const bowler = innings.bowlers[bowlerId]!;
  bowler.runs += d.batterRuns + (isWideOrNoBall ? d.extras : 0);
  if (legal) {
    bowler.legalBalls += 1;
    innings.legalBalls += 1;
    innings.ballsInOver += 1;
    innings.partnership.balls += 1;
  }

  // A no-ball makes the next ball a free hit; a wide carries it over.
  innings.freeHit = d.extraType === 'NO_BALL' || (d.extraType === 'WIDE' && wasFreeHit);

  // Runs actually run, without the penalty run: an odd number crosses the batters.
  // Boundaries (4, 6) are even, so they never swap.
  const ran = d.batterRuns + d.extras - (isWideOrNoBall ? 1 : 0);
  if (ran % 2 === 1) swapStrike(innings);

  let dismissedPlayerId: string | null = null;
  if (d.wicketType) {
    dismissedPlayerId = d.dismissed === 'non-striker' ? nonStrikerId : strikerId;
    innings.wickets += 1;
    innings.batters[dismissedPlayerId]!.out = true;
    if (d.wicketType !== 'RUN_OUT') bowler.wickets += 1;
    const out = innings.batters[dismissedPlayerId]!;
    innings.lastWicket = {
      playerId: dismissedPlayerId,
      runs: out.runs,
      balls: out.balls,
      wicketType: d.wicketType,
      bowlerId,
      teamRuns: innings.runs,
      teamWickets: innings.wickets,
    };
    innings.partnership = { runs: 0, balls: 0 };
    const battingTeam = state.teams.find((t) => t.id === innings.battingTeamId)!;
    const next = battingTeam.players[innings.nextBatterIndex];
    if (next && innings.wickets < 10) {
      // The new batter takes the dismissed batter's end, so after a catch they face the next ball.
      innings.nextBatterIndex += 1;
      innings.batters[next.id] = newBatter(next.id);
      if (innings.strikerId === dismissedPlayerId) innings.strikerId = next.id;
      else innings.nonStrikerId = next.id;
    }
  }

  const label = labelOf(d);
  innings.thisOver.push(label);
  const ball: BallFacts = {
    inningsNumber: innings.number,
    overNumber: innings.overNumber,
    ballInOver: innings.ballsInOver,
    batterId: strikerId,
    nonStrikerId,
    bowlerId,
    delivery: { ...d },
    isValidDelivery: legal,
    dismissedPlayerId,
    label,
    scoreAfter: { runs: innings.runs, wickets: innings.wickets, legalBalls: innings.legalBalls },
    wasFreeHit,
    nextIsFreeHit: innings.freeHit,
  };

  const events: StepEvents = {};
  const battingTeam = state.teams.find((t) => t.id === innings.battingTeamId)!;
  const allOut = innings.wickets >= Math.min(10, battingTeam.players.length - 1);
  const oversDone = innings.legalBalls >= rules.overs * 6;
  const targetReached = innings.target !== null && innings.runs >= innings.target;
  const overDone = legal && innings.ballsInOver === 6;

  if (overDone || allOut || oversDone || targetReached) {
    if (overDone) swapStrike(innings);
    events.overCompleted = { overNumber: innings.overNumber };
    innings.lastOverBowlerId = bowlerId;
    innings.bowlerId = null;
  }
  if (allOut || oversDone || targetReached) {
    innings.complete = true;
    innings.freeHit = false;
    ball.nextIsFreeHit = false;
    events.inningsCompleted = { inningsNumber: innings.number };
    if (innings.number === 1) {
      const chasing = state.teams.find((t) => t.id === innings.bowlingTeamId)!;
      state.innings.push(newInnings(2, chasing, innings.battingTeamId, innings.runs + 1));
      events.inningsStarted = { inningsNumber: 2, battingTeamId: chasing.id, bowlingTeamId: innings.battingTeamId };
    } else {
      state.status = 'COMPLETED';
      state.result = resultOf(state);
      events.matchCompleted = state.result;
    }
  }
  return { ball, events };
}

/** The short label shown in the over strip: 0, 1, 4, 6, W, wd, 2wd, nb, 4nb, 1b, 1lb. */
export function labelOf(d: Delivery): string {
  if (d.wicketType) return 'W';
  switch (d.extraType) {
    case 'WIDE':
      return d.extras > 1 ? `${d.extras}wd` : 'wd';
    case 'NO_BALL':
      return d.batterRuns > 0 ? `${d.batterRuns}nb` : 'nb';
    case 'BYE':
      return `${d.extras}b`;
    case 'LEG_BYE':
      return `${d.extras}lb`;
    default:
      return String(d.batterRuns);
  }
}

/** Who won and how, once the second innings is complete. */
export function resultOf(state: MatchState): MatchResult {
  const [first, second] = state.innings;
  if (!first || !second || !second.complete) throw new Error('The match is not over');
  const code = (id: string) => state.teams.find((t) => t.id === id)!.code;
  if (second.runs >= second.target!) {
    const wicketsLeft = 10 - second.wickets;
    return { winnerTeamId: second.battingTeamId, text: `${code(second.battingTeamId)} won by ${plural(wicketsLeft, 'wicket')}` };
  }
  if (second.runs === first.runs) return { winnerTeamId: null, text: 'Match tied' };
  return { winnerTeamId: first.battingTeamId, text: `${code(first.battingTeamId)} won by ${plural(first.runs - second.runs, 'run')}` };
}

function validateDelivery(d: Delivery): void {
  if (d.batterRuns < 0 || d.extras < 0 || !Number.isInteger(d.batterRuns) || !Number.isInteger(d.extras)) {
    throw new Error('Runs must be whole numbers, not negative');
  }
  if ((d.extraType === 'WIDE' || d.extraType === 'NO_BALL') && d.extras < 1) throw new Error('A wide or no-ball carries a penalty run');
  if (d.extraType === 'WIDE' && d.batterRuns > 0) throw new Error('No runs off the bat on a wide');
  if ((d.extraType === 'BYE' || d.extraType === 'LEG_BYE') && (d.batterRuns > 0 || d.extras < 1)) throw new Error('A bye is extras only');
  if (d.extraType === null && d.extras > 0) throw new Error('Extras need an extra type');
  if ((d.wicketType === null) !== (d.dismissed === null)) throw new Error('A wicket needs a dismissed batter');
}

function newInnings(number: 1 | 2, batting: TeamInfo, bowlingTeamId: string, target: number | null): InningsState {
  const [striker, nonStriker] = batting.players;
  return {
    number,
    battingTeamId: batting.id,
    bowlingTeamId,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: 0,
    strikerId: striker!.id,
    nonStrikerId: nonStriker!.id,
    nextBatterIndex: 2,
    batters: { [striker!.id]: newBatter(striker!.id), [nonStriker!.id]: newBatter(nonStriker!.id) },
    bowlers: {},
    oversByBowler: {},
    overNumber: 0,
    ballsInOver: 0,
    bowlerId: null,
    lastOverBowlerId: null,
    thisOver: [],
    freeHit: false,
    partnership: { runs: 0, balls: 0 },
    lastWicket: null,
    target,
    complete: false,
  };
}

function newBatter(playerId: string): BatterLine {
  return { playerId, runs: 0, balls: 0, fours: 0, sixes: 0, out: false };
}

function swapStrike(innings: InningsState): void {
  [innings.strikerId, innings.nonStrikerId] = [innings.nonStrikerId, innings.strikerId];
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}
