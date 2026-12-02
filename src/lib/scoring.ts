import type { Ballot, Match, Team, Tournament } from './types';

export interface MatchResult {
  pBallots: number;
  dBallots: number;
  pointDiff: number; // P total minus D total
  ballotCount: number;
  winner: 'p' | 'd' | 'tie' | null; // on ballots alone; null = no ballots yet
  /** Who won the trial: ballots, then the point differential when the ballots split (Chris, 2026-11-30). 'tie' only when both are even. */
  trialWinner: 'p' | 'd' | 'tie' | null;
}

/** Ballots are won by the side with the higher score; a tied ballot splits 0.5 / 0.5. */
export function resultFor(matchId: string, ballots: Ballot[]): MatchResult {
  const mine = ballots.filter((b) => b.matchId === matchId);
  let p = 0;
  let d = 0;
  let diff = 0;
  for (const b of mine) {
    if (b.pScore > b.dScore) p += 1;
    else if (b.dScore > b.pScore) d += 1;
    else {
      p += 0.5;
      d += 0.5;
    }
    diff += b.pScore - b.dScore;
  }
  const winner = mine.length === 0 ? null : p > d ? 'p' : d > p ? 'd' : 'tie';
  const trialWinner = winner === 'tie' && diff !== 0 ? (diff > 0 ? 'p' : 'd') : winner;
  return { pBallots: p, dBallots: d, pointDiff: diff, ballotCount: mine.length, winner, trialWinner };
}

export interface Standing {
  teamId: string;
  rank: number;
  wins: number;
  losses: number;
  ties: number;
  ballots: number;
  ballotsPossible: number;
  /** Combined strength: sum of opponents' wins (AMTA rules: sum of opponents' ballots won). */
  cs: number;
  /** Opponents' combined strength: the sum of every opponent's CS. Shown on the tab summary. */
  ocs: number;
  pointDiff: number;
  rounds: number;
  pRounds: number;
  dRounds: number;
  /** Byes credited as wins. */
  byes: number;
}

/**
 * Standings ordered by wins, then ballots won, then combined strength,
 * then point differential. Teams with no scored rounds are left out.
 */
export interface ByeCredit {
  /** Which team sat out which round. */
  byes?: Record<string, string>;
  /** Ballots a full trial is worth, credited to a team with a bye. */
  ballotsPerRound?: number;
}

/**
 * How teams are ranked. 'amta' follows the AMTA Tab Manual: ballots won, then combined strength (the ballots won by
 * every opponent), then point differential. After only one round, CS is skipped. Remaining ties share a rank; pairing
 * breaks them with the competition's coin flip (see amtaCoin).
 */
export type RankBy = 'ballots' | 'wins' | 'amta';

export function computeStandings(matches: Match[], ballots: Ballot[], rankBy: RankBy = 'ballots', credit: ByeCredit = {}): Standing[] {
  const table = new Map<string, Standing & { opps: string[] }>();
  const row = (id: string) => {
    let r = table.get(id);
    if (!r) {
      r = { teamId: id, rank: 0, wins: 0, losses: 0, ties: 0, ballots: 0, ballotsPossible: 0, cs: 0, ocs: 0, pointDiff: 0, rounds: 0, pRounds: 0, dRounds: 0, byes: 0, opps: [] };
      table.set(id, r);
    }
    return r;
  };

  for (const m of matches) {
    const res = resultFor(m.id, ballots);
    if (res.winner === null) continue;
    const P = row(m.pTeamId);
    const D = row(m.dTeamId);
    P.ballots += res.pBallots;
    D.ballots += res.dBallots;
    P.ballotsPossible += res.ballotCount;
    D.ballotsPossible += res.ballotCount;
    P.pointDiff += res.pointDiff;
    D.pointDiff -= res.pointDiff;
    P.rounds += 1;
    D.rounds += 1;
    P.pRounds += 1;
    D.dRounds += 1;
    P.opps.push(m.dTeamId);
    D.opps.push(m.pTeamId);
    if (res.trialWinner === 'p') {
      P.wins += 1;
      D.losses += 1;
    } else if (res.trialWinner === 'd') {
      D.wins += 1;
      P.losses += 1;
    } else {
      P.ties += 1;
      D.ties += 1;
    }
  }

  // A bye counts as a win with every ballot, and the team's average point differential from the trials it played,
  // so sitting out never costs a team its place. It adds nothing to combined strength (there is no opponent).
  // Only rounds that have started scoring count, so a bye doesn't jump a team ahead before anyone else has played.
  const scoredRounds = new Set(matches.filter((m) => ballots.some((b) => b.matchId === m.id)).map((m) => m.round));
  const per = credit.ballotsPerRound ?? 0;
  for (const [round, teamId] of Object.entries(credit.byes ?? {})) {
    if (!scoredRounds.has(Number(round)) || !per) continue;
    const r = row(teamId);
    const avg = r.rounds ? Math.round(r.pointDiff / r.rounds) : 0;
    r.wins += 1;
    r.ballots += per;
    r.ballotsPossible += per;
    r.pointDiff += avg;
    r.byes += 1;
  }

  const rows = [...table.values()];
  const amta = rankBy === 'amta';
  for (const r of rows) r.cs = r.opps.reduce((sum, o) => sum + ((amta ? table.get(o)?.ballots : table.get(o)?.wins) ?? 0), 0);
  for (const r of rows) r.ocs = r.opps.reduce((sum, o) => sum + (table.get(o)?.cs ?? 0), 0);
  // AMTA: after Round 1 the order is ballots, then point differential; from Round 2 on, CS comes between them.
  const scored = matches.filter((m) => ballots.some((b) => b.matchId === m.id)).map((m) => m.round);
  const useCs = !amta || new Set(scored).size >= 2;
  // Ranked continuously as ballots arrive: ballots won (or trials won) first, then the other, then combined strength, then point differential.
  rows.sort((a, b) =>
    amta
      ? b.ballots - a.ballots || (useCs ? b.cs - a.cs : 0) || b.pointDiff - a.pointDiff
      : rankBy === 'ballots'
        ? b.ballots - a.ballots || b.wins - a.wins || b.cs - a.cs || b.pointDiff - a.pointDiff
        : b.wins - a.wins || b.ballots - a.ballots || b.cs - a.cs || b.pointDiff - a.pointDiff,
  );

  let prevKey = '';
  rows.forEach((r, i) => {
    const key = amta ? `${r.ballots}|${useCs ? r.cs : ''}|${r.pointDiff}` : `${r.wins}|${r.ballots}|${r.cs}|${r.pointDiff}`;
    r.rank = key === prevKey ? rows[i - 1].rank : i + 1;
    prevKey = key;
  });
  return rows.map(({ opps, ...rest }) => rest);
}

export type PowerStyle = 'high_high' | 'high_low' | 'slide' | 'amta';
export type SideRule = 'alternate' | 'flip_even' | 'balanced' | 'none';

export interface PairingSettings {
  method: 'power' | 'random';
  /** Rounds up to and including this one are drawn at random. */
  randomRounds?: number;
  sideConstraint: SideRule;
  /** high_high: 1 v 2, 3 v 4. high_low: best v worst. slide: top half v bottom half (1 v 5 of 8). */
  powerStyle?: PowerStyle;
  /** Pair inside groups with the same record first, moving one team down when a group is odd. */
  bracketed?: boolean;
  /** Never pair two teams from the same school. */
  avoidSameSchool?: boolean;
  rankBy?: RankBy;
  /** Fixes the competition's coin flip (AMTA tiebreak). Usually the competition id. */
  coinKey?: string;
}

export interface PairingResult {
  pairs: { pTeamId: string; dTeamId: string }[];
  /** The team sitting out, when the number of teams is odd. */
  bye: string | null;
  /** Teams in the order they were seeded for this round. */
  order: string[];
  /** Plain-language reasons for each place the draw moved away from the straight power match. */
  notes: string[];
}

/**
 * Suggest pairings for the next round.
 *
 * The first `randomRounds` rounds are random. Later rounds are power-matched (or random) using the
 * chosen style. Hard rules: no rematches, no two teams from the same school (when on), and each team
 * plays the side it is owed (alternate: every round flips; flip_even: rounds 2, 4, 6 flip from the round
 * before). When a straight match breaks a rule, the team swaps to the nearest-ranked opponent that fits,
 * and a note says why. If no pairing satisfies every rule, side rules give way first, then rematches,
 * then same school, and the notes say so.
 */
export function suggestPairings(
  opts: PairingSettings & {
    teamIds: string[];
    round: number;
    priorMatches: Match[];
    ballots: Ballot[];
    seed?: number;
    schoolOf?: (teamId: string) => string | undefined;
    nameOf?: (teamId: string) => string;
    /** Byes so far, credited in the standings that seed a power-matched round. */
    credit?: ByeCredit;
  },
): PairingResult {
  const { teamIds, round, priorMatches, ballots, method, sideConstraint } = opts;
  const style: PowerStyle = opts.powerStyle ?? 'high_high';
  const avoidSchool = opts.avoidSameSchool ?? true;
  const name = opts.nameOf ?? ((id: string) => id);
  const rand = mulberry32(opts.seed ?? round * 7919);
  const powered = method === 'power' && round > Math.max(1, opts.randomRounds ?? 1);
  const notes: string[] = [];
  if (powered && style === 'amta') {
    const amta = amtaPairings(opts);
    if (amta) return amta;
    notes.push('The AMTA card method could not pair this round within the rules (uneven side stacks after a bye, or no pairing that avoids every same-school trial and rematch with sides held), so the app paired by rank, letting sides give way first.');
  }

  // Seed order: random, or by standings when power-matching.
  let order = shuffle([...teamIds], rand);
  const standings = computeStandings(priorMatches, ballots, opts.rankBy ?? 'ballots', opts.credit);
  if (opts.rankBy === 'amta') coinOrder(standings, opts.coinKey ?? '');
  const pos = new Map(standings.map((s, i) => [s.teamId, i]));
  const wins = new Map(standings.map((s) => [s.teamId, s.wins + s.ties / 2]));
  if (powered) order = order.sort((a, b) => (pos.get(a) ?? 999) - (pos.get(b) ?? 999));
  const rank = (id: string) => order.indexOf(id) + 1;
  const label = (id: string) => (powered ? `${name(id)} (#${rank(id)})` : name(id));

  // History: who met whom, sides played, byes.
  const faced = new Map<string, number>(); // "a|b" -> round
  const lastSide = new Map<string, 'p' | 'd'>();
  const lastRound = new Map<string, number>();
  const pCount = new Map<string, number>();
  const dCount = new Map<string, number>();
  for (const m of [...priorMatches].sort((a, b) => a.round - b.round)) {
    faced.set(`${m.pTeamId}|${m.dTeamId}`, m.round);
    faced.set(`${m.dTeamId}|${m.pTeamId}`, m.round);
    lastSide.set(m.pTeamId, 'p');
    lastSide.set(m.dTeamId, 'd');
    lastRound.set(m.pTeamId, m.round);
    lastRound.set(m.dTeamId, m.round);
    pCount.set(m.pTeamId, (pCount.get(m.pTeamId) ?? 0) + 1);
    dCount.set(m.dTeamId, (dCount.get(m.dTeamId) ?? 0) + 1);
  }
  const hadBye = new Set(Object.values(opts.credit?.byes ?? {}));
  // A bye counts as a round played, so the same team doesn't sit out twice.
  const roundsPlayed = (id: string) => (pCount.get(id) ?? 0) + (dCount.get(id) ?? 0) + (hadBye.has(id) ? 1 : 0);

  /** The side a team is owed this round, or null when either side is fine. */
  const owed = (id: string): 'p' | 'd' | null => {
    const last = lastSide.get(id);
    if (!last || round === 1) return null;
    if (sideConstraint === 'alternate') return last === 'p' ? 'd' : 'p';
    if (sideConstraint === 'flip_even' && round % 2 === 0 && lastRound.get(id) === round - 1) return last === 'p' ? 'd' : 'p';
    return null;
  };

  // Odd field: the lowest seed who hasn't had a bye sits out.
  let bye: string | null = null;
  let pool = [...order];
  if (pool.length % 2 === 1) {
    const maxPlayed = Math.max(0, ...pool.map(roundsPlayed));
    const candidates = [...pool].reverse();
    bye = candidates.find((id) => !hadBye.has(id) && roundsPlayed(id) >= maxPlayed) ?? candidates.find((id) => !hadBye.has(id)) ?? candidates[0];
    pool = pool.filter((id) => id !== bye);
    notes.push(`${name(bye)} has the bye this round.`);
  }

  type Rule = 'side' | 'rematch' | 'school';
  const breaks = (a: string, b: string): Rule[] => {
    const out: Rule[] = [];
    const sa = owed(a);
    const sb = owed(b);
    if (sa && sb && sa === sb) out.push('side');
    if (faced.has(`${a}|${b}`)) out.push('rematch');
    if (avoidSchool && opts.schoolOf) {
      const x = opts.schoolOf(a);
      if (x && x === opts.schoolOf(b)) out.push('school');
    }
    return out;
  };
  const why = (a: string, b: string, r: Rule[]) =>
    r
      .map((x) =>
        x === 'side'
          ? `both are due to play ${owed(a) === 'p' ? 'plaintiff/prosecution' : 'defense'}`
          : x === 'rematch'
            ? `they already met in Round ${faced.get(`${a}|${b}`)}`
            : 'they are from the same school',
      )
      .join(' and ');

  /** Opponents for `a`, best first, given the teams still unpaired (a excluded, in seed order). */
  const preference = (a: string, rest: string[]): string[] => {
    let group = rest;
    if (powered && opts.bracketed) {
      const w = wins.get(a) ?? 0;
      const same = rest.filter((x) => (wins.get(x) ?? 0) === w);
      // An odd team at the bottom of its bracket is pulled down into the next one.
      if (same.length > 0) group = same;
      else {
        const below = rest.filter((x) => (wins.get(x) ?? 0) < w);
        const next = below.length ? Math.max(...below.map((x) => wins.get(x) ?? 0)) : null;
        group = next === null ? rest : rest.filter((x) => (wins.get(x) ?? 0) === next);
      }
    }
    const n = group.length;
    const ideal = !powered || style === 'high_high' || style === 'amta' ? 0 : style === 'high_low' ? n - 1 : Math.floor(n / 2);
    const inGroup = group
      .map((x, i) => ({ x, d: Math.abs(i - ideal), up: i < ideal ? 1 : 0 }))
      .sort((p, q) => p.d - q.d || p.up - q.up)
      .map((p) => p.x);
    const outside = rest.filter((x) => !group.includes(x)).sort((p, q) => Math.abs(rank(p) - rank(a)) - Math.abs(rank(q) - rank(a)));
    return [...inGroup, ...outside];
  };

  // Depth-first search in seed order. Try with every rule, then let rules give way one at a time.
  const levels: Rule[][] = [[], ['side'], ['side', 'rematch'], ['side', 'rematch', 'school']];
  let found: [string, string][] | null = null;
  for (const allowed of levels) {
    let budget = 20000;
    const solve = (rest: string[]): [string, string][] | null => {
      if (rest.length === 0) return [];
      if (--budget < 0) return null;
      const [a, ...others] = rest;
      const prefs = preference(a, others);
      const ranked = allowed.length ? [...prefs].sort((p, q) => breaks(a, p).length - breaks(a, q).length) : prefs;
      for (const b of ranked) {
        if (breaks(a, b).some((r) => !allowed.includes(r))) continue;
        const tail = solve(others.filter((x) => x !== b));
        if (tail) return [[a, b], ...tail];
      }
      return null;
    };
    found = solve(pool);
    if (found) break;
  }
  if (!found) found = [];

  // Explain each place the draw moved away from the straight match.
  if (powered) {
    const rest = [...pool];
    for (const [a, b] of found) {
      const others = rest.filter((x) => x !== a);
      const first = preference(a, others)[0];
      if (first && first !== b) {
        const r = breaks(a, first);
        notes.push(
          r.length
            ? `${label(a)} would have played ${label(first)}, but ${why(a, first, r)}. Paired with ${label(b)} instead.`
            : `${label(a)} plays ${label(b)} instead of ${label(first)} so the rest of the round fits the rules.`,
        );
      }
      rest.splice(rest.indexOf(a), 1);
      rest.splice(rest.indexOf(b), 1);
    }
  }
  for (const [a, b] of found) {
    const r = breaks(a, b);
    if (r.length) notes.push(`No pairing met every rule. ${name(a)} v ${name(b)} goes ahead although ${why(a, b, r)}.`);
  }

  const pairs = found.map(([a, b]) => assignSides(a, b));
  return { pairs, bye, order, notes: [...notes] };

  function assignSides(a: string, b: string) {
    const sa = owed(a);
    const sb = owed(b);
    const as = (p: string, d: string) => ({ pTeamId: p, dTeamId: d });
    if (sa === 'p' || sb === 'd') return sa === 'd' && sb === 'd' ? as(b, a) : as(a, b);
    if (sa === 'd' || sb === 'p') return as(b, a);
    if (sideConstraint !== 'none') {
      const ba = (pCount.get(a) ?? 0) - (dCount.get(a) ?? 0);
      const bb = (pCount.get(b) ?? 0) - (dCount.get(b) ?? 0);
      if (ba !== bb) return ba < bb ? as(a, b) : as(b, a);
    }
    return rand() < 0.5 ? as(a, b) : as(b, a);
  }
}

/**
 * The competition's coin flip, done once (AMTA Tab Manual): heads, the team with the larger team number wins a tie
 * that ballots, CS and point differential leave; tails, the smaller. The app has no team numbers, so each team's
 * number is a stable hash of its id within the competition.
 */
export function amtaCoin(coinKey: string): 'heads' | 'tails' {
  return hash(`coin|${coinKey}`) % 2 === 0 ? 'heads' : 'tails';
}
function teamNumber(coinKey: string, teamId: string) {
  return hash(`${coinKey}|${teamId}`);
}
/** Breaks the remaining ties in an AMTA standings list with the coin flip, in place. */
function coinOrder(rows: Standing[], coinKey: string) {
  const heads = amtaCoin(coinKey) === 'heads';
  rows.sort((a, b) => a.rank - b.rank || (heads ? teamNumber(coinKey, b.teamId) - teamNumber(coinKey, a.teamId) : teamNumber(coinKey, a.teamId) - teamNumber(coinKey, b.teamId)));
}
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * AMTA power-matched rounds (Tab Manual, Regionals and Nationals):
 * - Even rounds (2, 4) are side-constrained. Teams owed plaintiff/prosecution are ranked in one stack, teams owed
 *   defense in another, and the cards are dealt P1 v D1, P2 v D2, and so on.
 * - Odd rounds (3) are not side-constrained. All teams are ranked and dealt in a snake: R1 v R2, R4 v R3, R5 v R6,
 *   R8 v R7. After impermissibles are fixed, one coin flip decides whether the left column is P or D.
 * - Impermissible trials (same school, or a rematch) are fixed by swapping a team with the next-ranked team in its
 *   own column. Of the swaps that fix it, the closest one wins: smallest gap in ballots, then CS, then point
 *   differential, then the smaller sum of ranks. Two cards swap with each other only once a round.
 * Returns null when the stacks can't be dealt (uneven sides after a bye), so the caller falls back.
 */
function amtaPairings(opts: Parameters<typeof suggestPairings>[0]): PairingResult | null {
  const { teamIds, round, priorMatches, ballots } = opts;
  const coinKey = opts.coinKey ?? '';
  const name = opts.nameOf ?? ((id: string) => id);
  const rand = mulberry32(opts.seed ?? round * 7919);
  const standings = computeStandings(priorMatches, ballots, 'amta', opts.credit);
  coinOrder(standings, coinKey);
  const known = new Set(standings.map((s) => s.teamId));
  // Teams with no scored trial yet (late entries) go to the bottom, in coin order.
  const extra = teamIds.filter((id) => !known.has(id)).sort((a, b) => teamNumber(coinKey, b) - teamNumber(coinKey, a));
  const ranked = [...standings.map((s) => s.teamId).filter((id) => teamIds.includes(id)), ...extra];
  const stat = new Map(standings.map((s) => [s.teamId, s]));
  const rank = (id: string) => ranked.indexOf(id) + 1;
  const label = (id: string) => `${name(id)} (#${rank(id)})`;
  const notes: string[] = [];

  const lastSide = new Map<string, 'p' | 'd'>();
  const faced = new Map<string, number>();
  for (const m of [...priorMatches].sort((a, b) => a.round - b.round)) {
    lastSide.set(m.pTeamId, 'p');
    lastSide.set(m.dTeamId, 'd');
    faced.set(`${m.pTeamId}|${m.dTeamId}`, m.round);
    faced.set(`${m.dTeamId}|${m.pTeamId}`, m.round);
  }
  const avoidSchool = opts.avoidSameSchool ?? true;
  const problem = (a: string, b: string): string | null => {
    if (faced.has(`${a}|${b}`)) return `they already met in Round ${faced.get(`${a}|${b}`)}`;
    if (avoidSchool && opts.schoolOf) {
      const x = opts.schoolOf(a);
      if (x && x === opts.schoolOf(b)) return 'they are from the same school';
    }
    return null;
  };

  let pool = [...ranked];
  let bye: string | null = null;
  if (pool.length % 2 === 1) {
    // AMTA fields are even (a bye-buster team fills an odd field). Without one, the lowest-ranked team that hasn't
    // sat out takes the bye.
    const hadBye = new Set(Object.values(opts.credit?.byes ?? {}));
    bye = [...pool].reverse().find((id) => !hadBye.has(id)) ?? pool[pool.length - 1];
    pool = pool.filter((id) => id !== bye);
    notes.push(`${name(bye)} has the bye this round. AMTA fields are even; add a bye-buster team to avoid byes.`);
  }

  const sideConstrained = round % 2 === 0;
  let left: string[];
  let right: string[];
  if (sideConstrained) {
    // Needs Plaintiff: played defense last round. Needs Defense: played plaintiff last round.
    const needP = pool.filter((id) => lastSide.get(id) === 'd');
    const needD = pool.filter((id) => lastSide.get(id) === 'p');
    const free = pool.filter((id) => !lastSide.has(id));
    for (const id of free) (needP.length <= needD.length ? needP : needD).push(id);
    if (needP.length !== needD.length) return null;
    needP.sort((a, b) => rank(a) - rank(b));
    needD.sort((a, b) => rank(a) - rank(b));
    left = needP;
    right = needD;
  } else {
    left = [];
    right = [];
    for (let i = 0; i < pool.length; i += 2) {
      const [hi, lo] = [pool[i], pool[i + 1]];
      // Snake: R1 R2 / R4 R3 / R5 R6 / R8 R7.
      if ((i / 2) % 2 === 0) {
        left.push(hi);
        right.push(lo);
      } else {
        left.push(lo);
        right.push(hi);
      }
    }
  }

  // Resolve impermissibles top to bottom by swapping within a column.
  const swapped = new Set<string>();
  const gap = (a: string, b: string) => {
    const x = stat.get(a);
    const y = stat.get(b);
    return [Math.abs((x?.ballots ?? 0) - (y?.ballots ?? 0)), round >= 3 ? Math.abs((x?.cs ?? 0) - (y?.cs ?? 0)) : 0, Math.abs((x?.pointDiff ?? 0) - (y?.pointDiff ?? 0)), rank(a) + rank(b)];
  };
  const better = (g: number[], h: number[]) => {
    for (let i = 0; i < g.length; i++) if (g[i] !== h[i]) return g[i] < h[i];
    return false;
  };
  let guard = left.length * left.length + 10;
  for (let k = 0; k < left.length && guard > 0; k++) {
    const why = problem(left[k], right[k]);
    if (!why) continue;
    guard--;
    let best: { col: string[]; j: number; g: number[] } | null = null;
    for (const col of [left, right]) {
      for (let j = 0; j < col.length; j++) {
        if (j === k) continue;
        const key = [col[k], col[j]].sort().join('|');
        if (swapped.has(key)) continue;
        const L = [...left];
        const R = [...right];
        const c = col === left ? L : R;
        [c[k], c[j]] = [c[j], c[k]];
        if (problem(L[k], R[k]) || problem(L[j], R[j])) continue;
        const g = gap(col[k], col[j]);
        if (!best || better(g, best.g)) best = { col, j, g };
      }
    }
    if (!best) {
      notes.push(`No swap fixes ${label(left[k])} v ${label(right[k])} (${why}). Change it by hand if your rules call for it.`);
      continue;
    }
    const { col, j } = best;
    const moved = col[k];
    notes.push(`${label(left[k])} v ${label(right[k])} is not allowed because ${why}. Swapped ${label(moved)} with ${label(col[j])}.`);
    swapped.add([col[k], col[j]].sort().join('|'));
    [col[k], col[j]] = [col[j], col[k]];
    k = Math.min(k, j) - 1; // re-check from the higher of the two changed trials
  }

  // Single swaps can run out in a small or crowded field. Then re-deal the round by nearest rank, keeping the columns
  // (and so the sides) and every rule, and say so.
  if (left.some((a, i) => problem(a, right[i]))) {
    let budget = 50000;
    const deal = (L: string[], R: string[]): [string, string][] | null => {
      if (L.length === 0) return [];
      if (--budget < 0) return null;
      const [a, ...restL] = L;
      const i = left.length - L.length;
      const options = sideConstrained ? R.map((b) => ({ b, d: Math.abs(right.indexOf(b) - i) })) : [...restL, ...R].map((b) => ({ b, d: Math.abs(rank(b) - rank(a)) }));
      for (const { b } of options.sort((x, y) => x.d - y.d)) {
        if (problem(a, b)) continue;
        const tail = sideConstrained ? deal(restL, R.filter((x) => x !== b)) : dealOpen([...restL, ...R].filter((x) => x !== b));
        if (tail) return [[a, b], ...tail];
      }
      return null;
    };
    const dealOpen = (rest: string[]): [string, string][] | null => {
      if (rest.length === 0) return [];
      if (--budget < 0) return null;
      const sorted = [...rest].sort((x, y) => rank(x) - rank(y));
      const [a, ...others] = sorted;
      for (const b of others.sort((x, y) => Math.abs(rank(x) - rank(a)) - Math.abs(rank(y) - rank(a)))) {
        if (problem(a, b)) continue;
        const tail = dealOpen(others.filter((x) => x !== b));
        if (tail) return [[a, b], ...tail];
      }
      return null;
    };
    const redealt = sideConstrained ? deal(left, right) : dealOpen([...left, ...right]);
    if (redealt) {
      left = redealt.map(([a]) => a);
      right = redealt.map(([, b]) => b);
      for (let i = notes.length - 1; i >= 0; i--) if (notes[i].startsWith('No swap fixes')) notes.splice(i, 1);
      notes.push('No single swap fixed every trial, so the round was re-dealt by nearest rank with the same sides and rules.');
    } else return null;
  }

  let pairs: { pTeamId: string; dTeamId: string }[];
  if (sideConstrained) {
    pairs = left.map((p, i) => ({ pTeamId: p, dTeamId: right[i] }));
  } else {
    const heads = rand() < 0.5;
    notes.push(`Coin flip: ${heads ? 'heads' : 'tails'}. The left-column teams (#1, #4, #5, #8…) take ${heads ? 'plaintiff/prosecution' : 'defense'}.`);
    pairs = left.map((a, i) => (heads ? { pTeamId: a, dTeamId: right[i] } : { pTeamId: right[i], dTeamId: a }));
  }
  return { pairs, bye, order: ranked, notes };
}

function shuffle<T>(xs: T[], rand: () => number): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

/** A competition's pairing settings, with defaults for older rows. */
export function pairingSettings(t: Tournament): PairingSettings {
  if (t.powerStyle === 'amta' && t.pairingMethod === 'power')
    return { method: 'power', randomRounds: 1, sideConstraint: 'flip_even', powerStyle: 'amta', bracketed: false, avoidSameSchool: true, rankBy: 'amta', coinKey: t.id };
  return {
    method: t.pairingMethod,
    randomRounds: t.randomRounds,
    sideConstraint: t.sideConstraint,
    powerStyle: t.powerStyle ?? 'high_high',
    bracketed: t.bracketed ?? false,
    avoidSameSchool: t.avoidSameSchool ?? true,
    rankBy: t.rankBy ?? 'ballots',
  };
}

export const POWER_STYLES = [
  { id: 'high_high', label: 'High v high', body: 'Best record plays the next best: 1 v 2, 3 v 4.' },
  { id: 'high_low', label: 'High v low', body: 'Best record plays the worst: 1 v 8, 2 v 7.' },
  { id: 'slide', label: 'Slide', body: 'Top half plays bottom half: with 8 teams, 1 v 5, 2 v 6.' },
  {
    id: 'amta',
    label: 'AMTA',
    body: 'AMTA Tab Manual rules. Round 1 is a random draw. Rounds 2 and 4 switch sides and pair the best team owed plaintiff with the best team owed defense. Round 3 pairs 1 v 2, 4 v 3, 5 v 6 with a coin flip for sides. Ranked by ballots, then combined strength (opponents\' ballots), then point differential. Same-school trials and rematches are fixed with the closest swap.',
  },
] as const;

export const SIDE_RULES = [
  { id: 'alternate', label: 'Every round', body: 'Teams switch sides every round, so two teams that both played defense last round cannot meet.' },
  { id: 'flip_even', label: 'Every other', body: 'Rounds 2 and 4 switch from the round before. Rounds 1 and 3 are open, and sides even out after every two rounds.' },
  { id: 'balanced', label: 'Balanced', body: 'No forced switch. The app evens out each team\'s sides over the event.' },
  { id: 'none', label: 'Any', body: 'Sides are drawn at random.' },
] as const;

/** One line describing how a competition pairs rounds. */
export function describePairing(t: Tournament): string {
  const s = pairingSettings(t);
  if (s.powerStyle === 'amta') return 'AMTA Tab Manual: Round 1 drawn at random, then power-matched by ballots, CS and point differential · sides switch in Rounds 2 and 4, coin flip in Round 3 · no rematches · no same-school trials';
  const first = s.randomRounds === 1 ? 'Round 1' : `Rounds 1–${s.randomRounds}`;
  const how =
    s.method === 'power'
      ? `power-matched ${POWER_STYLES.find((x) => x.id === s.powerStyle)!.label.toLowerCase()}${s.bracketed ? ' within records' : ''}`
      : 'random';
  const sides =
    s.sideConstraint === 'alternate' ? 'sides switch every round' : s.sideConstraint === 'flip_even' ? 'sides switch every other round' : s.sideConstraint === 'balanced' ? 'sides balanced overall' : 'sides drawn at random';
  return `${first} drawn at random, then ${how} · ${sides} · no rematches${s.avoidSameSchool ? ' · no same-school trials' : ''}`;
}

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function teamName(teams: Team[], id: string) {
  return teams.find((t) => t.id === id)?.name ?? 'Unknown team';
}
