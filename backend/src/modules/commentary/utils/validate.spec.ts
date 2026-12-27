import { describe, expect, it } from 'vitest';
import type { CommentaryFacts } from '../types/commentary.types.js';
import { checkLine } from './validate.js';

const facts: CommentaryFacts = {
  innings: 1,
  ball: '16.5',
  bowler: 'Nathan Ellis',
  batter: 'Sanju Samson',
  nonStriker: 'Arshdeep Singh',
  outcome: 'FOUR',
  runsOffBat: 4,
  extras: 0,
  extraType: null,
  wicket: null,
  dismissed: null,
  freeHit: false,
  score: { runs: 160, wickets: 7, overs: '16.5' },
  batterFigures: {
    name: 'Sanju Samson',
    runs: 21,
    balls: 17,
    fours: 2,
    sixes: 1,
  },
  bowlerFigures: { name: 'Nathan Ellis', overs: '3.5', runs: 25, wickets: 2 },
  partnership: { runs: 9, balls: 6 },
  target: null,
  required: null,
  endOfOver: false,
  endOfInnings: false,
};

const squad = [
  'Nathan Ellis',
  'Sanju Samson',
  'Arshdeep Singh',
  'Travis Head',
  'Mitchell Starc',
  'Rinku Singh',
];

const check = (raw: string) => checkLine(raw, facts, squad);

describe('checkLine', () => {
  it('accepts a short line built from the facts, trimmed and unquoted', () => {
    expect(
      check(
        '  "Samson drives Ellis through cover for FOUR, India 160 for 7."  ',
      ),
    ).toEqual({
      ok: true,
      line: 'Samson drives Ellis through cover for FOUR, India 160 for 7.',
    });
  });

  it('accepts number words that match the facts, and four or six as boundaries', () => {
    expect(
      check('Seven down but Samson finds four more, now 21 off 17.').ok,
    ).toBe(true);
    expect(
      check('Ellis has two wickets and Samson hits a glorious four.').ok,
    ).toBe(true);
  });

  it('rejects a number the facts do not hold', () => {
    expect(check('Samson brings up his 50 with a crunching drive.')).toEqual({
      ok: false,
      reason: 'unknown number',
    });
    expect(check('That is the boundary of the over, eighteen off it.')).toEqual(
      { ok: false, reason: 'unknown number' },
    );
  });

  it('rejects a squad player who is not part of this ball, such as an invented fielder', () => {
    expect(
      check('Samson drives, Head dives but cannot stop the FOUR.'),
    ).toEqual({ ok: false, reason: 'unknown player' });
  });

  it('does not reject a surname shared with a player in the facts', () => {
    expect(check('Singh watches Samson crack Ellis away for FOUR.').ok).toBe(
      true,
    );
  });

  it('rejects empty, multi-line, long and marked-up answers', () => {
    expect(check('   ').ok).toBe(false);
    expect(checkLine(undefined, facts, squad)).toEqual({
      ok: false,
      reason: 'empty',
    });
    expect(check('FOUR!\nWhat a shot.')).toEqual({
      ok: false,
      reason: 'multi-line',
    });
    expect(check(Array(21).fill('word').join(' '))).toEqual({
      ok: false,
      reason: 'too long',
    });
    expect(check('**FOUR** for Samson')).toEqual({
      ok: false,
      reason: 'markup',
    });
    expect(check('Samson hits FOUR 🔥')).toEqual({
      ok: false,
      reason: 'markup',
    });
    expect(check('FOUR for Samson #INDvAUS')).toEqual({
      ok: false,
      reason: 'markup',
    });
  });
});
