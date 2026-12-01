// Simulator rounds (Trial Reps, practice.courtroomdrills.com) inside a competition's page.
//
// POST /api/sim/launch   The app sends the signed-in person's Supabase token and the competition id. The
//                        worker checks who they are and that they may run the round (sim_launch_info), then
//                        signs a one-use link valid for 10 minutes. The app shows that link in a frame, so the
//                        competitor never leaves this screen and never signs in to the simulator.
// POST /api/sim/results  The simulator posts each round's scores here, signed with the same shared secret.
//                        Stored in sim_results for the organizers. Competitors never see them.
//
// Secrets (Cloudflare dashboard > Worker > Settings > Variables and Secrets):
//   SIM_SHARED_SECRET          the same value as MTC_SHARED_SECRET on the simulator
//   SUPABASE_SERVICE_ROLE_KEY  already set for emailed results
// Optional variable: SIM_BASE_URL (default https://practice.courtroomdrills.com).

export interface SimEnv {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SIM_SHARED_SECRET?: string;
  SIM_BASE_URL?: string;
}

const DEFAULT_SUPABASE_URL = 'https://zneehljxwnwskcotnskb.supabase.co';
const DEFAULT_ANON_KEY = 'sb_publishable_2lvcs0CiEjvtqnUZSGf7Xg_xqjMK_KR';
const DEFAULT_SIM = 'https://practice.courtroomdrills.com';
const TOKEN_SECONDS = 300;
const MAX_SKEW_SECONDS = 600;

const enc = new TextEncoder();

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function b64url(bytes: Uint8Array) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmac(secret: string, data: Uint8Array) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, data as Uint8Array<ArrayBuffer>));
}

/** The simulator's launch token: base64url(JSON) + "." + base64url(HMAC-SHA256 of the first part). */
export async function signToken(claims: Record<string, unknown>, secret: string) {
  const body = b64url(enc.encode(JSON.stringify(claims)));
  return `${body}.${b64url(await hmac(secret, enc.encode(body)))}`;
}

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function launch(req: Request, env: SimEnv) {
  if (!env.SIM_SHARED_SECRET) return reply({ error: 'The simulator is not set up yet.' }, 503);
  const auth = req.headers.get('Authorization') || '';
  if (!/^Bearer \S+$/.test(auth)) return reply({ error: 'Sign in first.' }, 401);
  const { tournamentId } = ((await req.json().catch(() => ({}))) ?? {}) as { tournamentId?: string };
  if (!tournamentId) return reply({ error: 'Which competition?' }, 400);

  const url = env.SUPABASE_URL || DEFAULT_SUPABASE_URL;
  const anon = env.SUPABASE_ANON_KEY || DEFAULT_ANON_KEY;
  // Who is asking: Supabase checks the token.
  const ures = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: auth } });
  if (!ures.ok) return reply({ error: 'Your sign-in has expired. Sign in again.' }, 401);
  const user = (await ures.json()) as { id?: string; email?: string };
  if (!user.id || !user.email) return reply({ error: 'Your account has no email address.' }, 403);
  // May they run it: asked as them, so the database's own rule decides.
  const ires = await fetch(`${url}/rest/v1/rpc/sim_launch_info`, {
    method: 'POST',
    headers: { apikey: anon, Authorization: auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ t_id: tournamentId }),
  });
  if (!ires.ok) return reply({ error: 'Could not check your entry. Try again.' }, 502);
  const rows = (await ires.json()) as { code: string; name: string }[];
  if (!rows.length) {
    return reply({ error: 'This simulator round is for teams confirmed in this competition.' }, 403);
  }
  const now = Math.floor(Date.now() / 1000);
  const token = await signToken({
    sub: user.id, email: user.email, name: rows[0].name || '', comp: rows[0].code, tid: tournamentId,
    iat: now, exp: now + TOKEN_SECONDS, jti: crypto.randomUUID(),
  }, env.SIM_SHARED_SECRET);
  const base = (env.SIM_BASE_URL || DEFAULT_SIM).replace(/\/+$/, '');
  return reply({ url: `${base}/mtc/launch?t=${encodeURIComponent(token)}` });
}

interface SimResult {
  type?: string; session?: string; competition_code?: string; mtc_competition_id?: string | null;
  mtc_user_id?: string | null; status?: string | null; started_at?: string | null; ended_at?: string | null;
  plan?: string | null; score?: number | null; graded?: number | null; parts?: unknown[];
}

async function results(req: Request, env: SimEnv) {
  if (!env.SIM_SHARED_SECRET || !env.SUPABASE_SERVICE_ROLE_KEY) return reply({ error: 'not set up' }, 503);
  const ts = req.headers.get('X-TrialReps-Timestamp') || '';
  const sig = (req.headers.get('X-TrialReps-Signature') || '').toLowerCase();
  const raw = new Uint8Array(await req.arrayBuffer());
  if (!/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > MAX_SKEW_SECONDS) return reply({ error: 'stale' }, 401);
  const signed = new Uint8Array([...enc.encode(`${ts}.`), ...raw]);
  if (!sameText(hex(await hmac(env.SIM_SHARED_SECRET, signed)), sig)) return reply({ error: 'bad signature' }, 401);
  let r: SimResult;
  try {
    r = JSON.parse(new TextDecoder().decode(raw)) as SimResult;
  } catch {
    return reply({ error: 'not JSON' }, 400);
  }
  if (r.type !== 'trialreps.result' || !r.session || !r.mtc_competition_id || !r.competition_code) {
    return reply({ error: 'missing fields' }, 400);
  }
  const url = env.SUPABASE_URL || DEFAULT_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const h = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  // The competition must still be linked to this simulator competition.
  const t = await fetch(`${url}/rest/v1/tournaments?select=id&id=eq.${encodeURIComponent(r.mtc_competition_id)}` +
    `&sim_code=eq.${encodeURIComponent(r.competition_code.toUpperCase())}`, { headers: h });
  if (!t.ok) return reply({ error: 'lookup failed' }, 502);
  if (!((await t.json()) as unknown[]).length) return reply({ error: 'unknown competition' }, 404);
  const row = {
    session: r.session, tournament_id: r.mtc_competition_id, user_id: r.mtc_user_id || null,
    competition_code: r.competition_code.toUpperCase(), status: r.status ?? null,
    score: typeof r.score === 'number' ? r.score : null, graded: Number(r.graded) || 0,
    parts: Array.isArray(r.parts) ? r.parts : [], plan: r.plan ?? null,
    started_at: r.started_at ?? null, ended_at: r.ended_at ?? null, received_at: new Date().toISOString(),
  };
  const up = await fetch(`${url}/rest/v1/sim_results?on_conflict=session`, {
    method: 'POST',
    headers: { ...h, Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(row),
  });
  if (!up.ok) {
    console.error('sim results: store failed', up.status, await up.text());
    return reply({ error: 'store failed' }, 502);
  }
  return reply({ ok: true });
}

export async function handleSim(req: Request, env: SimEnv, pathname: string): Promise<Response | null> {
  if (pathname !== '/api/sim/launch' && pathname !== '/api/sim/results') return null;
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  try {
    return pathname === '/api/sim/launch' ? await launch(req, env) : await results(req, env);
  } catch (e) {
    console.error('sim failed', e);
    return reply({ error: 'Something went wrong. Try again.' }, 500);
  }
}
