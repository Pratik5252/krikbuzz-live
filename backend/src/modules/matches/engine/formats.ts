/**
 * Format rules (ICC playing conditions) and the hand-tuned base rates.
 * Base rates are per delivery, before skill and situation adjust them; they
 * need not sum to 1 because the model renormalises.
 */

export type Format = 'T20' | 'ODI';

/** Delivery outcomes the model draws from. */
export type OutcomeKey = 'dot' | 'one' | 'two' | 'three' | 'four' | 'six' | 'wicket' | 'wide' | 'noBall' | 'bye' | 'legBye';

export type BaseRates = Readonly<Record<OutcomeKey, number>>;

export interface Phase {
  name: 'powerplay' | 'middle' | 'death';
  /** First and last over of the phase, 1-based and inclusive. */
  fromOver: number;
  toOver: number;
  rates: BaseRates;
}

export interface FormatRules {
  format: Format;
  overs: number;
  maxOversPerBowler: number;
  /** A run rate that counts as par when chasing, for the pressure term. */
  parRunRate: number;
  phases: readonly Phase[];
}

const T20: FormatRules = {
  format: 'T20',
  overs: 20,
  maxOversPerBowler: 4,
  parRunRate: 8,
  phases: [
    {
      name: 'powerplay',
      fromOver: 1,
      toOver: 6,
      rates: { dot: 0.4, one: 0.28, two: 0.07, three: 0.005, four: 0.125, six: 0.04, wicket: 0.04, wide: 0.04, noBall: 0.005, bye: 0.005, legBye: 0.015 },
    },
    {
      name: 'middle',
      fromOver: 7,
      toOver: 15,
      rates: { dot: 0.34, one: 0.39, two: 0.075, three: 0.004, four: 0.085, six: 0.05, wicket: 0.036, wide: 0.035, noBall: 0.004, bye: 0.004, legBye: 0.012 },
    },
    {
      name: 'death',
      fromOver: 16,
      toOver: 20,
      rates: { dot: 0.3, one: 0.32, two: 0.08, three: 0.004, four: 0.12, six: 0.085, wicket: 0.062, wide: 0.045, noBall: 0.006, bye: 0.004, legBye: 0.012 },
    },
  ],
};

const ODI: FormatRules = {
  format: 'ODI',
  overs: 50,
  maxOversPerBowler: 10,
  parRunRate: 5.5,
  phases: [
    {
      name: 'powerplay',
      fromOver: 1,
      toOver: 10,
      rates: { dot: 0.52, one: 0.27, two: 0.06, three: 0.005, four: 0.1, six: 0.012, wicket: 0.022, wide: 0.025, noBall: 0.003, bye: 0.003, legBye: 0.01 },
    },
    {
      name: 'middle',
      fromOver: 11,
      toOver: 40,
      rates: { dot: 0.42, one: 0.39, two: 0.08, three: 0.006, four: 0.06, six: 0.015, wicket: 0.018, wide: 0.025, noBall: 0.003, bye: 0.003, legBye: 0.01 },
    },
    {
      name: 'death',
      fromOver: 41,
      toOver: 50,
      rates: { dot: 0.34, one: 0.36, two: 0.09, three: 0.005, four: 0.1, six: 0.045, wicket: 0.045, wide: 0.03, noBall: 0.004, bye: 0.003, legBye: 0.01 },
    },
  ],
};

export const FORMATS: Readonly<Record<Format, FormatRules>> = { T20, ODI };

/** The phase an over (1-based) belongs to. */
export function phaseOf(rules: FormatRules, overNumber: number): Phase {
  return rules.phases.find((p) => overNumber >= p.fromOver && overNumber <= p.toOver) ?? rules.phases[rules.phases.length - 1]!;
}
