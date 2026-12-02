import { useMemo, useState } from 'react';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { tabSummary, tabSummaryCsv } from '../../lib/tabSummary';
import { Body, Button, Card, Empty, Field, H2, HeroPill, Label, Loading, Mono, Pill, Row, Screen, SideTag, effectiveStatus } from '../../components/ui';
import { StandingsTable } from '../../components/StandingsTable';
import { newId, useStore } from '../../lib/store';
import { describePairing, pairingSettings, resultFor, teamName } from '../../lib/scoring';
import { ballotsText, fmtDate, fmtDateTime, fmtRange, fmtTime, nowLocal, todayLocal } from '../../lib/format';
import { regLabel } from '../../lib/labels';
import { AUTO_LOCK_DAYS, BACKGROUND_LABEL, autoAssign, autoLockDate, canChange, isLocked, isOrganizer, resultsVisible, describeScoring, scoringOf, SHEET_PARTS } from '../../lib/judging';
import type { AppData, BallotRelease, Match, Registration, RegistrationStatus, Tournament } from '../../lib/types';
import { display, radius, space, useTheme } from '../../lib/theme';
import { LEVELS, isAdminFor, type ScoringSetup } from '../../lib/types';
import { ChatPanel } from '../../components/ChatPanel';
import { chatRole } from '../../lib/chat';
import { describeRules, type RuleSet } from '../../lib/rules';
import { ReportButton } from '../../components/Moderation';
import { CTA, CoverHero } from '../../components/site';
import { coverFile } from '../../lib/media';
import { Chips } from '../../components/Chips';
import { RosterList } from '../../components/Roster';
import { SimulatorCard } from '../../components/Simulator';
import { awardTitle } from '../../lib/stats';
import { ELIM_OPTIONS, elimOutcome, elimTeamsOf, finalPlaces, isElimRound, lastRound as lastRoundOf, prelimStandings, roundName } from '../../lib/elims';

type Tab = 'overview' | 'teams' | 'pairings' | 'grid' | 'standings' | 'chat' | 'judges' | 'manage';

export default function TournamentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, me, save, backend, refresh } = useStore();
  const [tab, setTab] = useState<Tab>('overview');
  const t = data?.tournaments.find((x) => x.id === id);
  const matches = useMemo(
    () => (data ? data.matches.filter((m) => m.tournamentId === id).sort((a, b) => a.round - b.round || a.courtroom.localeCompare(b.courtroom)) : []),
    [data, id],
  );
  if (!data) return <Loading />;
  if (!t) return <Screen><Empty title="Competition not found" body="It may have been removed by its organizer." /></Screen>;

  const organizer = isOrganizer(t, me);
  const locked = isLocked(t, todayLocal());
  const status = effectiveStatus(t);
  const invitational = t.entryType === 'invitational';
  const regs = data.registrations.filter((r) => r.tournamentId === t.id);
  const approved = regs.filter((r) => r.status === 'approved');
  const myReg = me ? regs.find((r) => r.submittedBy === me.id || me.teamIds.includes(r.teamId)) : undefined;
  const myJudging = me ? data.judgeSignups.find((j) => j.tournamentId === t.id && j.userId === me.id) : undefined;
  const pendingJudges = data.judgeSignups.filter((j) => j.tournamentId === t.id && j.status === 'pending').length;
  const pendingTeams = regs.filter((r) => r.status === 'pending').length;
  const cs = t.caseId ? data.cases.find((c) => c.id === t.caseId) : undefined;
  const regOpen = status.text === 'Registration open';

  const tabs: { id: Tab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'teams', label: `Teams ${approved.length}${organizer && pendingTeams ? ` · ${pendingTeams} new` : ''}` },
    { id: 'pairings', label: 'Pairings' },
    { id: 'grid', label: 'By team' },
    ...(resultsVisible(t, me) ? [{ id: 'standings' as Tab, label: 'Standings' }] : []),
    ...(chatRole(t, me, data) ? [{ id: 'chat' as Tab, label: 'Chat' }] : []),
    ...(organizer ? [{ id: 'judges' as Tab, label: `Judges${pendingJudges ? ` · ${pendingJudges} new` : ''}` }] : []),
    // Organizer tools live on their own tab, so the overview reads the same as what teams see.
    ...(organizer ? [{ id: 'manage' as Tab, label: 'Manage' }] : []),
  ];
  const canRegister = !organizer && regOpen && !myReg;
  const canVolunteer = !organizer && t.status !== 'draft' && status.text !== 'Final' && !myJudging;
  const facts = [
    { label: 'Dates', value: fmtRange(t.startDate, t.endDate) },
    { label: 'Format', value: `${t.prelimRounds} rounds${elimTeamsOf(t) > 0 ? ` + top ${elimTeamsOf(t)}` : ''}` },
    { label: 'Field', value: t.teamCap ? `${approved.length} of ${t.teamCap} teams` : `${approved.length} teams` },
    { label: 'Entry', value: t.entryFee ? `$${t.entryFee} per team` : 'Free' },
    { label: invitational ? 'Requests' : 'Registration', value: regOpen ? `Closes ${fmtDate(t.registrationDeadline).replace(/, \d{4}$/, '')}` : status.text === 'Final' ? 'Final' : 'Closed' },
  ];

  return (
    <Screen>
      <Stack.Screen options={{ title: t.name }} />
      <CoverHero
        file={coverFile(t.id)}
        kicker={t.hostName ? `Hosted by ${t.hostName}` : 'Competition'}
        title={t.name}
        subtitle={[t.venue, t.city].filter(Boolean).join(', ')}
        facts={facts}
        tags={
          <>
            <HeroPill text={status.text} tone={status.tone} />
            <HeroPill text={invitational ? 'Invitational' : 'Open'} />
            {organizer && <HeroPill text="You organize this" tone="accent" />}
            {organizer && t.status !== 'draft' && t.approved === false && !t.hidden && <HeroPill text="Unlisted until approved" tone="warn" />}
            {t.hidden && <HeroPill text="Taken down" tone="bad" />}
            {t.archivedAt && <HeroPill text="Archived" />}
            {locked && <HeroPill text="Final and locked" />}
            {myJudging?.status === 'approved' && <HeroPill text="You're judging" tone="accent" />}
          </>
        }
        actions={
          canRegister || canVolunteer || organizer ? (
            <>
              {canRegister && <CTA title={!me ? 'Sign in to register' : invitational ? 'Request an invitation' : 'Register a team'} onPress={() => router.push(me ? `/tournament/register?id=${t.id}` : '/account')} />}
              {canVolunteer && <CTA kind="outline" title={me ? 'Volunteer to judge' : 'Sign in to judge'} onPress={() => router.push(me ? `/tournament/judge?id=${t.id}` : '/account')} />}
              {organizer && <CTA kind="outline" title="Manage" onPress={() => setTab('manage')} />}
            </>
          ) : undefined
        }
      />

      <TabBar tabs={tabs} value={tab} onChange={setTab} />

      {tab === 'chat' && <ChatPanel t={t} />}

      {tab === 'overview' && (
        <>
          {organizer && t.status === 'draft' && (
            <Card>
              <H2>This competition is a draft</H2>
              <Body muted>Only you can see it. Publish it to open {invitational ? 'invitation requests' : 'registration'}.</Body>
              <Button title="Publish" onPress={() => save('tournaments', { ...t, status: 'registration_open' })} />
            </Card>
          )}
          {organizer && t.status !== 'draft' && t.approved === false && !t.hidden && (
            <Card>
              <H2>Waiting for approval</H2>
              <Body muted>
                To keep fake competitions off the site, the site's admins approve each organizer once. Until then only you can see this competition and
                no one can register. It is listed for everyone, and followers are told about it, as soon as you are approved. Ask for approval on the Me tab.
              </Body>
            </Card>
          )}
          {t.hidden && (
            <Card>
              <H2>Taken down</H2>
              <Body muted>A site admin has taken this competition down, so only its organizers and the admins can see it. Contact the site if this is a mistake.</Body>
            </Card>
          )}
          <AwardsCard t={t} organizer={organizer} locked={locked} />
          <SimulatorCard t={t} organizer={organizer} eligible={!!me && !!myReg && myReg.status === 'approved' && me.teamIds.includes(myReg.teamId)} />
          {!organizer && (regOpen || (myReg && !locked)) && (
            <Card>
              {myReg ? (
                <>
                  <H2>{teamName(data.teams, myReg.teamId)}</H2>
                  <Pill text={regLabel(myReg.status, invitational)} tone={myReg.status === 'approved' ? 'good' : myReg.status === 'declined' || myReg.status === 'withdrawn' ? 'bad' : 'warn'} />
                  {me?.coachOf?.includes(myReg.teamId) && !myReg.id.startsWith('confirmed-') && myReg.status !== 'declined' && myReg.status !== 'withdrawn' && (
                    <Button small kind="ghost" title="Withdraw this team" onPress={() => save('registrations', { ...myReg, status: 'withdrawn' })} />
                  )}
                  {(me?.coachOf?.includes(myReg.teamId) || myReg.submittedBy === me?.id) && myReg.status !== 'declined' && myReg.status !== 'withdrawn' && (
                    <Button small kind="secondary" title="Edit roster" onPress={() => router.push(`/tournament/roster?reg=${myReg.id}`)} />
                  )}
                </>
              ) : (
                <>
                  <H2>{invitational ? `Invitation requests close ${fmtDate(t.registrationDeadline)}` : `Registration closes ${fmtDate(t.registrationDeadline)}`}</H2>
                  <Body muted>
                    {invitational ? 'This is an invitational. Send the organizer a request and they decide who is invited.' : `${approved.length} of ${t.teamCap} slots filled.`} ${t.entryFee} per team.
                  </Body>
                  <Button title={!me ? 'Sign in to register' : invitational ? 'Request an invitation' : 'Register a team'} onPress={() => router.push(me ? `/tournament/register?id=${t.id}` : '/account')} />
                </>
              )}
            </Card>
          )}
          {!organizer && t.status !== 'draft' && status.text !== 'Final' && (
            <Card>
              <Label>Judges needed</Label>
              {myJudging ? (
                <Body>
                  {myJudging.status === 'approved' ? "You're confirmed to judge. Your trials appear under Me once rounds are paired." : myJudging.status === 'pending' ? 'Thanks for volunteering. The organizer will confirm you.' : 'The organizer has a full judging pool for this one.'}
                </Body>
              ) : (
                <>
                  <Body muted>Attorneys, judges, and alumni can volunteer to score trials right from their phone.</Body>
                  <Button title={me ? 'Volunteer to judge' : 'Sign in to volunteer'} kind="secondary" onPress={() => router.push(me ? `/tournament/judge?id=${t.id}` : '/account')} />
                </>
              )}
            </Card>
          )}
          <Card>
            <Label>Format</Label>
            <Body>
              {t.prelimRounds} preliminary rounds · {t.ballotsPerRound} judges per trial · {t.witnessesPerSide} witnesses per side
            </Body>
            {elimTeamsOf(t) > 0 && <Body>{`Then ${ELIM_OPTIONS.find((o) => o.teams === elimTeamsOf(t))?.label.toLowerCase()}: the top ${elimTeamsOf(t)} teams break, seeded from the prelims.`}</Body>}
            <Body>
              {describePairing(t)}
            </Body>
            <Label style={{ marginTop: space.sm }}>Score sheet</Label>
            <Body>{describeScoring(t.witnessesPerSide, scoringOf(t))}</Body>
            <Body muted>{sheetSummary(scoringOf(t))}</Body>
            <Label style={{ marginTop: space.sm }}>Host</Label>
            <Body>{t.hostName}</Body>
            {t.description ? (
              <>
                <Label style={{ marginTop: space.sm }}>About</Label>
                <Body>{t.description}</Body>
              </>
            ) : null}
          </Card>
          <RulesCard rules={t.rules ?? {}} custom={t.customRules ?? ''} />
          {cs && (
            <Card onPress={() => router.push(`/case/${cs.id}`)}>
              <Label>Case</Label>
              <Mono muted>{cs.docket}</Mono>
              <H2>{cs.title}</H2>
            </Card>
          )}
          {!organizer && <ReportButton kind="tournament" targetId={t.id} what="competition" />}
          {isAdminFor(me, t.level) && t.status !== 'draft' && (
            <Card>
              <Label>Site admin</Label>
              <Body muted>{t.hidden ? 'Taken down: hidden from everyone but its organizers and the admins, and left out of the ELO ratings.' : 'Taking it down hides it from everyone but its organizers and the admins, and leaves it out of the ELO ratings. Use it for test runs and fakes.'}</Body>
              <Button small kind={t.hidden ? 'secondary' : 'danger'} title={t.hidden ? 'Put it back' : 'Take it down'} onPress={async () => { await backend.admin.setListing(t.id, { hidden: !t.hidden }); await refresh(); }} />
            </Card>
          )}
          {!organizer && me?.isOwner && <ArchiveAndDelete t={t} />}
        </>
      )}

      {tab === 'manage' && organizer && (
        <>
          {organizer && !locked && (t.status === 'registration_open' || t.status === 'registration_closed') && t.registrationDeadline >= todayLocal() && (
            <Card>
              <Label>Registration</Label>
              <Body muted>
                {t.status === 'registration_open'
                  ? `Open until ${fmtDate(t.registrationDeadline)}. Close it early if you are full or need to stop new entries.`
                  : `Closed early. You can reopen it until ${fmtDate(t.registrationDeadline)}.`}
              </Body>
              <Button
                small
                kind={t.status === 'registration_open' ? 'secondary' : 'primary'}
                title={t.status === 'registration_open' ? 'Close registration now' : 'Reopen registration'}
                onPress={() => save('tournaments', { ...t, status: t.status === 'registration_open' ? 'registration_closed' : 'registration_open' })}
              />
            </Card>
          )}
          {organizer && <ResultsControls t={t} />}
          {organizer && !locked && (
            <View style={{ gap: space.sm }}>
              <Button title="Edit competition" kind="secondary" onPress={() => router.push(`/tournament/new?id=${t.id}`)} />
              {t.powerStyle === 'amta' && t.pairingMethod === 'power' && <Button title="Tab room: team numbers and coin flips" kind="secondary" onPress={() => router.push(`/tournament/tabroom?id=${t.id}`)} />}
              <Button title="Post a bulletin to teams" kind="secondary" onPress={() => router.push(`/bulletin/new?tournamentId=${t.id}`)} />
            </View>
          )}
          <ArchiveAndDelete t={t} />
        </>
      )}
      {tab === 'teams' && <TeamsTab t={t} regs={regs} organizer={organizer} />}
      {tab === 'pairings' && <PairingsTab t={t} matches={matches} />}
      {tab === 'grid' && <GridTab t={t} matches={matches} />}
      {tab === 'standings' && <StandingsTab t={t} matches={matches} />}
      {tab === 'judges' && organizer && <JudgesTab t={t} matches={matches} />}
    </Screen>
  );
}

function TabBar({ tabs, value, onChange }: { tabs: { id: Tab; label: string }[]; value: Tab; onChange: (t: Tab) => void }) {
  const c = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, borderBottomWidth: 1, borderBottomColor: c.line }} contentContainerStyle={{ gap: space.xs }}>
      {tabs.map((x) => {
        const on = x.id === value;
        return (
          <Pressable key={x.id} onPress={() => onChange(x.id)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={{ paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 3, marginBottom: -1, borderBottomColor: on ? c.accent : 'transparent' }}>
            <Text style={{ color: on ? c.ink : c.muted, fontFamily: display.bold, fontWeight: '700', fontSize: 17, letterSpacing: 0.8, textTransform: 'uppercase' }}>{x.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Organizers (and the owner) archive; only the owner deletes. The database checks both (migration 0022). */
function ArchiveAndDelete({ t }: { t: Tournament }) {
  const { me, backend, refresh } = useStore();
  const c = useTheme();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try {
      await f();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <Label>Archive</Label>
      <Body muted>
        {t.archivedAt
          ? `Archived on ${fmtDate(t.archivedAt.slice(0, 10))}. It is off the main lists and on the Archive page. Its results still count toward the ELO ratings.`
          : 'Archiving takes it off the main lists and moves it to the Archive page. Nothing is lost: its page and results stay, and they still count toward the ELO ratings. You can bring it back any time.'}
      </Body>
      <Button
        small
        kind="secondary"
        disabled={busy}
        title={t.archivedAt ? 'Bring it back' : 'Archive this competition'}
        onPress={() => run(async () => { await backend.archiveCompetition(t.id, !t.archivedAt); await refresh(); })}
      />
      {me?.isOwner && (
        <>
          <Label style={{ marginTop: space.sm }}>Delete (owner only)</Label>
          <Body muted>
            Deletes it for everyone, with its teams, pairings, ballots, chat and alerts. Its results come out of the ELO
            ratings. This can't be undone in the app.
          </Body>
          {confirm ? (
            <Row>
              <Button
                small
                kind="danger"
                disabled={busy}
                title="Yes, delete it for good"
                onPress={() => run(async () => {
                  await backend.deleteCompetition(t.id);
                  router.replace('/competitions');
                  await refresh();
                })}
              />
              <Button small kind="ghost" title="Keep it" onPress={() => setConfirm(false)} />
            </Row>
          ) : (
            <Button small kind="danger" title="Delete this competition" onPress={() => setConfirm(true)} />
          )}
        </>
      )}
      {err && <Body style={{ color: c.bad }}>{err}</Body>}
    </Card>
  );
}

function ResultsControls({ t }: { t: Tournament }) {
  const { save, me, data } = useStore();
  const [confirm, setConfirm] = useState(false);
  if (isLocked(t, todayLocal()))
    return (
      <Card>
        <Label>Final and locked</Label>
        <Body>
          {t.finalizedAt ? `You finalized this competition on ${fmtDateTime(t.finalizedAt)}.` : `This competition locked automatically ${AUTO_LOCK_DAYS} days after its last day.`} Teams,
          pairings, ballots, and results can no longer be changed by anyone. It is kept in the archive.
        </Body>
      </Card>
    );
  return (
    <>
    <BallotReturnControls t={t} data={data} />
    <Card>
      <Label>Results</Label>
      {t.resultsPublished ? (
        <>
          <Body>Results are public. Standings count toward the season rankings.</Body>
          <Button
            small
            kind="secondary"
            title={t.ballotsReturned ? 'Stop returning ballots to teams' : 'Return ballots to teams'}
            onPress={() => save('tournaments', { ...t, ballotsReturned: !t.ballotsReturned })}
          />
          <Body muted>{t.ballotsReturned ? 'Each team can see the score sheets from its own trials.' : 'Teams see standings and win/loss, but not individual score sheets.'}</Body>
          <Button small kind="ghost" title="Unpublish results" onPress={() => save('tournaments', { ...t, resultsPublished: false, ballotsReturned: false })} />
          <Label style={{ marginTop: space.sm }}>Finalize</Label>
          <Body muted>
            Finalizing locks everything permanently, for you too. If you don't, it locks on its own on {fmtDate(autoLockDate(t))}.
          </Body>
          {confirm ? (
            <Row>
              <Button small kind="danger" title="Yes, lock it for good" onPress={() => save('tournaments', { ...t, finalizedAt: nowLocal(), status: 'final' })} />
              <Button small kind="ghost" title="Not yet" onPress={() => setConfirm(false)} />
            </Row>
          ) : (
            <Button small kind="secondary" title="Finalize results" onPress={() => setConfirm(true)} />
          )}
        </>
      ) : (
        <>
          <Body muted>Only you can see scores and standings. Judges see only their own ballots.</Body>
          <Button
            title="Publish results"
            onPress={async () => {
              await save('tournaments', { ...t, resultsPublished: true, status: t.endDate < nowLocal().slice(0, 10) ? 'final' : t.status });
              await save('bulletins', {
                id: newId('b'), level: t.level, tournamentId: t.id, caseId: null, kind: 'results',
                title: `${t.name}: results posted`, body: 'Final standings are in the app.', postedAt: nowLocal(), postedBy: me?.id ?? '',
              });
            }}
          />
        </>
      )}
    </Card>
    </>
  );
}

const RELEASE_OPTIONS: { id: BallotRelease; label: string; body: string }[] = [
  { id: 'end', label: 'After the competition', body: 'Teams get their ballots when you publish results and return them.' },
  { id: 'round', label: 'After each round', body: 'You return each round when it is done. Results and standings stay private until you publish.' },
  { id: 'auto', label: 'Automatically', body: 'Each trial goes back to both teams as soon as all its ballots are in.' },
];

/** When teams get their own score sheets back: after the competition, round by round, or as each trial finishes. */
function BallotReturnControls({ t, data }: { t: Tournament; data: AppData | null }) {
  const { save } = useStore();
  const mode = t.ballotRelease ?? 'end';
  const through = t.ballotsReturnedThrough ?? 0;
  const rounds = [...new Set((data?.matches ?? []).filter((m) => m.tournamentId === t.id).map((m) => m.round))].sort((a, b) => a - b);
  const next = rounds.find((r) => r > through);
  const option = RELEASE_OPTIONS.find((o) => o.id === mode)!;
  return (
    <Card>
      <Label>Return ballots to teams</Label>
      <Chips value={mode} options={RELEASE_OPTIONS} onChange={(v) => save('tournaments', { ...t, ballotRelease: v })} />
      <Body muted>{option.body} Once a team can see a ballot, its judge can no longer change it. You still can.</Body>
      {mode === 'round' && (
        <>
          {through > 0 && <Body>{through === 1 ? `${roundName(t, 1)} ballots are back with the teams.` : `Ballots through ${roundName(t, through)} are back with the teams.`}</Body>}
          {next !== undefined ? (
            <Button small title={`Return ${roundName(t, next)} ballots`} onPress={() => save('tournaments', { ...t, ballotsReturnedThrough: next })} />
          ) : (
            <Body muted>{rounds.length ? 'Every round so far is returned.' : 'Pair a round first.'}</Body>
          )}
        </>
      )}
    </Card>
  );
}

function MatchLine({ side, kind, name, ballots, won }: { side: 'p' | 'd'; kind?: 'civil' | 'criminal'; name: string; ballots: number | null; won: boolean }) {
  const c = useTheme();
  return (
    <Row style={{ flexWrap: 'nowrap' }}>
      <SideTag side={side} kind={kind} />
      <Body style={{ flex: 1, fontWeight: won ? '800' : '500' }} numberOfLines={1}>
        {name}
      </Body>
      {ballots !== null && <Mono style={{ color: won ? c.good : c.muted, fontWeight: '700' }}>{ballotsText(ballots)}</Mono>}
    </Row>
  );
}

function PairingsTab({ t, matches }: { t: Tournament; matches: Match[] }) {
  const { data, me } = useStore();
  if (!data) return null;
  const organizer = isOrganizer(t, me);
  const editable = canChange(t, me, todayLocal());
  const showResult = resultsVisible(t, me);
  const cs = data.cases.find((c) => c.id === t.caseId);
  const rounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => a - b);
  const nextRound = rounds.length ? Math.max(...rounds) + 1 : 1;
  const approved = data.registrations.filter((r) => r.tournamentId === t.id && r.status === 'approved').length;
  const prev = matches.filter((m) => m.round === nextRound - 1);
  const missing = prev.reduce((n, m) => n + Math.max(0, t.ballotsPerRound - data.ballots.filter((b) => b.matchId === m.id).length), 0);
  return (
    <>
      {editable && nextRound <= lastRoundOf(t) && approved >= 2 && (
        <View style={{ gap: 6 }}>
          <Button
            title={`Pair ${isElimRound(t, nextRound) ? `the ${roundName(t, nextRound).toLowerCase()}` : `Round ${nextRound}`}${nextRound <= t.randomRounds ? ' (random draw)' : ''}`}
            onPress={() => router.push(`/tournament/pair?id=${t.id}&round=${nextRound}`)}
          />
          {missing > 0 && <Body muted>{`${missing} ballot${missing === 1 ? ' is' : 's are'} still out from ${roundName(t, nextRound - 1)}. ${isElimRound(t, nextRound) || (t.pairingMethod === 'power' && nextRound > t.randomRounds) ? 'Pairing waits on results, so it\'s best to pair once they\'re in.' : ''}`}</Body>}
        </View>
      )}
      {rounds.length === 0 ? (
        <Empty title="No rounds posted yet" body="Pairings, courtrooms, sides, and start times appear here as soon as the organizer posts them." />
      ) : (
        rounds.map((round) => {
          const bye = t.byes?.[String(round)];
          const elim = isElimRound(t, round);
          return (
            <View key={round} style={{ gap: space.sm }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Label>{roundName(t, round)}</Label>
                {editable && <Button small kind="ghost" title="Change" onPress={() => router.push(`/tournament/pair?id=${t.id}&round=${round}`)} />}
              </Row>
              {matches
                .filter((m) => m.round === round)
                .map((m) => {
                  const r = resultFor(m.id, data.ballots);
                  const ballotsIn = data.ballots.filter((b) => b.matchId === m.id).length;
                  const mine = !!me && m.judgeIds.includes(me.id);
                  const eo = elim ? elimOutcome(m, data.ballots, t.ballotsPerRound) : null;
                  const won = (side: 'p' | 'd') => showResult && (eo ? eo.winner === (side === 'p' ? m.pTeamId : m.dTeamId) : r.trialWinner === side);
                  return (
                    <Card key={m.id} onPress={() => router.push(`/match/${m.id}`)}>
                      <Row style={{ justifyContent: 'space-between' }}>
                        <Body muted style={{ fontSize: 13 }}>
                          {m.courtroom} · {fmtTime(m.startsAt)}
                        </Body>
                        {organizer ? (
                          eo?.needsDecision ? <Pill text="Split: you decide" tone="bad" /> : <Pill text={`${ballotsIn}/${t.ballotsPerRound} ballots · ${m.judgeIds.length} judges`} tone={ballotsIn >= t.ballotsPerRound ? 'good' : 'warn'} />
                        ) : mine ? (
                          <Pill text="You're judging" tone="accent" />
                        ) : null}
                      </Row>
                      <MatchLine side="p" kind={cs?.kind} name={teamName(data.teams, m.pTeamId)} ballots={showResult && r.winner ? r.pBallots : null} won={won('p')} />
                      <MatchLine side="d" kind={cs?.kind} name={teamName(data.teams, m.dTeamId)} ballots={showResult && r.winner ? r.dBallots : null} won={won('d')} />
                    </Card>
                  );
                })}
              {bye && !elim && <Body muted>{`Bye: ${teamName(data.teams, bye)}`}</Body>}
            </View>
          );
        })
      )}
    </>
  );
}

/** Every competing team, with its side, opponent, and courtroom in each round. */
function GridTab({ t, matches }: { t: Tournament; matches: Match[] }) {
  const { data, me } = useStore();
  const c = useTheme();
  if (!data) return null;
  const showResult = resultsVisible(t, me);
  const cs = data.cases.find((x) => x.id === t.caseId);
  const teamIds = data.registrations.filter((r) => r.tournamentId === t.id && r.status === 'approved').map((r) => r.teamId);
  if (teamIds.length === 0) return <Empty title="No confirmed teams yet" body="Each team's rounds, sides, and opponents appear here once teams are confirmed and rounds are paired." />;
  const paired = new Set(matches.map((m) => m.round));
  // Every prelim round, and elimination rounds once they're paired.
  const rounds = Array.from({ length: lastRoundOf(t) }, (_, i) => i + 1).filter((r) => r <= t.prelimRounds || paired.has(r));
  const sorted = [...teamIds].sort((a, b) => teamName(data.teams, a).localeCompare(teamName(data.teams, b)));
  const mineFirst = me ? [...sorted.filter((x) => me.teamIds.includes(x)), ...sorted.filter((x) => !me.teamIds.includes(x))] : sorted;
  return (
    <>
      <Body muted>{teamIds.length} teams competing. Your teams are listed first.</Body>
      {mineFirst.map((tid) => {
        const team = data.teams.find((x) => x.id === tid);
        const program = data.programs.find((p) => p.id === team?.programId);
        return (
          <Card key={tid}>
            <Row style={{ justifyContent: 'space-between' }}>
              <H2>{team?.name ?? 'Unknown team'}</H2>
              {me?.teamIds.includes(tid) && <Pill text="Your team" tone="accent" />}
            </Row>
            <Body muted>{program?.name}</Body>
            {rounds.map((round) => {
              const m = matches.find((x) => x.round === round && (x.pTeamId === tid || x.dTeamId === tid));
              if (!m)
                return (
                  <Row key={round} style={{ flexWrap: 'nowrap', borderTopWidth: 1, borderTopColor: c.line, paddingTop: 6 }}>
                    <Mono muted style={{ width: 28 }}>{isElimRound(t, round) ? roundName(t, round).slice(0, 1) : `R${round}`}</Mono>
                    <Body muted>{!paired.has(round) ? 'Not paired yet' : isElimRound(t, round) ? '—' : t.byes?.[String(round)] === tid ? 'Bye (counts as a win)' : 'Not playing'}</Body>
                  </Row>
                );
              const side = m.pTeamId === tid ? 'p' : 'd';
              const opp = side === 'p' ? m.dTeamId : m.pTeamId;
              const r = resultFor(m.id, data.ballots);
              const eo = isElimRound(t, round) ? elimOutcome(m, data.ballots, t.ballotsPerRound) : null;
              const outcome = !showResult ? null : eo ? (eo.winner ? (eo.winner === tid ? 'W' : 'L') : null) : r.trialWinner ? (r.trialWinner === 'tie' ? 'T' : r.trialWinner === side ? 'W' : 'L') : null;
              return (
                <Pressable key={round} onPress={() => router.push(`/match/${m.id}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 6 }}>
                  <Mono muted style={{ width: 28 }}>{isElimRound(t, round) ? roundName(t, round).slice(0, 1) : `R${round}`}</Mono>
                  <SideTag side={side} kind={cs?.kind} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Body numberOfLines={1}>vs {teamName(data.teams, opp)}</Body>
                    <Body muted style={{ fontSize: 12 }}>
                      {m.courtroom} · {fmtDate(m.startsAt)} {fmtTime(m.startsAt)}
                    </Body>
                  </View>
                  {outcome && <Text style={{ fontWeight: '800', color: outcome === 'W' ? c.good : outcome === 'L' ? c.bad : c.muted }}>{outcome}</Text>}
                </Pressable>
              );
            })}
          </Card>
        );
      })}
    </>
  );
}

function StandingsTab({ t, matches }: { t: Tournament; matches: Match[] }) {
  const { data, me } = useStore();
  const [tabNote, setTabNote] = useState<string | null>(null);
  if (!data) return null;
  const exportTab = async () => {
    const csv = tabSummaryCsv(t, tabSummary(t, matches, data.ballots, data.teams));
    const file = `${t.name.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'competition'}-tab-summary.csv`;
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = file;
      a.click();
      URL.revokeObjectURL(url);
      setTabNote('Downloaded the tab summary.');
    } else {
      await Clipboard.setStringAsync(csv);
      setTabNote('Copied the tab summary as CSV. Paste it into a spreadsheet or an email.');
    }
  };
  const s = prelimStandings(t, matches, data.ballots);
  const scored = matches.filter((m) => m.round <= t.prelimRounds && data.ballots.some((b) => b.matchId === m.id));
  const places = elimTeamsOf(t) > 0 && matches.some((m) => isElimRound(t, m.round)) ? finalPlaces(t, matches, data.ballots) : null;
  const lastRound = scored.reduce((a, m) => Math.max(a, m.round), 0);
  const inRound = data.ballots.filter((b) => matches.some((m) => m.id === b.matchId && m.round === lastRound)).length;
  const dueRound = matches.filter((m) => m.round === lastRound).length * t.ballotsPerRound;
  return (
    <>
      {isOrganizer(t, me) && !t.resultsPublished && <Body muted>Only you can see these standings until you publish results from the Overview tab.</Body>}
      {s.length > 0 && (
        <Row>
          {!t.resultsPublished && <Pill text="Live" tone="good" />}
          <Body muted style={{ flex: 1 }}>
            {`Ranked by ${pairingSettings(t).rankBy === 'amta' ? 'ballots, CS (opponents\' ballots), point differential (AMTA)' : (t.rankBy ?? 'ballots') === 'ballots' ? 'ballots won' : 'trials won'} · Round ${lastRound}: ${inRound} of ${dueRound} ballots in`}
          </Body>
        </Row>
      )}
      {places && (
        <Card>
          <H2>Final places</H2>
          {places.slice(0, elimTeamsOf(t)).map((p) => (
            <Row key={p.teamId} style={{ flexWrap: 'nowrap' }}>
              <Mono muted style={{ width: 32 }}>{ordinal(p.place)}</Mono>
              <Body style={{ flex: 1, fontWeight: p.place === 1 ? '800' : '500' }} numberOfLines={1}>{teamName(data.teams, p.teamId)}</Body>
              <Body muted>{FINISH_LABEL[p.finish] ?? ''}</Body>
            </Row>
          ))}
          <Body muted>Teams that didn't break follow in their preliminary order below. Final places are what count toward the ELO ratings.</Body>
        </Card>
      )}
      {places && <Label>Preliminary rounds</Label>}
      {s.length === 0 ? (
        <Empty title="No scores yet" body="Standings fill in as ballots come in." />
      ) : (
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <StandingsTable standings={s} teams={data.teams} onTeam={(tid) => router.push(`/team/${tid}`)} />
        </Card>
      )}
      {s.length > 0 && (
        <Card>
          <H2>Tab summary</H2>
          <Body muted>Every team's side, opponent and ballots for each round (W or L with the point differential on each ballot), then ballots won, CS, OCS and PD, in the layout AMTA hosts post after a tournament.</Body>
          <Button small kind="secondary" title={Platform.OS === 'web' ? 'Download tab summary (CSV)' : 'Copy tab summary (CSV)'} onPress={exportTab} />
          {tabNote && <Body muted>{tabNote}</Body>}
        </Card>
      )}
    </>
  );
}

function TeamsTab({ t, regs, organizer }: { t: Tournament; regs: Registration[]; organizer: boolean }) {
  const { data, save, me } = useStore();
  if (!data) return null;
  const invitational = t.entryType === 'invitational';
  const order: RegistrationStatus[] = ['pending', 'approved', 'waitlisted', 'declined', 'withdrawn'];
  const visible = organizer ? regs : regs.filter((r) => r.status === 'approved');
  if (visible.length === 0)
    return <Empty title="No teams yet" body={invitational ? 'Invited teams appear here.' : 'Teams appear here once they register and the organizer confirms them.'} />;
  return (
    <>
      {order.map((st) => {
        const group = visible.filter((r) => r.status === st);
        if (group.length === 0) return null;
        return (
          <View key={st} style={{ gap: space.sm }}>
            <Label>
              {regLabel(st, invitational)} · {group.length}
            </Label>
            {group.map((r) => {
              const team = data.teams.find((x) => x.id === r.teamId);
              const program = data.programs.find((p) => p.id === team?.programId);
              return (
                <Card key={r.id}>
                  <H2>{team?.name ?? 'Unknown team'}</H2>
                  <Body muted>{program?.name}</Body>
                  <TeamRoster t={t} r={r} programId={program?.id} organizer={organizer} mine={!!me && (r.submittedBy === me.id || me.teamIds.includes(r.teamId))} canEdit={!!me && (organizer || r.submittedBy === me.id || !!me.coachOf?.includes(r.teamId))} />
                  {organizer && (
                    <>
                      {r.note ? <Body>“{r.note}”</Body> : null}
                      <Body muted>
                        {r.contactName} · {r.contactEmail}
                      </Body>
                      {!isLocked(t, todayLocal()) && <Row>
                        {r.status !== 'approved' && <Button small title={invitational ? 'Invite' : 'Confirm'} onPress={() => save('registrations', { ...r, status: 'approved' })} />}
                        {r.status !== 'waitlisted' && <Button small kind="secondary" title={invitational ? 'Alternate' : 'Waitlist'} onPress={() => save('registrations', { ...r, status: 'waitlisted' })} />}
                        {r.status !== 'declined' && r.status !== 'withdrawn' && <Button small kind="ghost" title={r.status === 'approved' ? 'Remove' : 'Decline'} onPress={() => save('registrations', { ...r, status: 'declined' })} />}
                      </Row>}
                    </>
                  )}
                </Card>
              );
            })}
          </View>
        );
      })}
    </>
  );
}

/** A team's roster on the Teams tab: the organizer and the team always see it; everyone else once results are public (never for high school). */
function TeamRoster({ t, r, programId, organizer, mine, canEdit }: { t: Tournament; r: Registration; programId?: string; organizer: boolean; mine: boolean; canEdit: boolean }) {
  const { data } = useStore();
  const [open, setOpen] = useState(false);
  if (!data) return null;
  const publicRoster = t.resultsPublished && t.level !== 'high_school';
  if (!organizer && !mine && !publicRoster) return null;
  const entries = data.rosterEntries.filter((e) => e.registrationId === r.id);
  const students = entries.filter((e) => e.role === 'student').length;
  const editable = canEdit && !isLocked(t, todayLocal()) && r.status !== 'declined' && r.status !== 'withdrawn';
  return (
    <View style={{ gap: space.sm }}>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Body muted>{`${open ? 'Hide' : 'Show'} roster · ${students} student${students === 1 ? '' : 's'}`}</Body>
      </Pressable>
      {open && <RosterList entries={entries} programId={programId} linked={t.resultsPublished} kind={data.cases.find((c) => c.id === t.caseId)?.kind} />}
      {open && editable && <Button small kind="secondary" title="Edit roster" onPress={() => router.push(`/tournament/roster?reg=${r.id}`)} />}
    </View>
  );
}

/** Individual awards. The organizer adds and edits them; everyone sees them with the results. */
function AwardsCard({ t, organizer, locked }: { t: Tournament; organizer: boolean; locked: boolean }) {
  const { data } = useStore();
  const c = useTheme();
  if (!data) return null;
  const awards = data.awards
    .filter((a) => a.tournamentId === t.id)
    .sort((a, b) => a.kind.localeCompare(b.kind) || (a.place ?? 99) - (b.place ?? 99));
  if (!organizer && (!t.resultsPublished || awards.length === 0)) return null;
  const canEdit = organizer && !locked;
  return (
    <Card>
      <Label>Individual awards</Label>
      {awards.length === 0 && <Body muted>Add best advocate, best witness and any other awards. They count toward each school's and student's stats once you publish results.</Body>}
      {awards.map((a) => (
        <Pressable key={a.id} disabled={!canEdit} onPress={() => router.push(`/tournament/award?t=${t.id}&id=${a.id}`)} accessibilityRole={canEdit ? 'button' : undefined}>
          <Body>
            <Text style={{ fontWeight: '700', color: c.ink }}>{awardTitle(a)}</Text>
            {` · ${a.recipient}, ${teamName(data.teams, a.teamId)}`}
          </Body>
        </Pressable>
      ))}
      {canEdit && <Button small kind="secondary" title="Give an award" onPress={() => router.push(`/tournament/award?t=${t.id}`)} />}
      {organizer && !t.resultsPublished && awards.length > 0 && <Body muted>Only you see these until you publish results.</Body>}
    </Card>
  );
}

function JudgesTab({ t, matches }: { t: Tournament; matches: Match[] }) {
  const { data, save } = useStore();
  if (!data) return null;
  const signups = data.judgeSignups.filter((j) => j.tournamentId === t.id);
  const rounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => a - b);
  return (
    <>
      <AskForJudges t={t} confirmed={signups.filter((j) => j.status === 'approved').length} />
      {rounds.length > 0 && <Label>Coverage</Label>}
      {rounds.map((round) => {
        const rm = matches.filter((m) => m.round === round);
        const need = rm.length * t.ballotsPerRound;
        const have = rm.reduce((n, m) => n + Math.min(m.judgeIds.length, t.ballotsPerRound), 0);
        return (
          <Card key={round} style={{ paddingVertical: space.md }}>
            <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
              <Body style={{ fontWeight: '600' }}>{roundName(t, round)}</Body>
              <Pill text={`${have} of ${need} seats filled`} tone={have >= need ? 'good' : 'warn'} />
            </Row>
            {have < need && !isLocked(t, todayLocal()) && (
              <Button
                small
                kind="secondary"
                title="Fill open seats automatically"
                onPress={async () => {
                  for (const m of autoAssign(round, t, data)) await save('matches', m);
                }}
              />
            )}
          </Card>
        );
      })}
      <JudgeList title="Waiting for your OK" list={signups.filter((j) => j.status === 'pending')} data={data} />
      <JudgeList title="Confirmed judges" list={signups.filter((j) => j.status === 'approved')} data={data} />
      <JudgeList title="Declined" list={signups.filter((j) => j.status === 'declined')} data={data} />
      {signups.length === 0 && <Empty title="No judges yet" body="Judges volunteer from this competition's page. Share it with your attorney and alumni network." />}
    </>
  );

  function JudgeList({ title, list, data }: { title: string; list: typeof signups; data: AppData }) {
    if (list.length === 0) return null;
    return (
      <View style={{ gap: space.sm }}>
        <Label style={{ marginTop: space.sm }}>
          {title} · {list.length}
        </Label>
        {list.map((j) => {
          const assigned = data.matches.filter((m) => m.tournamentId === t.id && m.judgeIds.includes(j.userId)).length;
          return (
            <Card key={j.id}>
              <H2>{j.name}</H2>
              <Body muted>
                {BACKGROUND_LABEL[j.background]} · available Round{j.rounds.length === 1 ? '' : 's'} {j.rounds.join(', ')}
                {assigned ? ` · ${assigned} trial${assigned === 1 ? '' : 's'} assigned` : ''}
              </Body>
              {j.conflicts ? <Body muted>Conflicts: {j.conflicts}</Body> : null}
              {!isLocked(t, todayLocal()) && <Row>
                {j.status !== 'approved' && <Button small title="Confirm" onPress={() => save('judgeSignups', { ...j, status: 'approved' })} />}
                {j.status !== 'declined' && <Button small kind="ghost" title="Decline" onPress={() => save('judgeSignups', { ...j, status: 'declined' })} />}
              </Row>}
            </Card>
          );
        })}
      </View>
    );
  }
}

function RulesCard({ rules, custom }: { rules: RuleSet; custom: string }) {
  const groups = describeRules(rules);
  const extra = custom.split('\n').map((l) => l.trim()).filter(Boolean);
  if (groups.length === 0 && extra.length === 0) return null;
  return (
    <Card>
      <H2>Competition rules</H2>
      {groups.map((g) => (
        <View key={g.group} style={{ gap: 2, marginTop: space.xs }}>
          <Label>{g.group}</Label>
          {g.lines.map((l) => (
            <Body key={l}>• {l}</Body>
          ))}
        </View>
      ))}
      {extra.length > 0 && (
        <View style={{ gap: 2, marginTop: space.xs }}>
          <Label>Also</Label>
          {extra.map((l, i) => (
            <Body key={i}>• {l}</Body>
          ))}
        </View>
      )}
    </Card>
  );
}

const FINISH_LABEL: Record<string, string> = { winner: 'Champion', finalist: 'Finalist', semifinalist: 'Semifinalist', quarterfinalist: 'Quarterfinalist', octofinalist: 'Octofinalist' };
const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

function sheetSummary(scoring: ScoringSetup) {
  const parts = SHEET_PARTS.filter((p) => scoring.parts.includes(p.id)).map((p) => p.label);
  return [...parts, ...scoring.extra].join(', ');
}

/** Organizer posts a call for judges; volunteers who judge in this circuit get an alert. */
function AskForJudges({ t, confirmed }: { t: Tournament; confirmed: number }) {
  const { data, me, save } = useStore();
  const [open, setOpen] = useState(false);
  const teamsIn = Math.max(2, data?.registrations.filter((r) => r.tournamentId === t.id && r.status === 'approved').length ?? 2);
  // Ballots to cover: every prelim trial, plus one trial fewer than the teams that break (8 teams: 4 + 2 + 1).
  const need = (t.prelimRounds * Math.ceil(teamsIn / 2) + Math.max(0, elimTeamsOf(t) - 1)) * t.ballotsPerRound;
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const last = data?.bulletins.filter((b) => b.tournamentId === t.id && b.kind === 'judges_needed').sort((a, b) => b.postedAt.localeCompare(a.postedAt))[0];
  if (!open)
    return (
      <Card>
        <H2>Need more judges?</H2>
        <Body muted>
          {confirmed} confirmed. Post a call and everyone who volunteers to judge {LEVELS.find((l) => l.id === t.level)!.label.toLowerCase()} competitions gets an alert, with a button to sign up.
        </Body>
        {last && <Body muted>{`Last call posted ${fmtDateTime(last.postedAt.slice(0, 16))}.`}</Body>}
        <Button title="Ask for judges" kind="secondary" onPress={() => {
          setBody(`We need judges for ${lastRoundOf(t)} rounds, ${fmtRange(t.startDate, t.endDate)}${t.city ? ` in ${t.city}` : ''}. About ${Math.max(0, need - confirmed)} more ballots to cover. Practitioners, judges, and alumni welcome.`);
          setOpen(true);
        }} />
      </Card>
    );
  return (
    <Card>
      <H2>Ask for judges</H2>
      <Field label="Message to volunteers" value={body} onChangeText={setBody} multiline maxLength={1000} />
      <Button
        title={busy ? 'Posting…' : 'Post the call'}
        disabled={busy || !body.trim()}
        onPress={async () => {
          setBusy(true);
          await save('bulletins', { id: newId('bl'), level: t.level, tournamentId: t.id, caseId: null, kind: 'judges_needed', title: `Judges needed: ${t.name}`, body: body.trim(), postedAt: nowLocal(), postedBy: me!.id });
          setBusy(false);
          setOpen(false);
        }}
      />
      <Button title="Cancel" kind="ghost" onPress={() => setOpen(false)} />
    </Card>
  );
}
