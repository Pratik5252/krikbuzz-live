import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

/** The longest question, after trimming. */
export const MAX_QUESTION_LENGTH = 300;

/** `POST /api/matches/:id/ask`: `{ question }`, 1-300 characters after trimming. */
export class AskQuestionDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_QUESTION_LENGTH)
  question!: string;
}
