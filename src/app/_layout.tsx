import { Stack } from 'expo-router';
import { Text, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { StoreProvider } from '../lib/store';
import { useFonts } from 'expo-font';
import { BarlowCondensed_600SemiBold } from '@expo-google-fonts/barlow-condensed/600SemiBold';
import { BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed/700Bold';
import { BarlowCondensed_800ExtraBold } from '@expo-google-fonts/barlow-condensed/800ExtraBold';
import { display, useTheme, useWide } from '../lib/theme';
import { PrivacyBanner } from '../components/PrivacyBanner';
import { LevelGate } from '../components/LevelGate';
import { VisitTracker } from '../components/VisitTracker';
import { BackButton, HomeButton, SiteHeader } from '../components/NavButtons';

function Nav() {
  const c = useTheme();
  const wide = useWide();
  const { width } = useWindowDimensions();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: c.brand },
        headerTintColor: c.brandInk,
        headerShadowVisible: false,
        headerTitleStyle: { color: c.brandInk, fontFamily: display.bold, fontWeight: '700', fontSize: 21 },
        contentStyle: { backgroundColor: c.bg },
        headerBackButtonDisplayMode: 'minimal',
        // Every page gets Back (one step) and Home, including pages opened straight from a link.
        headerLeft: () => <BackButton />,
        headerRight: () => <HomeButton />,
        // One line, cut off with an ellipsis: a long competition name otherwise ran under Home on small phones.
        headerTitle: ({ children }: { children: string }) => (
          <Text numberOfLines={1} style={{ color: c.brandInk, fontFamily: display.bold, fontWeight: '700', fontSize: 21, maxWidth: Math.max(120, width - 200) }}>
            {children}
          </Text>
        ),
        // Desktop browsers: the full site bar instead of the phone-style header.
        ...(wide ? { header: ({ options }: { options: { title?: string } }) => <SiteHeader title={options.title} /> } : null),
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="tournament/new" options={{ title: 'New competition', presentation: 'modal' }} />
      <Stack.Screen name="tournament/register" options={{ title: 'Sign up', presentation: 'modal' }} />
      <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
      <Stack.Screen name="admin" options={{ title: 'Admin' }} />
      <Stack.Screen name="owner" options={{ title: 'Sign-ups' }} />
      <Stack.Screen name="visitors" options={{ title: 'Visitors' }} />
      <Stack.Screen name="emailed-results" options={{ title: 'Emailed results' }} />
      <Stack.Screen name="tournament/judge" options={{ title: 'Volunteer to judge', presentation: 'modal' }} />
      <Stack.Screen name="tournament/pair" options={{ title: 'Pair a round' }} />
      <Stack.Screen name="tournament/tabroom" options={{ title: 'Tab room', presentation: 'modal' }} />
      <Stack.Screen name="tournament/roster" options={{ title: 'Team roster', presentation: 'modal' }} />
      <Stack.Screen name="tournament/award" options={{ title: 'Give an award', presentation: 'modal' }} />
      <Stack.Screen name="stats/index" options={{ title: 'Awards and stats' }} />
      <Stack.Screen name="stats/person" options={{ title: 'Stats' }} />
      <Stack.Screen name="tournament/[id]" options={{ title: '' }} />
      <Stack.Screen name="team/[id]" options={{ title: 'Team' }} />
      <Stack.Screen name="match/[id]" options={{ title: 'Trial' }} />
      <Stack.Screen name="timer" options={{ title: 'Trial timer' }} />
      <Stack.Screen name="case/[id]" options={{ title: 'Case file' }} />
      <Stack.Screen name="history/[id]" options={{ title: 'Past competition' }} />
      <Stack.Screen name="history/school" options={{ title: 'School record' }} />
      <Stack.Screen name="privacy" options={{ title: 'Privacy' }} />
      <Stack.Screen name="support" options={{ title: 'Help' }} />
      <Stack.Screen name="terms" options={{ title: 'Terms of use' }} />
      <Stack.Screen name="news" options={{ title: 'News' }} />
      <Stack.Screen name="archive" options={{ title: 'Archive' }} />
      <Stack.Screen name="ratings" options={{ title: 'Mock Trial ELO Ratings' }} />
      <Stack.Screen name="case/new" options={{ title: 'Release a case', presentation: 'modal' }} />
      <Stack.Screen name="bulletin/new" options={{ title: 'Post a bulletin', presentation: 'modal' }} />
    </Stack>
  );
}

export default function RootLayout() {
  // Headings use a condensed display face. Pages render right away with the system face and switch when it loads.
  useFonts({ BarlowCondensed_600SemiBold, BarlowCondensed_700Bold, BarlowCondensed_800ExtraBold });
  return (
    <StoreProvider>
      <StatusBar style="light" />
      <PrivacyBanner />
      <VisitTracker />
      <LevelGate>
        <Nav />
      </LevelGate>
    </StoreProvider>
  );
}
