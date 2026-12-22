import { z } from 'zod';
import { getAdminFirestore, isAdminConfigured } from './shared/firebaseAdmin.ts';
import {
  createUnlockToken,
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

const ChatLockSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }),
  z.object({
    action: z.literal('set'),
    // Regular password: minimum 8 characters, ANY characters allowed, NO arbitrary max length cap
    password: z.string().min(8, 'Chat Lock password must be at least 8 characters.'),
  }),
  z.object({
    action: z.literal('verify'),
    password: z.string().min(1, 'Password is required.'),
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
    const body = ChatLockSchema.parse(await parseJsonBody(req));
    const secretRef = getAdminFirestore().collection('user_security_secrets').doc(caller.uid);

    if (body.action === 'status') {
      const snap = await withServerTimeout(secretRef.get(), 4500);
      const data = snap.data() as { chatLockEnabled?: boolean } | undefined;
      return jsonResponse(200, {
        configured: true,
        enabled: Boolean(data?.chatLockEnabled),
      });
    }

    if (body.action === 'set') {
      const hash = hashSecretPassword(body.password);
      await withServerTimeout(
        secretRef.set(
          {
            uid: caller.uid,
            chatLockEnabled: true,
            chatLockHash: hash,
            updatedAt: Date.now(),
          },
          { merge: true },
        ),
        4500,
      );
      void logSecurityEvent(caller.uid, 'chat_lock_changed', 'Chat Lock password updated');
      const unlockToken = createUnlockToken(caller.uid);
      return jsonResponse(200, { enabled: true, unlockToken });
    }

    if (body.action === 'disable') {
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
    await withServerTimeout(enforceRateLimit(`chatlock_verify_${caller.uid}`, 8, 10 * 60 * 1000), 4000).catch(
      () => undefined,
    );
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
