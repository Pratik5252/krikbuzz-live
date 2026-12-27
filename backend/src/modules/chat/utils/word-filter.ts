/**
 * The first moderation layer: a word list checked in code, so obvious abuse
 * is refused at once without a model call. It matches whole words only,
 * after undoing the usual disguises, so "Cummins" or "Scunthorpe" never
 * trip it. Anything subtler (threats, harassment without a listed word) is
 * left to the model behind it.
 */

/**
 * Listed words, in English and in Hindi written in Latin letters. Each entry
 * is a whole word; its inflections are listed separately on purpose, since a
 * prefix match would catch innocent words. Short forms that are also everyday
 * words are left to the model: "bc" is "because", "chod" is "leave".
 */
const BLOCKED_WORDS = [
  // English profanity aimed at people
  'fuck', 'fucker', 'fuckers', 'fucking', 'fucked', 'fuckoff', 'motherfucker', 'motherfuckers',
  'cunt', 'cunts', 'twat', 'wanker', 'wankers', 'dickhead', 'dickheads', 'asshole', 'assholes',
  'arsehole', 'bastard', 'bastards', 'bitch', 'bitches', 'whore', 'slut', 'sluts',
  // Slurs
  'nigger', 'niggers', 'nigga', 'niggas', 'faggot', 'faggots', 'fag', 'retard', 'retards',
  'chink', 'chinks', 'paki', 'pakis', 'spic', 'kike', 'tranny',
  // Hindi and Urdu abuse
  'chutiya', 'chutiye', 'chutia', 'madarchod', 'maderchod', 'behenchod', 'bhenchod',
  'benchod', 'bhosdike', 'bhosadike', 'bhosda', 'gandu', 'gaandu', 'randi', 'harami',
  'haramkhor', 'lauda', 'lavda', 'lund', 'chodu', 'kutiya', 'kamina', 'kamine',
];

/** Digits and symbols that stand in for letters: "sh1t", "@ss", "$lut". */
const LOOKALIKES: Record<string, string> = {
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i',
};

/** "fuuuck" and "fuck" become the same word: every run of a letter shrinks to one. */
function squeeze(word: string): string {
  return word.replace(/(.)\1+/g, '$1');
}

const BLOCKED = new Set(BLOCKED_WORDS.map(squeeze));

/**
 * The words of a message after undoing disguises: lower case, accents off,
 * look-alike digits turned into letters, repeated letters squeezed, and
 * spelled-out words ("f u c k", "f.u.c.k") joined back together. A `*`
 * stays inside its word as a wildcard ("f*ck").
 */
export function wordsOf(text: string): string[] {
  const plain = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[0-9@$!]/g, (c) => LOOKALIKES[c] ?? c);
  const tokens = plain.split(/[^a-z*]+/).filter(Boolean);
  // Three or more single letters in a row are a word spelled out.
  const words: string[] = [];
  let run = '';
  for (const token of tokens) {
    if (token.length === 1) {
      run += token;
      continue;
    }
    if (run) words.push(...(run.length >= 3 ? [run] : run.split('')));
    run = '';
    words.push(token);
  }
  if (run) words.push(...(run.length >= 3 ? [run] : run.split('')));
  return words.map(squeeze);
}

/** True when `word` with `*` as any one letter spells a listed word. */
function matchesMasked(word: string): boolean {
  const letters = word.replace(/\*/g, '');
  if (letters.length < 2) return false;
  const pattern = new RegExp(`^${word.replace(/\*+/g, '[a-z]+')}$`);
  for (const blocked of BLOCKED) if (pattern.test(blocked)) return true;
  return false;
}

/** The first listed word in the message, or null when there is none. */
export function blockedWord(text: string): string | null {
  for (const word of wordsOf(text)) {
    if (BLOCKED.has(word)) return word;
    if (word.includes('*') && matchesMasked(word)) return word;
  }
  return null;
}
