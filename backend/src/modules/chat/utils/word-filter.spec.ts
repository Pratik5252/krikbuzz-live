import { describe, expect, it } from 'vitest';
import { blockedWord, wordsOf } from './word-filter.js';

describe('word filter', () => {
  it.each([
    'Pat Cummins to Suryakumar Yadav, SIX',
    'Hazlewood is bowling a peach',
    'Scunthorpe fans watching too',
    'what a shot!!! 6 6 6',
    'bc he bowled well, chod do yaar',
    'drop him, worst over ever',
    '',
  ])('lets "%s" through', (text) => {
    expect(blockedWord(text)).toBeNull();
  });

  it.each([
    ['you are a bastard', 'bastard'],
    ['FUCK this', 'fuck'],
    ['fuuuuck', 'fuck'],
    ['sh1t b1tch', 'bitch'],
    ['f u c k off', 'fuck'],
    ['f.u.c.k', 'fuck'],
    ['f*ck', 'f*ck'],
    ['b***h', 'b*h'],
    ['tu chutiya hai', 'chutiya'],
    ['bhenchod', 'bhenchod'],
  ])('blocks "%s"', (text, word) => {
    expect(blockedWord(text)).toBe(word);
  });

  it('undoes accents, look-alike digits and repeats, but keeps words apart', () => {
    expect(wordsOf('Bâstard!! H3llo   w0rld')).toEqual(['bastardi', 'helo', 'world']);
  });

  it('does not treat a lone masked letter as a word', () => {
    expect(blockedWord('* what a catch *')).toBeNull();
  });
});
