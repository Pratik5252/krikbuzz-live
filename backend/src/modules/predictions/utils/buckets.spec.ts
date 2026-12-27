import { adjacentTo, bucketOf, pointsFor } from './buckets.js';

describe('bucketOf', () => {
  it('puts 0-5, 6-10 and 11+ runs in their buckets', () => {
    expect([0, 5, 6, 10, 11, 36].map(bucketOf)).toEqual([
      'RUNS_0_5',
      'RUNS_0_5',
      'RUNS_6_10',
      'RUNS_6_10',
      'RUNS_11_PLUS',
      'RUNS_11_PLUS',
    ]);
  });
});

describe('pointsFor', () => {
  it('gives 10 for the right bucket, 3 for the next one, 0 for the far one', () => {
    expect(pointsFor('RUNS_6_10', 'RUNS_6_10')).toBe(10);
    expect(pointsFor('RUNS_0_5', 'RUNS_6_10')).toBe(3);
    expect(pointsFor('RUNS_11_PLUS', 'RUNS_6_10')).toBe(3);
    expect(pointsFor('RUNS_6_10', 'RUNS_0_5')).toBe(3);
    expect(pointsFor('RUNS_11_PLUS', 'RUNS_0_5')).toBe(0);
    expect(pointsFor('RUNS_0_5', 'RUNS_11_PLUS')).toBe(0);
  });

  it('treats 6-10 as next to both ends', () => {
    expect(adjacentTo('RUNS_6_10')).toEqual(['RUNS_0_5', 'RUNS_11_PLUS']);
    expect(adjacentTo('RUNS_0_5')).toEqual(['RUNS_6_10']);
  });
});
