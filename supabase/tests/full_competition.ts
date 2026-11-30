// A whole competition, end to end, against the real database rules: the app's own objects and save path
// (update first, then insert, as src/lib/backend.ts does), each person acting as themselves under row security.
// 16 teams from 13 schools, 2 directors, 22 judges, 4 prelims (one with a bye after a withdrawal), split ballots,
// a quarterfinal bracket to a final, ballots returned by round, results published and checked from every seat.
//
// Needs a scratch Postgres with supabase/tests/supabase_stub.sql and every migration loaded (never a real project):
//   PGDB=t node --experimental-strip-types --no-warnings --import ./scripts/resolve-ts.mjs supabase/tests/full_competition.ts
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { computeStandings, pairingSettings, suggestPairings } from '../../src/lib/scoring.ts';
import { autoAssign, visibleBallots } from '../../src/lib/judging.ts';
import { elimDraw, elimOutcome, finalPlaces, lastRound, prelimStandings, roundName } from '../../src/lib/elims.ts';
import type { AppData, Ballot, Match, Profile, Registration, Tournament } from '../../src/lib/types.ts';

const DB = process.env.PGDB ?? 't';
let fails = 0;
let passes = 0;
const findings: string[] = [];
function expect(name: string, cond: boolean, detail = '') {
  if (cond) passes++;
  else {
    fails++;
    findings.push(`${name}${detail ? `: ${detail}` : ''}`);
  }
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && detail ? `  -> ${detail}` : ''}`);
}

// ---------- Database access, as a given person ----------
type Row = Record<string, unknown>;
function psql(sql: string): string {
  return execFileSync('su', ['postgres', '-c', `psql -d ${DB} -qtAX -v ON_ERROR_STOP=1`], { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
}
function as(who: string | null, body: string): string {
  // Age rate-limit windows like the security tests do, so a busy organizer isn't throttled by the test's speed.
  const pre = who === 'SUPER' ? '' : who ? `set local role authenticated; select set_config('request.jwt.claim.sub', '${who}', true);` : 'set local role anon;';
  return psql(`begin; set local session_replication_role = replica; update tournaments set inserted_at = now() - interval '2 days'; update registrations set inserted_at = now() - interval '2 days'; update bulletins set inserted_at = now() - interval '2 days'; update teams set inserted_at = now() - interval '2 days'; set local session_replication_role = origin; ${pre} ${body}; commit;`)
    .split('\n').filter((l) => l && l !== 'BEGIN' && l !== 'COMMIT' && l !== 'SET' && !/^UPDATE \d+$/.test(l) && l !== 'set_config' && !l.match(/^[0-9a-f-]{36}$/)).join('\n');
}
const lit = (o: unknown) => `$J$${JSON.stringify(o)}$J$`;
const toSnake = (s: string) => s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const toCamel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
const TABLES: Record<string, string> = {
  programs: 'programs', teams: 'teams', tournaments: 'tournaments', registrations: 'registrations', judgeSignups: 'judge_signups',
  matches: 'matches', ballots: 'ballots', bulletins: 'bulletins', rosterEntries: 'roster_entries', awards: 'awards',
};
function select(who: string | null, table: string, where = 'true'): Row[] {
  const out = as(who, `select 'OUT:' || coalesce(jsonb_agg(to_jsonb(x))::text, '[]') from (select * from ${table} where ${where}) x`);
  const line = out.split('\n').find((l) => l.startsWith('OUT:')) ?? 'OUT:[]';
  return (JSON.parse(line.slice(4)) as Row[]).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [toCamel(k), v])));
}
/** The app's save: update the row if it exists (and you may), else insert. Throws the database's message. */
function save(who: string, table: string, obj: object) {
  const rec = Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined).map(([k, v]) => [toSnake(k), v]));
  const t = TABLES[table];
  const cols = Object.keys(rec).filter((k) => k !== 'id');
  const json = lit(rec);
  try {
    as(who, `do $$ declare n int; begin
      update ${t} set (${cols.join(', ')}) = (select ${cols.map((c) => `x.${c}`).join(', ')} from json_populate_record(null::${t}, ${json}::json) x) where id = ${lit(rec.id).replace(/^\$J\$"|"\$J\$$/g, "'")};
      get diagnostics n = row_count;
      if n = 0 then insert into ${t} (${Object.keys(rec).join(', ')}) select ${Object.keys(rec).map((c) => `x.${c}`).join(', ')} from json_populate_record(null::${t}, ${json}::json) x; end if;
    end $$`);
  } catch (e) {
    const msg = String((e as { stderr?: string }).stderr ?? e).split('\n').find((l) => l.includes('ERROR')) ?? String(e);
    throw new Error(msg.replace(/^.*ERROR:\s*/, ''));
  }
}
function tryIt(fn: () => void): string | null {
  try {
    fn();
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

/** What one person's app loads: their rows, plus public totals and confirmed teams (backend.load). */
function load(who: string | null): AppData {
  const d: Row = {};
  for (const [k, t] of Object.entries(TABLES)) d[k] = select(who, t);
  const ballots = d.ballots as Ballot[];
  const have = new Set(ballots.map((b) => b.id));
  for (const r of select(who, 'published_results')) {
    if (!have.has(r.id as string)) ballots.push({ id: r.id as string, matchId: r.matchId as string, judge: 'Ballot', judgeId: null, source: 'paper', sheet: null, comments: null, pScore: Number(r.pScore), dScore: Number(r.dScore), enteredBy: '', enteredAt: '' });
  }
  const regs = d.registrations as Registration[];
  const keys = new Set(regs.map((r) => `${r.tournamentId}|${r.teamId}`));
  for (const r of select(who, 'confirmed_teams')) {
    const key = `${r.tournamentId}|${r.teamId}`;
    if (!keys.has(key)) regs.push({ id: `confirmed-${key}`, tournamentId: r.tournamentId as string, teamId: r.teamId as string, status: 'approved', contactName: '', contactEmail: '', submittedBy: '', createdAt: '' });
  }
  return { ...(d as unknown as AppData), cases: [], caseFiles: [], recordings: [], messages: [] } as AppData;
}
function profile(id: string): Profile {
  const teams = select(id, 'team_members', `user_id = '${id}'`);
  return { id, email: '', name: '', teamIds: teams.map((x) => x.teamId as string), coachOf: teams.filter((x) => x.role === 'coach').map((x) => x.teamId as string), isAdmin: false, organizer: 'none', level: 'law_school' };
}

// ---------- People ----------
const user = (label: string) => {
  const id = randomUUID();
  psql(`insert into auth.users values ('${id}', '${label}@sim.test'); update profiles set level = 'law_school', name = '${label}' where id = '${id}';`);
  return id;
};
const director = user('director');
const codirector = user('codirector');
psql(`insert into organizer_requests (user_id, name, school, role, status) values ('${director}', 'Dana Director', 'Harbor Law', 'Director', 'approved'), ('${codirector}', 'Cole Co', 'Harbor Law', 'Director', 'approved')`);
const SCHOOLS = ['Harbor', 'Ridge', 'Bayview', 'Summit', 'Lakeshore', 'Pinecrest', 'Riverside', 'Granite', 'Westfield', 'Northgate', 'Eastport', 'Cedar', 'Oakmont'];
const coach: Record<string, string> = {};
const secondCoach: Record<string, string> = {};
const students: Record<string, string[]> = {};
const judges = Array.from({ length: 22 }, (_, i) => user(`judge${i + 1}`));
const outsider = user('outsider');

// ---------- 1. Director creates the competition (the app's own object) ----------
const T_ID = `t-sim-${Date.now().toString(36)}`;
const start = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
const end = new Date(Date.now() + 41 * 864e5).toISOString().slice(0, 10);
let t: Tournament = {
  id: T_ID, level: 'law_school', name: 'Simulated Invitational', hostProgramId: null, hostName: 'Harbor Law', city: 'Chicago', venue: 'Daley Center',
  startDate: start, endDate: end, registrationDeadline: new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10), teamCap: 16, entryFee: 350,
  prelimRounds: 4, ballotsPerRound: 3, sideConstraint: 'alternate', pairingMethod: 'power', powerStyle: 'high_high', bracketed: false, avoidSameSchool: true,
  randomRounds: 1, entryType: 'open', requireApproval: true, caseId: null, description: 'A simulated competition.', rules: {}, rankBy: 'ballots', chatReplies: true,
  scoring: { max: 10, parts: ['opening', 'direct', 'witness', 'cross', 'closing'], extra: [], comments: 'overall' }, customRules: '',
  directorIds: [director], witnessesPerSide: 3, resultsPublished: false, ballotsReturned: false, finalizedAt: null, createdAt: new Date().toISOString(),
  status: 'draft', elimTeams: 8, maxTeamsPerSchool: 2,
} as unknown as Tournament;
expect('director saves a draft competition', tryIt(() => save(director, 'tournaments', t)) === null);
t = { ...t, status: 'registration_open' };
expect('director publishes it', tryIt(() => save(director, 'tournaments', t)) === null);
const reload = () => (t = { ...t, ...(select(director, 'tournaments', `id = '${T_ID}'`)[0] as object) } as Tournament);
reload();
expect('competition is listed (approved) for an approved organizer', (t as unknown as Row).approved === true, String((t as unknown as Row).approved));
expect('outsider can see the open competition', select(outsider, 'tournaments', `id = '${T_ID}'`).length === 1);
t = { ...t, directorIds: [director, codirector] };
expect('director adds a co-director', tryIt(() => save(director, 'tournaments', t)) === null);

// ---------- 2. Coaches register 18 teams (cap 16), two schools bring two teams ----------
const regIds: Record<string, string> = {};
const teamSchool: Record<string, string> = {};
let n = 0;
for (const s of SCHOOLS) {
  coach[s] = user(`coach-${s}`);
  const prog = { id: `prog-${s}-${T_ID}`, name: `${s} Law`, level: 'law_school', region: '' };
  const e1 = tryIt(() => save(coach[s], 'programs', prog));
  if (e1) expect(`${s} coach creates program`, false, e1);
  const count = ['Harbor', 'Ridge', 'Bayview', 'Summit', 'Lakeshore'].includes(s) ? 2 : 1;
  for (let k = 0; k < count; k++) {
    const team = { id: `team-${s}-${k}-${T_ID}`, programId: prog.id, name: `${s} ${k === 0 ? 'A' : 'B'}`, level: 'law_school' };
    const e2 = tryIt(() => save(coach[s], 'teams', team));
    if (e2) expect(`${s} creates team`, false, e2);
    teamSchool[team.id] = s;
    const reg: Registration = { id: `reg-${s}-${k}-${T_ID}`, tournamentId: T_ID, teamId: team.id, status: 'pending', contactName: `Coach ${s}`, contactEmail: `${s}@sim.test`, submittedBy: coach[s], createdAt: new Date().toISOString().slice(0, 16) };
    const e3 = tryIt(() => save(coach[s], 'registrations', reg));
    if (e3) expect(`${s} ${k} registers`, false, e3);
    else regIds[team.id] = reg.id;
    n++;
  }
}
expect('18 teams registered as pending', Object.keys(regIds).length === 18, String(Object.keys(regIds).length));
// A thirdSeed team from one school is refused (max 2 per school).
const extra = { id: `team-Harbor-2-${T_ID}`, programId: `prog-Harbor-${T_ID}`, name: 'Harbor C', level: 'law_school' };
save(coach.Harbor, 'teams', extra);
const thirdTeam = tryIt(() => save(coach.Harbor, 'registrations', { id: `reg-H3-${T_ID}`, tournamentId: T_ID, teamId: extra.id, status: 'pending', contactName: 'x', contactEmail: 'x@sim.test', submittedBy: coach.Harbor, createdAt: '2026-12-01T10:00' }));
expect("a third team from one school is refused", thirdTeam !== null, thirdTeam ?? "accepted");
// A coach can't register as already approved.
const self = tryIt(() => save(coach.Oakmont, 'registrations', { id: `reg-self-${T_ID}`, tournamentId: T_ID, teamId: `team-Oakmont-0-${T_ID}`, status: 'approved', contactName: 'x', contactEmail: 'x@sim.test', submittedBy: coach.Oakmont, createdAt: '2026-12-01T10:00' }));
expect('a coach cannot self-confirm', self !== null);

// Second coaches and students join through the coach's invite function.
for (const s of SCHOOLS) {
  const teamIds = Object.keys(teamSchool).filter((x) => teamSchool[x] === s);
  for (const tid of teamIds) {
    students[tid] = [];
    for (let k = 0; k < 2; k++) {
      const st = user(`student-${tid.slice(5, 18)}-${k}`);
      const res = as(coach[s], `select add_team_member('${tid}', '${`student-${tid.slice(5, 18)}-${k}`}@sim.test', 'competitor')`);
      if (!res.includes('added')) expect(`coach adds a student to ${tid}`, false, res);
      students[tid].push(st);
    }
  }
  if (['Ridge', 'Summit', 'Cedar'].includes(s)) {
    secondCoach[s] = user(`coach2-${s}`);
    const res = as(coach[s], `select add_team_member('${teamIds[0]}', 'coach2-${s}@sim.test', 'coach')`);
    expect(`${s} adds a second coach`, res.includes('added'), res);
  }
}

// ---------- 3. Director reviews entries: 16 confirmed, 2 waitlisted; one confirmed team later withdraws ----------
let data = load(director);
const mine = data.registrations.filter((r) => r.tournamentId === T_ID);
expect('director sees all 18 entries', mine.length === 18, String(mine.length));
mine.forEach((r, i) => {
  const e = tryIt(() => save(codirector, 'registrations', { ...r, status: i < 16 ? 'approved' : 'waitlisted' }));
  if (e) expect('co-director confirms an entry', false, e);
});
expect('co-director confirmed 16 and waitlisted 2', select(director, 'registrations', `tournament_id = '${T_ID}' and status = 'approved'`).length === 16);
// Coach notices
expect('each confirmed coach got a notice', Number(as('SUPER', `select count(distinct user_id) from notifications where title like 'Confirmed%' or title like '%confirmed%'`)) >= 13, as('SUPER', `select string_agg(distinct title, ' | ') from notifications`));
// Every party now sees 16 teams.
expect('an outsider sees 16 confirmed teams', load(outsider).registrations.filter((r) => r.tournamentId === T_ID && r.status === 'approved').length === 16);
expect('a student sees 16 confirmed teams', load(students[Object.keys(students)[0]][0]).registrations.filter((r) => r.tournamentId === T_ID && r.status === 'approved').length === 16);
// Ridge's second coach withdraws Ridge A (exercises 0016); the director promotes a waitlisted team.
const ridgeA = `team-Ridge-0-${T_ID}`;
const ridgeView = load(secondCoach.Ridge).registrations.find((r) => r.teamId === ridgeA && !r.id.startsWith('confirmed-'));
expect('Ridge second coach sees the real entry', !!ridgeView);
if (ridgeView) expect('Ridge second coach withdraws the team', tryIt(() => save(secondCoach.Ridge, 'registrations', { ...ridgeView, status: 'withdrawn' })) === null);
const waiting = select(director, 'registrations', `tournament_id = '${T_ID}' and status = 'waitlisted'`)[0] as unknown as Registration;
expect('director promotes a waitlisted team', tryIt(() => save(director, 'registrations', { ...waiting, status: 'approved' })) === null);
// A student can't withdraw their own team.
const studentReg = load(students[`team-Summit-0-${T_ID}`][0]).registrations.find((r) => r.teamId === `team-Summit-0-${T_ID}`);
expect('a student cannot withdraw the team', !studentReg || studentReg.id.startsWith('confirmed-') || tryIt(() => save(students[`team-Summit-0-${T_ID}`][0], 'registrations', { ...studentReg, status: 'withdrawn' })) !== null);

// ---------- 4. Judges volunteer; director confirms 20, declines 2 ----------
judges.forEach((j, i) => {
  const conflicts = i === 0 ? 'Harbor' : i === 1 ? 'Ridge Law' : '';
  const e = tryIt(() => save(j, 'judgeSignups', { id: `js-${i}-${T_ID}`, tournamentId: T_ID, userId: j, name: `Judge ${i + 1}`, email: `judge${i + 1}@sim.test`, background: i % 3 === 0 ? 'judge' : 'attorney', rounds: [1, 2, 3, 4, 5, 6, 7], conflicts, status: 'pending', createdAt: '2026-12-01T10:00' }));
  if (e) expect(`judge ${i + 1} volunteers`, false, e);
});
data = load(director);
data.judgeSignups.filter((j) => j.tournamentId === T_ID).forEach((j, i) => save(director, 'judgeSignups', { ...j, status: i < 20 ? 'approved' : 'declined' }));
expect('a judge cannot confirm themselves', tryIt(() => save(judges[21], 'judgeSignups', { ...(select(judges[21], 'judge_signups')[0]), status: 'approved' })) !== null);

// ---------- 5. Prelims ----------
const strength = new Map<string, number>();
Object.keys(teamSchool).forEach((tid, i) => strength.set(tid, ((i * 37) % 17) / 17));
let id = 0;
const judgeName = (j: string) => `Judge ${judges.indexOf(j) + 1}`;
function scoreTrial(m: Match, split: boolean) {
  // Each assigned judge scores in the app; missing judges are covered by paper ballots typed in by the director.
  const sp = strength.get(m.pTeamId)!;
  const sd = strength.get(m.dTeamId)!;
  for (let k = 0; k < t.ballotsPerRound; k++) {
    let p = Math.round(70 + 25 * sp + ((k * 7 + id++) % 11) - 5);
    let d = Math.round(70 + 25 * sd + ((k * 5 + id) % 13) - 6);
    if (split) [p, d] = k === 0 ? [Math.min(p + 15, 110), d] : k === 1 ? [p, p + 2] : [d + 1, d];
    if (p === d) p += 1;
    // 11 lines (opening, 3 directs, 3 witnesses, 3 crosses, closing), each 1 to 10, summing to the total.
    const lines = (total: number) => Array.from({ length: 11 }, (_, i) => Math.floor(total / 11) + (i < total % 11 ? 1 : 0));
    const j = m.judgeIds[k];
    const ballot: Ballot = j
      ? { id: `${m.id}-${j}`, matchId: m.id, judge: judgeName(j), judgeId: j, source: 'app', sheet: { p: lines(p), d: lines(d) }, comments: null, pScore: 0, dScore: 0, enteredBy: j, enteredAt: '2027-01-22T12:00' }
      : { id: `bal-${m.id}-${k}`, matchId: m.id, judge: `Ballot ${k + 1}`, judgeId: null, source: 'paper', sheet: null, comments: null, pScore: p, dScore: d, enteredBy: director, enteredAt: '2027-01-22T12:00' };
    const e = tryIt(() => save(j ?? director, 'ballots', ballot));
    if (e) expect(`ballot saves (${j ? 'judge' : 'paper'})`, false, e);
  }
}

t = { ...reload(), ballotRelease: 'round' } as Tournament;
save(director, 'tournaments', t);
for (let round = 1; round <= t.prelimRounds; round++) {
  data = load(director);
  reload();
  const confirmed = data.registrations.filter((r) => r.tournamentId === T_ID && r.status === 'approved').map((r) => r.teamId);
  // Round 3: a team withdraws mid-competition, leaving an odd field and a bye.
  if (round === 3) {
    const out = data.registrations.find((r) => r.teamId === `team-Granite-0-${T_ID}`)!;
    expect('Granite withdraws before Round 3', out.status === 'approved' && tryIt(() => save(coach.Granite, 'registrations', { ...out, status: 'withdrawn' })) === null);
    data = load(director);
  }
  const field = data.registrations.filter((r) => r.tournamentId === T_ID && r.status === 'approved').map((r) => r.teamId);
  const prior = data.matches.filter((m) => m.tournamentId === T_ID && m.round < round);
  const res = suggestPairings({
    ...pairingSettings(t), teamIds: field, round, priorMatches: prior, ballots: data.ballots, seed: round,
    schoolOf: (x) => data.teams.find((y) => y.id === x)?.programId, credit: { byes: t.byes, ballotsPerRound: t.ballotsPerRound },
  });
  expect(`Round ${round}: ${field.length} teams paired`, res.pairs.length === Math.floor(field.length / 2) && (field.length % 2 === 0 || !!res.bye), `${res.pairs.length} pairs, bye ${res.bye}, ${confirmed.length} confirmed`);
  const fresh: Match[] = res.pairs.map((p, i) => ({ id: `m-${round}-${i}-${T_ID}`, tournamentId: T_ID, round, startsAt: `${start}T${String(8 + round * 2).padStart(2, '0')}:00`, courtroom: `Courtroom ${String.fromCharCode(65 + i)}`, pTeamId: p.pTeamId, dTeamId: p.dTeamId, judgeIds: [], winnerTeamId: null }));
  const withJudges = autoAssign(round, t, { ...data, matches: [...data.matches, ...fresh] });
  const conflicted = withJudges.some((m) => m.judgeIds.includes(judges[0]) && [m.pTeamId, m.dTeamId].some((x) => teamSchool[x] === 'Harbor'));
  expect(`Round ${round}: no judge sits on a school they listed as a conflict`, !conflicted);
  for (const m of withJudges) {
    const e = tryIt(() => save(director, 'matches', m));
    if (e) expect(`Round ${round}: director posts a trial`, false, e);
  }
  if (res.bye) {
    t = { ...reload(), byes: { ...(t.byes ?? {}), [String(round)]: res.bye }, status: 'in_progress' } as Tournament;
    expect(`Round ${round}: bye saved`, tryIt(() => save(director, 'tournaments', t)) === null);
  } else if (t.status !== 'in_progress') save(director, 'tournaments', { ...reload(), status: 'in_progress' });
  // A coach can't see trials? (pairings are public) and a judge can't post pairings.
  expect(`Round ${round}: a coach cannot change pairings`, tryIt(() => save(coach.Cedar, 'matches', { ...withJudges[0], courtroom: 'Hacked' })) !== null || select(director, 'matches', `id = '${withJudges[0].id}'`)[0].courtroom !== 'Hacked');
  // Round 2: the director moves a trial to another courtroom and time after posting (teams and judges notified).
  if (round === 2) {
    const before = Number(as('SUPER', `select count(*) from notifications where title like 'Changed:%'`));
    save(director, 'matches', { ...withJudges[0], courtroom: 'Courtroom Z', startsAt: `${start}T14:30` });
    const after = Number(as('SUPER', `select count(*) from notifications where title like 'Changed:%'`));
    expect('moving a trial tells its teams and judges', after > before, `${before} -> ${after}`);
    const title = as('SUPER', `select title from notifications where title like 'Changed:%' order by created_at desc limit 1`);
    expect('the change notice has a readable time', /\d{1,2}:\d{2} (AM|PM)/.test(title) && !title.includes('T14'), title);
  }
  // Score: one trial per round has split ballots.
  data = load(director);
  for (const [i, m] of data.matches.filter((x) => x.tournamentId === T_ID && x.round === round).entries()) scoreTrial(m, i === 0);
  // A judge can't read another judge's ballot, and a coach can't before return.
  const someJudge = withJudges[0].judgeIds[0];
  if (someJudge) {
    const seen = visibleBallots(load(someJudge), profile(someJudge)).filter((b) => b.matchId === withJudges[0].id);
    expect(`Round ${round}: a judge sees only their own ballot`, seen.length === 1 && seen[0].judgeId === someJudge, String(seen.length));
  }
  const coachTeam = withJudges[1].pTeamId;
  const cId = coach[teamSchool[coachTeam]];
  expect(`Round ${round}: a coach sees no ballots before they're returned`, visibleBallots(load(cId), profile(cId)).filter((b) => b.matchId === withJudges[1].id).length === 0);
  // Director returns the round.
  t = { ...reload(), ballotsReturnedThrough: round } as Tournament;
  expect(`Round ${round}: director returns the ballots`, tryIt(() => save(director, 'tournaments', t)) === null);
  const back = visibleBallots(load(cId), profile(cId)).filter((b) => b.matchId === withJudges[1].id);
  expect(`Round ${round}: the coach now sees all ${t.ballotsPerRound} ballots`, back.length === t.ballotsPerRound, String(back.length));
  const stu = students[coachTeam][0];
  expect(`Round ${round}: a student on the team sees them too`, visibleBallots(load(stu), profile(stu)).filter((b) => b.matchId === withJudges[1].id).length === t.ballotsPerRound);
  expect(`Round ${round}: another team's coach does not`, visibleBallots(load(coach.Eastport), profile(coach.Eastport)).filter((b) => b.matchId === withJudges[1].id && ![withJudges[1].pTeamId, withJudges[1].dTeamId].some((x) => teamSchool[x] === 'Eastport')).length === 0);
  if (someJudge) {
    const mineB = select(someJudge, 'ballots', `judge_id = '${someJudge}' and match_id = '${withJudges[0].id}'`)[0];
    expect(`Round ${round}: the judge can no longer change a returned ballot`, !mineB || tryIt(() => save(someJudge, 'ballots', { ...mineB, pScore: 1 })) !== null || Number(select(director, 'ballots', `id = '${mineB.id}'`)[0].pScore) !== 1);
  }
}
const bal = Number(as('SUPER', `select count(*) from ballots b join matches m on m.id = b.match_id where m.tournament_id = '${T_ID}'`));
expect('every prelim ballot is in (15 teams in R3-4: 8+8+7+7 trials x 3)', bal === (8 + 8 + 7 + 7) * 3, String(bal));
expect('the bye went to one team and is saved', Object.keys(reload().byes ?? {}).length === 2, JSON.stringify(t.byes));
// Paper ballots: the server derives totals from the sheet for app ballots; check totals are right.
const zero = Number(as('SUPER', `select count(*) from ballots b join matches m on m.id = b.match_id where m.tournament_id = '${T_ID}' and p_score = 0 and d_score = 0`));
expect('app ballots have their totals filled in by the server', zero === 0, `${zero} ballots with 0-0`);

// ---------- 6. Elimination rounds ----------
reload();
data = load(director);
const seedsView = prelimStandings(t, data.matches, data.ballots);
expect('prelim standings list all 16 teams that played (Granite keeps its two rounds)', seedsView.length === 16, String(seedsView.length));
// The 3rd seed withdraws before the quarterfinals: the 9th team should break in its place.
const thirdSeed = seedsView.filter((x) => x.teamId !== `team-Granite-0-${T_ID}`)[2].teamId;
const ninth = seedsView.filter((x) => x.teamId !== `team-Granite-0-${T_ID}` && x.teamId !== thirdSeed)[7].teamId;
const thirdReg = data.registrations.find((r) => r.tournamentId === T_ID && r.teamId === thirdSeed)!;
expect('a seeded team withdraws before the elimination rounds', tryIt(() => save(coach[teamSchool[thirdSeed]], 'registrations', { ...thirdReg, status: 'withdrawn' })) === null);
for (let round = t.prelimRounds + 1; round <= lastRound(t); round++) {
  data = load(director);
  const eligible = data.registrations.filter((r) => r.tournamentId === T_ID && r.status === 'approved').map((r) => r.teamId);
  const draw = elimDraw(t, round, data.matches, data.ballots, eligible);
  if (round === t.prelimRounds + 1) {
    const inIt = draw.pairs.flatMap((p) => [p.pTeamId, p.dTeamId]);
    expect('the withdrawn seed is not in the bracket', !inIt.includes(thirdSeed));
    expect('the next team breaks in its place', inIt.includes(ninth));
    expect('Granite (withdrew in prelims) is not in the bracket', !inIt.includes(`team-Granite-0-${T_ID}`));
  }
  expect(`${roundName(t, round)}: draw ready`, !draw.blocked, draw.blocked ?? '');
  if (draw.blocked) break;
  const fresh: Match[] = draw.pairs.map((p, i) => ({ id: `m-${round}-${i}-${T_ID}`, tournamentId: T_ID, round, startsAt: `${end}T${String(8 + (round - 4) * 2).padStart(2, '0')}:00`, courtroom: `Courtroom ${String.fromCharCode(65 + i)}`, pTeamId: p.pTeamId, dTeamId: p.dTeamId, judgeIds: [], winnerTeamId: null }));
  for (const m of autoAssign(round, t, { ...data, matches: [...data.matches, ...fresh] })) {
    const e = tryIt(() => save(director, 'matches', m));
    if (e) expect(`${roundName(t, round)}: post trial`, false, e);
  }
  data = load(director);
  for (const [i, m] of data.matches.filter((x) => x.tournamentId === T_ID && x.round === round).entries()) scoreTrial(m, i === 0);
  data = load(director);
  for (const m of data.matches.filter((x) => x.tournamentId === T_ID && x.round === round)) {
    const o = elimOutcome(m, data.ballots, t.ballotsPerRound);
    expect(`${roundName(t, round)}: ${m.courtroom} has a winner`, !!o.winner, JSON.stringify(o));
  }
  save(director, 'tournaments', { ...reload(), ballotsReturnedThrough: round });
}

// ---------- 6b. Things that go wrong on the day ----------
{
  data = load(director);
  const r1 = data.matches.find((m) => m.tournamentId === T_ID && m.round === 1)!;
  const someCoach = coach[teamSchool[r1.pTeamId]];
  expect('a coach cannot enter a ballot for their own trial', tryIt(() => save(someCoach, 'ballots', { id: `fake-${r1.id}`, matchId: r1.id, judge: 'Me', judgeId: someCoach, source: 'app', sheet: { p: Array(11).fill(10), d: Array(11).fill(1) }, comments: null, pScore: 0, dScore: 0, enteredBy: someCoach, enteredAt: '2027-01-22T12:00' })) !== null);
  const stranger = judges.find((j) => !r1.judgeIds.includes(j))!;
  expect('a judge not on the trial cannot score it', tryIt(() => save(stranger, 'ballots', { id: `${r1.id}-${stranger}`, matchId: r1.id, judge: 'X', judgeId: stranger, source: 'app', sheet: { p: Array(11).fill(9), d: Array(11).fill(9) }, comments: null, pScore: 0, dScore: 0, enteredBy: stranger, enteredAt: '2027-01-22T12:00' })) !== null);
  const del = tryIt(() => as(director, `delete from matches where id = '${r1.id}'`));
  expect('a scored trial cannot be deleted', del !== null || select(director, 'matches', `id = '${r1.id}'`).length === 1, del ?? 'deleted');
  const outB = Object.keys(teamSchool).find((x) => teamSchool[x] === 'Pinecrest')!;
  const swap = tryIt(() => save(director, 'matches', { ...r1, pTeamId: outB }));
  expect('a scored trial keeps its teams', swap !== null || (select(director, 'matches', `id = '${r1.id}'`)[0].pTeamId as string) === r1.pTeamId, swap ?? 'changed');
  const late = { id: `reg-late-${T_ID}`, tournamentId: T_ID, teamId: `team-Harbor-2-${T_ID}`, status: 'pending', contactName: 'x', contactEmail: 'x@sim.test', submittedBy: coach.Harbor, createdAt: '2027-01-22T10:00' };
  expect('no new entries once the competition has started', tryIt(() => save(coach.Harbor, 'registrations', late)) !== null);
  const anyJudge = judges[3];
  expect('a judge cannot change pairings', tryIt(() => save(anyJudge, 'matches', { ...r1, courtroom: 'Judge moved it' })) !== null || select(director, 'matches', `id = '${r1.id}'`)[0].courtroom !== 'Judge moved it');
  expect('a student cannot post a bulletin', tryIt(() => save(students[r1.pTeamId][0], 'bulletins', { id: `b-stu-${T_ID}`, level: 'law_school', tournamentId: T_ID, caseId: null, kind: 'schedule', title: 'Fake', body: 'Round moved', postedAt: '2027-01-22T10:00', postedBy: students[r1.pTeamId][0] })) !== null);
  expect('a coach cannot publish results', tryIt(() => save(coach.Cedar, 'tournaments', { ...reload(), resultsPublished: true })) !== null || !(select(director, 'tournaments', `id = '${T_ID}'`)[0].resultsPublished));
  expect('a coach cannot add themselves as a director', tryIt(() => save(coach.Cedar, 'tournaments', { ...reload(), directorIds: [...t.directorIds, coach.Cedar] })) !== null || !(select(director, 'tournaments', `id = '${T_ID}'`)[0].directorIds as string[]).includes(coach.Cedar));
  const corrected = select(director, 'ballots', `match_id = '${r1.id}'`)[0];
  expect('the director can still correct a ballot mid-competition', tryIt(() => save(director, 'ballots', { ...corrected, comments: { overall: 'Corrected by the tab room' } })) === null);
}

// ---------- 7. Publish and check every seat agrees ----------
data = load(director);
const dirPlaces = finalPlaces(t, data.matches, data.ballots);
expect('one champion', dirPlaces.filter((p) => p.place === 1).length === 1);
expect('two semifinal losers share 3rd', dirPlaces.filter((p) => p.place === 3).length === 2, JSON.stringify(dirPlaces.slice(0, 6)));
const leaked = load(outsider).ballots.filter((b) => data.matches.some((m) => m.id === b.matchId && m.tournamentId === T_ID));
expect('an outsider sees no ballots before publishing', leaked.length === 0, JSON.stringify(leaked.slice(0, 2)));
t = { ...reload(), resultsPublished: true, status: 'final' } as Tournament;
expect('director publishes results', tryIt(() => save(director, 'tournaments', t)) === null);
// Unpublish and publish again: the public view follows.
save(director, 'tournaments', { ...reload(), resultsPublished: false });
expect('unpublishing hides results again', load(outsider).ballots.filter((b) => b.matchId.endsWith(T_ID)).length === 0);
save(director, 'tournaments', { ...reload(), resultsPublished: true });
expect('republishing shows them again', load(outsider).ballots.filter((b) => b.matchId.endsWith(T_ID)).length > 0);
expect('a bulletin can be posted', tryIt(() => save(director, 'bulletins', { id: `b-${T_ID}`, level: 'law_school', tournamentId: T_ID, caseId: null, kind: 'results', title: 'Results posted', body: 'Final standings are in the app.', postedAt: '2027-01-23T18:00', postedBy: director })) === null);
for (const [label, who] of [['outsider', outsider], ['student', students[`team-Cedar-0-${T_ID}`][0]], ['judge', judges[5]], ['signed out', null]] as const) {
  const d = load(who);
  const tt = d.tournaments.find((x) => x.id === T_ID)!;
  if (!tt) {
    expect(`${label} sees the competition`, false);
    continue;
  }
  const places = finalPlaces(tt, d.matches, d.ballots);
  expect(`${label} sees the same final places as the director`, JSON.stringify(places) === JSON.stringify(dirPlaces), `${JSON.stringify(places.slice(0, 3))} vs ${JSON.stringify(dirPlaces.slice(0, 3))}`);
  const st = computeStandings(d.matches.filter((m) => m.tournamentId === T_ID && m.round <= tt.prelimRounds), d.ballots, 'ballots', { byes: tt.byes, ballotsPerRound: tt.ballotsPerRound });
  expect(`${label} sees full prelim standings`, st.length === 16, String(st.length));
}
expect('signed-out visitors cannot read ballot sheets', select(null, 'ballots').length === 0);
expect('signed-out visitors cannot read contact emails', select(null, 'registrations').length === 0);
// Finalize, then nothing changes.
t = { ...reload(), finalizedAt: '2027-01-23T19:00' } as Tournament;
expect('director finalizes', tryIt(() => save(director, 'tournaments', t)) === null);
const m0 = select(director, 'matches', `tournament_id = '${T_ID}'`)[0];
expect('after finalizing, the director cannot change a trial', tryIt(() => save(director, 'matches', { ...m0, courtroom: 'Late change' })) !== null);
const b0 = select(director, 'ballots', `match_id = '${m0.id}'`)[0];
expect('after finalizing, nobody can change a ballot', tryIt(() => save(director, 'ballots', { ...b0, pScore: 1 })) !== null);

// Notices: who heard what.
const counts = as('SUPER', `select string_agg(t || ' x' || c, ' | ' order by c desc) from (select regexp_replace(title, ':.*', '') t, count(*) c from notifications group by 1) x`);
console.log(`\nnotices sent: ${counts}`);
console.log(`\n${passes} passed, ${fails} failing`);
if (findings.length) console.log('\nFindings:\n- ' + findings.join('\n- '));
process.exitCode = fails ? 1 : 0;
