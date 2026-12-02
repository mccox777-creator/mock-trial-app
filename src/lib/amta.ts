// AMTA tab room facts the organizer enters: each team's AMTA team number, and the coin flips (AMTA Tab Manual).
// They live in the competition's `rules` object (flat keys, public with the competition, saved with it), so they need
// no new tables:
//   amtaNo:<teamId>  the team's number, e.g. 1234
//   amtaCoin         the flip before Round 1 ballots come back: 'heads' (the larger team number wins a pairing tie) or 'tails'
//   amtaCoinR<n>     Round n's side flip, done after impermissibles are fixed: 'heads' (left column is plaintiff) or 'tails'
import type { RuleSet } from './rules';
import type { Tournament } from './types';

export type CoinFace = 'heads' | 'tails';

/** AMTA's Bye-Buster team always carries this number. */
export const BYE_BUSTER_NUMBER = 1985;

const NO = 'amtaNo:';

export function teamNumberOf(t: Pick<Tournament, 'rules'>, teamId: string): number | undefined {
  const v = Number(t.rules?.[NO + teamId]);
  return Number.isInteger(v) && v > 0 ? v : undefined;
}

/** All the team numbers entered for a competition. */
export function teamNumbers(t: Pick<Tournament, 'rules'>): Map<string, number> {
  const out = new Map<string, number>();
  for (const [k, v] of Object.entries(t.rules ?? {})) {
    if (!k.startsWith(NO)) continue;
    const n = Number(v);
    if (Number.isInteger(n) && n > 0) out.set(k.slice(NO.length), n);
  }
  return out;
}

/** The rules object with one team's number set (or cleared with null). */
export function withTeamNumber(rules: RuleSet, teamId: string, n: number | null): RuleSet {
  const { [NO + teamId]: _drop, ...rest } = rules;
  return n ? { ...rest, [NO + teamId]: n } : rest;
}

/** Checks a set of numbers before they're saved: whole numbers from 1 to 99999, no two teams alike. */
export function teamNumberProblem(numbers: Map<string, number | null>, nameOf: (id: string) => string): string | null {
  const seen = new Map<number, string>();
  for (const [id, n] of numbers) {
    if (n === null) continue;
    if (!Number.isInteger(n) || n < 1 || n > 99999) return `${nameOf(id)}: a team number is a whole number up to 99999.`;
    const other = seen.get(n);
    if (other) return `${nameOf(other)} and ${nameOf(id)} both have number ${n}.`;
    seen.set(n, id);
  }
  return null;
}

export function coinOf(t: Pick<Tournament, 'rules'>): CoinFace | undefined {
  const v = t.rules?.amtaCoin;
  return v === 'heads' || v === 'tails' ? v : undefined;
}

export function sideCoinOf(t: Pick<Tournament, 'rules'>, round: number): CoinFace | undefined {
  const v = t.rules?.[`amtaCoinR${round}`];
  return v === 'heads' || v === 'tails' ? v : undefined;
}

/** The rules object with a coin flip set (or cleared). `round` omitted: the competition's tiebreak flip. */
export function withCoin(rules: RuleSet, face: CoinFace | null, round?: number): RuleSet {
  const key = round ? `amtaCoinR${round}` : 'amtaCoin';
  const { [key]: _drop, ...rest } = rules;
  return face ? { ...rest, [key]: face } : rest;
}

/** "#1234 Hillsdale College", or just the name when no number is set. */
export function numbered(t: Pick<Tournament, 'rules'>, teamId: string, name: string): string {
  const n = teamNumberOf(t, teamId);
  return n ? `#${n} ${name}` : name;
}
