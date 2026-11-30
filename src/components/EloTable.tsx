import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Body, Button, Card, Label, Segmented } from './ui';
import { PROVISIONAL_UNDER, eloFor, recentElo, termLabel, tierInGroup } from '../lib/elo';
import type { PastEvent } from '../lib/types';
import { DIVISIONS, DIVISIONS_TEXT, ENROLLMENT_SOURCE, divisionOf, divisionTiers, inDivision, type DivisionId } from '../lib/divisions';
import { radius, space, useTheme } from '../lib/theme';

const W = [32, undefined, 60, 64];

/** School Elo ratings: overall top 25 with a button for the rest, plus a top 20 for each size division, and a link to how they're calculated. */
export function EloTable({ events, filter = '', title = 'Mock Trial ELO Ratings, as of the latest results' }: { events: PastEvent[]; filter?: string; title?: string }) {
  const c = useTheme();
  const [span, setSpan] = useState<'all' | 'recent'>('all');
  const today = new Date().toISOString().slice(0, 10);
  const allTime = useMemo(() => eloFor(events), [events]);
  const recent = useMemo(() => recentElo(events, today), [events, today]);
  const { ranked, provisional } = span === 'all' ? allTime : recent;
  const recentText = [...recent.terms].reverse().map(termLabel).join(', ');
  const [showAll, setShowAll] = useState(false);
  const [showProv, setShowProv] = useState(false);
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
  const provList = div ? inDivision(provisional, div.id) : provisional;
  const provShown = filter ? provList.filter((r) => r.school.toLowerCase().includes(filter)) : showProv ? provList : [];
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
      <Segmented
        value={span}
        onChange={(v) => {
          setSpan(v);
          setShowAll(false);
          setShowProv(false);
        }}
        options={[
          { id: 'all', label: 'All results (2023 on)' },
          { id: 'recent', label: 'Last 3 terms' },
        ]}
      />
      {span === 'recent' && (
        <Body muted>{`Recent form: the same rules run from scratch on only ${recentText}, with every school starting again at 2000. Competitions this term count as their results come in.`}</Body>
      )}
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
              String(Math.round(r.rating)),
              div ? `#${ranked.indexOf(r) + 1}` : String(r.events),
            ]}
            sub={sub(r.school)}
            onPress={() => router.push({ pathname: '/history/school', params: { name: r.school } })}
          />
        ))}
      </Card>
      {!filter && list.length > top && <Button small kind="ghost" title={showAll ? `Show top ${top}` : `Show all ${list.length} schools`} onPress={() => setShowAll(!showAll)} />}
      {provList.length > 0 && (!filter || provShown.length > 0) && (
        <>
          <Label>{`Provisional: fewer than ${PROVISIONAL_UNDER} competitions`}</Label>
          <Body muted>{`These schools aren't ranked yet. Each joins the rankings once it has ${PROVISIONAL_UNDER} competitions in the record.`}</Body>
          {provShown.length > 0 && (
            <Card style={{ padding: 0, overflow: 'hidden' }}>
              <PointsRow head cells={['', 'School', 'ELO', 'Comps']} widths={W} />
              {provShown.map((r) => (
                <PointsRow
                  key={r.school}
                  widths={W}
                  cells={['', r.school, `${Math.round(r.rating)}*`, String(r.events)]}
                  sub={divisionOf(r.school)?.short}
                  onPress={() => router.push({ pathname: '/history/school', params: { name: r.school } })}
                />
              ))}
            </Card>
          )}
          {!filter && <Button small kind="ghost" title={showProv ? 'Hide provisional schools' : `Show ${provList.length} provisional schools`} onPress={() => setShowProv(!showProv)} />}
        </>
      )}
      {div ? (
        <Body muted>
          {`Divisions group schools by size, the way college sports do (total JD enrollment: ${DIVISIONS_TEXT}; ABA ${ENROLLMENT_SOURCE.year} Standard 509 reports). Every school keeps one rating from all its competitions, so wins over bigger or smaller schools still count. Overall is its place among all schools. Under each school: its division and its tier in that division (top 5% Tier 1, then 13% Tier 2, 25% Tier 3, 50% Tier 4, the rest Tier 5).`}
        </Body>
      ) : (
        <Body muted>
          {`Every school starts at 2000 and gains or loses points for each of its teams finishing ahead of or behind other schools' teams, more for beating a higher-rated school. Schools with fewer than ${PROVISIONAL_UNDER} competitions are listed separately as provisional until they have ${PROVISIONAL_UNDER}. Under each school: its size division (JD students: ${DIVISIONS_TEXT}) and its tier in that division (top 5% Tier 1, then 13% Tier 2, 25% Tier 3, 50% Tier 4, the rest Tier 5). Competitions run in the app count as soon as they close with published results.`}
        </Body>
      )}
      <Button small kind="secondary" title="Mock Trial ELO Ratings FAQ" onPress={() => router.push('/ratings')} />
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
