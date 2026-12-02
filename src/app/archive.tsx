import { Fragment } from 'react';
import { router } from 'expo-router';
import { Body, Card, Empty, H2, Label, LevelSwitcher, Loading, Pill, Row, Screen } from '../components/ui';
import { useLevelData, useStore } from '../lib/store';
import { fmtDate, fmtRange } from '../lib/format';
import { seasonOf } from '../lib/judging';

/**
 * Archived competitions: out of the everyday lists, still here to look up. Their results keep counting toward the
 * ratings. Organizers archive their own; only the owner can delete one for good.
 */
export default function ArchiveScreen() {
  const d = useLevelData();
  const { me, error } = useStore();
  if (!d) return error ? <Screen><Body>{error}</Body></Screen> : <Loading />;

  const list = d.tournaments
    .filter((t) => t.archivedAt && ((t.status !== 'draft' && t.approved !== false && !t.hidden) || (me && (t.directorIds.includes(me.id) || me.isOwner))))
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  const seasons = [...new Set(list.map((t) => seasonOf(t.startDate)))];

  return (
    <Screen>
      <LevelSwitcher />
      <Body muted>
        Competitions their organizers archived. They are out of the main lists, but their pages, pairings and results are
        all still here, and their results still count toward the ELO ratings.
      </Body>
      {list.length === 0 ? (
        <Empty title="Nothing archived" body="When an organizer archives a competition, it moves here." />
      ) : (
        seasons.map((s) => (
          <Fragment key={s}>
            <Label>{s} season</Label>
            {list
              .filter((t) => seasonOf(t.startDate) === s)
              .map((t) => (
                <Card key={t.id} onPress={() => router.push(`/tournament/${t.id}`)}>
                  <H2 numberOfLines={2}>{t.name}</H2>
                  <Body muted>
                    {fmtRange(t.startDate, t.endDate)}
                    {t.city || t.hostName ? ` · ${t.city || t.hostName}` : ''}
                  </Body>
                  <Row>
                    <Pill text={`Archived ${fmtDate(t.archivedAt!.slice(0, 10))}`} />
                    {t.resultsPublished && <Pill text="Results posted" tone="good" />}
                    {me && t.directorIds.includes(me.id) && <Pill text="You organize this" tone="accent" />}
                  </Row>
                </Card>
              ))}
          </Fragment>
        ))
      )}
    </Screen>
  );
}
