import crypto from 'node:crypto';
import { z } from 'zod';
import { isAdminConfigured } from './shared/firebaseAdmin.ts';
import {
  enforceRateLimit,
  getClientIp,
  handleFunctionError,
  jsonResponse,
  logSecurityEvent,
  parseJsonBody,
  verifyCaller,
} from './shared/securityHelpers.ts';

const LoginCheckSchema = z.object({
  phase: z.enum(['precheck', 'failed', 'success']),
  identifier: z.string().max(160).optional(),
});

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    if (!isAdminConfigured()) {
      return jsonResponse(200, { ok: true, configured: false });
    }

    const body = LoginCheckSchema.parse(await parseJsonBody(req));
    const ip = getClientIp(req);

    if (body.phase === 'precheck') {
      const normalizedId = (body.identifier || 'anon').trim().toLowerCase();
      const idHash = crypto.createHash('sha256').update(normalizedId).digest('hex').slice(0, 24);
      await enforceRateLimit(`login_pre_${ip}_${idHash}`, 12, 10 * 60 * 1000);
      return jsonResponse(200, { ok: true });
    }

    if (body.phase === 'failed') {
      await enforceRateLimit(`login_fail_${ip}`, 10, 10 * 60 * 1000);
      return jsonResponse(200, { recorded: true });
    }

    const caller = await verifyCaller(req, false);
    await logSecurityEvent(caller.uid, 'login_success', `Signed in from IP ${ip}`);
    return jsonResponse(200, { ok: true, uid: caller.uid });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return jsonResponse(400, { error: err.issues[0]?.message || 'Invalid request' });
    }
    return handleFunctionError(err);
  }
}
