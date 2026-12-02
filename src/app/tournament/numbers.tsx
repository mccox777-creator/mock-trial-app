import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Text, View } from 'react-native';
import { Body, Button, Card, Empty, Field, H2, Label, Loading, Screen, Segmented } from '../../components/ui';
import { useStore } from '../../lib/store';
import { canChange } from '../../lib/judging';
import { todayLocal } from '../../lib/format';
import { BYE_BUSTER_NUMBER, amtaCoin } from '../../lib/scoring';
import type { AppData, CoinFace, Tournament } from '../../lib/types';
import { space, useTheme } from '../../lib/theme';

/**
 * AMTA tab room setup: each team's AMTA number (which breaks coin-flip ties and heads the tab summary) and the
 * tiebreak coin flip, done once before Round 1 ballots come back.
 */
export default function TabSetupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, me } = useStore();
  const t = data?.tournaments.find((x) => x.id === id);
  if (!data) return <Loading />;
  if (!t) return <Screen><Empty title="Competition not found" body="It may have been removed." /></Screen>;
  if (!canChange(t, me, todayLocal())) return <Screen><Empty title="Organizers only" body="Only the organizer can set up the tab room, until the competition locks." /></Screen>;
  // Mounted once the competition has loaded, so the form starts from what's saved.
  return <TabSetup key={t.id} t={t} data={data} />;
}

function TabSetup({ t, data }: { t: Tournament; data: AppData }) {
  const { save } = useStore();
  const c = useTheme();
  const [numbers, setNumbers] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(t.teamNumbers ?? {}).map(([k, v]) => [k, String(v)])));
  const [coin, setCoin] = useState<CoinFace | 'none'>(t.coinFlips?.tiebreak ?? 'none');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const teamIds = data.registrations.filter((r) => r.tournamentId === t.id && r.status === 'approved').map((r) => r.teamId);
  const teams = data.teams.filter((x) => teamIds.includes(x.id)).sort((a, b) => a.name.localeCompare(b.name));

  async function submit() {
    setErr(null);
    const out: Record<string, number> = {};
    for (const team of teams) {
      const raw = (numbers[team.id] ?? '').trim();
      if (!raw) continue;
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1 || n > 9999) return setErr(`${team.name}: a team number is a whole number, like 1122.`);
      const twin = Object.entries(out).find(([, v]) => v === n);
      if (twin) return setErr(`${team.name} and ${teams.find((x) => x.id === twin[0])?.name} both have number ${n}.`);
      out[team.id] = n;
    }
    const coinFlips = { ...(t.coinFlips ?? {}) };
    if (coin === 'none') delete coinFlips.tiebreak;
    else coinFlips.tiebreak = coin;
    setBusy(true);
    try {
      await save('tournaments', { ...t!, teamNumbers: out, coinFlips });
      router.back();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save. Try again.');
      setBusy(false);
    }
  }

  const missing = teams.filter((x) => !(numbers[x.id] ?? '').trim()).length;
  return (
    <Screen>
      <H2>AMTA tab setup</H2>
      <Card>
        <Label>Tiebreak coin flip</Label>
        <Body muted>Flip once, before Round 1 ballots come back. Heads: when ballots, CS and point differential are all tied, the larger team number ranks higher. Tails: the smaller. It isn't flipped again.</Body>
        <Segmented<CoinFace | 'none'>
          value={coin}
          onChange={setCoin}
          options={[{ id: 'heads', label: 'Heads' }, { id: 'tails', label: 'Tails' }, { id: 'none', label: 'Not yet' }]}
        />
        {coin === 'none' && <Body muted>{`Until you enter it, the app uses its own flip (${amtaCoin(t.id)}).`}</Body>}
      </Card>
      <Card>
        <Label>Team numbers</Label>
        <Body muted>{`AMTA's number for each team. Give the Bye-Buster team ${BYE_BUSTER_NUMBER}; it then always ranks last for pairing.`}</Body>
        {teams.length === 0 && <Body>No confirmed teams yet.</Body>}
        {teams.map((team) => (
          <View key={team.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Text style={{ flex: 1, color: c.ink, fontSize: 15 }} numberOfLines={2}>{team.name}</Text>
            <View style={{ width: 110 }}>
              <Field
                label=""
                accessibilityLabel={`${team.name} team number`}
                value={numbers[team.id] ?? ''}
                onChangeText={(v) => setNumbers((x) => ({ ...x, [team.id]: v.replace(/\D/g, '').slice(0, 4) }))}
                keyboardType="number-pad"
                placeholder="1234"
              />
            </View>
          </View>
        ))}
        {missing > 0 && teams.length > 0 && <Body muted>{`${missing} team${missing === 1 ? '' : 's'} without a number. Ties among them fall back to the app's own order.`}</Body>}
      </Card>
      {err && <Body style={{ color: c.bad }}>{err}</Body>}
      <Button title="Save" onPress={submit} disabled={busy} />
    </Screen>
  );
}
