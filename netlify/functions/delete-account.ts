import crypto from 'node:crypto';
import { z } from 'zod';
import {
  getAdminAuth,
  getAdminFirestore,
  getAdminRtdb,
  isAdminConfigured,
} from './shared/firebaseAdmin.ts';
import {
  buildSyphraOtpEmailTemplate,
  classifyMailError,
  getMailerConfigStatus,
  sendSyphraMail,
} from './shared/mailer.ts';
import {
  enforceRateLimit,
  getClientIp,
  getSessionSecret,
  handleFunctionError,
  jsonResponse,
  logSecurityEvent,
  parseJsonBody,
  verifyCaller,
} from './shared/securityHelpers.ts';

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

const DeleteAccountSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('send_delete_otp') }),
  z.object({
    action: z.literal('confirm_delete'),
    code: z.string().regex(/^\d{6}$/).optional(),
  }),
]);

interface PendingDeleteOtp {
  email: string;
  emailHash: string;
  otpHash: string;
  targetUid: string;
  createdAt: number;
  expiresAt: number;
  attempts: number;
}

function hashEmailKey(email: string): string {
  return crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

function hashOtpCode(code: string, scopeKey: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(`syphra_otp_v1:${scopeKey}:${code.trim()}`)
    .digest('hex');
}

function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  if (!aHex || !bHex || aHex.length !== bHex.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(aHex, 'hex'), Buffer.from(bHex, 'hex'));
  } catch {
    return false;
  }
}

function isRealEmail(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const clean = raw.trim().toLowerCase();
  if (!clean || clean.length > 160 || /\s/.test(clean)) return false;
  if (/@nexagen\.com$/i.test(clean) || /^user_\+?\d+@/i.test(clean)) return false;
  return /^([a-z0-9._%+-]+)@([a-z0-9.-]+\.[a-z]{2,})$/i.test(clean);
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  if (local.length <= 2) return `${local[0] || '*'}*@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(6, Math.max(2, local.length - 2)))}@${domain}`;
}

function getSiteOrigin(req: Request): string {
  const envUrl = (process.env.URL || process.env.APP_URL || '').trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  const origin = req.headers.get('origin') || req.headers.get('referer') || '';
  if (origin) {
    try {
      return new URL(origin).origin;
    } catch {
      // ignore invalid origin
    }
  }
  return '';
}

function resolveVerifiedAccountEmail(userVal: Record<string, unknown> | null): string {
  if (!userVal) return '';
  if (isRealEmail(userVal.verifiedEmail)) return userVal.verifiedEmail.trim().toLowerCase();
  if (userVal.emailVerified === true && isRealEmail(userVal.email)) {
    return userVal.email.trim().toLowerCase();
  }
  return '';
}

async function purgeUserFromFirestore(uid: string): Promise<void> {
  const fs = getAdminFirestore();
  const deleteByQuery = async (collection: string, field: string) => {
    try {
      const snap = await fs.collection(collection).where(field, '==', uid).limit(400).get();
      if (snap.empty) return;
      const batch = fs.batch();
      snap.docs.forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
    } catch (err) {
      console.warn(`[delete-account] Firestore cleanup warning (${collection}.${field}):`, err);
    }
  };

  await Promise.all([
    deleteByQuery('notifications', 'recipientUid'),
    deleteByQuery('notifications', 'actorUid'),
    deleteByQuery('support_tickets', 'uid'),
    deleteByQuery('reports', 'reporterUid'),
  ]);
}

async function purgeAllUserData(uid: string): Promise<void> {
  const rtdb = getAdminRtdb();
  const adminAuth = getAdminAuth();

  const [
    userSnap,
    postsSnap,
    followersSnap,
    followingSnap,
    followsSnap,
    userChatsSnap,
  ] = await Promise.all([
    rtdb.ref(`users/${uid}`).get().catch(() => null),
    rtdb.ref(`posts/${uid}`).get().catch(() => null),
    rtdb.ref(`followers/${uid}`).get().catch(() => null),
    rtdb.ref(`following/${uid}`).get().catch(() => null),
    rtdb.ref(`follows/${uid}`).get().catch(() => null),
    rtdb.ref(`user_chats/${uid}`).get().catch(() => null),
  ]);

  const userVal =
    userSnap && userSnap.exists() && typeof userSnap.val() === 'object'
      ? (userSnap.val() as Record<string, unknown>)
      : {};

  const updates: Record<string, null> = {
    [`users/${uid}`]: null,
    [`user_credentials/${uid}`]: null,
    [`user_security/${uid}`]: null,
    [`user_sessions/${uid}`]: null,
    [`user_notifications/${uid}`]: null,
    [`user_collections/${uid}`]: null,
    [`user_saved_posts/${uid}`]: null,
    [`user_chats/${uid}`]: null,
    [`posts/${uid}`]: null,
    [`stories/${uid}`]: null,
    [`followers/${uid}`]: null,
    [`following/${uid}`]: null,
    [`follows/${uid}`]: null,
    [`status/${uid}`]: null,
    [`blue_tick_requests/${uid}`]: null,
    [`email_otp_pending/verify_${uid}`]: null,
    [`email_otp_pending/recovery_${uid}_2fa`]: null,
    [`email_otp_pending/recovery_${uid}_chatlock`]: null,
    [`email_otp_pending/delete_${uid}`]: null,
  };

  const username = typeof userVal.username === 'string' ? userVal.username.trim().toLowerCase() : '';
  if (username) {
    updates[`username_index/${username}`] = null;
  }

  const phone = typeof userVal.phone === 'string' ? userVal.phone.trim() : '';
  if (phone) {
    updates[`phone_index/${phone}`] = null;
  }

  const emailsToClear = new Set<string>();
  if (isRealEmail(userVal.email)) emailsToClear.add(userVal.email.trim().toLowerCase());
  if (isRealEmail(userVal.verifiedEmail)) emailsToClear.add(userVal.verifiedEmail.trim().toLowerCase());
  for (const em of emailsToClear) {
    updates[`email_index/${hashEmailKey(em)}`] = null;
  }

  // Delete post share indexes & reactions/comments for caller's posts
  if (postsSnap && postsSnap.exists() && typeof postsSnap.val() === 'object') {
    const postIds = Object.keys(postsSnap.val() as Record<string, unknown>);
    for (const postId of postIds) {
      updates[`share_index/${postId}`] = null;
      updates[`post_reactions/${uid}_${postId}`] = null;
      updates[`post_comments/${uid}_${postId}`] = null;
    }
  }

  // Remove uid from peers' follower/following/follows lists
  if (followersSnap && followersSnap.exists() && typeof followersSnap.val() === 'object') {
    for (const peerUid of Object.keys(followersSnap.val() as Record<string, unknown>)) {
      if (peerUid && peerUid !== uid) {
        updates[`following/${peerUid}/${uid}`] = null;
        updates[`follows/${peerUid}/${uid}`] = null;
      }
    }
  }
  const followingPeers = new Set<string>();
  if (followingSnap && followingSnap.exists() && typeof followingSnap.val() === 'object') {
    Object.keys(followingSnap.val() as Record<string, unknown>).forEach((p) => followingPeers.add(p));
  }
  if (followsSnap && followsSnap.exists() && typeof followsSnap.val() === 'object') {
    Object.keys(followsSnap.val() as Record<string, unknown>).forEach((p) => followingPeers.add(p));
  }
  for (const peerUid of followingPeers) {
    if (peerUid && peerUid !== uid) {
      updates[`followers/${peerUid}/${uid}`] = null;
    }
  }

  // Update peer chat rows metadata so partner sees "Account Not Found" immediately
  if (userChatsSnap && userChatsSnap.exists() && typeof userChatsSnap.val() === 'object') {
    for (const partnerId of Object.keys(userChatsSnap.val() as Record<string, unknown>)) {
      if (partnerId && !partnerId.startsWith('-') && partnerId !== 'nexgen_broadcast' && partnerId !== uid) {
        updates[`user_chats/${partnerId}/${uid}/pfp`] = null;
        updates[`user_chats/${partnerId}/${uid}/name`] = null;
      }
    }
  }

  // Commit RTDB purge in chunks (safe for very large fan-out)
  const keys = Object.keys(updates);
  const chunkSize = 250;
  for (let i = 0; i < keys.length; i += chunkSize) {
    const chunk: Record<string, null> = {};
    for (const k of keys.slice(i, i + chunkSize)) {
      chunk[k] = null;
    }
    await rtdb.ref().update(chunk);
  }

  // Clean up any leftover email_otp_pending records owned by this uid
  try {
    const pendingSnap = await rtdb.ref('email_otp_pending').get();
    if (pendingSnap.exists() && typeof pendingSnap.val() === 'object') {
      const pendingRemovals: Record<string, null> = {};
      for (const [k, v] of Object.entries(pendingSnap.val() as Record<string, Record<string, unknown>>)) {
        if (k.includes(uid) || v?.targetUid === uid) {
          pendingRemovals[`email_otp_pending/${k}`] = null;
        }
      }
      if (Object.keys(pendingRemovals).length > 0) {
        await rtdb.ref().update(pendingRemovals);
      }
    }
  } catch (err) {
    console.warn('[delete-account] email_otp_pending sweep warning:', err);
  }

  // Best-effort Firestore cleanup
  await purgeUserFromFirestore(uid);

  // Finally delete Firebase Auth account (ignore if already removed)
  try {
    await adminAuth.deleteUser(uid);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code !== 'auth/user-not-found') {
      throw err;
    }
  }
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }
  if (req.method !== 'POST') {
    return jsonResponse(405, { ok: false, error: 'Method not allowed.' });
  }

  try {
    if (!isAdminConfigured()) {
      return jsonResponse(503, { ok: false, error: 'Server is not configured yet.' });
    }

    const caller = await verifyCaller(req, true);
    if (caller.uid === 'nexgen_officials') {
      return jsonResponse(403, { ok: false, error: 'Official account cannot be deleted here.' });
    }

    const rawBody = await parseJsonBody<unknown>(req);
    const parsed = DeleteAccountSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonResponse(400, { ok: false, error: 'Invalid request payload.' });
    }
    const body = parsed.data;
    const ip = getClientIp(req);
    const rtdb = getAdminRtdb();
    const userSnap = await rtdb.ref(`users/${caller.uid}`).get();
    const userVal =
      userSnap.exists() && typeof userSnap.val() === 'object'
        ? (userSnap.val() as Record<string, unknown>)
        : null;
    const verifiedEmail = resolveVerifiedAccountEmail(userVal);

    if (body.action === 'send_delete_otp') {
      if (!verifiedEmail) {
        return jsonResponse(200, { ok: true, requiresOtp: false });
      }

      await enforceRateLimit(`delete_otp_uid_${caller.uid}`, 5, 15 * 60 * 1000);
      await enforceRateLimit(`delete_otp_ip_${ip}`, 10, 15 * 60 * 1000);

      const mailerStatus = getMailerConfigStatus();
      if (!mailerStatus.configured) {
        return jsonResponse(503, {
          ok: false,
          code: 'MAILER_UNCONFIGURED',
          error: 'Email OTP service is not configured yet in Netlify.',
        });
      }

      const code = generateSixDigitOtp();
      const emailHash = hashEmailKey(verifiedEmail);
      const scopeKey = `delete:${caller.uid}:${emailHash}`;
      const record: PendingDeleteOtp = {
        email: verifiedEmail,
        emailHash,
        otpHash: hashOtpCode(code, scopeKey),
        targetUid: caller.uid,
        createdAt: Date.now(),
        expiresAt: Date.now() + OTP_TTL_MS,
        attempts: 0,
      };
      await rtdb.ref(`email_otp_pending/delete_${caller.uid}`).set(record);

      const userProfileSnap = await rtdb.ref(`users/${caller.uid}`).get().catch(() => null);
      const userProfile = (userProfileSnap?.val() || {}) as { name?: string; username?: string; pfp?: string; isVerified?: boolean };
      const rawPfp = String(userProfile.pfp || '').trim();
      const tpl = buildSyphraOtpEmailTemplate({
        purpose: 'delete',
        code,
        recipientEmail: verifiedEmail,
        recipientName: String(userProfile.name || userProfile.username || '').trim().slice(0, 80),
        recipientAvatarUrl: /^https:\/\//i.test(rawPfp) && rawPfp.length <= 512 ? rawPfp : '',
        recipientVerified: Boolean(userProfile.isVerified),
        expiresMinutes: 10,
        siteUrl: getSiteOrigin(req),
      });

      try {
        await sendSyphraMail({
          to: verifiedEmail,
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
        });
      } catch (mailErr) {
        const info = classifyMailError(mailErr);
        console.error('[delete-account] OTP send failed:', info.code, mailErr);
        return jsonResponse(502, { ok: false, code: info.code, error: info.message });
      }

      await logSecurityEvent(caller.uid, 'account_delete_otp_sent', `Deletion OTP sent from ${ip}`);
      return jsonResponse(200, {
        ok: true,
        requiresOtp: true,
        maskedEmail: maskEmail(verifiedEmail),
        expiresInSec: 600,
      });
    }

    // confirm_delete
    await enforceRateLimit(`delete_confirm_uid_${caller.uid}`, 8, 15 * 60 * 1000);
    await enforceRateLimit(`delete_confirm_ip_${ip}`, 12, 15 * 60 * 1000);

    if (verifiedEmail) {
      const code = (body.code || '').replace(/\D/g, '').trim();
      if (!/^\d{6}$/.test(code)) {
        return jsonResponse(400, {
          ok: false,
          code: 'OTP_REQUIRED',
          error: 'Enter the 6-digit verification code sent to your verified email.',
        });
      }

      const otpRef = rtdb.ref(`email_otp_pending/delete_${caller.uid}`);
      const otpSnap = await otpRef.get();
      if (!otpSnap.exists()) {
        return jsonResponse(400, {
          ok: false,
          error: 'No active deletion code found. Please request a new code.',
        });
      }
      const pending = otpSnap.val() as PendingDeleteOtp;
      const emailHash = hashEmailKey(verifiedEmail);
      if (pending.targetUid !== caller.uid || pending.email !== verifiedEmail || pending.emailHash !== emailHash) {
        return jsonResponse(400, {
          ok: false,
          error: 'Deletion code mismatch. Please request a new code.',
        });
      }
      if (Date.now() > Number(pending.expiresAt || 0)) {
        await otpRef.remove().catch(() => {});
        return jsonResponse(400, {
          ok: false,
          error: 'Verification code has expired. Please request a new code.',
        });
      }
      if ((pending.attempts || 0) >= OTP_MAX_ATTEMPTS) {
        await otpRef.remove().catch(() => {});
        return jsonResponse(429, {
          ok: false,
          error: 'Too many wrong attempts. Please request a new code.',
        });
      }

      const expected = hashOtpCode(code, `delete:${caller.uid}:${emailHash}`);
      if (!timingSafeHexEqual(expected, pending.otpHash)) {
        const tx = await otpRef.child('attempts').transaction((cur) => Number(cur || 0) + 1);
        const nextAttempts = Number(tx.snapshot.val() || 0);
        if (nextAttempts >= OTP_MAX_ATTEMPTS) {
          await otpRef.remove().catch(() => {});
          return jsonResponse(429, {
            ok: false,
            error: 'Too many wrong attempts. Please request a new code.',
          });
        }
        return jsonResponse(403, { ok: false, error: 'Incorrect 6-digit verification code.' });
      }
    }

    await purgeAllUserData(caller.uid);
    await logSecurityEvent(caller.uid, 'account_deleted_permanently', `Account deleted permanently from ${ip}`);

    return jsonResponse(200, { ok: true, deleted: true });
  } catch (err) {
    return handleFunctionError(err);
  }
}

export const config = {
  path: ['/api/delete-account', '/.netlify/functions/delete-account'],
};
