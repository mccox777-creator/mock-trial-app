import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Text, TextInput, View } from 'react-native';
import { Body, Button, Card, Empty, H2, Loading, Screen, Segmented } from '../../components/ui';
import { useStore } from '../../lib/store';
import { canChange } from '../../lib/judging';
import { todayLocal } from '../../lib/format';
import { teamName } from '../../lib/scoring';
import { BYE_BUSTER_NUMBER, coinOf, sideCoinOf, teamNumberOf, teamNumberProblem, withCoin, withTeamNumber, type CoinFace } from '../../lib/amta';
import { radius, space, useTheme } from '../../lib/theme';
import type { AppData, Tournament } from '../../lib/types';

type Face = CoinFace | 'none';

/**
 * The AMTA tab room's own facts: each team's AMTA team number and the coin flips (Tab Manual, "Coin Flip
 * Tiebreaker" and "Pairing Round 3"). Pairing uses them in place of the app's stand-ins, and the tab summary prints them.
 */
export default function TabRoomScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, me } = useStore();
  const t = data?.tournaments.find((x) => x.id === id);
  if (!data) return <Loading />;
  if (!t) return <Screen><Empty title="Competition not found" body="It may have been removed." /></Screen>;
  if (!canChange(t, me, todayLocal())) return <Screen><Empty title="Organizers only" body="Only the organizer can change the tab room settings, until the competition locks." /></Screen>;
  return <TabRoom key={t.id} t={t} data={data} />;
}

function TabRoom({ t, data }: { t: Tournament; data: AppData }) {
  const { save } = useStore();
  const c = useTheme();
  const teamIds = data.registrations.filter((r) => r.tournamentId === t.id && r.status === 'approved').map((r) => r.teamId);
  const [numbers, setNumbers] = useState<Record<string, string>>(() => Object.fromEntries(teamIds.map((tid) => [tid, String(teamNumberOf(t, tid) ?? '')])));
  const [coin, setCoin] = useState<Face>(() => coinOf(t) ?? 'none');
  const [coin3, setCoin3] = useState<Face>(() => sideCoinOf(t, 3) ?? 'none');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const nameOf = (tid: string) => teamName(data.teams, tid);
  // Ordered by the saved numbers, so a row doesn't jump while its number is being typed.
  const [sorted] = useState(() => [...teamIds].sort((a, b) => (teamNumberOf(t, a) ?? 1e9) - (teamNumberOf(t, b) ?? 1e9) || nameOf(a).localeCompare(nameOf(b))));
  const round3Paired = data.matches.some((m) => m.tournamentId === t.id && m.round === 3);

  async function submit() {
    setErr(null);
    const parsed = new Map<string, number | null>();
    for (const tid of teamIds) {
      const raw = (numbers[tid] ?? '').trim();
      parsed.set(tid, raw ? Number(raw) : null);
    }
    const problem = teamNumberProblem(parsed, nameOf);
    if (problem) return setErr(problem);
    let rules = { ...t.rules };
    for (const [tid, n] of parsed) rules = withTeamNumber(rules, tid, n);
    rules = withCoin(rules, coin === 'none' ? null : coin);
    rules = withCoin(rules, coin3 === 'none' ? null : coin3, 3);
    setBusy(true);
    try {
      await save('tournaments', { ...t, rules });
      router.back();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save. Try again.');
      setBusy(false);
    }
  }

  const faces = (none: string) => [
    { id: 'none' as Face, label: none },
    { id: 'heads' as Face, label: 'Heads' },
    { id: 'tails' as Face, label: 'Tails' },
  ];
  const filled = teamIds.filter((tid) => (numbers[tid] ?? '').trim()).length;

  return (
    <Screen>
      <View style={{ gap: space.lg }}>
        <Body muted>The AMTA Tab Manual breaks pairing ties with real team numbers and a real coin flip. Enter them here and the app pairs exactly as a tab room does. Until you do, it uses stand-ins and says so on the pairing screen.</Body>

        <Card>
          <H2>Coin flip before Round 1</H2>
          <Body muted>Flip once, before Round 1 ballots come back. Heads: when ballots, CS and point differential are level, the larger team number ranks better. Tails: the smaller one. It is never flipped again.</Body>
          <Segmented value={coin} onChange={setCoin} options={faces('Not flipped yet')} />
        </Card>

        <Card>
          <H2>Round 3 side flip</H2>
          <Body muted>Flip after the Round 3 pairings and any swaps are settled. Heads: the left column (#1, #4, #5, #8…) takes plaintiff or prosecution. Tails: it takes defense.</Body>
          <Segmented value={coin3} onChange={setCoin3} options={faces('Not flipped yet')} />
          {round3Paired && <Body muted>Round 3 is already posted. A new flip changes the next draw, not the trials already posted.</Body>}
        </Card>

        <Card>
          <H2>Team numbers</H2>
          <Body muted>{`Use the numbers AMTA assigned. The Bye-Buster team is always ${BYE_BUSTER_NUMBER}. ${filled} of ${teamIds.length} teams numbered.`}</Body>
          {teamIds.length === 0 && <Body muted>No confirmed teams yet.</Body>}
          {sorted.map((tid) => (
            <View key={tid} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <TextInput
                value={numbers[tid] ?? ''}
                onChangeText={(v) => setNumbers((n) => ({ ...n, [tid]: v.replace(/\D/g, '').slice(0, 5) }))}
                keyboardType="number-pad"
                placeholder="#"
                placeholderTextColor={c.muted}
                accessibilityLabel={`Team number for ${nameOf(tid)}`}
                style={{ width: 84, borderWidth: 1, borderColor: c.line, borderRadius: radius.md, padding: 10, fontSize: 16, color: c.ink, backgroundColor: c.surface, fontVariant: ['tabular-nums'] }}
              />
              <Text style={{ flex: 1, color: c.ink, fontSize: 15 }} numberOfLines={2}>{nameOf(tid)}</Text>
            </View>
          ))}
        </Card>

        {err && <Body style={{ color: c.bad }}>{err}</Body>}
        <Button title={busy ? 'Saving…' : 'Save'} onPress={submit} disabled={busy} />
      </View>
    </Screen>
  );
}
