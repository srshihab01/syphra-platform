import { z } from 'zod';
import { getAdminFirestore, getAdminRtdb, isAdminConfigured } from './shared/firebaseAdmin.ts';
import {
  createUnlockToken,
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

const ChatLockSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }),
  z.object({
    action: z.literal('set'),
    // Regular password: minimum 8 characters, ANY characters allowed, NO arbitrary max length cap
    password: z.string().min(8, 'Chat Lock password must be at least 8 characters.'),
    recoveryEmail: RecoveryEmailSchema.optional(),
  }),
  z.object({
    action: z.literal('setRecoveryEmail'),
    recoveryEmail: RecoveryEmailSchema,
  }),
  z.object({
    action: z.literal('verify'),
    password: z.string().min(1, 'Password is required.'),
  }),
  z.object({
    action: z.literal('disable'),
    password: z.string().min(1, 'Current Chat Lock password is required to disable.'),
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
    const body = ChatLockSchema.parse(await parseJsonBody(req));
    const secretRef = getAdminFirestore().collection('user_security_secrets').doc(caller.uid);

    if (body.action === 'status') {
      const snap = await withServerTimeout(secretRef.get(), 4500);
      const data = snap.data() as
        | {
            chatLockEnabled?: boolean;
            chatLockRecoveryEmail?: string | null;
            chatLockRecoveryEmailVerified?: boolean;
          }
        | undefined;
      return jsonResponse(200, {
        configured: true,
        enabled: Boolean(data?.chatLockEnabled),
        recoveryEmail: data?.chatLockRecoveryEmail || '',
        recoveryEmailVerified: Boolean(data?.chatLockRecoveryEmailVerified),
      });
    }

    if (body.action === 'setRecoveryEmail') {
      await withServerTimeout(enforceRateLimit(`chatlock_recovery_set_${caller.uid}`, 6, 15 * 60 * 1000), 4000).catch(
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
              chatLockRecoveryEmail: cleanEmail,
              chatLockRecoveryEmailVerified: false,
              updatedAt: Date.now(),
            },
            { merge: true },
          ),
          getAdminRtdb().ref(`user_security/${caller.uid}`).update({
            chatLockRecoveryEmail: cleanEmail,
            chatLockRecoveryEmailVerified: false,
            updatedAt: Date.now(),
          }),
        ]),
        4500,
      );
      void logSecurityEvent(caller.uid, 'chat_lock_changed', 'Chat Lock recovery email updated (verification required)');
      return jsonResponse(200, { recoveryEmail: cleanEmail, recoveryEmailVerified: false });
    }

    if (body.action === 'set') {
      const authTimeSec = Number(caller.decoded.auth_time || 0);
      const nowSec = Math.floor(Date.now() / 1000);
      if (!authTimeSec || nowSec - authTimeSec > 600) {
        return jsonResponse(403, { error: 'Please re-verify your account password first.' });
      }
      const hash = hashSecretPassword(body.password);
      const cleanEmail = body.recoveryEmail ? body.recoveryEmail.trim().toLowerCase() : undefined;
      await withServerTimeout(
        Promise.all([
          secretRef.set(
            {
              uid: caller.uid,
              chatLockEnabled: true,
              chatLockHash: hash,
              ...(cleanEmail
                ? { chatLockRecoveryEmail: cleanEmail, chatLockRecoveryEmailVerified: false }
                : {}),
              updatedAt: Date.now(),
            },
            { merge: true },
          ),
        ]),
        4500,
      );
      void logSecurityEvent(caller.uid, 'chat_lock_changed', 'Chat Lock password updated');
      const unlockToken = createUnlockToken(caller.uid);
      return jsonResponse(200, {
        enabled: true,
        unlockToken,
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
        secretRef.set(
          {
            uid: caller.uid,
            chatLockEnabled: false,
            chatLockHash: null,
            updatedAt: Date.now(),
          },
          { merge: true },
        ),
        4500,
      );
      void logSecurityEvent(caller.uid, 'chat_lock_changed', 'Chat Lock reset after fresh account verification');
      return jsonResponse(200, { enabled: false });
    }

    if (body.action === 'disable') {
      await withServerTimeout(enforceRateLimit(`chatlock_disable_${caller.uid}`, 8, 10 * 60 * 1000), 4000).catch((e) => {
        if (e instanceof HttpError) throw e;
      });
      const snap = await withServerTimeout(secretRef.get(), 4500);
      const data = snap.data() as { chatLockEnabled?: boolean; chatLockHash?: string | null } | undefined;
      if (data?.chatLockEnabled && data.chatLockHash) {
        if (!verifySecretPassword(body.password, data.chatLockHash)) {
          await logSecurityEvent(caller.uid, 'chat_lock_failed', 'Failed Chat Lock disable attempt');
          return jsonResponse(403, { error: 'Incorrect Chat Lock password. Please try again.' });
        }
      }
      await withServerTimeout(
        secretRef.set(
          {
            uid: caller.uid,
            chatLockEnabled: false,
            chatLockHash: null,
            updatedAt: Date.now(),
          },
          { merge: true },
        ),
        4500,
      );
      void logSecurityEvent(caller.uid, 'chat_lock_changed', 'Chat Lock disabled');
      return jsonResponse(200, { enabled: false });
    }

    // verify
    await withServerTimeout(enforceRateLimit(`chatlock_verify_${caller.uid}`, 8, 10 * 60 * 1000), 4000).catch((e) => {
      if (e instanceof HttpError) throw e;
    });
    const snap = await withServerTimeout(secretRef.get(), 4500);
    const data = snap.data() as { chatLockEnabled?: boolean; chatLockHash?: string | null } | undefined;

    if (!data?.chatLockEnabled || !data.chatLockHash) {
      return jsonResponse(200, { verified: true, unlockToken: createUnlockToken(caller.uid) });
    }

    const ok = verifySecretPassword(body.password, data.chatLockHash);
    if (!ok) {
      await logSecurityEvent(caller.uid, 'chat_lock_failed', 'Failed Chat Lock unlock attempt');
      return jsonResponse(200, { verified: false });
    }

    const unlockToken = createUnlockToken(caller.uid);
    return jsonResponse(200, { verified: true, unlockToken });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return jsonResponse(400, { error: err.issues[0]?.message || 'Invalid Chat Lock request' });
    }
    return handleFunctionError(err);
  }
}
