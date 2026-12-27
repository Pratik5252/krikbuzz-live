/**
 * Grounding checks shared by every AI feature: a model's answer may use only
 * numbers that appear in the data it was given. The prompt asks for this;
 * only this code enforces it.
 */

/** Number words a line might use, with their values. */
export const NUMBER_WORDS: Record<string, number> = {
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
export const BOUNDARY_WORDS = new Set(['four', 'six', 'fours', 'sixes']);

/**
 * Every number in `data`, at any depth: numbers as they are, and every
 * number inside a string, with an over like "16.5" also as 16 and 5.
 */
export function numbersIn(data: unknown): Set<number> {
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
  visit(data);
  return found;
}

/**
 * True when `text` holds a number, in digits or as a word ("eighteen"), that
 * is not in `allowed`. "four" and "six" pass as boundaries.
 */
export function hasUngroundedNumber(
  text: string,
  allowed: ReadonlySet<number>,
): boolean {
  for (const match of text.matchAll(/\d+(?:\.\d+)?/g)) {
    if (!allowed.has(Number(match[0]))) return true;
  }
  for (const word of wordsOf(text)) {
    if (BOUNDARY_WORDS.has(word)) continue;
    const value = NUMBER_WORDS[word];
    if (value !== undefined && !allowed.has(value)) return true;
  }
  return false;
}

/** Lower-case words of `text`, possessives and apostrophes removed. */
export function wordsOf(text: string): string[] {
  return (
    text
      .toLowerCase()
      .match(/[\p{L}']+/gu)
      ?.map((w) => w.replace(/'s$|'/g, '')) ?? []
  );
}
