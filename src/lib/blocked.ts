import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'mocktrial.blocked.v1';
let cache: string[] | null = null;
const listeners = new Set<(ids: string[]) => void>();

async function read(): Promise<string[]> {
  if (cache) return cache;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    cache = raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    cache = [];
  }
  return cache;
}

/** People this person has blocked: their chat messages and posts are not shown on this device. Blocking also tells the site admins (see blockAndTell). */
export function useBlocked() {
  const [ids, setIds] = useState<string[]>(cache ?? []);
  useEffect(() => {
    read().then(setIds);
    listeners.add(setIds);
    return () => {
      listeners.delete(setIds);
    };
  }, []);
  const set = useCallback(async (next: string[]) => {
    cache = next;
    listeners.forEach((l) => l(next));
    try {
      await AsyncStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // keep the in-memory list
    }
  }, []);
  return {
    blocked: ids,
    block: (id: string) => set([...new Set([...(cache ?? []), id])]),
    unblock: (id: string) => set((cache ?? []).filter((x) => x !== id)),
  };
}

/**
 * Block someone and tell the site admins, as App Store guideline 1.2 asks. The report is best effort:
 * the block always takes effect on this device, even offline or if this person already reported them.
 */
export async function blockAndTell(
  block: (id: string) => Promise<void>,
  report: (kind: 'user', targetId: string, reason: 'abusive', details: string) => Promise<void>,
  userId: string,
  where: string,
) {
  await block(userId);
  try {
    await report('user', userId, 'abusive', `Blocked by a user (${where}).`);
  } catch {
    // already reported, or offline: the block still stands
  }
}
