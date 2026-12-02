import React from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { CONTENT_MAX, display, radius, shadow, space, tint, useTheme, useWide } from '../lib/theme';
import { LEVELS, canSwitchCircuit, type Level, type Tournament } from '../lib/types';
import { fmtTime, todayLocal } from '../lib/format';
import { useStore } from '../lib/store';

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' });

export function Screen({ children, scroll = true, bleed }: { children: React.ReactNode; scroll?: boolean; bleed?: boolean }) {
  const c = useTheme();
  const wide = useWide();
  // Full-width pages (the home page) lay out their own bands; each band centers its own column.
  if (bleed)
    return (
      <ScrollView style={{ flex: 1, backgroundColor: c.bg }} keyboardShouldPersistTaps="handled">
        <ConnectionNotice />
        {children}
      </ScrollView>
    );
  // On a desktop browser the page is a centered column, like a league site, instead of stretching edge to edge.
  const column: ViewStyle = { width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', padding: wide ? space.xl : space.lg };
  if (!scroll) return <View style={{ flex: 1, backgroundColor: c.bg }}><View style={[column, { flex: 1 }]}>{children}</View></View>;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={[column, { gap: space.md, paddingBottom: 56 }]} keyboardShouldPersistTaps="handled">
      <ConnectionNotice />
      {children}
    </ScrollView>
  );
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: ViewStyle; onPress?: () => void }) {
  const c = useTheme();
  const base: ViewStyle = { backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: c.line, padding: space.lg, gap: space.sm, ...shadow };
  if (onPress)
    return (
      <Pressable
        onPress={onPress}
        style={(state) => {
          const { pressed } = state;
          const hovered = (state as { hovered?: boolean }).hovered; // web only
          return [base, style, hovered && { borderColor: c.accent }, pressed && { opacity: 0.8 }];
        }}
        accessibilityRole="button"
      >
        {children}
      </Pressable>
    );
  return <View style={[base, style]}>{children}</View>;
}

type TxtProps = { children: React.ReactNode; muted?: boolean; style?: object; numberOfLines?: number };

export function H1({ children, style }: TxtProps) {
  const c = useTheme();
  return <Text style={[{ fontSize: 32, lineHeight: 36, fontFamily: display.heavy, fontWeight: '800', color: c.ink, letterSpacing: 0.2, textTransform: 'uppercase' }, style]}>{children}</Text>;
}
export function H2({ children, style, numberOfLines }: TxtProps) {
  const c = useTheme();
  return <Text numberOfLines={numberOfLines} style={[{ fontSize: 21, lineHeight: 25, fontFamily: display.bold, fontWeight: '700', color: c.ink, letterSpacing: 0.1 }, style]}>{children}</Text>;
}
export function Body({ children, muted, style, numberOfLines }: TxtProps) {
  const c = useTheme();
  return <Text numberOfLines={numberOfLines} style={[{ fontSize: 15, lineHeight: 21, color: muted ? c.muted : c.ink }, style]}>{children}</Text>;
}
export function Label({ children, style }: TxtProps) {
  const c = useTheme();
  return <Text style={[{ fontSize: 12, fontWeight: '800', letterSpacing: 1.2, color: c.muted, textTransform: 'uppercase' }, style]}>{children}</Text>;
}
export function Mono({ children, muted, style }: TxtProps) {
  const c = useTheme();
  return <Text style={[{ fontSize: 13, fontVariant: ['tabular-nums'], color: muted ? c.muted : c.ink, fontFamily: MONO }, style]}>{children}</Text>;
}

export function Button({ title, onPress, kind = 'primary', disabled, small }: { title: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; disabled?: boolean; small?: boolean }) {
  const c = useTheme();
  const bg = kind === 'primary' ? c.accent : kind === 'danger' ? c.bad : kind === 'secondary' ? c.surfaceAlt : 'transparent';
  const fg = kind === 'primary' ? c.accentInk : kind === 'danger' ? '#FFFFFF' : c.accent;
  const filled = kind === 'primary' || kind === 'danger';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={(state) => ({
        backgroundColor: bg,
        borderRadius: radius.sm,
        paddingVertical: small ? 7 : 12,
        paddingHorizontal: small ? 14 : 20,
        alignItems: 'center',
        opacity: disabled ? 0.45 : state.pressed ? 0.8 : (state as { hovered?: boolean }).hovered ? 0.92 : 1,
        borderWidth: kind === 'ghost' ? 1 : 0,
        borderColor: c.line,
        ...(filled && !disabled ? shadow : null),
      })}
    >
      <Text style={{ color: fg, fontFamily: display.bold, fontWeight: '700', fontSize: small ? 15 : 18, letterSpacing: 0.8, textTransform: 'uppercase' }}>{title}</Text>
    </Pressable>
  );
}

export function Pill({ text, tone = 'neutral' }: { text: string; tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'accent' }) {
  const c = useTheme();
  const color = tone === 'good' ? c.good : tone === 'warn' ? c.warn : tone === 'bad' ? c.bad : tone === 'accent' ? c.accent : c.muted;
  return (
    <View style={{ borderRadius: radius.sm, backgroundColor: tint(color, 0.12), paddingHorizontal: 8, paddingVertical: 3, alignSelf: 'flex-start' }}>
      <Text style={{ color, fontSize: 11, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' }}>{text}</Text>
    </View>
  );
}

/** Exhibit-sticker style side tag: P (plaintiff/prosecution) yellow, D (defense) blue. */
export function SideTag({ side, kind }: { side: 'p' | 'd'; kind?: 'civil' | 'criminal' }) {
  const c = useTheme();
  const label = side === 'd' ? 'DEF' : kind === 'criminal' ? 'PROS' : 'PL';
  return (
    <View style={{ backgroundColor: side === 'p' ? c.plaintiff : c.defense, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2, minWidth: 44, alignItems: 'center' }}>
      <Text style={{ color: side === 'p' ? c.plaintiffInk : c.defenseInk, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 }}>{label}</Text>
    </View>
  );
}

export function Field({ label, hint, error, ...props }: TextInputProps & { label: string; hint?: string; error?: string }) {
  const c = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: c.ink, fontWeight: '600', fontSize: 14 }}>{label}</Text>
      <TextInput
        placeholderTextColor={c.muted}
        accessibilityLabel={label}
        {...props}
        style={[
          { borderWidth: 1, borderColor: error ? c.bad : c.line, borderRadius: radius.md, padding: 12, fontSize: 16, color: c.ink, backgroundColor: c.surface },
          props.multiline && { minHeight: 96, textAlignVertical: 'top' },
        ]}
      />
      {error ? <Text style={{ color: c.bad, fontSize: 13 }}>{error}</Text> : hint ? <Text style={{ color: c.muted, fontSize: 13 }}>{hint}</Text> : null}
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  const c = useTheme();
  // Many or long choices (team names, competition names, five elimination formats) wrap onto more lines on a phone
  // instead of squeezing into each other.
  const wrap = options.length > 3 || options.some((o) => o.label.length > 16);
  return (
    <View style={{ flexDirection: 'row', flexWrap: wrap ? 'wrap' : 'nowrap', backgroundColor: c.surfaceAlt, borderRadius: radius.md, padding: 3, gap: 3 }}>
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable key={o.id} onPress={() => onChange(o.id)} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ ...(wrap ? { flexGrow: 1, paddingHorizontal: 10 } : { flex: 1, minWidth: 0 }), paddingVertical: 8, borderRadius: radius.sm, backgroundColor: on ? c.brand : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontFamily: display.bold, fontWeight: '700', color: on ? c.brandInk : c.muted, fontSize: wrap ? 15 : 16, letterSpacing: 0.6, textTransform: 'uppercase', textAlign: 'center' }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function LevelSwitcher() {
  const { level, setLevel, me } = useStore();
  if (!canSwitchCircuit(me)) return null; // accounts are locked to the circuit they chose (the owner isn't)
  return <Segmented<Level> value={level} options={LEVELS.map((l) => ({ id: l.id, label: l.label }))} onChange={setLevel} />;
}

export function Empty({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  const c = useTheme();
  return (
    <View style={{ padding: space.xl, borderRadius: radius.lg, borderWidth: 1, borderStyle: 'dashed', borderColor: c.line, gap: space.sm, alignItems: 'flex-start' }}>
      <H2>{title}</H2>
      <Body muted>{body}</Body>
      {action}
    </View>
  );
}

export function Row({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }, style]}>{children}</View>;
}

/** Shown at the top of every page when the server can't be reached but earlier data is on screen. */
export function ConnectionNotice() {
  const c = useTheme();
  const { error, data, loadedAt, refresh } = useStore();
  const [busy, setBusy] = React.useState(false);
  if (!error || !data) return null;
  return (
    <View accessibilityRole="alert" style={{ backgroundColor: c.surfaceAlt, borderRadius: radius.md, borderWidth: 1, borderColor: c.warn, padding: space.md, gap: 6 }}>
      <Text style={{ color: c.ink, fontWeight: '700' }}>Offline</Text>
      <Text style={{ color: c.ink, lineHeight: 20 }}>
        {loadedAt ? `Showing what was loaded at ${fmtTime(loadedAt)}.` : 'Showing what this phone saved last time.'} Changes from others appear when you're back online.
      </Text>
      <Pressable
        disabled={busy}
        onPress={async () => { setBusy(true); await refresh(); setBusy(false); }}
        accessibilityRole="button"
        style={{ alignSelf: 'flex-start', paddingVertical: 4 }}
      >
        <Text style={{ color: c.accent, fontWeight: '700' }}>{busy ? 'Trying…' : 'Try again'}</Text>
      </Pressable>
    </View>
  );
}

/** Waiting for the first data, or explaining why it can't come and offering to try again. */
export function Loading() {
  const { error, data, refresh } = useStore();
  const [busy, setBusy] = React.useState(false);
  if (error && !data)
    return (
      <Screen>
        <H2>Can't reach Mock Trial Central</H2>
        <Body muted>Check the Wi-Fi or mobile data on this device, then try again.</Body>
        <Button title={busy ? 'Trying…' : 'Try again'} disabled={busy} onPress={async () => { setBusy(true); await refresh(); setBusy(false); }} />
      </Screen>
    );
  return (
    <Screen>
      <Body muted>Loading…</Body>
    </Screen>
  );
}

/** Status a viewer should see, derived from dates so it never goes stale. */
export function effectiveStatus(t: Tournament): { text: string; tone: 'neutral' | 'good' | 'warn' | 'bad' | 'accent' } {
  const today = todayLocal();
  if (t.status === 'draft') return { text: 'Draft', tone: 'neutral' };
  if (t.status === 'final' || t.endDate < today) return { text: 'Final', tone: 'neutral' };
  if (t.startDate <= today) return { text: 'In session', tone: 'good' };
  if (t.status === 'registration_open' && t.registrationDeadline >= today) return { text: 'Registration open', tone: 'accent' };
  if (t.status === 'in_progress') return { text: 'Pairings posted', tone: 'accent' };
  return { text: 'Registration closed', tone: 'warn' };
}

export function DateBlock({ date }: { date: string }) {
  const c = useTheme();
  const [, m, d] = date.split('-').map(Number);
  const mon = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][m - 1];
  return (
    <View style={{ width: 56, borderRadius: radius.md, overflow: 'hidden', borderWidth: 1, borderColor: c.line, backgroundColor: c.surface, alignItems: 'center', alignSelf: 'flex-start' }}>
      <View style={{ alignSelf: 'stretch', backgroundColor: c.brand, paddingVertical: 3, alignItems: 'center' }}>
        <Text style={{ fontSize: 11, fontWeight: '800', color: c.brandInk, letterSpacing: 1.2 }}>{mon}</Text>
      </View>
      <Text style={{ fontSize: 28, lineHeight: 34, fontFamily: display.heavy, fontWeight: '800', color: c.ink, paddingBottom: 2 }}>{d}</Text>
    </View>
  );
}

/**
 * Navy page banner with a gold rule: the top of a competition page or a tab's landing view.
 * `stats` show as scoreboard numbers along the bottom.
 */
export function Hero({ overline, title, subtitle, children, stats }: { overline?: string; title: string; subtitle?: string; children?: React.ReactNode; stats?: { value: string | number; label: string }[] }) {
  const c = useTheme();
  const wide = useWide();
  return (
    <View style={{ backgroundColor: c.brand, borderRadius: radius.lg, overflow: 'hidden', ...shadow }}>
      <View style={{ padding: wide ? space.xl : space.lg, gap: 6 }}>
        {overline ? <Text style={{ color: c.gold, fontSize: 12, fontWeight: '800', letterSpacing: 1.6, textTransform: 'uppercase' }}>{overline}</Text> : null}
        <Text style={{ color: c.brandInk, fontFamily: display.heavy, fontWeight: '800', fontSize: wide ? 40 : 30, lineHeight: wide ? 44 : 34, letterSpacing: 0.2, textTransform: 'uppercase' }}>{title}</Text>
        {subtitle ? <Text style={{ color: c.brandMuted, fontSize: 15, lineHeight: 21 }}>{subtitle}</Text> : null}
        {children ? <Row style={{ marginTop: 4 }}>{children}</Row> : null}
      </View>
      {stats && stats.length > 0 ? (
        <View style={{ flexDirection: 'row', backgroundColor: c.brandAlt, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)' }}>
          {stats.map((st, i) => (
            <View key={st.label} style={{ flex: 1, paddingVertical: space.md, paddingHorizontal: space.md, borderLeftWidth: i ? 1 : 0, borderLeftColor: 'rgba(255,255,255,0.08)' }}>
              <Text style={{ color: c.brandInk, fontFamily: display.heavy, fontWeight: '800', fontSize: wide ? 32 : 26, lineHeight: wide ? 36 : 30 }}>{st.value}</Text>
              <Text numberOfLines={1} style={{ color: c.brandMuted, fontSize: 11, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' }}>{st.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <View style={{ height: 4, backgroundColor: c.gold }} />
    </View>
  );
}

/** Status tag on a navy banner: light text on a translucent fill. */
export function HeroPill({ text, tone = 'neutral' }: { text: string; tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'accent' }) {
  const c = useTheme();
  const color = tone === 'good' ? '#7FE0A8' : tone === 'warn' ? '#F5C26B' : tone === 'bad' ? '#FF9B92' : tone === 'accent' ? c.gold : c.brandMuted;
  return (
    <View style={{ borderRadius: radius.sm, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: tint(color, 0.5), paddingHorizontal: 8, paddingVertical: 3 }}>
      <Text style={{ color, fontSize: 11, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' }}>{text}</Text>
    </View>
  );
}
