// Replays every AMTA tab summary in scripts/circuit-sources/amta-raw (Regionals, ORCS and invitationals, 2024-2026)
// through the app's AMTA pairing and placement, and compares with what AMTA's tab rooms actually did.
// Run with: npm run check:amta   (add --list to print every round that differs, with the reason)
//
// Regionals, Rounds 2-4, are paired by the Tab Manual and must keep matching at least as many rounds as today (see the
// floors at the end). Round 4 needs the Regional's bid count; the summaries don't print it, so the replay tries the
// usual counts (4 to 8) and takes the one that reproduces the round, under that season's rules (the Tab Manual changed
// Round 4 for 2026). Final placement must keep matching the order
// of award-winning teams at Regionals and ORCS.
// ORCS pairing (A-D groups) isn't built yet, and invitational hosts may pair their own way, so those rounds are
// reported, not required.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { amtaPlacement, computeStandings, suggestPairings, type PairingSettings } from '../src/lib/scoring.ts';
import type { Ballot, Match } from '../src/lib/types.ts';

const DIR = new URL('./circuit-sources/amta-raw/', import.meta.url);
const list = process.argv.includes('--list');
const meta: { text_file: string; kind: string; ranked: string[]; honorable_mention_from?: number | null }[] = JSON.parse(readFileSync(new URL('amta-tab-summaries.json', DIR), 'utf8'));
const metaOf = new Map(meta.map((m) => [m.text_file, m]));

interface TeamRow { id: string; school: string; sides: ('P' | 'D')[]; opps: string[]; marks: string[]; margins: (number | null)[] }

/** Reads the results grid of one tab summary: three lines per team (number/sides/opponents, name/ballots, margins). */
function parse(text: string): TeamRow[] {
  const lines = text.split('\n');
  const out: TeamRow[] = [];
  for (let i = 0; i + 2 < lines.length; i++) {
    const m = lines[i].match(/^\s*(\d{4})\s+([ΠΔ].*)$/);
    if (!m) continue;
    const rounds = [...m[2].matchAll(/([ΠΔ])\s+v\.\s+(\S+)/g)];
    const marks = [...lines[i + 1].matchAll(/\b([WLT])\b/g)].map((x) => x[1]);
    const school = lines[i + 1].trim().split(/\s{2,}/)[0].replace(/[*\s]+$/, '').toLowerCase();
    const margins = lines[i + 2].split(/\s+/).filter((x) => /^([+-]?\d+(\.\d+)?|#+)$/.test(x)).map((x) => (x.startsWith('#') ? null : Number(x)));
    out.push({ id: m[1], school, sides: rounds.map((r) => (r[1] === 'Π' ? 'P' : 'D')), opps: rounds.map((r) => r[2]), marks, margins });
    i += 2;
  }
  return out;
}

function rebuild(teams: TeamRow[], bpr: number) {
  const matches: Match[] = [];
  const ballots: Ballot[] = [];
  for (const t of teams)
    t.sides.forEach((side, k) => {
      if (side !== 'P') return;
      const r = k + 1;
      const mid = `${r}-${t.id}`;
      matches.push({ id: mid, tournamentId: 'x', round: r, startsAt: '', courtroom: '', judgeIds: [], pTeamId: t.id, dTeamId: t.opps[k] });
      for (let b = 0; b < bpr; b++) {
        const mark = t.marks[k * bpr + b];
        let margin = t.margins[k * bpr + b] ?? (mark === 'W' ? 1 : -1);
        if (mark === 'T') margin = 0;
        ballots.push({ id: `${mid}-${b}`, matchId: mid, judge: 'J', judgeId: null, source: 'paper', sheet: null, pScore: 100 + margin, dScore: 100, enteredBy: '', enteredAt: '' });
      }
    });
  return { matches, ballots };
}

const settings = (coin: 'heads' | 'tails', sideCoin: 'heads' | 'tails', bids: number, season: number): PairingSettings => ({
  method: 'power', randomRounds: 1, sideConstraint: 'flip_even', powerStyle: 'amta', bracketed: false, avoidSameSchool: true, rankBy: 'amta',
  coin, sideCoin, numberOf: Number, amtaBids: bids, amtaSeason: season, isByeBuster: (id) => id === '1985',
});

type Tally = { rounds: number; exact: number; excused: number; trials: number; same: number };
const tally: Record<string, Tally> = {};
const misses: string[] = [];
let placed = 0;
let placedOk = 0;
let files = 0;
let skipped = 0;

for (const file of readdirSync(new URL('txt/', DIR)).sort()) {
  files++;
  const kind = file.split('-')[0];
  // The season by the year it ends: "regionals-2025-..." is 2024-25. The Tab Manual changed Round 4 for 2026.
  const season = Number(file.split('-')[1]);
  const teams = parse(readFileSync(new URL(`txt/${file}`, DIR), 'utf8'));
  const ids = new Set(teams.map((t) => t.id));
  const nr = Math.max(0, ...teams.map((t) => t.sides.length));
  const bpr = nr ? Math.round((teams[0]?.marks.length ?? 0) / nr) : 0;
  if (teams.length < 4 || nr !== 4 || !bpr || teams.some((t) => t.sides.length !== 4 || t.marks.length !== 4 * bpr || t.opps.some((o) => !ids.has(o)))) {
    skipped++;
    continue;
  }
  const { matches, ballots } = rebuild(teams, bpr);
  const school = new Map(teams.map((t) => [t.id, t.school]));
  const info = metaOf.get(file);

  for (const r of [2, 3, 4]) {
    const key = (p: string, d: string) => `${p}|${d}`;
    const blind = (p: string, d: string) => [p, d].sort().join('|');
    const act = matches.filter((m) => m.round === r);
    const actual = new Set(act.map((m) => key(m.pTeamId, m.dTeamId)));
    const prior = matches.filter((m) => m.round < r);
    const bidsTry = kind === 'regionals' && r === 4 ? [info?.honorable_mention_from ? info.honorable_mention_from - 1 : 6, 4, 5, 6, 7, 8] : [0];
    const actualBlind = new Set(act.map((m) => blind(m.pTeamId, m.dTeamId)));
    let sameOpponents = false;
    let best = 0;
    let bestNotes: string[] = [];
    search: for (const bids of bidsTry)
      for (const coin of ['heads', 'tails'] as const)
        for (const sideCoin of r === 3 ? (['heads', 'tails'] as const) : (['heads'] as const)) {
          const res = suggestPairings({ ...settings(coin, sideCoin, bids, season), teamIds: [...ids], round: r, priorMatches: prior, ballots, seed: 1, schoolOf: (id) => school.get(id) });
          const same = res.pairs.filter((p) => actual.has(key(p.pTeamId, p.dTeamId))).length;
          if (res.pairs.every((p) => actualBlind.has(blind(p.pTeamId, p.dTeamId)))) sameOpponents = true;
          if (same > best) {
            best = same;
            bestNotes = res.notes;
          }
          if (best === actual.size) break search;
        }
    const s = (tally[`${kind} R${r}`] ??= { rounds: 0, exact: 0, excused: 0, trials: 0, same: 0 });
    s.rounds++;
    s.trials += actual.size;
    s.same += best;
    if (best === actual.size) {
      s.exact++;
      continue;
    }
    // Why AMTA's own pairing can't come from the manual.
    const lastSide = (id: string) => (prior.find((m) => m.round === r - 1 && m.pTeamId === id) ? 'P' : 'D');
    const met = (a: string, b: string) => prior.some((m) => (m.pTeamId === a && m.dTeamId === b) || (m.pTeamId === b && m.dTeamId === a));
    const reasons: string[] = [];
    if (r !== 3 && act.some((m) => lastSide(m.pTeamId) === 'P' || lastSide(m.dTeamId) === 'D')) reasons.push('a team kept its side in a side-switch round');
    if (r === 3 && sameOpponents) reasons.push('the right opponents, but sides that no single coin flip gives');
    if (act.some((m) => met(m.pTeamId, m.dTeamId))) reasons.push('a rematch');
    if (act.some((m) => school.get(m.pTeamId) === school.get(m.dTeamId) && m.pTeamId !== '1985' && m.dTeamId !== '1985')) reasons.push('a same-school trial');
    if (!reasons.length && !bestNotes.some((n) => n.includes('not allowed')) && !(kind === 'regionals' && r === 4)) reasons.push('teams moved although the straight deal had no impermissible trial');
    if (reasons.length) s.excused++;
    misses.push(`${file} R${r}: ${best}/${actual.size} trials match${reasons.length ? `; AMTA's pairing has ${reasons.join(', ')}` : ''}`);
  }

  if ((kind === 'regionals' || kind === 'orcs') && info?.ranked?.length) {
    const ranked = info.ranked.map((x) => x.match(/#(\d{4})/)?.[1]).filter((x): x is string => !!x && ids.has(x));
    if (ranked.length > 1) {
      placed++;
      const st = computeStandings(matches, ballots, 'amta');
      const fits = (['heads', 'tails'] as const).some((coin) => {
        const pos = new Map(amtaPlacement(st, matches, ballots, { coin, numberOf: Number }).map((x, i) => [x.teamId, i]));
        return ranked.every((id, i) => i === 0 || pos.get(ranked[i - 1])! < pos.get(id)!);
      });
      if (fits) placedOk++;
      else misses.push(`${file} placement: award order differs`);
    }
  }
}

const pct = (a: number, b: number) => `${Math.round((100 * a) / Math.max(1, b))}%`;
console.log(`${files} tab summaries, ${files - skipped} readable four-round grids\n`);
for (const [k, s] of Object.entries(tally).sort())
  console.log(`${k.padEnd(18)} ${s.exact}/${s.rounds} rounds exact (${pct(s.exact, s.rounds)}), ${pct(s.same, s.trials)} of trials; ${s.excused} of the rest break the manual themselves`);
console.log(`placement          ${placedOk}/${placed} Regionals and ORCS list their award winners in the app's order`);
if (list) console.log(`\n${misses.join('\n')}`);

// Floors at today's counts, so any change that moves the app away from AMTA's practice fails. The rounds that still
// differ are listed by --list; most are places where AMTA's own published pairing breaks the manual (sides not
// switched, sides no single Round 3 coin gives, a rematch, teams moved with nothing to fix, a swap chosen against the manual's tie order) or Round 4
// bracket calls that need the Regional's bid count, which the summaries don't print.
const floor = { 'regionals R2': 80, 'regionals R3': 81, 'regionals R4': 75 } as const;
for (const [k, n] of Object.entries(floor)) assert.ok(tally[k].exact >= n, `${k}: ${tally[k].exact} rounds match AMTA, down from ${n} (run with --list)`);
assert.ok(placedOk >= 107, `Final placement: ${placedOk} tournaments match AMTA's award order, down from 107`);
console.log('\namta checks passed');
