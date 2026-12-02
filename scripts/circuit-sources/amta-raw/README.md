# AMTA tab summaries (raw)

Downloaded 2026-12-02 from the American Mock Trial Association results tables (collegemocktrial.org/results, which now embeds Airtable views; the old per-season results pages return 404).

Scope: regionals 2024, 2025, 2026; ORCS 2024, 2025, 2026; invitationals in the 2024-25 and 2025-26 seasons. AMTA's invitational table has no 2023-24 season entries (it jumps from Jan 2023 to Oct 2024).

- `amta-tab-summaries.json`: one object per PDF. `ranked` is only the Outstanding Trial Teams list (and Honorable Mention from `honorable_mention_from`) in printed order; tab summaries do not print a full ranking. `team_records` holds every team's printed record, CS, OCS and PD from the results grid. `note` explains anything missing or unclear.
- `source` URLs are Airtable signed links that expire a few hours after download.
- `txt/`: text extracted with pypdf (layout mode), one file per PDF, named kind-seasonEndYear-index-slug.
