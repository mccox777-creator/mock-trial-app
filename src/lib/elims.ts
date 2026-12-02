// Elimination rounds after the preliminary rounds, and each team's final place.
//
// The top `elimTeams` teams in the prelim standings break, seeded 1..n, into a fixed bracket (1 v 8, 4 v 5, 2 v 7,
// 3 v 6 for eight teams), so the top two seeds can only meet in the final. Elimination rounds are numbered after the
// prelims: with 4 prelims and 8 teams breaking, Round 5 is the quarterfinals, 6 the semifinals, 7 the final.
// A trial is won on ballots. When the ballots split evenly, the organizer decides who advances (winnerTeamId); the
// app never guesses.
import type { Ballot, Match, PastFinish, Tournament } from './types';
import { amtaPlacement, computeStandings, pairingSettings, resultFor, type Standing } from './scoring';

export const ELIM_OPTIONS = [
  { teams: 0, label: 'None', body: 'Final places come straight from the preliminary standings.' },
  { teams: 2, label: 'Final', body: 'The top two teams meet in a final.' },
  { teams: 4, label: 'Semifinals', body: 'The top four break: semifinals, then a final.' },
  { teams: 8, label: 'Quarterfinals', body: 'The top eight break: quarterfinals, semifinals, then a final.' },
  { teams: 16, label: 'Octofinals', body: 'The top sixteen break: octofinals through a final.' },
] as const;

export const elimTeamsOf = (t: Pick<Tournament, 'elimTeams'>) => t.elimTeams ?? 0;
/** How many elimination rounds the format has: 8 teams = 3. */
export const elimRoundCount = (t: Pick<Tournament, 'elimTeams'>) => (elimTeamsOf(t) ? Math.round(Math.log2(elimTeamsOf(t))) : 0);
export const lastRound = (t: Pick<Tournament, 'prelimRounds' | 'elimTeams'>) => t.prelimRounds + elimRoundCount(t);
export const isElimRound = (t: Pick<Tournament, 'prelimRounds'>, round: number) => round > t.prelimRounds;

/** Teams still in when an elimination round starts: 8, 4, 2. */
export const teamsInRound = (t: Pick<Tournament, 'prelimRounds' | 'elimTeams'>, round: number) =>
  elimTeamsOf(t) / 2 ** (round - t.prelimRounds - 1);

const STAGE: Record<number, string> = { 2: 'Final', 4: 'Semifinals', 8: 'Quarterfinals', 16: 'Octofinals' };
const FINISH: Record<number, PastFinish> = { 2: 'finalist', 4: 'semifinalist', 8: 'quarterfinalist', 16: 'octofinalist' };

/** "Round 3", or "Semifinals" for an elimination round. */
export function roundName(t: Pick<Tournament, 'prelimRounds' | 'elimTeams'>, round: number) {
  return isElimRound(t, round) ? STAGE[teamsInRound(t, round)] ?? `Round ${round}` : `Round ${round}`;
}

export const prelimMatches = (t: Pick<Tournament, 'prelimRounds'>, matches: Match[]) => matches.filter((m) => m.round <= t.prelimRounds);

/** Preliminary standings for one competition, with byes credited. */
export function prelimStandings(t: Tournament, matches: Match[], ballots: Ballot[]): Standing[] {
  const settings = pairingSettings(t);
  const played = prelimMatches(t, matches.filter((m) => m.tournamentId === t.id));
  const s = computeStandings(played, ballots, settings.rankBy ?? 'ballots', {
    byes: t.byes,
    ballotsPerRound: t.ballotsPerRound,
  });
  // AMTA: every place is broken with the Tab Manual's full tiebreak list.
  if (settings.rankBy === 'amta') return amtaPlacement(s, played, ballots, settings);
  // Teams level on every tiebreak share a rank; list them in a fixed order so every screen seeds them the same way.
  return s.sort((a, b) => a.rank - b.rank || (a.teamId < b.teamId ? -1 : a.teamId > b.teamId ? 1 : 0));
}

/**
 * Prelim standings of the teams that can still break. A team that withdrew keeps its prelim record but gives up its
 * place in the bracket, so the next team moves up. `eligible` lists the confirmed teams; left out, every team counts.
 */
function breakable(t: Tournament, matches: Match[], ballots: Ballot[], eligible?: string[]): Standing[] {
  const s = prelimStandings(t, matches, ballots);
  if (!eligible) return s;
  const ok = new Set(eligible);
  return s.filter((x) => ok.has(x.teamId));
}

/** Teams level with the last team in, on every tiebreak, but left out of the break. */
export function tiedAtCutoff(t: Tournament, matches: Match[], ballots: Ballot[], eligible?: string[]): string[] {
  const s = breakable(t, matches, ballots, eligible);
  const n = elimTeamsOf(t);
  if (!n || s.length <= n) return [];
  const cut = s[n - 1].rank;
  return s.slice(n).filter((x) => x.rank === cut).map((x) => x.teamId);
}

/** Bracket order of seeds: 8 -> [1, 8, 4, 5, 2, 7, 3, 6]. Neighbours meet first; the top two seeds only in the final. */
export function bracketOrder(n: number): number[] {
  let order = [1];
  while (order.length < n) {
    const size = order.length * 2;
    order = order.flatMap((s) => [s, size + 1 - s]);
  }
  return order;
}

export interface ElimOutcome {
  /** The team that advances, or null while ballots are missing or split without a decision. */
  winner: string | null;
  loser: string | null;
  /** Ballots are in, split evenly with an even point differential, and the organizer hasn't chosen who advances. */
  needsDecision: boolean;
  /** How the winner was decided: most ballots, point differential on split ballots, or the organizer on a dead even trial. */
  by: 'ballots' | 'points' | 'organizer' | null;
}

export function elimOutcome(m: Match, ballots: Ballot[], ballotsPerRound: number): ElimOutcome {
  const r = resultFor(m.id, ballots);
  const win = (team: string, by: ElimOutcome['by']): ElimOutcome => ({ winner: team, loser: team === m.pTeamId ? m.dTeamId : m.pTeamId, needsDecision: false, by });
  // Ballots decide. Split ballots go to the total point differential once every ballot is in.
  // Only a trial even on both is left to the organizer.
  if (r.winner === 'p' || r.winner === 'd') return win(r.winner === 'p' ? m.pTeamId : m.dTeamId, 'ballots');
  const allIn = r.ballotCount >= ballotsPerRound;
  if (r.winner === 'tie' && allIn && r.pointDiff !== 0) return win(r.pointDiff > 0 ? m.pTeamId : m.dTeamId, 'points');
  if (r.winner === 'tie' && allIn && (m.winnerTeamId === m.pTeamId || m.winnerTeamId === m.dTeamId)) return win(m.winnerTeamId, 'organizer');
  return { winner: null, loser: null, needsDecision: r.winner === 'tie' && allIn, by: null };
}

/** Seed of each team that broke, from the prelim standings (1 = top), skipping teams that withdrew. */
export function seeds(t: Tournament, matches: Match[], ballots: Ballot[], eligible?: string[]): Map<string, number> {
  const s = breakable(t, matches, ballots, eligible);
  return new Map(s.slice(0, elimTeamsOf(t)).map((x, i) => [x.teamId, i + 1]));
}

export interface ElimDraw {
  pairs: { pTeamId: string; dTeamId: string }[];
  /** Why the draw can't be made yet, if it can't. */
  blocked: string | null;
  seedOf: Map<string, number>;
}

/**
 * Pairings for an elimination round. The first one comes from the prelim seeds; later ones from the winners of the
 * round before, kept in bracket order. The higher seed is listed as plaintiff/prosecution; the organizer can swap.
 */
export function elimDraw(t: Tournament, round: number, matches: Match[], ballots: Ballot[], eligible?: string[]): ElimDraw {
  const mine = matches.filter((m) => m.tournamentId === t.id);
  const seedOf = seeds(t, mine, ballots, eligible);
  const n = elimTeamsOf(t);
  const order = bracketOrder(n);
  const pos = (team: string) => order.indexOf(seedOf.get(team) ?? 0);
  const pairUp = (teams: string[]) => {
    const pairs: ElimDraw['pairs'] = [];
    for (let i = 0; i + 1 < teams.length; i += 2) {
      const [a, b] = [teams[i], teams[i + 1]].sort((x, y) => (seedOf.get(x) ?? 99) - (seedOf.get(y) ?? 99));
      pairs.push({ pTeamId: a, dTeamId: b });
    }
    return pairs;
  };
  if (round === t.prelimRounds + 1) {
    const prelimsDone = prelimMatches(t, mine).filter((m) => m.round === t.prelimRounds);
    if (prelimsDone.length === 0) return { pairs: [], blocked: `Pair and score Round ${t.prelimRounds} first.`, seedOf };
    if (seedOf.size < n) return { pairs: [], blocked: `Only ${seedOf.size} teams have results, and ${n} need to break.`, seedOf };
    const bySlot = [...seedOf.keys()].sort((a, b) => pos(a) - pos(b));
    return { pairs: pairUp(bySlot), blocked: null, seedOf };
  }
  const prev = mine.filter((m) => m.round === round - 1);
  if (prev.length === 0) return { pairs: [], blocked: `Pair the ${roundName(t, round - 1).toLowerCase()} first.`, seedOf };
  const outcomes = prev.map((m) => ({ m, o: elimOutcome(m, ballots, t.ballotsPerRound) }));
  const open = outcomes.filter((x) => !x.o.winner);
  if (open.length) {
    const tie = open.some((x) => x.o.needsDecision);
    return { pairs: [], blocked: tie ? 'A trial in the round before is tied. Choose who advances on that trial first.' : 'Wait for every ballot from the round before.', seedOf };
  }
  const winners = outcomes.map((x) => x.o.winner!).sort((a, b) => pos(a) - pos(b));
  return { pairs: pairUp(winners), blocked: null, seedOf };
}

export interface FinalPlace {
  teamId: string;
  place: number;
  finish: PastFinish;
}

/**
 * Every team's final place. Without elimination rounds it is the prelim rank. With them: champion 1, runner-up 2,
 * teams out in the same elimination round share a place (both semifinal losers are 3rd), and teams that didn't break
 * follow in prelim order. Teams still in an unfinished bracket share first place.
 */
export function finalPlaces(t: Tournament, matches: Match[], ballots: Ballot[]): FinalPlace[] {
  const mine = matches.filter((m) => m.tournamentId === t.id);
  const prelim = prelimStandings(t, mine, ballots);
  const n = elimTeamsOf(t);
  if (!n || !mine.some((m) => isElimRound(t, m.round))) return prelim.map((s) => ({ teamId: s.teamId, place: s.rank, finish: 'place' }));
  const out = new Map<string, FinalPlace>();
  // The teams actually in the bracket (the organizer may have swapped in a team tied at the cutoff).
  const first = mine.filter((m) => m.round === t.prelimRounds + 1);
  const alive = new Set(first.length ? first.flatMap((m) => [m.pTeamId, m.dTeamId]) : prelim.slice(0, n).map((s) => s.teamId));
  const inBracket = new Set(alive);
  for (let round = t.prelimRounds + 1; round <= lastRound(t); round++) {
    const left = teamsInRound(t, round);
    for (const m of mine.filter((x) => x.round === round)) {
      const o = elimOutcome(m, ballots, t.ballotsPerRound);
      if (!o.winner || !o.loser) continue;
      out.set(o.loser, { teamId: o.loser, place: left === 2 ? 2 : left / 2 + 1, finish: FINISH[left] ?? 'place' });
      alive.delete(o.loser);
      if (left === 2) {
        out.set(o.winner, { teamId: o.winner, place: 1, finish: 'winner' });
        alive.delete(o.winner);
      }
    }
  }
  // Unfinished bracket (a final that never happened): the teams still in share first place.
  for (const id of alive) out.set(id, { teamId: id, place: 1, finish: 'winner' });
  let next = inBracket.size + 1;
  for (const s of prelim.filter((x) => !inBracket.has(x.teamId))) out.set(s.teamId, { teamId: s.teamId, place: next++, finish: 'place' });
  return [...out.values()].sort((a, b) => a.place - b.place || prelim.findIndex((s) => s.teamId === a.teamId) - prelim.findIndex((s) => s.teamId === b.teamId));
}

/** Prelim records (wins, ballots) for one competition, ranked by final place, so elimination results set the order. */
export function placedStandings(t: Tournament, matches: Match[], ballots: Ballot[]): Standing[] {
  const prelim = prelimStandings(t, matches, ballots);
  const places = new Map(finalPlaces(t, matches, ballots).map((p) => [p.teamId, p.place]));
  return prelim.map((s) => ({ ...s, rank: places.get(s.teamId) ?? s.rank })).sort((a, b) => a.rank - b.rank);
}
