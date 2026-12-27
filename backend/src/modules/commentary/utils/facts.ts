/**
 * Builds the facts a line may use from a stored ball. Only what the ball and
 * the scorebug after it hold goes in: no history, no fielders, no records.
 */
import type { BallEvent } from '../../matches/types/match.types.js';
import type {
  BatterFigures,
  CommentaryFacts,
} from '../types/commentary.types.js';

const EXTRA_NAMES = {
  WIDE: 'wide',
  NO_BALL: 'no-ball',
  BYE: 'bye',
  LEG_BYE: 'leg bye',
} as const;

const WICKET_NAMES = {
  BOWLED: 'bowled',
  CAUGHT: 'caught',
  LBW: 'lbw',
  STUMPED: 'stumped',
  HIT_WICKET: 'hit wicket',
  RUN_OUT: 'run out',
} as const;

export function factsOf(ball: BallEvent): CommentaryFacts {
  const bug = ball.scorebug;
  const atCrease = [bug.striker, bug.nonStriker].find(
    (b) => b.playerId === ball.batter.id,
  );
  const batterFigures: BatterFigures | null = atCrease
    ? {
        name: atCrease.name,
        runs: atCrease.runs,
        balls: atCrease.balls,
        fours: atCrease.fours,
        sixes: atCrease.sixes,
      }
    : null;
  return {
    innings: ball.innings,
    ball: ball.overBall,
    bowler: ball.bowler.name,
    batter: ball.batter.name,
    nonStriker: ball.nonStriker.name,
    outcome: outcomeOf(ball),
    runsOffBat: ball.batterRuns,
    extras: ball.extras,
    extraType: ball.extraType ? EXTRA_NAMES[ball.extraType] : null,
    wicket: ball.wicketType ? WICKET_NAMES[ball.wicketType] : null,
    dismissed: ball.dismissed?.name ?? null,
    freeHit: ball.freeHit,
    score: { ...ball.score },
    batterFigures,
    bowlerFigures: bug.bowler
      ? {
          name: bug.bowler.name,
          overs: bug.bowler.overs,
          runs: bug.bowler.runs,
          wickets: bug.bowler.wickets,
        }
      : null,
    partnership: { ...bug.partnership },
    target: bug.target,
    required: bug.required
      ? { runs: bug.required.runs, balls: bug.required.balls }
      : null,
    endOfOver: ball.overComplete,
    endOfInnings: ball.inningsComplete,
  };
}

/** The data-built line without its "11.3 Bumrah to Head, " prefix. */
function outcomeOf(ball: BallEvent): string {
  const prefix = `${ball.overBall} ${ball.bowler.name} to ${ball.batter.name}, `;
  return ball.text.startsWith(prefix)
    ? ball.text.slice(prefix.length)
    : ball.text;
}

/** Every player name in the facts: the only names a line may use. */
export function namesIn(facts: CommentaryFacts): string[] {
  return [facts.bowler, facts.batter, facts.nonStriker, facts.dismissed].filter(
    (n): n is string => n !== null,
  );
}
