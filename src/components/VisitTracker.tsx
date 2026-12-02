import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { usePathname } from 'expo-router';
import { useStore } from '../lib/store';

/**
 * Website only: tells the worker which page was opened, for the owner's Visitors page (worker/visits.ts).
 * The phone apps send nothing. Browsers set to "Do Not Track" or "Global Privacy Control" are skipped.
 */
export function VisitTracker() {
  const path = usePathname();
  const { backend, me } = useStore();
  const first = useRef(true);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || backend.kind !== 'supabase') return;
    if (!/mocktrialcentral\.com$/.test(window.location.hostname)) return;
    const n = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (n.globalPrivacyControl || n.doNotTrack === '1') return;
    if (me?.isOwner) return; // the owner's own browsing would swamp the numbers
    backend.logVisit(path, first.current ? document.referrer : '');
    first.current = false;
    // Only a new page counts, not sign-in changes on the same page.
  }, [path, backend]);
  return null;
}
