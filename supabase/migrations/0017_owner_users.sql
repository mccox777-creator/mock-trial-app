-- Owner-only list of everyone who has made an account. Run after 0016_dry_run_fixes.sql.
--
-- Only the owner (platform_admins.role = 'owner', from 0010) can call this. Admins, organizers and everyone else get
-- an error, and signed-out visitors can't call it at all. Same rule as 0002: the database enforces it, so the app's
-- Owner page is only a view onto this. Nothing here changes data, and nothing here skips sign-in.
--
-- Roles are worked out from what each person does in the app:
--   owner / admin (platform_admins), organizer (approved organizer request), coach / competitor (team_members),
--   judge (volunteered for a competition, or ticked "willing to judge").
-- School is the school on their organizer request, else the program of the first team they belong to.

create function owner_list_users()
returns table (
  user_id uuid, name text, email text, level text, school text, roles text[],
  signed_up_at timestamptz, last_sign_in_at timestamptz, email_confirmed boolean
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not is_owner() then
    raise exception 'Only the site owner can see the list of accounts.';
  end if;
  return query
    select u.id,
           coalesce(nullif(p.name, ''), ''),
           u.email::text,
           p.level::text,
           coalesce(
             (select r.school from organizer_requests r where r.user_id = u.id),
             (select pr.name from team_members tm join teams t on t.id = tm.team_id join programs pr on pr.id = t.program_id
               where tm.user_id = u.id order by tm.added_at limit 1),
             ''),
           array_remove(array[
             (select a.role from platform_admins a where a.user_id = u.id),
             case when exists (select 1 from organizer_requests r where r.user_id = u.id and r.status = 'approved') then 'organizer' end,
             case when exists (select 1 from team_members tm where tm.user_id = u.id and tm.role = 'coach') then 'coach' end,
             case when exists (select 1 from team_members tm where tm.user_id = u.id and tm.role = 'competitor') then 'competitor' end,
             case when exists (select 1 from judge_signups j where j.user_id = u.id)
                    or exists (select 1 from notification_prefs n where n.user_id = u.id and n.willing_to_judge) then 'judge' end
           ], null),
           u.created_at,
           u.last_sign_in_at,
           u.email_confirmed_at is not null
      from auth.users u left join profiles p on p.id = u.id
     order by u.created_at desc;
end $$;

revoke execute on function owner_list_users() from public, anon;
grant execute on function owner_list_users() to authenticated;
