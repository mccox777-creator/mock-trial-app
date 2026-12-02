// Checks for the pairing engine. Run with: npm run check:pairings
import assert from 'node:assert/strict';
import { amtaPlacement, computeStandings, pairingSettings, suggestPairings, type PairingSettings } from '../src/lib/scoring.ts';
import { coinOf, numbered, sideCoinOf, teamNumberOf, teamNumberProblem, teamNumbers, withCoin, withTeamNumber } from '../src/lib/amta.ts';
import { bracketOrder, elimDraw, elimOutcome, finalPlaces, roundName } from '../src/lib/elims.ts';
import { ballotsBack, released } from '../src/lib/judging.ts';
import { nextRoundTime } from '../src/lib/format.ts';
import type { Ballot, Match, Tournament } from '../src/lib/types.ts';

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const T = (n: number) => Array.from({ length: n }, (_, i) => `t${i + 1}`);
let mid = 0;
/** A played round: winners listed first in each pair, P side first. */
function played(round: number, pairs: [string, string][], winner: 'p' | 'd' = 'p'): { m: Match[]; b: Ballot[] } {
  const m: Match[] = [];
  const b: Ballot[] = [];
  for (const [p, d] of pairs) {
    const id = `m${++mid}`;
    m.push({ id, tournamentId: 'x', round, startsAt: '', courtroom: '', judgeIds: [], pTeamId: p, dTeamId: d });
    b.push({ id: `${id}b`, matchId: id, judge: 'J', judgeId: null, source: 'paper', sheet: null, pScore: winner === 'p' ? 100 : 90, dScore: winner === 'p' ? 90 : 100, enteredBy: '', enteredAt: '' } as Ballot);
  }
  return { m, b };
}
const base: PairingSettings = { method: 'power', randomRounds: 1, sideConstraint: 'none', powerStyle: 'high_high', bracketed: false, avoidSameSchool: true };
const opp = (pairs: { pTeamId: string; dTeamId: string }[], id: string) => {
  const p = pairs.find((x) => x.pTeamId === id || x.dTeamId === id)!;
  return p.pTeamId === id ? p.dTeamId : p.pTeamId;
};

// Round 1 among 8 teams: t1..t4 win (they are P and win). Standings after: t1..t4 1-0, t5..t8 0-1.
// Use distinct ballot counts to fix the order: give winners different margins via extra ballots.
function season() {
  const r1 = played(1, [['t1', 't8'], ['t2', 't7'], ['t3', 't6'], ['t4', 't5']]);
  // Extra ballot to separate: t1 gets 3 ballots, t2 2, ... done by adding ballots to the same match.
  const extra: Ballot[] = [];
  const add = (matchIdx: number, k: number) => {
    for (let i = 0; i < k; i++) extra.push({ ...r1.b[matchIdx], id: `${r1.b[matchIdx].id}-${i}` });
  };
  add(0, 3); add(1, 2); add(2, 1);
  return { m: r1.m, b: [...r1.b, ...extra] };
}

check('high v high pairs 1 v 2 and 3 v 4', () => {
  const s = season();
  const r = suggestPairings({ ...base, teamIds: T(8), round: 2, priorMatches: s.m, ballots: s.b, seed: 1 });
  assert.equal(r.order[0], 't1');
  assert.equal(opp(r.pairs, 't1'), 't2');
  assert.equal(opp(r.pairs, 't3'), 't4');
});

check('high v low pairs best with worst', () => {
  const s = season();
  const r = suggestPairings({ ...base, powerStyle: 'high_low', teamIds: T(8), round: 2, priorMatches: s.m, ballots: s.b, seed: 1 });
  const last = r.order[7];
  // t1 already met t8 in round 1, so it slides to the next-worst team, with a note.
  assert.notEqual(opp(r.pairs, 't1'), 't8');
  assert.equal(r.order.indexOf(opp(r.pairs, 't1')), 6);
  assert.ok(r.notes.some((n) => n.includes('already met')), r.notes.join('\n'));
  assert.ok(last);
});

check('slide pairs top half with bottom half', () => {
  const s = season();
  const r = suggestPairings({ ...base, powerStyle: 'slide', teamIds: T(8), round: 2, priorMatches: s.m, ballots: s.b, seed: 1 });
  assert.equal(r.order.indexOf(opp(r.pairs, r.order[0])), 4);
});

check('alternate: two teams that both played defense cannot meet', () => {
  const s = season();
  const r = suggestPairings({ ...base, sideConstraint: 'alternate', teamIds: T(8), round: 2, priorMatches: s.m, ballots: s.b, seed: 1 });
  // t1 and t2 both played P in round 1, so both owe defense; t1 must not play t2.
  assert.notEqual(opp(r.pairs, 't1'), 't2');
  for (const p of r.pairs) {
    assert.ok(['t5', 't6', 't7', 't8'].includes(p.pTeamId), `round 1 defense teams take P now: ${JSON.stringify(p)}`);
  }
  assert.ok(r.notes.some((n) => n.includes('both are due to play defense')), r.notes.join('\n'));
});

check('flip every other round: round 3 is open, round 4 flips', () => {
  const s = season();
  const r3 = suggestPairings({ ...base, sideConstraint: 'flip_even', teamIds: T(8), round: 3, priorMatches: s.m, ballots: s.b, seed: 1 });
  assert.equal(opp(r3.pairs, 't1'), 't2'); // no side rule in odd rounds
  const r2 = suggestPairings({ ...base, sideConstraint: 'flip_even', teamIds: T(8), round: 2, priorMatches: s.m, ballots: s.b, seed: 1 });
  assert.notEqual(opp(r2.pairs, 't1'), 't2');
});

check('same school never meets when that setting is on', () => {
  const s = season();
  const school = (id: string) => (id === 't1' || id === 't2' ? 'A' : id);
  const on = suggestPairings({ ...base, teamIds: T(8), round: 2, priorMatches: s.m, ballots: s.b, seed: 1, schoolOf: school });
  assert.notEqual(opp(on.pairs, 't1'), 't2');
  assert.ok(on.notes.some((n) => n.includes('same school')));
  const off = suggestPairings({ ...base, avoidSameSchool: false, teamIds: T(8), round: 2, priorMatches: s.m, ballots: s.b, seed: 1, schoolOf: school });
  assert.equal(opp(off.pairs, 't1'), 't2');
});

check('no rematches across many seeds and settings', () => {
  for (const sideConstraint of ['alternate', 'flip_even', 'balanced', 'none'] as const)
    for (const powerStyle of ['high_high', 'high_low', 'slide'] as const)
      for (const bracketed of [false, true])
        for (let seed = 1; seed <= 15; seed++) {
          const matches: Match[] = [];
          const ballots: Ballot[] = [];
          for (let round = 1; round <= 4; round++) {
            const r = suggestPairings({ ...base, sideConstraint, powerStyle, bracketed, teamIds: T(10), round, priorMatches: matches, ballots, seed: seed * 10 + round });
            assert.equal(r.pairs.length, 5);
            const met = new Set(matches.map((m) => [m.pTeamId, m.dTeamId].sort().join('|')));
            for (const p of r.pairs) assert.ok(!met.has([p.pTeamId, p.dTeamId].sort().join('|')), `rematch ${sideConstraint} ${powerStyle} seed ${seed}`);
            if (sideConstraint === 'alternate' && round > 1)
              for (const p of r.pairs) assert.equal(matches.filter((m) => m.round === round - 1).find((m) => m.pTeamId === p.pTeamId) ? 'p' : 'd', 'd');
            const pr = played(round, r.pairs.map((p) => [p.pTeamId, p.dTeamId]), seed % 2 ? 'p' : 'd');
            matches.push(...pr.m);
            ballots.push(...pr.b);
          }
          if (sideConstraint === 'flip_even' || sideConstraint === 'alternate')
            for (const id of T(10)) assert.equal(matches.filter((m) => m.pTeamId === id).length, 2, `${id} plays P twice in 4 rounds`);
        }
});

check('bracketed: same record plays same record first', () => {
  const s = season();
  const r = suggestPairings({ ...base, powerStyle: 'high_low', bracketed: true, teamIds: T(8), round: 2, priorMatches: s.m, ballots: s.b, seed: 1 });
  const winners = ['t1', 't2', 't3', 't4'];
  for (const w of winners) assert.ok(winners.includes(opp(r.pairs, w)));
  assert.equal(opp(r.pairs, 't1'), 't4'); // high v low inside the 1-0 group
});

check('odd field: lowest seed gets the bye, and not twice in a row', () => {
  const s = season();
  const teams = [...T(8), 't9'];
  const r = suggestPairings({ ...base, teamIds: teams, round: 2, priorMatches: s.m, ballots: s.b, seed: 1 });
  // t9 sat out round 1, so the bye goes to the lowest seed that has played: t8.
  assert.equal(r.bye, 't8');
  assert.ok(r.pairs.some((p) => p.pTeamId === 't9' || p.dTeamId === 't9'));
  assert.equal(r.pairs.length, 4);
});

check('a bye counts as a win with every ballot, and the same team never sits out twice', () => {
  const r1 = played(1, [['t1', 't2']]);
  const r2 = played(2, [['t3', 't1']]);
  const m = [...r1.m, ...r2.m];
  const b = [...r1.b, ...r2.b];
  const s = computeStandings(m, b, 'ballots', { byes: { '1': 't3', '2': 't2' }, ballotsPerRound: 1 });
  const row = (id: string) => s.find((x) => x.teamId === id)!;
  assert.equal(row('t3').wins, 2); // won round 2, bye in round 1
  assert.equal(row('t3').byes, 1);
  assert.equal(row('t2').wins, 1); // lost round 1, bye in round 2
  assert.equal(row('t2').losses, 1);
  const next = suggestPairings({ ...base, teamIds: ['t1', 't2', 't3'], round: 3, priorMatches: m, ballots: b, seed: 1, credit: { byes: { '1': 't3', '2': 't2' }, ballotsPerRound: 1 } });
  assert.equal(next.bye, 't1'); // t2 and t3 already had one
});

const tour = (extra: Partial<Tournament> = {}): Tournament => ({ id: 'x', prelimRounds: 2, ballotsPerRound: 1, rankBy: 'ballots', elimTeams: 4, byes: {}, ...extra } as Tournament);

check('bracket order keeps the top two seeds apart until the final', () => {
  assert.deepEqual(bracketOrder(4), [1, 4, 2, 3]);
  assert.deepEqual(bracketOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  assert.equal(roundName(tour({ elimTeams: 8 }), 3), 'Quarterfinals');
  assert.equal(roundName(tour({ elimTeams: 8 }), 5), 'Final');
});

check('elimination rounds: seeds from prelims, winners advance, places come from the bracket', () => {
  // 6 teams, 2 prelims. After prelims t1 > t2 > t3 > t4 by ballots.
  const r1 = played(1, [['t1', 't6'], ['t2', 't5'], ['t3', 't4']]);
  const r2 = played(2, [['t1', 't5'], ['t2', 't4'], ['t6', 't3']], 'p');
  const extra = [...r1.b.slice(0, 1), ...r1.b.slice(0, 1), ...r1.b.slice(1, 2)].map((x, i) => ({ ...x, id: `${x.id}-x${i}` }));
  let m = [...r1.m, ...r2.m];
  let b = [...r1.b, ...r2.b, ...extra];
  const t = tour();
  const semis = elimDraw(t, 3, m, b);
  assert.equal(semis.blocked, null);
  assert.equal(semis.pairs.length, 2);
  assert.ok(semis.pairs.every((p) => (semis.seedOf.get(p.pTeamId) ?? 0) < (semis.seedOf.get(p.dTeamId) ?? 0)));
  const s1 = semis.seedOf;
  const top = [...s1.entries()].find(([, v]) => v === 1)![0];
  assert.ok(semis.pairs.some((p) => p.pTeamId === top && s1.get(p.dTeamId) === 4));
  // Semifinals: higher seeds win (P side wins in played()).
  const sf = played(3, semis.pairs.map((p) => [p.pTeamId, p.dTeamId] as [string, string]));
  m = [...m, ...sf.m];
  b = [...b, ...sf.b];
  const fin = elimDraw(t, 4, m, b);
  assert.equal(fin.pairs.length, 1);
  // Final: the defense (seed 2) wins.
  const f = played(4, fin.pairs.map((p) => [p.pTeamId, p.dTeamId] as [string, string]), 'd');
  m = [...m, ...f.m];
  b = [...b, ...f.b];
  const places = finalPlaces(t, m, b);
  const seed = (n: number) => [...s1.entries()].find(([, v]) => v === n)![0];
  assert.equal(places.find((p) => p.place === 1)!.teamId, seed(2));
  assert.equal(places.find((p) => p.place === 2)!.teamId, seed(1));
  assert.deepEqual(places.filter((p) => p.place === 3).map((p) => p.finish), ['semifinalist', 'semifinalist']);
  assert.deepEqual(places.filter((p) => p.place > 4).map((p) => p.place), [5, 6]);
});

check('elimination ballots split and points even: the organizer decides', () => {
  const r1 = played(1, [['t1', 't2']]);
  const t = tour({ prelimRounds: 1, elimTeams: 2, ballotsPerRound: 2 });
  const fm: Match = { id: 'f', tournamentId: 'x', round: 2, startsAt: '', courtroom: '', judgeIds: [], pTeamId: 't1', dTeamId: 't2' };
  const split: Ballot[] = [
    { ...r1.b[0], id: 'f1', matchId: 'f', pScore: 90, dScore: 80 },
    { ...r1.b[0], id: 'f2', matchId: 'f', pScore: 80, dScore: 90 },
  ];
  const before = finalPlaces(t, [...r1.m, fm], [...r1.b, ...split]);
  assert.deepEqual(before.map((p) => p.place), [1, 1]); // undecided: both still in
  const after = finalPlaces(t, [...r1.m, { ...fm, winnerTeamId: 't2' }], [...r1.b, ...split]);
  assert.equal(after.find((p) => p.place === 1)!.teamId, 't2');
});

check('split elimination ballots go to the point differential', () => {
  const r1 = played(1, [['t1', 't2']]);
  const t = tour({ prelimRounds: 1, elimTeams: 2, ballotsPerRound: 2 });
  const fm: Match = { id: 'f', tournamentId: 'x', round: 2, startsAt: '', courtroom: '', judgeIds: [], pTeamId: 't1', dTeamId: 't2' };
  const split: Ballot[] = [
    { ...r1.b[0], id: 'f1', matchId: 'f', pScore: 80, dScore: 90 },
    { ...r1.b[0], id: 'f2', matchId: 'f', pScore: 95, dScore: 82 },
  ];
  // Ballots 1-1, points t1 +3: t1 wins, and an organizer pick doesn't override the points.
  const eo = elimOutcome({ ...fm, winnerTeamId: 't2' }, split, 2);
  assert.equal(eo.winner, 't1');
  assert.equal(eo.by, 'points');
  assert.equal(eo.needsDecision, false);
  const places = finalPlaces(t, [...r1.m, fm], [...r1.b, ...split]);
  assert.equal(places.find((p) => p.place === 1)!.teamId, 't1');
  // Split 1-1 with a third ballot still out: nothing is decided yet.
  const waiting = elimOutcome(fm, split, 3);
  assert.equal(waiting.winner, null);
  assert.equal(waiting.needsDecision, false);
});

check('ballots go back to teams after the competition, each round, or each trial', () => {
  const r1 = played(1, [['t1', 't2']]);
  const m = r1.m[0];
  const one = r1.b.filter((b) => b.matchId === m.id).slice(0, 1);
  const base = tour({ ballotsPerRound: 2 });
  assert.equal(ballotsBack(base, m, r1.b), false);
  assert.equal(ballotsBack({ ...base, resultsPublished: true, ballotsReturned: true }, m, r1.b), true);
  const byRound = { ...base, ballotRelease: 'round' as const };
  assert.equal(ballotsBack(byRound, m, r1.b), false);
  assert.equal(ballotsBack({ ...byRound, ballotsReturnedThrough: 1 }, m, r1.b), true);
  const auto = { ...base, ballotRelease: 'auto' as const };
  assert.equal(released(auto, m, one), false);
  assert.equal(released(auto, m, [...one, { ...one[0], id: 'x2' }]), true);
});

check('split prelim ballots go to the point differential in the standings', () => {
  const r1 = played(1, [['t1', 't2']]);
  const split: Ballot[] = [
    { ...r1.b[0], id: 's1', pScore: 80, dScore: 90 },
    { ...r1.b[0], id: 's2', pScore: 95, dScore: 82 },
  ];
  const st = computeStandings(r1.m, split, 'ballots');
  const t1 = st.find((x) => x.teamId === 't1')!;
  assert.equal(t1.wins, 1);
  assert.equal(t1.ties, 0);
  assert.equal(t1.ballots, 1);
  const even = computeStandings(r1.m, [{ ...split[0], pScore: 80, dScore: 90 }, { ...split[1], pScore: 90, dScore: 80 }], 'ballots');
  assert.equal(even.find((x) => x.teamId === 't1')!.ties, 1);
});

check('a new round starts three hours after the last, or the next morning', () => {
  const days = ['2027-01-22', '2027-01-23'];
  assert.equal(nextRoundTime([], 1, days), '');
  assert.equal(nextRoundTime([{ round: 1, startsAt: '2027-01-22T09:00' }], 2, days), '2027-01-22T12:00');
  assert.equal(nextRoundTime([{ round: 1, startsAt: '2027-01-22T09:00' }, { round: 2, startsAt: '2027-01-22T16:30' }], 3, days), '2027-01-23T09:00');
  assert.equal(nextRoundTime([{ round: 3, startsAt: '2027-01-23T16:00' }], 4, days), '');
});

// ---- AMTA Tab Manual ----
const amta: PairingSettings = { method: 'power', randomRounds: 1, sideConstraint: 'flip_even', powerStyle: 'amta', bracketed: false, avoidSameSchool: true, rankBy: 'amta', coinKey: 'comp' };
/** A played round with ballot margins: [p, d, pMinusD per ballot]. */
function scored(round: number, rows: [string, string, number[]][]): { m: Match[]; b: Ballot[] } {
  const m: Match[] = [];
  const b: Ballot[] = [];
  for (const [p, d, diffs] of rows) {
    const id = `m${++mid}`;
    m.push({ id, tournamentId: 'x', round, startsAt: '', courtroom: '', judgeIds: [], pTeamId: p, dTeamId: d });
    diffs.forEach((x, i) => b.push({ id: `${id}b${i}`, matchId: id, judge: 'J', judgeId: null, source: 'paper', sheet: null, pScore: 100 + x, dScore: 100, enteredBy: '', enteredAt: '' } as Ballot));
  }
  return { m, b };
}

check('AMTA: CS is opponents\' ballots, and skipped after Round 1', () => {
  const r1 = scored(1, [['t1', 't2', [5, 3]], ['t3', 't4', [-1, 2]]]);
  const one = computeStandings(r1.m, r1.b, 'amta');
  // t1 2 ballots +8; t3 1 ballot +1 ; t4 1 ballot -1; t2 0.
  assert.deepEqual(one.map((s) => s.teamId), ['t1', 't3', 't4', 't2']);
  const r2 = scored(2, [['t2', 't3', [4, 4]], ['t4', 't1', [-2, -2]]]);
  const two = computeStandings([...r1.m, ...r2.m], [...r1.b, ...r2.b], 'amta');
  const row = (id: string) => two.find((s) => s.teamId === id)!;
  // ballots: t1 4, t2 2, t3 1, t4 1. t1 met t2 (2) and t4 (1): CS 3.
  assert.equal(row('t1').cs, 3);
  assert.equal(row('t1').ocs, row('t2').cs + row('t4').cs);
  // t3 (1 ballot, opps t4=1, t2=2 -> CS 3) ranks over t4 (1 ballot, opps t3=1, t1=4 -> CS 5)? No: t4 has the higher CS.
  assert.ok(two.findIndex((s) => s.teamId === 't4') < two.findIndex((s) => s.teamId === 't3'));
});

check('AMTA Round 2: needs-plaintiff stack v needs-defense stack, P1 v D1', () => {
  // Round 1: t1..t4 were P and won by margins 8,6,4,2; t5..t8 were D.
  const r1 = scored(1, [['t1', 't5', [4, 4]], ['t2', 't6', [3, 3]], ['t3', 't7', [2, 2]], ['t4', 't8', [-1, -1]]]);
  const r = suggestPairings({ ...amta, teamIds: T(8), round: 2, priorMatches: r1.m, ballots: r1.b, seed: 1 });
  // Needs P (were D): t8 (2 ballots), t7, t6, t5 by PD. Needs D (were P): t1, t2, t3, t4.
  assert.deepEqual(r.pairs.map((p) => [p.pTeamId, p.dTeamId]), [['t8', 't1'], ['t7', 't2'], ['t6', 't3'], ['t5', 't4']]);
});

check('AMTA Round 2: an impermissible trial takes the closest swap in its column', () => {
  const r1 = scored(1, [['t1', 't5', [4, 4]], ['t2', 't6', [3, 3]], ['t3', 't7', [2, 2]], ['t4', 't8', [1, 1]]]);
  // t8 (best needs-P) and t1 (best needs-D) are the same school.
  const school = (id: string) => (id === 't8' || id === 't1' ? 'S1' : id);
  const r = suggestPairings({ ...amta, teamIds: T(8), round: 2, priorMatches: r1.m, ballots: r1.b, seed: 1, schoolOf: school });
  for (const p of r.pairs) assert.notEqual(school(p.pTeamId), school(p.dTeamId));
  for (const p of r.pairs) assert.ok(['t5', 't6', 't7', 't8'].includes(p.pTeamId));
  assert.ok(r.notes.some((n) => n.includes('Swapped')), r.notes.join('\n'));
  // Only two trials change.
  const straight = [['t8', 't1'], ['t7', 't2'], ['t6', 't3'], ['t5', 't4']];
  const same = r.pairs.filter((p, i) => p.pTeamId === straight[i][0] && p.dTeamId === straight[i][1]).length;
  assert.equal(same, 2);
});

check('AMTA Round 3: snake R1 v R2, R4 v R3, coin flip for sides', () => {
  const r1 = scored(1, [['t1', 't5', [4, 4]], ['t2', 't6', [3, 3]], ['t3', 't7', [2, 2]], ['t4', 't8', [1, 1]]]);
  const r2 = scored(2, [['t5', 't2', [-1, -1]], ['t6', 't1', [-1, -1]], ['t7', 't4', [-1, -1]], ['t8', 't3', [-1, -1]]]);
  const r = suggestPairings({ ...amta, teamIds: T(8), round: 3, priorMatches: [...r1.m, ...r2.m], ballots: [...r1.b, ...r2.b], seed: 3 });
  const o = r.order;
  const met = (a: string, b: string) => r.pairs.some((p) => (p.pTeamId === a && p.dTeamId === b) || (p.pTeamId === b && p.dTeamId === a));
  assert.ok(met(o[0], o[1]) && met(o[3], o[2]) && met(o[4], o[5]) && met(o[7], o[6]), `${o} ${JSON.stringify(r.pairs)}`);
  const leftIsP = r.pairs[0].pTeamId === o[0];
  assert.equal(r.pairs[1].pTeamId === o[3], leftIsP);
  assert.ok(r.notes.some((n) => n.startsWith('Coin flip')));
});

check('AMTA Round 3: the side coin the tab room enters decides which column is plaintiff', () => {
  const r1 = scored(1, [['t1', 't5', [4, 4]], ['t2', 't6', [3, 3]], ['t3', 't7', [2, 2]], ['t4', 't8', [1, 1]]]);
  const r2 = scored(2, [['t5', 't2', [-1, -1]], ['t6', 't1', [-1, -1]], ['t7', 't4', [-1, -1]], ['t8', 't3', [-1, -1]]]);
  for (const sideCoin of ['heads', 'tails'] as const)
    for (const seed of [1, 2, 3, 4]) {
      const r = suggestPairings({ ...amta, sideCoin, teamIds: T(8), round: 3, priorMatches: [...r1.m, ...r2.m], ballots: [...r1.b, ...r2.b], seed });
      // Left column is #1, #4, #5, #8.
      assert.equal(r.pairs[0].pTeamId === r.order[0], sideCoin === 'heads');
      assert.equal(r.pairs[1].pTeamId === r.order[3], sideCoin === 'heads');
      assert.ok(r.notes.some((n) => n.startsWith(`Coin flip (entered by the tab room): ${sideCoin}`)));
    }
});

check('AMTA team numbers and coin flips: stored in the rules, used for pairing ties', () => {
  let rules = withTeamNumber({ amtaBids: 6 }, 't1', 1234);
  rules = withTeamNumber(rules, 't2', 1001);
  rules = withTeamNumber(rules, 'bb', 1985);
  rules = withCoin(rules, 'tails');
  rules = withCoin(rules, 'heads', 3);
  const t = { id: 'c', rules, powerStyle: 'amta', pairingMethod: 'power' } as unknown as Tournament;
  assert.equal(teamNumberOf(t, 't1'), 1234);
  assert.equal(teamNumbers(t).size, 3);
  assert.equal(numbered(t, 't2', 'Hillsdale'), '#1001 Hillsdale');
  assert.equal(coinOf(t), 'tails');
  assert.equal(sideCoinOf(t, 3), 'heads');
  assert.equal(sideCoinOf(t, 4), undefined);
  assert.equal(teamNumberOf({ rules: withTeamNumber(rules, 't1', null) }, 't1'), undefined);
  assert.match(teamNumberProblem(new Map([['a', 1001], ['b', 1001]]), (id) => id) ?? '', /both have number 1001/);
  assert.equal(teamNumberProblem(new Map([['a', 1001], ['b', null]]), (id) => id), null);
  const s = pairingSettings(t);
  assert.equal(s.coin, 'tails');
  assert.equal(s.numberOf?.('t1'), 1234);
  assert.ok(s.isByeBuster?.('bb'));
  // Tied after Round 1 (same ballots and PD): tails, so the smaller team number ranks better.
  const r1 = scored(1, [['t1', 't3', [5, 5]], ['t2', 't4', [5, 5]]]);
  const r = suggestPairings({ ...s, teamIds: ['t1', 't2', 't3', 't4'], round: 2, priorMatches: r1.m, ballots: r1.b, seed: 1 });
  assert.ok(r.order.indexOf('t2') < r.order.indexOf('t1'), r.order.join(','));
  const heads = suggestPairings({ ...pairingSettings({ ...t, rules: withCoin(rules, 'heads') }), teamIds: ['t1', 't2', 't3', 't4'], round: 2, priorMatches: r1.m, ballots: r1.b, seed: 1 });
  assert.ok(heads.order.indexOf('t1') < heads.order.indexOf('t2'), heads.order.join(','));
});

check('AMTA: team number 1985 is the Bye-Buster, whatever it is called', () => {
  const r1 = scored(1, [['bb', 't1', [9, 9]], ['t2', 't3', [1, 1]]]);
  const r = suggestPairings({ ...amta, isByeBuster: (id) => id === 'bb', teamIds: ['bb', 't1', 't2', 't3'], round: 2, priorMatches: r1.m, ballots: r1.b, seed: 1, nameOf: (id) => (id === 'bb' ? 'Ithaca College B' : id) });
  assert.equal(r.order[r.order.length - 1], 'bb');
});

check('AMTA placement: head-to-head, then CS, then OCS, then PD', () => {
  // t1 and t2 tie on ballots; t2 beat t1 head-to-head, so t2 places first even with a lower CS.
  const r1 = scored(1, [['t1', 't3', [5, 5]], ['t2', 't4', [5, 5]]]);
  const r2 = scored(2, [['t2', 't1', [3, 3]], ['t4', 't3', [5, 5]]]);
  const r3 = scored(3, [['t1', 't4', [2, 2]], ['t3', 't2', [-1, -1]]]);
  const m = [...r1.m, ...r2.m, ...r3.m];
  const b = [...r1.b, ...r2.b, ...r3.b];
  const placed = amtaPlacement(computeStandings(m, b, 'amta'), m, b, { coin: 'heads' });
  assert.ok(placed.findIndex((s) => s.teamId === 't2') < placed.findIndex((s) => s.teamId === 't1'));
  assert.deepEqual(placed.map((s) => s.rank), [1, 2, 3, 4]);
});

check('AMTA: the Bye-Buster team ranks last for pairing whatever its record', () => {
  const r1 = scored(1, [['bb', 't1', [9, 9]], ['t2', 't3', [1, 1]]]);
  const r = suggestPairings({ ...amta, teamIds: ['bb', 't1', 't2', 't3'], round: 2, priorMatches: r1.m, ballots: r1.b, seed: 1, nameOf: (id) => (id === 'bb' ? 'Bye-Buster' : id) });
  assert.equal(r.order[r.order.length - 1], 'bb');
});

check('AMTA: four rounds over many fields never break a rule and balance sides 2-2', () => {
  let fallbacks = 0;
  let runs = 0;
  for (const n of [8, 10, 12, 16, 24])
    for (let seed = 1; seed <= 40; seed++) {
      const ids = T(n);
      const school = (id: string) => (Number(id.slice(1)) <= 6 ? `S${Math.floor((Number(id.slice(1)) - 1) / 2)}` : id); // three schools bring two teams
      const rnd = mulberry(seed);
      const matches: Match[] = [];
      const ballots: Ballot[] = [];
      let sidesGaveWay = false;
      for (let round = 1; round <= 4; round++) {
        const r = suggestPairings({ ...amta, teamIds: ids, round, priorMatches: matches, ballots, seed: seed * 10 + round, schoolOf: school });
        assert.equal(r.pairs.length, n / 2);
        const met = new Set(matches.map((m) => [m.pTeamId, m.dTeamId].sort().join('|')));
        for (const p of r.pairs) {
          assert.ok(!met.has([p.pTeamId, p.dTeamId].sort().join('|')), `rematch n${n} seed ${seed} r${round}\n${r.notes.join('\n')}`);
          assert.notEqual(school(p.pTeamId), school(p.dTeamId), `same school n${n} seed ${seed} r${round}`);
        }
        if (r.notes.some((x) => x.includes('could not pair'))) {
          sidesGaveWay = true;
          fallbacks++;
        }
        runs++;
        const pr = scored(round, r.pairs.map((p) => [p.pTeamId, p.dTeamId, [Math.round(rnd() * 20 - 10), Math.round(rnd() * 20 - 10)]]));
        matches.push(...pr.m);
        ballots.push(...pr.b);
      }
      if (!sidesGaveWay)
      for (const id of ids) {
        assert.equal(matches.filter((m) => m.pTeamId === id).length, 2, `${id} plays P twice, n${n} seed ${seed}`);
        for (const pair of [[1, 2], [3, 4]]) {
          const sides = pair.map((rd) => (matches.find((m) => m.round === rd && m.pTeamId === id) ? 'p' : 'd'));
          assert.notEqual(sides[0], sides[1], `${id} switches sides in rounds ${pair}`);
        }
      }
    }
  // Sides give way only when no side-held pairing avoids every same-school trial and rematch.
  assert.ok(fallbacks / runs < 0.02, `${fallbacks} of ${runs} rounds fell back`);
  console.log(`    (${fallbacks} of ${runs} rounds had to let sides give way)`);
});
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

console.log(`\n${passed} pairing checks passed`);
