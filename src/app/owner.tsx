import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Body, Button, Card, Empty, Field, H1, H2, Label, Loading, Pill, Row, Screen, Segmented } from '../components/ui';
import { useStore } from '../lib/store';
import { radius, space, useTheme } from '../lib/theme';
import { LEVELS, type AccountRow, type Level } from '../lib/types';

const DAY = 24 * 60 * 60 * 1000;
const ROLE_LABEL: Record<AccountRow['roles'][number], string> = {
  owner: 'Owner', admin: 'Admin', organizer: 'Organizer', coach: 'Coach', competitor: 'Competitor', judge: 'Judge',
};

/** Shown in the viewer's own time zone (the database stores UTC). */
function when(s: string | null) {
  if (!s) return 'never';
  return new Date(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function levelLabel(l: Level | null) {
  return l ? LEVELS.find((x) => x.id === l)?.label ?? l : 'Not chosen';
}

function csvCell(v: string) {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function toCsv(rows: AccountRow[]) {
  const head = ['Name', 'Email', 'School', 'Roles', 'Circuit', 'Signed up', 'Last sign-in', 'Email confirmed'];
  const lines = rows.map((r) =>
    [r.name, r.email, r.school, r.roles.map((x) => ROLE_LABEL[x]).join('; '), levelLabel(r.level), r.signedUpAt, r.lastSignInAt ?? '', r.emailConfirmed ? 'yes' : 'no']
      .map(csvCell)
      .join(','),
  );
  return [head.join(','), ...lines].join('\n');
}

/**
 * Site owner only. The list comes from owner_list_users (migration 0017), which refuses everyone but the owner,
 * admins included, so this screen is only a view onto it.
 */
export default function OwnerScreen() {
  const { me, backend } = useStore();
  const c = useTheme();
  const [rows, setRows] = useState<AccountRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [level, setLevel] = useState<'all' | Level | 'none'>('all');
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try {
      setRows(await backend.admin.accounts());
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load.');
    }
  }, [backend]);
  useEffect(() => {
    if (me?.isOwner) load();
  }, [load, me?.isOwner]);

  const stats = useMemo(() => {
    if (!rows) return null;
    const now = Date.now();
    const since = (days: number) => rows.filter((r) => now - new Date(r.signedUpAt).getTime() < days * DAY).length;
    // Sign-ups in each of the last 8 weeks, oldest first.
    const weeks = Array.from({ length: 8 }, (_, i) => {
      const end = now - (7 - i) * 7 * DAY;
      const start = end - 7 * DAY;
      const n = rows.filter((r) => { const t = new Date(r.signedUpAt).getTime(); return t >= start && t < end; }).length;
      return { label: new Date(start).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' }), n };
    });
    const byRole = (Object.keys(ROLE_LABEL) as AccountRow['roles'][number][])
      .map((k) => ({ k, n: rows.filter((r) => r.roles.includes(k)).length }))
      .filter((x) => x.n > 0);
    const noRole = rows.filter((r) => r.roles.length === 0).length;
    return {
      total: rows.length, week: since(7), month: since(30),
      active: rows.filter((r) => r.lastSignInAt && now - new Date(r.lastSignInAt).getTime() < 30 * DAY).length,
      weeks, byRole, noRole,
      byLevel: [...LEVELS.map((l) => ({ id: l.id as Level | 'none', label: l.label, n: rows.filter((r) => r.level === l.id).length })),
        { id: 'none' as const, label: 'Not chosen', n: rows.filter((r) => !r.level).length }],
    };
  }, [rows]);

  const shown = useMemo(() => {
    if (!rows) return [];
    const s = q.trim().toLowerCase();
    return rows.filter((r) =>
      (level === 'all' || (level === 'none' ? !r.level : r.level === level)) &&
      (!s || [r.name, r.email, r.school].some((x) => x.toLowerCase().includes(s))),
    );
  }, [rows, q, level]);

  const exportCsv = async () => {
    const csv = toCsv(shown);
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `mock-trial-central-signups-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setNote(`Downloaded ${shown.length} accounts.`);
    } else {
      await Clipboard.setStringAsync(csv);
      setNote(`Copied ${shown.length} accounts as CSV. Paste into a spreadsheet or an email to yourself.`);
    }
  };

  if (!me?.isOwner) return <Screen><Empty title="Owner only" body="Only the site owner can see this page." /></Screen>;
  if (err) return <Screen><Empty title="Could not load sign-ups" body={err} action={<Button small title="Try again" onPress={load} />} /></Screen>;
  if (!rows || !stats) return <Loading />;

  const peak = Math.max(1, ...stats.weeks.map((w) => w.n));

  return (
    <Screen>
      <H1>Sign-ups</H1>
      <Body muted>Only you can see this page. The database refuses it for admins and everyone else.</Body>

      <Row style={{ flexWrap: 'wrap' }}>
        {[
          { v: stats.total, l: 'Accounts' },
          { v: stats.week, l: 'New this week' },
          { v: stats.month, l: 'New in 30 days' },
          { v: stats.active, l: 'Signed in, 30 days' },
        ].map((s) => (
          <Card key={s.l} style={{ flexGrow: 1, flexBasis: 140 }}>
            <H1>{String(s.v)}</H1>
            <Body muted>{s.l}</Body>
          </Card>
        ))}
      </Row>

      <Card>
        <H2>New accounts per week</H2>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: space.sm, marginTop: space.sm }}>
          {stats.weeks.map((w) => (
            <View key={w.label} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
              <Body style={{ fontSize: 12 }}>{String(w.n)}</Body>
              <View style={{ width: '100%', height: Math.max(2, (w.n / peak) * 80), backgroundColor: c.accent, borderRadius: radius.sm }} />
              <Body muted style={{ fontSize: 11 }} numberOfLines={1}>{w.label}</Body>
            </View>
          ))}
        </View>
      </Card>

      <Card>
        <H2>Who they are</H2>
        <Row style={{ flexWrap: 'wrap' }}>
          {stats.byRole.map((r) => <Pill key={r.k} text={`${ROLE_LABEL[r.k]} ${r.n}`} />)}
          {stats.noRole > 0 && <Pill text={`No role yet ${stats.noRole}`} tone="warn" />}
        </Row>
        <Row style={{ flexWrap: 'wrap' }}>
          {stats.byLevel.filter((l) => l.n > 0).map((l) => <Pill key={l.id} text={`${l.label} ${l.n}`} tone="accent" />)}
        </Row>
      </Card>

      <Label>Everyone</Label>
      <Field label="Search" placeholder="Name, email or school" value={q} onChangeText={setQ} autoCapitalize="none" />
      <Segmented
        value={level}
        onChange={setLevel}
        options={[{ id: 'all', label: 'All' }, ...LEVELS.map((l) => ({ id: l.id, label: l.short })), { id: 'none', label: 'No circuit' }]}
      />
      <Row>
        <Button small kind="secondary" title={Platform.OS === 'web' ? `Download CSV (${shown.length})` : `Copy CSV (${shown.length})`} onPress={exportCsv} />
        <Button small kind="ghost" title="Refresh" onPress={load} />
      </Row>
      {note && <Body muted>{note}</Body>}

      {shown.length === 0 ? (
        <Empty title="Nobody matches" body="Try another search or circuit." />
      ) : (
        shown.map((r) => (
          <Card key={r.userId}>
            <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <H2 numberOfLines={1}>{r.name || r.email}</H2>
              <Pill text={levelLabel(r.level)} tone={r.level ? 'accent' : 'warn'} />
            </Row>
            <Body>{r.email}{r.emailConfirmed ? '' : ' (not confirmed)'}</Body>
            {!!r.school && <Body muted>{r.school}</Body>}
            {r.roles.length > 0 && (
              <Row style={{ flexWrap: 'wrap' }}>
                {r.roles.map((x) => <Pill key={x} text={ROLE_LABEL[x]} tone={x === 'owner' || x === 'admin' ? 'good' : 'neutral'} />)}
              </Row>
            )}
            <Body muted>{`Joined ${when(r.signedUpAt)} · last signed in ${when(r.lastSignInAt)}`}</Body>
          </Card>
        ))
      )}
    </Screen>
  );
}
