import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { createBackend, type Backend, type TableName } from './backend';
import { openAlertsOnTap, registerForPush } from './push';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LEVELS, canSwitchCircuit, type AppData, type Level, type PastEvent, type Profile, type Tournament } from './types';

const LEVEL_KEY = 'mocktrial.circuit';
import { DEMO_USERS } from './sampleData';
import { closedCompetitionEvents } from './closedCompetitions';
import { schoolOfTeam } from './history';
import { nowLocal, todayLocal } from './format';

interface StoreValue {
  backend: Backend;
  data: AppData | null;
  error: string | null;
  me: Profile | null;
  level: Level;
  setLevel: (l: Level) => void;
  save: <K extends TableName>(table: K, row: AppData[K][number]) => Promise<void>;
  remove: (table: TableName, id: string) => Promise<void>;
  refresh: () => Promise<void>;
  /** When data last arrived from the server (local time), for the offline notice. */
  loadedAt: string | null;
  refreshUser: () => Promise<void>;
  canManage: (t: Tournament | undefined) => boolean;
  switchDemoUser?: (who: keyof typeof DEMO_USERS | null) => Promise<void>;
}

const Ctx = createContext<StoreValue | null>(null);

const EMPTY_DATA: AppData = {
  programs: [], teams: [], tournaments: [], registrations: [], judgeSignups: [], matches: [], ballots: [],
  cases: [], caseFiles: [], bulletins: [], recordings: [], messages: [], rosterEntries: [], awards: [],
};

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const backend = useRef(createBackend()).current;
  const [data, setData] = useState<AppData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<Profile | null>(null);
  const [picked, setPicked] = useState<Level>('law_school');
  // A visitor's circuit choice sticks across visits (signed-in accounts use their own circuit).
  useEffect(() => {
    AsyncStorage.getItem(LEVEL_KEY)
      .then((v) => v && LEVELS.some((l) => l.id === v) && setPicked(v as Level))
      .catch(() => {});
  }, []);
  const setLevel = useCallback((l: Level) => {
    setPicked(l);
    AsyncStorage.setItem(LEVEL_KEY, l).catch(() => {});
  }, []);
  // A signed-in account sees only its own circuit; visitors who aren't signed in can look around.
  // The owner can switch circuits too (the database lets only the owner act across circuits, migration 0011).
  const level = me?.level && !me.isOwner ? me.level : picked;

  const [loadedAt, setLoadedAt] = useState<string | null>(null);
  const fullyLoaded = useRef(false);
  const merge = useCallback((part: Partial<AppData>, whole: boolean) => {
    if (whole) fullyLoaded.current = true;
    setData((prev) => ({ ...(prev ?? EMPTY_DATA), ...part }) as AppData);
    setLoadedAt(nowLocal());
    setError(null);
  }, []);

  /** Everything, or just the tables that changed. On a failure the data already on screen stays. */
  const refresh = useCallback(async (tables?: TableName[]) => {
    try {
      // Until one full load has worked, any update loads everything.
      const only = fullyLoaded.current ? tables : undefined;
      merge(await backend.load(only), !only);
    } catch (e) {
      setError(e instanceof Error && !/fetch|network/i.test(e.message) ? e.message : 'No connection');
    }
  }, [backend, merge]);

  const refreshUser = useCallback(async () => {
    setMe(await backend.currentUser());
  }, [backend]);

  useEffect(() => {
    // Open with what this device loaded last time, then catch up.
    backend.cached?.().then((snap) => snap && setData((prev) => prev ?? snap), () => {});
    refresh();
    refreshUser();
    // Changes arrive one row at a time, often in bursts (a round of ballots). Gather them for a moment and
    // reload only the tables that changed, instead of everything for every row.
    const pending = new Set<TableName>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let whole = false;
    const stop = backend.subscribe((table) => {
      if (table === 'team_members') {
        refreshUser();
        return;
      }
      if (table) pending.add(table);
      else whole = true;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const tables = whole ? undefined : [...pending];
        pending.clear();
        whole = false;
        refresh(tables);
      }, 700);
    });
    // A phone pauses the live connection while the app is in the background, so catch up on anything
    // changed elsewhere (the website or another phone) as soon as the app is opened again.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refresh();
        refreshUser();
      }
    });
    return () => {
      if (timer) clearTimeout(timer);
      stop();
      sub.remove();
    };
  }, [backend, refresh, refreshUser]);

  useEffect(() => openAlertsOnTap(), []);
  useEffect(() => {
    if (me?.id) registerForPush(backend);
  }, [backend, me?.id]);

  const value = useMemo<StoreValue>(
    () => ({
      backend,
      data,
      error,
      me,
      level,
      setLevel,
      save: async (table, row) => {
        await backend.upsert(table, row);
        await refresh([table]);
      },
      remove: async (table, id) => {
        await backend.remove(table, id);
        await refresh([table]);
      },
      refresh: () => refresh(),
      loadedAt,
      refreshUser,
      canManage: (t) => !!t && !!me && t.directorIds.includes(me.id),
      switchDemoUser: backend.switchDemoUser
        ? async (who) => {
            await backend.switchDemoUser!(who);
            await refreshUser();
          }
        : undefined,
    }),
    [backend, data, error, me, level, refresh, refreshUser, loadedAt],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore must be used inside StoreProvider');
  return v;
}

/** Data filtered to the selected circuit level. */
export function useLevelData() {
  const { data, level } = useStore();
  return useMemo(() => {
    if (!data) return null;
    const tournaments = data.tournaments.filter((t) => t.level === level);
    const tIds = new Set(tournaments.map((t) => t.id));
    return {
      ...data,
      tournaments,
      teams: data.teams.filter((t) => t.level === level),
      programs: data.programs.filter((p) => p.level === level),
      cases: data.cases.filter((c) => c.level === level),
      bulletins: data.bulletins.filter((b) => b.level === level),
      matches: data.matches.filter((m) => tIds.has(m.tournamentId)),
      judgeSignups: data.judgeSignups.filter((j) => tIds.has(j.tournamentId)),
      messages: data.messages.filter((m) => tIds.has(m.tournamentId)),
      rosterEntries: data.rosterEntries.filter((r) => tIds.has(r.tournamentId)),
      awards: data.awards.filter((a) => tIds.has(a.tournamentId)),
    };
  }, [data, level]);
}

export function newId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

const historyCache = new Map<string, Promise<PastEvent[]>>();
/** Load the record again next time (after an admin adds or removes an emailed result). */
export const clearHistoryCache = () => historyCache.clear();
/** Past competitions for the selected circuit, loaded once per level. */
export function useHistory() {
  const { backend, level } = useStore();
  const [state, setState] = useState<{ level: Level; events: PastEvent[] | null; error: string | null }>({ level, events: null, error: null });
  useEffect(() => {
    let live = true;
    let p = historyCache.get(level);
    if (!p) {
      p = backend.loadHistory(level);
      historyCache.set(level, p);
      p.catch(() => historyCache.delete(level));
    }
    p.then((events) => live && setState({ level, events, error: null })).catch((e) => live && setState({ level, events: [], error: e instanceof Error ? e.message : 'Could not load past results.' }));
    return () => {
      live = false;
    };
  }, [backend, level]);
  // Competitions run in the app join the record (and the Elo ratings) the moment they close.
  const d = useLevelData();
  const today = todayLocal();
  const events = useMemo(() => {
    if (state.level !== level || !state.events) return null;
    if (!d) return state.events;
    const imported = new Set(state.events.map((e) => e.tournamentId).filter(Boolean));
    const known = new Set(state.events.flatMap((e) => [...e.results.map((r) => r.school), ...e.participants.map(schoolOfTeam)]));
    const closed = closedCompetitionEvents(d, today, known).filter((e) => !imported.has(e.tournamentId));
    return closed.length ? [...closed.reverse(), ...state.events] : state.events;
  }, [state, level, d, today]);
  return state.level === level ? { ...state, events } : { level, events: null, error: null };
}
