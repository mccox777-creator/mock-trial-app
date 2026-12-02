// The public Mock Trial ELO Ratings FAQ (Chris, 2026-11-30): everyone except admins sees this instead of the math.
// The full method stays on the admin page; anyone who wants it can ask. Keep every answer true to src/lib/elo.ts,
// src/lib/closedCompetitions.ts and src/lib/elims.ts.
import { PROVISIONAL_UNDER, START, provisionalUnder } from './elo';
import { DIVISIONS_TEXT } from './divisions';
import type { Level } from './types';

export const RATINGS_FAQ: { q: string; a: string }[] = [
  {
    q: 'What are the Mock Trial ELO Ratings?',
    a: 'A rating for every law school mock trial program, built only from competition results. It works like the Elo ratings used in chess: a school gains points when its teams finish ahead of other schools’ teams and loses points when they finish behind. Beating a higher-rated school earns more, and losing to a lower-rated one costs more.',
  },
  {
    q: 'Where does every school start?',
    a: `At ${START}, at its first competition in the record. Strong programs climb above that and others settle below. A rating means most when you compare it with other schools’ ratings.`,
  },
  {
    q: 'Which results count?',
    a: 'Law school competitions from Spring 2023 onward: invitationals, regionals and national championships in the circuit results record. Competitions run in this app count automatically once they close with published results. Organizers can also email results to results@mocktrialcentral.com, and an admin checks each email before it counts.',
  },
  {
    q: 'How does a competition turn into rating points?',
    a: 'We use each competition’s final standings. Every team is compared with every team from another school: finishing ahead counts as a win and finishing behind counts as a loss. Teams that went out in the same round don’t count against each other, and a school’s own teams never count against each other.',
  },
  {
    q: 'What if a school sends more than one team?',
    a: 'Each team counts. The school’s rating moves by the average of its teams’ results, so a strong second team helps and a team that goes out early pulls the average down.',
  },
  {
    q: 'Does a big competition count more than a small one?',
    a: 'Only up to a point. Each competition is capped, so a 24-team event can’t move a rating three times as much as an 8-team one.',
  },
  {
    q: 'How is the winner of a trial decided?',
    a: 'For competitions run in this app, by ballots. If the ballots split, point differential decides, and only a trial that is dead even on both goes to the organizer. Those trial results set the final standings, and the standings are what the rating uses.',
  },
  {
    q: 'Do LSAT scores, GPA or US News rankings factor in?',
    a: 'No. Only competition results count.',
  },
  {
    q: 'What are the divisions and tiers?',
    a: `Divisions group schools by size, total JD enrollment from the ABA Standard 509 reports (${DIVISIONS_TEXT}), so a program can compare itself with peers its own size. Divisions are only for display: every school has one rating built from all its results, including wins and losses against bigger and smaller schools. Tiers show where a school sits within its division, from Tier 1 (top 5%) to Tier 5.`,
  },
  {
    q: 'Do recent results matter more?',
    a: 'Every new result moves the rating from where it stands, so a school that has improved climbs as it keeps winning. Older results are not deleted or discounted on a schedule. New programs move faster at first, and ratings move less once a school has a long record.',
  },
  {
    q: 'What is the “Last 3 terms” view?',
    a: `Recent form. It runs the same rules from scratch on only the current term and the two before it (this fall, last spring and the fall before), with every school starting again at ${START}. Results from the current term count as they come in. The main ratings use every result since Spring 2023.`,
  },
  {
    q: 'Why are some schools listed as provisional?',
    a: `A school with fewer than ${PROVISIONAL_UNDER} competitions in the record has a provisional rating that can still move a lot. Provisional schools are listed separately, without a rank or tier, so one good weekend can’t put a new program above established ones. A school joins the rankings once it has ${PROVISIONAL_UNDER} competitions.`,
  },
  {
    q: 'Do you have every trial from past competitions?',
    a: 'Not always. For many past competitions the public record lists only the finishers (winner, finalists, semifinalists and so on) and who took part, not every trial. In those cases a team counts as finishing ahead of the teams that placed below it. Going forward we are collecting full results from every competition.',
  },
  {
    q: 'Can a tiebreak look like a win?',
    a: 'Yes. If two teams had the same record and one finished higher on a tiebreak, the rating treats that as finishing ahead. The effect is a few points, and it evens out over later competitions.',
  },
  {
    q: 'What about competitions you don’t track?',
    a: 'A school that competes mostly at events missing from the record will have fewer results behind its rating, or none. Send us those results and the ratings update. Where the record has a gap, we fill only the empty places from another published ranking (TCPR) and mark them as such.',
  },
  {
    q: 'Does it rate this year’s team or the program?',
    a: 'The program. A school that graduates its best advocates can carry a high rating for a while, and an improving program can sit below where it belongs. Every new competition moves the rating, so it catches up as the school competes.',
  },
  {
    q: 'Are some ratings less certain than others?',
    a: `Yes. A school with only a few competitions can swing a lot, which is why schools with fewer than ${PROVISIONAL_UNDER} competitions are listed as provisional and not ranked yet.`,
  },
  {
    q: 'Does the strength of the field matter?',
    a: 'Yes, by design. Finishing ahead of a weak field earns little, and finishing behind a strong field costs little. Who a school beats matters more than how often it wins.',
  },
  {
    q: 'What about judging?',
    a: 'Ballots depend on judges, and no rating can remove that. Over many trials and competitions, a single unusual result matters less.',
  },
  {
    q: 'Why divisions by enrollment only?',
    a: 'JD enrollment is simple, public and the same for everyone. It doesn’t capture budget, coaching or how selective a program is, which is why the overall rating still compares every school with every other.',
  },
  {
    q: 'Are there known gaps in the data?',
    a: 'A few. One result names “Loyola” without saying which Loyola, so it is rated separately until confirmed. Online competitions split into divisions are rated as one competition. Some lists of participating teams are incomplete, so a few schools may be missing from those events.',
  },
  {
    q: 'What doesn’t it measure?',
    a: 'Anything other than competition results. It says nothing about the quality of a school’s education, advocacy training or student experience. It is one tool, not a judgment of a program.',
  },
  {
    q: 'How do you know it’s accurate?',
    a: 'The same rules apply to every school. The ratings have been recalculated from scratch by a separate program with no differences, and they have been compared with other published law school mock trial rankings.',
  },
  {
    q: 'What if a result is missing or wrong?',
    a: 'Email the competition and the correct finish to results@mocktrialcentral.com. Once an admin confirms it, every rating after that competition is recalculated.',
  },
];

/** Questions that only make sense for the law school record (size divisions, LSAT, the TCPR backstop, known gaps). */
const LAW_ONLY = new Set([
  'Do LSAT scores, GPA or US News rankings factor in?',
  'What are the divisions and tiers?',
  'Why divisions by enrollment only?',
  'Are there known gaps in the data?',
  'How do you know it’s accurate?',
  'What about competitions you don’t track?',
]);

/** Answers that change outside law school. Same rules, different record and groups. */
const OTHER: Record<Exclude<Level, 'law_school'>, Record<string, string>> = {
  collegiate: {
    'What are the Mock Trial ELO Ratings?':
      'A rating for every collegiate mock trial program, built only from competition results. It works like the Elo ratings used in chess: a school gains points when its teams finish ahead of other schools’ teams and loses points when they finish behind. Beating a higher-rated school earns more, and losing to a lower-rated one costs more.',
    'Which results count?':
      'Collegiate competitions in the record. Competitions run in this app count automatically once they close with published results. Organizers can also email results to results@mocktrialcentral.com, and an admin checks each email before it counts. Past results are being added, and every rating is recalculated when they are.',
    'What is the “Last 3 terms” view?': `Recent form. It runs the same rules from scratch on only the current term and the two before it, with every school starting again at ${START}. Results from the current term count as they come in.`,
  },
  high_school: {
    'What are the Mock Trial ELO Ratings?':
      'A rating for every high school mock trial program, built only from competition results. It works like the Elo ratings used in chess: a school gains points when its teams finish ahead of other schools’ teams and loses points when they finish behind. Beating a higher-rated school earns more, and losing to a lower-rated one costs more. Ratings are for schools only: no student is ever named.',
    'Which results count?':
      'High school competitions in the record: invitationals, district and state championships. Competitions run in this app count automatically once they close with published results. Organizers can also email results to results@mocktrialcentral.com, and an admin checks each email before it counts. Past results are being added, and every rating is recalculated when they are.',
    'What is the “Last 3 terms” view?': `Recent form. It runs the same rules from scratch on only the current term and the two before it, with every school starting again at ${START}. Results from the current term count as they come in.`,
  },
};

const STATE_QS: Record<Exclude<Level, 'law_school'>, { q: string; a: string }[]> = {
  collegiate: [
    {
      q: 'Why can I filter by state?',
      a: 'So a program can compare itself with its neighbors. The national list compares every school with every other; a state filter only narrows the list. A school’s state comes from its listing in the app, or from where it competes most.',
    },
  ],
  high_school: [
    {
      q: 'Why are schools listed by state?',
      a: 'High school mock trial runs state by state, with each state’s own case and championship, so each state has its own list. A school’s rating still counts every competition it entered, including invitationals out of state. A school’s state comes from its listing in the app, or from where it competes most.',
    },
    {
      q: 'Are students named anywhere?',
      a: 'No. High school rosters, awards and student records are never public. Only the organizer and the team itself see them.',
    },
  ],
};

/** The FAQ for one circuit. */
export function ratingsFaq(level: Level): { q: string; a: string }[] {
  if (level === 'law_school') return RATINGS_FAQ;
  const over = OTHER[level];
  const min = provisionalUnder(level);
  const out = RATINGS_FAQ.filter((f) => !LAW_ONLY.has(f.q)).map((f) => ({
    q: f.q,
    // High school ranks after fewer competitions than law school and college.
    a: (over[f.q] ?? f.a).replaceAll(`${PROVISIONAL_UNDER} competitions`, `${min} competitions`).replaceAll(`has ${PROVISIONAL_UNDER}`, `has ${min}`),
  }));
  // Put the state questions after the provisional one.
  const at = out.findIndex((f) => f.q === 'Why are some schools listed as provisional?') + 1;
  out.splice(at, 0, ...STATE_QS[level]);
  return out;
}
