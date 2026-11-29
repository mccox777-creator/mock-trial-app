import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Body, Button, Card, Field, H2, Label, Pill, Row, Segmented } from './ui';
import { useStore } from '../lib/store';
import type { Team, TeamMember } from '../lib/types';
import { space } from '../lib/theme';

/**
 * Who is on a team. Coaches add students and other coaches by email; someone without an account yet is invited
 * and joins the first time they sign in with that email. Members see their team's pairings, chat and returned ballots.
 */
export function TeamMembers({ team }: { team: Team }) {
  const { backend, me, refreshUser } = useStore();
  const [list, setList] = useState<TeamMember[] | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<TeamMember['role']>('competitor');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const coach = !!me?.coachOf?.includes(team.id);
  const load = useCallback(async () => {
    try {
      setList(await backend.teamRoster(team.id));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not load the team.');
    }
  }, [backend, team.id]);
  useEffect(() => {
    load();
  }, [load]);

  async function add() {
    setErr(null);
    setMsg(null);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setErr('Enter an email address.');
    setBusy(true);
    try {
      const r = await backend.addTeamMember(team.id, email, role);
      setMsg(r === 'added' ? `Added ${email.trim()}.` : `Invited ${email.trim()}. They join the team the first time they sign in with that email.`);
      setEmail('');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not add them.');
    }
    setBusy(false);
  }

  async function removeOne(m: TeamMember) {
    setErr(null);
    try {
      await backend.removeTeamMember(team.id, { userId: m.userId, email: m.email });
      if (m.userId === me?.id) await refreshUser();
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not remove them.');
    }
  }

  if (!me || (!me.teamIds.includes(team.id) && !coach)) return null;
  return (
    <Card>
      <H2>Team members</H2>
      <Body muted>Members see this team's pairings, team chat and, once the organizer returns them, its ballots.</Body>
      {list === null && !err && <Body muted>Loading…</Body>}
      {(list ?? []).map((m) => (
        <Row key={m.userId ?? `invite-${m.email}`} style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Body numberOfLines={1}>{m.name}{m.userId === me.id ? ' (you)' : ''}</Body>
            {coach && m.email && !m.pending ? <Body muted numberOfLines={1} style={{ fontSize: 13 }}>{m.email}</Body> : null}
          </View>
          <Pill text={m.pending ? 'Invited' : m.role === 'coach' ? 'Coach' : 'Student'} tone={m.pending ? 'warn' : m.role === 'coach' ? 'accent' : 'neutral'} />
          {(coach || m.userId === me.id) && (
            <Button small kind="ghost" title={m.pending ? 'Cancel' : m.userId === me.id ? 'Leave' : 'Remove'} onPress={() => removeOne(m)} />
          )}
        </Row>
      ))}
      {coach && (
        <View style={{ gap: space.sm, marginTop: space.sm }}>
          <Label>Add someone</Label>
          <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} placeholder="student@school.edu" />
          <Segmented value={role} onChange={setRole} options={[{ id: 'competitor', label: 'Student' }, { id: 'coach', label: 'Coach' }]} />
          <Button title={busy ? 'Adding…' : 'Add to team'} disabled={busy} onPress={add} />
        </View>
      )}
      {msg && <Body>{msg}</Body>}
      {err && <Body style={{ color: '#B3261E' }}>{err}</Body>}
    </Card>
  );
}
