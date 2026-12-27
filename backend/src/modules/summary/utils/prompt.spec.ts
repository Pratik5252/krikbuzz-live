import { describe, expect, it } from 'vitest';
import { scorecardOf } from '../../matches/utils/scorecard.js';
import { testView } from '../../matches/utils/test-view.js';
import { factsOf } from './facts.js';
import { parseSummary } from './prompt.js';

const view = testView();
const scorecard = scorecardOf(view);
const first = scorecard.innings[0]!;
const facts = factsOf(first, null);

describe('factsOf', () => {
  it('picks the facts from the innings card, top scorer first', () => {
    expect(facts.score).toBe(first.score);
    expect(facts.topBatters.length).toBeGreaterThan(0);
    expect(facts.topBatters[0]!.runs).toBe(Math.max(...first.battingCard.map((b) => b.runs)));
    expect(facts.bestBowling!.wickets).toBe(Math.max(...first.bowlingCard.map((b) => b.wickets)));
    expect(facts.biggestOver!.runs).toBe(Math.max(...first.byOver.map((o) => o.runs)));
  });

  it('works out the biggest stand from the fall of wickets, the unbroken one included', () => {
    const runs = (s: string) => Number(s.split('/')[0]);
    let before = 0;
    const stands = first.fallOfWickets.map((f) => {
      const r = runs(f.score) - before;
      before = runs(f.score);
      return r;
    });
    if (first.fallOfWickets.length < 10) stands.push(runs(first.score) - before);
    expect(facts.topPartnership!.runs).toBe(Math.max(...stands));
  });

  it('carries the result only when given', () => {
    expect(facts.result).toBeNull();
    expect(factsOf(scorecard.innings[1]!, scorecard.result).result).toBe(scorecard.result);
  });
});

describe('parseSummary', () => {
  const top = facts.topBatters[0]!;
  const good = [
    `SUMMARY: ${facts.batting} made ${facts.score} in ${facts.overs} overs.`,
    `1. ${top.name} top scored with ${top.runs} off ${top.balls}.`,
    `2. **${facts.bestBowling!.name}** took ${facts.bestBowling!.wickets} wickets.`,
    `3. Over ${facts.biggestOver!.over} went for ${facts.biggestOver!.runs}.`,
  ].join('\n');

  it('reads the summary and three highlights, markdown stripped', () => {
    const parsed = parseSummary(good, facts);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.summary).toBe(`${facts.batting} made ${facts.score} in ${facts.overs} overs.`);
    expect(parsed.highlights[1]).toBe(`${facts.bestBowling!.name} took ${facts.bestBowling!.wickets} wickets.`);
  });

  it('rejects a number that is not in the facts', () => {
    const parsed = parseSummary(good.replace(`${top.runs} off`, '987 off'), facts);
    expect(parsed).toMatchObject({ ok: false });
    if (!parsed.ok) expect(parsed.reason).toMatch(/not in the facts/);
  });

  it('rejects a reply without the format, the wrong count, or lines too long', () => {
    expect(parseSummary('What an innings!', facts)).toMatchObject({ ok: false, reason: 'no SUMMARY line' });
    expect(parseSummary(good.split('\n').slice(0, 3).join('\n'), facts)).toMatchObject({
      ok: false,
      reason: '2 highlights, not 3',
    });
    expect(parseSummary(good.replace('1. ', `1. ${'very '.repeat(40)}`), facts)).toMatchObject({ ok: false });
  });
});
