import crypto from 'node:crypto';
import { z } from 'zod';
import { firebaseConfig } from './firebase-config.ts';
import { getAdminAuth, getAdminRtdb, isAdminConfigured } from './shared/firebaseAdmin.ts';
import {
  HttpError,
  createGateToken,
  enforceRateLimit,
  getClientIp,
  handleFunctionError,
  hashSecretPassword,
  jsonResponse,
  logSecurityEvent,
  parseJsonBody,
  verifyCaller,
  verifySecretPassword,
} from './shared/securityHelpers.ts';

const ActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('signup'),
    name: z.string().trim().min(2, 'Please enter your full name.').max(120),
    phone: z.string().trim().min(7, 'Please enter a valid phone number.').max(24),
    password: z.string().min(6, 'Password must be at least 6 characters.').max(128),
  }),
  z.object({
    action: z.literal('login'),
    identifier: z.string().trim().min(1, 'Please enter email address, phone number, or username.').max(160),
    password: z.string().min(1, 'Please enter your password.').max(128),
  }),
  z.object({
    action: z.literal('verify_password'),
    password: z.string().min(1, 'Please enter your password.').max(128),
  }),
  z.object({
    action: z.literal('change_password'),
    currentPassword: z.string().min(1, 'Please enter your current password.').max(128),
    newPassword: z.string().min(6, 'Password must be at least 6 characters.').max(128),
  }),
]);

const FAKE_INTERNAL_EMAIL_RE = /^user_\d+@nexagen\.com$/i;
const REAL_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function hashKey(value: string): string {
  return crypto.createHash('sha256').update(value.trim().toLowerCase()).digest('hex');
}

function normalizePhoneStrict(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-()]/g, '');
  if (!/^\+\d{7,15}$/.test(cleaned)) return null;
  return cleaned;
}

function normalizePhoneCandidates(raw: string): string[] {
  const normalized = raw.replace(/[\s\-()]/g, '');
  if (!/^\+?[0-9]{7,15}$/.test(normalized)) return [];
  const candidates: string[] = [];
  const push = (v: string) => {
    if (v && !candidates.includes(v)) candidates.push(v);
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

function buildAvatarFallback(name: string): string {
  const encoded = encodeURIComponent((name || 'Syphra User').trim());
  return `https://ui-avatars.com/api/?name=${encoded}&background=2563EB&color=fff&bold=true`;
}

async function verifyPasswordWithFirebaseRest(email: string, password: string): Promise<{ ok: true; localId: string } | { ok: false; code: string }> {
  const apiKey = firebaseConfig.apiKey;
  if (!apiKey) return { ok: false, code: 'NO_API_KEY' };
  const url = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: email.trim().toLowerCase(),
        password,
        returnSecureToken: false,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      localId?: string;
      error?: { message?: string };
    };
    if (res.ok && data.localId) {
      return { ok: true, localId: data.localId };
    }
    return { ok: false, code: String(data.error?.message || 'INVALID_LOGIN_CREDENTIALS') };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR' };
  }
}

async function saveCredentialHash(uid: string, password: string): Promise<void> {
  const rtdb = getAdminRtdb();
  const passwordHash = hashSecretPassword(password);
  await rtdb.ref(`user_credentials/${uid}`).set({
    passwordHash,
    algo: 'scrypt',
    updatedAt: Date.now(),
  });
}

async function verifyLegacyPasswordAndMigrate(
  uid: string,
  password: string,
  phoneCandidates: string[],
  hintEmails: string[] = [],
): Promise<boolean> {
  const adminAuth = getAdminAuth();
  const rtdb = getAdminRtdb();
  const emailsToTry: string[] = [];
  const pushEmail = (e?: string | null) => {
    const clean = (e || '').trim().toLowerCase();
    if (clean && REAL_EMAIL_RE.test(clean) && !emailsToTry.includes(clean)) {
      emailsToTry.push(clean);
    }
  };

  let authEmail = '';
  try {
    const authUser = await adminAuth.getUser(uid);
    authEmail = (authUser.email || '').trim().toLowerCase();
    pushEmail(authEmail);
  } catch {
    // user might not exist in Auth
  }

  for (const h of hintEmails) pushEmail(h);
  for (const p of phoneCandidates) {
    pushEmail(`user_${p.replace(/\D/g, '')}@nexagen.com`);
  }

  for (const candidateEmail of emailsToTry) {
    const check = await verifyPasswordWithFirebaseRest(candidateEmail, password);
    if (check.ok && check.localId === uid) {
      // Auto-migrate to server-side scrypt credentials so future logins never depend on fake Auth emails
      await saveCredentialHash(uid, password).catch(() => {});

      // Clean up any unverified mismatched email left in users/{uid}/email (e.g. legacy Nirob Islam bug)
      const userSnap = await rtdb.ref(`users/${uid}`).get().catch(() => null);
      if (userSnap?.exists()) {
        const u = (userSnap.val() || {}) as {
          email?: string;
          verifiedEmail?: string;
          emailVerified?: boolean;
          phone?: string;
        };
        const dbEmail = (u.email || '').trim().toLowerCase();
        const updates: Record<string, unknown> = {};
        if (dbEmail && FAKE_INTERNAL_EMAIL_RE.test(dbEmail)) {
          updates[`users/${uid}/email`] = '';
        } else if (
          dbEmail &&
          u.emailVerified !== true &&
          !u.verifiedEmail &&
          authEmail &&
          dbEmail !== authEmail
        ) {
          updates[`users/${uid}/email`] = '';
        }
        const rawPhone = (u.phone || '').replace(/[\s\-()]/g, '');
        if (/^\+\d{7,15}$/.test(rawPhone)) {
          const pIdx = await rtdb.ref(`phone_index/${rawPhone}`).get().catch(() => null);
          if (!pIdx?.exists()) {
            updates[`phone_index/${rawPhone}`] = uid;
          }
        }
        if (Object.keys(updates).length > 0) {
          await rtdb.ref().update(updates).catch(() => {});
        }
      }
      return true;
    }
  }
  return false;
}

async function resolveUidForIdentifier(rawIdentifier: string): Promise<{
  uid: string;
  phoneCandidates: string[];
  hintEmails: string[];
} | null> {
  const identifier = rawIdentifier.trim();
  if (!identifier) return null;

  const rtdb = getAdminRtdb();
  const adminAuth = getAdminAuth();

  // 1. Email address
  if (identifier.includes('@') && !identifier.startsWith('@')) {
    const cleanEmail = identifier.toLowerCase();
    const emailHash = hashKey(cleanEmail);
    const idxSnap = await rtdb.ref(`email_index/${emailHash}`).get();
    if (idxSnap.exists()) {
      const uid = String(idxSnap.val() || '');
      if (uid) {
        return { uid, phoneCandidates: [], hintEmails: [cleanEmail] };
      }
    }
    try {
      const authUser = await adminAuth.getUserByEmail(cleanEmail);
      if (authUser?.uid) {
        return { uid: authUser.uid, phoneCandidates: [], hintEmails: [cleanEmail] };
      }
    } catch {
      // not found
    }
    return null;
  }

  // 2. Phone number
  const normalizedRaw = identifier.replace(/[\s\-()]/g, '');
  if (/^\+?[0-9]{7,15}$/.test(normalizedRaw)) {
    const candidates = normalizePhoneCandidates(normalizedRaw);
    for (const phone of candidates) {
      const idxSnap = await rtdb.ref(`phone_index/${phone}`).get();
      if (idxSnap.exists()) {
        const uid = String(idxSnap.val() || '');
        if (uid) {
          return { uid, phoneCandidates: candidates, hintEmails: [] };
        }
      }
    }
    // Fallback for old accounts missing phone_index
    for (const phone of candidates) {
      const legacyEmail = `user_${phone.replace(/\D/g, '')}@nexagen.com`;
      try {
        const authUser = await adminAuth.getUserByEmail(legacyEmail);
        if (authUser?.uid) {
          await rtdb.ref(`phone_index/${phone}`).set(authUser.uid).catch(() => {});
          return { uid: authUser.uid, phoneCandidates: candidates, hintEmails: [legacyEmail] };
        }
      } catch {
        // continue checking other normalized candidates
      }
    }
    return null;
  }

  // 3. Username
  const cleanUsername = identifier.replace(/^@+/, '').trim().toLowerCase();
  if (!cleanUsername || !/^[a-z0-9_]{2,32}$/.test(cleanUsername)) return null;
  const uSnap = await rtdb.ref(`username_index/${cleanUsername}`).get();
  if (!uSnap.exists()) return null;
  const uid = String(uSnap.val() || '');
  if (!uid) return null;

  const userSnap = await rtdb.ref(`users/${uid}`).get().catch(() => null);
  const phoneCandidates: string[] = [];
  if (userSnap?.exists()) {
    const u = (userSnap.val() || {}) as { phone?: string };
    if (u.phone) phoneCandidates.push(...normalizePhoneCandidates(u.phone));
  }
  return { uid, phoneCandidates, hintEmails: [] };
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    if (!isAdminConfigured()) {
      return jsonResponse(503, {
        ok: false,
        code: 'ADMIN_NOT_CONFIGURED',
        error: 'Server authentication is not configured yet.',
      });
    }

    const rawBody = await parseJsonBody<Record<string, unknown>>(req);
    const parsed = ActionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonResponse(400, {
        ok: false,
        error: parsed.error.issues[0]?.message || 'Invalid request payload.',
      });
    }

    const body = parsed.data;
    const ip = getClientIp(req);
    const rtdb = getAdminRtdb();
    const adminAuth = getAdminAuth();

    // 1. PUBLIC: Sign up with phone + password (ZERO fake email created!)
    if (body.action === 'signup') {
      const fullPhone = normalizePhoneStrict(body.phone);
      if (!fullPhone) {
        return jsonResponse(400, {
          ok: false,
          code: 'INVALID_PHONE',
          error: 'Please enter a valid phone number with country code.',
        });
      }

      await enforceRateLimit(`signup_ip_${hashKey(ip).slice(0, 20)}`, 10, 15 * 60 * 1000);

      // Check existing phone_index first
      const phoneIndexRef = rtdb.ref(`phone_index/${fullPhone}`);
      const existingSnap = await phoneIndexRef.get();
      if (existingSnap.exists()) {
        return jsonResponse(409, {
          ok: false,
          code: 'PHONE_TAKEN',
          error: 'This phone number is already registered.',
        });
      }

      // Also check if a legacy Auth account already owns this number
      const legacyEmail = `user_${fullPhone.replace(/\D/g, '')}@nexagen.com`;
      try {
        await adminAuth.getUserByEmail(legacyEmail);
        return jsonResponse(409, {
          ok: false,
          code: 'PHONE_TAKEN',
          error: 'This phone number is already registered.',
        });
      } catch {
        // safe: no legacy account found
      }

      // Create Firebase Auth user with NO fake email!
      let authUser;
      try {
        authUser = await adminAuth.createUser({
          displayName: body.name,
          disabled: false,
        });
      } catch (err) {
        console.error('[auth-account] createUser error:', err);
        throw new HttpError(500, 'Unable to create account right now. Please try again.');
      }

      const uid = authUser.uid;
      // Atomically claim phone_index so concurrent signups cannot collide
      const claimTx = await phoneIndexRef.transaction((cur) => (cur ? undefined : uid));
      if (!claimTx.committed) {
        await adminAuth.deleteUser(uid).catch(() => {});
        return jsonResponse(409, {
          ok: false,
          code: 'PHONE_TAKEN',
          error: 'This phone number is already registered.',
        });
      }

      const username = `user_${uid.slice(0, 6).toLowerCase()}`;
      const passwordHash = hashSecretPassword(body.password);
      const now = Date.now();
      const profile = {
        uid,
        name: body.name,
        username,
        phone: fullPhone,
        email: '',
        bio: '',
        pfp: buildAvatarFallback(body.name),
        joined: now,
        usernameChangedAt: 0,
        phoneChangedAt: 0,
        emailChangedAt: 0,
        isVerified: false,
        lastProcessedSuspension: 0,
        warning: null,
      };

      try {
        await rtdb.ref().update({
          [`users/${uid}`]: profile,
          [`username_index/${username}`]: uid,
          [`user_credentials/${uid}`]: {
            passwordHash,
            algo: 'scrypt',
            updatedAt: now,
          },
        });
      } catch (writeErr) {
        await phoneIndexRef.remove().catch(() => {});
        await adminAuth.deleteUser(uid).catch(() => {});
        throw writeErr;
      }

      const customToken = await adminAuth.createCustomToken(uid);
      await logSecurityEvent(uid, 'account_signup', 'Account created with zero-email phone auth');
      return jsonResponse(201, { ok: true, uid, customToken, profile });
    }

    // 2. PUBLIC: Login with phone / username / verified email + password -> Custom Token
    if (body.action === 'login') {
      const idHash = hashKey(body.identifier).slice(0, 24);
      await enforceRateLimit(`acct_login_ip_${hashKey(ip).slice(0, 20)}`, 25, 10 * 60 * 1000);
      await enforceRateLimit(`acct_login_id_${idHash}`, 12, 10 * 60 * 1000);

      const resolved = await resolveUidForIdentifier(body.identifier);
      if (!resolved) {
        return jsonResponse(404, {
          ok: false,
          code: 'ACCOUNT_NOT_FOUND',
          error: 'Account not registered.',
        });
      }

      const { uid, phoneCandidates, hintEmails } = resolved;

      // Ensure Auth user still exists
      try {
        await adminAuth.getUser(uid);
      } catch {
        return jsonResponse(404, {
          ok: false,
          code: 'ACCOUNT_NOT_FOUND',
          error: 'Account not registered.',
        });
      }

      // Check server-side scrypt password hash first
      const credSnap = await rtdb.ref(`user_credentials/${uid}`).get();
      let passwordOk = false;
      if (credSnap.exists()) {
        const storedHash = String((credSnap.val() as { passwordHash?: string })?.passwordHash || '');
        if (storedHash) {
          passwordOk = verifySecretPassword(body.password, storedHash);
        }
      }

      // Legacy fallback: verify against Firebase Auth password ONLY before migration to user_credentials
      if (!passwordOk && !credSnap.exists()) {
        passwordOk = await verifyLegacyPasswordAndMigrate(uid, body.password, phoneCandidates, hintEmails);
      }

      if (!passwordOk) {
        return jsonResponse(401, {
          ok: false,
          code: 'INVALID_PASSWORD',
          error: 'Password is incorrect. Please try again.',
        });
      }

      const customToken = await adminAuth.createCustomToken(uid);
      return jsonResponse(200, { ok: true, uid, customToken });
    }

    // 3. AUTHENTICATED: Verify current password (replaces client EmailAuthProvider reauth for zero-email accounts)
    const caller = await verifyCaller(req, true);
    await enforceRateLimit(`acct_pw_uid_${caller.uid}`, 12, 10 * 60 * 1000);

    if (body.action === 'verify_password') {
      const credSnap = await rtdb.ref(`user_credentials/${caller.uid}`).get();
      let ok = false;
      if (credSnap.exists()) {
        const storedHash = String((credSnap.val() as { passwordHash?: string })?.passwordHash || '');
        if (storedHash) ok = verifySecretPassword(body.password, storedHash);
      }
      if (!ok) {
        const userSnap = await rtdb.ref(`users/${caller.uid}`).get().catch(() => null);
        const rawPhone = String((userSnap?.val() as { phone?: string } | null)?.phone || '');
        const phoneCandidates = rawPhone ? normalizePhoneCandidates(rawPhone) : [];
        ok = await verifyLegacyPasswordAndMigrate(caller.uid, body.password, phoneCandidates);
      }
      if (!ok) {
        return jsonResponse(403, {
          ok: false,
          code: 'INVALID_PASSWORD',
          error: 'Account password is incorrect. Please try again.',
        });
      }
      const gateToken = createGateToken(caller.uid, 'account_gate', 900);
      return jsonResponse(200, { ok: true, verified: true, gateToken });
    }

    // 4. AUTHENTICATED: Change password (updates scrypt hash + Auth password if email exists)
    if (body.action === 'change_password') {
      const credSnap = await rtdb.ref(`user_credentials/${caller.uid}`).get();
      let ok = false;
      if (credSnap.exists()) {
        const storedHash = String((credSnap.val() as { passwordHash?: string })?.passwordHash || '');
        if (storedHash) ok = verifySecretPassword(body.currentPassword, storedHash);
      }
      if (!ok) {
        const userSnap = await rtdb.ref(`users/${caller.uid}`).get().catch(() => null);
        const rawPhone = String((userSnap?.val() as { phone?: string } | null)?.phone || '');
        const phoneCandidates = rawPhone ? normalizePhoneCandidates(rawPhone) : [];
        ok = await verifyLegacyPasswordAndMigrate(caller.uid, body.currentPassword, phoneCandidates);
      }
      if (!ok) {
        return jsonResponse(403, {
          ok: false,
          code: 'INVALID_PASSWORD',
          error: 'Current password is incorrect. Please try again.',
        });
      }

      await saveCredentialHash(caller.uid, body.newPassword);
      // Sync to Firebase Auth password if the account has an email provider linked
      try {
        const authUser = await adminAuth.getUser(caller.uid);
        if (authUser.email) {
          await adminAuth.updateUser(caller.uid, { password: body.newPassword });
        }
      } catch {
        // non-fatal for zero-email accounts
      }
      const customToken = await adminAuth.createCustomToken(caller.uid);
      await logSecurityEvent(caller.uid, 'password_changed', 'Account password updated securely');
      return jsonResponse(200, { ok: true, updated: true, customToken });
    }

    return jsonResponse(400, { ok: false, error: 'Unsupported action.' });
  } catch (err) {
    return handleFunctionError(err);
  }
}
