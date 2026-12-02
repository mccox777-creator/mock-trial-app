// Simulates whole competitions through the pairing, scoring and elimination code, the way an organizer runs one:
// random field sizes, schools with two teams, byes, split and tied ballots, teams withdrawing, every side rule and
// power style, and elimination brackets to a final. Checks the rules hold after every round.
// Run with: npm run simulate            (or: npm run simulate -- 2000 to run 2,000 competitions)
import assert from 'node:assert/strict';
import { computeStandings, mulberry32, pairingSettings, resultFor, suggestPairings } from '../src/lib/scoring.ts';
import { elimDraw, elimOutcome, finalPlaces, isElimRound, lastRound, prelimStandings, roundName } from '../src/lib/elims.ts';
import type { Ballot, Match, Tournament } from '../src/lib/types.ts';

const RUNS = Number(process.argv[2]) || 600;
const problems = new Map<string, { count: number; example: string }>();
function problem(kind: string, example: string) {
  const p = problems.get(kind);
  if (p) p.count++;
  else problems.set(kind, { count: 1, example });
}

function pick<T>(r: () => number, xs: readonly T[]): T {
  return xs[Math.floor(r() * xs.length)];
}

function simulate(seed: number) {
  const r = mulberry32(seed);
  const nTeams = 4 + Math.floor(r() * 21); // 4..24
  const prelims = 3 + Math.floor(r() * 3); // 3..5
  const elimChoices = [0, 2, 4, 8, 16].filter((n) => n <= nTeams - 1);
  const t = {
    id: `sim${seed}`,
    name: `Sim ${seed}`,
    prelimRounds: prelims,
    ballotsPerRound: pick(r, [1, 2, 3, 3, 3]),
    sideConstraint: pick(r, ['alternate', 'flip_even', 'balanced', 'none'] as const),
    pairingMethod: pick(r, ['power', 'power', 'random'] as const),
    randomRounds: pick(r, [1, 1, 2]),
    powerStyle: pick(r, ['high_high', 'high_low', 'slide', 'amta'] as const),
    bracketed: r() < 0.3,
    avoidSameSchool: r() < 0.85,
    rankBy: pick(r, ['ballots', 'ballots', 'wins'] as const),
    elimTeams: pick(r, elimChoices),
    byes: {} as Record<string, string>,
    resultsPublished: false,
    ballotsReturned: false,
  } as unknown as Tournament;
  const ctx = `seed ${seed}: ${nTeams} teams, ${prelims} prelims, ${t.ballotsPerRound} ballots, ${t.pairingMethod}/${t.powerStyle}${t.bracketed ? '/bracketed' : ''}, sides ${t.sideConstraint}, elims ${t.elimTeams}`;

  // Teams and schools: some schools bring two teams.
  const teams = Array.from({ length: nTeams }, (_, i) => `T${String(i + 1).padStart(2, '0')}`);
  const school = new Map<string, string>();
  let s = 0;
  for (let i = 0; i < teams.length; i++) {
    school.set(teams[i], `S${s}`);
    if (!(r() < 0.3 && i + 1 < teams.length && school.size % 2 === 1)) s++;
  }
  const strength = new Map(teams.map((x) => [x, r()]));
  let active = [...teams];
  const matches: Match[] = [];
  const ballots: Ballot[] = [];
  let id = 0;

  const score = (m: Match, n: number) => {
    for (let j = 0; j < n; j++) {
      const sp = strength.get(m.pTeamId)!;
      const sd = strength.get(m.dTeamId)!;
      let p = Math.round(80 + 20 * sp + (r() - 0.5) * 18);
      let d = Math.round(80 + 20 * sd + (r() - 0.5) * 18);
      if (r() < 0.04) d = p; // a tied ballot
      ballots.push({ id: `b${++id}`, matchId: m.id, judge: `J${j}`, judgeId: null, source: 'paper', sheet: null, pScore: p, dScore: d, enteredBy: '', enteredAt: '' });
    }
  };

  // ---------- Preliminary rounds ----------
  for (let round = 1; round <= prelims; round++) {
    // Now and then a team withdraws before a round (never below 4).
    if (round > 1 && active.length > 4 && r() < 0.08) {
      const out = pick(r, active);
      active = active.filter((x) => x !== out);
    }
    const prior = matches.filter((m) => m.round < round);
    const res = suggestPairings({
      ...pairingSettings(t), teamIds: active, round, priorMatches: prior, ballots, seed: seed * 31 + round,
      schoolOf: (x) => school.get(x), credit: { byes: t.byes, ballotsPerRound: t.ballotsPerRound },
    });
    // Every active team plays once or sits out.
    const seen = res.pairs.flatMap((p) => [p.pTeamId, p.dTeamId]);
    if (new Set(seen).size !== seen.length) problem('a team is paired twice in one round', ctx);
    if (seen.length + (res.bye ? 1 : 0) !== active.length) problem('a team is left out of a round', `${ctx}, round ${round}`);
    if ((active.length % 2 === 1) !== !!res.bye) problem('bye given wrongly', `${ctx}, round ${round}`);
    if (res.bye && Object.values(t.byes!).includes(res.bye) && active.some((x) => x !== res.bye && !Object.values(t.byes!).includes(x)))
      problem('a team gets a second bye while others have had none', `${ctx}, round ${round}`);
    const unexplained = res.notes.filter((n) => n.startsWith('No pairing met every rule'));
    for (const p of res.pairs) {
      const rematch = prior.some((m) => (m.pTeamId === p.pTeamId && m.dTeamId === p.dTeamId) || (m.pTeamId === p.dTeamId && m.dTeamId === p.pTeamId));
      if (rematch && !unexplained.some((n) => n.includes('already met'))) problem('rematch without a note', `${ctx}, round ${round}`);
      if (t.avoidSameSchool && school.get(p.pTeamId) === school.get(p.dTeamId) && !unexplained.some((n) => n.includes('same school')))
        problem('same-school trial without a note', `${ctx}, round ${round}`);
      const amtaFlip = t.powerStyle === 'amta' && t.pairingMethod === 'power' && round % 2 === 0;
      if ((amtaFlip || (t.powerStyle !== 'amta' && t.sideConstraint === 'alternate')) && round > 1) {
        for (const [team, side] of [[p.pTeamId, 'p'], [p.dTeamId, 'd']] as const) {
          const last = [...prior].filter((m) => m.pTeamId === team || m.dTeamId === team).sort((a, b) => b.round - a.round)[0];
          if (last && (last.pTeamId === team ? 'p' : 'd') === side && !unexplained.some((n) => n.includes('due to play')) && !(amtaFlip && (res.bye || Object.keys(t.byes ?? {}).length || res.notes.some((n) => n.includes('could not pair')))))
            problem(amtaFlip ? 'AMTA side switch broken without a note' : 'alternate sides broken without a note', `${ctx}, round ${round}`);
        }
      }
    }
    if (res.bye) t.byes![String(round)] = res.bye;
    res.pairs.forEach((p, i) => {
      const m: Match = { id: `m${++id}`, tournamentId: t.id, round, startsAt: '', courtroom: `C${i}`, pTeamId: p.pTeamId, dTeamId: p.dTeamId, judgeIds: [] };
      matches.push(m);
      // Sometimes one ballot is late, so ranking runs with a partial round, then it arrives.
      score(m, t.ballotsPerRound);
    });

    // Standings stay consistent.
    const st = computeStandings(matches, ballots, t.rankBy, { byes: t.byes, ballotsPerRound: t.ballotsPerRound });
    const won = st.reduce((a, x) => a + x.ballots, 0);
    const possible = st.reduce((a, x) => a + x.ballotsPossible, 0);
    const byeBallots = Object.keys(t.byes!).length * t.ballotsPerRound;
    if (Math.abs(won * 2 - (possible + byeBallots)) > 1e-9) problem('ballots won do not add up', `${ctx}, round ${round}: won ${won}, possible ${possible}`);
    for (const x of st) {
      if (x.wins + x.losses + x.ties !== x.rounds + x.byes) problem('record does not match rounds played', `${ctx}, ${x.teamId}`);
      if (x.rank < 1 || x.rank > st.length) problem('rank out of range', ctx);
    }
    for (let i = 1; i < st.length; i++) if (st[i].rank < st[i - 1].rank) problem('standings not in rank order', ctx);
  }

  // ---------- Elimination rounds ----------
  const n = t.elimTeams ?? 0;
  const ranked = prelimStandings(t, matches, ballots);
  // Sometimes a team that would break withdraws before the elimination rounds; the next team takes its place.
  const gone = n && ranked.filter((x) => active.includes(x.teamId)).length > n && r() < 0.25 ? ranked.filter((x) => active.includes(x.teamId))[Math.floor(r() * n)].teamId : null;
  const canBreak = ranked.filter((x) => active.includes(x.teamId) && x.teamId !== gone).length >= n;
  const eligible = active.filter((x) => x !== gone);
  if (n && canBreak) {
    for (let round = prelims + 1; round <= lastRound(t); round++) {
      const draw = elimDraw(t, round, matches, ballots, eligible);
      if (gone && draw.pairs.some((p) => p.pTeamId === gone || p.dTeamId === gone)) problem('a withdrawn team is in the bracket', ctx);
      if (draw.blocked) {
        problem(`elimination draw blocked: ${draw.blocked}`, `${ctx}, ${roundName(t, round)}`);
        break;
      }
      if (draw.pairs.length * 2 !== n / 2 ** (round - prelims - 1)) problem('wrong number of elimination trials', `${ctx}, ${roundName(t, round)}`);
      if (round === prelims + 1) {
        // Seeds 1 and 2 must be in opposite halves.
        const fieldNow = ranked.filter((x) => eligible.includes(x.teamId));
        const top = fieldNow.slice(0, 2).map((x) => x.teamId);
        const idx = top.map((tm) => draw.pairs.findIndex((p) => p.pTeamId === tm || p.dTeamId === tm));
        if (n > 2 && Math.floor(idx[0] / (draw.pairs.length / 2)) === Math.floor(idx[1] / (draw.pairs.length / 2))) problem('top two seeds in the same half', ctx);
        // Teams that didn't break don't appear.
        const broke = new Set(fieldNow.slice(0, n).map((x) => x.teamId));
        if (draw.pairs.some((p) => !broke.has(p.pTeamId) || !broke.has(p.dTeamId))) problem('a team that did not break is in the bracket', ctx);
      }
      draw.pairs.forEach((p, i) => {
        const m: Match = { id: `m${++id}`, tournamentId: t.id, round, startsAt: '', courtroom: `C${i}`, pTeamId: p.pTeamId, dTeamId: p.dTeamId, judgeIds: [] };
        matches.push(m);
        score(m, t.ballotsPerRound);
        const o = elimOutcome(m, ballots, t.ballotsPerRound);
        if (o.needsDecision) m.winnerTeamId = r() < 0.5 ? m.pTeamId : m.dTeamId; // the organizer picks on a dead-even trial
        const after = elimOutcome(m, ballots, t.ballotsPerRound);
        if (!after.winner) problem('elimination trial left without a winner', ctx);
        const res = resultFor(m.id, ballots);
        if (res.winner === 'p' && after.winner !== m.pTeamId) problem('ballot winner did not advance', ctx);
        if (res.winner === 'tie' && res.pointDiff > 0 && after.winner !== m.pTeamId) problem('split ballots did not go to points', ctx);
      });
    }
  }

  // ---------- Final places ----------
  const places = finalPlaces(t, matches, ballots);
  const ids = places.map((p) => p.teamId);
  if (new Set(ids).size !== ids.length) problem('a team has two final places', ctx);
  const played = new Set([...matches.flatMap((m) => [m.pTeamId, m.dTeamId]), ...Object.values(t.byes ?? {})]);
  if (ids.length !== played.size) problem('final places miss a team', `${ctx}: ${ids.length} placed, ${played.size} played`);
  if (n && canBreak) {
    const firsts = places.filter((p) => p.place === 1);
    if (firsts.length !== 1) problem('not exactly one champion', `${ctx}: ${firsts.length}`);
    const final = matches.filter((m) => m.round === lastRound(t))[0];
    if (final && firsts[0] && elimOutcome(final, ballots, t.ballotsPerRound).winner !== firsts[0].teamId) problem('champion is not the final winner', ctx);
  }
  for (let i = 1; i < places.length; i++) if (places[i].place < places[i - 1].place) problem('final places out of order', ctx);
  if (isElimRound(t, 0)) problem('round 0 counted as elimination', ctx);
}

const FROM = Number(process.argv[3]) || 1;
for (let seed = FROM; seed < FROM + RUNS; seed++) {
  try {
    simulate(seed);
  } catch (e) {
    problem(`crash: ${(e as Error).message.split('\n')[0]}`, `seed ${seed}`);
  }
}

if (problems.size === 0) console.log(`${RUNS} simulated competitions, no problems`);
else {
  console.log(`${RUNS} simulated competitions, ${problems.size} kinds of problem:`);
  for (const [k, v] of problems) console.log(`- ${k} (${v.count}x), e.g. ${v.example}`);
  process.exitCode = 1;
}
assert.ok(true);
