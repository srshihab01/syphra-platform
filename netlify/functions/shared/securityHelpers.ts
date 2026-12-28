import crypto from 'node:crypto';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { getAdminAuth, getAdminFirestore, getAdminRtdb, isAdminConfigured } from './firebaseAdmin.ts';

export interface CallerContext {
  uid: string;
  email: string;
  decoded: DecodedIdToken;
}

const DEFAULT_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

export function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: DEFAULT_HEADERS,
  });
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for') || '';
  return forwarded.split(',')[0]?.trim() || 'unknown';
}

export async function verifyCaller(req: Request, checkRevoked = true): Promise<CallerContext> {
  if (!isAdminConfigured()) {
    throw new HttpError(503, 'Server security credentials are not configured yet.');
  }
  const token = extractBearerToken(req);
  if (!token) {
    throw new HttpError(401, 'Missing Authorization Bearer token.');
  }

  const decoded = await getAdminAuth().verifyIdToken(token, checkRevoked);
  const uid = decoded.uid;

  // Enforce server-side account disable/suspension checks (bounded timeout prevents 502 hangs)
  try {
    const userSnap = await withServerTimeout(getAdminRtdb().ref(`users/${uid}`).get(), 3500);
    if (userSnap.exists()) {
      const u = userSnap.val() as { permanentlyDisabled?: boolean; blocked_until?: number; lastProcessedSuspension?: number };
      if (decoded.admin !== true) {
        if (u.permanentlyDisabled === true) {
          throw new HttpError(403, 'Account is permanently disabled.');
        }
        const blockedUntil = Number(u.blocked_until) || 0;
        const lastProcessed = Number(u.lastProcessedSuspension) || 0;
        if (blockedUntil > Date.now() && blockedUntil > lastProcessed) {
          throw new HttpError(403, 'Account is temporarily suspended.');
        }
      }
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    console.error('verifyCaller user status check failed:', err);
  }

  return {
    uid,
    email: decoded.email || '',
    decoded,
  };
}

export async function requireAdmin(caller: CallerContext): Promise<void> {
  if (caller.decoded.admin === true) {
    return;
  }
  const adminDoc = await getAdminFirestore().collection('admins').doc(caller.uid).get();
  if (!adminDoc.exists) {
    throw new HttpError(403, 'Admin privileges required.');
  }
}

export function hashSecretPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifySecretPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hexDigest] = parts;
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(hexDigest, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

let ephemeralFallbackSecret: string | null = null;

export function getSessionSecret(): string {
  const secret = process.env.SYPHRA_SESSION_SECRET?.trim();
  if (secret && secret.length >= 16) return secret;
  // Deterministic fallback derived from Firebase Admin secret env vars if SYPHRA_SESSION_SECRET is unset
  const pk =
    process.env.FIREBASE_PRIVATE_KEY ||
    process.env.FIREBASE_SERVICE_ACCOUNT ||
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON ||
    process.env.FIREBASE_DB_SECRET ||
    '';
  if (pk) {
    return crypto.createHash('sha256').update(`syphra:session_secret_fallback:v1:${pk}`).digest('hex');
  }
  if (!ephemeralFallbackSecret) {
    ephemeralFallbackSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralFallbackSecret;
}

export function createUnlockToken(uid: string, ttlSeconds = 1800): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${uid}.${exp}`;
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

export function verifyUnlockToken(uid: string, token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [tokenUid, expStr, sig] = parts;
  if (tokenUid !== uid) return false;
  const exp = Number(expStr);
  if (!exp || exp < Math.floor(Date.now() / 1000)) return false;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(`${tokenUid}.${expStr}`).digest('hex');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createGateToken(uid: string, purpose = 'account_gate', ttlSeconds = 900): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${purpose}.${uid}.${exp}`;
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

export function verifyGateToken(uid: string, token: string, purpose = 'account_gate'): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 4) return false;
  const [tokPurpose, tokenUid, expStr, sig] = parts;
  if (tokPurpose !== purpose || tokenUid !== uid) return false;
  const exp = Number(expStr);
  if (!exp || exp < Math.floor(Date.now() / 1000)) return false;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`${tokPurpose}.${tokenUid}.${expStr}`)
    .digest('hex');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function enforceRateLimit(bucketKey: string, maxRequests: number, windowMs: number): Promise<void> {
  if (!isAdminConfigured()) return;
  const safeId = bucketKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const docRef = getAdminFirestore().collection('rate_limits').doc(safeId);
  const now = Date.now();

  await getAdminFirestore().runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    const data = snap.data() as { count?: number; resetAt?: number } | undefined;
    if (!data || !data.resetAt || data.resetAt < now) {
      tx.set(docRef, { count: 1, resetAt: now + windowMs, updatedAt: now });
      return;
    }
    const nextCount = (data.count || 0) + 1;
    if (nextCount > maxRequests) {
      throw new HttpError(429, 'Too many attempts. Please try again shortly.');
    }
    tx.update(docRef, { count: nextCount, updatedAt: now });
  });
}

export async function logSecurityEvent(uid: string, type: string, summary: string): Promise<void> {
  if (!isAdminConfigured()) return;
  try {
    await getAdminFirestore().collection('security_events').add({
      uid,
      type,
      summary,
      createdAt: Date.now(),
    });
  } catch {
    // non-fatal
  }
}

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function parseJsonBody<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'Invalid JSON request body.');
  }
}

export function withServerTimeout<T>(promise: Promise<T>, ms = 4500): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new HttpError(503, 'Server problem. Please try again later.'));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export function verifyCookieOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (!expectedHost) return true;
    return originHost === expectedHost;
  } catch {
    return false;
  }
}

export function handleFunctionError(err: unknown): Response {
  if (err instanceof HttpError) {
    return jsonResponse(err.status, { error: err.message });
  }
  console.error('Netlify function error:', err);
  return jsonResponse(503, { error: 'Server problem. Please try again later.', code: 'SERVER_UNAVAILABLE' });
}
