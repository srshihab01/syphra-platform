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
  verifyGateToken,
  verifySecretPassword,
  withServerTimeout,
} from './shared/securityHelpers.ts';

const MAX_LOCKED_CONVERSATIONS = 3;

const ConvLockSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }),
  z.object({
    action: z.literal('set'),
    // Separate lock password: minimum 6 characters, NO maximum length or character restrictions
    password: z.string().min(6, 'Conversation lock password must be at least 6 characters.'),
    gateToken: z.string().optional(),
  }),
  z.object({
    action: z.literal('verify'),
    password: z.string().min(1, 'Password is required.'),
  }),
  z.object({
    action: z.literal('toggle'),
    partnerId: z.string().trim().min(1, 'Invalid conversation ID.').max(160),
    locked: z.boolean(),
    gateToken: z.string().optional(),
  }),
  z.object({
    action: z.literal('disable'),
    password: z.string().min(1, 'Current conversation lock password is required to turn off.'),
  }),
]);

type ConvLockDoc = {
  convLockEnabled?: boolean;
  convLockHash?: string | null;
  convLockedIds?: string[];
};

function sanitizeLockedIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string') {
      const clean = item.trim();
      if (clean && clean !== 'nexgen_broadcast' && clean.length <= 160) {
        unique.add(clean);
      }
    }
    if (unique.size >= MAX_LOCKED_CONVERSATIONS) break;
  }
  return Array.from(unique);
}

async function syncConvLockMetaToRtdb(uid: string, enabled: boolean, lockedIds: string[]): Promise<void> {
  const lockedMap: Record<string, boolean> = {};
  lockedIds.forEach((id) => {
    lockedMap[id] = true;
  });
  await Promise.all([
    getAdminRtdb().ref(`user_security/${uid}/convLockEnabled`).set(enabled),
    getAdminRtdb().ref(`conv_lock_meta/${uid}`).set(
      enabled
        ? { enabled: true, lockedIds: lockedMap, updatedAt: Date.now() }
        : { enabled: false, lockedIds: null, updatedAt: Date.now() },
    ),
  ]);
}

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
    const body = ConvLockSchema.parse(await parseJsonBody(req));
    const secretRef = getAdminFirestore().collection('user_security_secrets').doc(caller.uid);

    if (body.action === 'status') {
      const snap = await withServerTimeout(secretRef.get(), 4500);
      const data = snap.data() as ConvLockDoc | undefined;
      const lockedIds = sanitizeLockedIds(data?.convLockedIds);
      return jsonResponse(200, {
        configured: true,
        enabled: Boolean(data?.convLockEnabled),
        lockedIds,
        maxLocked: MAX_LOCKED_CONVERSATIONS,
      });
    }

    if (body.action === 'set') {
      const authTimeSec = Number(caller.decoded.auth_time || 0);
      const nowSec = Math.floor(Date.now() / 1000);
      const gateOk =
        (body.gateToken && verifyGateToken(caller.uid, body.gateToken, 'account_gate')) ||
        (authTimeSec > 0 && nowSec - authTimeSec <= 900);
      if (!gateOk) {
        return jsonResponse(403, { error: 'Please verify your account password first.' });
      }
      const existingSnap = await withServerTimeout(secretRef.get(), 4500);
      const existing = existingSnap.data() as ConvLockDoc | undefined;
      const lockedIds = sanitizeLockedIds(existing?.convLockedIds);
      const hash = hashSecretPassword(body.password);

      await withServerTimeout(
        secretRef.set(
          {
            uid: caller.uid,
            convLockEnabled: true,
            convLockHash: hash,
            convLockedIds: lockedIds,
            updatedAt: Date.now(),
          },
          { merge: true },
        ),
        4500,
      );
      await withServerTimeout(syncConvLockMetaToRtdb(caller.uid, true, lockedIds), 4500).catch(() => undefined);
      void logSecurityEvent(caller.uid, 'chat_lock_changed', 'Conversation Lock password updated');
      const unlockToken = createUnlockToken(caller.uid);
      return jsonResponse(200, {
        enabled: true,
        lockedIds,
        maxLocked: MAX_LOCKED_CONVERSATIONS,
        unlockToken,
      });
    }

    if (body.action === 'toggle') {
      const authTimeSec = Number(caller.decoded.auth_time || 0);
      const nowSec = Math.floor(Date.now() / 1000);
      const gateOk =
        (body.gateToken && verifyGateToken(caller.uid, body.gateToken, 'account_gate')) ||
        (authTimeSec > 0 && nowSec - authTimeSec <= 900);
      if (!gateOk) {
        return jsonResponse(403, { error: 'Please verify your account password first.' });
      }
      const cleanId = body.partnerId.trim();
      if (!cleanId || cleanId === 'nexgen_broadcast') {
        return jsonResponse(400, { error: 'This conversation cannot be locked.' });
      }

      const snap = await withServerTimeout(secretRef.get(), 4500);
      const data = snap.data() as ConvLockDoc | undefined;
      if (!data?.convLockEnabled || !data.convLockHash) {
        return jsonResponse(400, { error: 'Please set a Conversation Lock password first.' });
      }

      const currentIds = sanitizeLockedIds(data.convLockedIds);
      const exists = currentIds.includes(cleanId);
      let nextIds = currentIds;

      if (body.locked && !exists) {
        if (currentIds.length >= MAX_LOCKED_CONVERSATIONS) {
          return jsonResponse(400, {
            error: `You can lock up to ${MAX_LOCKED_CONVERSATIONS} conversations only.`,
            code: 'CONV_LOCK_LIMIT',
            lockedIds: currentIds,
            maxLocked: MAX_LOCKED_CONVERSATIONS,
          });
        }
        nextIds = [...currentIds, cleanId];
      } else if (!body.locked && exists) {
        nextIds = currentIds.filter((id) => id !== cleanId);
      }

      await withServerTimeout(
        secretRef.set(
          {
            uid: caller.uid,
            convLockedIds: nextIds,
            updatedAt: Date.now(),
          },
          { merge: true },
        ),
        4500,
      );
      await withServerTimeout(syncConvLockMetaToRtdb(caller.uid, true, nextIds), 4500).catch(() => undefined);
      return jsonResponse(200, {
        enabled: true,
        lockedIds: nextIds,
        maxLocked: MAX_LOCKED_CONVERSATIONS,
      });
    }

    if (body.action === 'disable') {
      await withServerTimeout(enforceRateLimit(`convlock_disable_${caller.uid}`, 8, 10 * 60 * 1000), 4000).catch(
        (e) => {
          if (e instanceof HttpError) throw e;
        },
      );
      const snap = await withServerTimeout(secretRef.get(), 4500);
      const data = snap.data() as ConvLockDoc | undefined;
      if (data?.convLockEnabled && data.convLockHash) {
        if (!verifySecretPassword(body.password, data.convLockHash)) {
          await logSecurityEvent(caller.uid, 'chat_lock_failed', 'Failed Conversation Lock disable attempt');
          return jsonResponse(403, { error: 'Incorrect Conversation Lock password.' });
        }
      }
      await withServerTimeout(
        secretRef.set(
          {
            uid: caller.uid,
            convLockEnabled: false,
            convLockHash: null,
            convLockedIds: [],
            updatedAt: Date.now(),
          },
          { merge: true },
        ),
        4500,
      );
      await withServerTimeout(syncConvLockMetaToRtdb(caller.uid, false, []), 4500).catch(() => undefined);
      void logSecurityEvent(caller.uid, 'chat_lock_changed', 'Conversation Lock disabled');
      return jsonResponse(200, {
        enabled: false,
        lockedIds: [],
        maxLocked: MAX_LOCKED_CONVERSATIONS,
      });
    }

    // verify
    await withServerTimeout(enforceRateLimit(`convlock_verify_${caller.uid}`, 8, 10 * 60 * 1000), 4000).catch((e) => {
      if (e instanceof HttpError) throw e;
    });
    const snap = await withServerTimeout(secretRef.get(), 4500);
    const data = snap.data() as ConvLockDoc | undefined;

    if (!data?.convLockEnabled || !data.convLockHash) {
      return jsonResponse(200, { verified: true, unlockToken: createUnlockToken(caller.uid) });
    }

    const ok = verifySecretPassword(body.password, data.convLockHash);
    if (!ok) {
      await logSecurityEvent(caller.uid, 'chat_lock_failed', 'Failed Conversation Lock unlock attempt');
      return jsonResponse(200, { verified: false });
    }

    const unlockToken = createUnlockToken(caller.uid);
    return jsonResponse(200, { verified: true, unlockToken });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return jsonResponse(400, { error: err.issues[0]?.message || 'Invalid Conversation Lock request' });
    }
    return handleFunctionError(err);
  }
}
