// Builds the collegiate and high school circuit records from the hand-collected public results in scripts/circuit-sources/.
//   node scripts/build-circuit-history.mjs
// Writes src/data/history-collegiate.json and src/data/history-high-school.json (same PastEvent shape as the law school
// record). Sources and known gaps: docs/CIRCUIT-HISTORY.md.
//
// Chris's rules for placement-only results (2026-11-30): the listed order counts as finishing order (1st beats 2nd ...),
// with no tie marking, even where a source shows teams level on wins.
import { readFileSync, writeFileSync } from 'node:fs';

const here = (p) => new URL(p, import.meta.url);
const read = (p) => JSON.parse(readFileSync(here(p), 'utf8'));

// ---------- School names ----------

// AMTA writes the same school several ways ("University of Maryland, Balt. County", "UMBC"). One name per school.
const COLLEGE_NAMES = {
  'UMBC': 'UMBC', 'University of Maryland, Balt. County': 'UMBC', 'University of Maryland, Baltimore County': 'UMBC',
  'UC, Berkeley': 'UC Berkeley', 'University of California, Berkeley': 'UC Berkeley',
  'University of California, Irvine': 'UC Irvine', 'University of California, Santa Barbara': 'UC Santa Barbara',
  'UC San Diego': 'UC San Diego', 'UCLA': 'UCLA', 'University of California, Los Angeles': 'UCLA',
  'University of Texas, Dallas': 'UT Dallas', 'University of Texas, San Antonio': 'UT San Antonio',
  'University of Texas, Rio Grande Valley': 'UT Rio Grande Valley', 'University of Texas, El Paso': 'UT El Paso',
  'University of Texas, Arlington': 'UT Arlington', 'University of Texas': 'Texas', 'Texas': 'Texas',
  'University of Tennessee, Chattanooga': 'UT Chattanooga',
  'Penn State University': 'Penn State', 'Pennsylvania State University': 'Penn State', 'University of Pennsylvania': 'Penn',
  'Fordham University, Lincoln Center': 'Fordham Lincoln Center', 'Fordham, Lincoln Center': 'Fordham Lincoln Center',
  'Fordham at Lincoln Center': 'Fordham Lincoln Center', 'Fordham University, Rose Hill': 'Fordham Rose Hill',
  'Washington University in St. Louis': 'WashU', 'Washington University St. Louis': 'WashU', 'Washington University': 'WashU',
  'Miami University': 'Miami (OH)', 'Miami': 'Miami (OH)',
  'Boston University': 'Boston University', 'Boston Univ.': 'Boston University',
  'CWRU': 'Case Western Reserve', 'Case Western Reserve University': 'Case Western Reserve',
  'Loyola': 'Loyola Chicago', 'Loyola University Chicago': 'Loyola Chicago', 'Loyola University-Chicago': 'Loyola Chicago',
  'Cal Poly, SLO': 'Cal Poly SLO', 'U. S. Air Force Academy': 'Air Force', 'U.S. Air Force Academy': 'Air Force',
  'UNC-Chapel Hill': 'North Carolina', 'University of North Carolina': 'North Carolina',
  'Catholic University': 'Catholic University', 'The Catholic University of America': 'Catholic University',
  'SUNY, University at Buffalo': 'Buffalo', 'University of Minnesota, Twin Cities': 'Minnesota',
  'University of Illinois, Urbana-Champaign': 'Illinois', 'Indiana University Bloomington': 'Indiana',
  'University of Colorado, Colorado Springs': 'UCCS', 'University of Colorado, Boulder': 'Colorado',
  'Metropolitan State University of Denver': 'MSU Denver', 'New York University': 'NYU', 'NYU': 'NYU', 'MIT': 'MIT',
  'University of Southern California': 'USC', 'Georgia Tech': 'Georgia Tech', 'UMass Lowell': 'UMass Lowell',
  'College of William & Mary': 'William & Mary', 'Oregon': 'Oregon', 'La Salle': 'La Salle',
  'Texas Christian University': 'TCU', 'Northern Arizona University': 'Northern Arizona',
};

function collegeName(raw) {
  if (COLLEGE_NAMES[raw]) return COLLEGE_NAMES[raw];
  let s = raw.replace(/^University of /, '').replace(/ University$/, '');
  return s;
}

// High school names are kept close to the source, with nicknames and short forms joined to one name per school.
const HS_NAMES = {
  'Ambrose': 'The Ambrose School', 'The Ambrose School': 'The Ambrose School', 'Logos': 'Logos School',
  'Logos School': 'Logos School', 'Mountain Home': 'Mountain Home High School', 'Victory Charter': 'Victory Charter School',
  'Boise High': 'Boise High School', 'Timberline': 'Timberline High School', 'Lewiston': 'Lewiston High School',
  'Thunder Ridge': 'Thunder Ridge High School', 'Greenleaf': 'Greenleaf Friends Academy',
  'Liberty Charter School': 'Liberty Charter School', 'Renaissance High School': 'Renaissance High School',
  'McKenna Charter School': 'Richard McKenna Charter High School',
  'West Tech Sharks': 'West Career & Technical Academy', 'A Tech Mock-O-Bell': 'Advanced Technologies Academy',
  'Bishop Gorman Legal Eagles': 'Bishop Gorman High School 1', 'Bishop Gorman X': 'Bishop Gorman High School 2',
  'Reno High': 'Reno High School', 'Canyon Springs Mockasaurus': 'Canyon Springs High School',
  'Galena Silver': 'Galena High School 1', 'Galena Gold': 'Galena High School 2',
  'Compass Homeschool Enrichment': 'Compass Homeschool Classes', 'McLean High School #1': 'McLean High School',
  'W.T. Woodson High School': 'W.T. Woodson High School',
  'Washington International #3': 'Washington International School #3',
  'Roosevelt High School (Des Moines)': 'Roosevelt High School (Des Moines)',
  'Northview High School': 'Northview High School (GA)',
  'Marion Independent Schools': 'Marion Independent Schools', 'Marion Ind. Schools': 'Marion Independent Schools',
};

// ---------- Team labels ----------

/** Splits "Duke University (#1234)", "Yale University A", "Henrico High School #5", "Robins Mock Trial 2". */
function splitTeam(raw) {
  let m = raw.match(/^(.*?)\s*\(#(\d+)\)$/);
  if (m) return { base: m[1], number: Number(m[2]), label: null };
  m = raw.match(/^(.*?)\s+#(\d+)$/);
  if (m) return { base: m[1], number: null, label: m[2] };
  m = raw.match(/^(.*?)\s+([A-D]|\d)$/);
  if (m) return { base: m[1], number: null, label: m[2] };
  return { base: raw, number: null, label: null };
}

/**
 * Turns one event's raw team names into { raw -> team } with a single school name each. Two unlabelled teams of the same
 * school (AMTA tab summaries list team numbers, not A/B) get A, B in team-number order, which is how AMTA numbers them.
 */
function labelTeams(raws, toSchool) {
  const parts = raws.map((r) => {
    const t = splitTeam(r);
    // A mapped name may itself carry a team number ("Bishop Gorman High School 2").
    const mapped = splitTeam(toSchool(t.base));
    return { raw: r, school: mapped.base, number: t.number, label: t.label ?? mapped.label };
  });
  const bySchool = new Map();
  for (const p of parts) bySchool.set(p.school, [...(bySchool.get(p.school) ?? []), p]);
  const out = new Map();
  for (const [school, list] of bySchool) {
    const distinct = [...new Map(list.map((p) => [p.raw, p])).values()];
    const numbered = distinct.filter((p) => p.number != null).sort((a, b) => a.number - b.number);
    numbered.forEach((p, i) => (p.label = p.label ?? (distinct.length > 1 ? 'ABCDEFGH'[i] : null)));
    // The ratings read a team's school by dropping a trailing A, B or digit ("Baylor B" -> Baylor), so a C team is "3".
    const tag = (l) => (l && /^[C-H]$/.test(l) ? String('ABCDEFGH'.indexOf(l) + 1) : l);
    for (const p of distinct) out.set(p.raw, { school, team: p.label ? `${school} ${tag(p.label)}` : school });
  }
  return out;
}

// ---------- Events ----------

const slug = (s) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const SPRING_MONTHS = /January|February|March|April|May|June|July/;

function termOf(year, dates, term) {
  const t = term ?? (dates && !SPRING_MONTHS.test(dates) && /August|September|October|November|December/.test(dates) ? 'Fall' : 'Spring');
  return { term: t, season: t === 'Fall' ? `${year}-${String(year + 1).slice(2)}` : `${year - 1}-${String(year).slice(2)}` };
}

function finishOf(place) {
  return place === 1 ? 'winner' : place === 2 ? 'finalist' : 'place';
}

function makeEvent(level, src, toSchool) {
  const { term, season } = termOf(src.year, src.dates, src.term);
  const standings = src.standings ?? [];
  const raws = [...new Set([...standings.filter(Boolean), ...(src.participants ?? [])])];
  const teams = labelTeams(raws, toSchool);
  const results = [];
  standings.forEach((raw, i) => {
    if (!raw) return;
    const t = teams.get(raw);
    results.push({ school: t.school, team: t.team, finish: finishOf(i + 1), place: i + 1 });
  });
  const participants = [...new Set(raws.map((r) => teams.get(r).team))].sort((a, b) => a.localeCompare(b));
  const title = src.site && !src.name.includes(src.site.split(',')[0]) ? `${src.name} - ${src.site.split(',')[0]}` : src.name;
  return {
    id: `${season}-${term.toLowerCase()}-${slug(title)}`,
    level,
    season,
    term,
    name: src.name,
    host: src.host ?? null,
    region: src.city ?? src.state ?? null,
    dates: src.dates ? src.dates.replace(/,? \d{4}$/, '') : null,
    teamCount: src.teamCount ?? (participants.length || null),
    schoolCount: new Set(raws.map((r) => teams.get(r).school)).size || null,
    results,
    participants,
    needsReview: Boolean(src.note),
    // kept for docs only; stripped below
    _site: src.site ?? null,
    _year: src.year,
  };
}

/** Terms newest first, competitions within a term oldest first (the law school record's order). */
function order(events) {
  const monthIndex = (d) => {
    const m = (d ?? '').match(/January|February|March|April|May|June|July|August|September|October|November|December/);
    return m ? ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].indexOf(m[0]) : 6;
  };
  const termKey = (e) => e._year * 2 + (e.term === 'Fall' ? 1 : 0);
  const sorted = [...events].sort((a, b) => termKey(b) - termKey(a) || monthIndex(a.dates) - monthIndex(b.dates) || a.name.localeCompare(b.name));
  return sorted.map((e, ord) => {
    const { _site, _year, ...rest } = e;
    return { ...rest, ord };
  });
}

function uniqueIds(events) {
  const seen = new Map();
  for (const e of events) {
    const n = seen.get(e.id) ?? 0;
    seen.set(e.id, n + 1);
    if (n) e.id = `${e.id}-${n + 1}`;
  }
  return events;
}

// ---------- Collegiate ----------

function collegiate() {
  const raw = read('./circuit-sources/collegiate.json');
  const out = [];
  // The NCT runs two divisions whose winners meet in a final: one event per year, champion first, runner-up second,
  // everyone else in the field unplaced (division places beyond the winner aren't published).
  const nct = new Map();
  for (const e of raw) {
    if (!e.name.startsWith('AMTA National Championship')) {
      out.push(makeEvent('collegiate', e, collegeName));
      continue;
    }
    const y = nct.get(e.year) ?? { name: 'AMTA National Championship Tournament', year: e.year, participants: [], standings: [], notes: [] };
    if (e.name === 'AMTA National Championship Final') y.standings = e.standings;
    else {
      y.participants.push(...e.participants);
      y.dates = e.dates;
      y.host = e.host;
      y.city = e.city;
      if (e.note) y.notes.push(e.note);
    }
    nct.set(e.year, y);
  }
  for (const y of nct.values()) {
    // The final's two teams are written exactly as in the division draws, so they match the field.
    const missing = y.standings.filter((s) => !y.participants.includes(s));
    if (missing.length) throw new Error(`NCT ${y.year}: finalists not in the field: ${missing.join(', ')}`);
    out.push(makeEvent('collegiate', { ...y, note: y.notes.join(' ') || null, teamCount: y.participants.length }, collegeName));
  }
  return order(uniqueIds(out));
}

// ---------- High school ----------

function highSchool() {
  const { states, nationals } = read('./circuit-sources/high-school.json');
  const toSchool = (s) => HS_NAMES[s] ?? s;
  const out = states.map((e) => makeEvent('high_school', e, toSchool));
  for (const y of nationals.years) {
    // Only some places are published: champion, runner-up, and a few teams' own announcements.
    const standings = [];
    for (const s of y.standings) standings[s.rank - 1] = `${s.school}`;
    out.push(
      makeEvent(
        'high_school',
        { name: 'National High School Mock Trial Championship', year: y.year, dates: y.dates ?? 'May', host: null, city: y.city, teamCount: y.teamCount, standings, participants: [] },
        toSchool,
      ),
    );
  }
  return order(uniqueIds(out));
}

const write = (file, events) => writeFileSync(here(`../src/data/${file}`), JSON.stringify(events) + '\n');
const c = collegiate();
const h = highSchool();
write('history-collegiate.json', c);
write('history-high-school.json', h);
console.log(`collegiate: ${c.length} events, ${c.reduce((n, e) => n + e.results.length, 0)} placings`);
console.log(`high school: ${h.length} events, ${h.reduce((n, e) => n + e.results.length, 0)} placings`);
