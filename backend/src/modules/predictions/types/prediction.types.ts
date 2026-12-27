/** The runs buckets a fan can call for an over, as the API spells them. */
export const BUCKETS = ['0-5', '6-10', '11+'] as const;
export type Bucket = (typeof BUCKETS)[number];

/** The same buckets as the database stores them. */
export type BucketCode = 'RUNS_0_5' | 'RUNS_6_10' | 'RUNS_11_PLUS';

/** An over fans may still call. */
export interface OpenOver {
  innings: 1 | 2;
  over: number;
}

/** One fan's call for one over. `points` is null until the over is bowled. */
export interface PredictionView {
  innings: number;
  over: number;
  bucket: Bucket;
  points: number | null;
  createdAt: string;
}

/** `GET /api/matches/:id/predictions`: the over open now and the fan's own calls. */
export interface PredictionsResponse {
  open: OpenOver | null;
  predictions: PredictionView[];
}

/** One row of a match's table. */
export interface LeaderboardEntry {
  rank: number;
  name: string;
  points: number;
  /** Overs scored for this fan. */
  calls: number;
  /** Calls in the right bucket. */
  hits: number;
  /** Points of the last 4 scored calls, oldest first. */
  lastCalls: number[];
  /** True for the signed-in fan's own row. */
  you: boolean;
}

/** The signed-in fan's place, also when outside the top rows. */
export interface YourStanding {
  rank: number;
  points: number;
  calls: number;
  hits: number;
  lastCalls: number[];
}

export interface LeaderboardResponse {
  matchId: string;
  leaderboard: LeaderboardEntry[];
  /** Fans with at least one scored over. */
  totalFans: number;
  /** Null for a signed-out visitor or a fan with no scored over yet. */
  you: YourStanding | null;
}
