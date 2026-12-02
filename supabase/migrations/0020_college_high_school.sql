-- Collegiate and high school circuits. Run after 0019_page_visits.sql (it doesn't depend on 0013-0019, so it can run
-- after any of them too). Safe to run twice.
--
-- 1. Class years for every circuit. Rosters asked only law school students for a year (2L, 3L, Other). Collegiate
--    students now give first-year/sophomore/junior/senior ('fr', 'so', 'jr', 'sr', 'other') and high school students
--    their grade ('9'-'12'). The roster screens offer only the right ones for each competition's circuit.
-- 2. sender_level: the circuit of the account that emailed results to results@mocktrialcentral.com, so the Worker reads
--    the email against that circuit's school names. (receive_emailed_result already files it under that circuit.)
-- 3. move_emailed_result: an email from someone without an account is filed under law school. The owner can move a
--    pending or unreadable one to the right circuit before that circuit's admins approve it.

-- 1. Class years
alter table roster_entries drop constraint if exists roster_entries_class_year_check;
alter table roster_entries add constraint roster_entries_class_year_check
  check (class_year in ('2L', '3L', 'fr', 'so', 'jr', 'sr', '9', '10', '11', '12', 'other'));

-- 2. The sender's circuit, or null when they have no account or haven't picked one. Worker (service role) only.
create or replace function sender_level(p_from text) returns level language sql stable security definer set search_path = public, pg_temp as $$
  select p.level from auth.users u join profiles p on p.id = u.id where lower(u.email) = lower(trim(p_from)) limit 1;
$$;
revoke execute on function sender_level(text) from public, anon, authenticated;
grant execute on function sender_level(text) to service_role;

-- 3. Move an emailed result to another circuit (owner only; it crosses circuits, which admins can't).
create or replace function move_emailed_result(p_id bigint, p_level level) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare r emailed_results;
begin
  if not is_owner() then
    raise exception 'Only the site owner can move results to another circuit.';
  end if;
  select * into r from emailed_results where id = p_id for update;
  if r.id is null then
    raise exception 'Those results are gone.';
  end if;
  if r.status not in ('pending', 'unreadable') then
    raise exception 'Only results still waiting for a decision can move. Undo the approval first.';
  end if;
  update emailed_results
     set level = p_level,
         draft = case when jsonb_typeof(draft) = 'object' then jsonb_set(draft, '{level}', to_jsonb(p_level::text)) else draft end
   where id = p_id;
end;
$$;
revoke execute on function move_emailed_result(bigint, level) from public, anon;
grant execute on function move_emailed_result(bigint, level) to authenticated;
