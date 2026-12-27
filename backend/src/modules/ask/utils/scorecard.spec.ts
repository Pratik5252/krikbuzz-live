import { describe, expect, it } from 'vitest';
import { scorecardOf } from './scorecard.js';
import { testView } from './test-view.js';

describe('scorecardOf', () => {
  it('matches the stored totals of a finished match', () => {
    const view = testView();
    const card = scorecardOf(view);
    expect(card.status).toBe('COMPLETED');
    expect(card.result).toBe(view.state.result!.text);
    expect(card.innings).toHaveLength(2);
    card.innings.forEach((inn, i) => {
      const state = view.state.innings[i]!;
      expect(inn.score).toBe(`${state.runs}/${state.wickets}`);
      expect(inn.byOver.reduce((sum, o) => sum + o.runs, 0)).toBe(state.runs);
      expect(inn.phases.reduce((sum, p) => sum + p.runs, 0)).toBe(state.runs);
      expect(inn.fallOfWickets).toHaveLength(state.wickets);
      expect(
        inn.extras.wides +
          inn.extras.noBalls +
          inn.extras.byes +
          inn.extras.legByes,
      ).toBe(state.extras);
      expect(inn.current).toBeNull();
      expect(inn.required).toBeNull();
      expect(inn.yetToBat).toBeUndefined();
    });
  });

  it('marks who is out and how, and who is not out', () => {
    const card = scorecardOf(testView());
    const rows = card.innings[0]!.battingCard;
    const out = rows.filter((r) => r.status !== 'not out');
    expect(out).toHaveLength(card.innings[0]!.fallOfWickets.length);
    for (const fall of card.innings[0]!.fallOfWickets) {
      expect(rows.find((r) => r.name === fall.batter)!.status).not.toBe(
        'not out',
      );
    }
  });

  it('shows the crease, the chase and who is still to bat during a live chase', () => {
    const full = testView();
    const firstInnings = full.events.filter((e) => e.innings === 1).length;
    const view = testView(firstInnings + 9);
    const state = view.state.innings[1]!;
    const card = scorecardOf(view);
    const chase = card.innings[1]!;
    expect(card.status).toBe('LIVE');
    expect(chase.current).not.toBeNull();
    expect(chase.required).toEqual({
      runs: state.target! - state.runs,
      balls: 120 - state.legalBalls,
    });
    expect(chase.yetToBat!.length).toBeGreaterThan(0);
    expect(card.innings[0]!.didNotBat).toBeDefined();
  });

  it('lists only the phases that have started', () => {
    const card = scorecardOf(testView(20));
    expect(card.innings[0]!.phases.map((p) => p.phase)).toEqual(['powerplay']);
  });
});
