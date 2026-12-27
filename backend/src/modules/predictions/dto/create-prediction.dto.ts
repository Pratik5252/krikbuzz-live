import { IsIn, IsInt, Max, Min } from 'class-validator';
import { BUCKETS, type Bucket } from '../types/prediction.types.js';

/** `POST /api/matches/:id/predictions`: a fan's call for the runs of one over. */
export class CreatePredictionDto {
  @IsInt()
  @IsIn([1, 2])
  innings!: 1 | 2;

  /** 1-based, as in the ball feed. */
  @IsInt()
  @Min(1)
  @Max(50)
  over!: number;

  @IsIn(BUCKETS)
  bucket!: Bucket;
}
