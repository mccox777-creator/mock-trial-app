import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { Body, LevelSwitcher, Loading, Screen } from '../../components/ui';
import { MyTrials } from '../../components/MyTrials';
import { CTA, CardGrid, CaseCountdown, CompCard, DirectorsBand, HeroBand, HeroTitle, NewsList, NextUpCard, ScoreTicker, Section, SectionHead, SiteFooter, TopRatings, VideoCard } from '../../components/site';
import { seasonOf } from '../../lib/judging';
import { useHistory, useLevelData, useStore } from '../../lib/store';
import { nowLocal, todayLocal } from '../../lib/format';
import { teamName } from '../../lib/scoring';
import { useBlocked } from '../../lib/blocked';
import { LEVELS, canSwitchCircuit } from '../../lib/types';
import { space, useTheme, useWide } from '../../lib/theme';

/** The front page: what's on, who's on top, and what's new, like a league's home page. */
export default function HomeScreen() {
  const d = useLevelData();
  const { me, level, error } = useStore();
  const { events } = useHistory();
  const c = useTheme();
  const wide = useWide();
  const { blocked } = useBlocked();
  if (!d) return error ? <Screen><Body>{error}</Body></Screen> : <Loading />;

  const today = todayLocal();
  // Unlisted (waiting for approval) and taken-down competitions show only to their organizers. Archived ones live on the Archive page.
  const visible = d.tournaments.filter((t) => !t.archivedAt && ((t.status !== 'draft' && t.approved !== false && !t.hidden) || (me && t.directorIds.includes(me.id))));
  const upcoming = visible.filter((t) => t.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const nextUp = upcoming.find((t) => t.status === 'registration_open' && t.registrationDeadline >= today && t.startDate > today) ?? upcoming.find((t) => t.startDate > today);
  const nextRelease = d.cases.filter((cs) => cs.releaseAt > nowLocal()).sort((a, b) => a.releaseAt.localeCompare(b.releaseAt))[0];
  // Posts from people this user blocked stay hidden here too, not only on the News page.
  const news = d.bulletins.filter((b) => !(b.postedBy && blocked.includes(b.postedBy) && b.postedBy !== me?.id)).sort((a, b) => b.postedAt.localeCompare(a.postedAt)).slice(0, 4);
  const levelLabel = LEVELS.find((l) => l.id === level)!.label;
  const judgeCalls = upcoming.filter(
    (t) => d.bulletins.some((b) => b.tournamentId === t.id && b.kind === 'judges_needed') && !(me && d.judgeSignups.some((j) => j.tournamentId === t.id && j.userId === me.id)) && !(me && t.directorIds.includes(me.id)),
  );
  const videos = d.recordings
    .filter((v) => v.visibility === 'public' && v.provider === 'youtube')
    .map((v) => ({ v, m: d.matches.find((m) => m.id === v.matchId) }))
    .filter((x) => x.m)
    .slice(0, 4);

  const trials = <MyTrials d={d} />;

  return (
    <Screen bleed>
      <ScoreTicker d={d} />
      {!wide && canSwitchCircuit(me) ? (
        <Section pad="tight" style={{ paddingBottom: 0 }}>
          <LevelSwitcher />
        </Section>
      ) : null}
      {!wide && me ? (
        <Section pad="tight" style={{ paddingBottom: 4 }}>
          {trials}
        </Section>
      ) : null}

      <HeroBand kicker={`${seasonOf(today)} season · ${levelLabel} mock trial`} aside={nextUp && wide ? <NextUpCard t={nextUp} d={d} /> : undefined}>
        <HeroTitle>Every competition.{'\n'}Every ballot.{'\n'}One home.</HeroTitle>
        <Text style={{ color: '#DCE3EE', fontSize: wide ? 18 : 16, lineHeight: wide ? 27 : 23, maxWidth: 540 }}>
          Registration, pairings, ballots, results and ratings for {levelLabel.toLowerCase()} mock trial, all in one place.
        </Text>
        <View style={{ flexDirection: 'row', gap: space.md, flexWrap: 'wrap', marginTop: 8 }}>
          <CTA title="Find a competition" onPress={() => router.push('/competitions')} />
          <CTA title="Run your competition" kind="outline" onPress={() => router.push('/tournament/new')} />
        </View>
      </HeroBand>

      {wide && me ? <Section pad="tight" style={{ paddingTop: space.xl, paddingBottom: 0 }}>{trials}</Section> : null}

      {judgeCalls.length > 0 && (
        <Section pad="tight" style={{ paddingBottom: 0 }}>
          <View style={{ flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'center' : 'stretch', gap: space.md, backgroundColor: '#FBF3DC', borderRadius: 10, borderWidth: 1, borderColor: '#E9D58E', padding: space.lg }}>
            <View style={{ flex: wide ? 1 : undefined, gap: 2 }}>
              <Text style={{ color: '#7A5C00', fontSize: 11, fontWeight: '800', letterSpacing: 1.6 }}>JUDGES NEEDED</Text>
              <Text style={{ color: c.ink, fontSize: 15, fontWeight: '700' }}>{judgeCalls.map((t) => t.name).join(', ')}</Text>
            </View>
            <CTA small kind="navy" title={me ? 'Volunteer to judge' : 'Sign in to volunteer'} onPress={() => router.push(me ? `/tournament/judge?id=${judgeCalls[0].id}` : '/account')} />
          </View>
        </Section>
      )}

      <Section>
        <SectionHead kicker="On the calendar" title="Upcoming competitions" link="All competitions" onLink={() => router.push('/competitions')} />
        {upcoming.length === 0 ? (
          <Body muted>{`No ${levelLabel.toLowerCase()} competitions are listed yet. Directors list theirs here, and teams sign up from the competition page.`}</Body>
        ) : (
          <CardGrid>
            {upcoming.slice(0, 3).map((t) => <CompCard key={t.id} t={t} d={d} />)}
          </CardGrid>
        )}
      </Section>

      <Section style={{ paddingTop: 0, flexDirection: wide ? 'row' : 'column', alignItems: 'flex-start', gap: wide ? 32 : 28 }}>
        <View style={{ flex: wide ? 1.4 : undefined, alignSelf: 'stretch', gap: space.lg }}>
          <SectionHead kicker="Mock Trial ELO Ratings" title="Top 10" link="Full rankings" onLink={() => router.push('/rankings')} />
          <TopRatings events={events} />
        </View>
        <View style={{ flex: wide ? 1 : undefined, alignSelf: 'stretch', gap: space.lg }}>
          {nextRelease ? (
            <>
              <SectionHead kicker="Case files" title="Next release" />
              <CaseCountdown cs={nextRelease} />
            </>
          ) : null}
          {news.length > 0 ? (
            <>
              <SectionHead kicker="Bulletins" title="Latest news" link="All news" onLink={() => router.push(wide ? '/bulletins' : '/news')} />
              <NewsList items={news} d={d} />
            </>
          ) : null}
        </View>
      </Section>

      {videos.length > 0 && (
        <Section bg={c.brand}>
          <SectionHead light kicker="Watch" title="Recorded trials" />
          <View style={{ flexDirection: wide ? 'row' : 'column', gap: space.lg }}>
            {videos.map(({ v, m }) => (
              <View key={v.id} style={{ flex: wide ? 1 : undefined, maxWidth: wide ? '25%' : undefined }}>
                <VideoCard url={v.url} title={v.title} sub={`${teamName(d.teams, m!.pTeamId)} v ${teamName(d.teams, m!.dTeamId)}`} />
              </View>
            ))}
          </View>
        </Section>
      )}

      <DirectorsBand />
      <SiteFooter />
    </Screen>
  );
}
