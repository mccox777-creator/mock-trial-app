import { circuitOf } from '../../lib/circuits';
import { useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Body, Button, Card, Field, H2, Label, Loading, Row, Screen, Segmented } from '../../components/ui';
import { Photo } from '../../components/site';
import { newId, useStore } from '../../lib/store';
import { fmtDate, fmtRange, isValidDate, todayLocal } from '../../lib/format';
import { isLocked } from '../../lib/judging';
import { LEVELS, canSwitchCircuit, type Level, type Tournament } from '../../lib/types';
import { CONTENT_MAX, display, radius, shadow, space, tint, useTheme, useWide } from '../../lib/theme';
import { CheckRow, RulesChecklist } from '../../components/RulesChecklist';
import { DateField } from '../../components/DateField';
import { ELIM_OPTIONS } from '../../lib/elims';
import { POWER_STYLES, SIDE_RULES, describePairing } from '../../lib/scoring';
import { ALL_RULES, describeRules } from '../../lib/rules';
import { MAX_EXTRA_LINES, ScoringSetupForm, parseExtraLines } from '../../components/ScoringSetupForm';
import { DEFAULT_SCORING, describeScoring, sheetLines } from '../../lib/judging';

/** Six named steps. Directors can jump to any of them; everything is checked again before publishing. */
const STEPS = [
  { title: 'Basics', intro: 'The name, host, dates and place teams will see first.' },
  { title: 'Registration', intro: 'Who can enter, how many teams, the fee and the deadline.' },
  { title: 'Rounds', intro: 'Pick a format to start from. Pairing details are folded away until you need them.' },
  { title: 'Score sheet and rules', intro: 'How judges score, and the rules teams play by.' },
  { title: 'Case', intro: 'The case teams will try. You can also choose later.' },
  { title: 'Review and publish', intro: 'Check everything, then open registration or save a draft.' },
] as const;

type Draft = { extraLines: string; perSchool: string } & Omit<Tournament, 'id' | 'createdAt' | 'directorIds' | 'status' | 'resultsPublished' | 'ballotsReturned' | 'finalizedAt' | 'witnessesPerSide' | 'hostProgramId' | 'teamCap' | 'entryFee' | 'prelimRounds' | 'ballotsPerRound' | 'randomRounds' | 'maxTeamsPerSchool' | 'approved' | 'hidden' | 'byes'> & {
  randomRounds: string;
  witnessesPerSide: string;
  teamCap: string;
  entryFee: string;
  prelimRounds: string;
  ballotsPerRound: string;
};

/** Ready-made formats. Picking one fills in the rounds and pairing settings; any change after that makes it Custom. */
const PRESETS = {
  standard: { label: 'Standard', body: '4 rounds, 3 judges per trial, power-matched after Round 1', values: { prelimRounds: '4', ballotsPerRound: '3', randomRounds: '1', pairingMethod: 'power', powerStyle: 'high_high', sideConstraint: 'alternate', bracketed: false, avoidSameSchool: true } },
  amta: { label: 'AMTA', body: '4 rounds, 2 judges per trial, paired and ranked by the AMTA Tab Manual', values: { prelimRounds: '4', ballotsPerRound: '2', randomRounds: '1', pairingMethod: 'power', powerStyle: 'amta', sideConstraint: 'flip_even', bracketed: false, avoidSameSchool: true } },
  oneday: { label: 'One day', body: '3 rounds, 2 judges per trial, power-matched after Round 1', values: { prelimRounds: '3', ballotsPerRound: '2', randomRounds: '1', pairingMethod: 'power', powerStyle: 'high_high', sideConstraint: 'alternate', bracketed: false, avoidSameSchool: true } },
} as const;
type PresetId = keyof typeof PRESETS | 'custom';

function presetOf(d: Draft): PresetId {
  for (const id of Object.keys(PRESETS) as (keyof typeof PRESETS)[]) {
    const v = PRESETS[id].values as Record<string, unknown>;
    if (Object.keys(v).every((k) => (d as unknown as Record<string, unknown>)[k] === v[k])) return id;
  }
  return 'custom';
}

export default function TournamentWizard() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data, me, level, save, backend } = useStore();
  const c = useTheme();
  const wide = useWide();
  const existing = id ? data?.tournaments.find((t) => t.id === id) : undefined;
  const [step, setStep] = useState(0);
  const [visited, setVisited] = useState<number[]>(existing ? STEPS.map((_, i) => i) : [0]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [pairingOpen, setPairingOpen] = useState(false);
  const [customPicked, setCustomPicked] = useState(false);
  const [restored, setRestored] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const scroller = useRef<{ scrollTo: (o: { y: number; animated: boolean }) => void } | null>(null);
  const blank: Draft = {
    level, name: '', hostName: '', city: '', venue: '', startDate: '', endDate: '', registrationDeadline: '',
    teamCap: '16', entryFee: '350', prelimRounds: '4', ballotsPerRound: '3', witnessesPerSide: '3', randomRounds: '1', sideConstraint: 'alternate', pairingMethod: 'power', powerStyle: 'high_high', bracketed: false, avoidSameSchool: true,
    entryType: 'open', requireApproval: true, caseId: null, description: '', rankBy: 'ballots', chatReplies: true, rules: {}, customRules: '', scoring: DEFAULT_SCORING, extraLines: '', perSchool: '', elimTeams: 0,
  };
  const [d, setD] = useState<Draft>(() =>
    existing
      ? { ...existing, teamCap: String(existing.teamCap), entryFee: String(existing.entryFee), prelimRounds: String(existing.prelimRounds), ballotsPerRound: String(existing.ballotsPerRound), witnessesPerSide: String(existing.witnessesPerSide), randomRounds: String(existing.randomRounds), rankBy: existing.rankBy ?? 'ballots', powerStyle: existing.powerStyle ?? 'high_high', bracketed: existing.bracketed ?? false, avoidSameSchool: existing.avoidSameSchool ?? true, rules: existing.rules ?? {}, customRules: existing.customRules ?? '', scoring: existing.scoring ?? DEFAULT_SCORING, extraLines: (existing.scoring?.extra ?? []).join('\n'), perSchool: existing.maxTeamsPerSchool ? String(existing.maxTeamsPerSchool) : '', elimTeams: existing.elimTeams ?? 0 }
      : blank,
  );
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  // A new competition is saved on this device as the director types, so closing the page loses nothing.
  const draftKey = me && !existing ? `mtc:new-competition:${me.id}` : null;
  const loaded = useRef(false);
  useEffect(() => {
    if (!draftKey || loaded.current) return;
    loaded.current = true;
    AsyncStorage.getItem(draftKey)
      .then((raw) => {
        if (!raw) return;
        const saved = JSON.parse(raw) as { d: Draft; step: number; visited: number[] };
        if (!saved?.d?.name && !saved?.d?.hostName) return;
        setD({ ...blank, ...saved.d });
        setStep(Math.min(saved.step ?? 0, STEPS.length - 1));
        setVisited(saved.visited ?? [0]);
        setRestored(true);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);
  useEffect(() => {
    if (!draftKey || !loaded.current) return;
    const h = setTimeout(() => {
      AsyncStorage.setItem(draftKey, JSON.stringify({ d, step, visited }))
        .then(() => setSavedAt(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })))
        .catch(() => {});
    }, 600);
    return () => clearTimeout(h);
  }, [d, step, visited, draftKey]);

  if (!data) return <Loading />;
  if (!me)
    return (
      <Screen>
        <H2>Sign in to create a competition</H2>
        <Body muted>Tournament directors need an account so teams know who is running the event.</Body>
        <Button title="Go to sign in" onPress={() => router.replace('/account')} />
      </Screen>
    );
  if (existing && (!existing.directorIds.includes(me.id) || isLocked(existing, todayLocal())))
    return (
      <Screen>
        <Body>Only this competition's organizer can edit it, and only until it is finalized.</Body>
      </Screen>
    );

  /** What still needs fixing on a step, by field. */
  function problems(s: number) {
    const e: Record<string, string> = {};
    if (s === 0) {
      if (!d.name.trim()) e.name = 'Give the competition a name.';
      if (!d.hostName.trim()) e.hostName = 'Name the host school or organization.';
      if (!isValidDate(d.startDate)) e.startDate = 'Pick the first day.';
      if (!isValidDate(d.endDate)) e.endDate = 'Pick the last day.';
      else if (isValidDate(d.startDate) && d.endDate < d.startDate) e.endDate = 'The last day must be on or after the first day.';
      if (!d.city.trim()) e.city = 'Add the city so teams can plan travel.';
    }
    if (s === 1) {
      if (!isValidDate(d.registrationDeadline)) e.registrationDeadline = 'Pick the day registration closes.';
      else if (isValidDate(d.startDate) && d.registrationDeadline > d.startDate) e.registrationDeadline = 'Registration must close before the competition starts.';
      const cap = Number(d.teamCap);
      if (!Number.isInteger(cap) || cap < 2) e.teamCap = 'At least 2 teams.';
      if (d.entryFee.trim() && !(Number(d.entryFee) >= 0)) e.entryFee = 'Enter a dollar amount, or 0.';
      const per = Number(d.perSchool);
      if (d.perSchool.trim() && !(Number.isInteger(per) && per >= 1 && per <= 20)) e.perSchool = 'A whole number from 1 to 20, or leave it blank.';
    }
    if (s === 2) {
      const r = Number(d.prelimRounds);
      const b = Number(d.ballotsPerRound);
      if (!Number.isInteger(r) || r < 1 || r > 8) e.prelimRounds = 'Between 1 and 8 rounds.';
      if (!Number.isInteger(b) || b < 1 || b > 5) e.ballotsPerRound = 'Between 1 and 5 judges.';
      const w = Number(d.witnessesPerSide);
      if (!Number.isInteger(w) || w < 1 || w > 5) e.witnessesPerSide = 'Between 1 and 5 witnesses.';
      const rr = Number(d.randomRounds);
      if (!Number.isInteger(rr) || rr < 1 || rr > 4) e.randomRounds = 'Between 1 and 4.';
      else if (Number.isInteger(r) && rr > r) e.randomRounds = 'Cannot be more than the number of rounds.';
      if ((d.elimTeams ?? 0) > 0 && Number(d.teamCap) > 0 && (d.elimTeams ?? 0) > Number(d.teamCap)) e.elimTeams = `That breaks more teams than the team limit (${d.teamCap}).`;
      if (Number.isInteger(r) && r + Math.round(Math.log2(d.elimTeams || 1)) > 12) e.elimTeams = 'Too many rounds in all. Use fewer prelims or a smaller break.';
    }
    if (s === 3) {
      const extra = parseExtraLines(d.extraLines);
      if (extra.length > MAX_EXTRA_LINES) e.scoring = `Up to ${MAX_EXTRA_LINES} lines of your own.`;
      else if (extra.some((l) => l.length > 60)) e.scoring = 'Keep each of your own lines under 60 characters.';
      const n = sheetLines(Number(d.witnessesPerSide) || 0, { ...d.scoring, extra }).length;
      if (n === 0) e.scoring = 'Tick at least one thing for judges to score.';
      else if (n > 40) e.scoring = 'That is more than 40 lines per side. Untick something or use fewer witnesses.';
      for (const rule of ALL_RULES) {
        if (!rule.value || d.rules[rule.id] !== true) continue;
        const v = d.rules[rule.value.id];
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) e.rules = `Fill in "${rule.value.label.toLowerCase()}" for ${rule.label.toLowerCase()}, or untick it.`;
      }
    }
    return e;
  }

  function go(s: number) {
    setErrors({});
    setStep(s);
    setVisited((v) => (v.includes(s) ? v : [...v, s]));
    scroller.current?.scrollTo({ y: 0, animated: false });
  }

  function next() {
    const e = problems(step);
    setErrors(e);
    if (Object.keys(e).length === 0) go(step + 1);
  }

  async function finish(publish: boolean) {
    for (let s = 0; s < STEPS.length - 1; s++) {
      const e = problems(s);
      if (Object.keys(e).length) {
        go(s);
        setErrors(e);
        return;
      }
    }
    setBusy(true);
    const t: Tournament = {
      ...(existing ?? { id: newId('t'), createdAt: new Date().toISOString(), directorIds: [me!.id], hostProgramId: null, status: 'draft' as const, resultsPublished: false, ballotsReturned: false, finalizedAt: null }),
      ...withoutDraftFields(d),
      scoring: { ...d.scoring, extra: parseExtraLines(d.extraLines) },
      name: d.name.trim(),
      customRules: d.customRules.trim(),
      teamCap: Number(d.teamCap),
      entryFee: Number(d.entryFee || 0),
      prelimRounds: Number(d.prelimRounds),
      ballotsPerRound: Number(d.ballotsPerRound),
      witnessesPerSide: Number(d.witnessesPerSide),
      randomRounds: Number(d.randomRounds),
      maxTeamsPerSchool: d.perSchool.trim() ? Number(d.perSchool) : null,
      status: publish ? (existing && existing.status !== 'draft' ? existing.status : 'registration_open') : existing?.status ?? 'draft',
    };
    try {
      await save('tournaments', t);
      if (draftKey) await AsyncStorage.removeItem(draftKey).catch(() => {});
      router.replace(`/tournament/${t.id}`);
    } catch (e) {
      setErrors({ save: e instanceof Error ? e.message : 'Could not save. Check your connection and try again.' });
      setBusy(false);
    }
  }

  async function startOver() {
    if (draftKey) await AsyncStorage.removeItem(draftKey).catch(() => {});
    setD(blank);
    setVisited([0]);
    setRestored(false);
    go(0);
  }

  const cases = data.cases.filter((x) => x.level === d.level);
  const scoringLocked = !!existing && data.matches.some((m) => m.tournamentId === existing.id && data.ballots.some((b) => b.matchId === m.id));
  const state = (i: number): 'done' | 'now' | 'todo' | 'fix' =>
    i === step ? 'now' : !visited.includes(i) ? 'todo' : i === STEPS.length - 1 || Object.keys(problems(i)).length === 0 ? 'done' : 'fix';
  const doneCount = STEPS.slice(0, -1).filter((_, i) => visited.includes(i) && Object.keys(problems(i)).length === 0).length;
  const preset: PresetId = customPicked ? 'custom' : presetOf(d);
  const showPairing = pairingOpen || preset === 'custom';
  const last = step === STEPS.length - 1;
  const pad = wide ? space.xl : space.lg;

  const pickPreset = (p: PresetId) => {
    if (p === 'custom') {
      setCustomPicked(true);
      setPairingOpen(true);
      return;
    }
    setCustomPicked(false);
    setD((x) => ({ ...x, ...(PRESETS[p].values as Partial<Draft>) }));
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {!wide && <StepStrip step={step} state={state} onPick={go} />}
      <ScrollView ref={scroller as never} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ width: '100%', maxWidth: CONTENT_MAX + 120, alignSelf: 'center', padding: pad, paddingBottom: 48, flexDirection: wide ? 'row' : 'column', alignItems: 'flex-start', gap: space.xl }}>
        {wide && <Sidebar step={step} state={state} onPick={go} />}

        <View style={{ flex: wide ? 1 : undefined, alignSelf: 'stretch', minWidth: 0, gap: space.md }}>
          {restored && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: tint(c.good, 0.1), borderRadius: radius.md, padding: space.md }}>
              <Text style={{ flex: 1, color: c.ink, fontSize: 14 }}>Picked up the draft you started earlier.</Text>
              <Pressable onPress={startOver} accessibilityRole="button">
                <Text style={{ color: c.accent, fontWeight: '700' }}>Start over</Text>
              </Pressable>
            </View>
          )}
          <View style={{ gap: 4, marginBottom: 4 }}>
            <Text style={{ color: '#8A6D10', fontSize: 12, fontWeight: '800', letterSpacing: 1.4, textTransform: 'uppercase' }}>{`Step ${step + 1} of ${STEPS.length}${existing ? ' · Editing' : ''}`}</Text>
            <Text accessibilityRole="header" style={{ color: c.ink, fontFamily: display.heavy, fontWeight: '800', fontSize: wide ? 38 : 30, lineHeight: wide ? 42 : 33, textTransform: 'uppercase' }}>{STEPS[step].title}</Text>
            <Body muted>{STEPS[step].intro}</Body>
          </View>

          {step === 0 && (
            <Panel>
              {/* An account belongs to one circuit, so only an account that hasn't chosen yet picks here. */}
              {canSwitchCircuit(me) && !existing && (
                <View style={{ gap: 6 }}>
                  <Label>Circuit</Label>
                  <Segmented<Level> value={d.level} onChange={(v) => set('level', v)} options={LEVELS.map((l) => ({ id: l.id, label: l.label }))} />
                </View>
              )}
              <Field label="Competition name" value={d.name} onChangeText={(v) => set('name', v)} placeholder="Winter Trial Classic" error={errors.name} />
              <Field label="Host school or organization" value={d.hostName} onChangeText={(v) => set('hostName', v)} placeholder={circuitOf(d.level).hostExample} error={errors.hostName} />
              <Pair wide={wide}>
                <DateField label="First day" value={d.startDate} onChange={(v) => setD((x) => ({ ...x, startDate: v, endDate: !isValidDate(x.endDate) || x.endDate < v ? v : x.endDate }))} min={existing ? undefined : todayLocal()} error={errors.startDate} />
                <DateField label="Last day" value={d.endDate} onChange={(v) => set('endDate', v)} min={isValidDate(d.startDate) ? d.startDate : undefined} error={errors.endDate} />
              </Pair>
              <Pair wide={wide}>
                <Field label="Venue" value={d.venue} onChangeText={(v) => set('venue', v)} placeholder="Pinecrest Justice Center" />
                <Field label="City" value={d.city} onChangeText={(v) => set('city', v)} placeholder="Pinecrest" error={errors.city} />
              </Pair>
              <Field label="Description for teams (optional)" value={d.description} onChangeText={(v) => set('description', v)} multiline placeholder="Awards, hotel block, anything teams should know." />
            </Panel>
          )}

          {step === 1 && (
            <Panel>
              <View style={{ gap: 6 }}>
                <Label>Competition type</Label>
                <Segmented value={d.entryType} onChange={(v) => set('entryType', v)} options={[{ id: 'open', label: 'Open registration' }, { id: 'invitational', label: 'Invitational' }]} />
                <Body muted>
                  {d.entryType === 'open' ? 'Any school can register its teams in the app.' : 'Schools send you a request with a short note. You choose who to invite, and invited teams are confirmed.'}
                </Body>
              </View>
              <DateField label={d.entryType === 'invitational' ? 'Requests close' : 'Registration closes'} value={d.registrationDeadline} onChange={(v) => set('registrationDeadline', v)} error={errors.registrationDeadline} />
              <Pair wide={wide}>
                <Field label="Team limit" value={d.teamCap} onChangeText={(v) => set('teamCap', v)} keyboardType="number-pad" error={errors.teamCap} />
                <Field label="Entry fee (USD)" value={d.entryFee} onChangeText={(v) => set('entryFee', v)} keyboardType="decimal-pad" error={errors.entryFee} />
              </Pair>
              <Field label="Most teams per school (optional)" hint="Leave blank for no limit." value={d.perSchool} onChangeText={(v) => set('perSchool', v)} keyboardType="number-pad" error={errors.perSchool} />
              {d.entryType === 'open' && (
                <View style={{ gap: 6 }}>
                  <Label>New sign-ups</Label>
                  <Segmented value={d.requireApproval ? 'review' : 'auto'} onChange={(v) => set('requireApproval', v === 'review')} options={[{ id: 'review', label: 'I review each team' }, { id: 'auto', label: 'Confirm automatically' }]} />
                  <Body muted>Teams past the limit go on a waitlist either way.</Body>
                </View>
              )}
            </Panel>
          )}

          {step === 2 && (
            <>
              <View style={{ flexDirection: wide ? 'row' : 'column', gap: space.md }}>
                {(['standard', 'amta', 'oneday', 'custom'] as PresetId[]).map((p) => {
                  const on = preset === p;
                  return (
                    <Pressable key={p} onPress={() => pickPreset(p)} accessibilityRole="radio" accessibilityState={{ checked: on }} style={{ flex: wide ? 1 : undefined, borderWidth: 2, borderColor: on ? c.brand : c.line, backgroundColor: on ? tint(c.gold, 0.12) : c.surface, borderRadius: radius.lg, padding: space.lg, gap: 4 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Text style={{ color: c.ink, fontFamily: display.heavy, fontWeight: '800', fontSize: 22, textTransform: 'uppercase' }}>{p === 'custom' ? 'Custom' : PRESETS[p].label}</Text>
                        <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? c.brand : c.muted} />
                      </View>
                      <Text style={{ color: c.muted, fontSize: 14, lineHeight: 19 }}>{p === 'custom' ? 'Set every pairing detail yourself' : PRESETS[p].body}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Panel>
                <Triple wide={wide}>
                  <Field label="Preliminary rounds" value={d.prelimRounds} onChangeText={(v) => set('prelimRounds', v)} keyboardType="number-pad" error={errors.prelimRounds} />
                  <Field label="Judges per trial" value={d.ballotsPerRound} onChangeText={(v) => set('ballotsPerRound', v)} keyboardType="number-pad" error={errors.ballotsPerRound} hint="One ballot each." />
                  <Field label="Witnesses per side" value={d.witnessesPerSide} onChangeText={(v) => set('witnessesPerSide', v)} keyboardType="number-pad" error={errors.witnessesPerSide} hint="Sets the score sheet lines." />
                </Triple>
                <View style={{ gap: 6 }}>
                  <Label>Elimination rounds after the prelims</Label>
                  <Segmented value={String(d.elimTeams ?? 0)} onChange={(v) => set('elimTeams', Number(v))} options={ELIM_OPTIONS.map((o) => ({ id: String(o.teams), label: o.label }))} />
                  <Body muted>
                    {ELIM_OPTIONS.find((o) => o.teams === (d.elimTeams ?? 0))!.body}
                    {(d.elimTeams ?? 0) > 0 ? ' Seeded from the prelim standings, and split ballots go to the point differential.' : ''}
                  </Body>
                  {errors.elimTeams && <Body style={{ color: c.bad }}>{errors.elimTeams}</Body>}
                </View>
                {d.powerStyle === 'amta' && d.pairingMethod === 'power' ? (
                  <View style={{ gap: 6 }}>
                    <Label>Rank teams by</Label>
                    <Body muted>AMTA rules: ballots won, then head-to-head, combined strength (the ballots won by every opponent), opponents' combined strength, point differential and the Tab Manual's deeper tiebreakers. For pairing: ballots, CS, point differential.</Body>
                    <Field
                      label="Bids to the next level (Regionals only)"
                      value={d.rules.amtaBids ? String(d.rules.amtaBids) : ''}
                      onChangeText={(v) => {
                        const n = Number(v.replace(/\D/g, ''));
                        const rest = Object.fromEntries(Object.entries(d.rules).filter(([k]) => k !== 'amtaBids'));
                        set('rules', n > 0 ? { ...rest, amtaBids: Math.min(n, 20) } : rest);
                      }}
                      keyboardType="number-pad"
                      placeholder="Leave blank for invitationals"
                    />
                    <Body muted>With bids set, Round 4 uses the Regional Primary and Secondary Brackets. Blank: Round 4 is high-high, as at invitationals and Nationals.</Body>
                  </View>
                ) : (
                  <View style={{ gap: 6 }}>
                    <Label>Rank teams by</Label>
                    <Segmented value={d.rankBy} onChange={(v) => set('rankBy', v)} options={[{ id: 'ballots', label: 'Ballots won' }, { id: 'wins', label: 'Trials won' }]} />
                    <Body muted>Ties go to the other measure, then combined strength, then point differential.</Body>
                  </View>
                )}
              </Panel>

              <View style={{ backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, overflow: 'hidden' }}>
                <Pressable onPress={() => setPairingOpen(!showPairing)} accessibilityRole="button" accessibilityState={{ expanded: showPairing }} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ color: c.ink, fontWeight: '800', fontSize: 16 }}>Pairing details</Text>
                    <Text style={{ color: c.muted, fontSize: 14, lineHeight: 19 }}>{describePairing({ ...(d as unknown as Tournament), randomRounds: Number(d.randomRounds) || 1 })}</Text>
                  </View>
                  <Ionicons name={showPairing ? 'chevron-up' : 'chevron-down'} size={20} color={c.muted} />
                </Pressable>
                {showPairing && (
                  <View style={{ padding: space.lg, paddingTop: 0, gap: space.lg, borderTopWidth: 1, borderTopColor: c.line }}>
                    <View style={{ gap: 6, marginTop: space.lg }}>
                      <Label>Opening rounds drawn at random</Label>
                      <Segmented value={d.randomRounds} onChange={(v) => set('randomRounds', v)} options={['1', '2', '3', '4'].map((n) => ({ id: n, label: n }))} />
                      {errors.randomRounds ? <Body style={{ color: c.bad }}>{errors.randomRounds}</Body> : <Body muted>The app draws these at random, avoiding rematches and keeping sides balanced.</Body>}
                    </View>
                    <View style={{ gap: 6 }}>
                      <Label>{`After Round ${d.randomRounds}`}</Label>
                      <Segmented value={d.pairingMethod} onChange={(v) => set('pairingMethod', v)} options={[{ id: 'power', label: 'Power-match by record' }, { id: 'random', label: 'Keep drawing at random' }]} />
                    </View>
                    {d.pairingMethod === 'power' && (
                      <>
                        <View style={{ gap: 6 }}>
                          <Label>Power-match style</Label>
                          <Segmented value={d.powerStyle} onChange={(v) => set('powerStyle', v)} options={POWER_STYLES.map((x) => ({ id: x.id, label: x.label }))} />
                          <Body muted>{POWER_STYLES.find((x) => x.id === d.powerStyle)!.body}</Body>
                        </View>
                        {d.powerStyle !== 'amta' && <CheckRow label="Pair within records first" help="Teams with the same record play each other first. When a record group is odd, one team moves down to the next group." on={d.bracketed} onToggle={() => set('bracketed', !d.bracketed)} />}
                      </>
                    )}
                    {!(d.powerStyle === 'amta' && d.pairingMethod === 'power') && (
                    <View style={{ gap: 6 }}>
                      <Label>When teams switch sides</Label>
                      <Segmented value={d.sideConstraint} onChange={(v) => set('sideConstraint', v)} options={SIDE_RULES.map((x) => ({ id: x.id, label: x.label }))} />
                      <Body muted>{SIDE_RULES.find((x) => x.id === d.sideConstraint)!.body}</Body>
                    </View>
                    )}
                    <CheckRow label="Keep teams from the same school apart" help="Two teams from one school never meet. Rematches are always avoided." on={d.avoidSameSchool} onToggle={() => set('avoidSameSchool', !d.avoidSameSchool)} />
                  </View>
                )}
              </View>
            </>
          )}

          {step === 3 && (
            <>
              <Panel title="Score sheet">
                <Body muted>Every judge sees the same sheet, and paper ballots are read against it.</Body>
                {scoringLocked ? (
                  <Card>
                    <Body>Ballots are already in, so the score sheet can't change. Otherwise earlier ballots would be on a different scale.</Body>
                    <Body muted>{describeScoring(Number(d.witnessesPerSide) || 0, d.scoring)}</Body>
                  </Card>
                ) : (
                  <ScoringSetupForm scoring={d.scoring} extraText={d.extraLines} witnessesPerSide={Number(d.witnessesPerSide) || 0} onChange={(v) => set('scoring', v)} onExtraText={(v) => set('extraLines', v)} error={errors.scoring} />
                )}
              </Panel>
              <Panel title="Rules">
                <Body muted>Tick the rules that apply. They appear on the competition page so teams, coaches and judges work from the same list.</Body>
                <RulesChecklist rules={d.rules} onChange={(v) => set('rules', v)} level={d.level} />
                <Field label="Other rules (optional)" value={d.customRules} onChangeText={(v) => set('customRules', v)} multiline placeholder="One per line. For example: no objections during opening statements." />
                {errors.rules && <Body style={{ color: c.bad }}>{errors.rules}</Body>}
              </Panel>
            </>
          )}

          {step === 4 && (
            <View style={{ gap: space.sm }}>
              <Choice label="Decide later" sub="You can pick a case, or release a new one from Case Files, any time before the competition." on={d.caseId === null} onPress={() => set('caseId', null)} />
              {cases.map((x) => (
                <Choice key={x.id} label={x.title} sub={`${x.docket} · releases ${fmtDate(x.releaseAt.slice(0, 10))}`} on={d.caseId === x.id} onPress={() => set('caseId', x.id)} />
              ))}
            </View>
          )}

          {step === 5 && (
            <View style={{ backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, overflow: 'hidden' }}>
              {[
                { s: 0, label: 'Basics', value: `${d.name || 'Untitled competition'} · hosted by ${d.hostName || '—'}\n${isValidDate(d.startDate) && isValidDate(d.endDate) ? fmtRange(d.startDate, d.endDate) : 'Dates not set'}${[d.venue, d.city].filter(Boolean).length ? ` · ${[d.venue, d.city].filter(Boolean).join(', ')}` : ''}` },
                { s: 1, label: 'Registration', value: `${d.entryType === 'invitational' ? 'Invitational' : 'Open registration'} · up to ${d.teamCap} teams · $${d.entryFee || 0}\n${d.entryType === 'invitational' ? 'Requests close' : 'Closes'} ${isValidDate(d.registrationDeadline) ? fmtDate(d.registrationDeadline) : '—'}` },
                { s: 2, label: 'Rounds', value: `${d.prelimRounds} rounds, ${d.ballotsPerRound} judges each${(d.elimTeams ?? 0) > 0 ? `, then ${ELIM_OPTIONS.find((o) => o.teams === d.elimTeams)!.label.toLowerCase()}` : ''}\n${describePairing({ ...(d as unknown as Tournament), randomRounds: Number(d.randomRounds) || 1 })}` },
                {
                  s: 3,
                  label: 'Score sheet and rules',
                  value: `${describeScoring(Number(d.witnessesPerSide) || 0, { ...d.scoring, extra: parseExtraLines(d.extraLines) })}\n${(() => {
                    const n = describeRules(d.rules).reduce((a, g) => a + g.lines.length, 0) + d.customRules.split('\n').filter((l) => l.trim()).length;
                    return n === 0 ? 'No rules ticked' : `${n} rule${n === 1 ? '' : 's'} listed for teams`;
                  })()}`,
                },
                { s: 4, label: 'Case', value: d.caseId ? data.cases.find((x) => x.id === d.caseId)?.title ?? '' : 'Decide later' },
              ].map((r, i) => {
                const bad = Object.keys(problems(r.s)).length > 0;
                return (
                  <View key={r.label} style={{ flexDirection: 'row', gap: space.md, padding: space.lg, borderTopWidth: i ? 1 : 0, borderTopColor: c.line, alignItems: 'flex-start' }}>
                    <Ionicons name={bad ? 'alert-circle' : 'checkmark-circle'} size={22} color={bad ? c.warn : c.good} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ color: c.ink, fontWeight: '800', fontSize: 15 }}>{r.label}</Text>
                      <Text style={{ color: bad ? c.warn : c.muted, fontSize: 14, lineHeight: 20 }}>{bad ? Object.values(problems(r.s))[0] : r.value}</Text>
                    </View>
                    <Pressable onPress={() => go(r.s)} accessibilityRole="button" accessibilityLabel={`Edit ${r.label}`} hitSlop={8}>
                      <Text style={{ color: c.accent, fontWeight: '700' }}>Edit</Text>
                    </Pressable>
                  </View>
                );
              })}
            </View>
          )}
          {last && backend.kind === 'supabase' && me.organizer !== 'approved' && !me.isAdmin && (!existing || existing.approved === false) && (
            <Body muted>It stays unlisted, visible only to you, until a site admin approves you as an organizer. Ask for approval on the Me tab; it only happens once.</Body>
          )}
          {errors.save && <Body style={{ color: c.bad }}>{errors.save}</Body>}
        </View>

        {wide && <Preview d={d} />}
      </ScrollView>

      {/* Back and Next always in reach, with how far along the setup is. */}
      <View style={{ backgroundColor: c.surface, borderTopWidth: 1, borderTopColor: c.line, ...shadow }}>
        <View style={{ width: '100%', maxWidth: CONTENT_MAX + 120, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: pad, paddingVertical: space.md }}>
          {step > 0 ? (
            <Pressable onPress={() => go(step - 1)} accessibilityRole="button" hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Ionicons name="chevron-back" size={18} color={c.accent} />
              <Text style={{ color: c.accent, fontWeight: '700', fontSize: 15 }}>{wide ? `Back: ${STEPS[step - 1].title}` : 'Back'}</Text>
            </Pressable>
          ) : null}
          <View style={{ flex: 1, alignItems: wide ? 'center' : 'flex-start' }}>
            <Text style={{ color: c.muted, fontSize: 13 }}>{`${doneCount} of ${STEPS.length - 1} steps done`}</Text>
            {draftKey && savedAt ? <Text style={{ color: c.muted, fontSize: 12 }}>{`Draft saved ${savedAt}`}</Text> : null}
          </View>
          {last ? (
            <Row style={{ flexWrap: 'nowrap' }}>
              {(!existing || existing.status === 'draft') && <Button small kind="secondary" title={wide ? 'Save as draft' : 'Draft'} disabled={busy} onPress={() => finish(false)} />}
              <Button small title={existing && existing.status !== 'draft' ? 'Save changes' : wide ? 'Publish and open registration' : 'Publish'} disabled={busy} onPress={() => finish(true)} />
            </Row>
          ) : (
            <Button small title={wide ? `Next: ${STEPS[step + 1].title}` : 'Next'} onPress={next} />
          )}
        </View>
      </View>
    </View>
  );
}

type StepState = (i: number) => 'done' | 'now' | 'todo' | 'fix';

function StepMark({ n, st }: { n: number; st: ReturnType<StepState> }) {
  const c = useTheme();
  const bg = st === 'now' ? c.brand : st === 'done' ? c.good : st === 'fix' ? c.warn : 'transparent';
  return (
    <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: bg, borderWidth: st === 'todo' ? 1.5 : 0, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}>
      {st === 'done' ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : st === 'fix' ? <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>!</Text> : <Text style={{ color: st === 'now' ? '#FFFFFF' : c.muted, fontWeight: '800', fontSize: 13 }}>{n}</Text>}
    </View>
  );
}

/** Desktop: every step in a list you can click, with a tick when it's complete. */
function Sidebar({ step, state, onPick }: { step: number; state: StepState; onPick: (i: number) => void }) {
  const c = useTheme();
  return (
    <View style={{ width: 240, backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, paddingVertical: space.sm, ...shadow }}>
      {STEPS.map((s, i) => {
        const st = state(i);
        return (
          <Pressable
            key={s.title}
            onPress={() => onPick(i)}
            accessibilityRole="tab"
            accessibilityState={{ selected: i === step }}
            style={(p) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 11, paddingHorizontal: space.lg, borderLeftWidth: 4, borderLeftColor: i === step ? c.gold : 'transparent', backgroundColor: i === step ? tint(c.gold, 0.1) : (p as { hovered?: boolean }).hovered ? c.surfaceAlt : 'transparent' })}
          >
            <StepMark n={i + 1} st={st} />
            <Text style={{ flex: 1, color: i === step ? c.ink : c.muted, fontWeight: i === step ? '800' : '600', fontSize: 14 }}>{s.title}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Phones: the steps as a scrolling strip across the top. */
function StepStrip({ step, state, onPick }: { step: number; state: StepState; onPick: (i: number) => void }) {
  const c = useTheme();
  return (
    <View style={{ backgroundColor: c.surface, borderBottomWidth: 1, borderBottomColor: c.line }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.md, gap: 4 }}>
        {STEPS.map((s, i) => (
          <Pressable key={s.title} onPress={() => onPick(i)} accessibilityRole="tab" accessibilityState={{ selected: i === step }} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 8, borderBottomWidth: 3, borderBottomColor: i === step ? c.gold : 'transparent' }}>
            <StepMark n={i + 1} st={state(i)} />
            <Text style={{ color: i === step ? c.ink : c.muted, fontWeight: i === step ? '800' : '600', fontSize: 13 }}>{s.title}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

/** Desktop: how the competition will look to teams, updating as the director types. */
function Preview({ d }: { d: Draft }) {
  const c = useTheme();
  const rows: [string, string][] = [
    ['Format', `${d.prelimRounds || '?'} rounds${(d.elimTeams ?? 0) > 0 ? ` + top ${d.elimTeams}` : ''}`],
    ['Field', `Up to ${d.teamCap || '?'} teams`],
    ['Entry', Number(d.entryFee) ? `$${d.entryFee} per team` : 'Free'],
    [d.entryType === 'invitational' ? 'Requests close' : 'Registration closes', isValidDate(d.registrationDeadline) ? fmtDate(d.registrationDeadline) : '—'],
  ];
  return (
    <View style={{ width: 280, gap: space.sm }}>
      <Text style={{ color: c.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1.4, textTransform: 'uppercase' }}>What teams will see</Text>
      <View style={{ backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, overflow: 'hidden', ...shadow }}>
        <View style={{ height: 120, justifyContent: 'flex-end' }}>
          <Photo file="courtroom-grand.jpg" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(8,20,42,0.55)' }} />
          <View style={{ padding: space.md, gap: 2 }}>
            <Text numberOfLines={1} style={{ color: c.gold, fontSize: 10, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' }}>{d.hostName ? `Hosted by ${d.hostName}` : 'Host'}</Text>
            <Text numberOfLines={2} style={{ color: '#FFFFFF', fontFamily: display.heavy, fontWeight: '800', fontSize: 22, lineHeight: 23, textTransform: 'uppercase' }}>{d.name || 'Your competition'}</Text>
          </View>
        </View>
        <View style={{ padding: space.md, gap: 8 }}>
          <Text style={{ color: c.muted, fontSize: 13 }}>{`${isValidDate(d.startDate) && isValidDate(d.endDate) ? fmtRange(d.startDate, d.endDate) : 'Dates'} · ${d.city || 'City'}`}</Text>
          {rows.map(([k, v]) => (
            <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, borderTopWidth: 1, borderTopColor: c.line, paddingTop: 8 }}>
              <Text style={{ color: c.muted, fontSize: 12, fontWeight: '700' }}>{k}</Text>
              <Text numberOfLines={1} style={{ color: c.ink, fontSize: 13, fontWeight: '700', flexShrink: 1 }}>{v}</Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

function Panel({ title, children }: { title?: string; children: React.ReactNode }) {
  const c = useTheme();
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, padding: space.lg, gap: space.lg }}>
      {title ? <Text style={{ color: c.ink, fontFamily: display.heavy, fontWeight: '800', fontSize: 22, textTransform: 'uppercase' }}>{title}</Text> : null}
      {children}
    </View>
  );
}

/** Two fields side by side on a desktop, stacked on a phone. */
function Pair({ wide, children }: { wide: boolean; children: React.ReactNode }) {
  return <Triple wide={wide}>{children}</Triple>;
}
function Triple({ wide, children }: { wide: boolean; children: React.ReactNode }) {
  const items = Array.isArray(children) ? children : [children];
  return (
    <View style={{ flexDirection: wide ? 'row' : 'column', gap: space.lg, alignItems: wide ? 'flex-start' : 'stretch' }}>
      {items.map((ch, i) => (
        <View key={i} style={{ flex: wide ? 1 : undefined, minWidth: 0 }}>
          {ch}
        </View>
      ))}
    </View>
  );
}

function Choice({ label, sub, on, onPress }: { label: string; sub?: string; on: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: on }} style={{ flexDirection: 'row', gap: space.md, alignItems: 'center', borderWidth: on ? 2 : 1, borderColor: on ? c.brand : c.line, borderRadius: radius.md, padding: space.md, backgroundColor: on ? tint(c.gold, 0.1) : c.surface }}>
      <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? c.brand : c.muted} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: c.ink, fontWeight: '700', fontSize: 15 }}>{label}</Text>
        {sub && <Text style={{ color: c.muted, marginTop: 2 }}>{sub}</Text>}
      </View>
    </Pressable>
  );
}

function withoutDraftFields(d: Draft) {
  const { extraLines: _extra, perSchool: _per, ...rest } = d;
  return rest;
}
