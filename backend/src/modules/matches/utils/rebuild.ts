/**
 * Rebuilds a match's state and ball events from its stored rows by replaying
 * every ball through the engine. Used on startup for live matches and
 * on a cache miss for finished ones. The engine is deterministic once the
 * delivery and bowler are known, so the rebuilt state is the one that was
 * live; a row that disagrees with the replay is reported, not papered over.
 */
import { applyDelivery, beginOver, createMatchState, currentInnings } from '../engine/match-engine.js';
import type { Delivery, MatchState, TeamInfo } from '../engine/types.js';
import type { BallEvent, BallRow, MatchHistory, MatchRow } from '../types/match.types.js';
import { toBallEvent } from './ball-event.js';

export interface RebuiltMatch {
  state: MatchState;
  events: BallEvent[];
  /** `innings.id` by innings number, for rows still to be written. */
  inningsIds: Map<number, string>;
  /** The over in progress, if one is: its next ball goes into this row. */
  openOverId: string | null;
}

export function rebuildMatch(row: MatchRow, teams: [TeamInfo, TeamInfo], history: MatchHistory): RebuiltMatch {
  const first = history.innings.find((i) => i.inningPhase === 1);
  if (!first) throw new Error(`Match ${row.id} has no first innings row`);
  const state = createMatchState({
    format: row.format,
    teams,
    tossWinnerId: row.tossWonId ?? first.battingTeamId,
    battingFirstId: first.battingTeamId,
  });

  const overs = new Map(history.overs.map((o) => [o.id, o]));
  const inningsById = new Map(history.innings.map((i) => [i.id, i]));
  const events: BallEvent[] = [];
  let openOverId: string | null = null;

  for (const ball of history.balls) {
    if (ball.overId !== openOverId) {
      const over = overs.get(ball.overId);
      if (!over) throw new Error(`Ball ${ball.seq} points at a missing over`);
      if (inningsById.get(over.inningsId)?.inningPhase !== currentInnings(state).number) {
        throw new Error(`Ball ${ball.seq} is in the wrong innings`);
      }
      const started = beginOver(state, over.bowlerId);
      if (started.overNumber !== over.overNumber) throw new Error(`Over ${over.overNumber} replays as over ${started.overNumber}`);
      openOverId = ball.overId;
    }
    const innings = currentInnings(state);
    if (ball.batterId !== innings.strikerId || ball.nonStrikerId !== innings.nonStrikerId) {
      throw new Error(`Ball ${ball.seq} has batters the replay does not`);
    }
    const { ball: facts, events: happened } = applyDelivery(state, deliveryOf(ball));
    if (happened.overCompleted) openOverId = null;
    events.push(
      toBallEvent(state, facts, { seq: ball.seq, matchId: row.id, createdAt: ball.createdAt, commentary: ball.commentary }, {
        overComplete: Boolean(happened.overCompleted),
        inningsComplete: Boolean(happened.inningsCompleted),
      }),
    );
  }

  // A match ended by an admin restart has no result of its own.
  if (row.status === 'COMPLETED' && state.status === 'LIVE') {
    state.status = 'COMPLETED';
    state.result = { winnerTeamId: null, text: 'Match abandoned' };
  }
  return {
    state,
    events,
    inningsIds: new Map(history.innings.map((i) => [i.inningPhase, i.id])),
    openOverId,
  };
}

/** The delivery a stored row describes. */
export function deliveryOf(ball: BallRow): Delivery {
  return {
    batterRuns: ball.batterRuns,
    extras: ball.extras,
    extraType: ball.extraType,
    wicketType: ball.wicketType,
    dismissed: ball.dismissedPlayerId === null ? null : ball.dismissedPlayerId === ball.batterId ? 'striker' : 'non-striker',
  };
}
