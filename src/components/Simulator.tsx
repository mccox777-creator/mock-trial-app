// The simulator round (Trial Reps) on a competition's page. Competitors on confirmed teams press Start and
// the round opens on this site (tournament/sim), already signed in. Organizers see each round's scores here;
// competitors never do. Only the site owner links a competition to a simulator competition.
import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { Body, Button, Card, Field, H2, Label, Mono } from './ui';
import { useStore } from '../lib/store';
import { fmtDateTime } from '../lib/format';
import { space } from '../lib/theme';
import type { SimResult, Tournament } from '../lib/types';

export function SimulatorCard({ t, organizer, eligible }: { t: Tournament; organizer: boolean; eligible: boolean }) {
  const { me } = useStore();
  if (!t.simCode && !me?.isOwner) return null;
  return (
    <>
      {t.simCode && (eligible || organizer) && (
        <Card>
          <H2>Simulator round</H2>
          <Body muted>
            Your round in the courtroom simulator opens right here. Use a computer with a microphone, in a quiet room. You get one run, and the
            judges review it after the competition.
          </Body>
          <Button title="Start your simulator round" onPress={() => router.push(`/tournament/sim?id=${t.id}`)} />
        </Card>
      )}
      {(organizer || me?.isOwner) && t.simCode && <SimResultsCard t={t} />}
      {me?.isOwner && <SimCodeCard t={t} />}
    </>
  );
}

function SimCodeCard({ t }: { t: Tournament }) {
  const { save } = useStore();
  const [code, setCode] = useState(t.simCode ?? '');
  const [busy, setBusy] = useState(false);
  const changed = code.trim().toUpperCase() !== (t.simCode ?? '');
  return (
    <Card>
      <Label>Site owner: simulator link</Label>
      <Field
        label="Simulator competition code"
        hint="The code from the simulator's Competitions page. Leave empty for no simulator round."
        value={code}
        autoCapitalize="characters"
        onChangeText={setCode}
      />
      <Button
        small
        kind="secondary"
        title={busy ? 'Saving…' : 'Save code'}
        disabled={!changed || busy}
        onPress={async () => {
          setBusy(true);
          try {
            await save('tournaments', { ...t, simCode: code.trim().toUpperCase() || null });
          } finally {
            setBusy(false);
          }
        }}
      />
    </Card>
  );
}

function SimResultsCard({ t }: { t: Tournament }) {
  const { backend } = useStore();
  const [rows, setRows] = useState<SimResult[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    backend
      .simResults(t.id)
      .then((r) => live && setRows(r))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [backend, t.id]);
  return (
    <Card>
      <H2>Simulator results</H2>
      <Body muted>Only organizers see these. Scores run 1 to 7, and 1 is best.</Body>
      {error ? <Body muted>{error}</Body> : null}
      {rows === null && !error ? <Body muted>Loading…</Body> : null}
      {rows && rows.length === 0 ? <Body muted>No rounds yet.</Body> : null}
      {rows?.map((r) => (
        <View key={r.session} style={{ gap: 2, paddingVertical: space.xs }}>
          <Body>{r.who || 'Competitor'}</Body>
          <Mono muted>
            {r.score == null ? 'Not graded yet' : `Score ${r.score.toFixed(1)}`} · {r.graded} part{r.graded === 1 ? '' : 's'} graded ·{' '}
            {r.status || 'in progress'} · {fmtDateTime(r.receivedAt)}
          </Mono>
        </View>
      ))}
    </Card>
  );
}
