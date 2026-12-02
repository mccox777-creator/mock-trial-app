import React, { useEffect, useMemo, useState } from 'react';
import { Image, Linking, Platform, Pressable, ScrollView, Text, View, type ViewStyle } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CONTENT_MAX, display, radius, shadow, space, tint, useTheme, useWide } from '../lib/theme';
import { HERO_POSTER, HERO_VIDEO, coverFile, crestOf, mediaUrl, youtubeId, youtubeThumb } from '../lib/media';
import { fmtDate, fmtRange, nowLocal, todayLocal } from '../lib/format';
import { resultFor, teamName } from '../lib/scoring';
import { roundName } from '../lib/elims';
import { eloFor } from '../lib/elo';
import { KIND_LABEL } from '../lib/labels';
import { effectiveStatus } from './ui';
import { Wordmark } from './NavButtons';
import { useStore } from '../lib/store';
import type { AppData, Bulletin, PastEvent, Tournament, TrialCase } from '../lib/types';

/** A full-width band with the page column centered inside it. */
export function Section({ children, bg, pad = 'normal', style }: { children: React.ReactNode; bg?: string; pad?: 'normal' | 'tight' | 'none'; style?: ViewStyle }) {
  const wide = useWide();
  const v = pad === 'none' ? 0 : pad === 'tight' ? space.lg : wide ? 48 : 28;
  return (
    <View style={{ backgroundColor: bg }}>
      <View style={[{ width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', paddingHorizontal: wide ? space.xl : space.lg, paddingVertical: v, gap: space.lg }, style]}>{children}</View>
    </View>
  );
}

/** Kicker, section title and an optional "See all" link, like a league site's section heads. */
export function SectionHead({ kicker, title, link, onLink, light }: { kicker?: string; title: string; link?: string; onLink?: () => void; light?: boolean }) {
  const c = useTheme();
  const wide = useWide();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: space.md }}>
      <View style={{ gap: 4, flex: 1 }}>
        {kicker ? <Text style={{ color: light ? c.gold : '#8A6D10', fontSize: 12, fontWeight: '800', letterSpacing: 1.6, textTransform: 'uppercase' }}>{kicker}</Text> : null}
        <Text style={{ color: light ? c.brandInk : c.ink, fontFamily: display.heavy, fontWeight: '800', fontSize: wide ? 34 : 28, lineHeight: wide ? 38 : 31, textTransform: 'uppercase', letterSpacing: 0.2 }}>{title}</Text>
      </View>
      {link && onLink ? (
        <Pressable onPress={onLink} accessibilityRole="link" hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingBottom: 4 }}>
          <Text style={{ color: light ? c.brandInk : c.accent, fontFamily: display.bold, fontWeight: '700', fontSize: 16, letterSpacing: 0.8, textTransform: 'uppercase' }}>{link}</Text>
          <Ionicons name="chevron-forward" size={16} color={light ? c.brandInk : c.accent} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Big call to action. gold: the main action. outline: secondary, on a dark band. */
export function CTA({ title, onPress, kind = 'gold', small }: { title: string; onPress: () => void; kind?: 'gold' | 'outline' | 'navy'; small?: boolean }) {
  const c = useTheme();
  const bg = kind === 'gold' ? c.gold : kind === 'navy' ? c.brand : 'transparent';
  const fg = kind === 'gold' ? '#1A1400' : '#FFFFFF';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={(s) => ({
        backgroundColor: bg,
        borderWidth: kind === 'outline' ? 1.5 : 0,
        borderColor: 'rgba(255,255,255,0.7)',
        borderRadius: 6,
        minHeight: small ? 40 : 48,
        paddingHorizontal: small ? 16 : 24,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: s.pressed ? 0.85 : (s as { hovered?: boolean }).hovered ? 0.92 : 1,
      })}
    >
      <Text style={{ color: fg, fontFamily: display.bold, fontWeight: '700', fontSize: small ? 16 : 19, letterSpacing: 1, textTransform: 'uppercase' }}>{title}</Text>
    </Pressable>
  );
}

/** A school or team badge: initials on a steady color, for rows without logos. */
export function Crest({ name, size = 32, ring }: { name: string; size?: number; ring?: boolean }) {
  const { initials, color } = crestOf(name);
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, alignItems: 'center', justifyContent: 'center', borderWidth: ring ? 2 : 0, borderColor: '#C9A227' }}>
      <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: Math.round(size * 0.36), letterSpacing: 0.3 }}>{initials}</Text>
    </View>
  );
}

function usePrefersReducedMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.matchMedia) return;
    const q = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduce(q.matches);
    const on = () => setReduce(q.matches);
    q.addEventListener?.('change', on);
    return () => q.removeEventListener?.('change', on);
  }, []);
  return reduce;
}

/** A photo filling its box. */
export function Photo({ file, uri, style }: { file?: string; uri?: string; style?: ViewStyle }) {
  const c = useTheme();
  return <Image source={{ uri: uri ?? mediaUrl(file!) }} resizeMode="cover" accessibilityIgnoresInvertColors style={[{ backgroundColor: c.brandAlt }, style as object]} />;
}

/**
 * The home page's opening band: a short, muted, looping courtroom video behind the headline (a still photo on phones
 * and for people who ask their system for less motion), darkened so the words stay readable.
 */
export function HeroBand({ kicker, children, aside, height }: { kicker: string; children: React.ReactNode; aside?: React.ReactNode; height?: number }) {
  const c = useTheme();
  const wide = useWide();
  const reduce = usePrefersReducedMotion();
  const fill: ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };
  const video =
    Platform.OS === 'web' && !reduce
      ? React.createElement('video', {
          src: mediaUrl(HERO_VIDEO),
          poster: mediaUrl(HERO_POSTER),
          autoPlay: true,
          muted: true,
          loop: true,
          playsInline: true,
          'aria-hidden': true,
          style: { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' },
        })
      : null;
  return (
    <View style={{ backgroundColor: c.brand, minHeight: height ?? (wide ? 520 : 420), overflow: 'hidden', justifyContent: 'flex-end' }}>
      {video ?? <Photo file={HERO_POSTER} style={fill} />}
      {/* Navy wash, heavier at the left and bottom where the headline sits. */}
      <View style={[fill, { backgroundColor: 'rgba(8,20,42,0.42)' }]} />
      <View style={[fill, { right: wide ? '45%' : 0, backgroundColor: 'rgba(8,20,42,0.35)' }]} />
      <View style={[fill, { top: '55%', backgroundColor: 'rgba(8,20,42,0.35)' }]} />
      <View style={{ width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', paddingHorizontal: wide ? space.xl : space.lg, paddingVertical: wide ? 56 : 32, flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'flex-end' : 'stretch', gap: space.xl }}>
        <View style={{ flex: wide ? 1 : undefined, gap: space.md, maxWidth: 640 }}>
          <Text style={{ color: c.gold, fontSize: 13, fontWeight: '800', letterSpacing: 1.8, textTransform: 'uppercase' }}>{kicker}</Text>
          {children}
        </View>
        {aside ? <View style={{ width: wide ? 340 : '100%' }}>{aside}</View> : null}
      </View>
      <View style={{ height: 4, backgroundColor: c.gold }} />
    </View>
  );
}

export function HeroTitle({ children }: { children: React.ReactNode }) {
  const wide = useWide();
  return (
    <Text accessibilityRole="header" style={{ color: '#FFFFFF', fontFamily: display.heavy, fontWeight: '800', fontSize: wide ? 64 : 42, lineHeight: wide ? 62 : 42, textTransform: 'uppercase', letterSpacing: 0.2 }}>
      {children}
    </Text>
  );
}

/** "Next up" card on the hero: the soonest competition with open registration. */
export function NextUpCard({ t, d }: { t: Tournament; d: AppData }) {
  const c = useTheme();
  const approved = d.registrations.filter((r) => r.tournamentId === t.id && r.status === 'approved').length;
  const days = Math.max(0, Math.round((Date.parse(t.startDate) - Date.parse(todayLocal())) / 86400000));
  const left = Math.max(0, t.teamCap - approved);
  return (
    <Pressable onPress={() => router.push(`/tournament/${t.id}`)} accessibilityRole="link" style={{ backgroundColor: 'rgba(11,31,63,0.92)', borderRadius: radius.lg, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', overflow: 'hidden', ...shadow }}>
      <View style={{ padding: space.lg, gap: 8 }}>
        <Text style={{ color: c.gold, fontSize: 11, fontWeight: '800', letterSpacing: 1.6, textTransform: 'uppercase' }}>Next up</Text>
        <Text numberOfLines={2} style={{ color: '#FFFFFF', fontFamily: display.heavy, fontWeight: '800', fontSize: 26, lineHeight: 27, textTransform: 'uppercase' }}>{t.name}</Text>
        <Text style={{ color: c.brandMuted, fontSize: 14 }}>{`${fmtRange(t.startDate, t.endDate)} · ${t.city || t.hostName}`}</Text>
      </View>
      <View style={{ flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.06)', borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.1)' }}>
        {[
          { v: String(days), l: days === 1 ? 'Day away' : 'Days away' },
          { v: String(left), l: left === 1 ? 'Spot left' : 'Spots left' },
          { v: t.entryFee ? `$${t.entryFee}` : 'Free', l: 'Entry' },
        ].map((s, i) => (
          <View key={s.l} style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 12, borderLeftWidth: i ? 1 : 0, borderLeftColor: 'rgba(255,255,255,0.1)' }}>
            <Text style={{ color: '#FFFFFF', fontFamily: display.heavy, fontWeight: '800', fontSize: 26, lineHeight: 28 }}>{s.v}</Text>
            <Text style={{ color: c.brandMuted, fontSize: 10, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' }}>{s.l}</Text>
          </View>
        ))}
      </View>
    </Pressable>
  );
}

/** Decided trials from competitions whose results are public, newest first. */
export function useLatestScores(d: AppData | null, limit = 12) {
  return useMemo(() => {
    if (!d) return [];
    const pub = new Map(d.tournaments.filter((t) => t.resultsPublished && !t.archivedAt).map((t) => [t.id, t]));
    return d.matches
      .filter((m) => pub.has(m.tournamentId))
      .map((m) => ({ m, t: pub.get(m.tournamentId)!, r: resultFor(m.id, d.ballots) }))
      .filter((x) => x.r.trialWinner)
      .sort((a, b) => b.m.startsAt.localeCompare(a.m.startsAt) || b.m.round - a.m.round)
      .slice(0, limit);
  }, [d, limit]);
}

/** The scores strip under the navigation, like a league site's ticker. */
export function ScoreTicker({ d }: { d: AppData }) {
  const c = useTheme();
  const scores = useLatestScores(d);
  if (scores.length === 0) return null;
  const n = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
  return (
    <View style={{ backgroundColor: c.surface, borderBottomWidth: 1, borderBottomColor: c.line }}>
      <View style={{ width: '100%', maxWidth: CONTENT_MAX + 48, alignSelf: 'center', flexDirection: 'row' }}>
        <View style={{ backgroundColor: c.surfaceAlt, paddingHorizontal: 14, justifyContent: 'center' }}>
          <Text style={{ fontFamily: display.heavy, fontWeight: '800', fontSize: 15, letterSpacing: 1, color: c.ink, textTransform: 'uppercase' }}>Latest</Text>
          <Text style={{ fontFamily: display.heavy, fontWeight: '800', fontSize: 15, letterSpacing: 1, color: c.ink, textTransform: 'uppercase' }}>scores</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {scores.map(({ m, t, r }) => {
            const pWon = r.trialWinner === 'p';
            const line = (id: string, b: number, won: boolean) => (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
                <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: won ? '800' : '500', color: won ? c.ink : c.muted, flexShrink: 1 }}>{teamName(d.teams, id)}</Text>
                <Text style={{ fontSize: 13, fontWeight: won ? '800' : '500', color: won ? c.ink : c.muted, fontVariant: ['tabular-nums'] }}>{n(b)}</Text>
              </View>
            );
            return (
              <Pressable key={m.id} onPress={() => router.push(`/match/${m.id}`)} accessibilityRole="link" style={(s) => ({ width: 168, paddingVertical: 8, paddingHorizontal: 12, borderRightWidth: 1, borderRightColor: c.line, gap: 2, backgroundColor: (s as { hovered?: boolean }).hovered ? c.surfaceAlt : 'transparent' })}>
                <Text numberOfLines={1} style={{ fontSize: 10, fontWeight: '800', letterSpacing: 0.8, color: c.muted, textTransform: 'uppercase' }}>{`${m.round <= t.prelimRounds ? `R${m.round}` : roundName(t, m.round)} · ${m.courtroom.replace(/courtroom/i, 'Ctrm')}`}</Text>
                {line(m.pTeamId, r.pBallots, pWon)}
                {line(m.dTeamId, r.dBallots, !pWon)}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}

/** A competition as a photo card: cover, date chip, status, name, place and how full it is. */
export function CompCard({ t, d, width }: { t: Tournament; d: AppData; width?: ViewStyle['width'] }) {
  const c = useTheme();
  const { me } = useStore();
  const status = effectiveStatus(t);
  const approved = d.registrations.filter((r) => r.tournamentId === t.id && r.status === 'approved').length;
  const organize = !!me && t.directorIds.includes(me.id);
  const [, m, day] = t.startDate.split('-').map(Number);
  const mon = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][m - 1];
  const statusColor = status.tone === 'good' ? '#7FE0A8' : status.tone === 'accent' ? c.gold : status.tone === 'warn' ? '#F5C26B' : c.brandMuted;
  return (
    <Pressable
      onPress={() => router.push(`/tournament/${t.id}`)}
      accessibilityRole="link"
      accessibilityLabel={`${t.name}, ${fmtRange(t.startDate, t.endDate)}, ${status.text}`}
      style={(s) => ({ width, flexGrow: 1, backgroundColor: c.surface, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: (s as { hovered?: boolean }).hovered ? c.accent : c.line, ...shadow })}
    >
      <View style={{ height: 168 }}>
        <Photo file={coverFile(t.id)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 64, backgroundColor: 'rgba(8,20,42,0.55)' }} />
        <View style={{ position: 'absolute', top: 12, left: 12, backgroundColor: '#FFFFFF', borderRadius: 6, overflow: 'hidden', alignItems: 'center', width: 52 }}>
          <View style={{ alignSelf: 'stretch', backgroundColor: c.brand, paddingVertical: 2, alignItems: 'center' }}>
            <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '800', letterSpacing: 1.2 }}>{mon}</Text>
          </View>
          <Text style={{ fontFamily: display.heavy, fontWeight: '800', fontSize: 26, lineHeight: 30, color: '#0F1B2D' }}>{day}</Text>
        </View>
        <View style={{ position: 'absolute', left: 12, right: 12, bottom: 10, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <View style={{ borderRadius: 3, backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1, borderColor: tint(statusColor, 0.7), paddingHorizontal: 7, paddingVertical: 3 }}>
            <Text style={{ color: statusColor, fontSize: 10, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' }}>{status.text}</Text>
          </View>
          {t.entryType === 'invitational' ? (
            <View style={{ borderRadius: 3, backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 7, paddingVertical: 3 }}>
              <Text style={{ color: '#FFFFFF', fontSize: 10, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' }}>Invitational</Text>
            </View>
          ) : null}
          {organize ? (
            <View style={{ borderRadius: 3, backgroundColor: c.gold, paddingHorizontal: 7, paddingVertical: 3 }}>
              <Text style={{ color: '#1A1400', fontSize: 10, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' }}>You organize</Text>
            </View>
          ) : null}
        </View>
      </View>
      <View style={{ padding: space.lg, gap: 6, flex: 1 }}>
        <Text numberOfLines={2} style={{ color: c.ink, fontFamily: display.heavy, fontWeight: '800', fontSize: 22, lineHeight: 24, textTransform: 'uppercase' }}>{t.name}</Text>
        <Text numberOfLines={1} style={{ color: c.muted, fontSize: 14 }}>{`${fmtRange(t.startDate, t.endDate)} · ${t.city || t.hostName}`}</Text>
        {t.teamCap > 0 && status.text !== 'Final' ? (
          <View style={{ gap: 4, marginTop: 4 }}>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: c.surfaceAlt, overflow: 'hidden' }}>
              <View style={{ width: `${Math.min(100, Math.round((approved / t.teamCap) * 100))}%`, height: 6, backgroundColor: c.gold }} />
            </View>
            <Text style={{ color: c.muted, fontSize: 12, fontWeight: '600' }}>{`${approved} of ${t.teamCap} teams`}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

/** Cards in a three-across grid on a desktop, stacked on a phone. */
export function CardGrid({ children }: { children: React.ReactNode }) {
  const wide = useWide();
  const items = React.Children.toArray(children);
  if (!wide) return <View style={{ gap: space.md }}>{items}</View>;
  const rows: React.ReactNode[][] = [];
  for (let i = 0; i < items.length; i += 3) rows.push(items.slice(i, i + 3));
  return (
    <View style={{ gap: space.lg }}>
      {rows.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', gap: space.lg }}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ flex: 1, minWidth: 0 }}>
              {row[i] ?? null}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** Top of the Mock Trial ELO Ratings, with each school's last change. */
export function TopRatings({ events, limit = 10 }: { events: PastEvent[] | null; limit?: number }) {
  const c = useTheme();
  const elo = useMemo(() => (events && events.length ? eloFor(events) : null), [events]);
  if (!elo || elo.ranked.length === 0)
    return (
      <View style={{ backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, padding: space.lg }}>
        <Text style={{ color: c.muted }}>{events ? 'Ratings appear once schools have five recorded competitions.' : 'Loading ratings…'}</Text>
      </View>
    );
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, overflow: 'hidden', ...shadow }}>
      <View style={{ flexDirection: 'row', backgroundColor: c.brand, paddingVertical: 8, paddingHorizontal: space.lg, gap: space.md }}>
        <Text style={{ width: 28, color: c.brandMuted, fontSize: 11, fontWeight: '800', letterSpacing: 1 }}>#</Text>
        <Text style={{ flex: 1, color: c.brandMuted, fontSize: 11, fontWeight: '800', letterSpacing: 1 }}>SCHOOL</Text>
        <Text style={{ width: 64, textAlign: 'right', color: c.brandMuted, fontSize: 11, fontWeight: '800', letterSpacing: 1 }}>RATING</Text>
        <Text style={{ width: 52, textAlign: 'right', color: c.brandMuted, fontSize: 11, fontWeight: '800', letterSpacing: 1 }}>LAST</Text>
      </View>
      {elo.ranked.slice(0, limit).map((r, i) => {
        const h = r.history[r.history.length - 1];
        const move = h ? Math.round(h.after - h.before) : 0;
        return (
          <Pressable
            key={r.school}
            onPress={() => router.push({ pathname: '/history/school', params: { name: r.school } })}
            accessibilityRole="link"
            style={(s) => ({ flexDirection: 'row', alignItems: 'center', paddingVertical: 9, paddingHorizontal: space.lg, gap: space.md, borderTopWidth: i ? 1 : 0, borderTopColor: c.line, backgroundColor: (s as { hovered?: boolean }).hovered ? c.surfaceAlt : 'transparent' })}
          >
            <Text style={{ width: 28, fontFamily: display.heavy, fontWeight: '800', fontSize: 20, color: i < 3 ? '#8A6D10' : c.ink }}>{i + 1}</Text>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <Crest name={r.school} size={28} />
              <Text numberOfLines={1} style={{ flex: 1, color: c.ink, fontWeight: '700', fontSize: 14 }}>{r.school}</Text>
            </View>
            <Text style={{ width: 64, textAlign: 'right', color: c.ink, fontFamily: display.heavy, fontWeight: '800', fontSize: 20, fontVariant: ['tabular-nums'] }}>{Math.round(r.rating)}</Text>
            <Text style={{ width: 52, textAlign: 'right', fontSize: 13, fontWeight: '700', color: move > 0 ? c.good : move < 0 ? c.bad : c.muted, fontVariant: ['tabular-nums'] }}>
              {move > 0 ? `▲${move}` : move < 0 ? `▼${-move}` : '–'}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Days, hours and minutes until a case releases. */
export function CaseCountdown({ cs }: { cs: TrialCase }) {
  const c = useTheme();
  const ms = Math.max(0, Date.parse(cs.releaseAt) - Date.parse(nowLocal()));
  const days = Math.floor(ms / 86400000);
  const hours = Math.floor((ms % 86400000) / 3600000);
  const mins = Math.floor((ms % 3600000) / 60000);
  return (
    <Pressable onPress={() => router.push(`/case/${cs.id}`)} accessibilityRole="link" style={{ backgroundColor: c.brand, borderRadius: radius.lg, overflow: 'hidden', ...shadow }}>
      <View style={{ padding: space.lg, gap: 6 }}>
        <Text style={{ color: c.gold, fontSize: 11, fontWeight: '800', letterSpacing: 1.6, textTransform: 'uppercase' }}>Case release</Text>
        <Text style={{ color: '#FFFFFF', fontFamily: display.heavy, fontWeight: '800', fontSize: 26, lineHeight: 28, textTransform: 'uppercase' }}>{cs.title}</Text>
        <Text style={{ color: c.brandMuted, fontSize: 13 }}>{`${cs.docket} · ${cs.kind === 'criminal' ? 'Criminal' : 'Civil'}`}</Text>
      </View>
      <View style={{ flexDirection: 'row', backgroundColor: c.brandAlt }}>
        {[
          { v: days, l: 'Days' },
          { v: hours, l: 'Hours' },
          { v: mins, l: 'Min' },
        ].map((s, i) => (
          <View key={s.l} style={{ flex: 1, alignItems: 'center', paddingVertical: 10, borderLeftWidth: i ? 1 : 0, borderLeftColor: 'rgba(255,255,255,0.08)' }}>
            <Text style={{ color: '#FFFFFF', fontFamily: display.heavy, fontWeight: '800', fontSize: 34, lineHeight: 36, fontVariant: ['tabular-nums'] }}>{String(s.v).padStart(2, '0')}</Text>
            <Text style={{ color: c.brandMuted, fontSize: 10, fontWeight: '800', letterSpacing: 1.2 }}>{s.l.toUpperCase()}</Text>
          </View>
        ))}
      </View>
      <View style={{ height: 4, backgroundColor: c.gold }} />
    </Pressable>
  );
}

/** The latest circuit bulletins as a headline list. */
export function NewsList({ items, d }: { items: Bulletin[]; d: AppData }) {
  const c = useTheme();
  const wide = useWide();
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line, overflow: 'hidden', ...shadow }}>
      {items.map((b, i) => {
        const t = b.tournamentId ? d.tournaments.find((x) => x.id === b.tournamentId) : null;
        const cs = b.caseId ? d.cases.find((x) => x.id === b.caseId) : null;
        const go = t ? () => router.push(`/tournament/${t.id}`) : cs ? () => router.push(`/case/${cs.id}`) : () => router.push(wide ? '/bulletins' : '/news');
        return (
          <Pressable key={b.id} onPress={go} accessibilityRole="link" style={(s) => ({ padding: space.lg, gap: 4, borderTopWidth: i ? 1 : 0, borderTopColor: c.line, backgroundColor: (s as { hovered?: boolean }).hovered ? c.surfaceAlt : 'transparent' })}>
            <Text style={{ color: '#8A6D10', fontSize: 11, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' }}>{`${KIND_LABEL[b.kind]} · ${fmtDate(b.postedAt)}`}</Text>
            <Text numberOfLines={2} style={{ color: c.ink, fontWeight: '700', fontSize: 16, lineHeight: 21 }}>{b.title}</Text>
            {t ? <Text numberOfLines={1} style={{ color: c.muted, fontSize: 13 }}>{t.name}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** A video card with the YouTube thumbnail and a gold play button. Opens YouTube. */
export function VideoCard({ url, title, sub, width }: { url: string; title: string; sub?: string; width?: number }) {
  const c = useTheme();
  const id = youtubeId(url);
  return (
    <Pressable onPress={() => Linking.openURL(url)} accessibilityRole="link" accessibilityLabel={`Watch ${title} on YouTube`} style={{ width, gap: 8 }}>
      <View style={{ aspectRatio: 16 / 9, borderRadius: radius.md, overflow: 'hidden', backgroundColor: c.brandAlt, alignItems: 'center', justifyContent: 'center' }}>
        {id ? <Photo uri={youtubeThumb(id)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} /> : null}
        <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: c.gold, alignItems: 'center', justifyContent: 'center', ...shadow }}>
          <Ionicons name="play" size={24} color="#1A1400" style={{ marginLeft: 3 }} />
        </View>
      </View>
      <Text numberOfLines={2} style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 15 }}>{title}</Text>
      {sub ? <Text numberOfLines={1} style={{ color: c.brandMuted, fontSize: 13 }}>{sub}</Text> : null}
    </Pressable>
  );
}

/** The pitch to program directors: run a competition here. */
export function DirectorsBand() {
  const c = useTheme();
  const wide = useWide();
  const features: { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; body: string }[] = [
    { icon: 'people-outline', title: 'Registration', body: 'Open or invitational sign-ups, team caps, fees and approvals.' },
    { icon: 'git-compare-outline', title: 'Pairings', body: 'Random and power-matched rounds, side rules and same-school checks.' },
    { icon: 'phone-portrait-outline', title: 'Ballots on any phone', body: 'Judges score in the courtroom. Standings update as ballots come in.' },
    { icon: 'trophy-outline', title: 'Results that count', body: 'Published results feed the Mock Trial ELO Ratings automatically.' },
  ];
  return (
    <Section bg={c.surface}>
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: wide ? 48 : space.xl, alignItems: wide ? 'center' : 'stretch' }}>
        <View style={{ flex: wide ? 1 : undefined, height: wide ? 420 : 220, borderRadius: radius.lg, overflow: 'hidden' }}>
          <Photo file="ballot.jpg" style={{ width: '100%', height: '100%' }} />
        </View>
        <View style={{ flex: wide ? 1 : undefined, gap: space.lg }}>
          <SectionHead kicker="For tournament directors" title="Run your competition here" />
          <Text style={{ color: c.muted, fontSize: 16, lineHeight: 24 }}>
            Everything from the first sign-up to the final ballot, in one place your teams and judges already use.
          </Text>
          <View style={{ gap: space.md }}>
            {features.map((f) => (
              <View key={f.title} style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
                <View style={{ width: 40, height: 40, borderRadius: 8, backgroundColor: tint(c.gold, 0.16), alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={f.icon} size={20} color="#8A6D10" />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ color: c.ink, fontWeight: '800', fontSize: 15 }}>{f.title}</Text>
                  <Text style={{ color: c.muted, fontSize: 14, lineHeight: 20 }}>{f.body}</Text>
                </View>
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: space.md, flexWrap: 'wrap' }}>
            <CTA title="Create a competition" kind="navy" onPress={() => router.push('/tournament/new')} />
          </View>
        </View>
      </View>
    </Section>
  );
}

/** Black site footer with the wordmark and the main links. */
export function SiteFooter() {
  const c = useTheme();
  const wide = useWide();
  const col = (title: string, links: [string, string][]) => (
    <View style={{ gap: 10, minWidth: 150 }}>
      <Text style={{ color: c.gold, fontSize: 11, fontWeight: '800', letterSpacing: 1.6, textTransform: 'uppercase' }}>{title}</Text>
      {links.map(([label, href]) => (
        <Pressable key={label} onPress={() => router.push(href as never)} accessibilityRole="link">
          <Text style={{ color: '#C9D3E3', fontSize: 14 }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
  return (
    <View style={{ backgroundColor: '#05070B', borderTopWidth: 4, borderTopColor: c.gold }}>
      <View style={{ width: '100%', maxWidth: CONTENT_MAX, alignSelf: 'center', paddingHorizontal: wide ? space.xl : space.lg, paddingVertical: 40, gap: 28 }}>
        <View style={{ flexDirection: wide ? 'row' : 'column', gap: 32, justifyContent: 'space-between' }}>
          <View style={{ gap: 12, maxWidth: 320 }}>
            <Wordmark />
            <Text style={{ color: '#8E9AAD', fontSize: 14, lineHeight: 20 }}>Schedules, registration, pairings, ballots and results for mock trial competitions.</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 32, flexWrap: 'wrap' }}>
            {col('Compete', [
              ['Competitions', '/competitions'],
              ['Rankings', '/rankings'],
              ['Case files', '/cases'],
              ['News', '/bulletins'],
            ])}
            {col('About', [
              ['How ratings work', '/ratings'],
              ['Help', '/support'],
              ['Privacy', '/privacy'],
              ['Terms of use', '/terms'],
            ])}
          </View>
        </View>
        <Text style={{ color: '#5E6A7D', fontSize: 12 }}>{`© ${todayLocal().slice(0, 4)} Mock Trial Central`}</Text>
      </View>
    </View>
  );
}

/**
 * Top of a competition page: the cover photo under a navy wash, with the name, place, status tags, the main actions,
 * and a scoreboard-style facts bar along the bottom.
 */
export function CoverHero({ file, kicker, title, subtitle, tags, actions, facts }: { file: string; kicker: string; title: string; subtitle: string; tags?: React.ReactNode; actions?: React.ReactNode; facts: { label: string; value: string }[] }) {
  const c = useTheme();
  const wide = useWide();
  const fill: ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 };
  return (
    <View style={{ borderRadius: radius.lg, overflow: 'hidden', backgroundColor: c.brand, ...shadow }}>
      <View style={{ minHeight: wide ? 300 : 260, justifyContent: 'flex-end' }}>
        <Photo file={file} style={fill} />
        <View style={[fill, { backgroundColor: 'rgba(8,20,42,0.55)' }]} />
        <View style={[fill, { top: '40%', backgroundColor: 'rgba(8,20,42,0.45)' }]} />
        <View style={{ padding: wide ? space.xl : space.lg, gap: 8 }}>
          <Text style={{ color: c.gold, fontSize: 12, fontWeight: '800', letterSpacing: 1.6, textTransform: 'uppercase' }}>{kicker}</Text>
          <Text accessibilityRole="header" style={{ color: '#FFFFFF', fontFamily: display.heavy, fontWeight: '800', fontSize: wide ? 48 : 34, lineHeight: wide ? 50 : 36, textTransform: 'uppercase' }}>{title}</Text>
          <Text style={{ color: '#DCE3EE', fontSize: 15 }}>{subtitle}</Text>
          {tags ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: 2 }}>{tags}</View> : null}
          {actions ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, marginTop: 8 }}>{actions}</View> : null}
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', backgroundColor: c.brandAlt }}>
        {facts.map((f, i) => (
          <View key={f.label} style={{ flexGrow: 1, flexBasis: wide ? 0 : '50%', paddingVertical: 12, paddingHorizontal: space.lg, borderLeftWidth: wide && i ? 1 : 0, borderTopWidth: !wide && i > 1 ? 1 : 0, borderColor: 'rgba(255,255,255,0.08)' }}>
            <Text style={{ color: c.brandMuted, fontSize: 10, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' }}>{f.label}</Text>
            <Text numberOfLines={1} style={{ color: '#FFFFFF', fontFamily: display.bold, fontWeight: '700', fontSize: 20, marginTop: 2 }}>{f.value}</Text>
          </View>
        ))}
      </View>
      <View style={{ height: 4, backgroundColor: c.gold }} />
    </View>
  );
}
