/**
 * The facts an innings summary may use, picked in code from the scorecard.
 * The model only puts them into words, so every number it can write is one
 * worked out here, and the number check has a small, exact list to test.
 */
import type { InningsCard } from '../../matches/utils/scorecard.js';

export interface InningsFacts {
  innings: 1 | 2;
  batting: string;
  bowling: string;
  score: string;
  overs: string;
  runRate: number;
  fours: number;
  sixes: number;
  extras: number;
  /** Set in the chase: the runs the batting side needed. */
  target: number | null;
  /** Set once the match is over and this is the last innings. */
  result: string | null;
  topBatters: { name: string; runs: number; balls: number; fours: number; sixes: number }[];
  bestBowling: { name: string; wickets: number; runs: number; overs: string } | null;
  biggestOver: { over: number; runs: number } | null;
  topPartnership: { forWicket: number; runs: number } | null;
  phases: { phase: string; overs: string; runs: number; wickets: number }[];
}

/** Runs in "152/6". */
function runsOf(score: string): number {
  return Number(score.split('/')[0]);
}

/**
 * The biggest stand, from the fall of wickets: each wicket's score minus the
 * one before it, and the unbroken stand at the end. Partners are not in the
 * scorecard, so a stand is named by the wicket it was for.
 */
function topPartnershipOf(card: InningsCard): InningsFacts['topPartnership'] {
  const stands: { forWicket: number; runs: number }[] = [];
  let before = 0;
  for (const fall of card.fallOfWickets) {
    const at = runsOf(fall.score);
    stands.push({ forWicket: fall.wicket, runs: at - before });
    before = at;
  }
  if (card.fallOfWickets.length < 10)
    stands.push({ forWicket: card.fallOfWickets.length + 1, runs: runsOf(card.score) - before });
  return stands.reduce<InningsFacts['topPartnership']>(
    (best, s) => (s.runs > 0 && (!best || s.runs > best.runs) ? s : best),
    null,
  );
}

/** The facts for one finished innings. `result` is the match result when this innings ended it. */
export function factsOf(card: InningsCard, result: string | null): InningsFacts {
  const topBatters = [...card.battingCard]
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls)
    .slice(0, 2)
    .filter((b) => b.balls > 0)
    .map(({ name, runs, balls, fours, sixes }) => ({ name, runs, balls, fours, sixes }));
  const best = [...card.bowlingCard].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const biggest = card.byOver.reduce<InningsFacts['biggestOver']>(
    (top, o) => (!top || o.runs > top.runs ? { over: o.over, runs: o.runs } : top),
    null,
  );
  return {
    innings: card.number,
    batting: card.batting,
    bowling: card.bowling,
    score: card.score,
    overs: card.overs,
    runRate: card.runRate,
    fours: card.fours,
    sixes: card.sixes,
    extras: card.extras.total,
    target: card.target,
    result,
    topBatters,
    bestBowling: best ? { name: best.name, wickets: best.wickets, runs: best.runs, overs: best.overs } : null,
    biggestOver: biggest,
    topPartnership: topPartnershipOf(card),
    phases: card.phases,
  };
}
