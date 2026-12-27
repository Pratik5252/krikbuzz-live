/**
 * Checks a model's answer before it is stored. The prompt asks for these
 * rules; only this code enforces them. A line that fails is dropped and the
 * ball keeps the line built from its data.
 */
import { namesIn } from './facts.js';
import type { CommentaryFacts } from '../types/commentary.types.js';

export const MAX_WORDS = 20;
export const MAX_CHARS = 160;

/** Number words a line might use, with their values. */
const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
  century: 100,
  double: 2,
  triple: 3,
};

/** The words "four" and "six" also name boundaries, so they need no matching number. */
const BOUNDARY_WORDS = new Set(['four', 'six', 'fours', 'sixes']);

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

  const allowed = numbersIn(facts);
  for (const match of line.matchAll(/\d+(?:\.\d+)?/g)) {
    if (!allowed.has(Number(match[0])))
      return { ok: false, reason: 'unknown number' };
  }
  for (const word of wordsOf(line)) {
    if (BOUNDARY_WORDS.has(word)) continue;
    const value = NUMBER_WORDS[word];
    if (value !== undefined && !allowed.has(value))
      return { ok: false, reason: 'unknown number' };
  }

  if (namesOthers(line, facts, squad))
    return { ok: false, reason: 'unknown player' };
  return { ok: true, line };
}

/** Every number in the facts, with an over like "16.5" also as 16 and 5. */
function numbersIn(facts: CommentaryFacts): Set<number> {
  const found = new Set<number>();
  const visit = (value: unknown): void => {
    if (typeof value === 'number') found.add(value);
    else if (typeof value === 'string') {
      for (const m of value.matchAll(/\d+(?:\.\d+)?/g)) {
        found.add(Number(m[0]));
        for (const part of m[0].split('.')) found.add(Number(part));
      }
    } else if (value && typeof value === 'object')
      Object.values(value).forEach(visit);
  };
  visit(facts);
  return found;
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

function wordsOf(text: string): string[] {
  return (
    text
      .toLowerCase()
      .match(/[\p{L}']+/gu)
      ?.map((w) => w.replace(/'s$|'/g, '')) ?? []
  );
}
