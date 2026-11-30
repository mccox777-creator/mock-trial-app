-- Competitions created by an admin (or the owner) were saved as "waiting for review", because guard_listing let
-- admins through without setting approved, and the column defaults to false. An admin's own competition is now
-- approved as soon as it is created. Everything else is unchanged from 0011.
create or replace function guard_listing() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_app_user() then
    return new;
  end if;
  if is_admin_for(new.level) then
    if tg_op = 'INSERT' then new.approved := true; end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.hidden := false;
    new.approved := is_verified_organizer_for(auth.uid(), new.level);
  else
    new.hidden := old.hidden;
    new.approved := old.approved or (not old.hidden and is_verified_organizer_for(auth.uid(), new.level));
  end if;
  return new;
end $$;

-- Competitions an admin already created and that still wait for review.
update tournaments t set approved = true
 where not t.approved and not t.hidden
   and exists (select 1 from platform_admins a where a.user_id = any(t.director_ids) and (a.role = 'owner' or a.level = t.level));
