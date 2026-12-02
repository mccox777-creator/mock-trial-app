// Replays real AMTA Regional and ORCS tournaments through the app's AMTA pairing and placement, and checks the app
// gets the same pairings and the same order of award-winning teams that AMTA's own tab rooms published.
// Run with: npm run check:amta
//
// Data: scripts/fixtures/amta-tab-summaries.json, built from AMTA's published tab summaries (2024-2026 seasons; see
// scripts/circuit-sources/amta-raw). Each team: [number, school, sides "PDPD", opponents, ballots "WLWT…", margins].
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { amtaPlacement, computeStandings, suggestPairings, type PairingSettings } from '../src/lib/scoring.ts';
import type { Ballot, Match } from '../src/lib/types.ts';

type Row = [string, string, string, string[], string, (number | null)[]];
interface Tab { file: string; kind: 'regionals' | 'orcs'; bpr: number; bids: number | null; ranked: string[]; teams: Row[] }

const tabs: Tab[] = JSON.parse(readFileSync(new URL('./fixtures/amta-tab-summaries.json', import.meta.url), 'utf8'));
const BYE_BUSTER = '1985';
/** The season a tab summary comes from, by the year it ends: "regionals-2025-…" is the 2024–25 season. */
const season = (tab: Tab) => Number(tab.file.split('-')[1]);

function rebuild(tab: Tab) {
  const matches: Match[] = [];
  const ballots: Ballot[] = [];
  for (const [id, , sides, opps, wl, marg] of tab.teams)
    for (let r = 1; r <= 4; r++) {
      if (sides[r - 1] !== 'P') continue;
      const mid = `${tab.file}-${r}-${id}`;
      matches.push({ id: mid, tournamentId: tab.file, round: r, startsAt: '', courtroom: '', judgeIds: [], pTeamId: id, dTeamId: opps[r - 1] });
      for (let b = 0; b < tab.bpr; b++) {
        const mark = wl[(r - 1) * tab.bpr + b];
        let m = marg[(r - 1) * tab.bpr + b] ?? (mark === 'W' ? 1 : -1);
        if (mark === 'T') m = 0;
        ballots.push({ id: `${mid}-${b}`, matchId: mid, judge: 'J', judgeId: null, source: 'paper', sheet: null, pScore: 100 + m, dScore: 100, enteredBy: '', enteredAt: '' });
      }
    }
  return { matches, ballots };
}

// The coin flip isn't printed on a tab summary, so each round counts as matching if either result reproduces it.
const coins = ['heads', 'tails'] as const;
const settings = (coin: 'heads' | 'tails', bids: number): PairingSettings => ({
  method: 'power', randomRounds: 1, sideConstraint: 'flip_even', powerStyle: 'amta', bracketed: false, avoidSameSchool: true, rankBy: 'amta',
  coin, numberOf: Number, amtaBids: bids, isByeBuster: (id) => id === BYE_BUSTER,
});

const rounds: Record<number, { exact: number; total: number; trials: number; same: number; missed: string[] }> = {};
for (const r of [2, 3, 4]) rounds[r] = { exact: 0, total: 0, trials: 0, same: 0, missed: [] };
let placedTabs = 0;
let placedExact = 0;

for (const tab of tabs) {
  const { matches, ballots } = rebuild(tab);
  const ids = tab.teams.map((t) => t[0]);
  const school = new Map(tab.teams.map((t) => [t[0], t[1].toLowerCase()]));

  if (tab.kind === 'regionals')
    for (const r of [2, 3, 4]) {
      const key = (p: string, d: string) => (r === 3 ? [p, d].sort().join('|') : `${p}|${d}`);
      const actual = new Set(matches.filter((m) => m.round === r).map((m) => key(m.pTeamId, m.dTeamId)));
      let best = 0;
      // A sheet that prints no bid winners (Waco 2025) doesn't say how many bids there were: try the usual counts.
      for (const bids of r !== 4 ? [0] : tab.bids ? [tab.bids] : [5, 6, 7])
        for (const coin of coins) {
          const res = suggestPairings({
            ...settings(coin, bids), amtaSeason: season(tab), teamIds: ids, round: r, priorMatches: matches.filter((m) => m.round < r), ballots, seed: 1,
            schoolOf: (id) => school.get(id),
          });
          best = Math.max(best, res.pairs.filter((p) => actual.has(key(p.pTeamId, p.dTeamId))).length);
        }
      const s = rounds[r];
      s.total++;
      s.trials += actual.size;
      s.same += best;
      if (best === actual.size) s.exact++;
      else s.missed.push(`${tab.file} (${actual.size - best} of ${actual.size} trials differ)`);
    }

  const ranked = tab.ranked.filter((id) => school.has(id));
  if (ranked.length > 1) {
    placedTabs++;
    const standings = computeStandings(matches, ballots, 'amta');
    const fits = coins.some((coin) => {
      const pos = new Map(amtaPlacement(standings, matches, ballots, { coin, numberOf: Number }).map((s, i) => [s.teamId, i]));
      return ranked.every((id, i) => i === 0 || pos.get(ranked[i - 1])! < pos.get(id)!);
    });
    if (fits) placedExact++;
  }
}

const pct = (a: number, b: number) => `${Math.round((100 * a) / b)}%`;
for (const r of [2, 3, 4]) {
  const s = rounds[r];
  console.log(`Regional Round ${r}: ${s.exact} of ${s.total} rounds paired exactly as AMTA did (${pct(s.exact, s.total)}), ${pct(s.same, s.trials)} of trials`);
  if (process.argv.includes('--list')) for (const m of s.missed) console.log(`    ${m}`);
}
console.log(`Final placement: ${placedExact} of ${placedTabs} Regionals and ORCS list their award-winning teams in the app's order (${pct(placedExact, placedTabs)})`);

// Floors at today's results, so any change that drifts from AMTA's practice fails loudly. Run with --list to name the
// rounds that differ. The ones looked at so far are the tab room's, not the app's: a sheet that prints a team on
// plaintiff two rounds running (Utica 2026), a hybrid Bye-Buster team the sheet doesn't number 1985 (Utica 2026),
// a 6-win team left in the Primary Bracket and a caveat team pulled down (Jackson 2024), same-school or repeat
// trials the sheet shows AMTA allowing, and swaps the Tab Manual's least-difference order doesn't produce.
assert.ok(rounds[2].exact / rounds[2].total >= 0.93, 'Round 2 pairing drifted from AMTA');
assert.ok(rounds[3].exact / rounds[3].total >= 0.96, 'Round 3 pairing drifted from AMTA');
assert.ok(rounds[4].exact / rounds[4].total >= 0.84, 'Regional Round 4 pairing drifted from AMTA');
assert.ok(rounds[4].same / rounds[4].trials >= 0.94, 'Regional Round 4 trials drifted from AMTA');
assert.ok(placedExact / placedTabs >= 0.97, 'Final placement drifted from AMTA');
console.log('\namta checks passed');
