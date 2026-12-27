/**
 * Checks a model's answer before a fan sees it. The prompt asks the model to
 * use only numbers from the scorecard; this code enforces it. An answer that
 * fails becomes the refusal: a fan never sees an invented number.
 */
import { hasUngroundedNumber, numbersIn } from '../../../core/ai/grounding.js';
import { REFUSAL } from './prompt.js';
import type { Scorecard } from '../../matches/utils/scorecard.js';

/** The longest answer a fan sees; three short sentences fit well inside it. */
export const MAX_ANSWER_CHARS = 600;

/** Why an answer was replaced by the refusal; null when it was kept. */
export type AnswerRejection = 'empty' | 'unknown number' | null;

export interface CheckedAnswer {
  answer: string;
  rejected: AnswerRejection;
}

/**
 * Plain text from `raw` with markdown marks removed, cut to a whole sentence
 * under `MAX_ANSWER_CHARS`. The refusal when the text is empty or holds a
 * number the scorecard does not.
 */
export function checkAnswer(
  raw: string | undefined,
  scorecard: Scorecard,
): CheckedAnswer {
  const text = (raw ?? '')
    .replace(/[*_`#>]+/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return { answer: REFUSAL, rejected: 'empty' };
  if (hasUngroundedNumber(text, numbersIn(scorecard)))
    return { answer: REFUSAL, rejected: 'unknown number' };
  return { answer: cut(text), rejected: null };
}

/** `text` up to the last full stop before the limit, or hard-cut with an ellipsis. */
function cut(text: string): string {
  if (text.length <= MAX_ANSWER_CHARS) return text;
  const head = text.slice(0, MAX_ANSWER_CHARS);
  const end = head.lastIndexOf('. ');
  return end > 0 ? head.slice(0, end + 1) : `${head.trimEnd()}…`;
}
