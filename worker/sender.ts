// Who sent an emailed result, and whether it's worth answering. Kept apart so scripts/check-email.ts can test it.

/**
 * Cloudflare checks SPF, DKIM and DMARC before calling the Worker and puts its verdict in the FIRST
 * Authentication-Results header, from mx.cloudflare.net. Headers lower down were written by the sender and can't
 * be trusted. Verified = DMARC passed, so the From address is really who sent it.
 */
export function senderVerified(headers: { key: string; value: string }[]): boolean {
  const first = headers.find((h) => h.key.toLowerCase() === 'authentication-results');
  if (!first) return false;
  const v = first.value.trim().toLowerCase();
  return v.startsWith('mx.cloudflare.net') && /\bdmarc=pass\b/.test(v);
}

/** Bounces, out-of-office replies and mailing-list robots get no reply (that's how mail loops start). */
export function isAutomatic(from: string, headers: { key: string; value: string }[]): boolean {
  const get = (k: string) => headers.find((h) => h.key.toLowerCase() === k)?.value.toLowerCase() ?? '';
  const auto = get('auto-submitted');
  return (
    (!!auto && auto !== 'no') ||
    /^(mailer-daemon|postmaster|no-?reply|bounce)/i.test(from) ||
    ['bulk', 'junk', 'list', 'auto_reply'].includes(get('precedence')) ||
    !!get('x-autoreply') ||
    !!get('x-autorespond') ||
    !!get('list-id')
  );
}
