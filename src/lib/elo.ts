// Chess-style Elo ratings for schools, from competition finishes.
//
// Same rules as chess: everyone starts at 2000 (Chris chose a chess-like scale on 2026-11-28: first 2300,
// then 2000 the same day; the original start was 1500, and every rating is exactly 500 higher than on that scale), the expected score against an opponent is
// 1 / (1 + 10^((their rating - yours) / 400)), and after each event a rating moves by K x (actual - expected).
// A competition counts like a short chess tournament: finishing above a school is a win against it,
// finishing below is a loss, and schools that finish in the same round (two semifinalists, or two teams
// that didn't advance) don't count against each other. Every team is its own competitor: a school with two
// teams plays the field twice, and its rating moves by the average of its teams' results. Teams from the same
// school never count against each other. Each team's competition is worth up to 8 games, however big the
// field, so a 24-team event can't swing a rating three times as much as an 8-team one.
import type { PastEvent } from './types';
/** "UCLA 2" -> "UCLA" (kept here so this file runs without the app bundler). */
const schoolOfTeam = (team: string) => team.replace(/\s+(\d|I{1,3}|[AB])$/, '');

export const START = 2000;
/** How far this scale sits above the old 1500 start and the US Chess numbers below. Ratings only depend on
 * differences, so moving the start, and the K cutoff by the same amount changes nothing else. */
export const SCALE_SHIFT = 500;
export const GAMES_PER_EVENT = 8;
/** Like FIDE: new schools move fast, established ones slower, the very top slowest. */
export function kFactor(rating: number, eventsPlayed: number) {
  if (eventsPlayed < 5) return 40;
  return rating >= 2400 + SCALE_SHIFT ? 10 : 20;
}
/** Under this many competitions a rating is provisional, as in chess. Law school and collegiate. */
export const PROVISIONAL_UNDER = 5;
/** Per circuit. High school ranks after 3 (Chris, 2026-12-02): its record is thinner, and 5 left almost every school unranked. */
export const PROVISIONAL_BY_LEVEL: Record<PastEvent['level'], number> = { law_school: PROVISIONAL_UNDER, collegiate: PROVISIONAL_UNDER, high_school: 3 };
export const provisionalUnder = (level: PastEvent['level']) => PROVISIONAL_BY_LEVEL[level] ?? PROVISIONAL_UNDER;

/** Tiers inside a size division (Chris, 2026-11-28): divisions differ in size, so each tier covers a share of the group:
 * top 5% Tier 1, through 13% Tier 2, 25% Tier 3, 50% Tier 4, the rest Tier 5 (cutoffs rounded up). */
export const GROUP_TIER_SHARES = [0.05, 0.13, 0.25, 0.5];
/** Tier number for a place within a group of groupSize schools. */
export const tierInGroup = (place: number, groupSize: number) => {
  const i = GROUP_TIER_SHARES.findIndex((s) => place <= Math.ceil(s * groupSize));
  return i < 0 ? GROUP_TIER_SHARES.length + 1 : i + 1;
};

/**
 * Lower is better: 0 won (or qualified out of a regional), 1 final, 2 semifinal, 3 quarterfinal, 4 octofinal, 5 took part.
 * A numbered place counts as one less than the place (3rd place = 2), so 4th still beats 5th; any place stays ahead of
 * schools that only took part.
 */
export function finishTier(r: PastEvent['results'][number]) {
  if (r.finish === 'place') return r.place ? Math.min(r.place - 1, 4.5) : 4.5;
  return { winner: 0, advanced: 0, finalist: 1, semifinalist: 2, quarterfinalist: 3, octofinalist: 4 }[r.finish];
}

/** Each school's best finish at an event, with everyone who took part. */
export function fieldOf(e: PastEvent) {
  const best = new Map<string, number>();
  // A competition run in the app has full standings, so every place counts (1st beats 2nd beats 3rd ...).
  const tier = (r: PastEvent['results'][number]) => (e.tournamentId && r.place ? r.place - 1 : finishTier(r));
  for (const r of e.results) best.set(r.school, Math.min(best.get(r.school) ?? 999, tier(r)));
  for (const p of e.participants) {
    const s = schoolOfTeam(p);
    if (!best.has(s)) best.set(s, e.tournamentId ? 998 : 5);
  }
  return best;
}

/**
 * Every team at an event with its finishing tier. The record names results by team where it can ("UCLA 2"), but
 * not always, so each school gets its result tiers plus one "took part" entry for each further team it entered.
 */
export function teamsOf(e: PastEvent): { school: string; tier: number }[] {
  const tier = (r: PastEvent['results'][number]) => (e.tournamentId && r.place ? r.place - 1 : finishTier(r));
  const results = new Map<string, number[]>();
  for (const r of e.results) results.set(r.school, [...(results.get(r.school) ?? []), tier(r)]);
  const entered = new Map<string, number>();
  for (const p of e.participants) entered.set(schoolOfTeam(p), (entered.get(schoolOfTeam(p)) ?? 0) + 1);
  const out: { school: string; tier: number }[] = [];
  for (const school of new Set([...results.keys(), ...entered.keys()])) {
    const tiers = results.get(school) ?? [];
    for (const t of tiers) out.push({ school, tier: t });
    for (let n = tiers.length; n < (entered.get(school) ?? 0); n++) out.push({ school, tier: e.tournamentId ? 998 : 5 });
  }
  return out;
}

const MONTH: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};
/** First day of an imported event as YYYYMMDD, from its dates text ("October 2-4") and its term, or null if it has none. */
export function startDay(e: PastEvent): number | null {
  const m = (e.dates ?? '').match(/([A-Za-z]{3})[a-z]*\.?\s*(\d{1,2})/);
  if (!m || !MONTH[m[1].toLowerCase()]) return null;
  const first = Number(e.season.slice(0, 4));
  const year = e.term === 'Fall' ? first : first + 1;
  return year * 10000 + MONTH[m[1].toLowerCase()] * 100 + Number(m[2]);
}

/**
 * Oldest first, by the date each competition started. A competition run in the app carries its date in ord
 * (-YYYYMMDD). An imported one with no date takes the date of the one listed before it in the record (the record
 * lists each term's competitions roughly in date order), or the start of its term. Same day: record order.
 */
export function chronological(events: PastEvent[]) {
  const key = new Map<PastEvent, number>();
  const byTerm = new Map<string, PastEvent[]>();
  for (const e of events) {
    if (e.tournamentId) key.set(e, -e.ord);
    else {
      const k = `${e.season} ${e.term}`;
      if (!byTerm.has(k)) byTerm.set(k, []);
      byTerm.get(k)!.push(e);
    }
  }
  for (const list of byTerm.values()) {
    list.sort((a, b) => a.ord - b.ord);
    const first = Number(list[0].season.slice(0, 4));
    let last = list[0].term === 'Fall' ? first * 10000 + 801 : (first + 1) * 10000 + 101;
    for (const e of list) {
      last = startDay(e) ?? last;
      key.set(e, last);
    }
  }
  return [...events].sort(
    (a, b) => key.get(a)! - key.get(b)! || Number(!!a.tournamentId) - Number(!!b.tournamentId) || a.ord - b.ord,
  );
}

export interface EloChange {
  eventId: string;
  before: number;
  after: number;
  /** Finished ahead of / behind, team against team, counting only teams from other schools in a different round. */
  ahead: number;
  behind: number;
  /** Inputs, so anyone can check: after = before + k x weight x (ahead - expected) / teams. Counts are summed over the school's teams. */
  k: number;
  /** min(8, n) / n, n = teams from other schools: scales each team's event to at most 8 games. */
  weight: number;
  /** Sum of the expected scores, over each of the school's teams against every team (from another school) in a different round. */
  expected: number;
  /** How many teams the school entered. */
  teams: number;
  /** Best finishing tier of the school's teams at this event (lower is better). */
  tier: number;
}
export interface EloRow {
  school: string;
  rating: number;
  peak: number;
  events: number;
  provisional: boolean;
  history: EloChange[];
}

export function computeElo(events: PastEvent[]): Map<string, EloRow> {
  const rows = new Map<string, EloRow>();
  const row = (s: string) => {
    let r = rows.get(s);
    if (!r) rows.set(s, (r = { school: s, rating: START, peak: START, events: 0, provisional: true, history: [] }));
    return r;
  };
  for (const e of chronological(events)) {
    const teams = teamsOf(e);
    // An event with no results (everyone in the same round) tells us nothing about who is stronger.
    if (new Set(teams.map((t) => t.tier)).size < 2) continue;
    const schools = [...new Set(teams.map((t) => t.school))];
    const pre = new Map(schools.map((s) => [s, row(s).rating]));
    for (const s of schools) {
      const mine = teams.filter((t) => t.school === s);
      const others = teams.filter((t) => t.school !== s);
      // Each team plays every team from another school; at most 8 games' worth per team.
      const weight = others.length ? Math.min(GAMES_PER_EVENT, others.length) / others.length : 0;
      let exp = 0;
      let ahead = 0;
      let behind = 0;
      for (const t of mine)
        for (const o of others) {
          if (o.tier === t.tier) continue;
          exp += 1 / (1 + 10 ** ((pre.get(o.school)! - pre.get(s)!) / 400));
          if (t.tier < o.tier) ahead++;
          else behind++;
        }
      if (ahead + behind === 0) continue; // played nobody in a different round: not counted for this school
      const me = row(s);
      const before = pre.get(s)!;
      const k = kFactor(before, me.events);
      // The average of the school's teams' results.
      const after = before + (k * weight * (ahead - exp)) / mine.length;
      me.rating = after;
      me.peak = Math.max(me.peak, after);
      me.events += 1;
      me.history.push({ eventId: e.id, before, after, ahead, behind, k, weight, expected: exp, teams: mine.length, tier: Math.min(...mine.map((t) => t.tier)) });
    }
  }
  // Every event in one list is from the same circuit.
  const min = events.length ? provisionalUnder(events[0].level) : PROVISIONAL_UNDER;
  for (const r of rows.values()) r.provisional = r.events < min;
  return rows;
}

/** Chance that school A finishes ahead of school B, from their ratings. */
export const expectedScore = (a: number, b: number) => 1 / (1 + 10 ** ((b - a) / 400));

const cache = new WeakMap<PastEvent[], { rows: Map<string, EloRow>; ranked: EloRow[]; provisional: EloRow[]; byEvent: Map<string, Map<string, EloChange>> }>();
/** Ratings for a list of events, computed once per list. */
export function eloFor(events: PastEvent[]) {
  let c = cache.get(events);
  if (!c) {
    const rows = computeElo(events);
    const all = [...rows.values()].sort((a, b) => b.rating - a.rating);
    // Only schools with PROVISIONAL_UNDER or more competitions are ranked (Chris, 2026-11-30). Provisional schools are
    // listed separately, so a school with one good weekend can't sit above established programs.
    const ranked = all.filter((r) => !r.provisional);
    const provisional = all.filter((r) => r.provisional);
    const byEvent = new Map<string, Map<string, EloChange>>();
    for (const r of rows.values())
      for (const h of r.history) {
        if (!byEvent.has(h.eventId)) byEvent.set(h.eventId, new Map());
        byEvent.get(h.eventId)!.set(r.school, h);
      }
    c = { rows, ranked, provisional, byEvent };
    cache.set(events, c);
  }
  return c;
}

export const fmtChange = (h: EloChange) => {
  const d = Math.round(h.after - h.before);
  return d > 0 ? `+${d}` : d < 0 ? `−${Math.abs(d)}` : '±0';
};

export type Term = { season: string; term: 'Fall' | 'Spring' };

/** The current term and the ones before it, newest first. Fall runs August to December (season 2026-27 = Fall 2026, Spring 2027). */
export function lastTerms(today: string, n = 3): Term[] {
  const y = Number(today.slice(0, 4));
  const fall = Number(today.slice(5, 7)) >= 8;
  let start = fall ? y : y - 1; // first year of the season
  let term: Term['term'] = fall ? 'Fall' : 'Spring';
  const out: Term[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ season: `${start}-${String(start + 1).slice(2)}`, term });
    if (term === 'Spring') term = 'Fall';
    else {
      term = 'Spring';
      start -= 1;
    }
  }
  return out;
}

/** "Fall 2025": a term by its calendar year. */
export const termLabel = (t: Term) => `${t.term} ${Number(t.season.slice(0, 4)) + (t.term === 'Spring' ? 1 : 0)}`;

const recentCache = new WeakMap<PastEvent[], Map<string, ReturnType<typeof eloFor> & { terms: Term[] }>>();
/**
 * Recent form (Chris, 2026-11-30): the same rating rules, run from scratch on only the last few terms (the current
 * term, as results come in, plus the two before it), so every school starts again at START.
 */
export function recentElo(events: PastEvent[], today: string, n = 3) {
  const terms = lastTerms(today, n);
  const key = terms.map((t) => `${t.season} ${t.term}`).join('|');
  let m = recentCache.get(events);
  if (!m) recentCache.set(events, (m = new Map()));
  let c = m.get(key);
  if (!c) {
    const keep = new Set(terms.map((t) => `${t.season} ${t.term}`));
    c = { ...eloFor(events.filter((e) => keep.has(`${e.season} ${e.term}`))), terms };
    m.set(key, c);
  }
  return c;
}
