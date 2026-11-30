# Before hosting a competition

Four things only the site owner can do, then one full dry run. Allow about an hour.

## 1. Run migration 0013 before merging

`supabase/migrations/0013_hosting.sql` adds elimination rounds, byes, deleting or changing posted rounds,
the day-of notices, and team members. Paste it into the Supabase SQL editor and run it **before** merging the
pull request: the website updates on merge, and it saves the new fields straight away.

Check it worked:

```sql
select column_name from information_schema.columns where table_name = 'tournaments' and column_name in ('elim_teams', 'byes');
-- two rows
```

## 2. Send sign-in codes through Resend

Every judge, coach and student signs in with a code sent by email. Supabase's built-in sender is only for
testing: it sends a few emails an hour, so a room of judges signing in on the morning would get stuck.

In Supabase: **Authentication > Emails > SMTP Settings**, turn on custom SMTP:

| Setting | Value |
| --- | --- |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | a Resend API key (Resend > API Keys > Create, "Sending access") |
| Sender email | `no-reply@mocktrialcentral.com` (the domain is already verified in Resend) |
| Sender name | `Mock Trial Central` |

Then **Authentication > Rate Limits**: raise "Rate limit for sending emails" to at least 100 per hour.

The app asks people to type the code, so the **Magic Link** email template must show it. Make sure the
template includes `{{ .Token }}`, for example: `Your Mock Trial Central code is {{ .Token }}. It expires in 1 hour.`

## 3. Check the two server functions

**Edge Functions** in Supabase should list both of these as deployed:

- `send-notifications` delivers phone alerts and emails. It needs the secrets `RESEND_API_KEY`, `EMAIL_FROM`
  (for example `Mock Trial Central <notices@mocktrialcentral.com>`) and `NOTIFY_CRON_SECRET`, and a schedule.
  Check the schedule in the SQL editor: `select jobname, schedule from cron.job;` should show `send-notifications`
  every minute. If not, the setup is at the top of `supabase/functions/send-notifications/index.ts`.
  Its cron call signs in with `NOTIFY_CRON_SECRET`, not a user token, so turn **off** "Enforce JWT verification"
  in the function's settings (or deploy with `supabase functions deploy send-notifications --no-verify-jwt`).
- `read-ballot` reads photographed paper ballots. It needs the secret `ANTHROPIC_API_KEY`. Without it, paper
  ballots can still be typed in by hand.

## 4. Phones

These changes are app code only, so phones pick them up as an over-the-air update after merge when the
`EXPO_TOKEN` repository secret is set (`.github/workflows/iphone-update.yml`). Otherwise they ship in the next
`npm run ios:build`.

## 5. Dry run on the live site

Use a few email aliases (`you+coach1@gmail.com` and so on) so every role is a separate account.

1. As the organizer, create "Test run (ignore)" with 2 prelim rounds, a final, and 2 ballots per trial.
   Publish it. Followers of the circuit get a "new competition" notice, so do this before you announce real events.
2. As two coaches, register a team each. Check the organizer got a "New team" notice, confirm both, and check each
   coach got "confirmed". On one team, add a student by email from the team page (Me > your team).
3. As two judges, volunteer. Confirm them, and check they got "You're confirmed".
4. Pair Round 1. Each judge should get "You're judging: Round 1, Courtroom A". Open **Change** on the round, rename
   a courtroom and change the time. The teams and judges should get a "Changed" notice.
5. As each judge, open the trial from Me and submit a ballot. Try closing the app halfway: the scores should still be
   there when you come back.
6. Pair Round 2, score it, then pair the final. Enter one ballot for each side so it splits, and choose who advances.
7. Publish results, check the standings and final places, and return ballots. The student should see their team's
   ballots.
8. Turn on airplane mode on a phone and open the app: it should show the last data with an "Offline" notice.
9. Finally, take the test competition down (the "Site admin" card at the bottom of its page) so it never reaches the ELO ratings.
   Competitions can't be deleted; a taken-down one is hidden from everyone and left out of the ratings.
