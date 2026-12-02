// AMTA-style tabulation summary: one row per team with each preliminary round's side, opponent and ballots
// (W/L/T with the point differential on each ballot), then the totals AMTA hosts post: ballots won, CS, OCS and PD.
import type { Ballot, Match, Team, Tournament } from './types';
import { prelimStandings } from './elims';
import { ballotsText, signed } from './format';
import { coinOf, sideCoinOf, teamNumberOf } from './amta';

export interface TabRound {
  round: number;
  side: 'P' | 'D' | 'BYE' | '';
  opponent: string;
  /** One entry per ballot, e.g. "W +7", "L -3", "T 0". */
  ballots: string[];
  won: number;
}

export interface TabRow {
  rank: number;
  /** AMTA team number, when the tab room entered one. */
  number?: number;
  team: string;
  rounds: TabRound[];
  ballots: number;
  record: string;
  cs: number;
  ocs: number;
  pd: number;
}

export function tabSummary(t: Tournament, matches: Match[], ballots: Ballot[], teams: Team[]): TabRow[] {
  const mine = matches.filter((m) => m.tournamentId === t.id && m.round <= t.prelimRounds);
  const nameOf = (id: string) => {
    const name = teams.find((x) => x.id === id)?.name ?? 'Unknown team';
    const n = teamNumberOf(t, id);
    return n ? `${name} (#${n})` : name;
  };
  const standings = prelimStandings(t, mine, ballots);
  return standings.map((s) => {
    const rounds: TabRound[] = [];
    for (let round = 1; round <= t.prelimRounds; round++) {
      const m = mine.find((x) => x.round === round && (x.pTeamId === s.teamId || x.dTeamId === s.teamId));
      if (!m) {
        rounds.push({ round, side: t.byes?.[String(round)] === s.teamId ? 'BYE' : '', opponent: '', ballots: [], won: 0 });
        continue;
      }
      const isP = m.pTeamId === s.teamId;
      const list = ballots.filter((b) => b.matchId === m.id).sort((a, b) => a.enteredAt.localeCompare(b.enteredAt) || a.id.localeCompare(b.id));
      let won = 0;
      const marks = list.map((b) => {
        const diff = isP ? b.pScore - b.dScore : b.dScore - b.pScore;
        won += diff > 0 ? 1 : diff === 0 ? 0.5 : 0;
        return `${diff > 0 ? 'W' : diff < 0 ? 'L' : 'T'} ${signed(diff)}`;
      });
      rounds.push({ round, side: isP ? 'P' : 'D', opponent: nameOf(isP ? m.dTeamId : m.pTeamId), ballots: marks, won });
    }
    const lost = s.ballotsPossible - s.ballots;
    return { rank: s.rank, number: teamNumberOf(t, s.teamId), team: teams.find((x) => x.id === s.teamId)?.name ?? 'Unknown team', rounds, ballots: s.ballots, record: `${ballotsText(s.ballots)}-${ballotsText(lost)}`, cs: s.cs, ocs: s.ocs, pd: s.pointDiff };
  });
}

const cell = (v: string | number) => {
  const x = String(v);
  return /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x;
};

/** The tab summary as CSV, ready for a spreadsheet. */
export function tabSummaryCsv(t: Tournament, rows: TabRow[]): string {
  const head = ['Rank', 'Team #', 'Team'];
  for (let r = 1; r <= t.prelimRounds; r++) head.push(`R${r} Side`, `R${r} Opponent`, `R${r} Ballots`);
  head.push('Ballots won', 'Ballot record', 'CS', 'OCS', 'PD');
  const lines = [head.map(cell).join(',')];
  for (const row of rows) {
    const out: (string | number)[] = [row.rank, row.number ?? '', row.team];
    for (const r of row.rounds) out.push(r.side, r.opponent, r.ballots.join('; '));
    out.push(ballotsText(row.ballots), row.record, ballotsText(row.cs), ballotsText(row.ocs), row.pd);
    lines.push(out.map(cell).join(','));
  }
  // The tab room's coin flips, which AMTA's summary records.
  const coin = coinOf(t);
  if (coin) lines.push('', [cell('Coin flip before Round 1'), cell(`${coin} (${coin === 'heads' ? 'larger' : 'smaller'} team number ranks better in a tie)`)].join(','));
  for (let r = 3; r <= t.prelimRounds; r += 2) {
    const side = sideCoinOf(t, r);
    if (side) lines.push([cell(`Round ${r} side flip`), cell(`${side} (left column is ${side === 'heads' ? 'plaintiff/prosecution' : 'defense'})`)].join(','));
  }
  return lines.join('\n') + '\n';
}
