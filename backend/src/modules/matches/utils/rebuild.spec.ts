import { describe, expect, it } from 'vitest';
import { createMatchState } from '../engine/match-engine.js';
import { playToEnd } from '../engine/play.js';
import { createRng } from '../engine/rng.js';
import { snapshotOf } from '../engine/snapshot.js';
import { testTeams } from '../engine/test-teams.js';
import type { StepResult } from '../engine/types.js';
import type { MatchHistory, MatchRow } from '../types/match.types.js';
import { commentaryLine } from './ball-event.js';
import { LruCache } from '../../../core/cache/lru-cache.js';
import { rebuildMatch } from './rebuild.js';

const row = (status: MatchRow['status']): MatchRow => ({
  id: 'm1',
  slug: 'demo',
  status,
  format: 'T20',
  teamAId: 'IND',
  teamBId: 'AUS',
  tossWonId: 'IND',
  resultTeamId: null,
  createdAt: new Date('2026-12-26T10:00:00Z'),
});

/** Stores steps the way the repository does: an innings row and an over row per first ball. */
function store(steps: StepResult[], battingFirst = 'IND'): MatchHistory {
  const history: MatchHistory = {
    innings: [{ id: 'inn-1', inningPhase: 1, battingTeamId: battingFirst, bowlingTeamId: battingFirst === 'IND' ? 'AUS' : 'IND' }],
    overs: [],
    balls: [],
  };
  let seq = 100;
  for (const { ball, events } of steps) {
    const inningsId = `inn-${ball.inningsNumber}`;
    if (!history.innings.some((i) => i.id === inningsId)) {
      history.innings.push({ id: inningsId, inningPhase: 2, battingTeamId: history.innings[0]!.bowlingTeamId, bowlingTeamId: battingFirst });
    }
    const overId = `${inningsId}-over-${ball.overNumber}`;
    if (events.overStarted) history.overs.push({ id: overId, inningsId, overNumber: ball.overNumber, bowlerId: ball.bowlerId });
    seq += 1 + (seq % 7 === 0 ? 1 : 0); // gaps are allowed
    history.balls.push({
      seq,
      inningsId,
      overId,
      batterId: ball.batterId,
      nonStrikerId: ball.nonStrikerId,
      batterRuns: ball.delivery.batterRuns,
      extras: ball.delivery.extras,
      extraType: ball.delivery.extraType,
      isValidDelivery: ball.isValidDelivery,
      wicketType: ball.delivery.wicketType,
      dismissedPlayerId: ball.dismissedPlayerId,
      commentary: seq % 5 === 0 ? `AI line ${seq}` : null,
      createdAt: new Date('2026-12-26T10:00:00Z'),
    });
  }
  return history;
}

describe('rebuildMatch', () => {
  it('rebuilds a finished match exactly from its stored balls', () => {
    const live = createMatchState({ format: 'T20', teams: testTeams(), tossWinnerId: 'IND', battingFirstId: 'IND' });
    const steps = playToEnd(live, createRng(11));
    const rebuilt = rebuildMatch(row('COMPLETED'), testTeams(), store(steps));
    expect(snapshotOf(rebuilt.state)).toEqual(snapshotOf(live));
    expect(rebuilt.events).toHaveLength(steps.length);
    expect(rebuilt.events.at(-1)!.result).toEqual(live.result);
    expect(rebuilt.openOverId).toBeNull();
  });

  it('gives every ball the scorebug of its own innings as it stood after that ball', () => {
    const live = createMatchState({ format: 'T20', teams: testTeams(), tossWinnerId: 'IND', battingFirstId: 'IND' });
    const steps = playToEnd(live, createRng(5));
    const history = store(steps);
    const { events } = rebuildMatch(row('COMPLETED'), testTeams(), history);
    for (let k = 1; k <= events.length; k += 1) {
      const upTo = rebuildMatch(row('LIVE'), testTeams(), { ...history, balls: history.balls.slice(0, k) });
      const event = events[k - 1]!;
      const innings = upTo.state.innings[event.innings - 1]!;
      const bug = event.scorebug;
      expect(bug.striker.playerId).toBe(innings.strikerId);
      expect(bug.striker.runs).toBe(innings.batters[innings.strikerId]!.runs);
      expect(bug.nonStriker.balls).toBe(innings.batters[innings.nonStrikerId]!.balls);
      expect(bug.partnership).toEqual(innings.partnership);
      expect(bug.bowler?.playerId).toBe(innings.bowlerId ?? innings.lastOverBowlerId);
      expect(bug.target).toBe(event.innings === 2 ? innings.target : null);
    }
    // The ball that ends the first innings still shows that innings, not the chase's openers.
    const lastOfFirst = events.filter((e) => e.innings === 1).at(-1)!;
    expect(lastOfFirst.inningsComplete).toBe(true);
    expect(lastOfFirst.scorebug.target).toBeNull();
    expect(lastOfFirst.scorebug.runRate).toBeGreaterThan(0);
  });

  it('keeps each stored AI line on its own ball, and null where none was written', () => {
    const live = createMatchState({ format: 'T20', teams: testTeams(), tossWinnerId: 'IND', battingFirstId: 'IND' });
    const history = store(playToEnd(live, createRng(5)).slice(0, 30));
    const rebuilt = rebuildMatch(row('LIVE'), testTeams(), history);
    expect(rebuilt.events.map((e) => e.commentary)).toEqual(history.balls.map((b) => b.commentary));
    expect(rebuilt.events.some((e) => e.commentary !== null)).toBe(true);
    expect(rebuilt.events.some((e) => e.commentary === null)).toBe(true);
  });

  it('rebuilds a live match mid-over, ready for the next ball', () => {
    const live = createMatchState({ format: 'T20', teams: testTeams(), tossWinnerId: 'IND', battingFirstId: 'IND' });
    const steps = playToEnd(live, createRng(3));
    const partial = steps.slice(0, 40);
    const replay = createMatchState({ format: 'T20', teams: testTeams(), tossWinnerId: 'IND', battingFirstId: 'IND' });
    const expected = playToEnd(replay, createRng(3)).slice(0, 40).at(-1)!;
    const rebuilt = rebuildMatch(row('LIVE'), testTeams(), store(partial));
    expect(rebuilt.state.status).toBe('LIVE');
    expect(rebuilt.events.at(-1)!.score.runs).toBe(expected.ball.scoreAfter.runs);
    const lastOver = partial.at(-1)!;
    expect(rebuilt.openOverId).toBe(lastOver.events.overCompleted ? null : `inn-1-over-${lastOver.ball.overNumber}`);
  });

  it('reports a stored ball that disagrees with the replay', () => {
    const live = createMatchState({ format: 'T20', teams: testTeams(), tossWinnerId: 'IND', battingFirstId: 'IND' });
    const history = store(playToEnd(live, createRng(5)).slice(0, 10));
    history.balls[3]!.batterId = 'IND-9';
    expect(() => rebuildMatch(row('LIVE'), testTeams(), history)).toThrow(/batters/);
  });

  it('calls an unfinished match that was ended abandoned', () => {
    const live = createMatchState({ format: 'T20', teams: testTeams(), tossWinnerId: 'IND', battingFirstId: 'IND' });
    const rebuilt = rebuildMatch(row('COMPLETED'), testTeams(), store(playToEnd(live, createRng(5)).slice(0, 10)));
    expect(rebuilt.state.result).toEqual({ winnerTeamId: null, text: 'Match abandoned' });
  });
});

describe('commentary line', () => {
  it('says what happened from the ball data alone', () => {
    const live = createMatchState({ format: 'T20', teams: testTeams(), tossWinnerId: 'IND', battingFirstId: 'IND' });
    const events = rebuildMatch(row('COMPLETED'), testTeams(), store(playToEnd(live, createRng(11)))).events;
    const four = events.find((e) => e.batterRuns === 4 && !e.extraType)!;
    expect(four.text).toBe(`${four.overBall} ${four.bowler.name} to ${four.batter.name}, FOUR${four.freeHit ? ' (free hit)' : ''}`);
    const wide = events.find((e) => e.extraType === 'WIDE');
    if (wide) expect(commentaryLine(wide)).toMatch(/wides?$|\(free hit\)$/);
    const wicket = events.find((e) => e.wicketType)!;
    expect(wicket.text).toContain('OUT!');
    // An extra takes the number of the legal ball after it.
    const first = events[0]!;
    expect(first.overBall).toBe('0.1');
  });
});

describe('LruCache', () => {
  it('evicts the least recently used entry', () => {
    const cache = new LruCache<string, number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.get('a');
    cache.set('c', 3);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.size).toBe(2);
  });
});
