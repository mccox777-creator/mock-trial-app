import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Pill, SideTag } from './ui';
import { CTA, Crest } from './site';
import { useStore } from '../lib/store';
import { teamName } from '../lib/scoring';
import { roundName } from '../lib/elims';
import { fmtDateTime, fmtTime, nowLocal, todayLocal } from '../lib/format';
import { display, radius, shadow, space, useTheme, useWide } from '../lib/theme';
import type { AppData } from '../lib/types';

/** "In 42 min", "Today 1:00 PM", or the date, for a trial's start. */
function whenText(startsAt: string) {
  if (!startsAt) return 'Time TBA';
  const mins = Math.round((Date.parse(startsAt) - Date.parse(nowLocal())) / 60000);
  if (mins > 0 && mins < 120) return `In ${mins} min`;
  if (mins <= 0 && mins > -180) return 'In session';
  if (startsAt.startsWith(todayLocal())) return `Today ${fmtTime(startsAt)}`;
  return fmtDateTime(startsAt);
}

/**
 * The trials this person is in: the ones they judge, and their teams' trials. Shown first on the home page, so on the
 * day a judge or competitor sees their courtroom and time without digging into the competition. The next one is a
 * big navy card; the rest are a short list.
 */
export function MyTrials({ d }: { d: AppData }) {
  const c = useTheme();
  const wide = useWide();
  const { me } = useStore();
  if (!me) return null;
  const today = todayLocal();
  const live = new Map(d.tournaments.filter((t) => t.endDate >= today && !t.finalizedAt && !t.archivedAt).map((t) => [t.id, t]));
  const mine = d.matches
    .filter((m) => live.has(m.tournamentId) && (m.judgeIds.includes(me.id) || me.teamIds.includes(m.pTeamId) || me.teamIds.includes(m.dTeamId)))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.round - b.round);
  if (mine.length === 0) return null;
  // The next trial: the first one this person hasn't finished (a judge's ballot not in, or not over yet).
  const now = nowLocal();
  const next =
    mine.find((m) => (m.judgeIds.includes(me.id) ? !d.ballots.some((b) => b.matchId === m.id && b.judgeId === me.id) : !m.startsAt || m.startsAt >= now.slice(0, 13))) ?? mine[mine.length - 1];
  const rest = mine.filter((m) => m.id !== next.id).slice(0, 5);

  const t = live.get(next.tournamentId)!;
  const judging = next.judgeIds.includes(me.id);
  const kind = d.cases.find((x) => x.id === t.caseId)?.kind;
  const sideLabel = (s: 'p' | 'd') => (s === 'd' ? 'Defense' : kind === 'criminal' ? 'Prosecution' : 'Plaintiff');
  const team = (id: string, s: 'p' | 'd') => {
    const name = teamName(d.teams, id);
    const yours = me.teamIds.includes(id);
    return (
      <View style={{ flex: 1, alignItems: 'center', gap: 6, minWidth: 0 }}>
        <Crest name={name} size={44} ring={yours} />
        <Text numberOfLines={2} style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 14, textAlign: 'center' }}>{name}</Text>
        <View style={{ backgroundColor: s === 'p' ? c.plaintiff : c.defense, borderRadius: 3, paddingHorizontal: 6, paddingVertical: 2 }}>
          <Text style={{ color: s === 'p' ? c.plaintiffInk : c.defenseInk, fontSize: 10, fontWeight: '800', letterSpacing: 0.6 }}>{sideLabel(s).toUpperCase()}</Text>
        </View>
      </View>
    );
  };

  return (
    <View style={{ gap: space.md, flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'flex-start' : 'stretch' }}>
      <View style={{ flex: wide ? 1 : undefined, backgroundColor: c.brand, borderRadius: radius.lg, overflow: 'hidden', ...shadow }}>
        <View style={{ padding: space.lg, gap: space.md }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm }}>
            <Text style={{ color: c.gold, fontSize: 11, fontWeight: '800', letterSpacing: 1.6, textTransform: 'uppercase' }}>{judging ? 'You judge next' : 'Your next trial'}</Text>
            <View style={{ backgroundColor: c.good, borderRadius: 3, paddingHorizontal: 7, paddingVertical: 4 }}>
              <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' }}>{whenText(next.startsAt)}</Text>
            </View>
          </View>
          <View style={{ gap: 2 }}>
            <Text style={{ color: '#FFFFFF', fontFamily: display.heavy, fontWeight: '800', fontSize: 34, lineHeight: 34, textTransform: 'uppercase' }}>{`${roundName(t, next.round)} · ${next.courtroom}`}</Text>
            <Text numberOfLines={1} style={{ color: c.brandMuted, fontSize: 14 }}>{t.name}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.brandAlt, borderRadius: radius.md, padding: space.md }}>
            {team(next.pTeamId, 'p')}
            <Text style={{ color: c.brandMuted, fontFamily: display.heavy, fontWeight: '800', fontSize: 20 }}>VS</Text>
            {team(next.dTeamId, 'd')}
          </View>
          {next.startsAt ? <Text style={{ color: '#C9D3E3', fontSize: 14 }}>{`${fmtDateTime(next.startsAt)}${t.venue ? ` · ${t.venue}` : ''}`}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <CTA small title={judging ? 'Open ballot' : 'Open trial'} onPress={() => router.push(`/match/${next.id}`)} />
            </View>
            <View style={{ flex: 1 }}>
              <CTA small kind="outline" title="Trial timer" onPress={() => router.push('/timer')} />
            </View>
          </View>
        </View>
        <View style={{ height: 4, backgroundColor: c.gold }} />
      </View>

      {rest.length > 0 && (
        <View style={{ flex: wide ? 1 : undefined, backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, overflow: 'hidden', ...shadow }}>
          <Text style={{ paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: 6, color: '#8A6D10', fontSize: 11, fontWeight: '800', letterSpacing: 1.6, textTransform: 'uppercase' }}>Your other trials</Text>
          {rest.map((m) => {
            const tt = live.get(m.tournamentId)!;
            const j = m.judgeIds.includes(me.id);
            const scored = d.ballots.some((b) => b.matchId === m.id && b.judgeId === me.id);
            const side: 'p' | 'd' = me.teamIds.includes(m.pTeamId) ? 'p' : 'd';
            const k = d.cases.find((x) => x.id === tt.caseId)?.kind;
            return (
              <Pressable key={m.id} onPress={() => router.push(`/match/${m.id}`)} accessibilityRole="link" style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 11, borderTopWidth: 1, borderTopColor: c.line }}>
                <Text style={{ width: 34, color: c.ink, fontFamily: display.heavy, fontWeight: '800', fontSize: 18 }}>{m.round <= tt.prelimRounds ? `R${m.round}` : 'EL'}</Text>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ color: c.ink, fontWeight: '700', fontSize: 14 }}>{j ? `${teamName(d.teams, m.pTeamId)} v ${teamName(d.teams, m.dTeamId)}` : `v ${teamName(d.teams, side === 'p' ? m.dTeamId : m.pTeamId)}`}</Text>
                  <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12 }}>{`${m.startsAt ? fmtDateTime(m.startsAt) : 'Time TBA'} · ${m.courtroom}`}</Text>
                </View>
                {j ? <Pill text={scored ? 'Ballot in' : 'You judge'} tone={scored ? 'good' : 'accent'} /> : <SideTag side={side} kind={k} />}
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}
