import { z } from 'zod';
import { getAdminFirestore, getAdminRtdb, isAdminConfigured } from './shared/firebaseAdmin.ts';
import {
  enforceRateLimit,
  handleFunctionError,
  hashSecretPassword,
  jsonResponse,
  logSecurityEvent,
  parseJsonBody,
  verifyCaller,
  verifySecretPassword,
  withServerTimeout,
} from './shared/securityHelpers.ts';

const TwoFASchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }),
  z.object({
    action: z.literal('enable'),
    passcode: z.string().min(6, '2FA passcode must be at least 6 characters.'),
  }),
  z.object({
    action: z.literal('verify'),
    passcode: z.string().min(1, 'Passcode is required.'),
  }),
  z.object({ action: z.literal('disable') }),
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
      const data = secSnap.data() as { twoFactorEnabled?: boolean } | undefined;
      return jsonResponse(200, {
        enabled: Boolean(data?.twoFactorEnabled || legacySnap.exists()),
      });
    }

    if (body.action === 'enable') {
      const hash = hashSecretPassword(body.passcode);
      await withServerTimeout(
        Promise.all([
          secretRef.set(
            {
              uid: caller.uid,
              twoFactorEnabled: true,
              twoFactorHash: hash,
              updatedAt: Date.now(),
            },
            { merge: true },
          ),
          rtdbUserRef.update({ twoFactorEnabled: true, two_factor_pass: null }),
        ]),
        4500,
      );
      void logSecurityEvent(caller.uid, '2fa_changed', 'Two-Factor Authentication enabled');
      return jsonResponse(200, { enabled: true });
    }

    if (body.action === 'disable') {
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
    await withServerTimeout(enforceRateLimit(`2fa_verify_${caller.uid}`, 8, 10 * 60 * 1000), 4000).catch(
      () => undefined,
    );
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
