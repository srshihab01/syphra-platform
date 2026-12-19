import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { getAdminFirestore, isAdminConfigured } from './shared/firebaseAdmin.ts';
import {
  enforceRateLimit,
  handleFunctionError,
  jsonResponse,
  parseJsonBody,
  verifyCaller,
} from './shared/securityHelpers.ts';

const ReportSchema = z.object({
  targetType: z.enum(['user', 'post', 'message', 'group', 'bug']),
  targetId: z.string().min(1).max(128),
  reason: z.string().min(2).max(80),
  details: z.string().min(6).max(1500),
});

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    if (!isAdminConfigured()) {
      return jsonResponse(503, { error: 'Server security credentials are not configured yet.', configured: false });
    }

    const caller = await verifyCaller(req, true);
    await enforceRateLimit(`report_${caller.uid}`, 10, 60 * 60 * 1000);

    const body = ReportSchema.parse(await parseJsonBody(req));
    const docRef = await getAdminFirestore().collection('reports').add({
      reporterUid: caller.uid,
      targetType: body.targetType,
      targetId: body.targetId,
      reason: body.reason,
      details: body.details,
      status: 'open',
      createdAt: FieldValue.serverTimestamp(),
    });

    return jsonResponse(201, { ok: true, id: docRef.id });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return jsonResponse(400, { error: err.issues[0]?.message || 'Invalid report payload' });
    }
    return handleFunctionError(err);
  }
}
