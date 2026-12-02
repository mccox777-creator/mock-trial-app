import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Body, Button, Card, Empty, H1, H2, Label, Loading, Pill, Row, Screen, Segmented } from '../components/ui';
import { useStore } from '../lib/store';
import { radius, space, useTheme } from '../lib/theme';
import type { VisitStats } from '../lib/types';

const RANGES = [
  { id: '1', label: 'Today' },
  { id: '7', label: '7 days' },
  { id: '30', label: '30 days' },
  { id: '90', label: '90 days' },
] as const;
type Range = (typeof RANGES)[number]['id'];

const DEVICE: Record<string, string> = { phone: 'Phone', tablet: 'Tablet', desktop: 'Computer', '': 'Unknown' };

function country(code: string | null) {
  if (!code) return 'Unknown';
  try {
    return new Intl.DisplayNames(undefined, { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

function shortSite(s: string) {
  return s.replace(/^www\./, '');
}

/** Shown in the viewer's own time zone (the database stores UTC). */
function ago(s: string) {
  const m = Math.round((Date.now() - new Date(s).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 24 * 60) return `${Math.round(m / 60)} hr ago`;
  return new Date(s).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function Bars({ rows }: { rows: { label: string; n: number }[] }) {
  const c = useTheme();
  const peak = Math.max(1, ...rows.map((r) => r.n));
  return (
    <View style={{ gap: 6, marginTop: space.sm }}>
      {rows.map((r) => (
        <View key={r.label} style={{ gap: 2 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Body numberOfLines={1} style={{ flex: 1 }}>{r.label}</Body>
            <Body muted>{r.n.toLocaleString()}</Body>
          </Row>
          <View style={{ height: 6, borderRadius: radius.sm, backgroundColor: c.surfaceAlt }}>
            <View style={{ width: `${(r.n / peak) * 100}%`, height: 6, borderRadius: radius.sm, backgroundColor: c.accent }} />
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * Site owner only. Numbers come from owner_visit_stats (migration 0019), which refuses everyone but the owner,
 * admins included. Visits are sent by the website (VisitTracker) and by the tag on courtroomdrills.com (worker/visits.ts).
 */
export default function VisitorsScreen() {
  const { me, backend } = useStore();
  const c = useTheme();
  const [range, setRange] = useState<Range>('30');
  const [site, setSite] = useState<string>('all');
  const [data, setData] = useState<VisitStats | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try {
      setData(await backend.admin.visitStats(Number(range), site === 'all' ? null : site));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load.');
    }
  }, [backend, range, site]);
  useEffect(() => {
    if (me?.isOwner) load();
  }, [load, me?.isOwner]);

  if (!me?.isOwner) return <Screen><Empty title="Owner only" body="Only the site owner can see this page." /></Screen>;
  if (err) return <Screen><Empty title="Could not load visitors" body={err} action={<Button small title="Try again" onPress={load} />} /></Screen>;
  if (!data) return <Loading />;

  const t = data.totals;
  const days = data.byDay;
  const peak = Math.max(1, ...days.map((d) => d.visits));
  const sites = Array.from(new Set([...data.sites, ...(site !== 'all' ? [site] : [])]));

  return (
    <Screen>
      <H1>Visitors</H1>
      <Body muted>
        Only you can see this page. Your own visits are left out. A visit is one person on one day; page views count every page they opened.
      </Body>

      <Segmented value={range} onChange={setRange} options={RANGES.map((r) => ({ id: r.id, label: r.label }))} />
      {sites.length > 1 && (
        <Segmented value={site} onChange={setSite} options={[{ id: 'all', label: 'All sites' }, ...sites.map((s) => ({ id: s, label: shortSite(s) }))]} />
      )}

      <Row style={{ flexWrap: 'wrap' }}>
        {[
          { v: t.todayVisits, l: 'Visits today' },
          { v: t.visits, l: range === '1' ? 'Visits' : `Visits, ${range} days` },
          { v: t.views, l: 'Page views' },
          { v: t.signedIn, l: 'Signed-in people' },
        ].map((s) => (
          <Card key={s.l} style={{ flexGrow: 1, flexBasis: 140 }}>
            <H1>{s.v.toLocaleString()}</H1>
            <Body muted>{s.l}</Body>
          </Card>
        ))}
      </Row>

      {t.views === 0 ? (
        <Empty
          title="No visits yet"
          body="Visits start counting once this version of the website is live and migration 0019 has run. For courtroomdrills.com, its pages need the visit tag."
        />
      ) : (
        <>
          {days.length > 1 && (
            <Card>
              <H2>Visits per day</H2>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120, gap: 2, marginTop: space.sm }}>
                {days.map((d) => (
                  <View key={d.day} style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}>
                    <View style={{ height: Math.max(2, (d.visits / peak) * 110), backgroundColor: c.accent, borderRadius: 2 }} />
                  </View>
                ))}
              </View>
              <Row style={{ justifyContent: 'space-between' }}>
                <Body muted style={{ fontSize: 11 }}>{new Date(`${days[0].day}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</Body>
                <Body muted style={{ fontSize: 11 }}>{`Busiest day: ${peak.toLocaleString()}`}</Body>
                <Body muted style={{ fontSize: 11 }}>Today</Body>
              </Row>
            </Card>
          )}

          {site === 'all' && data.bySite.length > 1 && (
            <Card>
              <H2>By site</H2>
              <Bars rows={data.bySite.map((s) => ({ label: shortSite(s.site), n: s.visits }))} />
            </Card>
          )}

          <Card>
            <H2>Top pages</H2>
            <Bars rows={data.pages.slice(0, 12).map((p) => ({
              label: `${p.label ? `${p.label} (${p.path})` : p.path}${site === 'all' && data.bySite.length > 1 ? ` · ${shortSite(p.site)}` : ''}`,
              n: p.views,
            }))} />
          </Card>

          <Card>
            <H2>Where they came from</H2>
            {data.referrers.length === 0 ? <Body muted>Everyone typed the address or used a bookmark.</Body> : <Bars rows={data.referrers.map((r) => ({ label: r.referrer, n: r.visits }))} />}
          </Card>

          <Row style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <Card style={{ flexGrow: 1, flexBasis: 260 }}>
              <H2>Countries</H2>
              <Bars rows={data.countries.map((x) => ({ label: country(x.country), n: x.visits }))} />
            </Card>
            <Card style={{ flexGrow: 1, flexBasis: 260 }}>
              <H2>Devices</H2>
              <Bars rows={data.devices.map((x) => ({ label: DEVICE[x.device] ?? x.device, n: x.visits }))} />
            </Card>
          </Row>

          <Label>Signed-in people</Label>
          {data.people.length === 0 ? (
            <Body muted>No signed-in visits in this period. Guests aren't named: only their country and device are known.</Body>
          ) : (
            data.people.map((p) => (
              <Card key={p.userId}>
                <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <H2 numberOfLines={1}>{p.name || p.email}</H2>
                  <Pill text={`${p.days} ${p.days === 1 ? 'day' : 'days'}`} tone="accent" />
                </Row>
                {!!p.name && <Body>{p.email}</Body>}
                <Body muted>{`${p.views.toLocaleString()} page views · last seen ${ago(p.lastSeen)}`}</Body>
              </Card>
            ))
          )}

          <Label>Latest visits</Label>
          {data.recent.slice(0, 50).map((v, i) => (
            <Card key={`${v.at}-${i}`}>
              <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <Body numberOfLines={1} style={{ flex: 1, fontWeight: '700' }}>{v.label || v.path}</Body>
                <Body muted>{ago(v.at)}</Body>
              </Row>
              <Body muted>
                {[v.name ?? 'Guest', shortSite(v.site), country(v.country), DEVICE[v.device ?? ''] ?? v.device, v.referrer ? `from ${v.referrer}` : null].filter(Boolean).join(' · ')}
              </Body>
            </Card>
          ))}
        </>
      )}

      <Card>
        <H2>Adding courtroomdrills.com</H2>
        <Body muted>
          Paste this line into the head of every courtroomdrills.com page (or its shared layout). It sends the page name only, uses no cookies, and skips visitors who ask not to be tracked.
        </Body>
        <Body style={{ fontFamily: 'monospace', fontSize: 13 }}>{'<script src="https://app.mocktrialcentral.com/visit.js" defer></script>'}</Body>
      </Card>
      <Button small kind="ghost" title="Refresh" onPress={load} />
    </Screen>
  );
}
