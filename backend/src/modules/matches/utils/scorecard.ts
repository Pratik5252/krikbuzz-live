/**
 * The full scorecard of a match, built from the stored state and balls. Fans
 * see it in the scorecard popup, and Ask the match sends the same object to
 * the model, so an answer can only use numbers the fan can check. Totals
 * (per over, per phase, boundaries, extras, fall of wickets) are worked out
 * here, so the model only reads numbers and never adds them up.
 */
import { FORMATS, phaseOf } from '../engine/formats.js';
import { oversText, runRate } from '../engine/snapshot.js';
import type { InningsState, MatchState } from '../engine/types.js';
import type { BallEvent, MatchView } from '../types/match.types.js';

interface BattingRow {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  status: string;
}

interface BowlingRow {
  name: string;
  overs: string;
  runs: number;
  wickets: number;
  economy: number;
}

export interface InningsCard {
  number: 1 | 2;
  batting: string;
  bowling: string;
  score: string;
  overs: string;
  runRate: number;
  complete: boolean;
  target: number | null;
  /** Second innings, still going: what the chase needs. */
  required: { runs: number; balls: number } | null;
  fours: number;
  sixes: number;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  battingCard: BattingRow[];
  /** While the innings is live: who is still to come in. */
  yetToBat?: string[];
  /** Once it is over: who never came in. */
  didNotBat?: string[];
  bowlingCard: BowlingRow[];
  fallOfWickets: {
    wicket: number;
    score: string;
    over: string;
    batter: string;
    how: string;
    bowler: string;
  }[];
  /** Runs and wickets in each over, in order. */
  byOver: { over: number; runs: number; wickets: number }[];
  phases: { phase: string; overs: string; runs: number; wickets: number }[];
  /** Live innings only: who is at the crease and bowling. */
  current: {
    striker: string;
    nonStriker: string;
    partnership: string;
    bowler: string | null;
  } | null;
}

export interface Scorecard {
  match: string;
  format: string;
  status: 'LIVE' | 'COMPLETED';
  toss: string;
  result: string | null;
  innings: InningsCard[];
}

/** Builds the scorecard for a match from its stored state and every ball. */
export function scorecardOf(view: MatchView): Scorecard {
  const { state, events } = view;
  const name = nameLookup(state);
  const [a, b] = state.teams;
  return {
    match: `${a.name} (${a.code}) v ${b.name} (${b.code})`,
    format: state.format,
    status: state.status,
    toss: `${name(state.tossWinnerId)} won the toss`,
    result: state.result?.text ?? null,
    innings: state.innings.map((inn) =>
      inningsCard(
        state,
        inn,
        events.filter((e) => e.innings === inn.number),
        name,
      ),
    ),
  };
}

function inningsCard(
  state: MatchState,
  inn: InningsState,
  balls: BallEvent[],
  name: (id: string) => string,
): InningsCard {
  const rules = FORMATS[state.format];
  const battingTeam = state.teams.find((t) => t.id === inn.battingTeamId)!;
  const live = !inn.complete && state.status === 'LIVE';
  const dismissals = new Map(
    balls.filter((e) => e.dismissed).map((e) => [e.dismissed!.id, e] as const),
  );

  const battingCard = Object.values(inn.batters).map((line): BattingRow => {
    const out = dismissals.get(line.playerId);
    return {
      name: name(line.playerId),
      runs: line.runs,
      balls: line.balls,
      fours: line.fours,
      sixes: line.sixes,
      strikeRate: line.balls
        ? Math.round((line.runs * 10000) / line.balls) / 100
        : 0,
      status: out ? howOut(out) : 'not out',
    };
  });
  const batted = new Set(Object.keys(inn.batters));

  const overs = new Map<number, { runs: number; wickets: number }>();
  for (const e of balls) {
    const o = overs.get(e.over) ?? { runs: 0, wickets: 0 };
    o.runs += e.batterRuns + e.extras;
    if (e.wicketType) o.wickets += 1;
    overs.set(e.over, o);
  }

  const extras = {
    total: inn.extras,
    wides: 0,
    noBalls: 0,
    byes: 0,
    legByes: 0,
  };
  for (const e of balls) {
    if (e.extraType === 'WIDE') extras.wides += e.extras;
    else if (e.extraType === 'NO_BALL') extras.noBalls += e.extras;
    else if (e.extraType === 'BYE') extras.byes += e.extras;
    else if (e.extraType === 'LEG_BYE') extras.legByes += e.extras;
  }

  const lastOver = Math.max(0, ...overs.keys());
  const phases = rules.phases
    .filter((p) => p.fromOver <= lastOver)
    .map((p) => {
      const inPhase = [...overs].filter(
        ([n]) => phaseOf(rules, n).name === p.name,
      );
      return {
        phase: p.name,
        overs: `${p.fromOver}-${p.toOver}`,
        runs: inPhase.reduce((sum, [, o]) => sum + o.runs, 0),
        wickets: inPhase.reduce((sum, [, o]) => sum + o.wickets, 0),
      };
    });

  const ballsLeft = rules.overs * 6 - inn.legalBalls;
  return {
    number: inn.number,
    batting: battingTeam.name,
    bowling: name(inn.bowlingTeamId),
    score: `${inn.runs}/${inn.wickets}`,
    overs: oversText(inn.legalBalls),
    runRate: runRate(inn.runs, inn.legalBalls),
    complete: inn.complete,
    target: inn.target,
    required:
      live && inn.target !== null
        ? { runs: Math.max(0, inn.target - inn.runs), balls: ballsLeft }
        : null,
    fours: battingCard.reduce((sum, r) => sum + r.fours, 0),
    sixes: battingCard.reduce((sum, r) => sum + r.sixes, 0),
    extras,
    battingCard,
    [inn.complete ? 'didNotBat' : 'yetToBat']: battingTeam.players
      .filter((p) => !batted.has(p.id))
      .map((p) => p.name),
    bowlingCard: Object.values(inn.bowlers).map((line) => ({
      name: name(line.playerId),
      overs: oversText(line.legalBalls),
      runs: line.runs,
      wickets: line.wickets,
      economy: runRate(line.runs, line.legalBalls),
    })),
    fallOfWickets: balls
      .filter((e) => e.wicketType && e.dismissed)
      .map((e, i) => ({
        wicket: i + 1,
        score: `${e.score.runs}/${e.score.wickets}`,
        over: e.overBall,
        batter: e.dismissed!.name,
        how: e.wicketType!.toLowerCase().replace('_', ' '),
        bowler: e.bowler.name,
      })),
    byOver: [...overs].map(([over, o]) => ({ over, ...o })),
    phases,
    current: live
      ? {
          striker: name(inn.strikerId),
          nonStriker: name(inn.nonStrikerId),
          partnership: `${inn.partnership.runs} off ${inn.partnership.balls}`,
          bowler: inn.bowlerId ? name(inn.bowlerId) : null,
        }
      : null,
  };
}

/** "bowled Bumrah", "run out", "caught off Starc". Fielders are not stored. */
function howOut(e: BallEvent): string {
  switch (e.wicketType) {
    case 'BOWLED':
      return `bowled ${e.bowler.name}`;
    case 'LBW':
      return `lbw ${e.bowler.name}`;
    case 'CAUGHT':
      return `caught off ${e.bowler.name}`;
    case 'STUMPED':
      return `stumped off ${e.bowler.name}`;
    case 'HIT_WICKET':
      return `hit wicket off ${e.bowler.name}`;
    default:
      return 'run out';
  }
}

/** Player or team name by id. */
function nameLookup(state: MatchState): (id: string) => string {
  const names = new Map<string, string>();
  for (const team of state.teams) {
    names.set(team.id, team.name);
    for (const p of team.players) names.set(p.id, p.name);
  }
  return (id) => names.get(id) ?? 'Unknown';
}
