/**
 * A real match for tests: the engine bowls it ball by ball with a fixed
 * seed, and every ball becomes an event the way the simulator builds it.
 */
import { createMatchState } from '../../matches/engine/match-engine.js';
import { playBall } from '../../matches/engine/play.js';
import { createRng } from '../../matches/engine/rng.js';
import { testTeams } from '../../matches/engine/test-teams.js';
import type { BallEvent, MatchView } from '../../matches/types/match.types.js';
import { toBallEvent } from '../../matches/utils/ball-event.js';

/** A match after `balls` deliveries, or played to the end when `balls` is omitted. */
export function testView(balls = Infinity, seed = 11): MatchView {
  const state = createMatchState({
    format: 'T20',
    teams: testTeams(),
    tossWinnerId: 'IND',
    battingFirstId: 'IND',
  });
  const rng = createRng(seed);
  const events: BallEvent[] = [];
  while (state.status === 'LIVE' && events.length < balls) {
    const { ball, events: step } = playBall(state, rng);
    events.push(
      toBallEvent(
        state,
        ball,
        {
          seq: events.length + 1,
          matchId: 'm1',
          createdAt: new Date('2026-12-27T10:00:00Z'),
          commentary: null,
        },
        {
          overComplete: Boolean(step.overCompleted),
          inningsComplete: Boolean(step.inningsCompleted),
        },
      ),
    );
  }
  return {
    row: {
      id: 'm1',
      slug: 'demo',
      status: state.status,
      format: 'T20',
      teamAId: 'IND',
      teamBId: 'AUS',
      tossWonId: 'IND',
      resultTeamId: state.result?.winnerTeamId ?? null,
      createdAt: new Date('2026-12-27T10:00:00Z'),
    },
    state,
    events,
    simulation: null,
  };
}
