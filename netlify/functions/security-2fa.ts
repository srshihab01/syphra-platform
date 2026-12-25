import { z } from 'zod';
import { getAdminFirestore, getAdminRtdb, isAdminConfigured } from './shared/firebaseAdmin.ts';
import {
  enforceRateLimit,
  handleFunctionError,
  hashSecretPassword,
  HttpError,
  jsonResponse,
  logSecurityEvent,
  parseJsonBody,
  verifyCaller,
  verifySecretPassword,
  withServerTimeout,
} from './shared/securityHelpers.ts';

const BLOCKED_RECOVERY_DOMAINS = new Set([
  'nexagen.com',
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'fake.com',
  'invalid.com',
  'localhost',
]);

function isStrictRecoveryEmail(email: string): boolean {
  const clean = email.trim().toLowerCase();
  if (!clean || clean.length > 254 || clean.includes('..') || /\s/.test(clean)) return false;
  if (/@nexagen\.com$/i.test(clean) || /^user_\+?\d+@/i.test(clean)) return false;
  if (!/^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i.test(clean)) {
    return false;
  }
  const domain = clean.slice(clean.indexOf('@') + 1);
  return !BLOCKED_RECOVERY_DOMAINS.has(domain);
}

const RecoveryEmailSchema = z
  .string()
  .trim()
  .refine((v) => isStrictRecoveryEmail(v), 'Please enter a valid real email address.');

const TwoFASchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }),
  z.object({
    action: z.literal('enable'),
    passcode: z.string().min(6, '2FA passcode must be at least 6 characters.'),
    recoveryEmail: RecoveryEmailSchema.optional(),
  }),
  z.object({
    action: z.literal('setRecoveryEmail'),
    recoveryEmail: RecoveryEmailSchema,
  }),
  z.object({
    action: z.literal('verify'),
    passcode: z.string().min(1, 'Passcode is required.'),
  }),
  z.object({
    action: z.literal('disable'),
    passcode: z.string().min(1, 'Current 2FA passcode is required to disable 2FA.'),
  }),
  z.object({
    action: z.literal('resetWithFreshAuth'),
  }),
]);

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    if (!isAdminConfigured()) {
      return jsonResponse(503, {
        error: 'Server security credentials are not configured yet.',
        configured: false,
        code: 'ADMIN_UNAVAILABLE',
      });
    }

    const caller = await verifyCaller(req, true);
    const body = TwoFASchema.parse(await parseJsonBody(req));
    const secretRef = getAdminFirestore().collection('user_security_secrets').doc(caller.uid);
    const rtdbUserRef = getAdminRtdb().ref(`users/${caller.uid}`);

    if (body.action === 'status') {
      const [secSnap, legacySnap] = await withServerTimeout(
        Promise.all([secretRef.get(), rtdbUserRef.child('two_factor_pass').get()]),
        4500,
      );
      const data = secSnap.data() as
        | {
            twoFactorEnabled?: boolean;
            twoFactorRecoveryEmail?: string | null;
            twoFactorRecoveryEmailVerified?: boolean;
          }
        | undefined;
      return jsonResponse(200, {
        enabled: Boolean(data?.twoFactorEnabled || legacySnap.exists()),
        recoveryEmail: data?.twoFactorRecoveryEmail || '',
        recoveryEmailVerified: Boolean(data?.twoFactorRecoveryEmailVerified),
      });
    }

    if (body.action === 'setRecoveryEmail') {
      await withServerTimeout(enforceRateLimit(`2fa_recovery_set_${caller.uid}`, 6, 15 * 60 * 1000), 4000).catch(
        (e) => {
          if (e instanceof HttpError) throw e;
        },
      );
      const cleanEmail = body.recoveryEmail.trim().toLowerCase();
      await withServerTimeout(
        Promise.all([
          secretRef.set(
            {
              uid: caller.uid,
              twoFactorRecoveryEmail: cleanEmail,
              twoFactorRecoveryEmailVerified: false,
              updatedAt: Date.now(),
            },
            { merge: true },
          ),
          getAdminRtdb().ref(`user_security/${caller.uid}`).update({
            twoFactorRecoveryEmail: cleanEmail,
            twoFactorRecoveryEmailVerified: false,
            updatedAt: Date.now(),
          }),
        ]),
        4500,
      );
      void logSecurityEvent(caller.uid, '2fa_changed', '2FA recovery email updated (verification required)');
      return jsonResponse(200, { recoveryEmail: cleanEmail, recoveryEmailVerified: false });
    }

    if (body.action === 'enable') {
      const authTimeSec = Number(caller.decoded.auth_time || 0);
      const nowSec = Math.floor(Date.now() / 1000);
      if (!authTimeSec || nowSec - authTimeSec > 600) {
        return jsonResponse(403, { error: 'Please re-verify your account password first.' });
      }
      const hash = hashSecretPassword(body.passcode);
      const cleanEmail = body.recoveryEmail ? body.recoveryEmail.trim().toLowerCase() : undefined;
      await withServerTimeout(
        Promise.all([
          secretRef.set(
            {
              uid: caller.uid,
              twoFactorEnabled: true,
              twoFactorHash: hash,
              ...(cleanEmail
                ? { twoFactorRecoveryEmail: cleanEmail, twoFactorRecoveryEmailVerified: false }
                : {}),
              updatedAt: Date.now(),
            },
            { merge: true },
          ),
          rtdbUserRef.update({ twoFactorEnabled: true, two_factor_pass: null }),
        ]),
        4500,
      );
      void logSecurityEvent(caller.uid, '2fa_changed', 'Two-Factor Authentication enabled');
      return jsonResponse(200, {
        enabled: true,
        ...(cleanEmail ? { recoveryEmail: cleanEmail, recoveryEmailVerified: false } : {}),
      });
    }

    if (body.action === 'resetWithFreshAuth') {
      const authTimeSec = Number(caller.decoded.auth_time || 0);
      const nowSec = Math.floor(Date.now() / 1000);
      if (!authTimeSec || nowSec - authTimeSec > 600) {
        return jsonResponse(403, { error: 'Please re-verify your account password first.' });
      }
      await withServerTimeout(
        Promise.all([
          secretRef.set(
            {
              uid: caller.uid,
              twoFactorEnabled: false,
              twoFactorHash: null,
              updatedAt: Date.now(),
            },
            { merge: true },
          ),
          rtdbUserRef.update({ twoFactorEnabled: false, two_factor_pass: null }),
        ]),
        4500,
      );
      void logSecurityEvent(caller.uid, '2fa_changed', '2FA reset after fresh account verification');
      return jsonResponse(200, { enabled: false });
    }

    if (body.action === 'disable') {
      await withServerTimeout(enforceRateLimit(`2fa_disable_${caller.uid}`, 8, 10 * 60 * 1000), 4000).catch((e) => {
        if (e instanceof HttpError) throw e;
      });
      const [secSnap, legacySnap] = await withServerTimeout(
        Promise.all([secretRef.get(), rtdbUserRef.child('two_factor_pass').get()]),
        4500,
      );
      const data = secSnap.data() as { twoFactorEnabled?: boolean; twoFactorHash?: string | null } | undefined;
      if (data?.twoFactorEnabled && data.twoFactorHash) {
        if (!verifySecretPassword(body.passcode, data.twoFactorHash)) {
          return jsonResponse(403, { error: 'Incorrect 2FA passcode. Please try again.' });
        }
      } else if (legacySnap.exists()) {
        const legacyPass = String(legacySnap.val() || '');
        if (legacyPass && body.passcode !== legacyPass) {
          return jsonResponse(403, { error: 'Incorrect 2FA passcode. Please try again.' });
        }
      }

      await withServerTimeout(
        Promise.all([
          secretRef.set(
            {
              uid: caller.uid,
              twoFactorEnabled: false,
              twoFactorHash: null,
              updatedAt: Date.now(),
            },
            { merge: true },
          ),
          rtdbUserRef.update({ twoFactorEnabled: false, two_factor_pass: null }),
        ]),
        4500,
      );
      void logSecurityEvent(caller.uid, '2fa_changed', 'Two-Factor Authentication disabled');
      return jsonResponse(200, { enabled: false });
    }

    // verify (+ lazy migration from legacy plaintext users/{uid}/two_factor_pass)
    await withServerTimeout(enforceRateLimit(`2fa_verify_${caller.uid}`, 8, 10 * 60 * 1000), 4000).catch((e) => {
      if (e instanceof HttpError) throw e;
    });
    const [secSnap, legacySnap] = await withServerTimeout(
      Promise.all([secretRef.get(), rtdbUserRef.child('two_factor_pass').get()]),
      4500,
    );
    const data = secSnap.data() as { twoFactorEnabled?: boolean; twoFactorHash?: string | null } | undefined;

    if (data?.twoFactorEnabled && data.twoFactorHash) {
      const ok = verifySecretPassword(body.passcode, data.twoFactorHash);
      return jsonResponse(200, { verified: ok });
    }

    if (legacySnap.exists()) {
      const legacyPass = String(legacySnap.val() || '');
      if (legacyPass && body.passcode === legacyPass) {
        const migratedHash = hashSecretPassword(legacyPass);
        await Promise.all([
          secretRef.set(
            {
              uid: caller.uid,
              twoFactorEnabled: true,
              twoFactorHash: migratedHash,
              updatedAt: Date.now(),
            },
            { merge: true },
          ),
          rtdbUserRef.update({ twoFactorEnabled: true, two_factor_pass: null }),
        ]);
        await logSecurityEvent(caller.uid, '2fa_changed', 'Migrated legacy 2FA credential to hashed storage');
        return jsonResponse(200, { verified: true, migrated: true });
      }
      return jsonResponse(200, { verified: false });
    }

    return jsonResponse(200, { verified: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return jsonResponse(400, { error: err.issues[0]?.message || 'Invalid 2FA request' });
    }
    return handleFunctionError(err);
  }
}
