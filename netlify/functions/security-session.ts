import { z } from 'zod';
import { getAdminAuth, getAdminFirestore, isAdminConfigured } from './shared/firebaseAdmin.ts';
import {
  getClientIp,
  handleFunctionError,
  jsonResponse,
  logSecurityEvent,
  parseJsonBody,
  verifyCaller,
  withServerTimeout,
} from './shared/securityHelpers.ts';

const SessionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('register'),
    sessionId: z.string().min(6).max(100),
    deviceLabel: z.string().min(2).max(120),
    platform: z.string().max(60).default('web'),
    browser: z.string().max(60).optional(),
  }),
  z.object({ action: z.literal('list') }),
  z.object({
    action: z.literal('revoke'),
    sessionId: z.string().min(6).max(100),
  }),
  z.object({
    action: z.literal('revokeOthers'),
    sessionId: z.string().min(6).max(100),
  }),
]);

function maskIpAddress(rawIp: string): string {
  const ip = (rawIp || '').trim();
  if (!ip || ip === 'unknown') return 'unknown';
  if (ip.includes('.')) {
    const parts = ip.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.*.*`;
  }
  if (ip.includes(':')) {
    const groups = ip.split(':').filter(Boolean);
    return `${groups.slice(0, 2).join(':')}::*`;
  }
  return 'masked';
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
    const body = SessionSchema.parse(await parseJsonBody(req));
    const sessionsCol = getAdminFirestore().collection('user_sessions');

    if (body.action === 'register') {
      const now = Date.now();
      const docId = `${caller.uid}_${body.sessionId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
      const docRef = sessionsCol.doc(docId);
      const existingSnap = await withServerTimeout(docRef.get(), 4500);
      if (existingSnap.exists) {
        const existingData = existingSnap.data() as { revoked?: boolean; uid?: string } | undefined;
        if (existingData?.uid === caller.uid && existingData.revoked === true) {
          return jsonResponse(401, {
            error: 'This session has been signed out remotely.',
            code: 'SESSION_REVOKED',
          });
        }
      }
      await withServerTimeout(
        docRef.set(
          {
            sessionId: body.sessionId,
            uid: caller.uid,
            deviceLabel: body.deviceLabel,
            platform: body.platform,
            browser: body.browser || '',
            ipMasked: maskIpAddress(getClientIp(req)),
            createdAt: existingSnap.exists ? (existingSnap.data()?.createdAt ?? now) : now,
            lastActiveAt: now,
            revoked: false,
          },
          { merge: true },
        ),
        4500,
      );
      return jsonResponse(200, { ok: true, sessionId: body.sessionId });
    }

    if (body.action === 'list') {
      const snap = await withServerTimeout(
        sessionsCol.where('uid', '==', caller.uid).orderBy('lastActiveAt', 'desc').limit(15).get(),
        4500,
      );
      const sessions = snap.docs.map((d) => d.data());
      return jsonResponse(200, { sessions });
    }

    if (body.action === 'revoke') {
      const docId = `${caller.uid}_${body.sessionId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
      const docRef = sessionsCol.doc(docId);
      const existingSnap = await withServerTimeout(docRef.get(), 4500);
      if (!existingSnap.exists || existingSnap.data()?.uid !== caller.uid) {
        return jsonResponse(404, { error: 'Session not found.' });
      }
      await withServerTimeout(
        docRef.set({ revoked: true, revokedAt: Date.now(), updatedAt: Date.now() }, { merge: true }),
        4500,
      );
      void logSecurityEvent(caller.uid, 'sessions_revoked', 'Signed out a remote device');
      return jsonResponse(200, { ok: true });
    }

    // revokeOthers: revoke all refresh tokens globally, mark other sessions revoked, and issue a fresh token for the current device
    const now = Date.now();
    await getAdminAuth().revokeRefreshTokens(caller.uid);
    const existing = await sessionsCol.where('uid', '==', caller.uid).get();
    const batch = getAdminFirestore().batch();
    existing.docs.forEach((docSnap) => {
      const data = docSnap.data() as { sessionId?: string };
      if (data.sessionId !== body.sessionId) {
        batch.update(docSnap.ref, { revoked: true, revokedAt: now, updatedAt: now });
      } else {
        batch.update(docSnap.ref, { revoked: false, lastActiveAt: now, updatedAt: now });
      }
    });
    await batch.commit();
    const customClaims = caller.decoded.admin === true ? { admin: true } : undefined;
    const customToken = await getAdminAuth().createCustomToken(caller.uid, customClaims).catch(() => null);
    await logSecurityEvent(caller.uid, 'sessions_revoked', 'Signed out all other active devices');
    return jsonResponse(200, { ok: true, customToken: customToken || undefined });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return jsonResponse(400, { error: err.issues[0]?.message || 'Invalid session request' });
    }
    return handleFunctionError(err);
  }
}
