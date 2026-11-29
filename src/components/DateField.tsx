// Date and time pickers built from plain views, so they work the same on iPhone, Android and the web without a
// native module (and so without a new App Store build). Values stay in the app's text formats:
// dates "YYYY-MM-DD", times "YYYY-MM-DDTHH:MM".
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { fmtDate, fmtDateTime, fmtTime, isValidDate, isValidDateTime, todayLocal } from '../lib/format';
import { radius, space, useTheme } from '../lib/theme';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const p2 = (n: number) => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number) => `${y}-${p2(m)}-${p2(d)}`;

function Shell({ label, text, placeholder, open, onToggle, error, hint, children }: { label: string; text: string | null; placeholder: string; open: boolean; onToggle: () => void; error?: string; hint?: string; children: React.ReactNode }) {
  const c = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: c.ink, fontWeight: '600', fontSize: 14 }}>{label}</Text>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${text ?? 'not set'}`}
        accessibilityState={{ expanded: open }}
        style={{ borderWidth: 1, borderColor: error ? c.bad : open ? c.accent : c.line, borderRadius: radius.md, padding: 12, backgroundColor: c.surface, flexDirection: 'row', justifyContent: 'space-between' }}
      >
        <Text style={{ fontSize: 16, color: text ? c.ink : c.muted }}>{text ?? placeholder}</Text>
        <Text style={{ fontSize: 14, color: c.accent, fontWeight: '600' }}>{open ? 'Done' : 'Change'}</Text>
      </Pressable>
      {open && <View style={{ borderWidth: 1, borderColor: c.line, borderRadius: radius.md, backgroundColor: c.surface, padding: space.md, gap: space.md }}>{children}</View>}
      {error ? <Text style={{ color: c.bad, fontSize: 13 }}>{error}</Text> : hint ? <Text style={{ color: c.muted, fontSize: 13 }}>{hint}</Text> : null}
    </View>
  );
}

function Calendar({ value, onPick, min }: { value: string; onPick: (d: string) => void; min?: string }) {
  const c = useTheme();
  const start = isValidDate(value) ? value : min && isValidDate(min) ? min : todayLocal();
  const [y0, m0] = start.split('-').map(Number);
  const [view, setView] = useState({ y: y0, m: m0 });
  const first = new Date(view.y, view.m - 1, 1).getDay();
  const days = new Date(view.y, view.m, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const step = (n: number) => setView((v) => {
    const m = v.m + n;
    return m < 1 ? { y: v.y - 1, m: 12 } : m > 12 ? { y: v.y + 1, m: 1 } : { y: v.y, m };
  });
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Pressable onPress={() => step(-1)} accessibilityRole="button" accessibilityLabel="Previous month" hitSlop={10} style={{ padding: 6 }}>
          <Text style={{ color: c.accent, fontSize: 20, fontWeight: '700' }}>‹</Text>
        </Pressable>
        <Text style={{ color: c.ink, fontWeight: '700', fontSize: 16 }}>{`${MONTH_NAMES[view.m - 1]} ${view.y}`}</Text>
        <Pressable onPress={() => step(1)} accessibilityRole="button" accessibilityLabel="Next month" hitSlop={10} style={{ padding: 6 }}>
          <Text style={{ color: c.accent, fontSize: 20, fontWeight: '700' }}>›</Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row' }}>
        {WEEKDAYS.map((w, i) => (
          <Text key={i} style={{ flex: 1, textAlign: 'center', color: c.muted, fontSize: 12, fontWeight: '700' }}>{w}</Text>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, row) => (
        <View key={row} style={{ flexDirection: 'row' }}>
          {cells.slice(row * 7, row * 7 + 7).map((d, i) => {
            if (d === null) return <View key={i} style={{ flex: 1, height: 40 }} />;
            const iso = ymd(view.y, view.m, d);
            const on = iso === value.slice(0, 10);
            const off = !!min && iso < min;
            return (
              <Pressable
                key={i}
                disabled={off}
                onPress={() => onPick(iso)}
                accessibilityRole="button"
                accessibilityLabel={fmtDate(iso)}
                accessibilityState={{ selected: on, disabled: off }}
                style={{ flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, backgroundColor: on ? c.accent : 'transparent' }}
              >
                <Text style={{ color: on ? c.accentInk : off ? c.line : c.ink, fontWeight: on ? '800' : '500', fontSize: 15 }}>{d}</Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function Chip({ text, on, onPress }: { text: string; on: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ paddingHorizontal: 10, paddingVertical: 8, borderRadius: radius.sm, backgroundColor: on ? c.accent : c.surfaceAlt, minWidth: 52, alignItems: 'center' }}>
      <Text style={{ color: on ? c.accentInk : c.ink, fontWeight: '600', fontSize: 14 }}>{text}</Text>
    </Pressable>
  );
}

/** A day, picked from a calendar. */
export function DateField({ label, value, onChange, min, error, hint, placeholder = 'Pick a date' }: { label: string; value: string; onChange: (v: string) => void; min?: string; error?: string; hint?: string; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Shell label={label} text={isValidDate(value) ? fmtDate(value) : null} placeholder={placeholder} open={open} onToggle={() => setOpen(!open)} error={error} hint={hint}>
      <Calendar value={value} min={min} onPick={(d) => { onChange(d); setOpen(false); }} />
    </Shell>
  );
}

const HOURS = Array.from({ length: 17 }, (_, i) => i + 6); // 6 AM to 10 PM
const MINUTES = [0, 15, 30, 45];

/** A day and a start time. `days` offers the competition's own days as one-tap choices. */
export function DateTimeField({ label, value, onChange, days, error, hint }: { label: string; value: string; onChange: (v: string) => void; days?: string[]; error?: string; hint?: string }) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState(false);
  const valid = isValidDateTime(value);
  const date = valid ? value.slice(0, 10) : days?.[0] ?? todayLocal();
  const hh = valid ? Number(value.slice(11, 13)) : 9;
  const mm = valid ? Number(value.slice(14, 16)) : 0;
  const set = (d: string, h: number, m: number) => onChange(`${d}T${p2(h)}:${p2(m)}`);
  return (
    <Shell label={label} text={valid ? fmtDateTime(value) : null} placeholder="Pick a day and time" open={open} onToggle={() => setOpen(!open)} error={error} hint={hint}>
      {days && days.length > 0 && !more ? (
        <View style={{ gap: 6 }}>
          <Text style={{ color: c.muted, fontSize: 13, fontWeight: '600' }}>Day</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {days.map((d) => (
              <Chip key={d} text={fmtDate(d)} on={d === date} onPress={() => set(d, hh, mm)} />
            ))}
            <Chip text="Other day" on={false} onPress={() => setMore(true)} />
          </View>
        </View>
      ) : (
        <Calendar value={date} onPick={(d) => set(d, hh, mm)} />
      )}
      <View style={{ gap: 6 }}>
        <Text style={{ color: c.muted, fontSize: 13, fontWeight: '600' }}>Hour</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {HOURS.map((h) => (
            <Chip key={h} text={fmtTime(`2000-01-01T${p2(h)}:00`).replace(':00', '')} on={h === hh} onPress={() => set(date, h, mm)} />
          ))}
        </View>
      </View>
      <View style={{ gap: 6 }}>
        <Text style={{ color: c.muted, fontSize: 13, fontWeight: '600' }}>Minutes</Text>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {MINUTES.map((m) => (
            <Chip key={m} text={`:${p2(m)}`} on={m === mm} onPress={() => set(date, hh, m)} />
          ))}
        </View>
      </View>
    </Shell>
  );
}

/** Every day from start to end, inclusive (a competition's days). */
export function daysBetween(start: string, end: string): string[] {
  if (!isValidDate(start) || !isValidDate(end) || end < start) return isValidDate(start) ? [start] : [];
  const out: string[] = [];
  const d = new Date(`${start}T12:00:00`);
  while (out.length < 14) {
    const s = ymd(d.getFullYear(), d.getMonth() + 1, d.getDate());
    if (s > end) break;
    out.push(s);
    d.setDate(d.getDate() + 1);
  }
  return out;
}
