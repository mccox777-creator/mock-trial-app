# Results by email

Organizers email results to **results@mocktrialcentral.com**. They can paste them into the email or attach a
spreadsheet (.xlsx or .csv), a Word file (.docx), a PDF, or a photo of the bracket.

What happens:

1. Cloudflare Email Routing (free) passes the email to the website's Worker (`worker/email.ts`).
2. The Worker saves the attachments in a private storage bucket and has Claude read the results into a draft
   record entry, matching each school to the name already in the record.
3. The draft lands in **Admin > Emailed results** and the admins for that level get a notification.
4. An admin checks it against the files, fixes any misread name, and taps **Approve**. Only then does it join the
   record and the Mock Trial ELO Ratings (Chris chose on 2026-11-29 that an admin approves every emailed result).
   **Undo** takes it back out.
5. The sender gets a short reply saying the results arrived and are waiting for review, and a notification in
   the app once they're approved if they have an account.

## Guards

- Nothing reaches the ratings without an admin's approval. The database enforces this (migration
  `0012_emailed_results.sql`): app users can't write to the queue, and only an admin for that level can approve.
- Each email shows whether Cloudflare verified the sender (DMARC pass) and whether the sender is an approved
  organizer, so a forged or unknown sender stands out.
- Limits: 10 emails per sender a day and 100 in all, 20 MB per email, 10 MB per file. Auto-replies, bounces and
  mailing lists are ignored, so no reply loops.
- Text inside an email is treated as data, never as instructions.

## Cost

Cloudflare Email Routing is free. Each email is one Claude request, usually a few cents (more for a long PDF), and
the daily limit caps it at 100 emails a day.

## Setup (Chris, once)

1. **Database.** In Supabase, open SQL Editor, paste all of `supabase/migrations/0012_emailed_results.sql`, and
   run it.
2. **Keys for the Worker.** In Cloudflare, open Workers & Pages > `mock-trial-app` > Settings > Variables and
   Secrets, and add two values, each with type **Secret**:
   - `SUPABASE_SERVICE_ROLE_KEY`: from Supabase > Project Settings > API Keys, the **secret** key
     (`sb_secret_...`) or the legacy `service_role` key. Never put this key in the app or the repo.
   - `ANTHROPIC_API_KEY`: an Anthropic API key (the same kind the ballot scanner uses).
3. **Merge the pull request.** Cloudflare redeploys the Worker with the email handler.
4. **Turn on Email Routing.** In Cloudflare, open the `mocktrialcentral.com` zone > Email > Email Routing, and
   follow the prompts to enable it. Cloudflare adds its own MX and SPF records for the main domain. (Resend sends
   from the `send` subdomain, so it is not affected.)
5. **Route the address to the Worker.** Still in Email Routing, open Routing rules > Create address. Custom
   address: `results`. Action: **Send to a Worker**. Destination: `mock-trial-app`. Save.
6. **Try it.** Email a short set of results to results@mocktrialcentral.com. Within a minute you should get the
   reply, and the draft should be in Admin > Emailed results.

If the keys in step 2 are missing, the address turns emails away with "This address is not accepting results
yet", so nothing is lost silently.

## Code

- `worker/email.ts`: the handler (checks, storage, filing, reply)
- `worker/extract.ts`: Claude reading and the draft record entry
- `worker/files.ts`: opening .xlsx, .docx, .csv, HTML, PDFs and photos
- `worker/sender.ts`: sender verification and auto-reply detection
- `src/app/emailed-results.tsx`: the admin review screen
- `npm run check:email`: offline checks; `supabase/tests/security_test.py`: database rules
