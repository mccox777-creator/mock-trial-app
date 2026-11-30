-- When teams get their ballots back. Chris (2026-11-29): directors choose between returning ballots after the
-- competition (as before), after each round (the director taps "Return Round N ballots"), or automatically as soon
-- as every ballot for a trial is in.
alter table tournaments add column ballot_release text not null default 'end' check (ballot_release in ('end', 'round', 'auto'));
alter table tournaments add column ballots_returned_through int not null default 0 check (ballots_returned_through >= 0);

-- Ballots in for a trial, counted past row rules (the policy below is on ballots itself).
create function trial_ballot_count(p_match text) returns int language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from ballots where match_id = p_match;
$$;

drop policy "read ballots" on ballots;
create policy "read ballots" on ballots for select using (
  judge_id = auth.uid()
  or exists (select 1 from matches m join tournaments t on t.id = m.tournament_id where m.id = match_id and (
    auth.uid() = any(t.director_ids)
    or ((on_team(m.p_team_id) or on_team(m.d_team_id)) and (
      (t.results_published and t.ballots_returned)
      or (t.ballot_release = 'round' and m.round <= t.ballots_returned_through)
      or (t.ballot_release = 'auto' and trial_ballot_count(m.id) >= t.ballots_per_round)
    ))
  ))
);

-- Once a team can read a ballot, its judge can no longer change it (the organizer still can correct it).
create function ballot_released(p_match text) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from matches m join tournaments t on t.id = m.tournament_id where m.id = p_match and (
    (t.ballot_release = 'round' and m.round <= t.ballots_returned_through)
    or (t.ballot_release = 'auto' and trial_ballot_count(m.id) >= t.ballots_per_round)));
$$;
drop policy "judge revises" on ballots;
create policy "judge revises" on ballots for update
  using (judge_id = auth.uid() and not ballot_released(match_id) and exists (
    select 1 from matches m join tournaments t on t.id = m.tournament_id
    where m.id = match_id and auth.uid() = any(m.judge_ids) and not t.results_published))
  with check (judge_id = auth.uid() and source = 'app' and exists (
    select 1 from matches m join tournaments t on t.id = m.tournament_id
    where m.id = match_id and auth.uid() = any(m.judge_ids) and not t.results_published));

-- Tell each team when its ballots come back.
create function notify_ballots_back(t tournaments, m matches) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare reg_p uuid; reg_d uuid;
begin
  select submitted_by into reg_p from registrations where tournament_id = t.id and team_id = m.p_team_id limit 1;
  select submitted_by into reg_d from registrations where tournament_id = t.id and team_id = m.d_team_id limit 1;
  perform notify(team_people(m.p_team_id, reg_p) || team_people(m.d_team_id, reg_d), 'my_competitions', null,
    'Ballots are back: ' || round_name(t, m.round), t.name || '. Open the trial to read your score sheets.', '/match/' || m.id, auth.uid());
end $$;

create function notify_round_returned() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare m matches;
begin
  if new.ballot_release = 'round' and new.ballots_returned_through > old.ballots_returned_through then
    for m in select * from matches where tournament_id = new.id and round > old.ballots_returned_through and round <= new.ballots_returned_through loop
      perform notify_ballots_back(new, m);
    end loop;
  end if;
  return new;
end $$;
create trigger notify_round_returned after update of ballots_returned_through on tournaments for each row execute function notify_round_returned();

create function notify_trial_complete() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare m matches; t tournaments;
begin
  select * into m from matches where id = new.match_id;
  select * into t from tournaments where id = m.tournament_id;
  if t.ballot_release = 'auto' and trial_ballot_count(m.id) = t.ballots_per_round then
    perform notify_ballots_back(t, m);
  end if;
  return new;
end $$;
create trigger notify_trial_complete after insert on ballots for each row execute function notify_trial_complete();

revoke execute on function notify_ballots_back(tournaments, matches), notify_round_returned(), notify_trial_complete() from public, anon, authenticated;
-- The read and revise policies call these two, so signed-in users need them.
revoke execute on function ballot_released(text), trial_ballot_count(text) from public;
grant execute on function ballot_released(text), trial_ballot_count(text) to anon, authenticated;

-- Found in the dry run (2026-11-29): Supabase gives signed-in users insert, update and delete on every view, and
-- confirmed_teams is a plain one-table view owned by a role that skips row rules. Anyone signed in could delete or
-- rewrite any team's confirmed registration through it. The views are read-only now.
revoke insert, update, delete, truncate on confirmed_teams, published_results, judge_calls from public, anon, authenticated;
