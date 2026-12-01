-- Simulator rounds (Trial Reps, practice.courtroomdrills.com) run inside a competition's page.
-- A competition is linked to a simulator competition by its code. Competitors press Start, the worker
-- (worker/sim.ts) signs them into the simulator, and the simulator sends each round's scores back to
-- /api/sim/results, which stores them here. Competitors never see these scores; organizers do.

alter table tournaments add column if not exists sim_code text;

-- Only the site owner links a competition to a simulator competition: the simulator competition is paid
-- for by whoever set it up there, so an organizer cannot point theirs at somebody else's.
create or replace function guard_sim_code() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_app_user() or is_owner() then
    new.sim_code := nullif(upper(trim(coalesce(new.sim_code, ''))), '');
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.sim_code := null;
  else
    new.sim_code := old.sim_code;
  end if;
  return new;
end $$;
drop trigger if exists guard_sim_code on tournaments;
create trigger guard_sim_code before insert or update on tournaments for each row execute function guard_sim_code();

-- Who may start a round: the competition's organizers, and members of a team confirmed in it.
-- Returns the simulator code and the person's display name, or nothing.
create or replace function sim_launch_info(t_id text)
returns table (code text, name text) language sql stable security definer set search_path = public, pg_temp as $$
  select t.sim_code, coalesce(nullif(p.name, ''), '')
  from tournaments t
  left join profiles p on p.id = auth.uid()
  where t.id = t_id and t.sim_code is not null and auth.uid() is not null
    and (is_director(t.id) or exists (
      select 1 from registrations r join team_members tm on tm.team_id = r.team_id
      where r.tournament_id = t.id and r.status = 'approved' and tm.user_id = auth.uid()));
$$;
grant execute on function sim_launch_info(text) to authenticated;

create table if not exists sim_results (
  session text primary key,                       -- the simulator's session id; a resend replaces the row
  tournament_id text not null references tournaments on delete cascade,
  user_id uuid references auth.users on delete set null,
  competition_code text not null,
  status text,
  score numeric,                                  -- 1 to 7, 1 best; null until graded
  graded int not null default 0,
  parts jsonb not null default '[]',
  plan text,
  started_at text,
  ended_at text,
  received_at timestamptz not null default now()
);
create index if not exists sim_results_tournament on sim_results (tournament_id);
alter table sim_results enable row level security;
-- Organizers and the owner read them. Only the worker (service role) writes them.
create policy "organizers read simulator results" on sim_results for select
  using (is_director(tournament_id) or is_owner());

-- For the organizers' table: each round with the competitor's name, email and confirmed team.
create or replace function sim_results_for(t_id text)
returns table (session text, tournament_id text, user_id uuid, who text, email text, team text, competition_code text,
               status text, score numeric, graded int, parts jsonb, plan text, started_at text, ended_at text,
               received_at timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select s.session, s.tournament_id, s.user_id, coalesce(nullif(p.name, ''), u.email::text, 'Competitor'), u.email::text,
         (select string_agg(tm2.name, ', ') from (
            select distinct te.name from team_members tm join registrations r on r.team_id = tm.team_id
            join teams te on te.id = tm.team_id
            where tm.user_id = s.user_id and r.tournament_id = s.tournament_id and r.status = 'approved') tm2),
         s.competition_code, s.status, s.score, s.graded, s.parts, s.plan, s.started_at, s.ended_at, s.received_at
  from sim_results s
  left join profiles p on p.id = s.user_id
  left join auth.users u on u.id = s.user_id
  where s.tournament_id = t_id and (is_director(t_id) or is_owner())
  order by s.received_at desc;
$$;
grant execute on function sim_results_for(text) to authenticated;
