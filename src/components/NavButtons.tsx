import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CONTENT_MAX, display, useTheme } from '../lib/theme';

/** Go home: close every open page and show the Schedule tab. Works even when the page was opened from a link. */
export function goHome() {
  if (router.canDismiss()) router.dismissAll();
  router.navigate('/');
}

/** "Back" at the top left of every page. With nothing to go back to (a page opened from a link), it goes home. */
export function BackButton() {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back"
      hitSlop={10}
      onPress={() => (router.canGoBack() ? router.back() : goHome())}
      style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 12, paddingLeft: 4 }}
    >
      <Ionicons name="chevron-back" size={22} color={c.brandInk} />
      <Text style={{ color: c.brandInk, fontSize: 16, fontWeight: '600' }}>Back</Text>
    </Pressable>
  );
}

/** "Home" at the top right of every page. */
export function HomeButton() {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Home"
      hitSlop={10}
      onPress={goHome}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12 }}
    >
      <Ionicons name="home-outline" size={20} color={c.brandInk} />
      <Text style={{ color: c.brandInk, fontSize: 16, fontWeight: '600' }}>Home</Text>
    </Pressable>
  );
}

/** The app's wordmark: a gold monogram badge and the name in the display face. */
export function Wordmark({ size = 22 }: { size?: number }) {
  const c = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }} accessibilityRole="header" accessibilityLabel="Mock Trial Central">
      <View style={{ height: size + 8, paddingHorizontal: 5, borderRadius: 4, backgroundColor: '#000000', borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#FFFFFF', fontFamily: display.heavy, fontWeight: '800', fontSize: size - 3, letterSpacing: 0.5 }}>MTC</Text>
      </View>
      <Text style={{ color: c.brandInk, fontFamily: display.heavy, fontWeight: '800', fontSize: size, letterSpacing: 0.8, textTransform: 'uppercase' }}>
        Mock Trial <Text style={{ color: c.gold }}>Central</Text>
      </Text>
    </View>
  );
}

/** Desktop browsers: the page header is the site bar (wordmark, Back, page name, Home) in the same centered column as the page. */
export function SiteHeader({ title }: { title?: string }) {
  const c = useTheme();
  return (
    <View style={{ backgroundColor: c.brand, borderBottomWidth: 4, borderBottomColor: c.gold }}>
      <View style={{ width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', height: 64, paddingHorizontal: 16, gap: 16 }}>
        <BackButton />
        <Pressable accessibilityRole="link" onPress={goHome}>
          <Wordmark />
        </Pressable>
        <Text numberOfLines={1} style={{ flex: 1, color: c.brandMuted, fontFamily: display.bold, fontWeight: '700', fontSize: 20, letterSpacing: 0.6, textTransform: 'uppercase', borderLeftWidth: 1, borderLeftColor: c.brandAlt, paddingLeft: 16 }}>
          {title ?? ''}
        </Text>
        <HomeButton />
      </View>
    </View>
  );
}
