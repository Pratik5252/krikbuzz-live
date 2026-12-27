/** The facts a commentary line may use, taken from one stored ball. */

/** A batter's figures after the ball. */
export interface BatterFigures {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
}

/** A bowler's figures after the ball. */
export interface BowlerFigures {
  name: string;
  overs: string;
  runs: number;
  wickets: number;
}

/**
 * Everything a line for one ball may say, taken from the stored ball. The
 * model gets this as JSON and nothing else; the validator checks the answer
 * against it.
 */
export interface CommentaryFacts {
  innings: 1 | 2;
  /** "16.5": over 17, fifth ball. */
  ball: string;
  bowler: string;
  batter: string;
  nonStriker: string;
  /** What happened, in plain words: "FOUR", "OUT! Head caught", "2 wides". */
  outcome: string;
  runsOffBat: number;
  extras: number;
  extraType: 'wide' | 'no-ball' | 'bye' | 'leg bye' | null;
  /** How the batter was out, when this ball was a wicket. */
  wicket: string | null;
  dismissed: string | null;
  freeHit: boolean;
  score: { runs: number; wickets: number; overs: string };
  /** The batter on strike for this ball, unless this ball dismissed them. */
  batterFigures: BatterFigures | null;
  bowlerFigures: BowlerFigures | null;
  partnership: { runs: number; balls: number };
  /** Second innings only. */
  target: number | null;
  /** Second innings only: runs and balls still needed. */
  required: { runs: number; balls: number } | null;
  endOfOver: boolean;
  endOfInnings: boolean;
}
