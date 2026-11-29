// Writes the published rating files so anyone can check every number. Run with: npm run ratings:export
//
//   public/ratings-data/ratings.csv         every school's current rating
//   public/ratings-data/rating-changes.csv  every rating change, in the order computed, with every input to the formula:
//                                           after = before + k * weight * (ahead - expected) / teams
//   public/ratings-data/division-ratings.csv every school's division ELO (games inside its size division only) beside its overall rating
//   public/ratings-data/events.json         the competition results the ratings are computed from
//
// The site serves these at https://app.mocktrialcentral.com/ratings-data/... . They cover the circuit record; competitions
// run in the app join the ratings in the app as soon as they close.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chronological, computeDivisionElo, computeElo, DIVISION_MIN_EVENTS, GAMES_PER_EVENT, START, teamsOf } from '../src/lib/elo.ts';
import type { PastEvent } from '../src/lib/types.ts';

const src = new URL('../src/data/history-law-school.json', import.meta.url);
const out = new URL('../public/ratings-data/', import.meta.url);
const events = JSON.parse(readFileSync(src, 'utf8')) as PastEvent[];
const rows = computeElo(events);

const csv = (cells: (string | number)[][]) =>
  cells.map((r) => r.map((c) => (typeof c === 'number' ? String(c) : /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n') + '\n';
const n = (x: number, d = 4) => Number(x.toFixed(d));

const ranked = [...rows.values()].sort((a, b) => b.rating - a.rating);
const ratings = [
  ['rank', 'school', 'rating', 'competitions', 'provisional', 'peak'],
  ...ranked.map((r, i) => [i + 1, r.school, n(r.rating, 2), r.events, r.provisional ? 'yes' : 'no', n(r.peak, 2)]),
];

const order = chronological(events);
const changes: (string | number)[][] = [
  ['step', 'event_id', 'event', 'term', 'season', 'dates', 'teams_in_field', 'school', 'teams', 'best_tier', 'before', 'k', 'weight', 'ahead', 'behind', 'expected', 'change', 'after'],
];
let step = 0;
for (const e of order) {
  const field = teamsOf(e);
  for (const r of rows.values()) {
    const h = r.history.find((x) => x.eventId === e.id);
    if (!h) continue;
    changes.push([++step, e.id, e.name, e.term, e.season, e.dates ?? '', field.length, r.school, h.teams, h.tier, n(h.before), h.k, n(h.weight, 6), h.ahead, h.behind, n(h.expected, 6), n(h.after - h.before), n(h.after)]);
  }
}

// Divisions (same cutoffs as src/lib/divisions.ts, read here from the JSON so this runs under plain node).
const divText = readFileSync(new URL('../src/lib/divisions.ts', import.meta.url), 'utf8');
const cutoffs = JSON.parse(divText.match(/DIVISION_CUTOFFS = (\[[^\]]*\])/)![1]) as number[];
const enrollment = JSON.parse(readFileSync(new URL('../src/data/school-enrollment.json', import.meta.url), 'utf8')).schools as Record<string, { enrollment: number | null }>;
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
const divisionOf = (s: string) => {
  const e = enrollment[s]?.enrollment;
  if (e == null) return null;
  const i = cutoffs.findIndex((c) => e >= c);
  return ROMAN[i < 0 ? cutoffs.length : i];
};
const div = computeDivisionElo(events, divisionOf);
const overallRank = new Map(ranked.map((r, i) => [r.school, i + 1]));
const divisionRows: (string | number)[][] = [['division', 'division_rank', 'school', 'division_rating', 'division_competitions', 'shown', 'overall_rank', 'overall_rating', 'overall_competitions']];
for (const d of ROMAN.slice(0, cutoffs.length + 1)) {
  const mine = ranked.filter((r) => divisionOf(r.school) === d);
  const sorted = [...mine].sort((a, b) => {
    const x = div.get(a.school), y = div.get(b.school);
    return Number(!x || x.provisional) - Number(!y || y.provisional) || (y?.rating ?? 0) - (x?.rating ?? 0) || b.rating - a.rating;
  });
  let place = 0;
  for (const r of sorted) {
    const x = div.get(r.school);
    const shown = !!x && !x.provisional;
    divisionRows.push([d, shown ? ++place : '', r.school, x ? n(x.rating, 2) : '', x?.events ?? 0, shown ? 'yes' : `no (under ${DIVISION_MIN_EVENTS})`, overallRank.get(r.school)!, n(r.rating, 2), r.events]);
  }
}

mkdirSync(out, { recursive: true });
writeFileSync(new URL('division-ratings.csv', out), csv(divisionRows));
writeFileSync(new URL('ratings.csv', out), csv(ratings));
writeFileSync(new URL('rating-changes.csv', out), csv(changes));
writeFileSync(new URL('events.json', out), JSON.stringify(events, null, 1) + '\n');
console.log(`wrote ${ranked.length} ratings and ${step} changes from ${events.length} competitions (start ${START}, up to ${GAMES_PER_EVENT} games per team)`);
