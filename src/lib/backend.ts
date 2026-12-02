import AsyncStorage from '@react-native-async-storage/async-storage';
import 'react-native-url-polyfill/auto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { sessionStorage } from './secureStorage';
import type { AccountRow, VisitStats, AdminMember, TeamMember, AppData, EmailedResult, Level, Notice, NotificationPrefs, OrganizerRequest, PastEvent, Profile, Report, ReportKind, ReportReason, SimResult } from './types';
import { Platform } from 'react-native';
import { sampleData, DEMO_USERS } from './sampleData';

// Supabase hands back plain error objects, not Error instances, so screens that show `e.message` for an Error fell
// back to "check your connection" and hid the database's own reason (for example "Dates cannot change once the
// competition is over"). Network failures still read as connection problems.
function asError(e: { message?: string } | Error): Error {
  if (e instanceof Error) return e;
  const msg = e?.message ?? '';
  return new Error(!msg || /fetch|network/i.test(msg) ? 'No connection. Check your connection and try again.' : msg);
}

/** The circuit record that ships with the app: read only when someone opens the history. */
function bundledHistory(level: Level): PastEvent[] {
  // require() inside each branch so a phone only loads the record someone opens.
  if (level === 'collegiate') return require('../data/history-collegiate.json') as PastEvent[];
  if (level === 'high_school') return require('../data/history-high-school.json') as PastEvent[];
  return require('../data/history-law-school.json') as PastEvent[];
}

/** The latest circuit record, published with the website on every merge (public/ratings-data/events.json). */
const LIVE_HISTORY_URL = 'https://app.mocktrialcentral.com/ratings-data/events.json';
const LIVE_HISTORY_KEY = 'mocktrial.history.law_school.v1';

const looksLikeHistory = (x: unknown): x is PastEvent[] =>
  Array.isArray(x) && x.length > 0 && x.every((e) => e && typeof e.id === 'string' && Array.isArray(e.results) && Array.isArray(e.participants));

/**
 * The circuit record for the phone app. The website always ships the newest record, but an installed app only has the
 * copy it was built with, so the app fetches the published one (new results show up without a new App Store build),
 * keeps the last good copy for offline use, and falls back to the built-in copy.
 */
async function latestHistory(level: Level): Promise<PastEvent[]> {
  const shipped = bundledHistory(level);
  if (level !== 'law_school' || Platform.OS === 'web') return shipped;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    const res = await fetch(LIVE_HISTORY_URL, { signal: ctl.signal, headers: { 'cache-control': 'no-cache' } });
    clearTimeout(timer);
    if (res.ok) {
      const live: unknown = await res.json();
      if (looksLikeHistory(live)) {
        AsyncStorage.setItem(LIVE_HISTORY_KEY, JSON.stringify(live)).catch(() => {});
        return live;
      }
    }
  } catch {
    // offline or slow: use the last copy we fetched
  }
  try {
    const saved = await AsyncStorage.getItem(LIVE_HISTORY_KEY);
    const parsed: unknown = saved ? JSON.parse(saved) : null;
    if (looksLikeHistory(parsed) && parsed.length >= shipped.length) return parsed;
  } catch {
    // ignore a damaged saved copy
  }
  return shipped;
}

export type TableName = keyof AppData;

/** What the ballot scanner read off a photo. Organizer confirms before anything is saved. */
export interface BallotReading {
  judge_name: string;
  plaintiff_scores: (number | null)[];
  defense_scores: (number | null)[];
  plaintiff_total_written: number | null;
  defense_total_written: number | null;
  unreadable_notes: string;
}

/** Storage-agnostic backend. The app talks only to this interface. */
export interface Backend {
  kind: 'demo' | 'supabase';
  /** Everything this person may see, or (with `tables`) just those tables, for a quick update after a change. */
  load(tables?: TableName[]): Promise<Partial<AppData>>;
  /** The last data loaded on this device for this account, for opening without a connection. */
  cached?(): Promise<AppData | null>;
  upsert<K extends TableName>(table: K, row: AppData[K][number]): Promise<void>;
  remove(table: TableName, id: string): Promise<void>;
  /** Calls back with the changed table when another device changes data. Returns an unsubscribe. */
  subscribe(onChange: (table: TableName | 'team_members' | null) => void): () => void;
  currentUser(): Promise<Profile | null>;
  signIn(email: string): Promise<{ needsCode: boolean }>;
  verifyCode?(email: string, code: string): Promise<void>;
  /** Password sign-in, for accounts given a password in the Supabase dashboard (such as Apple's review account). */
  signInWithPassword?(email: string, password: string): Promise<void>;
  /** Signed in: set or change this account's password, so later sign-ins can skip the emailed code. */
  setPassword?(password: string): Promise<void>;
  signOut(): Promise<void>;
  /** Permanently delete the signed-in account. Shared records (results, ballots) stay without the person's name. */
  deleteAccount?(): Promise<void>;
  /** Store a picked file (case packet, exhibit) for a case and return a reference to save on the file record. */
  uploadFile(caseId: string, name: string, uri: string, mimeType: string): Promise<string>;
  /** Turn a saved file reference into a link to open now. Private files get a short-lived link, checked against the release time. */
  fileLink(ref: string): Promise<string>;
  /** Read a photographed paper ballot. */
  readBallot(matchId: string, imageBase64: string, mediaType: string, lines: string[]): Promise<BallotReading>;
  getPrefs(): Promise<NotificationPrefs | null>;
  savePrefs(p: NotificationPrefs): Promise<void>;
  /** Remember this phone so it can get alerts. */
  registerPushToken(token: string, platform: string): Promise<void>;
  inbox(): Promise<Notice[]>;
  markRead(ids: number[]): Promise<void>;
  /** Demo mode only: act as one of the sample users. */
  switchDemoUser?(who: keyof typeof DEMO_USERS | null): Promise<void>;
  /** Past competitions imported from the circuit's records (read-only). */
  loadHistory(level: Level): Promise<PastEvent[]>;
  /** Demo mode only: restore the sample season. */
  resetDemo?(): Promise<void>;
  /** Ask a platform admin to approve this account to run competitions. */
  requestOrganizer(r: { name: string; school: string; role: string; note: string }): Promise<void>;
  /** Choose this account's circuit. Allowed once; after that only a site admin can change it. */
  setMyLevel(level: Level): Promise<void>;
  /** The name others see on chat posts and admin lists. */
  setMyName(name: string): Promise<void>;
  /** A team's members (and, for its coaches, emails and waiting invitations). */
  teamRoster(teamId: string): Promise<TeamMember[]>;
  /** Coach only: add someone by email. 'invited' when they have no account yet; they join on first sign-in. */
  addTeamMember(teamId: string, email: string, role: TeamMember['role']): Promise<'added' | 'invited'>;
  /** Coach removes a member, or a member leaves. A team always keeps one coach. */
  removeTeamMember(teamId: string, who: { userId: string | null; email: string | null }): Promise<void>;
  /** A one-use link that opens this competition's simulator round, already signed in. Confirmed teams' members and organizers only. */
  simLaunch(tournamentId: string): Promise<string>;
  /** Website only: counts a page view for the owner's Visitors page (worker/visits.ts). Never throws. */
  logVisit(path: string, referrer: string): void;
  /** Organizers: the simulator rounds' scores for this competition, newest first. */
  simResults(tournamentId: string): Promise<SimResult[]>;
  /** The competition's organizers or the owner: move it to the Archive (or back). Its results still count. */
  archiveCompetition(tournamentId: string, archived: boolean): Promise<void>;
  /** Owner only (the database refuses everyone else): delete the competition and everything in it, for good. */
  deleteCompetition(tournamentId: string): Promise<void>;
  /** Flag something to the platform admins. */
  report(kind: ReportKind, targetId: string, reason: ReportReason, details: string): Promise<void>;
  /** Platform admins only; the database refuses everyone else. */
  admin: {
    organizerRequests(): Promise<OrganizerRequest[]>;
    decideOrganizer(userId: string, status: 'approved' | 'rejected' | 'suspended'): Promise<void>;
    reports(): Promise<Report[]>;
    resolveReport(id: number, status: 'resolved' | 'dismissed'): Promise<void>;
    setListing(tournamentId: string, patch: { approved?: boolean; hidden?: boolean }): Promise<void>;
    removePost(kind: 'bulletin' | 'message', id: string): Promise<void>;
    /** Everyone with the admin or owner role. */
    admins(): Promise<AdminMember[]>;
    /** Owner only: make the person who signs in with this email an admin for the level they signed up for. */
    addAdmin(email: string): Promise<void>;
    /** Owner only. The owner can't be removed. */
    removeAdmin(userId: string): Promise<void>;
    /** Owner only (admins are refused by the database): every account, newest first. */
    accounts(): Promise<AccountRow[]>;
    /** Owner only: page visits on the app's website and courtroomdrills.com for the last `days` days. */
    visitStats(days: number, site: string | null): Promise<VisitStats>;
    /** Results emailed to results@mocktrialcentral.com, newest first. */
    emailedResults(): Promise<EmailedResult[]>;
    /** Adds the (corrected) draft to the record, so the ratings count it. Returns the record entry's id. */
    approveEmailedResult(id: number, event: PastEvent, replace?: boolean): Promise<string>;
    rejectEmailedResult(id: number, note?: string): Promise<void>;
    /** Takes an approved one back out of the record. */
    undoEmailedResult(id: number): Promise<void>;
    /** Owner only: file a waiting email under another circuit (law school is the default for senders with no account). */
    moveEmailedResult(id: number, level: Level): Promise<void>;
    /** A short-lived link to a file that came with an email. */
    emailedFileLink(path: string): Promise<string>;
  };
}

const EMPTY: AppData = {
  programs: [], teams: [], tournaments: [], registrations: [], judgeSignups: [], matches: [], ballots: [],
  cases: [], caseFiles: [], bulletins: [], recordings: [], messages: [], rosterEntries: [], awards: [],
};

// ---------- Demo backend: sample season, saved on the device ----------

const DEMO_KEY = 'mocktrial.demo.v7';
const DEMO_USER_KEY = 'mocktrial.demo.user';
const DEMO_PREFS_KEY = 'mocktrial.demo.prefs';
const DEMO_INBOX: Notice[] = [
  { id: 3, kind: 'judges_needed', title: 'Judges needed: Spring Invitational Championship', body: 'Ridgeview needs 6 more judges for Rounds 1 to 4, March 12 to 14.', link: '/tournament/spring-championship', createdAt: '2026-11-26T15:00:00', readAt: null },
  { id: 2, kind: 'chat', title: 'Demo Director · Winter Trial Classic', body: 'Use the 3rd Street garage. We will validate parking at check-in.', link: '/tournament/winter-classic', createdAt: '2026-11-20T10:30:00', readAt: null },
  { id: 1, kind: 'new_competition', title: 'New competition: Winter Trial Classic', body: 'Jan 22, 2027 in Pinecrest. Registration closes Dec 18.', link: '/tournament/winter-classic', createdAt: '2026-11-02T09:00:00', readAt: '2026-11-02T12:00:00' },
];

const DEMO_ADMIN: Backend['admin'] = {
  organizerRequests: async () => [],
  decideOrganizer: async () => {},
  reports: async () => [],
  resolveReport: async () => {},
  setListing: async () => {},
  removePost: async () => {},
  admins: async () => [{ userId: 'demo-director', name: 'Demo Director', email: 'director@example.edu', role: 'owner', level: null, addedAt: '2026-11-01T09:00:00' }],
  addAdmin: async () => {
    throw new Error('In the demo, admins can\'t be added. This works once you sign in on the live app.');
  },
  removeAdmin: async () => {},
  accounts: async () => [
    { userId: 'demo-director', name: 'Demo Director', email: 'director@example.edu', level: 'law_school', school: 'Ridgeview Law', roles: ['owner', 'organizer'], signedUpAt: '2026-11-01T09:00:00', lastSignInAt: '2026-11-29T18:00:00', emailConfirmed: true },
    { userId: 'demo-coach', name: 'Demo Coach', email: 'coach@example.edu', level: 'law_school', school: 'Harbor Law', roles: ['coach'], signedUpAt: '2026-11-20T14:10:00', lastSignInAt: '2026-11-28T08:30:00', emailConfirmed: true },
    { userId: 'demo-judge', name: 'Demo Judge', email: 'judge@example.com', level: 'law_school', school: '', roles: ['judge'], signedUpAt: '2026-11-27T19:45:00', lastSignInAt: null, emailConfirmed: false },
  ],
  // One sample, so the review screen can be tried in the demo.
  emailedResults: async () => [
    {
      id: 1, receivedAt: '2026-11-28T18:20:00', level: 'law_school', fromAddress: 'director@example.edu', fromName: 'Demo Director',
      fromVerified: true, senderUserId: 'demo-director', senderIsOrganizer: true, subject: 'Harbor Invitational final results',
      bodyExcerpt: 'Final results are attached. Thanks to everyone who came to Tampa!', files: [{ name: 'results.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 18234, path: null }],
      draft: {
        id: '2026-27-fall-harbor-invitational', level: 'law_school', season: '2026-27', term: 'Fall', name: 'Harbor Invitational', host: 'Harbor Law', region: 'Tampa, FL', dates: 'October 2-4',
        teamCount: 6, schoolCount: 5, needsReview: false, ord: 20261002,
        results: [
          { school: 'Stetson', team: 'Stetson', finish: 'winner', place: 1 },
          { school: 'UCLA', team: 'UCLA 2', finish: 'finalist', place: 2 },
          { school: 'Mercer', team: 'Mercer', finish: 'semifinalist', place: null },
          { school: 'Harbor Law', team: 'Harbor Law', finish: 'semifinalist', place: null },
        ],
        participants: ['Stetson', 'UCLA 1', 'UCLA 2', 'Mercer', 'Harbor Law', 'Cumberland'],
      },
      unmatched: ['Harbor Law'], readerNotes: 'The spreadsheet listed "Harbor" without saying which school; read as Harbor Law.', status: 'pending',
      adminNote: null, decidedAt: null, pastEventId: null,
    },
  ],
  approveEmailedResult: async () => {
    throw new Error('In the demo, emailed results can\'t be approved. This works once you sign in on the live app.');
  },
  rejectEmailedResult: async () => {},
  undoEmailedResult: async () => {},
  moveEmailedResult: async () => {},
  emailedFileLink: async () => {
    throw new Error('Not in the demo.');
  },
  visitStats: async () => demoVisits(),
};

function demoVisits(): VisitStats {
  const today = new Date();
  const byDay = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(today.getTime() - (29 - i) * 86400000);
    const visits = 20 + ((i * 7) % 13) + Math.round(i / 2);
    return { day: d.toISOString().slice(0, 10), visits, views: visits * 3 };
  });
  const sum = (k: 'views' | 'visits') => byDay.reduce((n, d) => n + d[k], 0);
  const ago = (m: number) => new Date(today.getTime() - m * 60000).toISOString();
  return {
    since: byDay[0].day,
    sites: ['app.mocktrialcentral.com', 'courtroomdrills.com'],
    totals: { views: sum('views'), visits: sum('visits'), signedIn: 2, todayViews: byDay[29].views, todayVisits: byDay[29].visits },
    byDay,
    bySite: [{ site: 'app.mocktrialcentral.com', views: Math.round(sum('views') * 0.6), visits: Math.round(sum('visits') * 0.55) }, { site: 'courtroomdrills.com', views: Math.round(sum('views') * 0.4), visits: Math.round(sum('visits') * 0.45) }],
    pages: [
      { site: 'courtroomdrills.com', path: '/', label: null, views: 640, visits: 410 },
      { site: 'app.mocktrialcentral.com', path: '/ratings', label: null, views: 520, visits: 300 },
      { site: 'app.mocktrialcentral.com', path: '/tournament/harbor', label: 'Harbor Invitational', views: 210, visits: 120 },
    ],
    referrers: [{ referrer: 'google.com', visits: 220 }, { referrer: 'courtroomdrills.com', visits: 90 }, { referrer: 'linkedin.com', visits: 31 }],
    countries: [{ country: 'US', visits: 780 }, { country: 'CA', visits: 22 }],
    devices: [{ device: 'phone', visits: 470 }, { device: 'desktop', visits: 320 }, { device: 'tablet', visits: 25 }],
    people: [{ userId: 'demo-coach', name: 'Demo Coach', email: 'coach@example.edu', views: 41, days: 6, lastSeen: ago(12) }],
    recent: [
      { at: ago(3), site: 'courtroomdrills.com', path: '/', label: null, referrer: 'google.com', country: 'US', device: 'phone', name: null },
      { at: ago(12), site: 'app.mocktrialcentral.com', path: '/ratings', label: null, referrer: null, country: 'US', device: 'desktop', name: 'Demo Coach' },
    ],
  };
}

function demoBackend(): Backend {
  let cache: AppData | null = null;
  const demoMembers = new Map<string, TeamMember[]>();
  const listeners = new Set<(table: TableName | null) => void>();
  const save = async () => {
    try {
      await AsyncStorage.setItem(DEMO_KEY, JSON.stringify(cache));
    } catch {}
    listeners.forEach((l) => l(null));
  };
  async function loadAll(): Promise<AppData> {
    if (!cache) {
      try {
        const raw = await AsyncStorage.getItem(DEMO_KEY);
        cache = raw ? { ...EMPTY, ...JSON.parse(raw) } : JSON.parse(JSON.stringify(sampleData)) as AppData;
      } catch {
        cache = JSON.parse(JSON.stringify(sampleData)) as AppData;
      }
    }
    return cache!;
  }
  return {
    kind: 'demo',
    async loadHistory(level) {
      return bundledHistory(level);
    },
    load: loadAll,
    async upsert(table, row) {
      const data = await loadAll();
      const list = data[table] as { id: string }[];
      const i = list.findIndex((r) => r.id === (row as { id: string }).id);
      const next = i === -1 ? [...list, row] : list.map((r, j) => (j === i ? row : r));
      cache = { ...data, [table]: next };
      await save();
    },
    async remove(table, id) {
      const data = await loadAll();
      cache = { ...data, [table]: (data[table] as { id: string }[]).filter((r) => r.id !== id) };
      await save();
    },
    async archiveCompetition(tournamentId, archived) {
      const data = await loadAll();
      const by = (await AsyncStorage.getItem(DEMO_USER_KEY).catch(() => null)) ?? 'director';
      const who = DEMO_USERS[by as keyof typeof DEMO_USERS]?.id ?? null;
      cache = { ...data, tournaments: data.tournaments.map((t) => (t.id === tournamentId ? { ...t, archivedAt: archived ? new Date().toISOString() : null, archivedBy: archived ? who : null } : t)) };
      await save();
    },
    async deleteCompetition(tournamentId) {
      const data = await loadAll();
      const matchIds = new Set(data.matches.filter((m) => m.tournamentId === tournamentId).map((m) => m.id));
      const mine = <T extends { tournamentId?: string | null }>(rows: T[]) => rows.filter((r) => r.tournamentId !== tournamentId);
      cache = {
        ...data,
        tournaments: data.tournaments.filter((t) => t.id !== tournamentId),
        registrations: mine(data.registrations),
        judgeSignups: mine(data.judgeSignups),
        matches: mine(data.matches),
        ballots: data.ballots.filter((b) => !matchIds.has(b.matchId)),
        recordings: data.recordings.filter((r) => !matchIds.has(r.matchId)),
        bulletins: mine(data.bulletins),
        messages: mine(data.messages),
        rosterEntries: mine(data.rosterEntries),
        awards: mine(data.awards),
      };
      await save();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    async currentUser() {
      try {
        const who = (await AsyncStorage.getItem(DEMO_USER_KEY)) as keyof typeof DEMO_USERS | null;
        if (who === null) return DEMO_USERS.director; // first launch: show organizer tools
        return who in DEMO_USERS ? DEMO_USERS[who] : null;
      } catch {
        return DEMO_USERS.director;
      }
    },
    async signIn() {
      return { needsCode: false };
    },
    async getPrefs() {
      try {
        const raw = await AsyncStorage.getItem(DEMO_PREFS_KEY);
        return raw ? (JSON.parse(raw) as NotificationPrefs) : null;
      } catch {
        return null;
      }
    },
    async savePrefs(p) {
      await AsyncStorage.setItem(DEMO_PREFS_KEY, JSON.stringify(p));
    },
    async registerPushToken() {},
    async inbox() {
      return DEMO_INBOX;
    },
    async markRead() {},
    async uploadFile(_caseId, _name, uri) {
      return uri; // demo mode keeps the file on this device only
    },
    async fileLink(ref) {
      return ref;
    },
    async readBallot(_matchId, _img, _type, lines) {
      // Demo mode has no server, so it simulates a reading to show the confirm step.
      await new Promise((r) => setTimeout(r, 900));
      const pick = () => 6 + Math.floor(Math.random() * 4);
      return {
        judge_name: 'Scanned ballot (demo)',
        plaintiff_scores: lines.map(pick),
        defense_scores: lines.map((_, i) => (i === 2 ? null : pick())),
        plaintiff_total_written: null,
        defense_total_written: null,
        unreadable_notes: 'Demo mode: these scores are simulated. Line 3 for the defense was left blank to show how unreadable lines are flagged.',
      };
    },
    async signOut() {
      await AsyncStorage.setItem(DEMO_USER_KEY, 'none');
    },
    async switchDemoUser(who) {
      await AsyncStorage.setItem(DEMO_USER_KEY, who ?? 'none');
    },
    async resetDemo() {
      cache = JSON.parse(JSON.stringify(sampleData)) as AppData;
      await save();
    },
    async teamRoster(teamId) {
      const me = await this.currentUser();
      return [
        { userId: me?.id ?? 'demo-coach', name: me?.name ?? 'Demo Coach', email: me?.email ?? null, role: 'coach', pending: false },
        ...(demoMembers.get(teamId) ?? []),
      ];
    },
    async addTeamMember(teamId, email, role) {
      const list = demoMembers.get(teamId) ?? [];
      demoMembers.set(teamId, [...list.filter((m) => m.email !== email.trim().toLowerCase()), { userId: null, name: email.trim().toLowerCase(), email: email.trim().toLowerCase(), role, pending: true }]);
      return 'invited';
    },
    async removeTeamMember(teamId, who) {
      demoMembers.set(teamId, (demoMembers.get(teamId) ?? []).filter((m) => m.email !== who.email));
    },
    async requestOrganizer() {},
    async setMyLevel() {},
    async setMyName() {},
    async report() {},
    logVisit() {},
    async simLaunch() {
      throw new Error('The simulator is not available in demo mode.');
    },
    async simResults() {
      return [];
    },
    admin: DEMO_ADMIN,
  };
}

// ---------- Supabase backend ----------

const TABLES: Record<TableName, string> = {
  programs: 'programs', teams: 'teams', tournaments: 'tournaments', registrations: 'registrations', judgeSignups: 'judge_signups',
  matches: 'matches', ballots: 'ballots', cases: 'cases', caseFiles: 'case_files',
  bulletins: 'bulletins', recordings: 'recordings', messages: 'messages',
  rosterEntries: 'roster_entries', awards: 'awards',
};

const toSnake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const toCamel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const mapKeys = (o: Record<string, unknown>, f: (k: string) => string) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [f(k), v]));
/** snake_case keys to camelCase all the way down (for JSON a database function returns). */
const deepCamel = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(deepCamel)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [toCamel(k), deepCamel(x)]))
      : v;

const SNAPSHOT_KEY = 'mocktrial.snapshot.v1';
const ME_KEY = 'mocktrial.me.v1';

function supabaseBackend(url: string, anonKey: string): Backend {
  const sb: SupabaseClient = createClient(url, anonKey, {
    auth: { storage: sessionStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
  });
  // Keep the last full load on the device, so the app opens with the day's pairings even without a connection.
  let snapTimer: ReturnType<typeof setTimeout> | null = null;
  const saveSnapshot = (data: AppData) => {
    if (snapTimer) clearTimeout(snapTimer);
    snapTimer = setTimeout(async () => {
      try {
        const { data: s } = await sb.auth.getSession();
        await AsyncStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ user: s.session?.user.id ?? null, data }));
      } catch {
        // storage full or unavailable: the app still works online
      }
    }, 2000);
  };
  const forget = async () => {
    try {
      await AsyncStorage.multiRemove([SNAPSHOT_KEY, ME_KEY]);
    } catch {}
  };
  return {
    kind: 'supabase',
    async load(tables) {
      // Publishing changes which ballots a person can read, so a change to competitions reloads ballots too.
      const want = new Set<TableName>(tables ?? (Object.keys(TABLES) as TableName[]));
      if (want.has('tournaments')) want.add('ballots');
      const all = async (name: string) => {
        const rows: Record<string, unknown>[] = [];
        // Page through: Supabase returns at most 1,000 rows per request.
        for (let from = 0; ; from += 1000) {
          const { data, error } = await sb.from(name).select('*').range(from, from + 999);
          if (error) throw asError(error);
          rows.push(...(data ?? []));
          if (!data || data.length < 1000) return rows;
        }
      };
      const entries = await Promise.all([...want].map(async (k) => [k, (await all(TABLES[k])).map((r) => mapKeys(r, toCamel))] as const));
      const data = Object.fromEntries(entries) as unknown as Partial<AppData>;
      if (data.ballots) {
        // Public standings: ballots you can't read in full still count, as totals only, once results are published.
        const pub = await all('published_results');
        const have = new Set(data.ballots.map((b) => b.id));
        for (const r of pub) {
          if (have.has(r.id as string)) continue;
          data.ballots.push({ id: r.id as string, matchId: r.match_id as string, judge: 'Ballot', judgeId: null, source: 'paper', sheet: null, comments: null, pScore: Number(r.p_score), dScore: Number(r.d_score), enteredBy: '', enteredAt: '' });
        }
      }
      if (data.registrations) {
        // Confirmed teams are public, but row rules show each registration only to its submitter and the organizer.
        // Without this, everyone else saw "Teams 0" and "0 of 16 slots filled".
        const have = new Set(data.registrations.map((r) => `${r.tournamentId}|${r.teamId}`));
        for (const r of await all('confirmed_teams')) {
          const key = `${r.tournament_id}|${r.team_id}`;
          if (have.has(key)) continue;
          have.add(key);
          data.registrations.push({ id: `confirmed-${key}`, tournamentId: r.tournament_id as string, teamId: r.team_id as string, status: 'approved', contactName: '', contactEmail: '', submittedBy: '', createdAt: '' });
        }
      }
      if (!tables) saveSnapshot(data as AppData);
      return data;
    },
    async cached() {
      try {
        const { data: s } = await sb.auth.getSession();
        const raw = await AsyncStorage.getItem(SNAPSHOT_KEY);
        if (!raw) return null;
        const snap = JSON.parse(raw) as { user: string | null; data: AppData };
        // Never show one account's private data (ballots, contacts) to another account on a shared device.
        return snap.user === (s.session?.user.id ?? null) ? { ...EMPTY, ...snap.data } : null;
      } catch {
        return null;
      }
    },
    async loadHistory(level) {
      const out: PastEvent[] = [];
      // Page through: a season list runs to several hundred rows.
      for (let from = 0; ; from += 1000) {
        const { data, error } = await sb.from('past_events').select('*').eq('level', level).order('ord', { ascending: true }).range(from, from + 999);
        if (error) throw asError(error);
        out.push(...(data ?? []).map((r) => mapKeys(r, toCamel) as unknown as PastEvent));
        if (!data || data.length < 1000) break;
      }
      // The circuit record ships with the app, so nothing has to be imported. Rows in the database
      // (added later, or corrections) take the place of the shipped entry with the same id.
      const have = new Set(out.map((e) => e.id));
      return [...(await latestHistory(level)).filter((e) => !have.has(e.id)), ...out];
    },
    async upsert(table, row) {
      // Update first, insert only when the row is new. A Postgres upsert also checks the table's INSERT rule on rows
      // that already exist, so an organizer confirming a coach's registration (or a judge's sign-up) was refused
      // even though the UPDATE rule allows it.
      const rec = mapKeys(row as unknown as Record<string, unknown>, toSnake);
      // Archiving goes only through archive_competition(), so saving a stale copy can't undo it.
      if (table === 'tournaments') {
        delete rec.archived_at;
        delete rec.archived_by;
      }
      const upd = await sb.from(TABLES[table]).update(rec).eq('id', rec.id as string).select('id');
      if (upd.error) throw asError(upd.error);
      if (upd.data && upd.data.length > 0) return;
      const { error } = await sb.from(TABLES[table]).insert(rec);
      if (error) throw asError(error.code === '23505' ? { message: "You can't change this." } : error);
    },
    async remove(table, id) {
      const { error } = await sb.from(TABLES[table]).delete().eq('id', id);
      if (error) throw asError(error);
    },
    subscribe(fn) {
      const byName = new Map(Object.entries(TABLES).map(([k, v]) => [v, k as TableName]));
      const ch = sb
        .channel('mocktrial-changes')
        .on('postgres_changes', { event: '*', schema: 'public' }, (p: { table: string }) => {
          if (p.table === 'team_members') fn('team_members');
          else if (byName.has(p.table)) fn(byName.get(p.table)!);
        })
        .subscribe();
      return () => {
        sb.removeChannel(ch);
      };
    },
    async currentUser() {
      const { data, error: authError } = await sb.auth.getUser();
      if (authError && !(authError.status && authError.status < 500)) {
        // No connection: keep the signed-in person from last time instead of signing them out.
        const { data: s } = await sb.auth.getSession();
        if (!s.session) return null;
        try {
          const raw = await AsyncStorage.getItem(ME_KEY);
          const saved = raw ? (JSON.parse(raw) as Profile) : null;
          if (saved?.id === s.session.user.id) return saved;
        } catch {}
        return { id: s.session.user.id, email: s.session.user.email ?? '', name: s.session.user.email ?? 'Member', teamIds: [], coachOf: [], isAdmin: false, organizer: 'none', level: null };
      }
      const u = data.user;
      if (!u) return null;
      // Join any team whose coach invited this email before the account existed.
      await sb.rpc('claim_team_invites').then(() => undefined, () => undefined);
      const { data: prof } = await sb.from('profiles').select('*').eq('id', u.id).maybeSingle();
      const [{ data: mine }, { data: req }, { data: admin }] = await Promise.all([
        sb.from('team_members').select('team_id, role').eq('user_id', u.id),
        sb.from('organizer_requests').select('status').eq('user_id', u.id).maybeSingle(),
        sb.rpc('is_admin'),
      ]);
      const { data: adminLevel } = admin === true ? await sb.rpc('my_admin_level') : { data: null };
      const me: Profile = {
        id: u.id,
        email: u.email ?? '',
        name: (prof?.name as string) || u.email || 'Member',
        teamIds: (prof?.team_ids as string[]) ?? [],
        coachOf: (mine ?? []).filter((m) => m.role === 'coach').map((m) => m.team_id as string),
        isAdmin: admin === true,
        isOwner: adminLevel === 'all',
        adminLevel: (adminLevel as Profile['adminLevel']) ?? undefined,
        organizer: (req?.status as Profile['organizer']) ?? 'none',
        level: (prof?.level as Level | null) ?? null,
      };
      AsyncStorage.setItem(ME_KEY, JSON.stringify(me)).catch(() => {});
      return me;
    },
    async signIn(email) {
      const { error } = await sb.auth.signInWithOtp({ email });
      if (error) throw asError(error);
      return { needsCode: true };
    },
    async verifyCode(email, code) {
      const { error } = await sb.auth.verifyOtp({ email, token: code, type: 'email' });
      if (error) throw asError(error);
    },
    async signInWithPassword(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw asError(error);
    },
    async setPassword(password) {
      const { error } = await sb.auth.updateUser({ password });
      if (!error) return;
      // With "Secure password change" on in Supabase, a change needs a recent sign-in.
      if (/reauthenticat/i.test(error.message)) throw new Error('For safety, sign out, sign back in with an emailed code, then set the password right away.');
      if (/different from the old/i.test(error.message)) throw new Error('That is already your password.');
      throw asError(error);
    },
    async signOut() {
      await forget();
      await sb.auth.signOut();
    },
    async deleteAccount() {
      const { error } = await sb.rpc('delete_my_account');
      if (error) throw asError(error);
      await forget();
      await sb.auth.signOut({ scope: 'local' });
    },
    async getPrefs() {
      const { data } = await sb.from('notification_prefs').select('*').maybeSingle();
      return data ? (mapKeys(data, toCamel) as unknown as NotificationPrefs) : null;
    },
    async savePrefs(p) {
      const { data: u } = await sb.auth.getUser();
      if (!u.user) throw new Error('Sign in first.');
      const { error } = await sb.from('notification_prefs').upsert({ ...mapKeys(p as unknown as Record<string, unknown>, toSnake), user_id: u.user.id, updated_at: new Date().toISOString() });
      if (error) throw asError(error);
    },
    async registerPushToken(token, platform) {
      const { data: u } = await sb.auth.getUser();
      if (!u.user) return;
      await sb.from('push_tokens').upsert({ token, platform, user_id: u.user.id });
    },
    async inbox() {
      const { data } = await sb.from('notifications').select('id, kind, title, body, link, created_at, read_at').order('created_at', { ascending: false }).limit(50);
      return (data ?? []).map((r) => mapKeys(r, toCamel) as unknown as Notice);
    },
    async markRead(ids) {
      if (ids.length) await sb.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids);
    },
    async readBallot(matchId, imageBase64, mediaType, lines) {
      const { data, error } = await sb.functions.invoke('read-ballot', { body: { matchId, imageBase64, mediaType, lines } });
      if (error) throw asError(error);
      if (data?.error) throw new Error(data.error);
      return data as BallotReading;
    },
    async uploadFile(caseId, name, uri, mimeType) {
      const body = await (await fetch(uri)).arrayBuffer();
      // Files live under the case's folder; the database lets only the case's author or organizer
      // upload there, and lets nobody else download until the release time.
      const path = `${caseId}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}-${name.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80)}`;
      const { error } = await sb.storage.from('case-files').upload(path, body, { contentType: mimeType });
      if (error) throw asError(error);
      return `storage:case-files/${path}`;
    },
    async setMyName(name) {
      const { data } = await sb.auth.getUser();
      if (!data.user) throw new Error('Sign in first.');
      const { error } = await sb.from('profiles').update({ name: name.trim().slice(0, 80) }).eq('id', data.user.id);
      if (error) throw asError(error);
    },
    async setMyLevel(level) {
      const { data } = await sb.auth.getUser();
      if (!data.user) throw new Error('Sign in first.');
      const { error } = await sb.from('profiles').update({ level }).eq('id', data.user.id);
      if (error) throw asError(error);
    },
    async requestOrganizer(r) {
      const { data: u } = await sb.auth.getUser();
      if (!u.user) throw new Error('Sign in first.');
      const row = { user_id: u.user.id, name: r.name.trim(), school: r.school.trim(), role: r.role.trim(), note: r.note.trim(), status: 'pending' };
      const { data: had } = await sb.from('organizer_requests').select('status').eq('user_id', u.user.id).maybeSingle();
      const { error } = had ? await sb.from('organizer_requests').update(row).eq('user_id', u.user.id) : await sb.from('organizer_requests').insert(row);
      if (error) throw asError(error);
    },
    async teamRoster(teamId) {
      const { data, error } = await sb.rpc('team_roster', { p_team: teamId });
      if (error) throw new Error(error.message);
      return ((data ?? []) as Record<string, unknown>[]).map((r) => mapKeys(r, toCamel) as unknown as TeamMember);
    },
    async addTeamMember(teamId, email, role) {
      const { data, error } = await sb.rpc('add_team_member', { p_team: teamId, p_email: email.trim(), p_role: role });
      if (error) throw new Error(error.message);
      return data === 'added' ? 'added' : 'invited';
    },
    async removeTeamMember(teamId, who) {
      const { error } = who.userId
        ? await sb.from('team_members').delete().eq('team_id', teamId).eq('user_id', who.userId)
        : await sb.from('team_invites').delete().eq('team_id', teamId).eq('email', who.email ?? '');
      if (error) throw new Error(error.message);
    },
    logVisit(path, referrer) {
      if (Platform.OS !== 'web' || typeof fetch === 'undefined') return;
      sb.auth.getSession()
        .then(({ data: s }) => fetch('/api/visit', {
          method: 'POST',
          keepalive: true,
          headers: { 'Content-Type': 'application/json', ...(s.session ? { Authorization: `Bearer ${s.session.access_token}` } : null) },
          body: JSON.stringify({ path, referrer }),
        }))
        .catch(() => {});
    },
    async simLaunch(tournamentId) {
      const { data: s } = await sb.auth.getSession();
      if (!s.session) throw new Error('Sign in first.');
      // The web app and the worker share an address; the phone apps call it by its full address.
      const base = Platform.OS === 'web' ? '' : 'https://app.mocktrialcentral.com';
      const res = await fetch(`${base}/api/sim/launch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session.access_token}` },
        body: JSON.stringify({ tournamentId }),
      });
      const out = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !out.url) throw new Error(out.error || 'Could not open the simulator. Try again.');
      return out.url;
    },
    async simResults(tournamentId) {
      const { data, error } = await sb.rpc('sim_results_for', { t_id: tournamentId });
      if (error) throw asError(error);
      return ((data ?? []) as Record<string, unknown>[]).map((r) => {
        const m = mapKeys(r, toCamel) as unknown as SimResult & { team?: string | null };
        return { ...m, who: m.team ? `${m.who} (${m.team})` : m.who, score: m.score == null ? null : Number(m.score) };
      });
    },
    async archiveCompetition(tournamentId, archived) {
      const { error } = await sb.rpc('archive_competition', { p_id: tournamentId, p_archive: archived });
      if (error && (error.code === 'PGRST202' || /function .* does not exist/i.test(error.message))) throw new Error('Run migration 0022_archive_and_delete.sql in Supabase first.');
      if (error) throw asError(error);
    },
    async deleteCompetition(tournamentId) {
      const { error } = await sb.rpc('delete_competition', { p_id: tournamentId });
      if (error && (error.code === 'PGRST202' || /function .* does not exist/i.test(error.message))) throw new Error('Run migration 0022_archive_and_delete.sql in Supabase first.');
      if (error) throw asError(error);
    },
    async report(kind, targetId, reason, details) {
      const { error } = await sb.from('reports').insert({ kind, target_id: targetId, reason, details: details.trim() });
      if (error && error.code === '23505') throw new Error('You have already reported this. The admins will look at it.');
      if (error) throw asError(error);
    },
    admin: {
      async organizerRequests() {
        const { data, error } = await sb.from('organizer_requests').select('*').order('requested_at', { ascending: false });
        if (error) throw asError(error);
        return (data ?? []).map((r) => mapKeys(r, toCamel) as unknown as OrganizerRequest);
      },
      async decideOrganizer(userId, status) {
        const { error } = await sb.from('organizer_requests').update({ status }).eq('user_id', userId);
        if (error) throw asError(error);
      },
      async reports() {
        const { data, error } = await sb.from('reports').select('id, kind, target_id, reason, details, status, created_at').order('created_at', { ascending: false }).limit(200);
        if (error) throw asError(error);
        return (data ?? []).map((r) => mapKeys(r, toCamel) as unknown as Report);
      },
      async resolveReport(id, status) {
        const { error } = await sb.from('reports').update({ status }).eq('id', id);
        if (error) throw asError(error);
      },
      async setListing(tournamentId, patch) {
        const { error } = await sb.from('tournaments').update(patch).eq('id', tournamentId);
        if (error) throw asError(error);
      },
      async removePost(kind, id) {
        const { error } = await sb.from(kind === 'bulletin' ? 'bulletins' : 'messages').delete().eq('id', id);
        if (error) throw asError(error);
      },
      async admins() {
        const { data, error } = await sb.rpc('list_admins');
        if (error) throw asError(error);
        return ((data ?? []) as Record<string, unknown>[]).map((r) => mapKeys(r, toCamel) as unknown as AdminMember);
      },
      async addAdmin(email) {
        const { error } = await sb.rpc('add_admin', { p_email: email.trim() });
        if (error) throw new Error(error.message);
      },
      async removeAdmin(userId) {
        const { error } = await sb.rpc('remove_admin', { p_user: userId });
        if (error) throw new Error(error.message);
      },
      async accounts() {
        const { data, error } = await sb.rpc('owner_list_users');
        if (error && error.code === 'PGRST202') throw new Error('Run migration 0017_owner_users.sql in Supabase first.');
        if (error) throw new Error(error.message);
        return ((data ?? []) as Record<string, unknown>[]).map((r) => mapKeys(r, toCamel) as unknown as AccountRow);
      },
      async visitStats(days, site) {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';
        const { data, error } = await sb.rpc('owner_visit_stats', { p_days: days, p_tz: tz, p_site: site });
        if (error && error.code === 'PGRST202') throw new Error('Run migration 0019_page_visits.sql in Supabase first.');
        if (error) throw new Error(error.message);
        return deepCamel(data) as VisitStats;
      },
      async emailedResults() {
        const { data, error } = await sb.from('emailed_results').select('*').order('received_at', { ascending: false }).limit(200);
        // Before migration 0012 runs, the table isn't there: show an empty list rather than breaking the admin page.
        if (error && (error.code === '42P01' || error.code === 'PGRST205')) return [];
        if (error) throw error;
        // draft is stored as the app's own camelCase PastEvent, so only the top-level columns are renamed.
        return (data ?? []).map((r) => ({ ...(mapKeys({ ...r, draft: null }, toCamel) as unknown as EmailedResult), draft: (r.draft as PastEvent | null) ?? null }));
      },
      async approveEmailedResult(id, event, replace = false) {
        const { data, error } = await sb.rpc('approve_emailed_result', { p_id: id, p_event: event, p_replace: replace });
        if (error) throw new Error(error.message);
        return String(data);
      },
      async rejectEmailedResult(id, note) {
        const { error } = await sb.rpc('reject_emailed_result', { p_id: id, p_note: note ?? null });
        if (error) throw new Error(error.message);
      },
      async undoEmailedResult(id) {
        const { error } = await sb.rpc('undo_emailed_result', { p_id: id });
        if (error) throw new Error(error.message);
      },
      async moveEmailedResult(id, level) {
        const { error } = await sb.rpc('move_emailed_result', { p_id: id, p_level: level });
        if (error) throw new Error(/function .* does not exist|schema cache/i.test(error.message) ? 'Run migration 0020_college_high_school.sql first.' : error.message);
      },
      async emailedFileLink(path) {
        const { data, error } = await sb.storage.from('emailed-results').createSignedUrl(path, 600);
        if (error || !data) throw new Error(error?.message ?? 'Could not open the file.');
        return data.signedUrl;
      },
    },
    async fileLink(ref) {
      if (!ref.startsWith('storage:case-files/')) return ref;
      // A fresh 5-minute link each time, so a shared link stops working quickly.
      const { data, error } = await sb.storage.from('case-files').createSignedUrl(ref.slice('storage:case-files/'.length), 300);
      if (error) throw new Error('This file is not available to you yet.');
      return data.signedUrl;
    },
  };
}

export function createBackend(): Backend {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? supabaseBackend(url, key) : demoBackend();
}
