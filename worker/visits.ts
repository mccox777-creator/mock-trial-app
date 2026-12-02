// Page visits for the owner's Visitors page (migration 0019, owner_visit_stats).
//
// POST /api/visit  { path, referrer }  sent by the app on every page (web only) and by /visit.js on
//                  courtroomdrills.com. Optional "Authorization: Bearer <token>" from the app marks a signed-in visit.
// GET  /visit.js   the one-line tag for other sites:
//                  <script src="https://app.mocktrialcentral.com/visit.js" defer></script>
//
// Kept small on purpose: no cookies, no IP addresses stored. People are counted per day with a code made from
// the IP address, browser and date with a secret only this worker has, so it can't be traced back or followed
// across days. Visitors whose browser sends "Do Not Track" or "Global Privacy Control" are not counted, nor are bots.
// Needs SUPABASE_SERVICE_ROLE_KEY (already set for emailed results); without it, visits are silently skipped.

export interface VisitEnv {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}
interface Ctx {
  waitUntil(p: Promise<unknown>): void;
}

const DEFAULT_SUPABASE_URL = 'https://zneehljxwnwskcotnskb.supabase.co';
const DEFAULT_ANON_KEY = 'sb_publishable_2lvcs0CiEjvtqnUZSGf7Xg_xqjMK_KR';
/** Only these websites may send visits. */
const SITES = /^(?:[a-z0-9-]+\.)*(?:mocktrialcentral\.com|courtroomdrills\.com)$/;
const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python|java\/|go-http/i;
const KEEP_DAYS = 400;
const enc = new TextEncoder();

function cors(origin: string) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function hostOf(s: string | null | undefined) {
  try {
    return s ? new URL(s).hostname.toLowerCase() : '';
  } catch {
    return '';
  }
}

export function deviceOf(ua: string): 'phone' | 'tablet' | 'desktop' {
  if (/ipad|tablet|kindle|silk|playbook/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) return 'tablet';
  if (/mobi|iphone|ipod|android|phone/i.test(ua)) return 'phone';
  return 'desktop';
}

/** The page, without ?query or #hash, at most 300 characters. */
export function cleanPath(p: unknown) {
  const s = typeof p === 'string' ? p.split(/[?#]/)[0].trim() : '';
  return s.startsWith('/') ? s.slice(0, 300) : '/';
}

/** Another website's name only; links within the same site (or none) give null. */
export function cleanReferrer(ref: unknown, site: string) {
  const h = hostOf(typeof ref === 'string' ? ref : '').replace(/^www\./, '');
  if (!h || h === site.replace(/^www\./, '')) return null;
  return h.slice(0, 200);
}

async function dailyCode(secret: string, ip: string, ua: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const day = new Date().toISOString().slice(0, 10);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`visit|${day}|${ip}|${ua}`)));
  return [...sig.slice(0, 12)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function record(req: Request, env: VisitEnv, site: string, body: { path?: unknown; referrer?: unknown }) {
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!service) return;
  const url = env.SUPABASE_URL || DEFAULT_SUPABASE_URL;
  const ua = req.headers.get('User-Agent') || '';
  const ip = req.headers.get('CF-Connecting-IP') || '';
  const cf = (req as Request & { cf?: { country?: string } }).cf;

  // Signed in to the app: Supabase checks the token. Only the app sends one.
  let userId: string | null = null;
  const auth = req.headers.get('Authorization') || '';
  if (/^Bearer \S+$/.test(auth) && site.endsWith('mocktrialcentral.com')) {
    const res = await fetch(`${url}/auth/v1/user`, { headers: { apikey: env.SUPABASE_ANON_KEY || DEFAULT_ANON_KEY, Authorization: auth } });
    if (res.ok) userId = ((await res.json()) as { id?: string }).id ?? null;
  }

  const row = {
    site,
    path: cleanPath(body.path),
    referrer: cleanReferrer(body.referrer, site),
    country: (cf?.country || '').slice(0, 2).toUpperCase() || null,
    device: deviceOf(ua),
    visitor: await dailyCode(service, ip, ua),
    user_id: userId,
  };
  const headers = { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
  const res = await fetch(`${url}/rest/v1/page_visits`, { method: 'POST', headers, body: JSON.stringify(row) });
  if (!res.ok && res.status !== 404) console.error('visit not saved', res.status, await res.text().catch(() => ''));
  // Now and then, drop visits older than about 13 months.
  if (Math.random() < 0.002) {
    const cutoff = new Date(Date.now() - KEEP_DAYS * 86400000).toISOString();
    await fetch(`${url}/rest/v1/page_visits?at=lt.${cutoff}`, { method: 'DELETE', headers });
  }
}

/** The tag other sites add. Counts the first page and every page change in single-page sites. */
const SCRIPT = `(function(){try{
var n=navigator;if(n.globalPrivacyControl||n.doNotTrack==="1"||window.doNotTrack==="1")return;
var u="https://app.mocktrialcentral.com/api/visit",last=null,first=true;
function send(){var p=location.pathname;if(p===last)return;last=p;
var b=JSON.stringify({path:p,referrer:first?document.referrer:""});first=false;
try{fetch(u,{method:"POST",body:b,keepalive:true,mode:"cors",credentials:"omit",headers:{"Content-Type":"application/json"}}).catch(function(){})}catch(e){}}
var h=history,ps=h.pushState,rs=h.replaceState;
h.pushState=function(){var r=ps.apply(this,arguments);setTimeout(send,0);return r};
h.replaceState=function(){var r=rs.apply(this,arguments);setTimeout(send,0);return r};
addEventListener("popstate",send);
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",send);else send();
}catch(e){}})();`;

export async function handleVisits(req: Request, env: VisitEnv, ctx: Ctx, pathname: string): Promise<Response | null> {
  if (pathname === '/visit.js' || pathname === '/api/visit.js') {
    return new Response(SCRIPT, {
      headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'Access-Control-Allow-Origin': '*' },
    });
  }
  if (pathname !== '/api/visit') return null;

  const origin = req.headers.get('Origin') || '';
  const site = hostOf(origin);
  if (!site || !SITES.test(site)) return new Response(null, { status: 204 });
  const headers = cors(origin);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return new Response(null, { status: 405, headers });

  const ua = req.headers.get('User-Agent') || '';
  const dnt = req.headers.get('DNT') === '1' || req.headers.get('Sec-GPC') === '1';
  if (!dnt && ua && !BOTS.test(ua)) {
    const body = ((await req.json().catch(() => ({}))) ?? {}) as { path?: unknown; referrer?: unknown };
    ctx.waitUntil(record(req, env, site, body).catch((e) => console.error('visit failed', e)));
  }
  return new Response(null, { status: 204, headers });
}
