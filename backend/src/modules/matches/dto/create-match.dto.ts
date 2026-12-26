import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import type { Format } from '../engine/formats.js';

const upper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
const lower = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

/** `POST /api/matches` (admin): a new match between two seeded teams. */
export class CreateMatchDto {
  /** Team code, e.g. IND. */
  @Transform(upper)
  @IsString()
  @Matches(/^[A-Z]{2,5}$/, { message: 'teamA must be a team code such as IND' })
  teamA!: string;

  @Transform(upper)
  @IsString()
  @Matches(/^[A-Z]{2,5}$/, { message: 'teamB must be a team code such as AUS' })
  teamB!: string;

  /** T20 when absent. */
  @IsOptional()
  @IsIn(['T20', 'ODI'])
  format?: Format;

  /** Lowercase words joined by hyphens; `<teamA>-v-<teamB>` when absent. Unique among live matches. */
  @IsOptional()
  @Transform(lower)
  @IsString()
  @MaxLength(40)
  @Matches(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, { message: 'slug must be lowercase words joined by hyphens, starting with a letter' })
  slug?: string;

  /** Go live at once (default) or stay upcoming until started. */
  @IsOptional()
  @IsBoolean()
  start?: boolean;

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
