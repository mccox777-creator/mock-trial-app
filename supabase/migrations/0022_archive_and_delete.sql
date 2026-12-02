-- Archive and delete competitions. Run after 0021_amta_pairing.sql.
--
--   * Archive: a competition's organizers (and the site owner) can archive it, and bring it back, at any time, even
--     after it is final and locked. Archived competitions drop out of the everyday lists but stay readable in the
--     Archive page, and their results keep counting toward the ELO ratings.
--   * Delete: only the site owner can delete a competition, through delete_competition(). It removes the competition
--     and everything inside it (teams' entries, judges, trials, ballots, chat, bulletins, rosters, awards, alerts
--     that point to it), so it is gone for everyone and drops out of the ratings. A copy of every deleted row stays
--     in change_log (dashboard only), so a mistake can still be undone by hand.
--
-- Same rule as 0002: the database enforces both, not only the app. There is still no delete policy on tournaments,
-- so a plain delete from the app is refused; the only way to delete is delete_competition(), which checks for the owner.

alter table tournaments
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references auth.users on delete set null;

-- Only the competition's organizers or the owner change the archive columns. Admins and everyone else can't.
create or replace function guard_archive() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_app_user() then
    return new;  -- the dashboard and server jobs
  end if;
  if tg_op = 'INSERT' then
    new.archived_at := null;
    new.archived_by := null;
    return new;
  end if;
  if new.archived_at is distinct from old.archived_at or new.archived_by is distinct from old.archived_by then
    if not (auth.uid() = any(old.director_ids) or is_owner()) then
      raise exception 'Only the competition''s organizers can archive it.';
    end if;
    new.archived_at := case when new.archived_at is null then null else now() end;
    new.archived_by := case when new.archived_at is null then null else auth.uid() end;
  end if;
  return new;
end $$;
drop trigger if exists guard_archive on tournaments;
create trigger guard_archive before insert or update on tournaments for each row execute function guard_archive();

-- Locked competitions: archiving is the one change an organizer may still make, and delete_competition() may
-- clear out a locked one. Everything else stays as 0007 left it.
create or replace function reject_if_locked() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare t_id text;
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb->>'role' = 'service_role' then
    return coalesce(new, old);
  end if;
  if tg_table_name = 'tournaments' then
    t_id := old.id;
    if tg_op = 'UPDATE' and is_admin() and (to_jsonb(new) - 'approved' - 'hidden') = (to_jsonb(old) - 'approved' - 'hidden') then
      return new;
    end if;
    if tg_op = 'UPDATE' and (auth.uid() = any(old.director_ids) or is_owner())
       and (to_jsonb(new) - 'archived_at' - 'archived_by') = (to_jsonb(old) - 'archived_at' - 'archived_by') then
      return new;
    end if;
  elsif tg_table_name = 'ballots' then
    select tournament_id into t_id from matches where id = coalesce(new.match_id, old.match_id);
  else
    t_id := coalesce(new.tournament_id, old.tournament_id);
  end if;
  -- Set only inside delete_competition(), for the one competition it is deleting. Clients can't set it.
  if t_id is not null and current_setting('mocktrial.deleting', true) = t_id then
    return coalesce(new, old);
  end if;
  if tournament_locked(t_id) then
    raise exception 'This competition is final and locked. Contact a platform admin to correct it.';
  end if;
  return coalesce(new, old);
end $$;

-- Archive or bring back. Organizers of the competition and the owner only.
create or replace function archive_competition(p_id text, p_archive boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from tournaments where id = p_id and (auth.uid() = any(director_ids) or is_owner())) then
    raise exception 'Only the competition''s organizers can archive it.';
  end if;
  update tournaments
     set archived_at = case when p_archive then now() else null end,
         archived_by = case when p_archive then auth.uid() else null end
   where id = p_id;
end $$;

-- Delete for good. The owner only.
create or replace function delete_competition(p_id text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_owner() then
    raise exception 'Only the site owner can delete a competition.';
  end if;
  if not exists (select 1 from tournaments where id = p_id) then
    raise exception 'That competition is already gone.';
  end if;
  perform set_config('mocktrial.deleting', p_id, true);

  -- Alerts that would open a page that no longer exists.
  delete from notifications
   where link = '/tournament/' || p_id
      or link like '/tournament/' || p_id || '?%'
      or link like '/tournament/%?id=' || p_id
      or link in (select '/match/' || id from matches where tournament_id = p_id);
  delete from reports where kind = 'tournament' and target_id = p_id;
  delete from reports where kind = 'bulletin' and target_id in (select id from bulletins where tournament_id = p_id);
  delete from reports where kind = 'message' and target_id in (select id::text from messages where tournament_id = p_id);

  -- Children first: most of these refuse to let the competition go while they point at it.
  delete from recordings where match_id in (select id from matches where tournament_id = p_id);
  delete from ballot_scans where match_id in (select id from matches where tournament_id = p_id);
  delete from ballots where match_id in (select id from matches where tournament_id = p_id);
  delete from awards where tournament_id = p_id;
  delete from roster_entries where tournament_id = p_id;
  delete from messages where tournament_id = p_id;
  delete from bulletins where tournament_id = p_id;
  delete from matches where tournament_id = p_id;
  delete from judge_signups where tournament_id = p_id;
  delete from registrations where tournament_id = p_id;
  delete from tournaments where id = p_id;  -- sim_results go with it (on delete cascade)

  perform set_config('mocktrial.deleting', '', true);
end $$;

revoke execute on function archive_competition(text, boolean), delete_competition(text) from public, anon;
grant execute on function archive_competition(text, boolean), delete_competition(text) to authenticated;
revoke execute on function guard_archive() from public, anon, authenticated;
