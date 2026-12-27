import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

/** The longest message, after trimming. */
export const MAX_CHAT_LENGTH = 280;

/** `POST /api/matches/:id/chat`: `{ text }`, 1-280 characters after trimming. */
export class CreateChatMessageDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_CHAT_LENGTH)
  text!: string;
}
