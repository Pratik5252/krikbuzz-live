/**
 * Checks a model's answer before it is stored. The prompt asks for these
 * rules; only this code enforces them. A line that fails is dropped and the
 * ball keeps the line built from its data.
 */
import {
  hasUngroundedNumber,
  numbersIn,
  wordsOf,
} from '../../../core/ai/grounding.js';
import { namesIn } from './facts.js';
import type { CommentaryFacts } from '../types/commentary.types.js';

export const MAX_WORDS = 20;
export const MAX_CHARS = 160;

/** Why a line was rejected, for logs and tests. */
export type Rejection =
  | 'empty'
  | 'multi-line'
  | 'too long'
  | 'markup'
  | 'unknown number'
  | 'unknown player';

export type CheckResult =
  { ok: true; line: string } | { ok: false; reason: Rejection };

/**
 * Accepts `raw` only if it is one short plain line whose numbers and player
 * names all come from `facts`. `squad` is every player in the match, so a
 * line naming a fielder or anyone else not in the facts is caught.
 */
export function checkLine(
  raw: string | undefined,
  facts: CommentaryFacts,
  squad: readonly string[],
): CheckResult {
  const trimmed = (raw ?? '')
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();
  if (!trimmed) return { ok: false, reason: 'empty' };
  if (/[\r\n]/.test(trimmed)) return { ok: false, reason: 'multi-line' };
  const line = trimmed.replace(/\s+/g, ' ');
  if (line.length > MAX_CHARS || line.split(' ').length > MAX_WORDS)
    return { ok: false, reason: 'too long' };
  if (/[#*_`<>[\]{}|]|https?:|\p{Extended_Pictographic}/u.test(line))
    return { ok: false, reason: 'markup' };

  if (hasUngroundedNumber(line, numbersIn(facts)))
    return { ok: false, reason: 'unknown number' };

  if (namesOthers(line, facts, squad))
    return { ok: false, reason: 'unknown player' };
  return { ok: true, line };
}

/** True when the line names a squad player who is not in the facts. */
function namesOthers(
  line: string,
  facts: CommentaryFacts,
  squad: readonly string[],
): boolean {
  const allowedNames = namesIn(facts);
  const allowedTokens = new Set(allowedNames.flatMap(tokensOf));
  const words = new Set(wordsOf(line));
  for (const name of squad) {
    if (allowedNames.includes(name)) continue;
    // A surname shared with a player in the facts ("Singh") proves nothing.
    if (
      tokensOf(name).some(
        (t) => t.length >= 3 && !allowedTokens.has(t) && words.has(t),
      )
    )
      return true;
  }
  return false;
}

function tokensOf(name: string): string[] {
  return wordsOf(name);
}
