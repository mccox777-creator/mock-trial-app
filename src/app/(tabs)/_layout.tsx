import { Tabs, BottomTabBar, type BottomTabBarProps } from 'expo-router/tabs';
import { Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CONTENT_MAX, display, useTheme, useWide } from '../../lib/theme';
import { router } from 'expo-router';
import { HomeButton, Wordmark } from '../../components/NavButtons';
import { CTA } from '../../components/site';
import { useStore } from '../../lib/store';
import { LEVELS, canSwitchCircuit } from '../../lib/types';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Desktop browsers: a black utility bar (circuit, help, sign in) over the navy league-site navigation bar. */
function TopNav({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const c = useTheme();
  const { me, level, setLevel } = useStore();
  const go = (i: number) => {
    const route = state.routes[i];
    const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (state.index !== i && !e.defaultPrevented) navigateToTab(route.key);
  };
  const accountIndex = state.routes.findIndex((r) => r.name === 'account');
  const util = (label: string, onPress: () => void, on?: boolean) => (
    <Pressable key={label} onPress={onPress} accessibilityRole="link" accessibilityState={on === undefined ? undefined : { selected: on }} style={{ paddingHorizontal: 10, height: 32, justifyContent: 'center' }}>
      <Text style={{ color: on ? '#FFFFFF' : '#A3ACBA', fontSize: 12, fontWeight: on ? '800' : '600', letterSpacing: 0.4 }}>{label}</Text>
    </Pressable>
  );
  return (
    <View>
      <View style={{ backgroundColor: '#05070B' }}>
        <View style={{ width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 }}>
          {!canSwitchCircuit(me) && me?.level
            ? util(LEVELS.find((l) => l.id === me.level)!.label, () => {}, true)
            : LEVELS.map((l) => util(l.label, () => setLevel(l.id), l.id === level))}
          <View style={{ flex: 1 }} />
          {util('For directors', () => router.push('/tournament/new'))}
          {util('Help', () => router.push('/support'))}
          {util(me ? me.name : 'Sign in', () => go(accountIndex))}
        </View>
      </View>
      <View style={{ backgroundColor: c.brand, borderBottomWidth: 4, borderBottomColor: c.gold }}>
        <View style={{ width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24, height: 68, gap: 28 }}>
          <Pressable accessibilityRole="link" accessibilityLabel="Mock Trial Central home" onPress={() => go(0)}>
            <Wordmark />
          </Pressable>
          <View style={{ flexDirection: 'row', alignSelf: 'stretch', gap: 2, flex: 1 }}>
            {state.routes.map((route, i) => {
              if (route.name === 'index' || route.name === 'account') return null;
              const on = state.index === i;
              const opts = descriptors[route.key].options;
              const label = typeof opts.title === 'string' ? opts.title : route.name;
              return (
                <Pressable
                  key={route.key}
                  onPress={() => go(i)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  style={(s) => ({
                    justifyContent: 'center',
                    paddingHorizontal: 14,
                    borderBottomWidth: 4,
                    marginBottom: -4,
                    borderBottomColor: on ? c.gold : 'transparent',
                    backgroundColor: (s as { hovered?: boolean }).hovered && !on ? c.brandAlt : 'transparent',
                  })}
                >
                  <Text style={{ color: on ? c.brandInk : c.brandMuted, fontFamily: display.bold, fontWeight: '700', fontSize: 18, letterSpacing: 1, textTransform: 'uppercase' }}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
          <CTA small title="Register a team" onPress={() => go(state.routes.findIndex((r) => r.name === 'competitions'))} />
          <Pressable
            onPress={() => go(accountIndex)}
            accessibilityRole="link"
            accessibilityLabel={me ? 'Your account' : 'Sign in'}
            style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: state.routes[state.index]?.name === 'account' ? c.gold : c.brandAlt, alignItems: 'center', justifyContent: 'center' }}
          >
            {me ? (
              <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 }}>{me.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</Text>
            ) : (
              <Ionicons name="person-outline" size={18} color="#FFFFFF" />
            )}
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const c = useTheme();
  const wide = useWide();
  const icon = (name: IconName) => ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} color={String(color)} size={size} />;
  return (
    <Tabs
      tabBar={(props) => (wide ? <TopNav {...props} /> : <BottomTabBar {...props} />)}
      screenOptions={{
        tabBarPosition: wide ? 'top' : 'bottom',
        headerShown: !wide,
        tabBarActiveTintColor: c.brandInk,
        tabBarInactiveTintColor: c.brandMuted,
        tabBarStyle: { backgroundColor: c.brand, borderTopWidth: 0 },
        tabBarBackground: () => <View style={{ flex: 1, backgroundColor: c.brand, borderTopWidth: 3, borderTopColor: c.gold }} />,
        tabBarLabelStyle: { fontWeight: '700', letterSpacing: 0.3 },
        headerStyle: { backgroundColor: c.brand },
        headerShadowVisible: false,
        headerTintColor: c.brandInk,
        headerTitleStyle: { color: c.brandInk, fontFamily: display.heavy, fontWeight: '800', fontSize: 24, letterSpacing: 0.6, textTransform: 'uppercase' } as object,
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', headerTitle: () => <Wordmark />, tabBarIcon: icon('home-outline') }} />
      <Tabs.Screen name="competitions" options={{ headerRight: () => <HomeButton />, title: 'Competitions', tabBarLabel: wide ? undefined : 'Schedule', tabBarIcon: icon('calendar-outline') }} />
      <Tabs.Screen name="rankings" options={{ headerRight: () => <HomeButton />, title: 'Rankings', tabBarIcon: icon('podium-outline') }} />
      <Tabs.Screen name="cases" options={{ headerRight: () => <HomeButton />, title: 'Case Files', tabBarLabel: wide ? undefined : 'Cases', tabBarIcon: icon('folder-open-outline') }} />
      {/* Phones keep five tabs; news is on the home page and one tap from it. */}
      <Tabs.Screen name="bulletins" options={{ headerRight: () => <HomeButton />, title: 'News', href: wide ? undefined : null, tabBarIcon: icon('megaphone-outline') }} />
      <Tabs.Screen name="account" options={{ headerRight: () => <HomeButton />, title: 'Me', tabBarIcon: icon('person-circle-outline') }} />
    </Tabs>
  );
}
