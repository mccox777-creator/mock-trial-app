import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, Card, Field, H1, H2 } from './ui';
import { useStore } from '../lib/store';
import { LEVELS, type Level } from '../lib/types';
import { space, useTheme } from '../lib/theme';

/** True when the account has no real name yet (it would show as the email address). */
export const needsName = (me: { name: string; email: string }) => !me.name.trim() || me.name === me.email || me.name === 'Member';

/**
 * A new account gives its name and picks its circuit once: law school, collegiate or high school. After that it sees and acts
 * only in that circuit (the database enforces it too), and only a site admin can change it.
 */
export function LevelGate({ children }: { children: React.ReactNode }) {
  const { me, backend, refreshUser } = useStore();
  const c = useTheme();
  const [choice, setChoice] = useState<Level | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState('');
  if (!me || (me.level && !needsName(me))) return <>{children}</>;
  const askLevel = !me.level;
  const askName = needsName(me);
  const ready = (!askLevel || !!choice) && (!askName || name.trim().length >= 2);

  async function confirm() {
    if (!ready) return;
    setBusy(true);
    setErr(null);
    try {
      if (askName) await backend.setMyName(name);
      if (askLevel && choice) await backend.setMyLevel(choice);
      await refreshUser();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save. Try again.');
    } finally {
      // If the saved details haven't come back yet, this screen stays up: keep the button usable so it never sits greyed out.
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }}>
        <H1>{askLevel ? 'Welcome to Mock Trial Central' : 'What should we call you?'}</H1>
        {askName && (
          <Field label="Your name" value={name} onChangeText={setName} placeholder="First and last name" autoComplete="name" hint="Shown on chat posts and to organizers instead of your email address." />
        )}
        {askLevel && <H2>Which circuit are you in?</H2>}
        {askLevel && <Body muted>
          Your account is for one circuit. You'll see its competitions, cases and rankings, and register, judge and coach only there. You can't switch later without asking a site admin.
        </Body>}
        {askLevel && LEVELS.map((l) => (
          <Card key={l.id} onPress={() => setChoice(l.id)} style={{ borderWidth: 2, borderColor: choice === l.id ? c.accent : 'transparent' }}>
            <H2>{l.label}</H2>
            {!l.live && <Body muted>Opening soon. Competitions appear as organizers add them.</Body>}
          </Card>
        ))}
        {err && <Body style={{ color: c.bad }}>{err}</Body>}
        <View>
          <Button title={!ready ? (askLevel && !choice ? 'Choose a circuit above' : 'Enter your name') : askLevel ? `Continue with ${LEVELS.find((l) => l.id === choice)!.label}` : 'Continue'} onPress={confirm} disabled={!ready || busy} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
