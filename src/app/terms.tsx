import { Body, Card, H1, H2, Screen } from '../components/ui';
import { PRIVACY_CONTACT } from './privacy';

/** Terms of use. Everyone agrees to these when they sign in (App Store guideline 1.2). Also at app.mocktrialcentral.com/terms. */
const SECTIONS: { title: string; body: string[] }[] = [
  {
    title: 'Using Mock Trial Central',
    body: [
      'Mock Trial Central is for running and following mock trial competitions. By signing in you agree to these terms and to the privacy notice.',
      'Use your real name and keep your account to yourself. Organizers are approved by a site admin before their competitions are listed.',
    ],
  },
  {
    title: 'No tolerance for objectionable content',
    body: [
      'Competition chat, bulletins, competitions, case files and anything else you post must be about mock trial.',
      'There is no tolerance for abusive, harassing, threatening, hateful, sexual or violent content, spam, impersonation, or fake competitions. Never post anything that targets or endangers a student.',
      'The site admins review every report within 24 hours. They remove content that breaks these rules and remove the account of anyone who posted it.',
    ],
  },
  {
    title: 'Reporting and blocking',
    body: [
      'Tap Report under any message, bulletin or competition to send it to the site admins.',
      'Tap Block this person to stop seeing their messages and posts right away. Blocking also tells the site admins. You can unblock people on the Me tab.',
    ],
  },
  {
    title: 'Your account',
    body: [
      'You can delete your account at any time from the Me tab (Delete my account).',
      'We can suspend or remove accounts that break these terms.',
      `Questions: ${PRIVACY_CONTACT}.`,
    ],
  },
];

export default function Terms() {
  return (
    <Screen>
      <H1>Terms of use</H1>
      {SECTIONS.map((s) => (
        <Card key={s.title}>
          <H2>{s.title}</H2>
          {s.body.map((b) => (
            <Body key={b}>{b}</Body>
          ))}
        </Card>
      ))}
    </Screen>
  );
}
