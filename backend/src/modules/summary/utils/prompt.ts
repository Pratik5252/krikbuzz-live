/**
 * What the model is sent for an innings summary, and the check on what comes
 * back: a fixed format, short lines, and no number that is not in the facts.
 */
import { hasUngroundedNumber, numbersIn } from '../../../core/ai/grounding.js';
import type { InningsFacts } from './facts.js';

/** The longest summary sentence kept. */
export const MAX_SUMMARY_CHARS = 300;
/** The longest highlight kept. */
export const MAX_HIGHLIGHT_CHARS = 160;

export const SYSTEM_PROMPT = `You write the summary of one finished cricket innings for fans watching live.

The user message holds <facts>: JSON facts about the innings, worked out from every ball.

Reply in exactly this format and nothing else:
SUMMARY: <one sentence, at most 250 characters, on how the innings went>
1. <highlight, at most 140 characters>
2. <highlight, at most 140 characters>
3. <highlight, at most 140 characters>

Rules:
- Use only the facts. Every number you write must appear in them exactly as written. Do not add, subtract, average, round or estimate.
- Pick the three highlights that mattered most: a big score, a bowling spell, a big over, a partnership, a phase, the result.
- Plain text: no markdown, emoji or hashtags.`;

/** The user message: the facts as JSON in their tag. */
export function userMessage(facts: InningsFacts): string {
  return `<facts>\n${JSON.stringify(facts)}\n</facts>`;
}

export type ParsedSummary =
  | { ok: true; summary: string; highlights: [string, string, string] }
  | { ok: false; reason: string };

/** Markdown marks and runs of spaces out, so the check and the stored text see plain words. */
function clean(line: string): string {
  return line.replace(/[*_`#]/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * Reads the reply: one SUMMARY line and three numbered highlights, each
 * within its length, with no number missing from the facts. Anything else is
 * rejected, so the innings stays without a summary and is tried again later.
 */
export function parseSummary(reply: string, facts: InningsFacts): ParsedSummary {
  const lines = reply.split('\n').map(clean).filter(Boolean);
  const summaryLine = lines.find((l) => /^summary\s*:/i.test(l));
  if (!summaryLine) return { ok: false, reason: 'no SUMMARY line' };
  const summary = summaryLine.replace(/^summary\s*:\s*/i, '');
  const highlights = lines
    .filter((l) => /^([1-3][.)]|-)\s+/.test(l))
    .map((l) => l.replace(/^([1-3][.)]|-)\s+/, ''));
  if (highlights.length !== 3)
    return { ok: false, reason: `${highlights.length} highlights, not 3` };
  if (!summary || summary.length > MAX_SUMMARY_CHARS)
    return { ok: false, reason: 'summary empty or too long' };
  if (highlights.some((h) => !h || h.length > MAX_HIGHLIGHT_CHARS))
    return { ok: false, reason: 'a highlight empty or too long' };
  const allowed = numbersIn(facts);
  for (const text of [summary, ...highlights])
    if (hasUngroundedNumber(text, allowed))
      return { ok: false, reason: `a number not in the facts: "${text}"` };
  return { ok: true, summary, highlights: highlights as [string, string, string] };
}
