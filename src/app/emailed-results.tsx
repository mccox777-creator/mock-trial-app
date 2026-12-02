import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, View } from 'react-native';
import { router } from 'expo-router';
import { Body, Button, Card, Empty, Field, H1, H2, Label, Loading, Mono, Pill, Row, Screen, Segmented } from '../components/ui';
import { clearHistoryCache, useHistory, useStore } from '../lib/store';
import { fmtDateTime } from '../lib/format';
import { finishText, schoolOfTeam } from '../lib/history';
import { LEVELS, isAdminFor, type EmailedResult, type Level, type PastEvent } from '../lib/types';

const STATUS: Record<EmailedResult['status'], { text: string; tone: 'neutral' | 'good' | 'warn' | 'bad' }> = {
  pending: { text: 'Waiting', tone: 'warn' },
  approved: { text: 'In the record', tone: 'good' },
  rejected: { text: 'Turned down', tone: 'neutral' },
  unreadable: { text: 'Nothing read', tone: 'bad' },
  withdrawn: { text: 'Undone', tone: 'neutral' },
};

/** Same id shape as the record (season-term-name), so a corrected name or season gets its own id. */
const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const idFor = (e: PastEvent) => `${e.season}-${e.term.toLowerCase()}-${slug(e.name)}`.slice(0, 120).replace(/-+$/, '');

/** Rename a school everywhere in a draft: its results and its team names ("Old 2" -> "New 2"). */
function renameSchool(e: PastEvent, from: string, to: string): PastEvent {
  const team = (t: string) => (schoolOfTeam(t) === from ? to + t.slice(from.length) : t);
  return {
    ...e,
    results: e.results.map((r) => (r.school === from ? { ...r, school: to, team: team(r.team) } : r)),
    participants: e.participants.map(team),
  };
}

/**
 * Results organizers emailed to results@mocktrialcentral.com. Chris chose (2026-11-29) that an admin approves every
 * one: Approve adds the draft to the record and the Mock Trial ELO Ratings; nothing counts before that.
 * The database enforces who can do this (migration 0012); this screen is only a convenience.
 */
export default function EmailedResultsScreen() {
  const { me, backend } = useStore();
  const [tab, setTab] = useState<'waiting' | 'done'>('waiting');
  const [rows, setRows] = useState<EmailedResult[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await backend.admin.emailedResults());
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load.');
    }
  }, [backend]);
  useEffect(() => {
    load();
  }, [load]);

  if (!me?.isAdmin) return <Screen><Empty title="Admins only" body="This page is for the site's admins." /></Screen>;
  if (!rows) return err ? <Screen><Body>{err}</Body></Screen> : <Loading />;

  const waiting = rows.filter((r) => r.status === 'pending' || r.status === 'unreadable');
  const done = rows.filter((r) => r.status !== 'pending' && r.status !== 'unreadable');
  const shown = tab === 'waiting' ? waiting : done;

  return (
    <Screen>
      <H1>Emailed results</H1>
      <Body muted>
        Organizers email results to results@mocktrialcentral.com. Each email is read into a draft here. Check it against the files they sent, fix anything that was misread, then approve it. Only approved results count toward the Mock Trial ELO Ratings.
      </Body>
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { id: 'waiting', label: `To review (${waiting.length})` },
          { id: 'done', label: `Decided (${done.length})` },
        ]}
      />
      {err && <Body style={{ color: '#B42318' }}>{err}</Body>}
      {shown.length === 0 ? (
        <Empty
          title={tab === 'waiting' ? 'Nothing to review' : 'Nothing decided yet'}
          body={tab === 'waiting' ? 'When someone emails results, they show up here and you get a notification.' : 'Approved and turned-down emails show up here.'}
        />
      ) : (
        shown.map((r) => <EmailCard key={r.id} r={r} canDecide={isAdminFor(me, r.level)} onChanged={load} onError={setErr} />)
      )}
    </Screen>
  );
}

function EmailCard({ r, canDecide, onChanged, onError }: { r: EmailedResult; canDecide: boolean; onChanged: () => Promise<void>; onError: (e: string | null) => void }) {
  const { backend, refresh, me } = useStore();
  const { events } = useHistory();
  const [open, setOpen] = useState(r.status === 'pending');
  const [draft, setDraft] = useState<PastEvent | null>(r.draft);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [clash, setClash] = useState(false);
  const [note, setNote] = useState('');

  const schools = useMemo(() => (draft ? [...new Set([...draft.results.map((x) => x.school), ...draft.participants.map(schoolOfTeam)])] : []), [draft]);
  const known = useMemo(() => new Set((events ?? []).flatMap((e) => [...e.results.map((x) => x.school), ...e.participants.map(schoolOfTeam)])), [events]);
  // With every rename applied and the id redone, this is what Approve sends.
  const final = useMemo(() => {
    if (!draft) return null;
    let e = draft;
    for (const [from, to] of Object.entries(names)) if (to.trim() && to.trim() !== from) e = renameSchool(e, from, to.trim());
    return { ...e, id: idFor(e) };
  }, [draft, names]);
  const existing = final ? (events ?? []).find((e) => e.id === final.id && !(r.status === 'approved' && r.pastEventId === e.id)) : undefined;

  const act = async (f: () => Promise<unknown>) => {
    onError(null);
    setBusy(true);
    try {
      await f();
      clearHistoryCache();
      await Promise.all([onChanged(), refresh()]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'That did not work.';
      if (/already in the record/.test(msg)) setClash(true);
      onError(msg);
    } finally {
      setBusy(false);
    }
  };
  const openFile = (path: string) => act(async () => Linking.openURL(await backend.admin.emailedFileLink(path)));
  const set = (patch: Partial<PastEvent>) => draft && setDraft({ ...draft, ...patch });
  const removeResult = (i: number) => draft && setDraft({ ...draft, results: draft.results.filter((_, j) => j !== i) });
  const st = STATUS[r.status];
  // Pending, or turned down / undone earlier and being reconsidered.
  const editable = canDecide && (r.status === 'pending' || r.status === 'rejected' || r.status === 'withdrawn');

  return (
    <Card>
      <Row>
        <H2>{r.draft?.name ?? r.subject ?? '(no subject)'}</H2>
        <Pill text={st.text} tone={st.tone} />
      </Row>
      <Body muted>{`${r.fromName ? `${r.fromName} · ` : ''}${r.fromAddress} · ${fmtDateTime(r.receivedAt)}`}</Body>
      <Row>
        <Pill text={r.fromVerified ? 'Sender verified' : 'Sender not verified'} tone={r.fromVerified ? 'good' : 'bad'} />
        <Pill text={r.senderIsOrganizer ? 'Approved organizer' : r.senderUserId ? 'Has an account' : 'No account'} tone={r.senderIsOrganizer ? 'good' : 'neutral'} />
      </Row>
      {me?.isOwner && (r.status === 'pending' || r.status === 'unreadable') ? (
        <View style={{ gap: 4 }}>
          <Label>Circuit</Label>
          <Segmented<Level>
            value={r.level}
            onChange={(lvl) => lvl !== r.level && act(() => backend.admin.moveEmailedResult(r.id, lvl))}
            options={LEVELS.map((l) => ({ id: l.id, label: l.label }))}
          />
          {!r.senderUserId && <Body muted>No account sent this, so it was filed under law school. Move it if it belongs to another circuit.</Body>}
        </View>
      ) : (
        <Body muted>{`Circuit: ${LEVELS.find((l) => l.id === r.level)?.label ?? r.level}`}</Body>
      )}
      {!r.fromVerified && <Body muted>Cloudflare could not confirm this email really came from that address. Treat it as possibly fake.</Body>}
      {!open && <Button small kind="ghost" title="Show" onPress={() => setOpen(true)} />}
      {open && (
        <>
          {!!r.subject && <Body>{`Subject: ${r.subject}`}</Body>}
          {r.files.length > 0 && (
            <Row>
              {r.files.map((f) => (f.path ? <Button key={f.path} small kind="secondary" title={`Open ${f.name}`} onPress={() => openFile(f.path!)} /> : <Body key={f.name} muted>{f.name}</Body>))}
            </Row>
          )}
          {!!r.bodyExcerpt && <Body muted numberOfLines={12}>{r.bodyExcerpt}</Body>}
          {!!r.readerNotes && <Body style={{ color: '#B54708' }}>{`Reader's notes: ${r.readerNotes}`}</Body>}

          {final && draft && (
            <>
              <Label>What will be added</Label>
              {editable ? (
                <>
                  <Field label="Competition" value={draft.name} onChangeText={(name) => set({ name })} />
                  <Row>
                    <View style={{ flex: 1 }}>
                      <Field label="Season" hint="Like 2026-27" value={draft.season} onChangeText={(season) => set({ season })} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Segmented value={draft.term} onChange={(term) => set({ term })} options={[{ id: 'Fall', label: 'Fall' }, { id: 'Spring', label: 'Spring' }]} />
                    </View>
                  </Row>
                  <Field label="Dates" hint="Like October 2-4" value={draft.dates ?? ''} onChangeText={(dates) => set({ dates: dates || null })} />
                </>
              ) : (
                <Body>{`${final.name} · ${final.term} ${final.season}${final.dates ? ` · ${final.dates}` : ''}`}</Body>
              )}
              <Mono muted>{`${final.participants.length} teams, ${new Set(final.participants.map(schoolOfTeam)).size} schools`}</Mono>

              <Label>Finishes</Label>
              {final.results.map((x, i) => (
                <Row key={`${x.team}-${i}`} style={{ justifyContent: 'space-between' }}>
                  <Body style={{ flex: 1 }}>{`${finishText(x)}: ${x.team}`}</Body>
                  {editable && <Button small kind="ghost" title="Remove" onPress={() => removeResult(i)} />}
                </Row>
              ))}
              <Body muted numberOfLines={8}>{`Every team that competed: ${final.participants.join(', ') || 'none listed'}`}</Body>

              {editable && (
                <>
                  <Label>School names</Label>
                  <Body muted>Ratings follow the school name, so it must match the record exactly. These schools are not in the record yet: fix the spelling, or leave it if it really is a school's first competition.</Body>
                  {schools.filter((x) => !known.has(x)).length === 0 && <Body muted>Every school matches the record.</Body>}
                  {schools.filter((x) => !known.has(x)).map((x) => (
                    <Field
                      key={x}
                      label={known.has((names[x] ?? x).trim()) ? `${x} · now matches the record` : `${x} · New`}
                      value={names[x] ?? x}
                      onChangeText={(v) => setNames({ ...names, [x]: v })}
                      autoCapitalize="words"
                    />
                  ))}
                </>
              )}
              {existing && editable && (
                <Body style={{ color: '#B54708' }}>{`${existing.name} (${existing.term} ${existing.season}) is already in the record. Approving with Replace puts this version in its place.`}</Body>
              )}
            </>
          )}

          {canDecide && (
            <>
              {r.status === 'pending' && <Field label="Note (optional)" hint="Kept with the email, e.g. why it was turned down." value={note} onChangeText={setNote} />}
              <Row>
                {editable && final && (
                  <Button
                    small
                    disabled={busy}
                    title={existing || clash ? 'Replace and approve' : 'Approve'}
                    onPress={() => act(() => backend.admin.approveEmailedResult(r.id, final, !!existing || clash))}
                  />
                )}
                {(r.status === 'pending' || r.status === 'unreadable') && (
                  <Button small kind="ghost" disabled={busy} title="Turn down" onPress={() => act(() => backend.admin.rejectEmailedResult(r.id, note))} />
                )}
                {r.status === 'approved' && (
                  <>
                    {r.pastEventId && <Button small kind="secondary" title="Open in the record" onPress={() => router.push(`/history/${r.pastEventId}`)} />}
                    <Button small kind="danger" disabled={busy} title="Undo" onPress={() => act(() => backend.admin.undoEmailedResult(r.id))} />
                  </>
                )}
              </Row>
            </>
          )}
          {!!r.adminNote && <Body muted>{`Note: ${r.adminNote}`}</Body>}
        </>
      )}
    </Card>
  );
}
