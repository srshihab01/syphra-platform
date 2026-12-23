import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { getAdminFirestore, getAdminRtdb, isAdminConfigured } from './shared/firebaseAdmin.ts';
import {
  enforceRateLimit,
  handleFunctionError,
  jsonResponse,
  parseJsonBody,
  verifyCaller,
} from './shared/securityHelpers.ts';

const CreateNotificationSchema = z.object({
  recipientUid: z.string().min(1).max(128),
  type: z.enum(['reaction', 'comment', 'follow', 'verification', 'security', 'system']),
  title: z.string().min(1).max(120),
  body: z.string().min(1).max(500),
  targetId: z.string().max(128).optional(),
});

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    if (!isAdminConfigured()) {
      return jsonResponse(503, { error: 'Server credentials not configured.', configured: false });
    }

    const caller = await verifyCaller(req, true);
    await enforceRateLimit(`notif_${caller.uid}`, 40, 60 * 1000);

    const body = CreateNotificationSchema.parse(await parseJsonBody(req));
    const privilegedTypes = new Set(['security', 'system', 'verification']);
    if (body.recipientUid !== caller.uid && privilegedTypes.has(body.type)) {
      const isAdminCaller = caller.decoded.admin === true || caller.uid === 'nexgen_officials';
      if (!isAdminCaller) {
        return jsonResponse(403, { error: 'Not allowed to send this notification type to another user.' });
      }
    }
    const firestore = getAdminFirestore();

    let actorName = 'Syphra System';
    let actorPfp = '';
    if (body.recipientUid !== caller.uid || body.type !== 'system') {
      try {
        const userSnap = await getAdminRtdb().ref(`users/${caller.uid}`).get();
        if (userSnap.exists()) {
          const val = userSnap.val() as { name?: string; pfp?: string };
          actorName = val?.name || actorName;
          actorPfp = val?.pfp || '';
        }
      } catch {
        // fallback defaults
      }
    }

    const docRef = await firestore.collection('notifications').add({
      recipientUid: body.recipientUid,
      type: body.type,
      title: body.title.trim(),
      body: body.body.trim(),
      actorUid: caller.uid,
      actorName,
      actorPfp,
      ...(body.targetId ? { targetId: body.targetId } : {}),
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });

    return jsonResponse(201, { ok: true, id: docRef.id });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return jsonResponse(400, { error: err.issues[0]?.message || 'Invalid notification payload' });
    }
    return handleFunctionError(err);
  }
}
