// Divisions for the Mock Trial ELO Ratings, the way college sports group schools by size.
// The ratings themselves don't change: every school keeps one rating from every competition it
// entered, including wins over schools in other divisions. Divisions only decide which extra list a
// school appears in, and the tier shown under it.
//
// Size is total JD enrollment (all class years, full and part time) from the ABA Standard 509
// reports (2025), built by scripts/enrollment/build.py into src/data/school-enrollment.json.
// Chris (2026-11-28): school size only, no LSAT or GPA.
import enrollmentData from '../data/school-enrollment.json';
import { computeDivisionElo, type EloRow } from './elo';
import type { PastEvent } from './types';

export type DivisionId = 'd1' | 'd2' | 'd3' | 'd4' | 'd5';

export interface Division {
  id: DivisionId;
  /** e.g. "Division I (1,200+ JD students)" */
  label: string;
  /** Short label for chips, tabs and the line under each school, e.g. "Division I". */
  short: string;
  /** e.g. "1,200+", "800–1,199", "under 500" (JD students). */
  range: string;
  /** Inclusive lower bound of total JD enrollment. */
  min: number;
  /** Exclusive upper bound, or null for no limit. */
  max: number | null;
}

/** Lower bounds of each division, largest first; the last division takes everything below the last cutoff.
 * Chris (2026-11-29): completely even divisions. Four divisions of 46–49 rated schools each (189 with ABA data). */
export const DIVISION_CUTOFFS = [725, 550, 420];

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
const n = (v: number) => v.toLocaleString('en-US');
/** Largest first. */
export const DIVISIONS: Division[] = [...DIVISION_CUTOFFS, 0].map((min, i) => {
  const max = i === 0 ? null : DIVISION_CUTOFFS[i - 1];
  const range = max == null ? `${n(min)}+` : min === 0 ? `under ${n(max)}` : `${n(min)}–${n(max - 1)}`;
  const short = `Division ${ROMAN[i]}`;
  return { id: `d${i + 1}` as DivisionId, label: `${short} (${range} JD students)`, short, range, min, max };
});

/** "Division I 1,200+, Division II 800–1,199, ..." for explanations. */
export const DIVISIONS_TEXT = DIVISIONS.map((d) => `${d.short} ${d.range}`).join(', ');

interface SchoolFacts {
  enrollment: number | null;
  aba?: string;
  note?: string;
}
interface EnrollmentFile {
  source: string;
  sourceUrl: string;
  year: number;
  schools: Record<string, SchoolFacts>;
}

const data = enrollmentData as EnrollmentFile;

export const ENROLLMENT_SOURCE = { source: data.source, url: data.sourceUrl, year: data.year };

/** Total JD enrollment for a school, by its name in the ratings, or null if unknown. */
export function enrollmentOf(school: string): number | null {
  return data.schools[school]?.enrollment ?? null;
}

/** The ABA's name for the school and any note on how it was matched. */
export function enrollmentInfo(school: string) {
  return data.schools[school] ?? null;
}

export function divisionFor(enrollment: number | null): Division | null {
  if (enrollment == null) return null;
  return DIVISIONS.find((d) => enrollment >= d.min && (d.max == null || enrollment < d.max)) ?? null;
}

/** A school's division, or null when it has no ABA enrollment (it then appears only in the overall list). */
export function divisionOf(school: string): Division | null {
  return divisionFor(enrollmentOf(school));
}

/** Keeps rows (already sorted best first) in one division. */
export function inDivision<T extends { school: string }>(rows: T[], id: DivisionId): T[] {
  return rows.filter((r) => divisionOf(r.school)?.id === id);
}

/** Each ranked school's division, place in it and tier, from a list sorted best first. */
export function divisionTiers<T extends { school: string }>(ranked: T[], tierInGroup: (place: number, size: number) => number) {
  const size = new Map<DivisionId, number>();
  for (const r of ranked) {
    const d = divisionOf(r.school);
    if (d) size.set(d.id, (size.get(d.id) ?? 0) + 1);
  }
  const seen = new Map<DivisionId, number>();
  const out = new Map<string, { division: Division; place: number; of: number; tier: number }>();
  for (const r of ranked) {
    const d = divisionOf(r.school);
    if (!d) continue;
    const place = (seen.get(d.id) ?? 0) + 1;
    seen.set(d.id, place);
    out.set(r.school, { division: d, place, of: size.get(d.id)!, tier: tierInGroup(place, size.get(d.id)!) });
  }
  return out;
}

const divCache = new WeakMap<PastEvent[], { rows: Map<string, EloRow>; ranked: Map<DivisionId, EloRow[]> }>();
/**
 * Division Elo for a list of events, computed once per list: each school's rating from games inside its own division
 * only, and each division's schools ranked by it (established ratings first, then provisional ones, each best first).
 */
export function divisionEloFor(events: PastEvent[]) {
  let c = divCache.get(events);
  if (!c) {
    const rows = computeDivisionElo(events, (s) => divisionOf(s)?.id ?? null);
    const ranked = new Map<DivisionId, EloRow[]>(DIVISIONS.map((d) => [d.id, []]));
    for (const r of rows.values()) ranked.get(divisionOf(r.school)!.id)!.push(r);
    for (const list of ranked.values()) list.sort((a, b) => Number(a.provisional) - Number(b.provisional) || b.rating - a.rating);
    c = { rows, ranked };
    divCache.set(events, c);
  }
  return c;
}
