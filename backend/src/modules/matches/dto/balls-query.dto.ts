import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';

/** `GET /api/matches/:id/balls?since=<seq>`: every ball after `seq`; 0 or absent means from the start. */
export class BallsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  since?: number;
}
