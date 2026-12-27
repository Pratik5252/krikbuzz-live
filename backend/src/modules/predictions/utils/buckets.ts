import type { Bucket, BucketCode } from '../types/prediction.types.js';

const TO_CODE: Readonly<Record<Bucket, BucketCode>> = {
  '0-5': 'RUNS_0_5',
  '6-10': 'RUNS_6_10',
  '11+': 'RUNS_11_PLUS',
};
const TO_BUCKET: Readonly<Record<BucketCode, Bucket>> = {
  RUNS_0_5: '0-5',
  RUNS_6_10: '6-10',
  RUNS_11_PLUS: '11+',
};

/** Points for the right bucket and for the one next to it. */
export const POINTS = { exact: 10, adjacent: 3 } as const;

export function toCode(bucket: Bucket): BucketCode {
  return TO_CODE[bucket];
}

export function toBucket(code: BucketCode): Bucket {
  return TO_BUCKET[code];
}

/** The bucket an over's runs fall in. Extras count: they are runs of the over. */
export function bucketOf(runs: number): BucketCode {
  if (runs <= 5) return 'RUNS_0_5';
  if (runs <= 10) return 'RUNS_6_10';
  return 'RUNS_11_PLUS';
}

/** The buckets next to this one: 6-10 sits beside both others, each end only beside 6-10. */
export function adjacentTo(code: BucketCode): BucketCode[] {
  return code === 'RUNS_6_10' ? ['RUNS_0_5', 'RUNS_11_PLUS'] : ['RUNS_6_10'];
}

/** 10 for the right bucket, 3 for the next one, 0 otherwise. */
export function pointsFor(call: BucketCode, actual: BucketCode): number {
  if (call === actual) return POINTS.exact;
  return adjacentTo(actual).includes(call) ? POINTS.adjacent : 0;
}
