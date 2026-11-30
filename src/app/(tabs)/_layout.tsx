import { Tabs, BottomTabBar, type BottomTabBarProps } from 'expo-router/tabs';
import { Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CONTENT_MAX, display, useTheme, useWide } from '../../lib/theme';
import { HomeButton, Wordmark } from '../../components/NavButtons';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Desktop browsers: a league-site navigation bar across the top, with the wordmark and the sections. */
function TopNav({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const c = useTheme();
  return (
    <View style={{ backgroundColor: c.brand, borderBottomWidth: 4, borderBottomColor: c.gold }}>
      <View style={{ width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24, height: 64, gap: 32 }}>
        <Pressable accessibilityRole="link" accessibilityLabel="Mock Trial Central home" onPress={() => navigateToTab(state.routes[0].key)}>
          <Wordmark />
        </Pressable>
        <View style={{ flexDirection: 'row', alignSelf: 'stretch', gap: 4, flex: 1, justifyContent: 'flex-end' }}>
          {state.routes.map((route, i) => {
            const on = state.index === i;
            const opts = descriptors[route.key].options;
            const label = typeof opts.title === 'string' ? opts.title : route.name;
            const go = () => {
              const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!on && !e.defaultPrevented) navigateToTab(route.key);
            };
            return (
              <Pressable
                key={route.key}
                onPress={go}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                style={(s) => ({
                  justifyContent: 'center',
                  paddingHorizontal: 14,
                  borderBottomWidth: 4,
                  marginBottom: -4,
                  borderBottomColor: on ? c.brandInk : 'transparent',
                  backgroundColor: (s as { hovered?: boolean }).hovered && !on ? c.brandAlt : 'transparent',
                })}
              >
                <Text style={{ color: on ? c.brandInk : c.brandMuted, fontFamily: display.bold, fontWeight: '700', fontSize: 18, letterSpacing: 1, textTransform: 'uppercase' }}>{label}</Text>
              </Pressable>
            );
          })}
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
      <Tabs.Screen name="index" options={{ title: 'Schedule', headerTitle: () => <Wordmark />, tabBarIcon: icon('calendar-outline') }} />
      <Tabs.Screen name="rankings" options={{ headerRight: () => <HomeButton />, title: 'Results', tabBarIcon: icon('podium-outline') }} />
      <Tabs.Screen name="cases" options={{ headerRight: () => <HomeButton />, title: 'Case Files', tabBarIcon: icon('folder-open-outline') }} />
      <Tabs.Screen name="bulletins" options={{ headerRight: () => <HomeButton />, title: 'Bulletins', tabBarIcon: icon('megaphone-outline') }} />
      <Tabs.Screen name="account" options={{ headerRight: () => <HomeButton />, title: 'Me', tabBarIcon: icon('person-circle-outline') }} />
    </Tabs>
  );
}
