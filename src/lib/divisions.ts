// Divisions for the Mock Trial ELO Ratings, the way college sports group schools by size.
// The ratings themselves don't change: every school keeps one rating from every competition it
// entered, including wins over schools in other divisions. Divisions only decide which extra list a
// school appears in, and the tier shown under it.
//
// Size is total JD enrollment (all class years, full and part time) from the ABA Standard 509
// reports (2025), built by scripts/enrollment/build.py into src/data/school-enrollment.json.
// Chris (2026-11-28): school size only, no LSAT or GPA.
import enrollmentData from '../data/school-enrollment.json';

export type DivisionId = 'large' | 'mid' | 'small';

export interface Division {
  id: DivisionId;
  /** e.g. "Division I (800+ JD students)" */
  label: string;
  /** Short label for chips, tabs and the line under each school, e.g. "Division I". */
  short: string;
  /** Inclusive lower bound of total JD enrollment. */
  min: number;
  /** Exclusive upper bound, or null for no limit. */
  max: number | null;
}

/** Largest first. Cutoffs: under 500, 500 to 799, 800 and up. */
export const DIVISIONS: Division[] = [
  { id: 'large', label: 'Division I (800+ JD students)', short: 'Division I', min: 800, max: null },
  { id: 'mid', label: 'Division II (500–799 JD students)', short: 'Division II', min: 500, max: 800 },
  { id: 'small', label: 'Division III (under 500 JD students)', short: 'Division III', min: 0, max: 500 },
];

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
