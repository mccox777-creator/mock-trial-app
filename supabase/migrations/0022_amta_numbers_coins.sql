-- AMTA tab room details on a competition:
--   team_numbers: AMTA team numbers by team id ({"team-id": 1234}); 1985 marks the Bye-Buster team.
--   coin_flips: the coin flips the tab room entered: "tiebreak" (once, before Round 1 ballots come back) and a side
--               flip per round ("3"). Values are 'heads' or 'tails'.
-- Both are public with the competition (they appear on the tab summary) and only its organizers can change them,
-- like every other tournament column.
alter table tournaments
  add column team_numbers jsonb not null default '{}'::jsonb
    check (jsonb_typeof(team_numbers) = 'object' and pg_column_size(team_numbers) <= 8000),
  add column coin_flips jsonb not null default '{}'::jsonb
    check (jsonb_typeof(coin_flips) = 'object' and pg_column_size(coin_flips) <= 1000);

-- Values must be whole team numbers and coin faces.
create or replace function check_amta_details() returns trigger language plpgsql as $$
declare k text; v jsonb;
begin
  for k, v in select * from jsonb_each(new.team_numbers) loop
    if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric <> floor((v #>> '{}')::numeric) or (v #>> '{}')::numeric not between 1 and 9999 then
      raise exception 'Team numbers are whole numbers from 1 to 9999.';
    end if;
  end loop;
  if (select count(*) from jsonb_each(new.team_numbers)) <> (select count(distinct value) from jsonb_each(new.team_numbers)) then
    raise exception 'Two teams have the same number.';
  end if;
  for k, v in select * from jsonb_each(new.coin_flips) loop
    if (k <> 'tiebreak' and k !~ '^[0-9]{1,2}$') or v not in ('"heads"'::jsonb, '"tails"'::jsonb) then
      raise exception 'Coin flips are heads or tails, for the tiebreak or a round number.';
    end if;
  end loop;
  return new;
end $$;
create trigger check_amta_details before insert or update of team_numbers, coin_flips on tournaments
  for each row execute function check_amta_details();
