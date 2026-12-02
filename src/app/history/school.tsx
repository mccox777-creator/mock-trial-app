import { useMemo } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { Body, Card, Empty, H1, Label, Loading, Row, Screen } from '../../components/ui';
import { PastEventCard } from '../../components/CircuitHistory';
import { useHistory, useStore } from '../../lib/store';
import { isAdminFor } from '../../lib/types';
import { circuitPoints, finishText, schoolHistory, seasonsOf } from '../../lib/history';
import { provisionalUnder, START, eloFor, fmtChange, tierInGroup } from '../../lib/elo';
import { useGrouper } from '../../lib/groups';
import { ENROLLMENT_SOURCE, divisionTiers, enrollmentOf } from '../../lib/divisions';
import { space } from '../../lib/theme';

const NONE: { school: string }[] = [];

export default function SchoolHistoryScreen() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const { events } = useHistory();
  const { me, level } = useStore();
  // Per-competition rating changes are part of the rating math: admins for this level only.
  const showMath = isAdminFor(me, level);
  const rows = useMemo(() => (events && name ? schoolHistory(events, name) : []), [events, name]);
  const bySeason = useMemo(() => {
    if (!events || !name) return [];
    return seasonsOf(events).map((s) => {
      const table = circuitPoints(events, s);
      const i = table.findIndex((r) => r.school === name);
      return { season: s, row: i >= 0 ? table[i] : null, rank: i + 1 };
    });
  }, [events, name]);
  const elo = useMemo(() => (events ? eloFor(events) : null), [events]);
  const grouper = useGrouper(elo?.ranked ?? NONE, events);
  if (!events) return <Loading />;
  if (!name || rows.length === 0) return <Screen><Empty title="No past results" body="This school has no recorded competitions in this circuit." /></Screen>;
  const total = bySeason.reduce((a, s) => a + (s.row?.points ?? 0), 0);
  const mine = elo?.rows.get(name);
  const rank = mine ? elo!.ranked.indexOf(mine) + 1 : 0;
  const peer = mine && elo && grouper.kind === 'size' ? divisionTiers(elo.ranked, tierInGroup).get(name!) : undefined;
  const stateLine = grouper.kind === 'state' ? grouper.placeLine(name!) : undefined;

  return (
    <Screen>
      <H1>{name}</H1>
      <Body muted>{`${rows.length} competitions · ${total} circuit points`}</Body>
      {mine && (
        <Card>
          <Label>Mock Trial ELO Rating</Label>
          <Row style={{ alignItems: 'baseline' }}>
            <H1>{String(Math.round(mine.rating))}</H1>
            <Body muted>{mine.provisional ? `Provisional · ranked after ${provisionalUnder(level)} competitions` : `#${rank} of ${elo!.ranked.length}`}</Body>
          </Row>
          <Body muted>{`Peak ${Math.round(mine.peak)} · started at ${START} · ${mine.events} competitions rated`}</Body>
          {stateLine && <Body muted>{stateLine}</Body>}
          {peer && (
            <Body muted>{`${peer.division.short} · Tier ${peer.tier} (#${peer.place} of ${peer.of}) · ${enrollmentOf(name!)} JD students (ABA ${ENROLLMENT_SOURCE.year})`}</Body>
          )}
        </Card>
      )}
      <Card>
        {bySeason.filter((s) => s.row).map((s) => (
          <Row key={s.season} style={{ justifyContent: 'space-between' }}>
            <Body style={{ fontWeight: '600' }}>{s.season}</Body>
            <Body muted>{`${s.row!.points} pts · #${s.rank} · ${s.row!.placed} of ${s.row!.entered} placed`}</Body>
          </Row>
        ))}
      </Card>
      {seasonsOf(rows.map((r) => r.event)).map((season) => (
        <View key={season} style={{ gap: space.sm }}>
          <Label>{`${season} season`}</Label>
          {rows
            .filter((r) => r.event.season === season)
            .map((r) => (
              <PastEventCard
                key={r.event.id}
                e={r.event}
                note={[r.best ? finishText(r.best) : 'Competed', showMath && elo?.byEvent.get(r.event.id)?.get(name) ? `ELO ${fmtChange(elo.byEvent.get(r.event.id)!.get(name)!)}` : null].filter(Boolean).join(' · ')}
              />
            ))}
        </View>
      ))}
    </Screen>
  );
}
