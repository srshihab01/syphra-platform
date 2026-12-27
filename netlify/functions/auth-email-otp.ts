import crypto from 'node:crypto';
import { z } from 'zod';
import { getAdminAuth, getAdminFirestore, getAdminRtdb, getFirebaseAdminInitError, isAdminConfigured } from './shared/firebaseAdmin.ts';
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
  hashSecretPassword,
  HttpError,
  jsonResponse,
  logSecurityEvent,
  parseJsonBody,
  verifyCaller,
} from './shared/securityHelpers.ts';

const BLOCKED_EMAIL_DOMAINS = new Set([
  'nexagen.com',
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'fake.com',
  'invalid.com',
  'localhost',
]);

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_MAX_ATTEMPTS = 5;
const OTP_DAILY_MAX = 3;
const OTP_DAILY_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours
const EMAIL_CHANGE_COOLDOWN_MS = 72 * 60 * 60 * 1000; // 72 hours

function formatRemainingDuration(ms: number): string {
  const totalMinutes = Math.max(1, Math.ceil(ms / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  return `${minutes} min`;
}

async function consumeDailyOtpQuota(
  rtdb: ReturnType<typeof getAdminRtdb>,
  scopeKey: string,
): Promise<
  | { allowed: true; sentAt: number; remainingToday: number; resetAt: number }
  | { allowed: false; retryAfterSec: number; resetAt: number; error: string }
> {
  const now = Date.now();
  const safeKey = scopeKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const quotaRef = rtdb.ref(`email_otp_quota/${safeKey}`);
  const cutoff = now - OTP_DAILY_WINDOW_MS;

  let blockedResetAt = 0;
  let countAfter = 0;
  let earliest = now;

  const tx = await quotaRef.transaction((current) => {
    const raw = (current && typeof current === 'object' ? (current as { sends?: unknown }).sends : []) as unknown;
    const list = Array.isArray(raw)
      ? raw.map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > cutoff)
      : [];
    list.sort((a, b) => a - b);
    if (list.length >= OTP_DAILY_MAX) {
      blockedResetAt = list[0] + OTP_DAILY_WINDOW_MS;
      return; // abort
    }
    const next = [...list, now];
    countAfter = next.length;
    earliest = next[0];
    return { sends: next, updatedAt: now };
  });

  if (!tx.committed) {
    const resetAt = blockedResetAt > now ? blockedResetAt : now + OTP_DAILY_WINDOW_MS;
    const remainingMs = Math.max(60_000, resetAt - now);
    const retryAfterSec = Math.ceil(remainingMs / 1000);
    return {
      allowed: false,
      retryAfterSec,
      resetAt,
      error: `You have already requested 3 verification codes in the last 24 hours. Please try again in ${formatRemainingDuration(remainingMs)}.`,
    };
  }

  return {
    allowed: true,
    sentAt: now,
    remainingToday: Math.max(0, OTP_DAILY_MAX - countAfter),
    resetAt: earliest + OTP_DAILY_WINDOW_MS,
  };
}

async function rollbackDailyOtpQuota(
  rtdb: ReturnType<typeof getAdminRtdb>,
  scopeKey: string,
  sentAt: number,
): Promise<void> {
  const safeKey = scopeKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const quotaRef = rtdb.ref(`email_otp_quota/${safeKey}`);
  await quotaRef
    .transaction((current) => {
      if (!current || typeof current !== 'object') return current;
      const raw = (current as { sends?: unknown }).sends;
      if (!Array.isArray(raw)) return current;
      let removed = false;
      const next = raw
        .map((v) => Number(v))
        .filter((n) => {
          if (!removed && n === sentAt) {
            removed = true;
            return false;
          }
          return Number.isFinite(n);
        });
      return { sends: next, updatedAt: Date.now() };
    })
    .catch(() => {});
}

async function getEmailChangeLockState(
  rtdb: ReturnType<typeof getAdminRtdb>,
  uid: string,
): Promise<{ locked: boolean; currentEmail: string; resetAt: number; retryAfterSec: number }> {
  const snap = await rtdb.ref(`users/${uid}`).get();
  const data = (snap.val() || {}) as {
    email?: string;
    verifiedEmail?: string;
    emailVerified?: boolean;
    emailVerifiedAt?: number;
    emailChangeAllowedAt?: number;
  };
  const currentEmail = String(data.verifiedEmail || data.email || '').trim().toLowerCase();
  const explicitAllowedAt = Number(data.emailChangeAllowedAt || 0);
  const derivedAllowedAt =
    data.emailVerified && Number(data.emailVerifiedAt || 0) > 0
      ? Number(data.emailVerifiedAt) + EMAIL_CHANGE_COOLDOWN_MS
      : 0;
  const resetAt = Math.max(explicitAllowedAt, derivedAllowedAt);
  const now = Date.now();
  if (data.emailVerified && isStrictRealEmail(currentEmail) && resetAt > now) {
    return {
      locked: true,
      currentEmail,
      resetAt,
      retryAfterSec: Math.ceil((resetAt - now) / 1000),
    };
  }
  return { locked: false, currentEmail, resetAt: 0, retryAfterSec: 0 };
}

function isStrictRealEmail(raw: string): boolean {
  const clean = (raw || '').trim().toLowerCase();
  if (!clean || clean.length > 160 || /\s/.test(clean)) return false;
  if (clean.includes('..')) return false;
  if (/@nexagen\.com$/i.test(clean) || /^user_\+?\d+@/i.test(clean)) return false;
  const match = clean.match(/^([a-z0-9._%+-]+)@([a-z0-9.-]+\.[a-z]{2,})$/i);
  if (!match) return false;
  const domain = match[2].toLowerCase();
  if (BLOCKED_EMAIL_DOMAINS.has(domain)) return false;
  return true;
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

async function getRecipientProfileMeta(
  rtdb: ReturnType<typeof getAdminRtdb>,
  uid: string,
): Promise<{ name: string; avatarUrl: string; isVerified: boolean }> {
  try {
    const snap = await rtdb.ref(`users/${uid}`).get();
    const data = (snap.val() || {}) as { name?: string; username?: string; pfp?: string; isVerified?: boolean };
    const name = String(data.name || data.username || '').trim().slice(0, 80);
    const rawPfp = String(data.pfp || '').trim();
    const avatarUrl = /^https:\/\//i.test(rawPfp) && rawPfp.length <= 512 ? rawPfp : '';
    return { name, avatarUrl, isVerified: Boolean(data.isVerified) };
  } catch {
    return { name: '', avatarUrl: '', isVerified: false };
  }
}

interface PendingOtpRecord {
  email: string;
  emailHash: string;
  otpHash: string;
  targetUid: string;
  createdAt: number;
  expiresAt: number;
  attempts: number;
  purpose: 'verify' | 'reset';
  resetTokenHash?: string;
  resetTokenExpiresAt?: number;
}

function hashResetToken(token: string, scopeKey: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(`syphra_reset_token_v1:${scopeKey}:${token.trim()}`)
    .digest('hex');
}

const EmailOtpActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }),
  z
    .object({
      action: z.literal('resolve_login'),
      email: z.string().min(1).max(160).optional(),
      identifier: z.string().min(1).max(160).optional(),
    })
    .refine((v) => Boolean((v.email || v.identifier || '').trim()), {
      message: 'Please enter email address, phone number, or username.',
    }),
  z.object({ action: z.literal('send_verify_otp'), email: z.string().min(3).max(160) }),
  z.object({
    action: z.literal('confirm_verify_otp'),
    email: z.string().min(3).max(160),
    code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
  }),
  z.object({ action: z.literal('remove_email') }),
  z.object({ action: z.literal('request_reset_otp'), email: z.string().min(3).max(160) }),
  z.object({
    action: z.literal('verify_reset_otp'),
    email: z.string().min(3).max(160),
    code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
  }),
  z.object({
    action: z.literal('confirm_reset_otp'),
    email: z.string().min(3).max(160),
    code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit verification code.').optional(),
    resetToken: z.string().min(32).max(128).optional(),
    newPassword: z.string().min(6, 'Password must be at least 6 characters.').max(128),
  }),
  z.object({
    action: z.literal('send_recovery_otp'),
    target: z.enum(['2fa', 'chatlock']),
    email: z.string().min(3).max(160),
  }),
  z.object({
    action: z.literal('confirm_recovery_otp'),
    target: z.enum(['2fa', 'chatlock']),
    email: z.string().min(3).max(160),
    code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
  }),
]);

function normalizePhoneCandidatesServer(raw: string): string[] {
  const normalized = raw.replace(/[\s\-()]/g, '');
  if (!/^\+?[0-9]{7,15}$/.test(normalized)) return [];
  const candidates: string[] = [];
  const push = (val: string) => {
    if (val && !candidates.includes(val)) candidates.push(val);
  };
  if (normalized.startsWith('+')) {
    push(normalized);
  } else if (normalized.startsWith('00')) {
    push(`+${normalized.slice(2)}`);
  } else if (/^01[3-9]\d{8}$/.test(normalized)) {
    push(`+880${normalized.slice(1)}`);
  } else if (/^1[3-9]\d{8}$/.test(normalized)) {
    push(`+880${normalized}`);
    push(`+${normalized}`);
  } else if (/^8801[3-9]\d{8}$/.test(normalized)) {
    push(`+${normalized}`);
  } else {
    push(`+${normalized}`);
  }
  return candidates;
}

async function resolveUidToAuthEmail(uid: string): Promise<{ uid: string; authEmail: string } | null> {
  if (!uid) return null;
  const adminAuth = getAdminAuth();
  try {
    const authUser = await adminAuth.getUser(uid);
    if (authUser?.email) {
      return { uid: authUser.uid, authEmail: authUser.email.toLowerCase() };
    }
  } catch {
    // auth user deleted or missing
  }
  return null;
}

async function findUidByRealEmail(email: string): Promise<{ uid: string; authEmail: string } | null> {
  const emailHash = hashEmailKey(email);
  const rtdb = getAdminRtdb();
  const adminAuth = getAdminAuth();

  // 1. Check RTDB email_index first (covers phone-created accounts with verified Gmail)
  const idxSnap = await rtdb.ref(`email_index/${emailHash}`).get();
  if (idxSnap.exists()) {
    const uid = String(idxSnap.val() || '');
    if (uid) {
      const resolved = await resolveUidToAuthEmail(uid);
      if (resolved) return resolved;
      // Stale index pointing to a deleted Auth user — clean it up so the email becomes free!
      await rtdb.ref(`email_index/${emailHash}`).remove().catch(() => {});
    }
  }

  // 2. Fallback: check Firebase Auth directly (covers accounts created directly via email/password)
  try {
    const authUser = await adminAuth.getUserByEmail(email);
    if (authUser?.uid) {
      // Backfill email_index lazily only if unclaimed
      const cur = await rtdb.ref(`email_index/${emailHash}`).get();
      if (!cur.exists()) {
        await rtdb.ref(`email_index/${emailHash}`).set(authUser.uid).catch(() => {});
      }
      return { uid: authUser.uid, authEmail: (authUser.email || email).toLowerCase() };
    }
  } catch {
    // not found in Firebase Auth
  }

  return null;
}

async function resolveLoginIdentifierServer(rawIdentifier: string): Promise<{ uid: string; authEmail: string } | null> {
  const identifier = (rawIdentifier || '').trim();
  if (!identifier) return null;
  const rtdb = getAdminRtdb();
  const adminAuth = getAdminAuth();

  // Email
  if (identifier.includes('@') && !identifier.startsWith('@')) {
    const cleanEmail = identifier.toLowerCase();
    if (!isStrictRealEmail(cleanEmail)) {
      try {
        const direct = await adminAuth.getUserByEmail(cleanEmail);
        return direct?.email ? { uid: direct.uid, authEmail: direct.email.toLowerCase() } : null;
      } catch {
        return null;
      }
    }
    return findUidByRealEmail(cleanEmail);
  }

  // Phone number
  const normalizedRaw = identifier.replace(/[\s\-()]/g, '');
  if (/^\+?[0-9]{7,15}$/.test(normalizedRaw)) {
    const candidates = normalizePhoneCandidatesServer(normalizedRaw);
    for (const phone of candidates) {
      const idxSnap = await rtdb.ref(`phone_index/${phone}`).get();
      if (idxSnap.exists()) {
        const uid = String(idxSnap.val() || '');
        const resolved = await resolveUidToAuthEmail(uid);
        if (resolved) return resolved;
      }
      const fallbackEmail = `user_${phone.replace('+', '')}@nexagen.com`;
      try {
        const authUser = await adminAuth.getUserByEmail(fallbackEmail);
        if (authUser?.uid && authUser.email) {
          return { uid: authUser.uid, authEmail: authUser.email.toLowerCase() };
        }
      } catch {
        // continue checking remaining normalized candidates
      }
    }
    return null;
  }

  // Username
  const cleanUsername = identifier.replace(/^@+/, '').trim().toLowerCase();
  if (!cleanUsername || !/^[a-z0-9_]{2,32}$/.test(cleanUsername)) return null;
  const unameSnap = await rtdb.ref(`username_index/${cleanUsername}`).get();
  if (!unameSnap.exists()) return null;
  const uid = String(unameSnap.val() || '');
  return resolveUidToAuthEmail(uid);
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    const body = EmailOtpActionSchema.parse(await parseJsonBody(req));
    const ip = getClientIp(req);
    const mailerStatus = getMailerConfigStatus();

    if (body.action === 'status') {
      let emailVerified = false;
      let verifiedEmail = '';
      if (isAdminConfigured()) {
        try {
          const caller = await verifyCaller(req, false);
          const snap = await getAdminRtdb().ref(`users/${caller.uid}`).get();
          const u = (snap.val() || {}) as { emailVerified?: boolean; verifiedEmail?: string };
          emailVerified = Boolean(u.emailVerified && u.verifiedEmail);
          verifiedEmail = u.verifiedEmail || '';
        } catch {
          // caller unauthenticated — just return mailer capability
        }
      }
      return jsonResponse(200, {
        ok: true,
        adminConfigured: isAdminConfigured(),
        mailerConfigured: mailerStatus.configured,
        hasBrevo: mailerStatus.hasBrevo,
        hasSmtp: mailerStatus.hasSmtp,
        primaryProvider: mailerStatus.primaryProvider,
        emailVerified,
        verifiedEmail,
      });
    }

    if (!isAdminConfigured()) {
      const initErr = getFirebaseAdminInitError();
      return jsonResponse(503, {
        ok: false,
        code: initErr || 'ADMIN_UNAVAILABLE',
        error:
          initErr === 'INVALID_SERVICE_ACCOUNT_JSON'
            ? 'FIREBASE_SERVICE_ACCOUNT JSON is invalid. Paste the raw JSON without outer quotes.'
            : 'Server security credentials are not configured yet.',
      });
    }

    const rtdb = getAdminRtdb();
    const adminAuth = getAdminAuth();
    const siteUrl = getSiteOrigin(req);

    // PUBLIC: Resolve email / phone / username -> exact Firebase Auth login email (Admin SDK bypasses auth==null RTDB blocks)
    if (body.action === 'resolve_login') {
      const rawIdentifier = (body.identifier || body.email || '').trim();
      await enforceRateLimit(`email_resolve_${ip}`, 25, 10 * 60 * 1000);
      const match = await resolveLoginIdentifierServer(rawIdentifier);
      if (!match) {
        return jsonResponse(200, { ok: true, found: false });
      }
      return jsonResponse(200, { ok: true, loginEmail: match.authEmail, found: true });
    }

    // PUBLIC: Request Password Reset 6-digit OTP (100% real Account Not Found check)
    if (body.action === 'request_reset_otp') {
      const email = body.email.trim().toLowerCase();
      if (!isStrictRealEmail(email)) {
        return jsonResponse(400, {
          ok: false,
          code: 'INVALID_EMAIL',
          error: 'Please enter a valid real email address (e.g. name@gmail.com).',
        });
      }
      await enforceRateLimit(`reset_otp_ip_${ip}`, 10, 15 * 60 * 1000);
      const emailHash = hashEmailKey(email);

      const account = await findUidByRealEmail(email);
      if (!account) {
        return jsonResponse(404, {
          ok: false,
          code: 'ACCOUNT_NOT_FOUND',
          error: 'Account not found for this email address.',
        });
      }

      if (!mailerStatus.configured) {
        return jsonResponse(503, {
          ok: false,
          code: 'MAILER_UNCONFIGURED',
          error: 'Email OTP service is not configured yet. Please check mail settings on the server.',
        });
      }

      const quotaKey = `reset_${account.uid}`;
      const quota = await consumeDailyOtpQuota(rtdb, quotaKey);
      if (!quota.allowed) {
        return jsonResponse(429, {
          ok: false,
          code: 'OTP_DAILY_LIMIT',
          retryAfterSec: quota.retryAfterSec,
          resetAt: quota.resetAt,
          error: quota.error,
        });
      }

      const code = generateSixDigitOtp();
      const scopeKey = `reset:${emailHash}`;
      const record: PendingOtpRecord = {
        email,
        emailHash,
        otpHash: hashOtpCode(code, scopeKey),
        targetUid: account.uid,
        createdAt: Date.now(),
        expiresAt: Date.now() + OTP_TTL_MS,
        attempts: 0,
        purpose: 'reset',
      };
      await rtdb.ref(`email_otp_pending/reset_${emailHash}`).set(record);

      const profileMeta = await getRecipientProfileMeta(rtdb, account.uid);
      const tpl = buildSyphraOtpEmailTemplate({
        purpose: 'reset',
        code,
        recipientEmail: email,
        recipientName: profileMeta.name,
        recipientAvatarUrl: profileMeta.avatarUrl,
        recipientVerified: profileMeta.isVerified,
        expiresMinutes: 10,
        siteUrl,
      });
      let mailResult: { provider: 'brevo' | 'smtp'; usedBackup: boolean; messageId?: string };
      try {
        mailResult = await sendSyphraMail({
          to: email,
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
        });
      } catch (mailErr) {
        await rtdb.ref(`email_otp_pending/reset_${emailHash}`).remove().catch(() => {});
        await rollbackDailyOtpQuota(rtdb, quotaKey, quota.sentAt);
        const info = classifyMailError(mailErr);
        console.error('[auth-email-otp] reset mail send failed:', info.code, mailErr instanceof Error ? mailErr.message : mailErr);
        return jsonResponse(502, {
          ok: false,
          code: info.code,
          error: info.message,
        });
      }

      await logSecurityEvent(
        account.uid,
        'password_reset_otp_sent',
        `Reset OTP sent via ${mailResult.provider}${mailResult.messageId ? ` (${mailResult.messageId})` : ''}`,
      );
      return jsonResponse(200, {
        ok: true,
        sent: true,
        provider: mailResult.provider,
        usedBackup: mailResult.usedBackup,
        expiresInSec: 600,
        remainingToday: quota.remainingToday,
        resetAt: quota.resetAt,
      });
    }

    // PUBLIC: Step 2 of Password Reset — Verify 6-digit OTP and issue a single-use resetToken
    if (body.action === 'verify_reset_otp') {
      const email = body.email.trim().toLowerCase();
      if (!isStrictRealEmail(email)) {
        return jsonResponse(400, { ok: false, error: 'Please enter a valid email address.' });
      }
      const emailHash = hashEmailKey(email);
      await enforceRateLimit(`reset_verify_ip_${ip}`, 15, 15 * 60 * 1000);
      await enforceRateLimit(`reset_verify_mail_${emailHash.slice(0, 24)}`, 10, 15 * 60 * 1000);
      const otpRef = rtdb.ref(`email_otp_pending/reset_${emailHash}`);
      const snap = await otpRef.get();
      if (!snap.exists()) {
        return jsonResponse(400, { ok: false, error: 'No active reset code found. Please request a new code.' });
      }
      const pending = snap.val() as PendingOtpRecord;
      if (Date.now() > Number(pending.expiresAt || 0)) {
        await otpRef.remove();
        return jsonResponse(400, { ok: false, error: 'Verification code has expired. Please request a new code.' });
      }
      if ((pending.attempts || 0) >= OTP_MAX_ATTEMPTS) {
        await otpRef.remove();
        return jsonResponse(429, { ok: false, error: 'Too many wrong attempts. Please request a new code.' });
      }
      if (!pending.otpHash) {
        return jsonResponse(400, { ok: false, error: 'Verification code was already used. Please request a new code.' });
      }

      const expected = hashOtpCode(body.code, `reset:${emailHash}`);
      if (!timingSafeHexEqual(expected, pending.otpHash)) {
        const tx = await otpRef.child('attempts').transaction((cur) => Number(cur || 0) + 1);
        const nextAttempts = Number(tx.snapshot.val() || 0);
        if (nextAttempts >= OTP_MAX_ATTEMPTS) {
          await otpRef.remove().catch(() => {});
          return jsonResponse(429, { ok: false, error: 'Too many wrong attempts. Please request a new code.' });
        }
        return jsonResponse(403, { ok: false, error: 'Incorrect 6-digit verification code.' });
      }

      const resetToken = crypto.randomBytes(32).toString('hex');
      const resetTokenHash = hashResetToken(resetToken, `reset:${emailHash}`);
      await otpRef.update({
        otpHash: '',
        resetTokenHash,
        resetTokenExpiresAt: Date.now() + OTP_TTL_MS,
      });

      return jsonResponse(200, {
        ok: true,
        verified: true,
        resetToken,
        expiresInSec: 600,
      });
    }

    // PUBLIC: Step 3 of Password Reset — Update Account Password with verified resetToken (or legacy OTP code)
    if (body.action === 'confirm_reset_otp') {
      const email = body.email.trim().toLowerCase();
      if (!isStrictRealEmail(email)) {
        return jsonResponse(400, { ok: false, error: 'Please enter a valid email address.' });
      }
      if (!body.resetToken && !body.code) {
        return jsonResponse(400, { ok: false, error: 'Please verify your 6-digit code first.' });
      }
      const emailHash = hashEmailKey(email);
      await enforceRateLimit(`reset_confirm_ip_${ip}`, 15, 15 * 60 * 1000);
      await enforceRateLimit(`reset_confirm_mail_${emailHash.slice(0, 24)}`, 10, 15 * 60 * 1000);
      const otpRef = rtdb.ref(`email_otp_pending/reset_${emailHash}`);
      const snap = await otpRef.get();
      if (!snap.exists()) {
        return jsonResponse(400, { ok: false, error: 'Reset session expired. Please request a new code.' });
      }
      const pending = snap.val() as PendingOtpRecord;

      if (body.resetToken) {
        if (!pending.resetTokenHash || Date.now() > Number(pending.resetTokenExpiresAt || 0)) {
          await otpRef.remove();
          return jsonResponse(400, { ok: false, error: 'Reset session expired. Please verify a new code.' });
        }
        const expectedToken = hashResetToken(body.resetToken, `reset:${emailHash}`);
        if (!timingSafeHexEqual(expectedToken, pending.resetTokenHash)) {
          return jsonResponse(403, { ok: false, error: 'Invalid reset session. Please verify a new code.' });
        }
      } else if (body.code) {
        if (Date.now() > Number(pending.expiresAt || 0)) {
          await otpRef.remove();
          return jsonResponse(400, { ok: false, error: 'Verification code has expired. Please request a new code.' });
        }
        if ((pending.attempts || 0) >= OTP_MAX_ATTEMPTS) {
          await otpRef.remove();
          return jsonResponse(429, { ok: false, error: 'Too many wrong attempts. Please request a new code.' });
        }
        const expected = hashOtpCode(body.code, `reset:${emailHash}`);
        if (!pending.otpHash || !timingSafeHexEqual(expected, pending.otpHash)) {
          const tx = await otpRef.child('attempts').transaction((cur) => Number(cur || 0) + 1);
          const nextAttempts = Number(tx.snapshot.val() || 0);
          if (nextAttempts >= OTP_MAX_ATTEMPTS) {
            await otpRef.remove().catch(() => {});
            return jsonResponse(429, { ok: false, error: 'Too many wrong attempts. Please request a new code.' });
          }
          return jsonResponse(403, { ok: false, error: 'Incorrect 6-digit verification code.' });
        }
      }

      await adminAuth.updateUser(pending.targetUid, { password: body.newPassword }).catch(() => {});
      await rtdb.ref(`user_credentials/${pending.targetUid}`).set({
        passwordHash: hashSecretPassword(body.newPassword),
        algo: 'scrypt',
        updatedAt: Date.now(),
      });
      await adminAuth.revokeRefreshTokens(pending.targetUid).catch(() => {});
      await otpRef.remove();
      await logSecurityEvent(pending.targetUid, 'password_reset_success', 'Password reset verified via Syphra Email OTP');

      return jsonResponse(200, { ok: true, reset: true });
    }

    // AUTHENTICATED ACTIONS BELOW
    const caller = await verifyCaller(req, true);

    // Send 6-digit OTP to verify & bind a Gmail to THIS account (blocks duplicates!)
    if (body.action === 'send_verify_otp') {
      const email = body.email.trim().toLowerCase();
      if (!isStrictRealEmail(email)) {
        return jsonResponse(400, {
          ok: false,
          code: 'INVALID_EMAIL',
          error: 'Please enter a valid real email address (e.g. name@gmail.com).',
        });
      }
      await enforceRateLimit(`verify_otp_ip_${ip}`, 12, 15 * 60 * 1000);

      // 72h security lock after an email is verified: prevent changing to a different email
      const lockState = await getEmailChangeLockState(rtdb, caller.uid);
      if (lockState.locked && lockState.currentEmail !== email) {
        return jsonResponse(429, {
          ok: false,
          code: 'EMAIL_CHANGE_COOLDOWN',
          retryAfterSec: lockState.retryAfterSec,
          resetAt: lockState.resetAt,
          error: `Your email was recently verified. For account security, you can change it again in ${formatRemainingDuration(lockState.resetAt - Date.now())}.`,
        });
      }

      const emailHash = hashEmailKey(email);
      const existing = await rtdb.ref(`email_index/${emailHash}`).get();
      if (existing.exists() && String(existing.val()) !== caller.uid) {
        return jsonResponse(409, {
          ok: false,
          code: 'EMAIL_TAKEN',
          error: 'This email is already linked to another Syphra account.',
        });
      }

      // Also verify Firebase Auth doesn't belong to a different UID
      try {
        const authMatch = await adminAuth.getUserByEmail(email);
        if (authMatch.uid !== caller.uid) {
          return jsonResponse(409, {
            ok: false,
            code: 'EMAIL_TAKEN',
            error: 'This email is already linked to another Syphra account.',
          });
        }
      } catch {
        // Not used in Firebase Auth — safe to claim!
      }

      if (!mailerStatus.configured) {
        return jsonResponse(503, {
          ok: false,
          code: 'MAILER_UNCONFIGURED',
          error: 'Email OTP service is not configured yet. Please check mail settings on the server.',
        });
      }

      const quotaKey = `verify_${caller.uid}`;
      const quota = await consumeDailyOtpQuota(rtdb, quotaKey);
      if (!quota.allowed) {
        return jsonResponse(429, {
          ok: false,
          code: 'OTP_DAILY_LIMIT',
          retryAfterSec: quota.retryAfterSec,
          resetAt: quota.resetAt,
          error: quota.error,
        });
      }

      const code = generateSixDigitOtp();
      const scopeKey = `verify:${caller.uid}:${emailHash}`;
      const record: PendingOtpRecord = {
        email,
        emailHash,
        otpHash: hashOtpCode(code, scopeKey),
        targetUid: caller.uid,
        createdAt: Date.now(),
        expiresAt: Date.now() + OTP_TTL_MS,
        attempts: 0,
        purpose: 'verify',
      };
      await rtdb.ref(`email_otp_pending/verify_${caller.uid}`).set(record);

      const profileMeta = await getRecipientProfileMeta(rtdb, caller.uid);
      const tpl = buildSyphraOtpEmailTemplate({
        purpose: 'verify',
        code,
        recipientEmail: email,
        recipientName: profileMeta.name,
        recipientAvatarUrl: profileMeta.avatarUrl,
        recipientVerified: profileMeta.isVerified,
        expiresMinutes: 10,
        siteUrl,
      });
      let mailResult: { provider: 'brevo' | 'smtp'; usedBackup: boolean; messageId?: string };
      try {
        mailResult = await sendSyphraMail({
          to: email,
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
        });
      } catch (mailErr) {
        await rtdb.ref(`email_otp_pending/verify_${caller.uid}`).remove().catch(() => {});
        await rollbackDailyOtpQuota(rtdb, quotaKey, quota.sentAt);
        const info = classifyMailError(mailErr);
        console.error('[auth-email-otp] verify mail send failed:', info.code, mailErr instanceof Error ? mailErr.message : mailErr);
        return jsonResponse(502, {
          ok: false,
          code: info.code,
          error: info.message,
        });
      }

      return jsonResponse(200, {
        ok: true,
        sent: true,
        provider: mailResult.provider,
        usedBackup: mailResult.usedBackup,
        expiresInSec: 600,
        remainingToday: quota.remainingToday,
        resetAt: quota.resetAt,
      });
    }

    // Confirm 6-digit OTP -> atomically lock new email & release old email!
    if (body.action === 'confirm_verify_otp') {
      const email = body.email.trim().toLowerCase();
      if (!isStrictRealEmail(email)) {
        return jsonResponse(400, { ok: false, error: 'Please enter a valid email address.' });
      }
      await enforceRateLimit(`verify_confirm_uid_${caller.uid}`, 12, 15 * 60 * 1000);
      await enforceRateLimit(`verify_confirm_ip_${ip}`, 20, 15 * 60 * 1000);
      const emailHash = hashEmailKey(email);
      const otpRef = rtdb.ref(`email_otp_pending/verify_${caller.uid}`);
      const snap = await otpRef.get();
      if (!snap.exists()) {
        return jsonResponse(400, { ok: false, error: 'No active verification code found. Please request a new code.' });
      }
      const pending = snap.val() as PendingOtpRecord;
      if (pending.targetUid !== caller.uid || pending.email !== email || pending.emailHash !== emailHash) {
        return jsonResponse(400, { ok: false, error: 'Email mismatch. Please request a fresh verification code.' });
      }
      if (Date.now() > Number(pending.expiresAt || 0)) {
        await otpRef.remove();
        return jsonResponse(400, { ok: false, error: 'Verification code has expired. Please request a new code.' });
      }
      if ((pending.attempts || 0) >= OTP_MAX_ATTEMPTS) {
        await otpRef.remove();
        return jsonResponse(429, { ok: false, error: 'Too many wrong attempts. Please request a new code.' });
      }

      const expected = hashOtpCode(body.code, `verify:${caller.uid}:${emailHash}`);
      if (!timingSafeHexEqual(expected, pending.otpHash)) {
        const tx = await otpRef.child('attempts').transaction((cur) => Number(cur || 0) + 1);
        const nextAttempts = Number(tx.snapshot.val() || 0);
        if (nextAttempts >= OTP_MAX_ATTEMPTS) {
          await otpRef.remove().catch(() => {});
          return jsonResponse(429, { ok: false, error: 'Too many wrong attempts. Please request a new code.' });
        }
        return jsonResponse(403, { ok: false, error: 'Incorrect 6-digit verification code.' });
      }

      // Atomically claim email_index/<newHash> using RTDB transaction so no race condition is possible
      const claimResult = await rtdb.ref(`email_index/${emailHash}`).transaction((cur) => {
        if (cur === null || cur === caller.uid) return caller.uid;
        return; // abort — already owned by another UID
      });
      if (!claimResult.committed) {
        await otpRef.remove();
        return jsonResponse(409, {
          ok: false,
          code: 'EMAIL_TAKEN',
          error: 'This email is already linked to another Syphra account.',
        });
      }

      const lockBeforeConfirm = await getEmailChangeLockState(rtdb, caller.uid);
      if (lockBeforeConfirm.locked && lockBeforeConfirm.currentEmail !== email) {
        await otpRef.remove().catch(() => {});
        return jsonResponse(429, {
          ok: false,
          code: 'EMAIL_CHANGE_COOLDOWN',
          retryAfterSec: lockBeforeConfirm.retryAfterSec,
          resetAt: lockBeforeConfirm.resetAt,
          error: `Your email was recently verified. For account security, you can change it again in ${formatRemainingDuration(lockBeforeConfirm.resetAt - Date.now())}.`,
        });
      }

      // Read old email so we release old email_index key immediately!
      const userRef = rtdb.ref(`users/${caller.uid}`);
      const userSnap = await userRef.get();
      const userData = (userSnap.val() || {}) as { email?: string; verifiedEmail?: string };
      const oldEmails = new Set<string>();
      if (userData.verifiedEmail && isStrictRealEmail(userData.verifiedEmail)) {
        oldEmails.add(userData.verifiedEmail.trim().toLowerCase());
      }
      if (userData.email && isStrictRealEmail(userData.email)) {
        oldEmails.add(userData.email.trim().toLowerCase());
      }

      const verifiedNow = Date.now();
      const emailChangeAllowedAt = verifiedNow + EMAIL_CHANGE_COOLDOWN_MS;
      const updates: Record<string, unknown> = {
        [`users/${caller.uid}/email`]: email,
        [`users/${caller.uid}/verifiedEmail`]: email,
        [`users/${caller.uid}/emailVerified`]: true,
        [`users/${caller.uid}/emailChangedAt`]: verifiedNow,
        [`users/${caller.uid}/emailVerifiedAt`]: verifiedNow,
        [`users/${caller.uid}/emailChangeAllowedAt`]: emailChangeAllowedAt,
      };
      for (const oldEmail of oldEmails) {
        if (oldEmail !== email) {
          updates[`email_index/${hashEmailKey(oldEmail)}`] = null;
        }
      }

      await rtdb.ref().update(updates);
      await otpRef.remove();

      // Sync verified email into Firebase Auth too when safe
      try {
        await adminAuth.updateUser(caller.uid, { email, emailVerified: true });
      } catch (authErr) {
        console.warn('[auth-email-otp] adminAuth.updateUser skipped:', authErr);
      }

      await logSecurityEvent(caller.uid, 'email_verified', `Verified and linked email ${email}`);
      return jsonResponse(200, {
        ok: true,
        verified: true,
        email,
        emailVerifiedAt: verifiedNow,
        emailChangeAllowedAt,
      });
    }

    // Remove linked email -> IMMEDIATELY frees email_index so another account can claim it!
    if (body.action === 'remove_email') {
      const lockState = await getEmailChangeLockState(rtdb, caller.uid);
      if (lockState.locked) {
        return jsonResponse(429, {
          ok: false,
          code: 'EMAIL_CHANGE_COOLDOWN',
          retryAfterSec: lockState.retryAfterSec,
          resetAt: lockState.resetAt,
          error: `Your email was recently verified. For account security, you can remove or change it again in ${formatRemainingDuration(lockState.resetAt - Date.now())}.`,
        });
      }

      const userSnap = await rtdb.ref(`users/${caller.uid}`).get();
      const userData = (userSnap.val() || {}) as { email?: string; verifiedEmail?: string; phone?: string };
      const updates: Record<string, unknown> = {
        [`users/${caller.uid}/emailVerified`]: false,
        [`users/${caller.uid}/verifiedEmail`]: null,
        [`users/${caller.uid}/emailChangedAt`]: Date.now(),
        [`users/${caller.uid}/emailVerifiedAt`]: null,
        [`users/${caller.uid}/emailChangeAllowedAt`]: null,
      };
      const emailsToFree = new Set<string>();
      if (userData.verifiedEmail && isStrictRealEmail(userData.verifiedEmail)) {
        emailsToFree.add(userData.verifiedEmail.trim().toLowerCase());
      }
      if (userData.email && isStrictRealEmail(userData.email)) {
        emailsToFree.add(userData.email.trim().toLowerCase());
      }
      for (const oldEmail of emailsToFree) {
        updates[`email_index/${hashEmailKey(oldEmail)}`] = null;
      }

      const phoneDigits = (userData.phone || '').replace(/\D/g, '');
      if (phoneDigits) {
        // Clear DB email cleanly — NEVER write fake user_...@nexagen.com emails into RTDB!
        updates[`users/${caller.uid}/email`] = '';
        // If user already has server-side scrypt credentials, unlink email provider from Firebase Auth too
        const credSnap = await rtdb.ref(`user_credentials/${caller.uid}`).get().catch(() => null);
        if (credSnap?.exists()) {
          await adminAuth.updateUser(caller.uid, { providersToUnlink: ['password'] } as Parameters<typeof adminAuth.updateUser>[1]).catch(() => {});
        }
      } else {
        throw new HttpError(400, 'Please link a phone number before removing your login email.');
      }

      await rtdb.ref().update(updates);
      await logSecurityEvent(caller.uid, 'email_removed', 'Removed linked email and freed it for reuse');
      return jsonResponse(200, { ok: true, removed: true });
    }

    // Send 6-digit OTP to verify 2FA or Chat Lock recovery email
    if (body.action === 'send_recovery_otp') {
      const email = body.email.trim().toLowerCase();
      if (!isStrictRealEmail(email)) {
        return jsonResponse(400, {
          ok: false,
          code: 'INVALID_EMAIL',
          error: 'Please enter a valid real email address (e.g. name@gmail.com).',
        });
      }
      await enforceRateLimit(`rec_otp_ip_${ip}`, 12, 15 * 60 * 1000);

      if (!mailerStatus.configured) {
        return jsonResponse(503, {
          ok: false,
          code: 'MAILER_UNCONFIGURED',
          error: 'Email OTP service is not configured yet. Please check mail settings on the server.',
        });
      }

      const quotaKey = `recovery_${caller.uid}_${body.target}`;
      const quota = await consumeDailyOtpQuota(rtdb, quotaKey);
      if (!quota.allowed) {
        return jsonResponse(429, {
          ok: false,
          code: 'OTP_DAILY_LIMIT',
          retryAfterSec: quota.retryAfterSec,
          resetAt: quota.resetAt,
          error: quota.error,
        });
      }

      const emailHash = hashEmailKey(email);
      const code = generateSixDigitOtp();
      const scopeKey = `recovery:${caller.uid}:${body.target}:${emailHash}`;
      const record: PendingOtpRecord = {
        email,
        emailHash,
        otpHash: hashOtpCode(code, scopeKey),
        targetUid: caller.uid,
        createdAt: Date.now(),
        expiresAt: Date.now() + OTP_TTL_MS,
        attempts: 0,
        purpose: 'verify',
      };
      await rtdb.ref(`email_otp_pending/recovery_${caller.uid}_${body.target}`).set(record);

      const profileMeta = await getRecipientProfileMeta(rtdb, caller.uid);
      const tpl = buildSyphraOtpEmailTemplate({
        purpose: 'verify',
        code,
        recipientEmail: email,
        recipientName: profileMeta.name,
        recipientAvatarUrl: profileMeta.avatarUrl,
        recipientVerified: profileMeta.isVerified,
        expiresMinutes: 10,
        siteUrl,
      });
      let mailResult: { provider: 'brevo' | 'smtp'; usedBackup: boolean; messageId?: string };
      try {
        mailResult = await sendSyphraMail({
          to: email,
          subject: tpl.subject,
          html: tpl.html,
          text: tpl.text,
        });
      } catch (mailErr) {
        await rtdb.ref(`email_otp_pending/recovery_${caller.uid}_${body.target}`).remove().catch(() => {});
        await rollbackDailyOtpQuota(rtdb, quotaKey, quota.sentAt);
        const info = classifyMailError(mailErr);
        console.error('[auth-email-otp] recovery mail send failed:', info.code, mailErr instanceof Error ? mailErr.message : mailErr);
        return jsonResponse(502, {
          ok: false,
          code: info.code,
          error: info.message,
        });
      }

      return jsonResponse(200, {
        ok: true,
        sent: true,
        provider: mailResult.provider,
        usedBackup: mailResult.usedBackup,
        expiresInSec: 600,
        remainingToday: quota.remainingToday,
        resetAt: quota.resetAt,
      });
    }

    // Confirm 6-digit OTP for 2FA or Chat Lock recovery email
    if (body.action === 'confirm_recovery_otp') {
      const email = body.email.trim().toLowerCase();
      if (!isStrictRealEmail(email)) {
        return jsonResponse(400, { ok: false, error: 'Please enter a valid email address.' });
      }
      await enforceRateLimit(`rec_confirm_uid_${caller.uid}_${body.target}`, 12, 15 * 60 * 1000);
      await enforceRateLimit(`rec_confirm_ip_${ip}`, 20, 15 * 60 * 1000);

      const emailHash = hashEmailKey(email);
      const otpRef = rtdb.ref(`email_otp_pending/recovery_${caller.uid}_${body.target}`);
      const snap = await otpRef.get();
      if (!snap.exists()) {
        return jsonResponse(400, { ok: false, error: 'No active verification code found. Please request a new code.' });
      }
      const pending = snap.val() as PendingOtpRecord;
      if (pending.targetUid !== caller.uid || pending.email !== email || pending.emailHash !== emailHash) {
        return jsonResponse(400, { ok: false, error: 'Email mismatch. Please request a fresh verification code.' });
      }
      if (Date.now() > Number(pending.expiresAt || 0)) {
        await otpRef.remove();
        return jsonResponse(400, { ok: false, error: 'Verification code has expired. Please request a new code.' });
      }
      if ((pending.attempts || 0) >= OTP_MAX_ATTEMPTS) {
        await otpRef.remove();
        return jsonResponse(429, { ok: false, error: 'Too many wrong attempts. Please request a new code.' });
      }

      const expected = hashOtpCode(body.code, `recovery:${caller.uid}:${body.target}:${emailHash}`);
      if (!timingSafeHexEqual(expected, pending.otpHash)) {
        const tx = await otpRef.child('attempts').transaction((cur) => Number(cur || 0) + 1);
        const nextAttempts = Number(tx.snapshot.val() || 0);
        if (nextAttempts >= OTP_MAX_ATTEMPTS) {
          await otpRef.remove().catch(() => {});
          return jsonResponse(429, { ok: false, error: 'Too many wrong attempts. Please request a new code.' });
        }
        return jsonResponse(403, { ok: false, error: 'Incorrect 6-digit verification code.' });
      }

      const fieldEmail = body.target === '2fa' ? 'twoFactorRecoveryEmail' : 'chatLockRecoveryEmail';
      const fieldVerified = body.target === '2fa' ? 'twoFactorRecoveryEmailVerified' : 'chatLockRecoveryEmailVerified';
      const verifiedAt = Date.now();
      await Promise.all([
        rtdb.ref(`user_security/${caller.uid}`).update({
          [fieldEmail]: email,
          [fieldVerified]: true,
          updatedAt: verifiedAt,
        }),
        getAdminFirestore()
          .collection('user_security_secrets')
          .doc(caller.uid)
          .set(
            {
              uid: caller.uid,
              [fieldEmail]: email,
              [fieldVerified]: true,
              updatedAt: verifiedAt,
            },
            { merge: true },
          ),
      ]);
      await otpRef.remove();
      await logSecurityEvent(
        caller.uid,
        `${body.target}_recovery_email_verified`,
        `Verified ${body.target.toUpperCase()} recovery email ${email}`,
      );
      return jsonResponse(200, { ok: true, verified: true, target: body.target, email });
    }

    return jsonResponse(400, { ok: false, error: 'Unsupported action.' });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return jsonResponse(400, { ok: false, error: err.issues[0]?.message || 'Invalid request' });
    }
    return handleFunctionError(err);
  }
}
