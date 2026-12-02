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
  if (m) return { ...splitTeam(m[1]), number: Number(m[2]) };
  m = raw.match(/^(.*?)\s+#(\d+)$/);
  if (m) return { base: m[1], number: null, label: m[2] };
  m = raw.match(/^(.*?)\s+([A-H]|\d)$/);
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

const STATES = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE',
  florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY',
  louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS',
  missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM',
  'new york': 'NY', 'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA',
  'rhode island': 'RI', 'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT',
  virginia: 'VA', washington: 'WA', 'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY', 'district of columbia': 'DC',
  ontario: 'ON',
};

/** "City, ST" (or the state alone): what the college and high school sections group schools by. Online events get none. */
function regionOf(raw) {
  if (!raw) return null;
  const r = raw.replace(/[\u0000]/g, 'ti').replace(/\s+/g, ' ').trim();
  if (/zoom|online|virtual|remote/i.test(r)) return null;
  if (/washington,? d\.?\s?c\b/i.test(r)) return 'Washington, DC';
  if (/^[A-Z]{2}$/.test(r)) return r;
  // "Chestnut Hill, MA 02467", "Boulder CO, 80309", "Waco TX, Baylor Law"
  const codes = new Set(Object.values(STATES));
  const m = [...r.matchAll(/([A-Z][A-Za-z. ]*?),?\s+([A-Z]{2})\b/g)].find((x) => codes.has(x[2]));
  if (m) {
    const city = m[1].split(',').pop().split(/ in /).pop().trim().replace(/^.*\d\s*/, '');
    return /^university of|^$/i.test(city) ? m[2] : `${city}, ${m[2]}`;
  }
  // "Philadelphia, Pennsylvania", "Middletown Connecticut"
  for (const [name, code] of Object.entries(STATES)) {
    const n = r.match(new RegExp(`^(.*?),?\\s*\\b${name}\\b`, 'i'));
    if (n) {
      const city = n[1].trim().split(',').pop().trim();
      return city && !/^university of$/i.test(city) ? `${city}, ${code}` : code;
    }
  }
  return null; // a building or campus name: the school's own listing places it
}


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
  const raws = [...new Set([...standings.filter(Boolean), ...(src.participants ?? [])])].filter((r) => !isJunk(r));
  const teams = labelTeams(raws, toSchool);
  const results = [];
  // A bye-buster team in the printed order isn't a school; the next team moves up into its place.
  const placed = standings.filter((raw, i) => raw === null || raw === undefined || !isJunk(raw) || i < 0);
  placed.forEach((raw, i) => {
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
    region: regionOf(src.city ?? src.state ?? null),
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

// ---------- AMTA tab summaries (scripts/circuit-sources/amta-raw/) ----------
// 333 tab summary PDFs from AMTA's results tables (regionals and ORCS 2024-2026, invitationals 2024-25 and 2025-26),
// downloaded and read on Chris's Mac on 2026-12-02. Hosts spell schools many ways ("Loyola University-Chicago",
// "Loyola-Chicago A"), so names are matched by a normalized key, with an alias list for names that would otherwise collide
// (Miami University vs University of Miami, Washington University vs University of Washington) or that use initials.

const ALIASES = [
  [/^(miami|miami university|miami oh|miami university oh)$/, 'Miami (OH)'],
  [/^(university of miami|miami fl)$/, 'Miami (FL)'],
  [/^(washington university( in)?( st louis)?|wash u|washu|washington university st louis)$/, 'WashU'],
  [/^(university of washington|washington|uw)$/, 'Washington'],
  [/^(penn|upenn|university of pennsylvania)$/, 'Penn'],
  [/^(penn state|penn state university|pennsylvania state|pennsylvania state university)( state college)?$/, 'Penn State'],
  [/^(ucla|uc los angeles|university of california los angeles)$/, 'UCLA'],
  [/^(usc|university of southern california|southern california)$/, 'USC'],
  [/^(uc|university of california) (berkeley|davis|irvine|merced|riverside|san diego|santa barbara|santa cruz)$/, (m) => `UC ${m[2].replace(/\b\w/g, (c) => c.toUpperCase())}`],
  [/^(ucsd)$/, 'UC San Diego'], [/^(ucsb)$/, 'UC Santa Barbara'], [/^(uci)$/, 'UC Irvine'], [/^(cal|berkeley)$/, 'UC Berkeley'],
  [/^(umbc|university of maryland baltimore county|university of maryland balt county|maryland baltimore county)$/, 'UMBC'],
  [/^(umkc|university of missouri kansas city|missouri kansas city)$/, 'UMKC'],
  [/^(unc|unc chapel hill|university of north carolina( at)?( chapel hill)?|north carolina( chapel hill)?)$/, 'North Carolina'],
  [/^(unc charlotte|university of north carolina( at)? charlotte)$/, 'UNC Charlotte'],
  [/^(uga|university of georgia|georgia)$/, 'Georgia'],
  [/^(georgia tech|georgia institute of technology)$/, 'Georgia Tech'],
  [/^(georgia college|georgia college and state university|georgia college and st u)$/, 'Georgia College'],
  [/^fordham (university )?(at )?(lincoln center|lc)$|^fordham college at lincoln center$/, 'Fordham Lincoln Center'],
  [/^fordham (university )?(at )?(rose hill|rh)$/, 'Fordham Rose Hill'],
  [/^(cwru|case western|case western reserve|case western reserve university)$/, 'Case Western Reserve'],
  [/^(cal poly|cal poly slo|cal poly san luis obispo|california polytechnic state university( san luis obispo)?)$/, 'Cal Poly SLO'],
  [/^(suny buffalo|university at buffalo|suny university at buffalo|buffalo|ub)$/, 'Buffalo'],
  [/^(suny binghamton|binghamton|binghamton university|suny binghamton university)$/, 'Binghamton'],
  [/^(suny university at albany|university at albany|albany)$/, 'Albany'],
  [/^(suny stony brook|stony brook|suny stony brook university|stony brook university)$/, 'Stony Brook'],
  [/^(loyola chicago|loyola university chicago)$/, 'Loyola Chicago'],
  [/^(air force|us air force academy|united states air force academy|usafa|air force academy)$/, 'Air Force'],
  [/^(west point|army|united states military academy|us military academy)$/, 'Army'],
  [/^(ut dallas|utd|university of texas dallas|texas dallas)$/, 'UT Dallas'],
  [/^(ut austin|university of texas|texas|university of texas at austin|university of texas austin)$/, 'Texas'],
  [/^(tcu|texas christian|texas christian university)$/, 'TCU'],
  [/^(ut chattanooga|utc|university of tennessee chattanooga|tennessee chattanooga)$/, 'UT Chattanooga'],
  [/^(tennessee|university of tennessee|tennessee knoxville|university of tennessee knoxville|ut knoxville)$/, 'Tennessee'],
  [/^(illinois|university of illinois|university of illinois urbana champaign|uiuc|illinois urbana champaign)$/, 'Illinois'],
  [/^(indiana|indiana university|indiana university bloomington|iu)$/, 'Indiana'],
  [/^(iupui|indiana university indianapolis|indiana indianapolis|indiana university purdue university indianapolis( iupui)?)$/, 'IU Indianapolis'],
  [/^(minnesota|university of minnesota|university of minnesota twin cities|minnesota twin cities)$/, 'Minnesota'],
  [/^(wisconsin|university of wisconsin|university of wisconsin madison|uw madison|wisconsin madison)$/, 'Wisconsin'],
  [/^(colorado|university of colorado|university of colorado boulder|cu boulder|colorado boulder)$/, 'Colorado'],
  [/^(uccs|university of colorado colorado springs|colorado colorado springs)$/, 'UCCS'],
  [/^(u s |united states |us )?air force( academy)?$|^usafa$/, 'Air Force'],
  [/^(u s |united states |us )?military academy( west point)?$|^west point$|^army$/, 'Army'],
  [/^(u s |united states |us )?naval academy$|^navy$/, 'Navy'],
  [/^(university of )?texas (arlington|el paso|san antonio|rio grande valley)$|^ut (arlington|el paso|san antonio)$/, (m) => `UT ${(m[2] ?? m[3]).replace(/\b\w/g, (c) => c.toUpperCase())}`],
  [/^(university of )?nebraska( lincoln)?$/, 'Nebraska'], [/^(university of )?nebraska omaha$/, 'Nebraska Omaha'],
  [/^(university of )?illinois urbana ?champaign$/, 'Illinois'], [/^(university of )?illinois chicago$|^uic$/, 'UIC'],
  [/^(university of )?illinois springfield$/, 'Illinois Springfield'],
  [/^(university of )?maryland( college park)?$/, 'Maryland'],
  [/^(university of )?massachusetts dartmouth$|^umass dartmouth$/, 'UMass Dartmouth'],
  [/^(university of )?minnesota duluth$/, 'Minnesota Duluth'],
  [/^(university of )?wisconsin eau claire$|^uw eau claire$|^eau claire$/, 'UW Eau Claire'],
  [/^(university of )?wisconsin milwaukee$|^uw milwaukee$/, 'UW Milwaukee'],
  [/^(university of )?wisconsin superior$/, 'UW Superior'],
  [/^(university of )?nevada las vegas$|^unlv$/, 'UNLV'], [/^(university of )?nevada reno$/, 'Nevada Reno'],
  [/^uncc$|^unc charlotte$/, 'UNC Charlotte'],
  [/^(university of )?north carolina ?wilmington$|^uncw?$|^unc wilmington$/, 'UNC Wilmington'],
  [/^(university of )?north carolina greensboro$/, 'UNC Greensboro'],
  [/^(ut knoxville|utk|tn knoxville|tennessee knoxville)$/, 'Tennessee'], [/^tn chattanooga$/, 'UT Chattanooga'],
  [/^(university of )?colorado boulder$/, 'Colorado'],
  [/^(kansas city missouri|university of kansas missouri city|kansas missouri city)$/, 'UMKC'],
  [/^(kansas|kansas university|university of kansas)$/, 'Kansas'],
  [/^(middle tenn state|middle tennessee|middle tennessee state( university)?|mtsu)$/, 'Middle Tennessee State'],
  [/^gsu$/, 'Georgia State'], [/^gt$/, 'Georgia Tech'], [/^sdsu$/, 'San Diego State'], [/^sjsu$/, 'San Jose State'],
  [/^(csun|california state university northridge)$/, 'CSUN'],
  [/^(tcnj|college of new jersey)$/, 'TCNJ'], [/^(rit|rochester institute of technology)$/, 'RIT'],
  [/^(holy cross|college of (the )?holy cross)$/, 'Holy Cross'], [/^(la ?salle|la ?salle university)$/, 'La Salle'],
  [/^(catholic|catholic university( of america)?)$/, 'Catholic University'],
  [/^(university of )?southern ca$/, 'USC'],
  [/^st thomas (houston|tx)$/, 'St. Thomas (TX)'], [/^st thomas (mn|minnesota)$/, 'St. Thomas (MN)'],
  [/^harvard( college| university)?$/, 'Harvard'], [/^(unh|new hampshire|university of new hampshire)$/, 'New Hampshire'], [/^iu bloomington$/, 'Indiana'], [/^(uwf|west florida|university of west florida)$/, 'West Florida'], [/^winona( state)?$/, 'Winona State'], [/^(suny )?fredonia$/, 'SUNY Fredonia'], [/^mesa$/, 'Colorado Mesa'], [/^central$/, 'Central College'], [/^ole miss$/, 'Mississippi'], [/^wash u st louis$/, 'WashU'], [/^fresno( state)?$/, 'Fresno State'], [/^santa clara( uni)?$/, 'Santa Clara'], [/^kennesaw( state)?$/, 'Kennesaw State'], [/^oregon state( black| orange)?$/, 'Oregon State'], [/^howard( team)?$/, 'Howard'], [/^fordham college lincoln center$|^fordham college at lincoln center$/, 'Fordham Lincoln Center'], [/^siena( college| university)?$/, 'Siena'], [/^utica( college| university)?$/, 'Utica'],
  [/^(college of )?st benedict ?s? ?st john ?s$/, "Saint Benedict/Saint John's"],
  [/^(bryn mawr|bryn mawr college|bryn mawr mock trial)$/, 'Bryn Mawr College'], [/^muhlenberg( college| mock trial)?$/, 'Muhlenberg College'],
  [/^(west chester|west chester university( of pennsylvania)?)$/, 'West Chester'],
  [/^(millersville|millersville university( of pennsylvania)?)$/, 'Millersville'],
  [/^(university of )?texas austin$/, 'Texas'], [/^(university of )?tennessee$/, 'Tennessee'],
  [/^(new jersey city|new jersey city university)$/, 'New Jersey City'],
  [/^(boston university|boston univ|bu)$/, 'Boston University'],
  [/^(nyu|new york university)$/, 'NYU'], [/^(mit|massachusetts institute of technology)$/, 'MIT'],
  [/^(uconn|university of connecticut|connecticut)$/, 'UConn'],
  [/^(umass|umass amherst|university of massachusetts( amherst)?)$/, 'UMass Amherst'],
  [/^(umass lowell|university of massachusetts lowell)$/, 'UMass Lowell'],
  [/^(william and mary|college of william and mary|w and m)$/, 'William & Mary'],
  [/^(msu denver|metropolitan state university( of denver)?|metro state)$/, 'MSU Denver'],
  [/^(lsu|louisiana state|louisiana state university)$/, 'LSU'],
  [/^(byu|brigham young|brigham young university)$/, 'BYU'],
  [/^(smu|southern methodist|southern methodist university)$/, 'SMU'],
  [/^(vcu|virginia commonwealth|virginia commonwealth university)$/, 'VCU'],
  [/^(ucf|university of central florida|central florida)$/, 'UCF'],
  [/^(fsu|florida state|florida state university)$/, 'Florida State'],
  [/^(osu|ohio state|ohio state university|the ohio state university)$/, 'Ohio State'],
  [/^(st louis|st louis university)$/, 'Saint Louis'],
];

/** Cleans a tab summary team name: drops "(#1234)", stray grid numbers some PDFs ran into the name, and "*" or "PD" tags. */
const cleanRaw = (raw) =>
  raw
    .replace(/\s*\(#\d+\)\s*$/, '')
    .replace(/\s+[-+]?\d+[-+][\d+\-. ]*.*$/, '') // grid numbers run into the name
    .replace(/^[LWT] (?=[A-Z])/, '') // a ballot letter from the next column
    .replace(/\s*\*+$/, '')
    .replace(/\s+PD$/, '')
    .replace(/Arizo n a Sta te/, 'Arizona State')
    .replace(/Col l ege/, 'College')
    .replace(/\s+/g, ' ')
    .trim();

/** Grid fragments, bye-buster teams and the like: not schools. */
const isJunk = (name) => /^(university of|(university of )?california,?|by\s*e?[- ]?bust.*|bye.*|howard team)$/i.test(cleanRaw(name).replace(/\s*\(#\d+\)$/, '').trim()) || /bye[- ]?bust/i.test(name);

const keyOf = (name) =>
  name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/univeristy|universtiy|unviersity|univesity|uniersity|univerity|unniversity|univ\b\.?/g, 'university')
    .replace(/^u\.? ?of /, 'university of ')
    .replace(/gerogetown/g, 'georgetown').replace(/acadey/g, 'academy').replace(/luthern/g, 'lutheran')
    .replace(/qunicy/g, 'quincy').replace(/wasburn/g, 'washburn').replace(/macalaster/g, 'macalester')
    .replace(/marlyand/g, 'maryland').replace(/virgina/g, 'virginia').replace(/kennessaw/g, 'kennesaw').replace(/tenessee/g, 'tennessee')
    .replace(/^university kansas$/, 'kansas')
    .replace(/\bsaint\b/g, 'st')
    .replace(/bovaventure/g, 'bonaventure')
    .replace(/[.,'’()\-–/]/g, ' ').replace(/ at (?=dallas|austin|arlington|el paso|san antonio|boulder|lincoln|omaha|chapel hill|charlotte|greensboro|wilmington|west point)/, ' ')
    .replace(/^the /, '')
    .replace(/\s+/g, ' ')
    .trim();

function aliasOf(key) {
  for (const [re, name] of ALIASES) {
    const m = key.match(re);
    if (m) return typeof name === 'function' ? name(m) : name;
  }
  return null;
}

/**
 * Builds one school-name function for every team name in the record. Names are grouped by a normalized key (aliases
 * first, else the name without "University (of)"). AMTA team numbers then join spellings: two names that carry the same
 * team number in the same season at two or more events are one school ("Swarthmore University (#1592)" is Swarthmore
 * College). "Wheaton" also joins "Wheaton College" when nothing else claims it.
 */
function schoolNamer(entries) {
  const keyFor = (base) => {
    let k = keyOf(base);
    const alias = aliasOf(k) ?? aliasOf(k.replace(/^university of /, '').replace(/ university$/, ''));
    if (alias) return `=${alias}`;
    return k.replace(/^university of /, '').replace(/ university$/, '').replace(/ university (?=\w)/, ' ');
  };
  const counts = new Map(); // key -> Map(display -> count)
  const byNumber = new Map(); // season#number -> Map(key -> events)
  for (const { raw, season, event } of entries) {
    const clean = cleanRaw(raw);
    const { base } = splitTeam(clean);
    const k = keyFor(base);
    const display = k.startsWith('=') ? k.slice(1) : base.replace(/Univeristy|Unviersity|Univesity|Uniersity|Univerity/g, 'University').replace(/^The /, '').replace(/^University of /, '').replace(/ University$/, '');
    const c = counts.get(k) ?? new Map();
    c.set(display, (c.get(display) ?? 0) + 1);
    counts.set(k, c);
    const num = raw.match(/\(#(\d+)\)/)?.[1];
    if (num && season) {
      const m = byNumber.get(`${season}#${num}`) ?? new Map();
      m.set(k, (m.get(k) ?? new Set()).add(event));
      byNumber.set(`${season}#${num}`, m);
    }
  }
  // Union-find over keys.
  const parent = new Map();
  const find = (k) => (parent.has(k) && parent.get(k) !== k ? (parent.set(k, find(parent.get(k))), parent.get(k)) : k);
  const total = (k) => [...(counts.get(k)?.values() ?? [])].reduce((a, b) => a + b, 0);
  const union = (a, b) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra === rb) return;
    // An alias wins; otherwise the more common spelling.
    const keep = ra.startsWith('=') ? ra : rb.startsWith('=') ? rb : total(ra) >= total(rb) ? ra : rb;
    parent.set(ra, keep);
    parent.set(rb, keep);
  };
  // Different schools whose names differ only by "College" ("Cornell" is Cornell University, "Cornell College" is in Iowa).
  const DISTINCT = new Set(['cornell', 'boston', 'columbia', 'mississippi', 'trinity', 'georgetown', 'central', 'concordia', 'washington', 'wheaton (ma)']);
  const head = (k) => (k.startsWith('=') ? keyOf(k.slice(1)) : k).split(' ')[0];
  const mayJoin = (a, b) => {
    if (head(a) !== head(b)) return false; // a scrambled PDF line, not a second spelling
    const [x, y] = [a, b].map((k) => (k.startsWith('=') ? keyOf(k.slice(1)) : k)).sort((p, q) => p.length - q.length);
    return !(y === `${x} college` && DISTINCT.has(x));
  };
  for (const m of byNumber.values()) {
    const solid = [...m].filter(([, evs]) => evs.size >= 2).map(([k]) => k);
    for (let i = 1; i < solid.length; i++) if (mayJoin(solid[0], solid[i])) union(solid[0], solid[i]);
  }
  for (const k of counts.keys()) if (!k.startsWith('=') && counts.has(`${k} college`) && !DISTINCT.has(k)) union(`${k} college`, k);
  const displayOf = (root) => {
    if (root.startsWith('=')) return root.slice(1);
    const all = new Map();
    for (const k of counts.keys()) if (find(k) === root) for (const [d, n] of counts.get(k)) all.set(d, (all.get(d) ?? 0) + n);
    return [...all].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0];
  };
  const cache = new Map();
  return (base) => {
    const k = keyFor(cleanRaw(base));
    const root = find(k);
    if (!cache.has(root)) cache.set(root, counts.has(root) || root.startsWith('=') ? displayOf(root) : cleanRaw(base));
    return cache.get(root);
  };
}

const KIND_NAME = { regionals: 'AMTA Regional Tournament', orcs: 'AMTA Opening Round Championship Series' };

function amtaEvents(toSchool) {
  const rows = read('./circuit-sources/amta-raw/amta-tab-summaries.json');
  const wins = (rec) => {
    const [w, l, t] = (rec ?? '').split('-').map(Number);
    return Number.isFinite(w) ? w + (t || 0) / 2 : -1;
  };
  return rows.map((r) => {
    const endYear = Number(r.season.slice(-4));
    // Some PDFs print dates as "10/11-10/12"; AMTA's listing date always names the month.
    const dates = /[A-Z][a-z]{2}/.test(r.dates ?? '') ? r.dates : r.listing_date || r.dates || '';
    const fall = /Aug|Sep|Oct|Nov|Dec/.test(dates) && !/Jan|Feb|Mar|Apr|May/.test(dates);
    // The printed award list (Outstanding Trial Teams, then Honorable Mention) is the official order. Where a PDF
    // didn't print one, order the results grid AMTA's way: wins, then CS, then OCS, then PD.
    // "St. Thomas" alone is St. Thomas (Houston) at Texas events and St. Thomas (Minnesota) elsewhere.
    const inTexas = /, TX$/.test(regionOf(r.site) ?? '') || /SMU|Rice|Houston|TCU|Baylor|Texas/.test(r.listing ?? '');
    const thomas = (t) => t.replace(/^(University of )?St\.? Thomas(?= [A-D]\b| \(#|$)/, inTexas ? 'St. Thomas (TX)' : 'St. Thomas (MN)');
    let standings = (r.ranked ?? []).map(cleanRawKeepNumber).map(thomas);
    if (!standings.length && r.team_records?.length) {
      standings = [...r.team_records]
        .sort((a, b) => wins(b.record) - wins(a.record) || +b.CS - +a.CS || +b.OCS - +a.OCS || parseFloat(b.PD) - parseFloat(a.PD))
        .slice(0, 8)
        .map((t) => thomas(cleanRawKeepNumber(t.team)));
    }
    const participants = [...(r.teams ?? []), ...(r.team_records ?? []).map((t) => t.team)].map(cleanRawKeepNumber).map(thomas);
    const listingName = (r.listing ?? '').split('|')[0].trim();
    const name = KIND_NAME[r.kind] ?? (listingName || r.name);
    const site = r.kind === 'invitationals' ? null : (r.site || listingName.replace(/\s+(Regional|ORCS).*$/i, '')) || null;
    return {
      kind: r.kind,
      src: {
        name,
        site,
        year: fall ? endYear - 1 : endYear,
        term: fall ? 'Fall' : 'Spring',
        dates: dates || null,
        host: r.host || null,
        city: r.site || null,
        standings,
        participants,
        note: r.note && /missing|could not|couldn't|unreadable|scanned|garbled|partial/i.test(r.note) ? r.note : null,
      },
    };
  });
}

/** Keeps the "(#1234)" team number (it tells two teams of one school apart) but drops the other clutter. */
function cleanRawKeepNumber(raw) {
  const num = raw.match(/\(#\d+\)/)?.[0];
  const base = cleanRaw(raw);
  return num ? `${base} ${num}` : base;
}

// ---------- Collegiate ----------

function collegiate() {
  const raw = read('./circuit-sources/collegiate.json');
  const out = [];
  // AMTA's own tab summaries replace the hand-collected copies of the same seasons.
  // One school-name function for every source, so "University of Chicago A" (NCT draw) and "Chicago (#1543)" (a tab
  // summary) land on the same school.
  const rows = read('./circuit-sources/amta-raw/amta-tab-summaries.json');
  const toSchool = schoolNamer([
    ...rows.flatMap((r, event) =>
      [...(r.teams ?? []), ...(r.ranked ?? []), ...(r.team_records ?? []).map((t) => t.team)].map((name) => ({ raw: name, season: r.season, event })),
    ),
    ...raw.flatMap((e, i) => [...(e.standings ?? []).filter(Boolean), ...(e.participants ?? [])].map((name) => ({ raw: name, season: String(e.year), event: `m${i}` }))),
  ]);
  const amta = amtaEvents(toSchool);
  const covered = new Set(amta.map((a) => `${a.kind}:${termOf(a.src.year, a.src.dates, a.src.term).season}`));
  const kindOf = (e) => (/Opening Round/.test(e.name) ? 'orcs' : /Regional/.test(e.name) ? 'regionals' : 'invitationals');
  for (const a of amta) out.push(makeEvent('collegiate', a.src, toSchool));
  // The NCT runs two divisions whose winners meet in a final: one event per year, champion first, runner-up second,
  // everyone else in the field unplaced (division places beyond the winner aren't published).
  const nct = new Map();
  for (const e of raw) {
    if (!e.name.startsWith('AMTA National Championship')) {
      if (!covered.has(`${kindOf(e)}:${termOf(e.year, e.dates, e.term).season}`)) out.push(makeEvent('collegiate', e, toSchool));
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
    out.push(makeEvent('collegiate', { ...y, note: y.notes.join(' ') || null, teamCount: y.participants.length }, toSchool));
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

/**
 * Each school's home state, for the college and high school sections' by-state groups. Event locations can't give it:
 * a college travels to invitationals all over, and a high school's national championship is held in another state.
 * College: hand-kept list in circuit-sources/college-states.json. High school: the state whose championship it entered,
 * or the state the national championship lists it under.
 */
function homeStates(h) {
  const { states, nationals } = read('./circuit-sources/high-school.json');
  const toSchool = (s) => HS_NAMES[s] ?? s;
  const hs = {};
  for (const e of states) {
    if (!/^[A-Z]{2}$/.test(e.state ?? '')) continue;
    const raws = [...(e.standings ?? []), ...(e.participants ?? [])].filter(Boolean);
    for (const [, t] of labelTeams(raws, toSchool)) hs[t.school] = e.state;
  }
  for (const y of nationals.years) for (const s of y.standings) hs[splitTeam(toSchool(s.school)).base] = s.state;
  return { collegiate: read('./circuit-sources/college-states.json'), high_school: Object.fromEntries(Object.entries(hs).sort()) };
}

const write = (file, events) => writeFileSync(here(`../src/data/${file}`), JSON.stringify(events) + '\n');
const c = collegiate();
const h = highSchool();
write('history-collegiate.json', c);
write('history-high-school.json', h);
console.log(`collegiate: ${c.length} events, ${c.reduce((n, e) => n + e.results.length, 0)} placings`);
console.log(`high school: ${h.length} events, ${h.reduce((n, e) => n + e.results.length, 0)} placings`);
writeFileSync(here('../src/data/school-states.json'), JSON.stringify(homeStates(h), null, 1) + '\n');
