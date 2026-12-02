// How the ratings group schools in each circuit: law school by size division (JD enrollment), collegiate and high
// school by state (see src/lib/circuits.ts). Groups are for display only: every school keeps one rating from all its
// competitions.
import { useMemo } from 'react';
import { DIVISIONS, DIVISIONS_TEXT, divisionOf, divisionTiers } from './divisions';
import { schoolStates, stateName, circuitOf } from './circuits';
import { tierInGroup } from './elo';
import { useLevelData, useStore } from './store';
import type { Level, PastEvent, Program } from './types';
import homeStates from '../data/school-states.json';

/** Home states for schools in the shipped college and high school records (built by npm run history:build). */
const HOME_STATES = homeStates as Record<'collegiate' | 'high_school', Record<string, string>>;

export interface RatingGroup {
  id: string;
  /** Chip and line label, e.g. "Division I" or "Texas". */
  short: string;
  /** Heading label, e.g. "Division I (725+ JD students)". */
  label: string;
}

export interface Grouper {
  kind: 'size' | 'state';
  /** Groups to offer as filters, in display order. */
  groups: RatingGroup[];
  groupOf: (school: string) => RatingGroup | null;
  /** The small line under a ranked school, from its place in its group. */
  placeLine: (school: string) => string | undefined;
  /** One sentence on what the groups are. */
  explain: string;
  /** "All schools" chip label. */
  allLabel: string;
}

/** Builds the grouper for a circuit. ranked: rated schools, best first (only those count for places and tiers). */
export function makeGrouper(level: Level, ranked: { school: string }[], programs: Pick<Program, 'name' | 'region'>[], events: PastEvent[]): Grouper {
  if (circuitOf(level).grouping === 'size') {
    const peers = divisionTiers(ranked, tierInGroup);
    return {
      kind: 'size',
      groups: DIVISIONS.map((d) => ({ id: d.id, short: d.short, label: d.label })),
      groupOf: (s) => {
        const d = divisionOf(s);
        return d ? { id: d.id, short: d.short, label: d.label } : null;
      },
      placeLine: (s) => {
        const p = peers.get(s);
        return p ? `${p.division.short} · Tier ${p.tier}` : undefined;
      },
      explain: `Divisions group schools by size, the way college sports do (total JD enrollment: ${DIVISIONS_TEXT}). Under each school: its division and its tier in that division (top 5% Tier 1, then 13% Tier 2, 25% Tier 3, 50% Tier 4, the rest Tier 5).`,
      allLabel: 'All schools',
    };
  }
  const states = schoolStates(programs, events, HOME_STATES[level as 'collegiate' | 'high_school'] ?? {});
  const count = new Map<string, number>();
  const place = new Map<string, { n: number; of: number }>();
  for (const r of ranked) {
    const st = states.get(r.school);
    if (st) count.set(st, (count.get(st) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  for (const r of ranked) {
    const st = states.get(r.school);
    if (!st) continue;
    const n = (seen.get(st) ?? 0) + 1;
    seen.set(st, n);
    place.set(r.school, { n, of: count.get(st)! });
  }
  // Every state with a school in the record, so a state whose schools are all still provisional gets a chip too: most
  // ranked schools first, then most schools.
  const total = new Map<string, number>();
  for (const st of states.values()) total.set(st, (total.get(st) ?? 0) + 1);
  const order = [...total.keys()].sort(
    (a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0) || total.get(b)! - total.get(a)! || stateName(a).localeCompare(stateName(b)),
  );
  const group = (st: string): RatingGroup => ({ id: st, short: stateName(st), label: stateName(st) });
  return {
    kind: 'state',
    groups: order.map(group),
    groupOf: (s) => {
      const st = states.get(s);
      return st ? group(st) : null;
    },
    placeLine: (s) => {
      const st = states.get(s);
      if (!st) return undefined;
      const p = place.get(s);
      return p ? `${stateName(st)} · #${p.n} of ${p.of} in the state` : stateName(st);
    },
    explain:
      level === 'high_school'
        ? 'High school mock trial runs state by state, so each state has its own list. A school’s state comes from its listing in the app, or from where it competes. Every school keeps one rating from all its competitions, including ones out of state.'
        : 'Pick a state to see its schools. A school’s state comes from its listing in the app, or from where it competes. Every school keeps one rating from all its competitions.',
    allLabel: level === 'high_school' ? 'All states' : 'National',
  };
}

/** The grouper for the circuit on screen. */
export function useGrouper(ranked: { school: string }[], events: PastEvent[] | null): Grouper {
  const { level } = useStore();
  const d = useLevelData();
  const programs = d?.programs;
  return useMemo(() => makeGrouper(level, ranked, programs ?? [], events ?? []), [level, ranked, programs, events]);
}
