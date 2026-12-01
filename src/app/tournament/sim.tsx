// The simulator round, on this site. On the web it fills the page in a frame, so the competitor never leaves
// Mock Trial Central and never signs in again. The phone apps open it in the in-app browser.
import { createElement, useEffect, useState } from 'react';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Platform, View } from 'react-native';
import { Body, Button, Card, H2, Loading, Screen } from '../../components/ui';
import { useStore } from '../../lib/store';
import { space, useTheme } from '../../lib/theme';

export default function SimulatorRound() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, backend, me } = useStore();
  const c = useTheme();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [ended, setEnded] = useState(false);
  const t = data?.tournaments.find((x) => x.id === id);

  useEffect(() => {
    if (!id || !me) return;
    let live = true;
    backend
      .simLaunch(id)
      .then(async (u) => {
        if (!live) return;
        if (Platform.OS === 'web') setUrl(u);
        else {
          await WebBrowser.openBrowserAsync(u);
          if (live) router.back();
        }
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [backend, id, me]);

  // The simulator tells this page when the round ends.
  useEffect(() => {
    if (Platform.OS !== 'web' || !url) return;
    const origin = new URL(url).origin;
    const onMsg = (e: MessageEvent) => {
      if (e.origin === origin && e.data?.source === 'trialreps' && e.data?.type === 'trialreps.ended') setEnded(true);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [url]);

  const title = t ? `${t.name}: simulator` : 'Simulator round';
  if (!me)
    return (
      <Screen>
        <Stack.Screen options={{ title }} />
        <Card>
          <H2>Sign in first</H2>
          <Button title="Sign in" onPress={() => router.push('/account')} />
        </Card>
      </Screen>
    );
  if (error)
    return (
      <Screen>
        <Stack.Screen options={{ title }} />
        <Card>
          <H2>The simulator didn't open</H2>
          <Body muted>{error}</Body>
          <Button kind="secondary" title="Back to the competition" onPress={() => router.replace(`/tournament/${id}`)} />
        </Card>
      </Screen>
    );
  if (!url) return <Loading />;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ title }} />
      {ended && (
        <View style={{ padding: space.sm, flexDirection: 'row', justifyContent: 'center' }}>
          <Button small title="Round complete. Back to the competition" onPress={() => router.replace(`/tournament/${id}`)} />
        </View>
      )}
      {createElement('iframe', {
        src: url,
        title: 'Courtroom simulator',
        allow: 'microphone; camera; display-capture; autoplay; fullscreen',
        allowFullScreen: true,
        style: { flex: 1, width: '100%', height: '100%', border: 0 },
      })}
    </View>
  );
}
