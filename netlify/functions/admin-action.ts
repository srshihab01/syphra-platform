import { z } from 'zod';
import { getAdminAuth, getAdminFirestore, getAdminRtdb, isAdminConfigured } from './shared/firebaseAdmin.ts';
import {
  handleFunctionError,
  jsonResponse,
  parseJsonBody,
  requireAdmin,
  verifyCaller,
} from './shared/securityHelpers.ts';

/**
 * External Admin Control Endpoint (`/api/admin-action`).
 * NOTE: There is NO Admin Dashboard UI inside the user-facing Syphra app.
 * This endpoint lets a separate Admin App perform authenticated moderation,
 * blue-tick approvals, broadcast updates, feature limit changes, and report handling
 * using either Custom Claims (`admin: true`), Firestore `admins/{uid}`, or `admin@nexgen.com`.
 */
const AdminActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('setUserModeration'),
    targetUid: z.string().min(1).max(128),
    blocked_until: z.number().nonnegative().optional(),
    permanentlyDisabled: z.boolean().optional(),
    isVerified: z.boolean().optional(),
    warning: z
      .object({
        active: z.boolean(),
        level: z.union([z.literal(1), z.literal(2)]),
        reason: z.string().max(400).optional(),
        timestamp: z.number(),
      })
      .nullable()
      .optional(),
  }),
  z.object({
    action: z.literal('resolveBlueTick'),
    requestKey: z.string().min(1).max(128),
    targetUid: z.string().max(128).optional(),
    groupId: z.string().max(128).optional(),
    decision: z.enum(['approved', 'rejected']),
  }),
  z.object({
    action: z.literal('updateBroadcastChannel'),
    name: z.string().min(1).max(80).optional(),
    username: z.string().min(2).max(60).optional(),
    bio: z.string().max(300).optional(),
    pfp: z.string().max(500).optional(),
    channelLink: z.string().max(300).optional(),
    isVerified: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('updateFeatureLimits'),
    post_setting: z.union([z.string(), z.number()]).optional(),
    post_disabled: z.boolean().optional(),
    story_setting: z.union([z.string(), z.number()]).optional(),
    story_disabled: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('resolveReport'),
    reportId: z.string().min(1).max(128),
    status: z.enum(['open', 'reviewing', 'resolved', 'dismissed']),
  }),
  z.object({
    action: z.literal('setAdminRole'),
    targetUid: z.string().min(1).max(128),
    isAdmin: z.boolean(),
  }),
]);

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    if (!isAdminConfigured()) {
      return jsonResponse(503, { error: 'Server security credentials are not configured yet.', configured: false });
    }

    const caller = await verifyCaller(req, true);
    await requireAdmin(caller);

    const body = AdminActionSchema.parse(await parseJsonBody(req));
    const rtdb = getAdminRtdb();
    const firestore = getAdminFirestore();

    if (body.action === 'setUserModeration') {
      const updates: Record<string, unknown> = {};
      if (body.blocked_until !== undefined) updates.blocked_until = body.blocked_until;
      if (body.permanentlyDisabled !== undefined) updates.permanentlyDisabled = body.permanentlyDisabled;
      if (body.isVerified !== undefined) updates.isVerified = body.isVerified;
      if (body.warning !== undefined) updates.warning = body.warning;

      await rtdb.ref(`users/${body.targetUid}`).update(updates);
      return jsonResponse(200, { ok: true, targetUid: body.targetUid });
    }

    if (body.action === 'resolveBlueTick') {
      const approved = body.decision === 'approved';
      await rtdb.ref(`blue_tick_requests/${body.requestKey}`).update({
        status: body.decision,
        ...(approved ? {} : { rejected_time: Date.now() }),
      });
      if (body.groupId) {
        await rtdb.ref(`groups/${body.groupId}/isVerified`).set(approved);
      } else if (body.targetUid) {
        await rtdb.ref(`users/${body.targetUid}/isVerified`).set(approved);
        await firestore.collection('notifications').add({
          recipientUid: body.targetUid,
          type: 'verification',
          title: approved ? 'Blue Tick Approved' : 'Verification Update',
          body: approved
            ? 'Your profile verification request has been approved.'
            : 'Your verification request was reviewed and not approved at this time.',
          read: false,
          createdAt: Date.now(),
        });
      }
      return jsonResponse(200, { ok: true, decision: body.decision });
    }

    if (body.action === 'updateBroadcastChannel') {
      const patch: Record<string, unknown> = {};
      if (body.name !== undefined) patch.name = body.name;
      if (body.username !== undefined) patch.username = body.username;
      if (body.bio !== undefined) patch.bio = body.bio;
      if (body.pfp !== undefined) patch.pfp = body.pfp;
      if (body.channelLink !== undefined) patch.channelLink = body.channelLink;
      if (body.isVerified !== undefined) patch.isVerified = body.isVerified;

      await Promise.all([
        rtdb.ref('broadcast_channel').update(patch),
        rtdb.ref('users/nexgen_officials').update(patch),
      ]);
      return jsonResponse(200, { ok: true });
    }

    if (body.action === 'updateFeatureLimits') {
      const patch: Record<string, unknown> = {};
      if (body.post_setting !== undefined) patch.post_setting = body.post_setting;
      if (body.post_disabled !== undefined) patch.post_disabled = body.post_disabled;
      if (body.story_setting !== undefined) patch.story_setting = body.story_setting;
      if (body.story_disabled !== undefined) patch.story_disabled = body.story_disabled;
      await rtdb.ref('system_settings/feature_limits').update(patch);
      return jsonResponse(200, { ok: true });
    }

    if (body.action === 'resolveReport') {
      await firestore.collection('reports').doc(body.reportId).update({
        status: body.status,
        reviewedBy: caller.uid,
        reviewedAt: Date.now(),
      });
      return jsonResponse(200, { ok: true });
    }

    // setAdminRole
    await getAdminAuth().setCustomUserClaims(body.targetUid, { admin: body.isAdmin });
    const adminDoc = firestore.collection('admins').doc(body.targetUid);
    if (body.isAdmin) {
      await adminDoc.set({ uid: body.targetUid, grantedBy: caller.uid, grantedAt: Date.now() });
    } else {
      await adminDoc.delete();
    }
    return jsonResponse(200, { ok: true, targetUid: body.targetUid, isAdmin: body.isAdmin });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return jsonResponse(400, { error: err.issues[0]?.message || 'Invalid admin action payload' });
    }
    return handleFunctionError(err);
  }
}
