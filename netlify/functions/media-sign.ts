import crypto from 'node:crypto';
import { z } from 'zod';
import { firebaseConfig } from './firebase-config.ts';

const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function jsonResponse(status: number, body: Record<string, unknown>, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: extraHeaders ? { ...JSON_HEADERS, ...extraHeaders } : JSON_HEADERS,
  });
}

const RATE_WINDOW_MS = 60_000;
const MAX_IP_REQUESTS = 60;
const MAX_UID_REQUESTS = 30;
const MAX_BUCKETS = 2000;
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function getClientIp(req: Request): string {
  const raw = req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for') || '';
  return raw.split(',')[0]?.trim() || 'unknown';
}

function checkRateLimit(key: string, maxRequests: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (rateBuckets.size >= MAX_BUCKETS) {
    for (const [k, v] of rateBuckets) {
      if (v.resetAt <= now) rateBuckets.delete(k);
    }
    if (rateBuckets.size >= MAX_BUCKETS) {
      const oldestKey = rateBuckets.keys().next().value;
      if (oldestKey) rateBuckets.delete(oldestKey);
    }
  }
  const existing = rateBuckets.get(key);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (existing.count >= maxRequests) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) };
  }
  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function stripEnvValue(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

const FOLDER_MAX_VIDEO_SEC: Partial<Record<string, number>> = {
  'syphra/stories': 30,
  'syphra/reels': 60,
  'syphra/posts': 120,
};

function parseCloudinaryCredentials(): { cloudName: string; apiKey: string; apiSecret: string } | null {
  let cloudName =
    stripEnvValue(process.env.CLOUDINARY_CLOUD_NAME) ||
    stripEnvValue(process.env.CLOUDINARY_ADMIN_CLOUD_NAME) ||
    stripEnvValue(process.env.VITE_CLOUDINARY_CLOUD_NAME);
  let apiKey =
    stripEnvValue(process.env.CLOUDINARY_API_KEY) ||
    stripEnvValue(process.env.CLOUDINARY_ADMIN_API_KEY);
  let apiSecret =
    stripEnvValue(process.env.CLOUDINARY_API_SECRET) ||
    stripEnvValue(process.env.CLOUDINARY_ADMIN_API_SECRET);

  const rawUrl = stripEnvValue(process.env.CLOUDINARY_URL);
  if ((!cloudName || !apiKey || !apiSecret) && rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'cloudinary:') {
        apiKey = apiKey || decodeURIComponent(parsed.username || '');
        apiSecret = apiSecret || decodeURIComponent(parsed.password || '');
        cloudName = cloudName || decodeURIComponent(parsed.hostname || '');
      }
    } catch {
      // ignore malformed CLOUDINARY_URL
    }
  }

  if (!cloudName || !apiKey || !apiSecret) {
    return null;
  }
  return { cloudName, apiKey, apiSecret };
}

async function verifyFirebaseIdTokenRest(idToken: string): Promise<string> {
  const apiKey = firebaseConfig.apiKey;
  if (!apiKey) {
    throw new Error('Firebase Web API key is unavailable.');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let res: Response;
  try {
    res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: controller.signal,
      },
    );
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const err = new Error('Invalid or expired authentication token.') as Error & { status?: number };
    err.status = 401;
    throw err;
  }

  const data = (await res.json()) as { users?: Array<{ localId?: string; disabled?: boolean }> };
  const user = data.users?.[0];
  if (!user?.localId) {
    const err = new Error('Invalid authentication token.') as Error & { status?: number };
    err.status = 401;
    throw err;
  }
  if (user.disabled === true) {
    const err = new Error('Account is disabled.') as Error & { status?: number };
    err.status = 403;
    throw err;
  }
  return user.localId;
}

const MediaSignSchema = z.object({
  folder: z.enum([
    'syphra/avatars',
    'syphra/covers',
    'syphra/posts',
    'syphra/reels',
    'syphra/stories',
    'syphra/chat',
    'syphra/groups',
    'syphra/themes',
  ]),
  resourceType: z.enum(['image', 'video', 'raw', 'auto']).default('auto'),
  trimToDurationSec: z.number().int().positive().max(300).optional(),
});

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    const creds = parseCloudinaryCredentials();
    if (!creds) {
      return jsonResponse(200, { configured: false });
    }

    const ipCheck = checkRateLimit(`ip:${getClientIp(req)}`, MAX_IP_REQUESTS);
    if (!ipCheck.allowed) {
      return jsonResponse(
        429,
        { error: 'Too many upload requests. Please try again shortly.' },
        { 'Retry-After': String(ipCheck.retryAfterSec) },
      );
    }

    const token = extractBearerToken(req);
    if (!token) {
      return jsonResponse(401, { error: 'Missing Authorization Bearer token.' });
    }

    const uid = await verifyFirebaseIdTokenRest(token);
    const uidCheck = checkRateLimit(`uid:${uid}`, MAX_UID_REQUESTS);
    if (!uidCheck.allowed) {
      return jsonResponse(
        429,
        { error: 'Upload rate limit reached. Please wait a minute and retry.' },
        { 'Retry-After': String(uidCheck.retryAfterSec) },
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return jsonResponse(400, { error: 'Invalid JSON request body.' });
    }
    const body = MediaSignSchema.parse(rawBody);
    const timestamp = Math.floor(Date.now() / 1000);

    // Server-enforced duration cap for trimmed video uploads
    let transformation = '';
    const folderCap = FOLDER_MAX_VIDEO_SEC[body.folder];
    if (body.resourceType === 'video' && (body.trimToDurationSec || folderCap)) {
      if (body.trimToDurationSec) {
        const clampedSec = folderCap ? Math.min(folderCap, body.trimToDurationSec) : body.trimToDurationSec;
        transformation = `so_0,eo_${clampedSec}`;
      }
    }

    // Cloudinary requires signed parameters sorted alphabetically
    const signParts: string[] = [`folder=${body.folder}`, `timestamp=${timestamp}`];
    if (transformation) {
      signParts.push(`transformation=${transformation}`);
    }
    const paramsToSign = `${signParts.join('&')}${creds.apiSecret}`;
    const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex');

    return jsonResponse(200, {
      configured: true,
      cloudName: creds.cloudName,
      apiKey: creds.apiKey,
      timestamp,
      signature,
      folder: body.folder,
      resourceType: body.resourceType,
      ...(transformation ? { transformation } : {}),
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return jsonResponse(400, { error: err.issues[0]?.message || 'Invalid media sign request' });
    }
    const status = (err as { status?: number })?.status;
    if (status === 401 || status === 403) {
      return jsonResponse(status, { error: err instanceof Error ? err.message : 'Unauthorized' });
    }
    console.error('media-sign error:', err);
    return jsonResponse(500, { error: 'Failed to sign media upload.' });
  }
}
