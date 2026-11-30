// Checks for results by email (worker/files.ts, worker/extract.ts, worker/sender.ts). Run with: npm run check:email
// No network: the Claude reading is replaced by a fixed one. The database rules are tested in supabase/tests.
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import PostalMime from 'postal-mime';
import { attachmentPart, docxToText, htmlToText, xlsxToText } from '../worker/files.ts';
import { contentFor, datesText, eventId, seasonOf, toDraft, type Reading } from '../worker/extract.ts';
import { isAutomatic, senderVerified } from '../worker/sender.ts';
import { computeElo } from '../src/lib/elo.ts';

// ---------- Seasons, dates, ids ----------
assert.deepEqual(seasonOf('2026-10-02'), { season: '2026-27', term: 'Fall' });
assert.deepEqual(seasonOf('2027-02-14'), { season: '2026-27', term: 'Spring' });
assert.deepEqual(seasonOf('2026-08-01'), { season: '2026-27', term: 'Fall' });
assert.deepEqual(seasonOf('2026-07-31'), { season: '2025-26', term: 'Spring' });
assert.deepEqual(seasonOf('1999-09-01'), { season: '1999-00', term: 'Fall' });
assert.equal(seasonOf('soon'), null);
assert.equal(datesText('2026-10-02', '2026-10-04'), 'October 2-4');
assert.equal(datesText('2027-03-29', '2027-04-03'), 'March 29-April 3');
assert.equal(datesText('2027-03-29', ''), 'March 29');
assert.equal(eventId('2026-27', 'Fall', "Queen's Bench & Bar Invitational!"), '2026-27-fall-queen-s-bench-and-bar-invitational');
assert.match(eventId('2026-27', 'Fall', 'x'.repeat(300)), /^[a-z0-9-]{3,120}$/);

// ---------- Sender checks ----------
const h = (pairs: [string, string][]) => pairs.map(([key, value]) => ({ key, value }));
assert.equal(senderVerified(h([['authentication-results', 'mx.cloudflare.net; dkim=pass header.d=law.edu; dmarc=pass header.from=law.edu']])), true);
assert.equal(senderVerified(h([['authentication-results', 'mx.cloudflare.net; dkim=fail; dmarc=fail header.from=law.edu']])), false);
// A sender can write their own Authentication-Results lower down; only Cloudflare's (the first) counts.
assert.equal(senderVerified(h([['authentication-results', 'mx.cloudflare.net; dmarc=fail'], ['authentication-results', 'mx.cloudflare.net; dmarc=pass']])), false);
assert.equal(senderVerified(h([['authentication-results', 'evil.example; dmarc=pass']])), false);
assert.equal(senderVerified([]), false);
assert.equal(isAutomatic('mailer-daemon@googlemail.com', []), true);
assert.equal(isAutomatic('coach@law.edu', h([['auto-submitted', 'auto-replied']])), true);
assert.equal(isAutomatic('coach@law.edu', h([['auto-submitted', 'no']])), false);
assert.equal(isAutomatic('coach@law.edu', h([['list-id', '<x.lists.example>']])), true);
assert.equal(isAutomatic('coach@law.edu', []), false);

// ---------- Opening files ----------
// A tiny .xlsx built by hand: shared strings, a number cell, an inline string, and a skipped column.
const xlsx = zipSync({
  'xl/workbook.xml': strToU8('<workbook><sheets><sheet name="Final &amp; Seeds" sheetId="1" r:id="rId1"/></sheets></workbook>'),
  'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>'),
  'xl/sharedStrings.xml': strToU8('<sst><si><t>Team</t></si><si><t>Finish</t></si><si><t>UCLA, Team 2</t></si><si><r><t>Fina</t></r><r><t>list</t></r></si></sst>'),
  'xl/worksheets/sheet1.xml': strToU8(
    '<worksheet><sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1"><v>3.5</v></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c></row>' +
      '<row r="3"><c r="A3" t="inlineStr"><is><t>Stetson</t></is></c><c r="B3" t="str"><v>Winner</v></c></row>' +
      '<row r="4"></row>' +
    '</sheetData></worksheet>',
  ),
});
assert.equal(xlsxToText(xlsx), '## Sheet: Final & Seeds\nTeam,Finish,,3.5\n"UCLA, Team 2",Finalist\nStetson,Winner');

const docx = zipSync({
  'word/document.xml': strToU8('<w:document><w:body><w:p><w:r><w:t>Champion: Stetson</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:t>UCLA</w:t></w:p></w:tc><w:tc><w:p><w:t>Finalist</w:t></w:p></w:tc></w:tr></w:tbl></w:body></w:document>'),
});
assert.match(docxToText(docx), /Champion: Stetson/);
assert.match(docxToText(docx), /UCLA\n \| Finalist/);
assert.equal(htmlToText('<table><tr><td>UCLA</td><td>Finalist</td></tr></table><p>A &amp; B</p>'), 'UCLA | Finalist |\nA & B');

assert.equal(attachmentPart('r.xlsx', 'application/octet-stream', xlsx).kind, 'text');
assert.equal(attachmentPart('r.pdf', 'application/pdf', strToU8('%PDF-1.4')).kind, 'pdf');
assert.equal(attachmentPart('bracket.JPG', 'image/jpeg', strToU8('x')).kind, 'image');
assert.equal(attachmentPart('old.xls', 'application/vnd.ms-excel', strToU8('x')).kind, 'skipped');
assert.equal(attachmentPart('broken.xlsx', 'application/octet-stream', strToU8('not a zip')).kind, 'skipped');
assert.equal(attachmentPart('virus.exe', 'application/x-msdownload', strToU8('MZ')).kind, 'skipped');

// ---------- A real-looking email, parsed the way the Worker does ----------
const csv = 'Team,Finish\nStetson,Champion\nUCLA 2,Runner-up\n';
const raw = [
  'Authentication-Results: mx.cloudflare.net; dkim=pass header.d=law.edu; dmarc=pass header.from=law.edu',
  'From: "Pat Director" <Pat@Law.edu>',
  'To: results@mocktrialcentral.com',
  'Subject: Harbor Invitational results',
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="b1"',
  '',
  '--b1',
  'Content-Type: text/plain; charset=utf-8',
  '',
  'Final results attached. October 2-4, 2026 in Tampa.',
  '--b1',
  'Content-Type: text/csv; name="results.csv"',
  'Content-Disposition: attachment; filename="results.csv"',
  'Content-Transfer-Encoding: base64',
  '',
  Buffer.from(csv).toString('base64'),
  '--b1--',
  '',
].join('\r\n');
const email = await PostalMime.parse(raw);
assert.equal(email.from?.address, 'Pat@Law.edu');
assert.equal(senderVerified(email.headers), true);
assert.equal(email.attachments.length, 1);
const part = attachmentPart(email.attachments[0].filename!, email.attachments[0].mimeType, new Uint8Array(email.attachments[0].content as ArrayBuffer));
assert.deepEqual(part, { kind: 'text', name: 'results.csv', text: csv });
const content = contentFor(email.subject!, email.text!, [part], ['Stetson', 'UCLA']);
const text = content.at(-1)!;
assert.ok(text.type === 'text' && text.text.includes('<known_schools>\nStetson\nUCLA\n</known_schools>') && text.text.includes(csv));

// ---------- From a reading to a record entry the ratings use ----------
const reading: Reading = {
  has_results: true,
  competition_name: 'Harbor Invitational',
  host: 'Harbor Law',
  city: 'Tampa, FL',
  start_date: '2026-10-02',
  end_date: '2026-10-04',
  teams: [
    { team_as_written: 'Stetson', school: 'Stetson', school_is_known: true, team_number: null, finish: 'winner', place: 1 },
    { team_as_written: 'UCLA Team 2', school: 'UCLA', school_is_known: true, team_number: 2, finish: 'finalist', place: 2 },
    { team_as_written: 'UCLA Team 1', school: 'UCLA', school_is_known: true, team_number: 1, finish: 'semifinalist', place: null },
    { team_as_written: 'Harbor Law', school: 'Harbor Law', school_is_known: false, team_number: null, finish: 'entered', place: null },
    { team_as_written: 'Third place: Mercer', school: 'Mercer', school_is_known: true, team_number: null, finish: 'place', place: 3 },
  ],
  notes: '',
};
const known = new Set(['Stetson', 'UCLA', 'Mercer']);
const d = toDraft(reading, known, 'law_school', '2026-10-05')!;
assert.equal(d.event.id, '2026-27-fall-harbor-invitational');
assert.equal(d.event.dates, 'October 2-4');
assert.equal(d.event.ord, 20261002);
assert.deepEqual(d.event.participants, ['Stetson', 'UCLA 2', 'UCLA 1', 'Harbor Law', 'Mercer']);
assert.deepEqual(d.event.results.map((r) => `${r.team}:${r.finish}:${r.place}`), ['Stetson:winner:1', 'UCLA 2:finalist:2', 'UCLA:semifinalist:null', 'Mercer:place:3']);
assert.equal(d.event.teamCount, 5);
assert.equal(d.event.schoolCount, 4);
assert.deepEqual(d.unmatched, ['Harbor Law']);
assert.equal(d.notes, '');
// It rates like any other record entry: the winner gains, the team that only took part loses.
const elo = computeElo([d.event]);
assert.ok(elo.get('Stetson')!.rating > elo.get('Mercer')!.rating && elo.get('Mercer')!.rating > elo.get('Harbor Law')!.rating);

// "1st place" alone is a win; no date falls back to the day it arrived, and says so.
const d2 = toDraft({ ...reading, start_date: '', end_date: '', teams: [{ ...reading.teams[0], finish: 'place', place: 1 }] }, known, 'law_school', '2027-02-10')!;
assert.equal(d2.event.results[0].finish, 'winner');
assert.equal(`${d2.event.season} ${d2.event.term}`, '2026-27 Spring');
assert.equal(d2.event.dates, null);
assert.equal(d2.event.ord, 99999999);
assert.match(d2.notes, /No date was found/);
assert.equal(toDraft({ ...reading, has_results: false }, known, 'law_school', '2026-10-05'), null);
assert.equal(toDraft({ ...reading, teams: [] }, known, 'law_school', '2026-10-05'), null);

console.log('email intake checks passed');
