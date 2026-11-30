import { router } from 'expo-router';
import { Body, Card, Label, Pill, Row, SideTag } from './ui';
import { useStore } from '../lib/store';
import { teamName } from '../lib/scoring';
import { roundName } from '../lib/elims';
import { fmtDateTime, todayLocal } from '../lib/format';
import { space } from '../lib/theme';
import type { AppData } from '../lib/types';

/**
 * The trials this person is in: the ones they judge, and their teams' trials. Shown first on the Schedule, so on the
 * day a judge or competitor sees their courtroom and time without digging into the competition.
 */
export function MyTrials({ d }: { d: AppData }) {
  const { me } = useStore();
  if (!me) return null;
  const today = todayLocal();
  const live = new Map(d.tournaments.filter((t) => t.endDate >= today && !t.finalizedAt).map((t) => [t.id, t]));
  const mine = d.matches
    .filter((m) => live.has(m.tournamentId) && (m.judgeIds.includes(me.id) || me.teamIds.includes(m.pTeamId) || me.teamIds.includes(m.dTeamId)))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.round - b.round);
  if (mine.length === 0) return null;
  return (
    <>
      <Label style={{ marginTop: space.sm }}>Your trials</Label>
      {mine.slice(0, 6).map((m) => {
        const t = live.get(m.tournamentId)!;
        const judging = m.judgeIds.includes(me.id);
        const scored = d.ballots.some((b) => b.matchId === m.id && b.judgeId === me.id);
        const side: 'p' | 'd' = me.teamIds.includes(m.pTeamId) ? 'p' : 'd';
        const opp = side === 'p' ? m.dTeamId : m.pTeamId;
        const kind = d.cases.find((c) => c.id === t.caseId)?.kind;
        return (
          <Card key={m.id} onPress={() => router.push(`/match/${m.id}`)}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Body style={{ fontWeight: '700' }}>{`${roundName(t, m.round)} · ${m.courtroom}`}</Body>
              {judging ? <Pill text={scored ? 'Ballot in' : 'You judge'} tone={scored ? 'good' : 'accent'} /> : <SideTag side={side} kind={kind} />}
            </Row>
            <Body muted>{`${t.name}${m.startsAt ? ` · ${fmtDateTime(m.startsAt)}` : ''}`}</Body>
            <Body>{judging ? `${teamName(d.teams, m.pTeamId)} v ${teamName(d.teams, m.dTeamId)}` : `v ${teamName(d.teams, opp)}`}</Body>
          </Card>
        );
      })}
    </>
  );
}
