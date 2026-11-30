-- Results by email. Run after 0011_admin_levels.sql. It doesn't overlap 0013-0016, so it can also run after them.
--
-- Organizers email results to results@mocktrialcentral.com. Cloudflare hands each email to the website's Worker
-- (worker/email.ts), which reads the results (text, spreadsheets, PDFs, photos) and files them here as a draft.
-- Chris chose (2026-11-29): an admin approves EVERY emailed result before it counts. Nothing here touches the
-- ratings until an admin for that level taps Approve, which copies the draft into past_events (the record the
-- Mock Trial ELO Ratings are computed from). An admin can undo an approval later.
--
-- Only the Worker writes new rows, with the service role key. App users can't insert, and only admins can read.

create table emailed_results (
  id bigint generated always as identity primary key,
  received_at timestamptz not null default now(),
  level level not null default 'law_school',
  -- Who sent it: the From address, whether Cloudflare's check (DMARC) proved it really came from that address,
  -- and the account that signs in with that email, if any.
  from_address text not null check (length(from_address) between 3 and 320),
  from_name text check (length(from_name) <= 200),
  from_verified boolean not null default false,
  sender_user_id uuid references auth.users on delete set null,
  sender_is_organizer boolean not null default false,
  subject text check (length(subject) <= 500),
  body_excerpt text check (length(body_excerpt) <= 20000),
  -- Each file as sent: { name, type, size, path } (path in the private emailed-results storage bucket).
  files jsonb not null default '[]' check (jsonb_typeof(files) = 'array'),
  -- What the Worker read, shaped like a past_events row (camelCase, as the app uses it).
  draft jsonb check (draft is null or jsonb_typeof(draft) = 'object'),
  -- Team names in the draft that don't match a school already in the record (a typo, or a school's first event).
  unmatched text[] not null default '{}',
  -- Anything the reader was unsure about, for the admin.
  reader_notes text check (length(reader_notes) <= 4000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'unreadable', 'withdrawn')),
  admin_note text check (length(admin_note) <= 1000),
  decided_by uuid references auth.users on delete set null,
  decided_at timestamptz,
  past_event_id text
);
create index emailed_results_status on emailed_results (level, status, received_at desc);
create index emailed_results_sender on emailed_results (lower(from_address), received_at desc);

alter table emailed_results enable row level security;
create policy "admins read emailed results" on emailed_results for select using (is_admin_for(level));
-- Every change goes through the functions below.
revoke insert, update, delete, truncate on emailed_results from anon, authenticated;
create trigger log_emailed_results after insert or update or delete on emailed_results for each row execute function log_change();

-- Where an approved email went in the record, so the app can show "from an emailed result".
alter table past_events add column if not exists emailed_result_id bigint references emailed_results on delete set null;

-- The original files, private. Admins open them to check the draft against what was sent.
insert into storage.buckets (id, name, public, file_size_limit) values ('emailed-results', 'emailed-results', false, 26214400)
  on conflict (id) do nothing;
create policy "admins open emailed files" on storage.objects for select using (bucket_id = 'emailed-results' and is_admin());

-- ---------- Filed by the Worker ----------

-- Called by the Worker with the service role key (no app user can run it). Matches the sender to an account,
-- files the draft as pending, and tells that level's admins. Returns the new row's id.
create function receive_emailed_result(p jsonb) returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare
  sender uuid;
  lvl level;
  new_id bigint;
  st text;
begin
  select u.id into sender from auth.users u where lower(u.email) = lower(trim(p->>'fromAddress')) limit 1;
  -- The sender's own circuit when they have an account, otherwise the one the Worker picked (law school).
  lvl := coalesce((select level from profiles where id = sender), nullif(p->>'level', '')::level, 'law_school');
  st := case when p->'draft' is null or jsonb_typeof(p->'draft') <> 'object' then 'unreadable' else 'pending' end;
  insert into emailed_results (level, from_address, from_name, from_verified, sender_user_id, sender_is_organizer, subject,
                               body_excerpt, files, draft, unmatched, reader_notes, status)
  values (lvl, left(trim(p->>'fromAddress'), 320), left(p->>'fromName', 200), coalesce((p->>'fromVerified')::boolean, false),
          sender, sender is not null and is_verified_organizer_for(sender, lvl), left(p->>'subject', 500),
          left(p->>'bodyExcerpt', 20000), coalesce(p->'files', '[]'), case when st = 'pending' then p->'draft' end,
          coalesce((select array_agg(left(x, 200)) from jsonb_array_elements_text(coalesce(p->'unmatched', '[]')) x), '{}'),
          left(p->>'readerNotes', 4000), st)
  returning id into new_id;
  insert into notifications (user_id, kind, title, body, link)
  select a, 'admin',
         case when st = 'pending' then 'Emailed results to review: ' || left(coalesce(p->'draft'->>'name', p->>'subject', 'competition'), 100)
              else 'Emailed results could not be read' end,
         left('From ' || (p->>'fromAddress') || case when sender is null then ' (no account)' else '' end, 500), '/emailed-results'
    from admins_for(lvl) a;
  return new_id;
end $$;

-- How many emails this sender (and everyone) sent in the last day, so the Worker can stop floods before paying to
-- read them.
create function emailed_results_today(p_from text) returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'sender', (select count(*) from emailed_results where lower(from_address) = lower(trim(p_from)) and received_at > now() - interval '1 day'),
    'all', (select count(*) from emailed_results where received_at > now() - interval '1 day'));
$$;

-- School names already in the database record for a level (the Worker adds the ones shipped with the app).
create function known_schools(lvl level) returns setof text language sql stable security definer set search_path = public, pg_temp as $$
  select distinct r->>'school' from past_events e, jsonb_array_elements(e.results) r where e.level = lvl and r->>'school' is not null;
$$;

revoke execute on function receive_emailed_result(jsonb), emailed_results_today(text), known_schools(level) from public, anon, authenticated;
grant execute on function receive_emailed_result(jsonb), emailed_results_today(text), known_schools(level) to service_role;

-- ---------- Admin decisions ----------

-- Approve: the (possibly corrected) draft becomes a row of the record, and the ratings include it from then on.
-- p_event is a past_events row in camelCase, as the app holds it. p_replace lets an approval correct an event already
-- in the database with the same id; otherwise a clash is refused so nothing is overwritten by accident.
create function approve_emailed_result(p_id bigint, p_event jsonb, p_replace boolean default false) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r emailed_results;
  eid text;
  res jsonb;
  parts jsonb;
begin
  select * into r from emailed_results where id = p_id for update;
  if r.id is null or not is_admin_for(r.level) then
    raise exception 'Only an admin for this level can approve these results.';
  end if;
  if r.status = 'approved' then
    raise exception 'These results were already approved.';
  elsif r.status = 'unreadable' then
    raise exception 'No results could be read from this email. Ask the sender to send them again.';
  end if;
  eid := p_event->>'id';
  if eid is null or eid !~ '^[a-z0-9-]{3,120}$' then
    raise exception 'The competition needs a name, season and term.';
  end if;
  -- Only the fields the record uses, each in its allowed form (the table checks lengths and formats too).
  res := coalesce((select jsonb_agg(jsonb_build_object(
            'school', left(x->>'school', 200), 'team', left(coalesce(x->>'team', x->>'school'), 200),
            'finish', x->>'finish', 'place', case when jsonb_typeof(x->'place') = 'number' then (x->>'place')::int end))
          from jsonb_array_elements(coalesce(p_event->'results', '[]')) x
          where coalesce(x->>'school', '') <> ''), '[]');
  if exists (select 1 from jsonb_array_elements(res) x where x->>'finish' not in
             ('winner', 'finalist', 'advanced', 'semifinalist', 'quarterfinalist', 'octofinalist', 'place')) then
    raise exception 'Each result needs a finish (winner, finalist, semifinalist ...).';
  end if;
  parts := coalesce((select jsonb_agg(left(x, 200)) from jsonb_array_elements_text(coalesce(p_event->'participants', '[]')) x where x <> ''), '[]');
  if jsonb_array_length(res) = 0 then
    raise exception 'There are no results to add.';
  end if;
  if exists (select 1 from past_events where id = eid) and not p_replace then
    raise exception 'A competition with this name, season and term is already in the record. Choose Replace to correct it.';
  end if;
  insert into past_events (id, level, season, term, name, host, region, dates, team_count, school_count, results, participants,
                           needs_review, ord, emailed_result_id)
  values (eid, r.level, p_event->>'season', p_event->>'term', left(p_event->>'name', 300), nullif(left(p_event->>'host', 200), ''),
          nullif(left(p_event->>'region', 200), ''), nullif(left(p_event->>'dates', 100), ''),
          greatest(jsonb_array_length(parts), (select count(distinct x->>'team') from jsonb_array_elements(res) x))::int,
          (select count(distinct s) from (select x->>'school' s from jsonb_array_elements(res) x
             union select regexp_replace(t, '\s+(\d|I{1,3}|[AB])$', '') from jsonb_array_elements_text(parts) t) q)::int,
          res, parts, false, coalesce((p_event->>'ord')::int, 99999999), r.id)
  on conflict (id) do update set level = excluded.level, season = excluded.season, term = excluded.term, name = excluded.name,
    host = excluded.host, region = excluded.region, dates = excluded.dates, team_count = excluded.team_count,
    school_count = excluded.school_count, results = excluded.results, participants = excluded.participants,
    needs_review = false, ord = excluded.ord, emailed_result_id = excluded.emailed_result_id;
  update emailed_results set status = 'approved', draft = p_event, past_event_id = eid, decided_by = auth.uid(), decided_at = now()
   where id = p_id;
  if r.sender_user_id is not null then
    insert into notifications (user_id, kind, title, body, link)
    values (r.sender_user_id, 'results', 'Your emailed results were added: ' || left(p_event->>'name', 100),
            'They now count toward the Mock Trial ELO Ratings.', '/history/' || eid);
  end if;
  return eid;
end $$;

-- Turn down: nothing reaches the record.
create function reject_emailed_result(p_id bigint, p_note text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare r emailed_results;
begin
  select * into r from emailed_results where id = p_id for update;
  if r.id is null or not is_admin_for(r.level) then
    raise exception 'Only an admin for this level can turn these results down.';
  end if;
  if r.status = 'approved' then
    raise exception 'These results were approved. Use Undo to take them out of the record.';
  end if;
  update emailed_results set status = 'rejected', admin_note = left(p_note, 1000), decided_by = auth.uid(), decided_at = now()
   where id = p_id;
end $$;

-- Undo an approval: the event leaves the record (and the ratings) again; the email stays here to approve later.
create function undo_emailed_result(p_id bigint) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare r emailed_results;
begin
  select * into r from emailed_results where id = p_id for update;
  if r.id is null or not is_admin_for(r.level) then
    raise exception 'Only an admin for this level can undo this.';
  end if;
  if r.status <> 'approved' then
    raise exception 'These results are not in the record.';
  end if;
  delete from past_events where id = r.past_event_id and emailed_result_id = r.id;
  update emailed_results set status = 'withdrawn', decided_by = auth.uid(), decided_at = now() where id = p_id;
end $$;

revoke execute on function approve_emailed_result(bigint, jsonb, boolean), reject_emailed_result(bigint, text), undo_emailed_result(bigint)
  from public, anon;
