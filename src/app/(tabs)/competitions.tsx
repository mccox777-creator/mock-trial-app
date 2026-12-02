import { router } from 'expo-router';
import { Body, Button, Card, Empty, H2, Hero, Label, LevelSwitcher, Loading, Row, Screen } from '../../components/ui';
import { seasonOf } from '../../lib/judging';
import { useLevelData, useStore } from '../../lib/store';
import { fmtDate, fmtDateTime, fmtRange, nowLocal, todayLocal } from '../../lib/format';
import { LEVELS } from '../../lib/types';
import { space } from '../../lib/theme';
import { CardGrid, CompCard } from '../../components/site';

export default function CompetitionsScreen() {
  const d = useLevelData();
  const { me, level, error } = useStore();
  if (!d) return error ? <Screen><Body>{error}</Body></Screen> : <Loading />;

  const today = todayLocal();
  // Unlisted (waiting for approval) and taken-down competitions show only to their organizers. Archived ones live on the Archive page.
  const visible = d.tournaments.filter((t) => !t.archivedAt && ((t.status !== 'draft' && t.approved !== false && !t.hidden) || (me && t.directorIds.includes(me.id))));
  const archived = d.tournaments.filter((t) => t.archivedAt && ((t.status !== 'draft' && t.approved !== false && !t.hidden) || (me && t.directorIds.includes(me.id)))).length;
  const upcoming = visible.filter((t) => t.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const past = visible.filter((t) => t.endDate < today).sort((a, b) => b.startDate.localeCompare(a.startDate));
  const nextRelease = d.cases.filter((c) => c.releaseAt > nowLocal()).sort((a, b) => a.releaseAt.localeCompare(b.releaseAt))[0];
  const nextDeadline = upcoming.filter((t) => t.status === 'registration_open' && t.registrationDeadline >= today).sort((a, b) => a.registrationDeadline.localeCompare(b.registrationDeadline))[0];
  const levelLabel = LEVELS.find((l) => l.id === level)!.label;
  // Competitions whose organizers asked for judges, that this person hasn't volunteered for yet.
  const judgeCalls = upcoming.filter(
    (t) => d.bulletins.some((b) => b.tournamentId === t.id && b.kind === 'judges_needed') && !(me && d.judgeSignups.some((j) => j.tournamentId === t.id && j.userId === me.id)) && !(me && t.directorIds.includes(me.id)),
  );

  return (
    <Screen>
      <LevelSwitcher />

      <Hero
        overline={`${seasonOf(today)} season`}
        title={`${levelLabel} mock trial`}
        subtitle="Every competition on the circuit: dates, registration, pairings and results."
        stats={[
          { value: upcoming.length, label: 'Upcoming' },
          { value: d.programs.length, label: 'Programs' },
          { value: d.teams.length, label: 'Teams' },
        ]}
      />

      {(nextDeadline || nextRelease) && (
        <Card>
          <Label>Coming up</Label>
          {nextDeadline && (
            <Body>
              Registration for <Body style={{ fontWeight: '700' }}>{nextDeadline.name}</Body> closes {fmtDate(nextDeadline.registrationDeadline)}.
            </Body>
          )}
          {nextRelease && (
            <Body>
              <Body style={{ fontWeight: '700' }}>{nextRelease.title}</Body> releases {fmtDateTime(nextRelease.releaseAt)}.
            </Body>
          )}
        </Card>
      )}

      <Row>
        <Button title="Create a competition" onPress={() => router.push('/tournament/new')} />
      </Row>

      {judgeCalls.length > 0 && (
        <>
          <Label style={{ marginTop: space.sm }}>Judges needed</Label>
          {judgeCalls.map((t) => (
            <Card key={t.id}>
              <H2 numberOfLines={2}>{t.name}</H2>
              <Body muted>
                {fmtRange(t.startDate, t.endDate)} · {t.city || t.hostName}
              </Body>
              <Button small title={me ? 'Volunteer to judge' : 'Sign in to volunteer'} onPress={() => router.push(me ? `/tournament/judge?id=${t.id}` : '/account')} />
            </Card>
          ))}
        </>
      )}

      <Label style={{ marginTop: space.sm }}>Upcoming and in session</Label>
      {upcoming.length === 0 ? (
        <Empty
          title={`No ${levelLabel.toLowerCase()} competitions yet`}
          body="Tournament directors list their competitions here. Teams sign up from the competition page."
        />
      ) : (
        <CardGrid>
          {upcoming.map((t) => <CompCard key={t.id} t={t} d={d} />)}
        </CardGrid>
      )}

      {past.length > 0 && <Label style={{ marginTop: space.sm }}>Completed this season</Label>}
      <CardGrid>
        {past.map((t) => <CompCard key={t.id} t={t} d={d} />)}
      </CardGrid>

      {archived > 0 && (
        <Row>
          <Button kind="ghost" title={`Archive · ${archived} older competition${archived === 1 ? '' : 's'}`} onPress={() => router.push('/archive')} />
        </Row>
      )}
    </Screen>
  );
}
