// The public school Elo leaderboard, built with the same code the app uses (src/lib/elo.ts and
// src/lib/closedCompetitions.ts), so a site that shows it always matches the app.
import type { Ballot, Level, Match, PastEvent, Program, Team, Tournament } from '../src/lib/types';
import { START, eloFor, recentElo, termLabel, tierInGroup, chronological, type EloRow } from '../src/lib/elo';
import { closedCompetitionEvents } from '../src/lib/closedCompetitions';
import { schoolOfTeam } from '../src/lib/history';
import { DIVISIONS, ENROLLMENT_SOURCE, divisionOf as lawDivisionOf, divisionTiers, enrollmentOf as lawEnrollmentOf, type DivisionId } from '../src/lib/divisions';

export interface LiveData {
  pastEvents: PastEvent[];
  tournaments: Tournament[];
  matches: Match[];
  ballots: Ballot[];
  teams: Team[];
  programs: Program[];
}

export interface RatingRow {
  rank: number;
  school: string;
  rating: number;
  peak: number;
  /** Competitions counted. */
  events: number;
  /** Under 5 competitions, as in chess. */
  provisional: boolean;
  /** The school's size division, e.g. { id: 'd1', label: 'Division I' }; null without ABA data. Same as division, kept for older clients. */
  group: { id: string; label: string } | null;
  /** Tier within the division: top 5% = 1, to 13% = 2, to 25% = 3, to 50% = 4, rest = 5. */
  groupTier: number | null;
  /** Points gained or lost at the school's most recent competition. */
  lastChange: number;
  lastEvent: string | null;
  /** Total JD enrollment (ABA Standard 509), or null when the ABA has no figure for the school. */
  enrollment: number | null;
  /** Size division, or null when enrollment is unknown (the school is then only in the overall list). */
  division: DivisionId | null;
  /** Place within its division, or null. */
  divisionRank: number | null;
}

export interface DivisionBoard {
  id: DivisionId;
  label: string;
  short: string;
  /** Range of total JD enrollment: min inclusive, max exclusive (null = no limit). */
  min: number;
  max: number | null;
  /** Schools rated in this division. */
  schools: number;
  /** Top schools in the group, best first; rank is the overall rank, divisionRank the place in the division. */
  ratings: RatingRow[];
}

/** One ranked list: the overall top, provisional schools, and each size division's top. */
export interface Board {
  /** Overall top schools, best first. Schools with fewer than 5 competitions are left out. */
  ratings: RatingRow[];
  /** Schools with fewer than 5 competitions: not ranked and left out of ratings and divisions, best first. */
  provisional: { school: string; rating: number; events: number; division: DivisionId | null }[];
  /** The same ratings grouped by school size into Divisions I to IV, each with its own top list. */
  divisions: DivisionBoard[];
}

export interface Leaderboard extends Board {
  level: Level;
  updatedAt: string;
  /** Competitions counted in all: the bundled record, database rows, and closed app competitions. */
  competitions: number;
  /** Most recent competition counted. */
  latest: { name: string; season: string; term: string } | null;
  /** False when the live database could not be reached and only the shipped record was used. */
  live: boolean;
  /** Recent form: the same rules rerun from scratch on only the current term and the two before it (oldest first in terms). */
  recent: Board & { label: string; terms: string[]; start: number; competitions: number; latest: { name: string; season: string; term: string } | null };
  /** Where school sizes come from. */
  enrollmentSource: { source: string; url: string; year: number };
}

/** Mirrors useHistory in src/lib/store.tsx: shipped record, replaced by database rows with the same id, plus closed competitions. */
export function allEvents(level: Level, bundled: PastEvent[], d: LiveData | null, today: string): PastEvent[] {
  const db = (d?.pastEvents ?? []).filter((e) => e.level === level);
  const have = new Set(db.map((e) => e.id));
  const record = [...bundled.filter((e) => e.level === level && !have.has(e.id)), ...db];
  if (!d) return record;
  const tournaments = d.tournaments.filter((t) => t.level === level);
  const tIds = new Set(tournaments.map((t) => t.id));
  const imported = new Set(record.map((e) => e.tournamentId).filter(Boolean));
  const known = new Set(record.flatMap((e) => [...e.results.map((r) => r.school), ...e.participants.map(schoolOfTeam)]));
  const closed = closedCompetitionEvents(
    {
      tournaments,
      matches: d.matches.filter((m) => tIds.has(m.tournamentId)),
      ballots: d.ballots,
      teams: d.teams.filter((t) => t.level === level),
      programs: d.programs.filter((p) => p.level === level),
    },
    today,
    known,
  ).filter((e) => !imported.has(e.tournamentId));
  return [...closed.reverse(), ...record];
}

export function leaderboard(level: Level, events: PastEvent[], limit: number, live: boolean, now = new Date()): Leaderboard {
  const all = eloFor(events);
  const counted = new Set([...all.ranked, ...all.provisional].flatMap((r) => r.history.map((h) => h.eventId)));
  const latest = chronological(events).filter((e) => counted.has(e.id)).at(-1) ?? null;
  const recent = recentElo(events, now.toISOString().slice(0, 10));
  const rCounted = new Set([...recent.ranked, ...recent.provisional].flatMap((r) => r.history.map((h) => h.eventId)));
  const rLatest = chronological(events).filter((e) => rCounted.has(e.id)).at(-1) ?? null;
  return {
    level,
    updatedAt: now.toISOString(),
    competitions: counted.size,
    latest: latest ? { name: latest.name, season: latest.season, term: latest.term } : null,
    live,
    ...board(all, events, limit, level === 'law_school'),
    recent: {
      label: 'Last 3 terms',
      terms: [...recent.terms].reverse().map(termLabel),
      start: START,
      competitions: rCounted.size,
      latest: rLatest ? { name: rLatest.name, season: rLatest.season, term: rLatest.term } : null,
      ...board(recent, events, limit, level === 'law_school'),
    },
    enrollmentSource: ENROLLMENT_SOURCE,
  };
}

/**
 * One list of ratings (all results, or the last few terms): overall top, provisional schools, and each division's top.
 * Size divisions use ABA JD enrollment, so only law school has them (sized); collegiate and high school get none.
 */
function board({ ranked, provisional }: { ranked: EloRow[]; provisional: EloRow[] }, events: PastEvent[], limit: number, sized: boolean): Board {
  const divisionOf = (school: string) => (sized ? lawDivisionOf(school) : null);
  const enrollmentOf = (school: string) => (sized ? lawEnrollmentOf(school) : null);
  const byId = new Map(events.map((e) => [e.id, e]));
  const place = new Map<DivisionId, number>();
  const next = (id: DivisionId | null) => {
    if (!id) return null;
    const n = (place.get(id) ?? 0) + 1;
    place.set(id, n);
    return n;
  };
  const rows: RatingRow[] = ranked.map((r, i) => {
    const h = r.history[r.history.length - 1];
    const division = divisionOf(r.school)?.id ?? null;
    return {
      rank: i + 1,
      school: r.school,
      rating: Math.round(r.rating),
      peak: Math.round(r.peak),
      events: r.events,
      provisional: r.provisional,
      group: null,
      groupTier: null,
      lastChange: h ? Math.round(h.after - h.before) : 0,
      lastEvent: h ? byId.get(h.eventId)?.name ?? null : null,
      enrollment: enrollmentOf(r.school),
      division,
      divisionRank: next(division),
    };
  });
  const peers = sized ? divisionTiers(rows, tierInGroup) : new Map();
  for (const r of rows) {
    const p = peers.get(r.school);
    if (p) {
      r.group = { id: p.division.id, label: p.division.short };
      r.groupTier = p.tier;
    }
  }
  return {
    ratings: rows.slice(0, limit),
    provisional: provisional.map((r) => ({ school: r.school, rating: Math.round(r.rating), events: r.events, division: divisionOf(r.school)?.id ?? null })),
    divisions: (sized ? DIVISIONS : []).map((d) => {
      const mine = rows.filter((r) => r.division === d.id);
      return { id: d.id, label: d.label, short: d.short, min: d.min, max: d.max, schools: mine.length, ratings: mine.slice(0, limit) };
    }),
  };
}
