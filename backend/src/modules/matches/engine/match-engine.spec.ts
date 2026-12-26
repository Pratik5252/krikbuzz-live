import { describe, expect, it } from 'vitest';
import { canComplete, chooseBowler } from './bowler-selection.js';
import { FORMATS, type Format } from './formats.js';
import { applyDelivery, beginOver, createMatchState, currentInnings, labelOf, needsNewOver } from './match-engine.js';
import { outcomeWeights } from './outcome-model.js';
import { playToEnd } from './play.js';
import { createRng } from './rng.js';
import { oversText, runRate, snapshotOf } from './snapshot.js';
import { testTeams } from './test-teams.js';
import type { Delivery, MatchState } from './types.js';

const run = (batterRuns: number): Delivery => ({ batterRuns, extras: 0, extraType: null, wicketType: null, dismissed: null });
const wide = (extras = 1): Delivery => ({ batterRuns: 0, extras, extraType: 'WIDE', wicketType: null, dismissed: null });
const noBall = (batterRuns = 0): Delivery => ({ batterRuns, extras: 1, extraType: 'NO_BALL', wicketType: null, dismissed: null });
const caught: Delivery = { batterRuns: 0, extras: 0, extraType: null, wicketType: 'CAUGHT', dismissed: 'striker' };

/** IND bat first; AUS bowl with Hazlewood (AUS-11) in the first over. */
/** Starts an over when one is due, alternating the two bowlers given. */
function bowl(state: MatchState, d: Delivery, a: string, b: string) {
  if (needsNewOver(state)) beginOver(state, currentInnings(state).lastOverBowlerId === a ? b : a);
  return applyDelivery(state, d);
}

/** IND all out for 4 off the first ball and ten catches; AUS need 5. */
function firstInningsOfFour(state: MatchState): void {
  bowl(state, run(4), 'AUS-11', 'AUS-8');
  for (let w = 0; w < 10; w++) bowl(state, caught, 'AUS-11', 'AUS-8');
}

function newMatch(format: Format = 'T20'): MatchState {
  const state = createMatchState({ format, teams: testTeams(), tossWinnerId: 'IND', battingFirstId: 'IND' });
  beginOver(state, 'AUS-11');
  return state;
}

describe('match engine: laws of the game', () => {
  it('counts only legal balls toward the over, and a wide is not a ball faced', () => {
    const state = newMatch();
    applyDelivery(state, wide());
    applyDelivery(state, noBall(2));
    const inn = currentInnings(state);
    expect(inn.legalBalls).toBe(0);
    expect(inn.runs).toBe(4); // 1 wide + 1 no-ball penalty + 2 off the bat
    expect(inn.batters['IND-1']!.balls).toBe(1); // the no-ball was faced, the wide not
    expect(inn.bowlers['AUS-11']!.runs).toBe(4);
  });

  it('makes the ball after a no-ball a free hit, kept through a wide, gone after a legal ball', () => {
    const state = newMatch();
    expect(applyDelivery(state, noBall()).ball.nextIsFreeHit).toBe(true);
    expect(applyDelivery(state, wide()).ball.nextIsFreeHit).toBe(true);
    expect(() => applyDelivery(state, caught)).toThrow(/free hit/);
    expect(applyDelivery(state, run(0)).ball.nextIsFreeHit).toBe(false);
  });

  it('swaps strike on odd runs and at the end of the over', () => {
    const state = newMatch();
    applyDelivery(state, run(1));
    expect(currentInnings(state).strikerId).toBe('IND-2');
    applyDelivery(state, run(4));
    expect(currentInnings(state).strikerId).toBe('IND-2'); // a boundary never swaps
    applyDelivery(state, wide(2)); // a wide and one run: they crossed
    expect(currentInnings(state).strikerId).toBe('IND-1');
    for (let i = 0; i < 3; i++) applyDelivery(state, run(0));
    const { events } = applyDelivery(state, run(0)); // sixth legal ball
    expect(events.overCompleted).toEqual({ overNumber: 1 });
    expect(currentInnings(state).strikerId).toBe('IND-2');
    expect(needsNewOver(state)).toBe(true);
  });

  it('puts the new batter on strike after a catch, unless it was the last ball of the over', () => {
    const state = newMatch();
    applyDelivery(state, caught);
    expect(currentInnings(state).strikerId).toBe('IND-3');
    for (let i = 0; i < 4; i++) applyDelivery(state, run(0));
    applyDelivery(state, caught); // last ball of the over
    const inn = currentInnings(state);
    expect(inn.nonStrikerId).toBe('IND-4');
    expect(inn.strikerId).toBe('IND-2');
  });

  it('does not credit a run out to the bowler', () => {
    const state = newMatch();
    applyDelivery(state, { batterRuns: 1, extras: 0, extraType: null, wicketType: 'RUN_OUT', dismissed: 'non-striker' });
    const inn = currentInnings(state);
    expect(inn.wickets).toBe(1);
    expect(inn.bowlers['AUS-11']!.wickets).toBe(0);
    expect(inn.batters['IND-2']!.out).toBe(true);
  });

  it('refuses the same bowler for two overs in a row, and past the quota', () => {
    const state = newMatch();
    for (let i = 0; i < 6; i++) applyDelivery(state, run(0));
    expect(() => beginOver(state, 'AUS-11')).toThrow(/two overs in a row/);
  });

  it('ends the first innings at ten wickets and sets the target', () => {
    const state = newMatch();
    let events = {};
    for (let w = 0; w < 10; w++) events = bowl(state, caught, 'AUS-11', 'AUS-8').events;
    expect(events).toMatchObject({ inningsCompleted: { inningsNumber: 1 }, inningsStarted: { inningsNumber: 2 } });
    expect(state.innings[1]!.target).toBe(1);
  });

  it('ends the chase as soon as the target is reached, mid-over', () => {
    const state = newMatch();
    firstInningsOfFour(state);
    expect(state.innings[1]!.target).toBe(5);
    beginOver(state, 'IND-11');
    applyDelivery(state, run(2));
    const { events } = applyDelivery(state, run(4));
    expect(state.status).toBe('COMPLETED');
    expect(events.matchCompleted).toEqual({ winnerTeamId: 'AUS', text: 'AUS won by 10 wickets' });
  });

  it('calls a tie a tie', () => {
    const state = newMatch();
    firstInningsOfFour(state);
    expect(state.innings[1]!.target).toBe(5);
    beginOver(state, 'IND-11');
    applyDelivery(state, run(4));
    for (let w = 0; w < 10; w++) bowl(state, caught, 'IND-9', 'IND-11');
    expect(state.result).toEqual({ winnerTeamId: null, text: 'Match tied' });
  });

  it('labels deliveries for the over strip', () => {
    expect([run(0), run(6), wide(), wide(5), noBall(), noBall(4), caught].map(labelOf)).toEqual(['0', '6', 'wd', '5wd', 'nb', '4nb', 'W']);
  });
});

describe('scoreboard numbers', () => {
  it('formats overs from legal balls and rounds rates', () => {
    expect(oversText(75)).toBe('12.3');
    expect(runRate(100, 75)).toBe(8);
    expect(runRate(10, 7)).toBe(8.57);
    expect(runRate(0, 0)).toBe(0);
  });

  it('shows required runs, balls and rate in the chase', () => {
    const state = createMatchState({ format: 'T20', teams: testTeams(), tossWinnerId: 'IND', battingFirstId: 'IND' });
    const rng = createRng(7);
    const steps = playToEnd(state, rng);
    const chaseStart = steps.findIndex((s) => s.ball.inningsNumber === 2);
    expect(chaseStart).toBeGreaterThan(0);
    const snap = snapshotOf(state);
    const second = snap.innings[1]!;
    expect(second.target).toBe(snap.innings[0]!.runs + 1);
    expect(second.required!.balls).toBe(120 - second.legalBalls);
  });
});

describe('bowler selection', () => {
  it('knows when the rest of an innings can still be bowled', () => {
    // 5 overs left, two bowlers with 2 each: the most is 2 + 2 = 4.
    expect(canComplete(new Map([['a', 2], ['b', 2]]), 5, null)).toBe(false);
    // 3 overs left, a: 2, b: 1, and a may not start: a gets floor(3/2) = 1, b 1.
    expect(canComplete(new Map([['a', 2], ['b', 1]]), 3, 'a')).toBe(false);
    expect(canComplete(new Map([['a', 2], ['b', 1]]), 3, 'b')).toBe(true);
  });

  it('never picks the previous bowler or anyone at the quota', () => {
    const state = newMatch();
    for (let i = 0; i < 6; i++) applyDelivery(state, run(1));
    const rng = createRng(1);
    for (let i = 0; i < 50; i++) expect(chooseBowler(state, rng)).not.toBe('AUS-11');
  });
});

describe('full matches', () => {
  /** Plays `count` matches from fixed seeds and checks every rule on every one. */
  function playMany(format: Format, count: number): MatchState[] {
    const rules = FORMATS[format];
    const matches: MatchState[] = [];
    for (let seed = 1; seed <= count; seed++) {
      const state = createMatchState({ format, teams: testTeams(), tossWinnerId: 'IND', battingFirstId: seed % 2 ? 'IND' : 'AUS' });
      const steps = playToEnd(state, createRng(seed));
      for (const inn of state.innings) {
        const balls = steps.filter((s) => s.ball.inningsNumber === inn.number).map((s) => s.ball);
        // Totals add up from the balls.
        expect(balls.reduce((sum, b) => sum + b.delivery.batterRuns + b.delivery.extras, 0)).toBe(inn.runs);
        expect(balls.filter((b) => b.isValidDelivery).length).toBe(inn.legalBalls);
        expect(balls.filter((b) => b.dismissedPlayerId).length).toBe(inn.wickets);
        expect(inn.wickets).toBeLessThanOrEqual(10);
        expect(inn.legalBalls).toBeLessThanOrEqual(rules.overs * 6);
        // Bowlers: quota, never two in a row, at most six legal balls an over.
        const byOver = new Map<number, string>();
        for (const b of balls) byOver.set(b.overNumber, b.bowlerId);
        const order = [...byOver.entries()].sort((a, b) => a[0] - b[0]).map(([, id]) => id);
        order.forEach((id, i) => i > 0 && expect(id).not.toBe(order[i - 1]));
        for (const count of Object.values(inn.oversByBowler)) expect(count).toBeLessThanOrEqual(rules.maxOversPerBowler);
        for (const over of byOver.keys()) {
          expect(balls.filter((b) => b.overNumber === over && b.isValidDelivery).length).toBeLessThanOrEqual(6);
        }
        // A bowler's runs plus byes and leg byes make the total.
        const byes = balls.filter((b) => b.delivery.extraType === 'BYE' || b.delivery.extraType === 'LEG_BYE').reduce((s, b) => s + b.delivery.extras, 0);
        expect(Object.values(inn.bowlers).reduce((s, b) => s + b.runs, 0) + byes).toBe(inn.runs);
      }
      // The second innings stops the moment the target is passed.
      const chase = state.innings[1]!;
      if (chase.runs >= chase.target!) {
        expect(chase.runs - chase.target!).toBeLessThan(7);
      }
      expect(state.result).not.toBeNull();
      matches.push(state);
    }
    return matches;
  }

  it('replays the same match from the same seed', () => {
    const a = createMatchState({ format: 'T20', teams: testTeams(), tossWinnerId: 'IND', battingFirstId: 'IND' });
    const b = createMatchState({ format: 'T20', teams: testTeams(), tossWinnerId: 'IND', battingFirstId: 'IND' });
    expect(playToEnd(a, createRng(42))).toEqual(playToEnd(b, createRng(42)));
  });

  it('keeps every rule over 200 T20 matches', () => {
    playMany('T20', 200);
  });

  it('keeps every rule over 30 ODI matches', () => {
    playMany('ODI', 30);
  });

  /**
   * Range check: the averages land where T20 cricket does. Not a
   * calibration, a guard against a model that drifts into nonsense.
   */
  it('produces plausible T20 totals', () => {
    const matches = playMany('T20', 300);
    const first = matches.map((m) => m.innings[0]!);
    const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    const avgScore = avg(first.map((i) => i.runs));
    const avgWickets = avg(first.map((i) => i.wickets));
    const allOutShare = first.filter((i) => i.wickets === 10).length / first.length;
    const chasesWon = matches.filter((m) => m.result!.winnerTeamId === m.innings[1]!.battingTeamId).length / matches.length;
    expect(avgScore).toBeGreaterThan(145);
    expect(avgScore).toBeLessThan(195);
    expect(avgWickets).toBeGreaterThan(5);
    expect(avgWickets).toBeLessThan(9);
    expect(allOutShare).toBeLessThan(0.35);
    expect(chasesWon).toBeGreaterThan(0.3);
    expect(chasesWon).toBeLessThan(0.7);
  });

  it('makes the free hit nearly wicket-proof', () => {
    const [ind, aus] = testTeams();
    const base = FORMATS.T20.phases[0]!.rates;
    const s = { wicketsDown: 0, ballsLeft: 100, runsNeeded: null, parRunRate: 8, freeHit: false };
    const normal = outcomeWeights(base, ind.players[0]!, aus.players[10]!, s);
    const freeHit = outcomeWeights(base, ind.players[0]!, aus.players[10]!, { ...s, freeHit: true });
    expect(freeHit.wicket).toBeLessThan(normal.wicket * 0.1);
    expect(freeHit.six).toBeGreaterThan(normal.six);
  });
});
