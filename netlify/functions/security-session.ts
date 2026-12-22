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
      await withServerTimeout(
        sessionsCol.doc(docId).set(
          {
            sessionId: body.sessionId,
            uid: caller.uid,
            deviceLabel: body.deviceLabel,
            platform: body.platform,
            browser: body.browser || '',
            ipMasked: getClientIp(req),
            createdAt: now,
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
      await withServerTimeout(sessionsCol.doc(docId).set({ revoked: true, updatedAt: Date.now() }, { merge: true }), 4500);
      void logSecurityEvent(caller.uid, 'sessions_revoked', 'Signed out a remote device');
      return jsonResponse(200, { ok: true });
    }

    // revokeOthers
    await getAdminAuth().revokeRefreshTokens(caller.uid);
    const existing = await sessionsCol.where('uid', '==', caller.uid).get();
    const batch = getAdminFirestore().batch();
    existing.docs.forEach((docSnap) => {
      const data = docSnap.data() as { sessionId?: string };
      if (data.sessionId !== body.sessionId) {
        batch.update(docSnap.ref, { revoked: true });
      }
    });
    await batch.commit();
    await logSecurityEvent(caller.uid, 'sessions_revoked', 'Signed out all other active devices');
    return jsonResponse(200, { ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return jsonResponse(400, { error: err.issues[0]?.message || 'Invalid session request' });
    }
    return handleFunctionError(err);
  }
}
