// results@mocktrialcentral.com: Cloudflare Email Routing hands every email sent there to this handler.
//
// 1. Checks the email is a real one (not an auto-reply, not too big, sender not flooding).
// 2. Saves the attachments in the private emailed-results storage bucket, so admins can check the original.
// 3. Has Claude read the results into a draft record entry, matching schools to the names already in the record.
// 4. Files the draft in the admins' review list (emailed_results). Chris chose (2026-11-29) that an admin approves
//    every emailed result; only then does it reach the record and the Mock Trial ELO Ratings.
// 5. Replies to the sender saying what was received and that it's waiting for review.
import PostalMime, { type Email } from 'postal-mime';
import bundledHistory from '../src/data/history-law-school.json';
import type { Level, PastEvent } from '../src/lib/types';
import { schoolOfTeam } from '../src/lib/history';
import { attachmentPart, htmlToText, MAX_TEXT, type Part } from './files';
import { isAutomatic, senderVerified } from './sender';
import { contentFor, readResults, toDraft, type Draft } from './extract';

export interface EmailEnv {
  SUPABASE_URL?: string;
  /** Secret (Cloudflare dashboard > Worker > Settings > Variables and Secrets): the Supabase service role / secret key. */
  SUPABASE_SERVICE_ROLE_KEY?: string;
  /** Secret: an Anthropic API key, for reading the results. */
  ANTHROPIC_API_KEY?: string;
}

export interface IncomingEmail {
  readonly from: string;
  readonly to: string;
  readonly headers: Headers;
  readonly raw: ReadableStream<Uint8Array>;
  readonly rawSize: number;
  setReject(reason: string): void;
  reply(message: { from: string; subject: string; text?: string; html?: string }): Promise<unknown>;
}

const DEFAULT_SUPABASE_URL = 'https://zneehljxwnwskcotnskb.supabase.co';
/** Emails bigger than this are turned away before anything is read. */
const MAX_EMAIL = 20 * 1024 * 1024;
/** One sender, per day. Organizers send one email per competition, maybe a correction. */
const PER_SENDER_PER_DAY = 10;
/** Everyone together, per day: a ceiling on what reading emails can cost. */
const ALL_PER_DAY = 100;
const SITE = 'https://app.mocktrialcentral.com';

// ---------- Small helpers ----------

/** Every school already in the record for this level: the record shipped with the app plus database rows. */
function knownSchools(level: Level, fromDb: string[]): string[] {
  const shipped = level === 'law_school' ? (bundledHistory as unknown as PastEvent[]) : [];
  const set = new Set<string>(fromDb);
  for (const e of shipped) {
    for (const r of e.results) set.add(r.school);
    for (const p of e.participants) set.add(schoolOfTeam(p));
  }
  return [...set].filter(Boolean).sort((a, b) => a.localeCompare(b));
}

async function streamToBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let n = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    n += value.length;
    if (n > MAX_EMAIL) throw new Error('too large');
  }
  const all = new Uint8Array(n);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  return all;
}

const attachmentBytes = (content: string | ArrayBuffer | Uint8Array) =>
  typeof content === 'string' ? new TextEncoder().encode(content) : content instanceof Uint8Array ? content : new Uint8Array(content);

// ---------- Supabase, as the service role ----------

class Db {
  constructor(private url: string, private key: string) {}
  private headers(extra: Record<string, string> = {}) {
    return { apikey: this.key, Authorization: `Bearer ${this.key}`, ...extra };
  }
  async rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${this.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(args),
    });
    if (!res.ok) throw new Error(`${name}: ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }
  async upload(path: string, bytes: Uint8Array, type: string) {
    const res = await fetch(`${this.url}/storage/v1/object/emailed-results/${path.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'POST',
      headers: this.headers({ 'Content-Type': type || 'application/octet-stream', 'x-upsert': 'false' }),
      body: bytes as Uint8Array<ArrayBuffer>,
    });
    if (!res.ok) throw new Error(`upload ${path}: ${res.status}`);
  }
}

// ---------- The handler ----------

export async function handleEmail(message: IncomingEmail, env: EmailEnv): Promise<void> {
  if (message.rawSize > MAX_EMAIL) {
    message.setReject('This email is over 20 MB. Please send the results as a smaller file, or paste them into the email.');
    return;
  }
  if (!env.SUPABASE_SERVICE_ROLE_KEY || !env.ANTHROPIC_API_KEY) {
    // Not set up yet: turn the email away so the sender knows it didn't go anywhere.
    message.setReject('This address is not accepting results yet.');
    console.error('email: SUPABASE_SERVICE_ROLE_KEY or ANTHROPIC_API_KEY is not set');
    return;
  }
  const db = new Db(env.SUPABASE_URL || DEFAULT_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);

  const raw = await streamToBytes(message.raw);
  const email: Email = await PostalMime.parse(raw);
  const fromAddress = (email.from?.address || message.from || '').trim().toLowerCase();
  const fromName = email.from?.name || '';
  const subject = (email.subject || '').slice(0, 500);
  const verified = senderVerified(email.headers);
  if (!fromAddress || isAutomatic(fromAddress, email.headers)) return; // dropped quietly

  const counts = await db.rpc<{ sender: number; all: number }>('emailed_results_today', { p_from: fromAddress });
  if (counts.sender >= PER_SENDER_PER_DAY || counts.all >= ALL_PER_DAY) {
    message.setReject('Too many emails today. Please try again tomorrow, or contact admin@courtroomdrills.com.');
    return;
  }

  // The sender's own circuit when they have an account (the database files it there too); law school otherwise, and the
  // owner can move it (move_emailed_result, migration 0020). Before 0020 runs the lookup fails and law school is used.
  const level: Level = (await db.rpc<Level | null>('sender_level', { p_from: fromAddress }).catch(() => null)) || 'law_school';
  const today = new Date().toISOString().slice(0, 10);
  const bodyText = (email.text?.trim() || htmlToText(email.html || '')).slice(0, MAX_TEXT);

  // Keep every file so an admin can compare the draft with what was sent.
  const stamp = `${today}/${crypto.randomUUID()}`;
  const files: { name: string; type: string; size: number; path: string | null }[] = [];
  const parts: Part[] = [];
  for (const [i, a] of (email.attachments ?? []).entries()) {
    if (a.disposition === 'inline' && a.mimeType.startsWith('image/') && (email.attachments?.length ?? 0) > 3) continue; // signature logos
    const name = (a.filename || `attachment-${i + 1}`).replace(/[^\w.\- ()]/g, '_').slice(0, 120);
    const bytes = attachmentBytes(a.content);
    let path: string | null = `${stamp}/${i + 1}-${name}`;
    try {
      await db.upload(path, bytes, a.mimeType);
    } catch (e) {
      console.error('email: could not save attachment', e);
      path = null;
    }
    files.push({ name, type: a.mimeType, size: bytes.length, path });
    parts.push(attachmentPart(name, a.mimeType, bytes));
  }

  const known = knownSchools(level, await db.rpc<string[]>('known_schools', { lvl: level }).catch(() => []));
  let draft: Draft | null = null;
  let readerNotes = '';
  try {
    const reading = await readResults(env.ANTHROPIC_API_KEY, contentFor(subject, bodyText, parts, known));
    if (reading) {
      draft = toDraft(reading, new Set(known), level, today);
      readerNotes = draft ? draft.notes : reading.notes || 'No results were found in this email.';
    } else readerNotes = 'The reader declined this email.';
  } catch (e) {
    console.error('email: reading failed', e);
    // Say why, so an admin can tell a key or billing problem from a bad email (the message never holds the key).
    const why = e instanceof Error ? e.message.replace(/sk-ant-[\w-]+/g, '[key]').slice(0, 400) : String(e).slice(0, 400);
    readerNotes = `The results could not be read automatically (${why}). Open the files to enter them by hand.`;
  }
  const skipped = parts.filter((p) => p.kind === 'skipped').map((p) => `${p.name}: ${(p as Extract<Part, { kind: 'skipped' }>).why}`);
  if (skipped.length) readerNotes = [readerNotes, `Not opened: ${skipped.join('; ')}`].filter(Boolean).join(' ');

  await db.rpc<number>('receive_emailed_result', {
    p: {
      level,
      fromAddress,
      fromName,
      fromVerified: verified,
      subject,
      bodyExcerpt: bodyText.slice(0, 20000),
      files,
      draft: draft?.event ?? null,
      unmatched: draft?.unmatched ?? [],
      readerNotes,
    },
  });

  // Tell the sender. Cloudflare only lets us reply to mail that passed DMARC, which is also the mail worth answering.
  if (!verified) return;
  const lines = draft
    ? [
        `Thanks. We received results for ${draft.event.name} (${draft.event.season} ${draft.event.term}, ${draft.event.teamCount} teams).`,
        '',
        'An admin will check them against what you sent before they count toward the Mock Trial ELO Ratings. You don\'t need to do anything else.',
        draft.unmatched.length ? `\nThese schools are new to the record, so we'll double-check the names: ${draft.unmatched.join(', ')}.` : '',
      ]
    : [
        'Thanks for your email. We couldn\'t find competition results in it, so nothing was added.',
        '',
        'Please send the final results (who won, the finalists, semifinalists and so on, and every team that competed) as pasted text, a spreadsheet, a PDF or a photo, with the competition\'s name and dates.',
      ];
  try {
    await message.reply({
      from: message.to,
      subject: subject.toLowerCase().startsWith('re:') ? subject : `Re: ${subject || 'Your results'}`,
      text: [...lines, '', `Mock Trial Central · ${SITE}`].join('\n'),
    });
  } catch (e) {
    console.error('email: reply failed', e);
  }
}
