import { afterEach, describe, expect, it } from 'vitest';
import firebaseConfigHandler from '../netlify/functions/firebase-config';
import healthHandler from '../netlify/functions/health';
import mediaSignHandler from '../netlify/functions/media-sign';
import moderateMediaHandler, { parseModerationVerdict } from '../netlify/functions/moderate-media';
import reportsHandler from '../netlify/functions/reports';
import securityChatlockHandler from '../netlify/functions/security-chatlock';
import adminActionHandler from '../netlify/functions/admin-action';
import {
  createUnlockToken,
  hashSecretPassword,
  verifySecretPassword,
  verifyUnlockToken,
} from '../netlify/functions/shared/securityHelpers';

const ENV_BACKUP = { ...process.env };

afterEach(() => {
  process.env = { ...ENV_BACKUP };
});

describe('Security Password Hashing & HMAC Unlock Tokens', () => {
  it('hashes and verifies regular passwords with symbols, spaces, and >64 chars', () => {
    const complexPassword = 'Syphra! #2026 @Private_Vault With Spaces & Symbols ~!@#$%^&*()_+ 1234567890 LongPassphrase';
    const hash = hashSecretPassword(complexPassword);

    expect(hash.startsWith('scrypt:')).toBe(true);
    expect(verifySecretPassword(complexPassword, hash)).toBe(true);
    expect(verifySecretPassword(`${complexPassword}!`, hash)).toBe(false);
    expect(verifySecretPassword('wrongpass', hash)).toBe(false);
  });

  it('produces unique salts for identical passwords', () => {
    const a = hashSecretPassword('MyStrongPassword!99');
    const b = hashSecretPassword('MyStrongPassword!99');
    expect(a).not.toBe(b);
  });

  it('creates and verifies HMAC unlock tokens bound to UID and TTL', () => {
    process.env.SYPHRA_SESSION_SECRET = 'unit-test-hmac-secret-at-least-32-chars';
    const token = createUnlockToken('user_abc_123', 120);

    expect(verifyUnlockToken('user_abc_123', token)).toBe(true);
    expect(verifyUnlockToken('other_user', token)).toBe(false);
    expect(verifyUnlockToken('user_abc_123', `${token}tamper`)).toBe(false);

    const expired = createUnlockToken('user_abc_123', -10);
    expect(verifyUnlockToken('user_abc_123', expired)).toBe(false);
  });
});

describe('Netlify Functions Security Boundaries', () => {
  it('/api/health reports service status without leaking secrets', async () => {
    const res = await healthHandler();
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.service).toBe('syphra-api');
    expect('privateKey' in body).toBe(false);
    expect('apiSecret' in body).toBe(false);
  });

  it('/api/firebase-config serves nexagen-313cd web config from netlify/functions and rejects POST', async () => {
    const getReq = new Request('http://localhost:3000/api/firebase-config', { method: 'GET' });
    const res = await firebaseConfigHandler(getReq);
    expect(res.status).toBe(200);
    const data = (await res.json()) as Record<string, string>;
    expect(data.projectId).toBe('nexagen-313cd');
    expect(data.appId).toBe('1:374254095683:web:ac6cac9be93846f3be33f6');

    const postReq = new Request('http://localhost:3000/api/firebase-config', { method: 'POST' });
    expect((await firebaseConfigHandler(postReq)).status).toBe(405);

    const fs = await import('node:fs');
    const path = await import('node:path');
    const fbCfgSrc = fs.readFileSync(path.resolve('netlify/functions/firebase-config.ts'), 'utf8');
    expect(fbCfgSrc).not.toContain('securityHelpers');
    expect(fbCfgSrc).not.toContain('firebase-admin');
    const netlifyToml = fs.readFileSync(path.resolve('netlify.toml'), 'utf8');
    expect(netlifyToml).toContain('NODE_VERSION = "22"');
    expect(netlifyToml).toContain('AWS_LAMBDA_JS_RUNTIME = "nodejs22.x"');
  });

  it('/api/media-sign returns configured:false cleanly when Cloudinary env is unset', async () => {
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;

    const req = new Request('http://localhost:3000/api/media-sign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder: 'syphra/posts', resourceType: 'image' }),
    });
    const res = await mediaSignHandler(req);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { configured: boolean };
    expect(data.configured).toBe(false);
  });

  it('/api/media-sign rejects unauthenticated requests when Cloudinary is configured', async () => {
    process.env.CLOUDINARY_CLOUD_NAME = 'demo_cloud';
    process.env.CLOUDINARY_API_KEY = 'demo_key';
    process.env.CLOUDINARY_API_SECRET = 'demo_secret';

    const req = new Request('http://localhost:3000/api/media-sign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folder: 'syphra/posts', resourceType: 'image' }),
    });
    const res = await mediaSignHandler(req);
    expect(res.status).toBe(401);

    const fs = await import('node:fs');
    const path = await import('node:path');
    for (const file of ['netlify/functions/media-sign.ts', 'netlify/functions/health.ts']) {
      const src = fs.readFileSync(path.resolve(file), 'utf8');
      expect(src).not.toContain('securityHelpers');
      expect(src).not.toContain('firebase-admin');
    }
  });

  it('rejects non-POST methods on security-chatlock, reports, and admin-action', async () => {
    const getReq = new Request('http://localhost:3000/api/test', { method: 'GET' });
    expect((await securityChatlockHandler(getReq)).status).toBe(405);
    expect((await reportsHandler(getReq)).status).toBe(405);
    expect((await adminActionHandler(getReq)).status).toBe(405);
  });

  it('returns 503 gracefully when Firebase Admin env vars are missing', async () => {
    delete process.env.FIREBASE_SERVICE_ACCOUNT;
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    delete process.env.FIREBASE_PRIVATE_KEY;
    delete process.env.FIREBASE_CLIENT_EMAIL;

    const postReq = new Request('http://localhost:3000/api/security-chatlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fake' },
      body: JSON.stringify({ action: 'status' }),
    });
    const res = await securityChatlockHandler(postReq);
    expect([503, 401]).toContain(res.status);
  });

  it('/api/moderate-media enforces POST, bearer auth, payload validation, and parses verdicts safely', async () => {
    const getReq = new Request('http://localhost:3000/api/moderate-media', { method: 'GET' });
    expect((await moderateMediaHandler(getReq)).status).toBe(405);

    const noAuthReq = new Request('http://localhost:3000/api/moderate-media', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: 'p1', kind: 'post', pass: 1 }),
    });
    expect((await moderateMediaHandler(noAuthReq)).status).toBe(401);

    delete process.env.GEMINI_API_KEY;
    const missingKeyReq = new Request('http://localhost:3000/api/moderate-media', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fake-token' },
      body: JSON.stringify({ itemId: 'p1', kind: 'post', pass: 1, mediaType: 'text', caption: 'hello' }),
    });
    const missingKeyRes = await moderateMediaHandler(missingKeyReq);
    expect([401, 503]).toContain(missingKeyRes.status);

    const flagged = parseModerationVerdict(
      JSON.stringify({ isAdult18Plus: true, confidence: 0.91, category: 'nudity', reason: 'Explicit nudity' }),
    );
    expect(flagged.isAdult18Plus).toBe(true);
    expect(flagged.confidence).toBe(0.91);
    expect(flagged.category).toBe('nudity');

    const malformed = parseModerationVerdict('not-json');
    expect(malformed.isAdult18Plus).toBe(false);
    expect(malformed.category).toBe('safe');
  });
});
