-- Fixes from the 2026-11-29 live dry run.

-- 1. Notices said "at 2027-01-22 09:00". Now: "at Fri, Jan 22, 9:00 AM".
create function fmt_when(s text) returns text language sql immutable set search_path = public, pg_temp as $$
  select case when s ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}'
    then to_char(left(s, 16)::timestamp, 'Dy, Mon FMDD, FMHH12:MI AM')
    else replace(s, 'T', ' ') end;
$$;

create or replace function notify_match() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare t tournaments; added uuid[]; what text; link text := '/match/' || new.id;
begin
  select * into t from tournaments where id = new.tournament_id;
  what := round_name(t, new.round) || ', ' || new.courtroom || ' at ' || fmt_when(new.starts_at);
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

-- 2. Only the coach who registered a team could see (and so withdraw) its entry. Every coach of the team can now.
create policy "team coaches see entries" on registrations for select using (is_coach(team_id));
