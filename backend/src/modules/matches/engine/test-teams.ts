/**
 * The seeded IND and AUS line-ups (seed/seed.sql), for engine tests.
 * Columns: name, bowling order, batting, aggression, bowling, control, style.
 */
import type { PlayerInfo, TeamInfo } from './types.js';

type Row = [string, number | null, number, number, number, number, 'PACE' | 'SPIN'];

const IND: Row[] = [
  ['Abhishek Sharma', null, 82, 95, 40, 55, 'SPIN'],
  ['Shubman Gill', null, 86, 70, 5, 20, 'SPIN'],
  ['Suryakumar Yadav', null, 88, 92, 5, 20, 'SPIN'],
  ['Tilak Varma', null, 82, 80, 30, 50, 'SPIN'],
  ['Sanju Samson', null, 80, 88, 0, 0, 'SPIN'],
  ['Hardik Pandya', 3, 78, 88, 72, 70, 'PACE'],
  ['Shivam Dube', null, 72, 90, 45, 50, 'PACE'],
  ['Axar Patel', 4, 65, 75, 80, 85, 'SPIN'],
  ['Arshdeep Singh', 2, 15, 40, 84, 78, 'PACE'],
  ['Varun Chakaravarthy', 5, 8, 30, 85, 80, 'SPIN'],
  ['Jasprit Bumrah', 1, 15, 30, 96, 94, 'PACE'],
];

const AUS: Row[] = [
  ['Travis Head', null, 85, 94, 30, 50, 'SPIN'],
  ['Mitchell Marsh', null, 80, 88, 55, 55, 'PACE'],
  ['Josh Inglis', null, 78, 85, 0, 0, 'SPIN'],
  ['Glenn Maxwell', 5, 78, 95, 68, 65, 'SPIN'],
  ['Tim David', null, 72, 95, 10, 20, 'SPIN'],
  ['Marcus Stoinis', null, 74, 88, 62, 60, 'PACE'],
  ['Cameron Green', null, 75, 78, 65, 62, 'PACE'],
  ['Pat Cummins', 2, 35, 55, 86, 84, 'PACE'],
  ['Nathan Ellis', 3, 20, 45, 80, 78, 'PACE'],
  ['Adam Zampa', 4, 10, 30, 86, 84, 'SPIN'],
  ['Josh Hazlewood', 1, 10, 25, 88, 90, 'PACE'],
];

function team(code: string, name: string, rows: Row[]): TeamInfo {
  const players: PlayerInfo[] = rows.map(([playerName, bowlingOrder, batting, aggression, bowling, control, bowlingStyle], i) => ({
    id: `${code}-${i + 1}`,
    name: playerName,
    battingOrder: i + 1,
    bowlingOrder,
    batting,
    aggression,
    bowling,
    control,
    bowlingStyle,
  }));
  return { id: code, code, name, players };
}

/** Fresh copies each call, so one test cannot change another's teams. */
export function testTeams(): [TeamInfo, TeamInfo] {
  return [team('IND', 'India', IND), team('AUS', 'Australia', AUS)];
}
