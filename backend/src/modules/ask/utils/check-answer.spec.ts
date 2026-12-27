import { describe, expect, it } from 'vitest';
import { MAX_ANSWER_CHARS, checkAnswer } from './check-answer.js';
import { REFUSAL } from './prompt.js';
import { scorecardOf } from '../../matches/utils/scorecard.js';
import { testView } from '../../matches/utils/test-view.js';

const card = scorecardOf(testView());
const first = card.innings[0]!;
const top = [...first.battingCard].sort((a, b) => b.runs - a.runs)[0]!;

describe('checkAnswer', () => {
  it('keeps an answer whose numbers are all in the scorecard', () => {
    const raw = `${top.name} top scored with ${top.runs} off ${top.balls} balls. ${first.batting} made ${first.score}.`;
    expect(checkAnswer(raw, card)).toEqual({ answer: raw, rejected: null });
  });

  it('refuses an answer with a number the scorecard does not hold', () => {
    expect(checkAnswer(`${top.name} scored 987 runs.`, card)).toEqual({
      answer: REFUSAL,
      rejected: 'unknown number',
    });
  });

  it('refuses a number written as a word when it is not in the scorecard', () => {
    const allowed = new Set(JSON.stringify(card).match(/\d+/g)!.map(Number));
    const words: Record<string, number> = {
      ninety: 90,
      eighty: 80,
      seventy: 70,
    };
    const word = Object.keys(words).find((w) => !allowed.has(words[w]!));
    if (!word) return;
    expect(checkAnswer(`He hit ${word} runs.`, card).rejected).toBe(
      'unknown number',
    );
  });

  it('lets "four" and "six" through as boundaries', () => {
    expect(checkAnswer('He hit a six and a four.', card).rejected).toBeNull();
  });

  it('refuses an empty answer and passes the refusal itself through', () => {
    expect(checkAnswer('  ', card)).toEqual({
      answer: REFUSAL,
      rejected: 'empty',
    });
    expect(checkAnswer(REFUSAL, card)).toEqual({
      answer: REFUSAL,
      rejected: null,
    });
  });

  it('strips markdown and joins lines', () => {
    expect(checkAnswer(`**${top.name}**\n- top scorer`, card).answer).toBe(
      `${top.name} top scorer`,
    );
  });

  it('cuts a long answer at a sentence end', () => {
    const sentence = `${top.name} batted well. `;
    const answer = checkAnswer(sentence.repeat(60), card).answer;
    expect(answer.length).toBeLessThanOrEqual(MAX_ANSWER_CHARS);
    expect(answer.endsWith('well.')).toBe(true);
  });
});
