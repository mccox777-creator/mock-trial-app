# College and high school circuit history

The collegiate and high school records ship with the app the same way the law school record does:

- `src/data/history-collegiate.json` and `src/data/history-high-school.json` (same `PastEvent` shape as `history-law-school.json`)
- built from the hand-collected results in `scripts/circuit-sources/` by `npm run history:build`
- loaded per level by `bundledHistory` in `src/lib/backend.ts` (app) and `shippedHistory` in `src/data/history.ts` (Worker)

To add or fix a result, edit the JSON in `scripts/circuit-sources/` and run `npm run history:build`. Each source entry keeps
its `source` URL and, where something was inferred or partial, a `note` (those events are marked `needsReview`).

## Rules applied

- Placement-only results: the listed order counts as finishing order (1st beats 2nd beats 3rd), no tie marking, even
  where a tab summary shows teams level on wins (Chris, 2026-11-30).
- Only published places are recorded. Everyone else in a published field is a participant with no place.
- `region` is "City, ST" (or the state) so the ratings can group schools by state.
- One name per school. AMTA writes schools several ways ("University of Maryland, Balt. County", "UMBC"); the name map is
  at the top of `scripts/build-circuit-history.mjs`. Tab summaries list team numbers, not A/B; two teams from one school
  get A, B in team-number order. C and later teams are "3", "4" because the ratings drop a trailing A, B or digit.
- High school: names are kept close to the source. Nevada lists team nicknames; those are mapped to their schools.
  Only school names appear, never students (minors).

## What's in it (built 2026-12-02)

**Collegiate (15 events, 2022-23 to 2025-26):**
- AMTA National Championship Tournament 2023, 2024, 2025, 2026: full field from AMTA's division draws, champion and
  runner-up from AMTA's national champions list. 2026's two finalists are matched to their division teams
  (Georgia A, Texas B) because each was its school's only team in its division.
- AMTA Opening Round Championship Series: St. Paul 2023 and 2025, Geneva 2024, Cincinnati 2024 (top 6 each).
- AMTA Regional: Colorado Springs 2025 (top 6).
- Invitationals: Cardinal Rumble 2024 and 2025, Cornshucker 2024 and 2025, MockFrog 2024, Denver Duels 2025 (top 3-5).

**High school (26 events, 2022-23 to 2025-26):**
- National High School Mock Trial Championship 2023-2026: champion and runner-up (Wikipedia), plus places published by
  teams' own state bars (2025: CPSA 13th of 48; 2026: Duchesne 7th, Normal Community West 16th).
- State championships: Idaho 2023-2025, Iowa 2025-2026 (champion), Tennessee 2025 (top 8), Nevada 2025, Ohio 2026,
  Oklahoma 2026, Virginia/DC 2023-2026 (top 10), Nebraska 2025, California 2023-2025 (top 2), Northern Mariana Islands 2026.
- ISBA High School Mock Trial Invitational (Illinois state championship) 2023-2026 (top 3).

## Gaps

- **AMTA regionals, ORCS and invitationals are mostly missing.** AMTA posts every tab summary as a PDF on
  collegemocktrial.org, but that site refused automated downloads, so only PDFs mirrored elsewhere (mostly Colorado
  College's results pages) were read. About 30 regionals and 8 ORCS sites a year, and about 90 invitationals a year, have
  dates and hosts but no results here. Downloading those PDFs from a normal browser and adding them would fill most of
  the college record.
- NCT division places beyond the winner aren't published in text (the final rankings are images), so the other teams in
  each NCT field are unplaced. 2023 NCT host city wasn't found.
- Some tab summaries' team lists were scrambled in PDF text; only teams whose names were confirmed are listed (these
  events are marked `needsReview`).
- High school: most states don't publish full standings online, and many publish nothing. About 40 states and the
  NHSMTC's full final rankings (posted as images) are missing.
- The NHSMTC record before 2023 (champions and runners-up back to 2015) was found but not imported, to match the law
  school record starting in 2023.

## Sources

- AMTA: collegemocktrial.org results pages, NCT division draws (`/wp-content/uploads/2026/01/NCT Divisions (2023|2024|2025).pdf`,
  `/wp-content/uploads/2026/07/NCT Divisions (2026).pdf`), national champions list (`/community/awards/national-champs`),
  2026 nationals page (`/nationals/`)
- Tab summaries: coloradocollege.edu/other/mock-trial/past-results, ucmocktrial.com (Cincinnati ORCS 2024)
- news.rhodes.edu, thetech.com (2026 NCT division places; read but not used, since other division places are unknown)
- High school: en.wikipedia.org (NHSMTC, ISBA Invitational), ilf.idaho.gov and isb.idaho.gov, tba.org, nvbar.org,
  courtnewsohio.gov, govlre.org, nebarfnd.org, teachdemocracy.org, iowabar.org, okbar.org, islapublic.org, isba.org,
  nebraskajudicial.gov
