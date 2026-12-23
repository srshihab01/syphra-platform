import crypto from 'node:crypto';
import { z } from 'zod';
import { getAdminAuth, getAdminRtdb, isAdminConfigured } from './shared/firebaseAdmin.ts';
import {
  getSessionSecret,
  handleFunctionError,
  jsonResponse,
  parseJsonBody,
  verifyCaller,
  verifyCookieOrigin,
  withServerTimeout,
} from './shared/securityHelpers.ts';

const COOKIE_NAME = 'sy_acct_ring';
const MAX_LINKED = 3;
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

interface RingEntry {
  uid: string;
  exp: number;
  linkedAt?: number;
}

const AccountActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('link') }),
  z.object({ action: z.literal('status') }),
  z.object({
    action: z.literal('switch'),
    targetUid: z.string().min(1).max(128),
  }),
  z.object({
    action: z.literal('unlink'),
    targetUid: z.string().min(1).max(128),
  }),
]);

function signPayload(payloadB64: string): string {
  return crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
}

function parseRingCookie(req: Request): RingEntry[] {
  const rawCookie = req.headers.get('cookie') || '';
  const match = rawCookie.match(new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`));
  if (!match) return [];
  const token = match[1].trim();
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return [];
  const payloadB64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expected = signPayload(payloadB64);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return [];

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as unknown;
    if (!Array.isArray(parsed)) return [];
    const nowSec = Math.floor(Date.now() / 1000);
    return parsed
      .filter(
        (e): e is RingEntry =>
          Boolean(
            e &&
              typeof e === 'object' &&
              typeof (e as RingEntry).uid === 'string' &&
              (e as RingEntry).uid.length > 0 &&
              typeof (e as RingEntry).exp === 'number' &&
              (e as RingEntry).exp > nowSec,
          ),
      )
      .slice(0, MAX_LINKED);
  } catch {
    return [];
  }
}

function buildRingSetCookieHeader(entries: RingEntry[]): string {
  const deduped: RingEntry[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    if (!seen.has(e.uid)) {
      seen.add(e.uid);
      deduped.push(e);
    }
    if (deduped.length >= MAX_LINKED) break;
  }
  const payloadB64 = Buffer.from(JSON.stringify(deduped), 'utf8').toString('base64url');
  const sig = signPayload(payloadB64);
  return `${COOKIE_NAME}=${payloadB64}.${sig}; Path=/; Max-Age=${MAX_AGE_SECONDS}; HttpOnly; Secure; SameSite=None; Partitioned`;
}

function jsonWithCookie(status: number, body: Record<string, unknown>, setCookie?: string): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (setCookie) headers['Set-Cookie'] = setCookie;
  return new Response(JSON.stringify(body), { status, headers });
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }
  if (!verifyCookieOrigin(req)) {
    return jsonResponse(403, { error: 'Origin mismatch.' });
  }

  try {
    if (!isAdminConfigured()) {
      return jsonResponse(503, {
        error: 'Quick switch requires server credentials.',
        configured: false,
        code: 'ADMIN_UNAVAILABLE',
      });
    }

    const body = AccountActionSchema.parse(await parseJsonBody(req));
    const entries = parseRingCookie(req);

    if (body.action === 'status') {
      return jsonResponse(200, {
        configured: true,
        linkedUids: entries.map((e) => e.uid),
      });
    }

    if (body.action === 'link') {
      const caller = await verifyCaller(req, true);
      const authUid = caller.decoded.uid;
      const nowMs = Date.now();
      const exp = Math.floor(nowMs / 1000) + MAX_AGE_SECONDS;
      const nextEntries = [{ uid: authUid, exp, linkedAt: nowMs }, ...entries.filter((e) => e.uid !== authUid)].slice(
        0,
        MAX_LINKED,
      );
      const cookie = buildRingSetCookieHeader(nextEntries);
      return jsonWithCookie(200, { ok: true, linkedUids: nextEntries.map((e) => e.uid) }, cookie);
    }

    if (body.action === 'unlink') {
      const nextEntries = entries.filter((e) => e.uid !== body.targetUid);
      const cookie = buildRingSetCookieHeader(nextEntries);
      return jsonWithCookie(200, { ok: true, linkedUids: nextEntries.map((e) => e.uid) }, cookie);
    }

    // switch: verify targetUid exists inside the server-signed HttpOnly ring cookie
    const matched = entries.find((e) => e.uid === body.targetUid);
    if (!matched) {
      return jsonResponse(403, { error: 'Please sign in to this account once to enable instant switching.', code: 'NOT_LINKED' });
    }

    // Verify target account is not disabled/suspended before minting custom token
    try {
      const targetSnap = await withServerTimeout(getAdminRtdb().ref(`users/${body.targetUid}`).get(), 3500);
      if (targetSnap.exists()) {
        const u = targetSnap.val() as { permanentlyDisabled?: boolean; blocked_until?: number };
        if (u.permanentlyDisabled === true) {
          return jsonResponse(403, { error: 'Account is permanently disabled.' });
        }
        if (Number(u.blocked_until || 0) > Date.now()) {
          return jsonResponse(403, { error: 'Account is temporarily suspended.' });
        }
      }
    } catch (err) {
      console.error('security-accounts status check warning:', err);
    }

    // Verify target account tokens were not revoked after linking (e.g. password reset or Logout Others)
    try {
      const targetUser = await withServerTimeout(getAdminAuth().getUser(body.targetUid), 3500);
      if (targetUser.disabled) {
        return jsonResponse(403, { error: 'Account is disabled.' });
      }
      if (targetUser.tokensValidAfterTime) {
        const revokedAtMs = Date.parse(targetUser.tokensValidAfterTime);
        const linkedAtMs = Number(matched.linkedAt || 0);
        if (Number.isFinite(revokedAtMs) && revokedAtMs > linkedAtMs) {
          const pruned = entries.filter((e) => e.uid !== body.targetUid);
          return jsonWithCookie(
            403,
            {
              error: 'Session expired. Please sign in to this account again.',
              code: 'REAUTH_REQUIRED',
              linkedUids: pruned.map((e) => e.uid),
            },
            buildRingSetCookieHeader(pruned),
          );
        }
      }
    } catch (err) {
      console.error('security-accounts token check warning:', err);
    }

    const customToken = await withServerTimeout(getAdminAuth().createCustomToken(body.targetUid), 4500);
    const nowMs = Date.now();
    const exp = Math.floor(nowMs / 1000) + MAX_AGE_SECONDS;
    const refreshed = [
      { uid: body.targetUid, exp, linkedAt: matched.linkedAt || nowMs },
      ...entries.filter((e) => e.uid !== body.targetUid),
    ].slice(0, MAX_LINKED);
    return jsonWithCookie(
      200,
      { ok: true, customToken, linkedUids: refreshed.map((e) => e.uid) },
      buildRingSetCookieHeader(refreshed),
    );
  } catch (err) {
    if (err instanceof z.ZodError) {
      return jsonResponse(400, { error: err.issues[0]?.message || 'Invalid account switch request' });
    }
    return handleFunctionError(err);
  }
}
