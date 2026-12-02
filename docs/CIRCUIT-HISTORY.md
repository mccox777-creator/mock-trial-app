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
- `region` is "City, ST" (or the state) where the competition was held. A school's own state comes from
  `src/data/school-states.json` (built from `scripts/circuit-sources/college-states.json`, kept by hand, and from the
  high school state championships each school entered), not from where it competed: colleges travel to other states'
  invitationals, and the national high school championship moves each year.
- One name per school. AMTA writes schools several ways ("University of Maryland, Balt. County", "UMBC"); the name map is
  at the top of `scripts/build-circuit-history.mjs`. Tab summaries list team numbers, not A/B; two teams from one school
  get A, B in team-number order. C and later teams are "3", "4" because the ratings drop a trailing A, B or digit.
- High school: names are kept close to the source. Nevada lists team nicknames; those are mapped to their schools.
  Only school names appear, never students (minors).

## What's in it (built 2026-12-02)

**Collegiate (338 events, 2022-23 to 2025-26):**
- AMTA's own tab summaries (added 2026-12-02): every regional and ORCS site for 2024, 2025 and 2026, and every
  invitational in the 2024-25 and 2025-26 seasons, 333 PDFs in all, downloaded from AMTA's results tables and read on
  Chris's Mac. Raw data in `scripts/circuit-sources/amta-raw/` (JSON plus one text file per PDF).
  - Places are the printed award order: Outstanding Trial Teams (bid earners at regionals and ORCS), then Honorable
    Mention. Tab summaries don't print a full ranking. Where a PDF printed no award list, the top 8 are ordered from its
    results grid by wins, then CS, then OCS, then PD.
  - School names: hosts spell schools many ways, so names are joined by a normalized key, an alias list, and AMTA team
    numbers (two spellings with the same team number in the same season at two or more events are one school).
    Bye-buster teams are dropped.
- AMTA National Championship Tournament 2023, 2024, 2025, 2026: full field from AMTA's division draws, champion and
  runner-up from AMTA's national champions list. 2026's two finalists are matched to their division teams
  (Georgia A, Texas B) because each was its school's only team in its division.
- From before AMTA's tables start: St. Paul ORCS 2023 (top 6).

**High school (97 events, 2022-23 to 2025-26, 34 states and territories):**
- National High School Mock Trial Championship 2023-2026: champion and runner-up (Wikipedia), plus places published by
  teams' own state bars (2025: CPSA 13th of 48; 2026: Duchesne 7th, Normal Community West 16th).
- State championships: Idaho 2023-2025, Iowa 2025-2026 (champion), Tennessee 2025 (top 8), Nevada 2025, Ohio 2026,
  Oklahoma 2026, Virginia/DC 2023-2026 (top 10), Nebraska 2025, California 2023-2025 (top 2), Northern Mariana Islands 2026.
- ISBA High School Mock Trial Invitational (Illinois state championship) 2023-2026 (top 3).
- North Carolina 2024 and 2025: every regional site (winner and runner-up, all NC publishes) and the 12-team State
  Finals (champion and runner-up), read from Wayback Machine copies of ncmocktrial.org (the live site blocks automated
  and remote browsers). Team colors and nicknames are dropped; two teams from one school are A and B in that event.
- Added 2026-12-02 from state bars, courts and school news: North Carolina 2023 state finals, Pennsylvania 2023-2026, New York 2023-2026, Texas 2025-2026, Massachusetts 2023-2025, Maryland 2025-2026,
  Delaware 2024-2026 (2026 top 10), New Jersey 2026, Connecticut 2026, Florida 2023/2025/2026, Georgia 2026, Alabama
  2024-2025 (YMCA, held in the fall), South Carolina 2024-2026, Michigan 2024/2026, Indiana 2024-2025, Wisconsin 2026,
  Minnesota 2023-2024, Colorado 2024-2026, New Mexico 2026, Oregon 2023-2026, Washington 2026, North Dakota 2025,
  Kansas 2024. Many are champion only. Where a source names only the final-round opponent, that school is the runner-up.
  Generic school names carry their city, e.g. "Community High School (Ann Arbor)".
- A high school is ranked after 3 competitions. Most states publish only a champion, so most schools are still
  provisional; every state with results still gets its own chip, and a state with no ranked school opens its
  provisional list.

## Gaps

- AMTA's invitational table has no 2023-24 season (it jumps from January 2023 to October 2024), and regionals and ORCS
  before 2024 weren't pulled. 29 tab summaries parsed only partly (host-made layouts) and 5 are scanned images with no
  text; those events carry a note and are marked `needsReview` where results are missing.
- Event locations: invitationals often print a building rather than a city. Where no city or state could be read, `region`
  is empty and the school's own listing places it.
- NCT division places beyond the winner aren't published in text (the final rankings are images), so the other teams in
  each NCT field are unplaced. 2023 NCT host city wasn't found.
- Some tab summaries' team lists were scrambled in PDF text; only teams whose names were confirmed are listed (these
  events are marked `needsReview`).
- High school: most states don't publish full standings online, and many publish nothing. Searched with nothing found:
  Arizona, Utah, Kentucky, Missouri. Not yet searched: Arkansas, Louisiana, Mississippi, Hawaii, Alaska, Montana, Wyoming, South Dakota, West
  Virginia, Maine, New Hampshire, Vermont or Rhode Island; North Carolina 2026 (ncmocktrial.org blocks
  fetches and the archive has no 2026 copy). The NHSMTC's full final rankings (posted as images) are missing.
- The NHSMTC record before 2023 (champions and runners-up back to 2015) was found but not imported, to match the law
  school record starting in 2023.

## Sources

- AMTA: collegemocktrial.org results tables (Airtable; each row's tab summary PDF), results pages, NCT division draws (`/wp-content/uploads/2026/01/NCT Divisions (2023|2024|2025).pdf`,
  `/wp-content/uploads/2026/07/NCT Divisions (2026).pdf`), national champions list (`/community/awards/national-champs`),
  2026 nationals page (`/nationals/`)
- Tab summaries: coloradocollege.edu/other/mock-trial/past-results, ucmocktrial.com (Cincinnati ORCS 2024)
- news.rhodes.edu, thetech.com (2026 NCT division places; read but not used, since other division places are unknown)
- High school: en.wikipedia.org (NHSMTC, ISBA Invitational), ilf.idaho.gov and isb.idaho.gov, tba.org, nvbar.org,
  courtnewsohio.gov, govlre.org, nebarfnd.org, teachdemocracy.org, iowabar.org, okbar.org, islapublic.org, isba.org,
  nebraskajudicial.gov
