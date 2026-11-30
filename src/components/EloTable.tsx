import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Body, Button, Card, Label } from './ui';
import { tierInGroup, type EloRow } from '../lib/elo';
import { DIVISIONS, DIVISIONS_TEXT, ENROLLMENT_SOURCE, divisionTiers, inDivision, type DivisionId } from '../lib/divisions';
import { radius, space, useTheme } from '../lib/theme';

const W = [32, undefined, 60, 64];

/** School Elo ratings: overall top 25 with a button for the rest, plus a top 20 for each size division, and a link to how they're calculated. */
export function EloTable({ ranked, filter = '', title = 'Mock Trial ELO Ratings, as of the latest results' }: { ranked: EloRow[]; filter?: string; title?: string }) {
  const c = useTheme();
  const [showAll, setShowAll] = useState(false);
  const [tier, setTier] = useState<DivisionId | 'all'>('all');
  const peers = useMemo(() => divisionTiers(ranked, tierInGroup), [ranked]);
  const sub = (school: string) => {
    const p = peers.get(school);
    return p ? `${p.division.short} · Tier ${p.tier}` : undefined;
  };
  const div = DIVISIONS.find((d) => d.id === tier) ?? null;
  const list = div ? inDivision(ranked, div.id) : ranked;
  const top = div ? 20 : 25;
  const shown = filter ? list.filter((r) => r.school.toLowerCase().includes(filter)) : showAll ? list : list.slice(0, top);
  const chip = (id: DivisionId | 'all', label: string) => {
    const on = id === tier;
    return (
      <Pressable
        key={id}
        onPress={() => {
          setTier(id);
          setShowAll(false);
        }}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.md, backgroundColor: on ? c.accent : c.surfaceAlt }}
      >
        <Text style={{ color: on ? c.accentInk : c.ink, fontWeight: '600' }}>{label}</Text>
      </Pressable>
    );
  };
  return (
    <>
      <Label>{div ? `${title} · ${div.label}` : title}</Label>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, alignItems: 'center' }}>
        {chip('all', 'All schools')}
        {DIVISIONS.map((d) => chip(d.id, d.short))}
      </ScrollView>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <PointsRow head cells={['#', 'School', 'ELO', div ? 'Overall' : 'Comps']} widths={W} />
        {shown.map((r) => (
          <PointsRow
            key={r.school}
            widths={W}
            cells={[
              String(list.indexOf(r) + 1),
              r.school,
              `${Math.round(r.rating)}${r.provisional ? '*' : ''}`,
              div ? `#${ranked.indexOf(r) + 1}` : String(r.events),
            ]}
            sub={sub(r.school)}
            onPress={() => router.push({ pathname: '/history/school', params: { name: r.school } })}
          />
        ))}
      </Card>
      {!filter && list.length > top && <Button small kind="ghost" title={showAll ? `Show top ${top}` : `Show all ${list.length} schools`} onPress={() => setShowAll(!showAll)} />}
      {div ? (
        <Body muted>
          {`Divisions group schools by size, the way college sports do (total JD enrollment: ${DIVISIONS_TEXT}; ABA ${ENROLLMENT_SOURCE.year} Standard 509 reports). Every school keeps one rating from all its competitions, so wins over bigger or smaller schools still count. Overall is its place among all schools. Under each school: its division and its tier in that division (top 5% Tier 1, then 13% Tier 2, 25% Tier 3, 50% Tier 4, the rest Tier 5).`}
        </Body>
      ) : (
        <Body muted>
          {`Every school starts at 2000 and gains or loses points for each of its teams finishing ahead of or behind other schools' teams, more for beating a higher-rated school. A 200-point gap means the higher school finishes ahead about 3 times in 4. * means provisional (under 5 competitions). Under each school: its size division (JD students: ${DIVISIONS_TEXT}) and its tier in that division (top 5% Tier 1, then 13% Tier 2, 25% Tier 3, 50% Tier 4, the rest Tier 5). Competitions run in the app count as soon as they close with published results.`}
        </Body>
      )}
      <Button small kind="secondary" title="How the Mock Trial ELO Ratings are calculated" onPress={() => router.push('/ratings')} />
    </>
  );
}

/** sub: an optional small line under the second cell (the name). */
export function PointsRow({ cells, head, onPress, widths, sub }: { cells: string[]; head?: boolean; onPress?: () => void; widths?: (number | undefined)[]; sub?: string }) {
  const c = useTheme();
  const w = widths ?? [32, undefined, 44, 60, 56];
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} style={{ flexDirection: 'row', paddingHorizontal: space.md, paddingVertical: 9, borderBottomWidth: 1, borderColor: c.line, backgroundColor: head ? c.brand : c.surface }}>
      {cells.map((t, i) => {
        const text = (
          <Text key={i} numberOfLines={1} style={{ width: sub && i === 1 ? undefined : w[i], flex: w[i] || (sub && i === 1) ? undefined : 1, textAlign: i >= 2 ? 'right' : 'left', color: head ? c.brandInk : c.ink, fontWeight: head ? '800' : i === 2 ? '700' : '400', fontSize: head ? 11 : 15, letterSpacing: head ? 1 : 0, textTransform: head ? 'uppercase' : 'none', fontVariant: ['tabular-nums'] }}>
            {t}
          </Text>
        );
        if (!(sub && i === 1)) return text;
        return (
          <View key={i} style={{ flex: 1, minWidth: 0 }}>
            {text}
            <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12, marginTop: 1 }}>{sub}</Text>
          </View>
        );
      })}
    </Pressable>
  );
}
