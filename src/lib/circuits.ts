// What differs between the three circuits (law school, collegiate, high school). Everything else in the app is shared:
// competitions, pairings, ballots, results, the Mock Trial ELO Ratings and stats all run the same way in every circuit,
// and every record carries its circuit's `level`, so nothing crosses over.
//
// Defaults for collegiate and high school (2026-12-02, open to change):
// - Ratings: the same rules as law school (start 2000 at a school's first competition), one pool per circuit.
// - Groups: law school schools are grouped by size (JD enrollment, src/lib/divisions.ts). Collegiate and high school
//   have no public size data, so schools are grouped by state instead. High school mock trial runs state by state, so
//   the state lists matter most there; collegiate keeps one national list with a state filter.
// - Minors: high school rosters, awards and student stats are never public (enforced in the database, migration 0009).
import type { Level, PastEvent, Program } from './types';

export type Grouping = 'size' | 'state';

export interface Circuit {
  level: Level;
  /** "law school", "collegiate", "high school" */
  noun: string;
  /** How the ratings group schools: size divisions (law school) or state. */
  grouping: Grouping;
  /** Placeholder names for forms. */
  schoolExample: string;
  hostExample: string;
  /** One line on which results the record holds. */
  recordText: string;
  /** Label for the all-results toggle on the ratings table. */
  allResultsLabel: string;
  /** Student and coach stats are public once results publish (never for high school). */
  publicPeople: boolean;
  /** Ask the school's state when a new school registers. */
  askState: boolean;
}

export const CIRCUITS: Record<Level, Circuit> = {
  law_school: {
    level: 'law_school',
    noun: 'law school',
    grouping: 'size',
    schoolExample: 'Lakeshore School of Law',
    hostExample: 'Pinecrest Law Center',
    recordText: 'Law school competitions from Spring 2023 onward: invitationals, regionals and national championships in the circuit results record.',
    allResultsLabel: 'All results (2023 on)',
    publicPeople: true,
    askState: false,
  },
  collegiate: {
    level: 'collegiate',
    noun: 'collegiate',
    grouping: 'state',
    schoolExample: 'Lakeshore University',
    hostExample: 'Pinecrest College',
    recordText: 'Collegiate competitions in the record: invitationals, regionals and championship rounds run in this app or sent to us by their organizers.',
    allResultsLabel: 'All results',
    publicPeople: true,
    askState: true,
  },
  high_school: {
    level: 'high_school',
    noun: 'high school',
    grouping: 'state',
    schoolExample: 'Lakeshore High School',
    hostExample: 'County Bar Association',
    recordText: 'High school competitions in the record: invitationals, district and state championships run in this app or sent to us by their organizers.',
    allResultsLabel: 'All results',
    publicPeople: false,
    askState: true,
  },
};

export const circuitOf = (level: Level) => CIRCUITS[level];

/** US states plus DC, by postal code, for the state picker and the ratings filter. */
export const STATES: { code: string; name: string }[] = [
  ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'], ['CO', 'Colorado'], ['CT', 'Connecticut'],
  ['DE', 'Delaware'], ['DC', 'District of Columbia'], ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'],
  ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'], ['MD', 'Maryland'],
  ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'],
  ['NV', 'Nevada'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'], ['NC', 'North Carolina'],
  ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['PR', 'Puerto Rico'], ['RI', 'Rhode Island'],
  ['SC', 'South Carolina'], ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'],
  ['WA', 'Washington'], ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming'],
].map(([code, name]) => ({ code, name }));

const BY_CODE = new Map(STATES.map((s) => [s.code, s]));
const BY_NAME = new Map(STATES.map((s) => [s.name.toLowerCase(), s]));

/** A state's postal code from "TX", "Texas", or "Austin, TX"; null if none is recognized. */
export function stateCode(text: string | null | undefined): string | null {
  if (!text) return null;
  const t = text.trim();
  const up = t.toUpperCase();
  if (BY_CODE.has(up)) return up;
  const named = BY_NAME.get(t.toLowerCase());
  if (named) return named.code;
  if (/(^|,\s*)d\.?\s?c\.?$/i.test(t)) return 'DC';
  const tail = t.match(/,\s*([A-Za-z]{2})\.?$/);
  if (tail && BY_CODE.has(tail[1].toUpperCase())) return tail[1].toUpperCase();
  const longTail = t.match(/,\s*([A-Za-z .]+)$/);
  if (longTail) return BY_NAME.get(longTail[1].trim().toLowerCase())?.code ?? null;
  return null;
}

export const stateName = (code: string) => BY_CODE.get(code)?.name ?? code;

/**
 * Each school's state, by its name in the record. The school's own listing (programs.region, set when it registers)
 * wins; then its home state from the shipped record (src/data/school-states.json); otherwise the state where it
 * competed most often. Where it competed is a last resort: colleges travel to invitationals in other states, and the
 * high school national championship is held in a different state each year.
 */
export function schoolStates(
  programs: Pick<Program, 'name' | 'region'>[],
  events: PastEvent[],
  known: Record<string, string> = {},
): Map<string, string> {
  const out = new Map<string, string>();
  const tally = new Map<string, Map<string, number>>();
  for (const e of events) {
    const st = stateCode(e.region);
    if (!st) continue;
    const schools = new Set(e.results.map((r) => r.school));
    for (const s of schools) {
      const m = tally.get(s) ?? new Map<string, number>();
      m.set(st, (m.get(st) ?? 0) + 1);
      tally.set(s, m);
    }
  }
  for (const [school, m] of tally) out.set(school, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]);
  for (const [school, st] of Object.entries(known)) out.set(school, st);
  for (const p of programs) {
    const st = stateCode(p.region);
    if (st) out.set(p.name, st);
  }
  return out;
}
