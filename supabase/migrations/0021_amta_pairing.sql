-- AMTA Tab Manual pairing: a fourth power-match style. With it, the app pairs Round 1 at random, switches sides and
-- pairs the Needs-Plaintiff stack against the Needs-Defense stack in Rounds 2 and 4, snakes Round 3 with a coin flip for
-- sides, and ranks by ballots, combined strength (opponents' ballots) and point differential.
alter table tournaments drop constraint if exists tournaments_power_style_check;
alter table tournaments
  add constraint tournaments_power_style_check check (power_style in ('high_high', 'high_low', 'slide', 'amta'));
