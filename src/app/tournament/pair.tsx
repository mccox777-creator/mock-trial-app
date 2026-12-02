import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Body, Button, Card, Field, H2, Label, Loading, Pill, Row, Screen, Segmented, SideTag } from '../../components/ui';
import { DateTimeField, daysBetween } from '../../components/DateField';
import { newId, useStore } from '../../lib/store';
import { describePairing, pairingSettings, suggestPairings, teamName } from '../../lib/scoring';
import { autoAssign, hasConflict, isLocked } from '../../lib/judging';
import { elimDraw, isElimRound, lastRound, prelimMatches, roundName, tiedAtCutoff } from '../../lib/elims';
import type { AppData, CoinFace, Match, Tournament } from '../../lib/types';
import { fmtDateTime, isValidDateTime, nextRoundTime, nowLocal, todayLocal } from '../../lib/format';
import { radius, space, useTheme } from '../../lib/theme';

/** One trial on this screen: an existing one being edited (matchId set) or a new one. */
interface Slot {
  key: string;
  matchId?: string;
  courtroom: string;
  /** Empty: the round's start time. */
  startsAt: string;
  pTeamId: string;
  dTeamId: string;
  judgeIds: string[];
  /** Ballots are in, so the teams can't change. */
  scored: boolean;
}

type Pick = { slot: number; side: 'p' | 'd' } | { sit: string };

const letter = (i: number) => (i < 26 ? `Courtroom ${String.fromCharCode(65 + i)}` : `Courtroom ${i + 1}`);

/**
 * Pair a new round, or fix one already posted: move teams between trials, swap sides, rename courtrooms, change
 * times, take a trial out, or delete the whole round. Trials with ballots in keep their teams.
 */
export default function PairRoundScreen() {
  const { id, round: roundParam } = useLocalSearchParams<{ id: string; round: string }>();
  const round = Number(roundParam) || 1;
  const { data, me, canManage } = useStore();
  const t = data?.tournaments.find((x) => x.id === id);
  if (!data) return <Loading />;
  if (!t || !me || !canManage(t) || isLocked(t, todayLocal())) return <Screen><Body>Only the organizer can pair rounds, and only before the competition locks.</Body></Screen>;
  if (round > lastRound(t)) return <Screen><Body>{`This competition has ${lastRound(t)} rounds in all.`}</Body></Screen>;
  return <PairRound key={`${t.id}-${round}`} t={t} round={round} data={data} />;
}

function PairRound({ t, round, data }: { t: Tournament; round: number; data: AppData }) {
  const { me, save, remove } = useStore();
  const c = useTheme();
  const elim = isElimRound(t, round);
  const name = roundName(t, round);
  const mine = data.matches.filter((m) => m.tournamentId === t.id);
  const existing = mine.filter((m) => m.round === round).sort((a, b) => a.courtroom.localeCompare(b.courtroom, undefined, { numeric: true }));
  const editing = existing.length > 0;
  const confirmed = data.registrations.filter((r) => r.tournamentId === t.id && r.status === 'approved').map((r) => r.teamId);
  const scoredIds = new Set(data.ballots.map((b) => b.matchId));
  const prevRooms = mine.filter((m) => m.round === round - 1).map((m) => m.courtroom).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const roomName = (i: number) => prevRooms[i] ?? letter(i);

  const [seed, setSeed] = useState(round * 31);
  // AMTA Round 3 (and other odd power rounds): the tab room flips a coin for sides after impermissibles are fixed.
  const amta = pairingSettings(t).powerStyle === 'amta' && !elim;
  const sideCoinRound = amta && round >= 3 && round % 2 === 1;
  const [sideCoin, setSideCoin] = useState<CoinFace | null>(t.coinFlips?.[String(round)] ?? null);
  const numberOf = (tid: string) => t.teamNumbers?.[tid];
  const label = (tid: string) => (numberOf(tid) ? `${numberOf(tid)} ${teamName(data.teams, tid)}` : teamName(data.teams, tid));
  const settingsFor = (coin: CoinFace | null) => {
    const base = pairingSettings(t);
    return sideCoinRound ? { ...base, sideCoins: { ...(t.coinFlips ?? {}), ...(coin ? { [String(round)]: coin } : {}) } } : base;
  };
  const draw = useMemo(() => {
    if (elim) {
      const e = elimDraw(t, round, data.matches, data.ballots, confirmed);
      return { pairs: e.pairs, bye: null as string | null, notes: e.blocked ? [e.blocked] : [], blocked: !!e.blocked, seedOf: e.seedOf };
    }
    const prior = prelimMatches(t, mine).filter((m) => m.round < round);
    const r = suggestPairings({
      ...settingsFor(sideCoin), teamIds: confirmed, round, priorMatches: prior, ballots: data.ballots, seed,
      schoolOf: (tid) => data.teams.find((x) => x.id === tid)?.programId,
      nameOf: label,
      credit: { byes: t.byes, ballotsPerRound: t.ballotsPerRound },
    });
    return { ...r, blocked: false, seedOf: new Map<string, number>() };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, sideCoin]);

  const fromDraw = (): Slot[] => draw.pairs.map((p, i) => ({ key: `n${seed}-${i}`, courtroom: roomName(i), startsAt: '', judgeIds: [], scored: false, ...p }));
  const fromExisting = (): Slot[] => existing.map((m) => ({ key: m.id, matchId: m.id, courtroom: m.courtroom, startsAt: m.startsAt, pTeamId: m.pTeamId, dTeamId: m.dTeamId, judgeIds: m.judgeIds, scored: scoredIds.has(m.id) }));
  const [slots, setSlots] = useState<Slot[]>(() => (editing ? fromExisting() : fromDraw()));
  // Elimination rounds: only the first one can take in a team that didn't break (to settle a tie at the cutoff).
  const firstElim = round === t.prelimRounds + 1;
  const tied = firstElim ? tiedAtCutoff(t, data.matches, data.ballots, confirmed) : [];
  const out = (ss: Slot[]) => confirmed.filter((tid) => !ss.some((s) => s.pTeamId === tid || s.dTeamId === tid));
  // In the first elimination round, only teams tied for the last spot are offered (and anyone swapped out for one).
  const sittingOf = (ss: Slot[]) => (!elim ? out(ss) : firstElim ? out(ss).filter((tid) => tied.includes(tid) || existing.some((m) => m.pTeamId === tid || m.dTeamId === tid) || draw.pairs.some((p) => p.pTeamId === tid || p.dTeamId === tid)) : []);
  const days = daysBetween(t.startDate, t.endDate);
  const [roundTime, setRoundTime] = useState(() =>
    editing ? (existing.every((m) => m.startsAt === existing[0].startsAt) ? existing[0].startsAt : '') : mine.length ? nextRoundTime(mine, round, days) : `${t.startDate}T09:00`,
  );
  const [picked, setPicked] = useState<Pick | null>(null);
  // A changed trial already tells its own teams and judges, so a bulletin to everyone is opt-in when editing.
  const [notify, setNotify] = useState(!editing);
  const [assignJudges, setAssignJudges] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const sitting = sittingOf(slots);
  const roundScored = existing.some((m) => scoredIds.has(m.id));
  const anyRecordings = data.recordings.some((v) => existing.some((m) => m.id === v.matchId));
  const laterRounds = mine.some((m) => m.round > round);

  // The round before still has ballots out: power matching would use incomplete standings.
  const prev = mine.filter((m) => m.round === round - 1);
  const missing = prev.reduce((n, m) => n + Math.max(0, t.ballotsPerRound - data.ballots.filter((b) => b.matchId === m.id).length), 0);
  const needsResults = !editing && round > 1 && missing > 0 && (elim || (t.pairingMethod === 'power' && round > t.randomRounds));

  const nameOf = label;
  const notConfirmed = (tid: string) => !confirmed.includes(tid);

  function tapTeam(target: Pick) {
    setErr(null);
    const teamAt = (p: Pick) => ('sit' in p ? p.sit : slots[p.slot][p.side === 'p' ? 'pTeamId' : 'dTeamId']);
    const lockedAt = (p: Pick) => !('sit' in p) && slots[p.slot].scored;
    if (lockedAt(target)) return setErr('Ballots are in for that trial, so its teams stay put. Delete its ballots first to change them.');
    if (!picked) return setPicked(target);
    const a = picked;
    setPicked(null);
    if (JSON.stringify(a) === JSON.stringify(target)) return;
    if ('sit' in a && 'sit' in target) {
      if (elim) return setErr('In an elimination round, swap a team that didn\'t break with one in the bracket instead.');
      // Two teams sitting out: put them in a new trial.
      setSlots((ss) => [...ss, { key: `x${Date.now()}`, courtroom: roomName(ss.length), startsAt: '', pTeamId: a.sit, dTeamId: target.sit, judgeIds: [], scored: false }]);
      return;
    }
    const ta = teamAt(a);
    const tb = teamAt(target);
    setSlots((ss) =>
      ss.map((s, i) => {
        let next = s;
        for (const [p, put] of [[a, tb], [target, ta]] as const) {
          if (!('sit' in p) && p.slot === i) next = { ...next, [p.side === 'p' ? 'pTeamId' : 'dTeamId']: put };
        }
        return next;
      }),
    );
  }

  function TeamLine({ slot, side }: { slot: number; side: 'p' | 'd' }) {
    const s = slots[slot];
    const tid = side === 'p' ? s.pTeamId : s.dTeamId;
    const on = !!picked && !('sit' in picked) && picked.slot === slot && picked.side === side;
    const seedNo = draw.seedOf.get(tid);
    return (
      <Pressable
        onPress={() => tapTeam({ slot, side })}
        accessibilityRole="button"
        accessibilityLabel={`${nameOf(tid)}. ${on ? 'Selected. Tap another team to swap.' : 'Tap to move.'}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: 6, borderRadius: radius.sm, borderWidth: on ? 2 : 0, borderColor: c.accent, backgroundColor: on ? c.surfaceAlt : 'transparent' }}
      >
        <SideTag side={side} kind={data.cases.find((x) => x.id === t.caseId)?.kind} />
        <Body style={{ flex: 1 }}>{seedNo ? `(${seedNo}) ` : ''}{nameOf(tid)}</Body>
        {notConfirmed(tid) && <Pill text="Withdrawn" tone="bad" />}
      </Pressable>
    );
  }

  async function post() {
    setErr(null);
    if (!isValidDateTime(roundTime) && slots.some((s) => !isValidDateTime(s.startsAt))) return setErr('Pick a start time for the round.');
    if (slots.some((s) => !s.courtroom.trim())) return setErr('Give every trial a courtroom.');
    const teams = slots.flatMap((s) => [s.pTeamId, s.dTeamId]);
    if (new Set(teams).size !== teams.length) return setErr('A team is in two trials. Move one of them.');
    if (slots.some((s) => s.pTeamId === s.dTeamId)) return setErr('A team can\'t play itself.');
    const withdrawn = teams.filter(notConfirmed);
    if (withdrawn.length) return setErr(`${withdrawn.map(nameOf).join(', ')} withdrew. Move ${withdrawn.length === 1 ? 'that team' : 'those teams'} out first (tap the team, then a team sitting out), or take the trial out.`);
    setBusy(true);
    try {
      const time = (s: Slot) => (isValidDateTime(roundTime) ? roundTime : s.startsAt);
      let next: Match[] = slots.map((s) => {
        const old = s.matchId ? existing.find((m) => m.id === s.matchId) : undefined;
        const base: Match = { id: s.matchId ?? newId('m'), tournamentId: t.id, round, startsAt: time(s), courtroom: s.courtroom.trim(), pTeamId: s.pTeamId, dTeamId: s.dTeamId, judgeIds: s.judgeIds, winnerTeamId: old?.winnerTeamId ?? null };
        if (old && (old.pTeamId !== s.pTeamId || old.dTeamId !== s.dTeamId)) {
          // New teams: drop a judge who listed either school as a conflict, and any decision about a split ballot.
          base.winnerTeamId = null;
          base.judgeIds = base.judgeIds.filter((j) => {
            const signup = data.judgeSignups.find((x) => x.tournamentId === t.id && x.userId === j);
            return !signup || !hasConflict(signup, base, data);
          });
        }
        return base;
      });
      if (assignJudges) {
        const others = data.matches.filter((m) => !(m.tournamentId === t.id && m.round === round));
        next = autoAssign(round, t, { ...data, matches: [...others, ...next] });
      }
      const changed = next.filter((m) => {
        const old = existing.find((x) => x.id === m.id);
        return !old || JSON.stringify({ ...old, winnerTeamId: old.winnerTeamId ?? null }) !== JSON.stringify(m);
      });
      // Take out trials that are gone first, so their teams are free for the new ones.
      for (const m of existing.filter((x) => !next.some((y) => y.id === x.id))) await remove('matches', m.id);
      for (const m of changed) await save('matches', m);
      const sit = sittingOf(slots);
      const byes = { ...(t.byes ?? {}) };
      if (!elim && sit.length === 1) byes[String(round)] = sit[0];
      else delete byes[String(round)];
      const status = t.status === 'registration_open' || t.status === 'registration_closed' ? 'in_progress' : t.status;
      const coinFlips = { ...(t.coinFlips ?? {}) };
      if (sideCoinRound && sideCoin) coinFlips[String(round)] = sideCoin;
      if (JSON.stringify(byes) !== JSON.stringify(t.byes ?? {}) || status !== t.status || JSON.stringify(coinFlips) !== JSON.stringify(t.coinFlips ?? {}))
        await save('tournaments', { ...t, byes, status, coinFlips });
      if (notify) {
        const when = isValidDateTime(roundTime) ? ` starts ${fmtDateTime(roundTime)}` : '';
        await save('bulletins', {
          id: newId('b'), level: t.level, tournamentId: t.id, caseId: null, kind: 'schedule',
          title: editing ? `${t.name}: ${name} pairings changed` : `${t.name}: ${name} pairings posted`,
          body: `${name}${when}. ${editing ? 'Check your courtroom, side and opponent again.' : 'Check the Pairings tab for your courtroom and side.'}${sit.length === 1 && !elim ? ` ${nameOf(sit[0])} has the bye.` : ''}`,
          postedAt: nowLocal(), postedBy: me!.id,
        });
      }
      router.back();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not post pairings.');
      setBusy(false);
    }
  }

  async function deleteRound() {
    setBusy(true);
    setErr(null);
    try {
      for (const m of existing) await remove('matches', m.id);
      const byes = { ...(t.byes ?? {}) };
      if (byes[String(round)]) {
        delete byes[String(round)];
        await save('tournaments', { ...t, byes });
      }
      if (notify)
        await save('bulletins', {
          id: newId('b'), level: t.level, tournamentId: t.id, caseId: null, kind: 'schedule',
          title: `${t.name}: ${name} pairings withdrawn`, body: 'The organizer took these pairings down. New pairings will be posted.', postedAt: nowLocal(), postedBy: me!.id,
        });
      router.back();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not delete the round.');
      setBusy(false);
    }
  }

  return (
    <Screen>
      <H2>{editing ? `Change ${name}` : elim ? name : `Round ${round} of ${t.prelimRounds}`}</H2>
      <Body muted>
        {elim ? 'Seeded from the preliminary standings. The higher seed is listed first; swap sides if your rules call for it.' : `${describePairing(t)}.`}
      </Body>
      {needsResults && (
        <Card style={{ borderColor: c.warn, borderWidth: 1 }}>
          <Label>Ballots still out</Label>
          <Body>{`${missing} ballot${missing === 1 ? ' is' : 's are'} still missing from ${roundName(t, round - 1)}. ${elim ? 'The bracket' : 'Power matching'} uses the results so far, so these pairings may change once they're in. You can still post now.`}</Body>
        </Card>
      )}
      {amta && !editing && round > 1 && !t.coinFlips?.tiebreak && (
        <Card style={{ borderColor: c.warn, borderWidth: 1 }}>
          <Label>Tiebreak coin flip not entered</Label>
          <Body>AMTA flips one coin before Round 1 ballots come back to break ties between teams level on ballots, CS and point differential. Until you enter it, the app uses its own flip.</Body>
          <Button small kind="secondary" title="Enter team numbers and coin flip" onPress={() => router.push(`/tournament/numbers?id=${t.id}`)} />
        </Card>
      )}
      {sideCoinRound && !editing && (
        <Card>
          <Label>{`Side coin flip for Round ${round}`}</Label>
          <Body muted>Flip after the impermissible trials are fixed. Heads: the left-hand column (#1, #4, #5, #8…) is plaintiff/prosecution. Tails: defense.</Body>
          <Segmented<CoinFace | 'none'>
            value={sideCoin ?? 'none'}
            onChange={(v) => {
              const coin = v === 'none' ? null : v;
              setSideCoin(coin);
              setPicked(null);
              setSlots(fromDrawNext(seed, coin));
            }}
            options={[{ id: 'heads', label: 'Heads' }, { id: 'tails', label: 'Tails' }, { id: 'none', label: 'Not yet' }]}
          />
        </Card>
      )}
      {draw.notes.length > 0 && !editing && (
        <Card>
          <Label>{draw.blocked ? 'Not ready yet' : 'Why the draw moved'}</Label>
          {draw.notes.map((n) => (
            <Body key={n}>{n}</Body>
          ))}
        </Card>
      )}
      {editing && roundScored && <Body muted>Trials with ballots in keep their teams. You can still rename their courtroom or change their time.</Body>}
      <DateTimeField label={editing ? 'Start time for every trial' : 'Start time'} value={roundTime} onChange={setRoundTime} days={days} hint={editing && !isValidDateTime(roundTime) ? 'Trials keep their own times until you pick one here.' : undefined} />
      <Body muted>Tap a team, then another team, to swap them. Tap two teams sitting out to put them in a trial together.</Body>

      {slots.map((s, i) => (
        <Card key={s.key}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Field label="Courtroom" value={s.courtroom} onChangeText={(v) => setSlots((ss) => ss.map((x, j) => (j === i ? { ...x, courtroom: v } : x)))} maxLength={100} />
            </View>
          </Row>
          {s.scored && <Pill text="Ballots in" tone="good" />}
          <TeamLine slot={i} side="p" />
          <TeamLine slot={i} side="d" />
          {!isValidDateTime(roundTime) && isValidDateTime(s.startsAt) && <Body muted>{`Starts ${fmtDateTime(s.startsAt)}`}</Body>}
          <Row>
            {!s.scored && <Button small kind="ghost" title="Swap sides" onPress={() => setSlots((ss) => ss.map((x, j) => (j === i ? { ...x, pTeamId: x.dTeamId, dTeamId: x.pTeamId } : x)))} />}
            {!s.scored && !elim && <Button small kind="ghost" title="Take this trial out" onPress={() => { setPicked(null); setSlots((ss) => ss.filter((_, j) => j !== i)); }} />}
          </Row>
        </Card>
      ))}

      {sitting.length > 0 && (
        <Card>
          <Label>{elim ? "Didn't break" : sitting.length === 1 ? 'Bye this round' : 'Not playing this round'}</Label>
          {sitting.map((tid) => {
            const on = !!picked && 'sit' in picked && picked.sit === tid;
            return (
              <Pressable key={tid} onPress={() => tapTeam({ sit: tid })} accessibilityRole="button" style={{ padding: 6, borderRadius: radius.sm, borderWidth: on ? 2 : 0, borderColor: c.accent, backgroundColor: on ? c.surfaceAlt : 'transparent' }}>
                <Text style={{ color: c.ink, fontSize: 15 }}>{nameOf(tid)}</Text>
              </Pressable>
            );
          })}
          <Body muted>
            {elim
              ? tied.length
                ? `${tied.map(nameOf).join(', ')} ${tied.length === 1 ? 'is' : 'are'} level on every tiebreak with the last team in. Settle it by your rules; to put a tied team in, tap it, then the team it replaces.`
                : 'Swapped out of the bracket. Tap it, then a team, to put it back.'
              : sitting.length === 1
              ? 'A bye counts as a win with every ballot and the team\'s average point differential, so sitting out costs it nothing.'
              : 'More than one team is sitting out. Pair them with each other, or swap them into a trial.'}
          </Body>
        </Card>
      )}

      <View style={{ gap: space.sm }}>
        {!elim && (!editing || !roundScored) && (
          <Button small kind="secondary" title={editing ? 'Redraw this round' : 'Redraw pairings'} onPress={() => { const next = seed + 1; setPicked(null); setSeed(next); setSlots(fromDrawNext(next)); }} />
        )}
        <Button small kind="ghost" title={assignJudges ? 'Fill empty judge seats automatically: on' : 'Fill empty judge seats automatically: off'} onPress={() => setAssignJudges((n) => !n)} />
        <Button small kind="ghost" title={notify ? 'Bulletin to teams and judges: on' : 'Bulletin to teams and judges: off'} onPress={() => setNotify((n) => !n)} />
      </View>
      {err && <Body style={{ color: '#B3261E' }}>{err}</Body>}
      <Button title={editing ? 'Save changes' : `Post ${name} pairings`} onPress={post} disabled={busy || slots.length === 0 || (draw.blocked && !editing)} />

      {editing && (
        <Card>
          <Label>Delete this round</Label>
          {roundScored || anyRecordings || laterRounds ? (
            <Body muted>
              {laterRounds ? 'A later round is already paired. Delete that one first.' : roundScored ? 'Ballots are in for this round. Delete them on each trial first.' : 'A trial in this round has a recording. Remove it first.'}
            </Body>
          ) : confirmDelete ? (
            <Row>
              <Button small kind="danger" title={`Yes, delete ${name}`} disabled={busy} onPress={deleteRound} />
              <Button small kind="ghost" title="Keep it" onPress={() => setConfirmDelete(false)} />
            </Row>
          ) : (
            <>
              <Body muted>Takes every trial in this round down, so you can pair it again from scratch.</Body>
              <Button small kind="secondary" title={`Delete ${name}`} onPress={() => setConfirmDelete(true)} />
            </>
          )}
        </Card>
      )}
    </Screen>
  );

  function fromDrawNext(nextSeed: number, coin: CoinFace | null = sideCoin): Slot[] {
    const prior = prelimMatches(t, mine).filter((m) => m.round < round);
    const r = suggestPairings({
      ...settingsFor(coin), teamIds: confirmed, round, priorMatches: prior, ballots: data.ballots, seed: nextSeed,
      schoolOf: (tid) => data.teams.find((x) => x.id === tid)?.programId,
      nameOf: label,
      credit: { byes: t.byes, ballotsPerRound: t.ballotsPerRound },
    });
    // Keep the existing trials' ids, so judges and notices follow the courtroom.
    return r.pairs.map((p, i) => ({ key: `n${nextSeed}-${i}`, matchId: existing[i]?.id, courtroom: existing[i]?.courtroom ?? roomName(i), startsAt: existing[i]?.startsAt ?? '', judgeIds: existing[i]?.judgeIds ?? [], scored: false, ...p }));
  }
}
