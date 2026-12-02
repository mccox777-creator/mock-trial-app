// Fictional sample season used in demo mode (no backend configured).
// Every school, team, and case here is invented.
import type { AppData, Award, AwardKind, Ballot, Match, Program, RosterEntry, Team, Tournament, TrialRole } from './types';
import { mulberry32, pairingSettings, suggestPairings } from './scoring';

const DEMO_DIRECTOR = 'demo-director';

const programs: Program[] = [
  ['lakeshore', 'Lakeshore School of Law', 'Midwest'],
  ['ridgeview', 'Ridgeview University College of Law', 'Southeast'],
  ['harbor', 'Harbor City Law School', 'Northeast'],
  ['pinecrest', 'Pinecrest Law Center', 'West'],
  ['sterling', 'Sterling College of Law', 'Southwest'],
  ['granite', 'Granite State School of Law', 'Northeast'],
].map(([id, name, region]) => ({ id, name, region, level: 'law_school' as const }));

const teams: Team[] = programs.flatMap((p) =>
  ['A', 'B'].map((suffix) => ({
    id: `${p.id}-${suffix.toLowerCase()}`,
    programId: p.id,
    name: `${p.name.split(' ')[0]} ${suffix}`,
    level: 'law_school' as const,
  })),
);

// Hidden "strength" so sample results look like a real season.
const strength: Record<string, number> = {
  'lakeshore-a': 6, 'harbor-a': 5, 'ridgeview-a': 5, 'pinecrest-a': 4, 'sterling-a': 3, 'granite-a': 3,
  'lakeshore-b': 2, 'harbor-b': 2, 'ridgeview-b': 1, 'pinecrest-b': 1, 'sterling-b': 0, 'granite-b': 0,
};

function tournament(t: Partial<Tournament> & Pick<Tournament, 'id' | 'name' | 'startDate' | 'endDate' | 'status'>): Tournament {
  return {
    level: 'law_school',
    hostProgramId: null,
    hostName: '',
    city: '',
    venue: '',
    registrationDeadline: t.startDate,
    teamCap: 16,
    entryFee: 350,
    prelimRounds: 4,
    ballotsPerRound: 3,
    sideConstraint: 'alternate',
    pairingMethod: 'power',
    powerStyle: 'high_high',
    bracketed: false,
    avoidSameSchool: true,
    randomRounds: 1,
    entryType: 'open',
    requireApproval: true,
    caseId: null,
    description: '',
    rules: { ...COMMON_RULES },
    rankBy: 'ballots',
    chatReplies: true,
    scoring: { max: 10, parts: ['opening', 'direct', 'witness', 'cross', 'closing'], extra: [], comments: 'overall' },
    customRules: '',
    directorIds: [DEMO_DIRECTOR],
    witnessesPerSide: 3,
    resultsPublished: false,
    ballotsReturned: false,
    finalizedAt: null,
    createdAt: '2026-08-01T12:00:00',
    ...t,
  };
}

const COMMON_RULES = {
  woodshedding: true, woodsheddingMinutes: 30, inventionRule: true, negativeInference: true, fre: true, rebuttal: true,
  timeOpening: true, openingMinutes: 5, timeDirect: true, directMinutes: 25, timeCross: true, crossMinutes: 20, timeClosing: true, closingMinutes: 9,
  ownTimekeeper: true, noScouting: true, noCoachContact: true, rosterMin: true, rosterMinCount: 4, rosterMax: true, rosterMaxCount: 6,
};

const tournaments: Tournament[] = [
  tournament({
    id: 'harvest-invitational', name: 'Harvest Trial Invitational', status: 'final', resultsPublished: true, ballotsReturned: true, finalizedAt: '2026-10-19T10:00',
    hostProgramId: 'harbor', hostName: 'Harbor City Law School', city: 'Harbor City', venue: 'Harbor County Courthouse',
    startDate: '2026-10-16', endDate: '2026-10-18', registrationDeadline: '2026-09-25', caseId: 'state-v-delacroix',
    description: 'Four preliminary rounds, power-matched after Round 1. Awards for top four teams and best advocates.',
  }),
  tournament({
    id: 'great-lakes-cup', name: 'Great Lakes Advocacy Cup', status: 'final', resultsPublished: true, ballotsReturned: true,
    hostProgramId: 'lakeshore', hostName: 'Lakeshore School of Law', city: 'Lakeshore', venue: 'Lakeshore Federal Building',
    startDate: '2026-11-13', endDate: '2026-11-15', registrationDeadline: '2026-10-23', caseId: 'state-v-delacroix', entryFee: 400,
    description: 'Criminal case. Three ballots per round from practitioner judges.',
  }),
  tournament({
    id: 'winter-classic', name: 'Winter Trial Classic', status: 'registration_open',
    hostProgramId: 'pinecrest', hostName: 'Pinecrest Law Center', city: 'Pinecrest', venue: 'Pinecrest Justice Center',
    startDate: '2027-01-22', endDate: '2027-01-24', registrationDeadline: '2026-12-18', caseId: 'harmon-v-pryce', teamCap: 12,
    description: 'Civil case released December 15. Two teams per school maximum.',
    rules: { ...COMMON_RULES, teamsPerSchool: true, teamsPerSchoolMax: 2, witnessChoice: true, witnessNotice: true, witnessNoticeMinutes: 15, anyGender: true, spectators: true },
    scoring: { max: 10, parts: ['opening', 'direct', 'witness', 'cross', 'closing'], extra: [], comments: 'both' },
    customRules: 'Teams check in at the clerk\'s desk 20 minutes before each round.',
  }),
  tournament({
    id: 'spring-championship', name: 'Spring Invitational Championship', status: 'registration_open',
    hostProgramId: 'ridgeview', hostName: 'Ridgeview University College of Law', city: 'Ridgeview', venue: 'Ridgeview Moot Courtrooms',
    startDate: '2027-03-12', endDate: '2027-03-14', registrationDeadline: '2027-02-12', caseId: 'harmon-v-pryce', teamCap: 16, entryFee: 450, entryType: 'invitational',
    description: 'Season-ending invitational. Top eight after prelims advance to a single-elimination bracket.',
    scoring: { max: 15, parts: ['pretrial', 'opening', 'direct', 'witness', 'cross', 'evidence', 'closing', 'professionalism'], extra: [], comments: 'both' },
    rules: { ...COMMON_RULES, woodsheddingMinutes: 45, pretrialMotion: true, jury: true, upperLevelOnly: true, recordingAllowed: true },
  }),
];

function playTournament(t: Tournament, teamIds: string[], seed: number, roundsToScore: number) {
  const matches: Match[] = [];
  const ballots: Ballot[] = [];
  const rand = mulberry32(seed);
  const days = [t.startDate, t.startDate, t.endDate, t.endDate];
  for (let round = 1; round <= t.prelimRounds; round++) {
    const { pairs } = suggestPairings({ ...pairingSettings(t), teamIds, round, priorMatches: matches, ballots, seed: seed + round, schoolOf: (id) => [...teams, ...otherCircuits.teams].find((x) => x.id === id)?.programId });
    pairs.forEach((p, i) => {
      const id = `${t.id}-r${round}-${i + 1}`;
      const hour = round % 2 === 1 ? '09:00' : '14:00';
      matches.push({ id, tournamentId: t.id, round, startsAt: `${days[round - 1] ?? t.endDate}T${hour}`, courtroom: `Courtroom ${String.fromCharCode(65 + i)}`, judgeIds: [], ...p });
      if (round > roundsToScore) return;
      for (let b = 1; b <= t.ballotsPerRound; b++) {
        const base = 92 + Math.floor(rand() * 10);
        let edge = Math.round(((strength[p.pTeamId] ?? 0) - (strength[p.dTeamId] ?? 0)) * 1.6 + (rand() - 0.5) * 12);
        if (edge === 0) edge = rand() < 0.5 ? 1 : -1; // judges rarely tie; keep the sample realistic
        ballots.push({
          id: `${id}-b${b}`, matchId: id, judge: `Ballot ${b}`, judgeId: null, source: 'paper', sheet: null,
          pScore: base + Math.ceil(edge / 2), dScore: base - Math.floor(edge / 2),
          enteredBy: DEMO_DIRECTOR, enteredAt: `${days[round - 1]}T18:00`,
        });
      }
    });
  }
  return { matches, ballots };
}

// A small fictional collegiate and high school season, so demo mode shows those circuits too: five finished
// competitions each (enough to rank every school) and one open for registration. Schools are listed with a state,
// which is how those circuits group the ratings.
const otherCircuits = (() => {
  const defs = [
    {
      level: 'collegiate' as const, key: 'col', host: 'University',
      schools: [['Lakeshore University', 'IL', 6], ['Ridgeview College', 'IL', 4], ['Harbor State University', 'TX', 5], ['Pinecrest University', 'TX', 2], ['Sterling College', 'OH', 3], ['Granite University', 'OH', 1], ['Bayside University', 'CA', 4], ['Summit College', 'CA', 0]],
      names: ['Autumn Classic', 'Prairie Invitational', 'Lone Star Open', 'Buckeye Challenge', 'Winter Regional'],
      next: 'Spring Championship Series',
    },
    {
      level: 'high_school' as const, key: 'hs', host: 'High School',
      schools: [['Lakeshore High School', 'TX', 6], ['Ridgeview Academy', 'TX', 4], ['Harbor Prep', 'TX', 3], ['Pinecrest High School', 'TX', 1], ['Sterling High School', 'GA', 5], ['Granite Hills High School', 'GA', 2], ['Oak Park High School', 'GA', 3], ['Bayside High School', 'GA', 0]],
      names: ['Fall Scrimmage', 'County Invitational', 'District Qualifier', 'Peach State Classic', 'Regional Championship'],
      next: 'State Championship',
    },
  ];
  const progs: Program[] = [];
  const tms: Team[] = [];
  const ts: Tournament[] = [];
  for (const d of defs) {
    for (const [name, state, power] of d.schools as [string, string, number][]) {
      const id = `${d.key}-${name.toLowerCase().replace(/[^a-z]+/g, '-')}`;
      progs.push({ id, name, region: state, level: d.level });
      tms.push({ id: `${id}-a`, programId: id, name: `${name.split(' ')[0]} A`, level: d.level });
      strength[`${id}-a`] = power;
    }
    d.names.forEach((name, i) => {
      const day = `2026-${String(9 + Math.floor(i / 2)).padStart(2, '0')}-${i % 2 ? '20' : '06'}`;
      ts.push(tournament({
        id: `${d.key}-${i + 1}`, level: d.level, name, status: 'final', resultsPublished: true, ballotsReturned: true, finalizedAt: `${day}T20:00`,
        hostName: `${(d.schools[i] as string[])[0]}`, city: (d.schools[i] as string[])[1], startDate: day, endDate: day, prelimRounds: 3, ballotsPerRound: 3,
        rules: { ...COMMON_RULES, inventionRule: false, fre: false }, description: 'Fictional sample competition.',
      }));
    });
    ts.push(tournament({
      id: `${d.key}-next`, level: d.level, name: d.next, status: 'registration_open', hostName: (d.schools[0] as string[])[0], city: (d.schools[0] as string[])[1],
      startDate: '2027-02-19', endDate: '2027-02-20', registrationDeadline: '2027-01-29', teamCap: 16, entryFee: d.level === 'high_school' ? 150 : 300,
      description: 'Fictional sample competition, open for registration.',
    }));
  }
  return { programs: progs, teams: tms, tournaments: ts };
})();

const harvest = playTournament(tournaments[0], teams.slice(0, 10).map((t) => t.id), 101, 4);
const lakes = playTournament(tournaments[1], teams.map((t) => t.id), 202, 4);
const otherPlayed = otherCircuits.tournaments
  .filter((t) => t.status === 'final')
  .map((t, i) => playTournament(t, otherCircuits.teams.filter((x) => x.level === t.level).map((x) => x.id), 300 + i * 17, 3));

// Invented rosters: one coach per school and six students per team, the same people at both fall competitions.
const FIRST = ['Avery', 'Jordan', 'Riley', 'Morgan', 'Casey', 'Quinn', 'Rowan', 'Emerson', 'Parker', 'Sasha', 'Devon', 'Reese'];
const LAST = ['Hale', 'Okoro', 'Lindqvist', 'Marsh', 'Tran', 'Delgado', 'Pryor', 'Abbott', 'Kaur', 'Whitaker', 'Moreau', 'Ellison'];
const COACHES: Record<string, string> = {
  lakeshore: 'Prof. Helen Marsh', ridgeview: 'Prof. Daniel Ocampo', harbor: 'Prof. Grace Whitfield',
  pinecrest: 'Prof. Tomas Reyes', sterling: 'Prof. Nadia Brooks', granite: 'Prof. Victor Lane',
};
function studentsOf(teamIndex: number) {
  return [0, 1, 2, 3, 4, 5].map((k) => ({
    name: `${FIRST[(teamIndex * 5 + k) % FIRST.length]} ${LAST[(teamIndex * 7 + k * 5) % LAST.length]}`,
    classYear: (k % 3 === 0 ? '2L' : '3L') as '2L' | '3L',
  }));
}
// Students 0-2 are attorneys (one side each, plus a swing), 3-5 witnesses.
const SAMPLE_ROLES: TrialRole[][] = [['p_attorney'], ['d_attorney'], ['p_attorney', 'd_attorney'], ['p_witness'], ['d_witness'], ['p_witness', 'd_witness']];
function rosterFor(tid: string, list: Team[]): RosterEntry[] {
  return list.flatMap((team) => {
    const reg = `reg-${tid}-${team.id}`;
    const base = { tournamentId: tid, registrationId: reg, teamId: team.id };
    return [
      { ...base, id: `ro-${tid}-${team.id}-c`, name: COACHES[team.programId], role: 'coach' as const, classYear: null, roles: [] },
      ...studentsOf(teams.indexOf(team)).map((st, k) => ({ ...base, id: `ro-${tid}-${team.id}-${k}`, name: st.name, role: 'student' as const, classYear: st.classYear, roles: SAMPLE_ROLES[k] })),
    ];
  });
}
const rosterEntries = [...rosterFor('harvest-invitational', teams.slice(0, 10)), ...rosterFor('great-lakes-cup', teams)];
function awardsFor(tid: string, picks: [AwardKind, string, number][]): Award[] {
  return picks.map(([kind, teamId, k], i) => {
    const entry = rosterEntries.find((r) => r.id === `ro-${tid}-${teamId}-${k}`)!;
    const place = picks.slice(0, i).filter((p) => p[0] === kind).length + 1;
    return { id: `aw-${tid}-${i}`, tournamentId: tid, kind, label: '', place, teamId, recipient: entry.name, rosterEntryId: entry.id };
  });
}
const awards = [
  ...awardsFor('harvest-invitational', [
    ['best_advocate', 'lakeshore-a', 0], ['best_advocate', 'harbor-a', 1], ['best_advocate', 'ridgeview-a', 2],
    ['best_witness', 'harbor-a', 4], ['best_witness', 'lakeshore-a', 5], ['best_witness', 'pinecrest-a', 3],
  ]),
  ...awardsFor('great-lakes-cup', [
    ['best_advocate', 'lakeshore-a', 0], ['best_advocate', 'ridgeview-a', 1], ['best_advocate', 'harbor-b', 2],
    ['best_witness', 'lakeshore-a', 5], ['best_witness', 'sterling-a', 4], ['best_witness', 'harbor-a', 4],
    ['best_opening', 'ridgeview-a', 0], ['best_closing', 'lakeshore-a', 1],
  ]),
];

export const sampleData: AppData = {
  programs: [...programs, ...otherCircuits.programs],
  teams: [...teams, ...otherCircuits.teams],
  tournaments: [...tournaments, ...otherCircuits.tournaments],
  registrations: [
    ...otherCircuits.tournaments.filter((t) => t.status === 'final').flatMap((t) =>
      otherCircuits.teams.filter((x) => x.level === t.level).map((team) => ({
        id: `reg-${t.id}-${team.id}`, tournamentId: t.id, teamId: team.id, status: 'approved' as const,
        contactName: 'Team coach', contactEmail: 'coach@example.edu', submittedBy: 'demo-coach', createdAt: '2026-08-20T10:00',
      })),
    ),
    ...[
      ['harvest-invitational', teams.slice(0, 10)],
      ['great-lakes-cup', teams],
    ].flatMap(([tid, list]) =>
      (list as Team[]).map((team) => ({
        id: `reg-${tid}-${team.id}`, tournamentId: tid as string, teamId: team.id, status: 'approved' as const,
        contactName: 'Team coach', contactEmail: 'coach@example.edu', submittedBy: 'demo-coach', createdAt: '2026-09-01T10:00',
      })),
    ),
    ...['lakeshore-a', 'harbor-a', 'ridgeview-a', 'sterling-a', 'granite-b'].map((teamId, i) => ({
      id: `reg-winter-${teamId}`, tournamentId: 'winter-classic', teamId, status: (i < 4 ? 'approved' : 'pending') as 'approved' | 'pending',
      contactName: 'Team coach', contactEmail: 'coach@example.edu', submittedBy: 'demo-coach', createdAt: `2026-11-0${i + 2}T10:00`,
    })),
    {
      id: 'reg-spring-harbor-a', tournamentId: 'spring-championship', teamId: 'harbor-a', status: 'pending' as const,
      contactName: 'Team coach', contactEmail: 'coach@example.edu', submittedBy: 'demo-coach-2', createdAt: '2026-11-20T15:00',
      note: 'Harbor A finished second at the Harvest Invitational and would love a spot.',
    },
  ],
  judgeSignups: [
    ['demo-judge', 'Demo Judge', 'attorney', ''],
    ['sj-1', 'Hon. Rita Alvarez (sample)', 'judge', ''],
    ['sj-2', 'Marcus Webb (sample)', 'attorney', 'Lakeshore School of Law'],
    ['sj-3', 'Dana Okafor (sample)', 'attorney', ''],
    ['sj-4', 'Lena Petrov (sample)', 'alumni', 'Harbor City'],
    ['sj-5', 'Sam Whitfield (sample)', 'attorney', ''],
    ['sj-6', 'Priya Natarajan (sample)', 'judge', ''],
    ['sj-7', 'Owen Brandt (sample)', 'coach', 'Sterling'],
  ].map(([userId, name, background, conflicts], i) => ({
    id: `js-winter-${userId}`, tournamentId: 'winter-classic', userId, name, email: `${userId}@example.com`,
    background: background as 'attorney', rounds: [1, 2, 3, 4], conflicts, status: (i === 7 ? 'pending' : 'approved') as 'approved',
    createdAt: '2026-11-18T12:00',
  })),
  matches: [...harvest.matches, ...lakes.matches, ...otherPlayed.flatMap((x) => x.matches)],
  ballots: [...harvest.ballots, ...lakes.ballots, ...otherPlayed.flatMap((x) => x.ballots)],
  cases: [
    {
      id: 'state-v-delacroix', level: 'law_school', title: 'State v. Delacroix', docket: 'No. 2026-CR-0412', kind: 'criminal',
      summary: 'Arson and insurance fraud. The defendant, a restaurant owner, is accused of setting the fire that destroyed his struggling bistro. Three witnesses per side.',
      releaseAt: '2026-08-15T12:00', createdBy: DEMO_DIRECTOR,
    },
    {
      id: 'harmon-v-pryce', level: 'law_school', title: 'Harmon Logistics, Inc. v. Pryce', docket: 'No. 2026-CV-1187', kind: 'civil',
      summary: 'Breach of a non-compete and misappropriation of trade secrets after a dispatch manager leaves for a rival freight company.',
      releaseAt: '2026-12-15T12:00', createdBy: DEMO_DIRECTOR,
    },
  ],
  caseFiles: [
    { id: 'cf-1', caseId: 'state-v-delacroix', label: 'Full case packet', version: 'v1.0', url: null, addedAt: '2026-08-15T12:00' },
    { id: 'cf-2', caseId: 'state-v-delacroix', label: 'Exhibit 9, fire marshal diagram (corrected)', version: 'v1.1', url: null, addedAt: '2026-09-20T09:00' },
    { id: 'cf-3', caseId: 'harmon-v-pryce', label: 'Full case packet', version: 'v1.0', url: null, addedAt: '2026-11-20T09:00' },
  ],
  bulletins: [
    {
      id: 'bl-1', level: 'law_school', tournamentId: null, caseId: 'state-v-delacroix', kind: 'case',
      title: 'Case Bulletin 2: Exhibit 9 corrected',
      body: 'The scale on the fire marshal diagram was mislabeled. Replace Exhibit 9 with v1.1. No witness statements change.',
      postedAt: '2026-09-20T09:00', postedBy: DEMO_DIRECTOR,
    },
    {
      id: 'bl-2', level: 'law_school', tournamentId: 'great-lakes-cup', caseId: null, kind: 'results',
      title: 'Great Lakes Advocacy Cup results posted',
      body: 'Final standings and all ballots are in the app. Thank you to our 36 volunteer judges.',
      postedAt: '2026-11-15T19:30', postedBy: DEMO_DIRECTOR,
    },
    {
      id: 'bl-judges-spring', level: 'law_school', tournamentId: 'spring-championship', caseId: null, kind: 'judges_needed',
      title: 'Judges needed: Spring Invitational Championship', body: 'Ridgeview needs practitioner judges for four preliminary rounds, March 12 to 14. Sign up for the rounds you can make.',
      postedAt: '2026-11-26T15:00', postedBy: DEMO_DIRECTOR,
    },
    {
      id: 'bl-3', level: 'law_school', tournamentId: 'winter-classic', caseId: null, kind: 'schedule',
      title: 'Winter Trial Classic: registration closes December 18',
      body: 'Eight of twelve slots remain. Coaches can register directly from the tournament page.',
      postedAt: '2026-11-24T08:00', postedBy: DEMO_DIRECTOR,
    },
  ],
  messages: [
    { id: 'msg-1', tournamentId: 'winter-classic', channel: 'all', authorId: DEMO_DIRECTOR, authorName: 'Demo Director', authorRole: 'organizer', body: 'Welcome to the Winter Trial Classic. Check-in opens at 8:00 AM in the Justice Center lobby.', createdAt: '2026-11-20T09:00:00' },
    { id: 'msg-2', tournamentId: 'winter-classic', channel: 'all', authorId: 'demo-coach', authorName: 'Demo Coach', authorRole: 'coach', body: 'Is there parking at the Justice Center, or should teams use the garage on 3rd?', createdAt: '2026-11-20T10:15:00' },
    { id: 'msg-3', tournamentId: 'winter-classic', channel: 'all', authorId: DEMO_DIRECTOR, authorName: 'Demo Director', authorRole: 'organizer', body: 'Use the 3rd Street garage. We will validate parking at check-in.', createdAt: '2026-11-20T10:30:00' },
    { id: 'msg-4', tournamentId: 'winter-classic', channel: 'judges', authorId: DEMO_DIRECTOR, authorName: 'Demo Director', authorRole: 'organizer', body: 'Judges: a short orientation runs at 8:30 AM in Courtroom A, with the score sheet and comment guidelines.', createdAt: '2026-11-21T09:00:00' },
  ],
  recordings: [
    {
      id: 'rec-1', matchId: 'great-lakes-cup-r4-1', title: 'Round 4, Courtroom A (full trial)', provider: 'youtube',
      url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', visibility: 'coaches', uploadedBy: DEMO_DIRECTOR, createdAt: '2026-11-15T20:00',
    },
  ],
  rosterEntries,
  awards,
};

export const DEMO_USERS = {
  director: { id: DEMO_DIRECTOR, name: 'Demo Director', email: 'director@example.edu', teamIds: [], isAdmin: true, isOwner: true, adminLevel: 'all' as const, level: 'law_school' as const },
  judge: { id: 'demo-judge', name: 'Demo Judge', email: 'judge@example.com', teamIds: [], level: 'law_school' as const },
  coach: { id: 'demo-coach', name: 'Demo Coach', email: 'coach@example.edu', teamIds: ['lakeshore-a', 'lakeshore-b'], coachOf: ['lakeshore-a', 'lakeshore-b'], level: 'law_school' as const },
  competitor: { id: 'demo-competitor', name: 'Demo Competitor', email: 'student@example.edu', teamIds: ['lakeshore-a'], coachOf: [], level: 'law_school' as const },
};
