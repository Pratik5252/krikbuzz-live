import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import type { Format } from '../engine/formats.js';

export const SIMULATE_ACTIONS = ['start', 'stop', 'restart'] as const;
export type SimulateAction = (typeof SIMULATE_ACTIONS)[number];

/**
 * `POST /api/matches/:id/simulate` (admin). With no body it starts the match
 * (or keeps it running). The delays change the pace of any action; the
 * format can change only on restart, which plays a new match.
 */
export class SimulateDto {
  @IsOptional()
  @IsIn(SIMULATE_ACTIONS)
  action?: SimulateAction;

  @IsOptional()
  @IsIn(['T20', 'ODI'])
  format?: Format;

  @IsOptional()
  @IsInt()
  @Min(500)
  @Max(60_000)
  minDelayMs?: number;

  @IsOptional()
  @IsInt()
  @Min(500)
  @Max(60_000)
  maxDelayMs?: number;
}
