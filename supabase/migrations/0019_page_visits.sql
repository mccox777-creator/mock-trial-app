-- Owner-only visitor stats for app.mocktrialcentral.com and courtroomdrills.com. Run after 0018_simulator.sql.
--
-- How a visit gets here: each page view sends a small note to the website's own worker (POST /api/visit, see
-- worker/visits.ts). The worker adds the country (from Cloudflare) and writes one row with the service key. Nobody
-- else can read or write this table: there are no policies, and anon/authenticated have no grants. The owner reads it
-- only through owner_visit_stats below, which refuses everyone but the owner (admins included), like 0017.
--
-- What is stored, on purpose kept small:
--   site      which website (app.mocktrialcentral.com, courtroomdrills.com, ...)
--   path      the page, without anything after ? or #
--   referrer  only the other website's name (google.com), never the full link
--   country   two-letter code from Cloudflare
--   device    phone / tablet / desktop, guessed from the browser name
--   visitor   a code that changes every day, made from the IP address and browser with a secret only the worker
--             holds. It lets us count people per day without storing the IP address or setting any cookie.
--   user_id   only for people signed in to the app (never for courtroomdrills.com). Cleared if they delete the account.
-- Rows older than 13 months are deleted by the worker.

create table page_visits (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  site text not null check (length(site) between 1 and 100),
  path text not null check (length(path) between 1 and 300),
  referrer text check (length(referrer) <= 200),
  country text check (length(country) <= 2),
  device text check (device in ('phone', 'tablet', 'desktop')),
  visitor text check (length(visitor) <= 64),
  user_id uuid references auth.users (id) on delete set null
);
create index page_visits_at on page_visits (at desc);
create index page_visits_user on page_visits (user_id, at desc) where user_id is not null;

alter table page_visits enable row level security;
revoke all on page_visits from public, anon, authenticated;

-- A readable name for app pages that are just an id.
create function page_visit_label(p_site text, p_path text)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_site like '%mocktrialcentral.com' and p_path ~ '^/tournament/[^/]+$'
      then (select t.name from tournaments t where t.id = substring(p_path from '^/tournament/([^/]+)$'))
    when p_site like '%mocktrialcentral.com' and p_path ~ '^/history/[^/]+$'
      then (select e.name from past_events e where e.id = substring(p_path from '^/history/([^/]+)$'))
    when p_site like '%mocktrialcentral.com' and p_path ~ '^/team/[^/]+$'
      then (select t.name from teams t where t.id = substring(p_path from '^/team/([^/]+)$'))
  end
$$;
revoke execute on function page_visit_label(text, text) from public, anon, authenticated;

-- Everything the owner's Visitors page shows, for the last p_days days, grouped by day in p_tz.
-- p_site: null for every site, or one site name. The owner's own visits are left out.
-- "visits" = different people per day, added up (a signed-in person counts once a day; a guest is their daily code).
create function owner_visit_stats(p_days int default 30, p_tz text default 'America/New_York', p_site text default null)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  since timestamptz;
  out jsonb;
begin
  if not is_owner() then
    raise exception 'Only the site owner can see visitor stats.';
  end if;
  p_days := least(greatest(coalesce(p_days, 30), 1), 400);
  if p_tz is null or not exists (select 1 from pg_timezone_names where name = p_tz) then p_tz := 'America/New_York'; end if;
  since := date_trunc('day', now() at time zone p_tz) at time zone p_tz - make_interval(days => p_days - 1);

  with v as (
    select pv.*, (pv.at at time zone p_tz)::date as day, coalesce(pv.user_id::text, pv.visitor, 'row' || pv.id) as who
      from page_visits pv
     where pv.at >= since
       and (p_site is null or pv.site = p_site)
       and (pv.user_id is null or not exists (select 1 from platform_admins a where a.user_id = pv.user_id and a.role = 'owner'))
  ), today as (
    select * from v where day = (now() at time zone p_tz)::date
  )
  select jsonb_build_object(
    'since', since,
    'sites', (select coalesce(jsonb_agg(s order by s), '[]') from (select distinct site s from page_visits where at >= since) x),
    'totals', jsonb_build_object(
      'views', (select count(*) from v),
      'visits', (select count(*) from (select distinct day, who from v) x),
      'signed_in', (select count(distinct user_id) from v),
      'today_views', (select count(*) from today),
      'today_visits', (select count(distinct who) from today)
    ),
    'by_day', (select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'views', coalesce(n.views, 0), 'visits', coalesce(n.visits, 0)) order by d), '[]')
                 from generate_series((since at time zone p_tz)::date, (now() at time zone p_tz)::date, interval '1 day') d
                 left join (select day, count(*) views, count(distinct who) visits from v group by day) n on n.day = d::date),
    'by_site', (select coalesce(jsonb_agg(jsonb_build_object('site', site, 'views', views, 'visits', visits) order by views desc), '[]')
                  from (select site, count(*) views, count(distinct (day, who)) visits from v group by site) x),
    'pages', (select coalesce(jsonb_agg(jsonb_build_object('site', site, 'path', path, 'label', page_visit_label(site, path), 'views', views, 'visits', visits) order by views desc), '[]')
                from (select site, path, count(*) views, count(distinct (day, who)) visits from v group by site, path order by 3 desc limit 25) x),
    'referrers', (select coalesce(jsonb_agg(jsonb_build_object('referrer', referrer, 'visits', visits) order by visits desc), '[]')
                    from (select referrer, count(distinct (day, who)) visits from v where referrer is not null group by referrer order by 2 desc limit 15) x),
    'countries', (select coalesce(jsonb_agg(jsonb_build_object('country', country, 'visits', visits) order by visits desc), '[]')
                    from (select coalesce(country, '') country, count(distinct (day, who)) visits from v group by 1 order by 2 desc limit 15) x),
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('device', device, 'visits', visits) order by visits desc), '[]')
                  from (select coalesce(device, '') device, count(distinct (day, who)) visits from v group by 1) x),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', coalesce(nullif(p.name, ''), ''), 'email', u.email,
                                                            'views', x.views, 'days', x.days, 'last_seen', x.last_seen) order by x.last_seen desc), '[]')
                 from (select user_id, count(*) views, count(distinct day) days, max(at) last_seen from v where user_id is not null group by user_id order by 4 desc limit 100) x
                 join auth.users u on u.id = x.user_id left join profiles p on p.id = x.user_id),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('at', x.at, 'site', x.site, 'path', x.path, 'label', page_visit_label(x.site, x.path),
                                                            'referrer', x.referrer, 'country', x.country, 'device', x.device,
                                                            'name', case when x.user_id is null then null else coalesce(nullif(p.name, ''), u.email::text) end)
                                         order by x.at desc), '[]')
                 from (select * from v order by at desc limit 100) x
                 left join auth.users u on u.id = x.user_id left join profiles p on p.id = x.user_id)
  ) into out;
  return out;
end $$;

revoke execute on function owner_visit_stats(int, text, text) from public, anon;
grant execute on function owner_visit_stats(int, text, text) to authenticated;
