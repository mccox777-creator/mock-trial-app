-- Everything a competition needs on the day. Run after 0011_admin_levels.sql (and 0012 if you have it; they don't overlap).
--
--   * Elimination rounds: tournaments.elim_teams (0, 2, 4, 8 or 16 teams break after the preliminary rounds).
--     Elimination trials are rounds after prelim_rounds. A tied elimination trial is decided by the organizer
--     (matches.winner_team_id), never by the app guessing.
--   * Byes: tournaments.byes records which team sat out each round ({"3": "team-id"}), so standings can credit it.
--   * Fixing a posted round: the organizer can delete a trial that has no ballots and no recordings yet, and can't
--     swap the teams in a trial once a ballot is in.
--   * Notices: teams hear when they are confirmed, waitlisted or declined; volunteers hear when they are confirmed;
--     judges hear which courtroom they are in, and everyone in a trial hears when its time, room or teams change;
--     organizers hear about new sign-ups. Results are announced once, not twice.
--   * Team members: a coach adds students and other coaches by email. Someone without an account yet gets a
--     waiting invitation that joins them to the team the first time they sign in with that email.

-- ---------- Elimination rounds and byes ----------

alter table tournaments add column elim_teams int not null default 0 check (elim_teams in (0, 2, 4, 8, 16));
alter table tournaments add column byes jsonb not null default '{}'::jsonb check (jsonb_typeof(byes) = 'object' and pg_column_size(byes) <= 2000);
alter table matches add column winner_team_id text;

create or replace function guard_match() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare j uuid; t tournaments;
begin
  if tg_op = 'UPDATE' and new.tournament_id <> old.tournament_id then
    raise exception 'A trial cannot be moved to another competition.';
  end if;
  select * into t from tournaments where id = new.tournament_id;
  -- Prelims, then one round per halving of the elimination field (8 teams: quarterfinals, semifinals, final).
  if new.round > t.prelim_rounds + coalesce(round(log(2, nullif(t.elim_teams, 0)::numeric))::int, 0) then
    raise exception 'This competition has no Round %.', new.round;
  end if;
  if tg_op = 'UPDATE' and (new.p_team_id <> old.p_team_id or new.d_team_id <> old.d_team_id)
     and exists (select 1 from ballots where match_id = new.id) then
    raise exception 'Ballots are already in for this trial, so its teams can''t change. Delete its ballots first.';
  end if;
  if not exists (select 1 from registrations where tournament_id = new.tournament_id and team_id = new.p_team_id and status = 'approved')
     or not exists (select 1 from registrations where tournament_id = new.tournament_id and team_id = new.d_team_id and status = 'approved') then
    raise exception 'Both teams must be confirmed in this competition.';
  end if;
  if new.winner_team_id is not null then
    if new.round <= t.prelim_rounds then
      raise exception 'Only an elimination trial can have a winner chosen by the organizer.';
    end if;
    if new.winner_team_id not in (new.p_team_id, new.d_team_id) then
      raise exception 'The winner must be one of the two teams in the trial.';
    end if;
  end if;
  -- Only confirmed judges (or the organizer) can be put on a trial, so only they can score it.
  foreach j in array new.judge_ids loop
    if not exists (select 1 from judge_signups where tournament_id = new.tournament_id and user_id = j and status = 'approved')
       and not (j = any(t.director_ids)) then
      raise exception 'Only confirmed judges can be assigned to a trial.';
    end if;
  end loop;
  return new;
end $$;

-- ---------- Fixing a posted round ----------

create policy "organizer removes unscored trials" on matches for delete to authenticated using (is_director(tournament_id));

create function guard_match_delete() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from ballots where match_id = old.id) then
    raise exception 'Ballots are already in for this trial. Delete its ballots first.';
  end if;
  if exists (select 1 from recordings where match_id = old.id) then
    raise exception 'This trial has a recording. Remove the recording first.';
  end if;
  return old;
end $$;
create trigger guard_match_delete before delete on matches for each row execute function guard_match_delete();

-- ---------- Notices for the day ----------

-- Results: the tournament trigger already tells everyone, so the results bulletin doesn't notify a second time.
create or replace function notify_bulletin() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare lvl level := new.level; link text := coalesce('/tournament/' || new.tournament_id, '/bulletins');
begin
  if new.kind = 'judges_needed' then
    perform notify(array(
      select p.user_id from notification_prefs p
      where p.willing_to_judge and lvl = any(p.judge_levels)
        and p.user_id not in (select user_id from judge_signups where tournament_id = new.tournament_id)),
      'judges_needed', lvl, new.title, new.body, link, new.posted_by);
  elsif new.tournament_id is not null and new.kind = 'results' then
    null;
  elsif new.tournament_id is not null then
    perform notify(array(select user_id from competition_people(new.tournament_id)), 'my_competitions', null, new.title, new.body, link, new.posted_by);
  elsif new.kind = 'case' then
    perform notify(array(select id from auth.users), 'case_release', lvl, new.title, new.body, link, new.posted_by);
  end if;
  return new;
end $$;

-- People of one team: its members, and whoever registered it.
create function team_people(p_team text, p_reg_by uuid) returns uuid[] language sql stable security definer set search_path = public, pg_temp as $$
  select array(select user_id from team_members where team_id = p_team union select p_reg_by where p_reg_by is not null);
$$;

create function notify_registration() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare t tournaments; team text; word text;
begin
  select * into t from tournaments where id = new.tournament_id;
  select name into team from teams where id = new.team_id;
  if tg_op = 'INSERT' then
    perform notify(t.director_ids, 'my_competitions', null,
      (case when t.entry_type = 'invitational' then 'Invitation request: ' else 'New team: ' end) || coalesce(team, 'a team'),
      coalesce(team, 'A team') || ' signed up for ' || t.name || '.', '/tournament/' || t.id, auth.uid());
  end if;
  if (tg_op = 'INSERT' and new.status = 'approved') or (tg_op = 'UPDATE' and new.status is distinct from old.status) then
    word := case new.status
      when 'approved' then case when t.entry_type = 'invitational' then 'invited to' else 'confirmed for' end
      when 'waitlisted' then case when t.entry_type = 'invitational' then 'an alternate for' else 'waitlisted for' end
      when 'declined' then case when tg_op = 'UPDATE' and old.status = 'approved' then 'removed from' else 'not confirmed for' end
      else null end;
    if word is not null then
      perform notify(team_people(new.team_id, new.submitted_by), 'my_competitions', null,
        coalesce(team, 'Your team') || ' is ' || word || ' ' || t.name,
        'Open the competition for details.', '/tournament/' || t.id, auth.uid());
    end if;
    if new.status = 'withdrawn' then
      perform notify(t.director_ids, 'my_competitions', null, coalesce(team, 'A team') || ' withdrew from ' || t.name,
        'Check your pairings for the rounds still to come.', '/tournament/' || t.id, auth.uid());
    end if;
  end if;
  return new;
end $$;
create trigger notify_registration after insert or update on registrations for each row execute function notify_registration();

create function notify_judge_signup() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare t tournaments;
begin
  select * into t from tournaments where id = new.tournament_id;
  if tg_op = 'INSERT' then
    perform notify(t.director_ids, 'my_competitions', null, 'New judge volunteer: ' || new.name,
      new.name || ' offered to judge ' || t.name || '.', '/tournament/' || t.id, new.user_id);
  elsif new.status is distinct from old.status and new.status = 'approved' then
    perform notify(array[new.user_id], 'my_competitions', null, 'You''re confirmed to judge ' || t.name,
      'Your courtroom shows up under Me once rounds are paired.', '/tournament/' || t.id, auth.uid());
  end if;
  return new;
end $$;
create trigger notify_judge_signup after insert or update on judge_signups for each row execute function notify_judge_signup();

create function round_name(t tournaments, r int) returns text language sql immutable as $$
  select case
    when r <= t.prelim_rounds then 'Round ' || r
    else case (t.elim_teams / (2 ^ (r - t.prelim_rounds - 1))::int)
      when 2 then 'Final' when 4 then 'Semifinal' when 8 then 'Quarterfinal' when 16 then 'Octofinal' else 'Round ' || r end
  end;
$$;

create function notify_match() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare t tournaments; added uuid[]; what text; link text := '/match/' || new.id;
begin
  select * into t from tournaments where id = new.tournament_id;
  what := round_name(t, new.round) || ', ' || new.courtroom || ' at ' || replace(new.starts_at, 'T', ' ');
  added := array(select unnest(new.judge_ids) except select unnest(case when tg_op = 'UPDATE' then old.judge_ids else '{}'::uuid[] end));
  if cardinality(added) > 0 then
    perform notify(added, 'my_competitions', null, 'You''re judging: ' || what, t.name || '. Your ballot opens from this trial.', link, auth.uid());
  end if;
  -- A posted trial moved: tell its teams and judges (a new round's bulletin covers new trials).
  if tg_op = 'UPDATE' and (new.courtroom <> old.courtroom or new.starts_at <> old.starts_at or new.p_team_id <> old.p_team_id or new.d_team_id <> old.d_team_id) then
    perform notify(team_people(new.p_team_id, null) || team_people(new.d_team_id, null)
                   || team_people(old.p_team_id, null) || team_people(old.d_team_id, null) || old.judge_ids,
      'my_competitions', null, 'Changed: ' || what, t.name || '. Open the trial for the latest.', link, auth.uid());
  end if;
  return new;
end $$;
create trigger notify_match after insert or update on matches for each row execute function notify_match();

-- ---------- Team members ----------

create table team_invites (
  team_id text not null references teams on delete cascade,
  email text not null check (char_length(email) between 3 and 320),
  role text not null check (role in ('coach', 'competitor')),
  added_by uuid references auth.users on delete set null default auth.uid(),
  added_at timestamptz not null default now(),
  primary key (team_id, email)
);
alter table team_invites enable row level security;
create policy "coach sees invites" on team_invites for select using (is_coach(team_id));
create policy "coach cancels invites" on team_invites for delete using (is_coach(team_id));
revoke insert, update on team_invites from anon, authenticated;

-- Adds the person now if they have an account; otherwise leaves an invitation for their first sign-in.
-- Returns 'added' or 'invited'.
drop function add_team_member(text, text, text);
create function add_team_member(p_team text, p_email text, p_role text default 'competitor') returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid; e text := lower(trim(p_email)); n int;
begin
  if not is_coach(p_team) then raise exception 'Only a coach of this team can add members.'; end if;
  if p_role not in ('coach', 'competitor') then raise exception 'Role must be coach or competitor.'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That doesn''t look like an email address.'; end if;
  select count(*) into n from team_members where team_id = p_team;
  select n + count(*) into n from team_invites where team_id = p_team;
  if n >= 40 then raise exception 'A team can have up to 40 members and invitations.'; end if;
  select id into uid from auth.users where lower(email) = e;
  if uid is null then
    insert into team_invites (team_id, email, role, added_by) values (p_team, e, p_role, auth.uid())
    on conflict (team_id, email) do update set role = excluded.role;
    return 'invited';
  end if;
  insert into team_members (team_id, user_id, role, added_by) values (p_team, uid, p_role, auth.uid())
  on conflict (team_id, user_id) do update set role = excluded.role;
  return 'added';
end $$;

-- Called on sign-in: join every team that invited this email. Returns how many.
create function claim_team_invites() returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare e text; n int := 0; r record;
begin
  if auth.uid() is null then return 0; end if;
  select lower(email) into e from auth.users where id = auth.uid();
  for r in delete from team_invites where email = e returning * loop
    insert into team_members (team_id, user_id, role, added_by) values (r.team_id, auth.uid(), r.role, r.added_by)
    on conflict (team_id, user_id) do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;

-- A team's members for its own people. Coaches also see emails and waiting invitations.
create function team_roster(p_team text) returns table (user_id uuid, name text, email text, role text, pending boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select tm.user_id, coalesce(nullif(p.name, ''), split_part(u.email, '@', 1)), case when is_coach(p_team) then u.email end, tm.role, false
  from team_members tm join auth.users u on u.id = tm.user_id left join profiles p on p.id = tm.user_id
  where tm.team_id = p_team and on_team(p_team)
  union all
  select null, i.email, i.email, i.role, true from team_invites i where i.team_id = p_team and is_coach(p_team)
  order by 5, 4, 2;
$$;

-- A team always keeps at least one coach. Runs as the caller, so deleting an account (done by a server
-- function) still removes the person; only the app's own deletes are checked.
create function keep_a_coach() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if current_user in ('anon', 'authenticated') and old.role = 'coach' and exists (select 1 from teams where id = old.team_id)
     and not exists (select 1 from team_members where team_id = old.team_id and role = 'coach' and user_id <> old.user_id) then
    raise exception 'A team needs at least one coach. Add another coach first.';
  end if;
  return old;
end $$;
create trigger keep_a_coach before delete on team_members for each row execute function keep_a_coach();

revoke execute on function team_people(text, uuid), notify_registration(), notify_judge_signup(), notify_match(), guard_match_delete(), keep_a_coach() from public, anon, authenticated;
revoke execute on function add_team_member(text, text, text), claim_team_invites(), team_roster(text) from public, anon;
grant execute on function add_team_member(text, text, text), claim_team_invites(), team_roster(text) to authenticated;
