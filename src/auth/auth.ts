import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import { get, onDisconnect, onValue, ref, set, update } from 'firebase/database';
import { appState, BRAND_FALLBACK_ICON, DEFAULT_BROADCAST_CONFIG } from '../app/state';
import { closeBottomSheet, openBottomSheet } from '../components/bottomSheet';
import { openConfirmSheet } from '../components/confirmModal';
import { showToast } from '../components/toast';
import { auth, rtdb } from '../firebase/client';
import { syncDrawerProfileCard, syncNavActiveIndicator, switchTab } from '../navigation/navigation';
import { initNotificationsListener } from '../notifications/notifications';
import { registerActiveSession, verify2FAIfRequired } from '../security/security';
import { resetConversationLockState } from '../security/convLock';
import { syncTelegramSettingsOverview } from '../settings/settings';
import { apiFetch } from '../services/api';
import type { BroadcastChannelConfig, FeatureLimitsConfig, UserProfile } from '../types/models';
import {
  clearAllAppCaches,
  ME_DISPLAY_CACHE_KEY,
  readMeCache,
  writeMeCache,
} from '../utils/appCache';
import { requireOnline, runLockedAction } from '../utils/network';
import {
  buildAvatarFallback,
  escapeHtml,
  formatFriendlyError,
  getPublicEmail,
  getVerifiedBadgeMarkup,
  sanitizeUrl,
} from '../utils/sanitize';
import {
  doesCountryUseTrunkZero,
  findCountryByCode,
  findCountryByDial,
  SUPPORTED_COUNTRIES,
  type CountryDialOption,
} from './countries';

export interface AuthHooks {
  onShowMain?: () => void;
  onRefreshChatList?: () => void;
  onConnectionRecovered?: () => void;
}

let authHooks: AuthHooks = {};

export function configureAuthHooks(hooks: AuthHooks): void {
  authHooks = { ...authHooks, ...hooks };
}

function getSelectedSignupCountry(): CountryDialOption {
  const input = document.getElementById('auth-country-code') as HTMLInputElement | null;
  const iso = input?.dataset.countryCode?.trim();
  if (iso) {
    const byCode = findCountryByCode(iso);
    if (byCode) return byCode;
  }
  const dial = input?.value.trim() || '+880';
  return findCountryByDial(dial);
}

export function renderCountryPickerList(filter = ''): void {
  const listEl = document.getElementById('country-picker-list');
  if (!listEl) return;

  const q = filter.trim().toLowerCase();
  const currentCountry = getSelectedSignupCountry();
  const matches = SUPPORTED_COUNTRIES.filter(
    (c) =>
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.dial.toLowerCase().includes(q) ||
      c.code.toLowerCase().includes(q),
  );

  if (matches.length === 0) {
    listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-8 font-semibold">No matching countries found.</p>`;
    return;
  }

  listEl.innerHTML = matches
    .map((c) => {
      const isSelected = c.code === currentCountry.code;
      return `
        <button type="button" onclick="selectSignupCountry('${escapeHtml(c.code)}')" class="w-full py-3 px-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] rounded-xl transition ${isSelected ? 'bg-blue-600/10' : ''}">
          <div class="flex items-center gap-3 min-w-0">
            <span class="text-lg leading-none shrink-0">${escapeHtml(c.flag)}</span>
            <span class="text-xs font-bold truncate">${escapeHtml(c.name)}</span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="text-xs font-extrabold text-blue-500">${escapeHtml(c.dial)}</span>
            ${isSelected ? '<i class="fas fa-check text-[11px] text-blue-500"></i>' : ''}
          </div>
        </button>`;
    })
    .join('');
}

export function openCountryPickerSheet(): void {
  const searchInput = document.getElementById('country-picker-search') as HTMLInputElement | null;
  if (searchInput) searchInput.value = '';
  renderCountryPickerList('');
  openBottomSheet('sheet-country-picker');
}

export function filterCountryPicker(): void {
  const searchInput = document.getElementById('country-picker-search') as HTMLInputElement | null;
  renderCountryPickerList(searchInput?.value ?? '');
}

export function selectSignupCountry(codeOrDial: string): void {
  const country = findCountryByCode(codeOrDial) || findCountryByDial(codeOrDial);
  const codeInput = document.getElementById('auth-country-code') as HTMLInputElement | null;
  const flagEl = document.getElementById('auth-country-flag');
  const dialEl = document.getElementById('auth-country-dial');
  const phoneInput = document.getElementById('auth-phone') as HTMLInputElement | null;

  if (codeInput) {
    codeInput.value = country.dial;
    codeInput.dataset.countryCode = country.code;
  }
  if (flagEl) flagEl.textContent = country.flag;
  if (dialEl) dialEl.textContent = country.dial;
  if (phoneInput) phoneInput.placeholder = country.example;
  document.getElementById('auth-phone-row')?.classList.remove('border-red-500');
  document.getElementById('auth-error-signup')?.classList.add('hidden');

  closeBottomSheet('sheet-country-picker');
}

export function handleSignupPhoneInput(): void {
  const phoneRow = document.getElementById('auth-phone-row');
  phoneRow?.classList.remove('border-red-500');
  document.getElementById('auth-error-signup')?.classList.add('hidden');
}

export function togglePasswordVisibility(inputId: string, btnEl?: HTMLElement | null): void {
  const input = document.getElementById(inputId) as HTMLInputElement | null;
  if (!input) return;

  const nextVisible = input.type === 'password';
  input.type = nextVisible ? 'text' : 'password';

  const btn = btnEl || document.querySelector<HTMLElement>(`[data-toggle-pass="${inputId}"]`);
  if (btn) {
    const icon = btn.querySelector('i');
    if (icon) {
      icon.className = nextVisible ? 'far fa-eye-slash text-xs' : 'far fa-eye text-xs';
    }
    btn.setAttribute('aria-label', nextVisible ? 'Hide password' : 'Show password');
    btn.setAttribute('aria-pressed', String(nextVisible));
  }
}

export function parseAndFormatSignUpPhone(phone: string, dialOrCode?: string): string | null {
  const trimmed = phone.trim();
  if (!trimmed || /[a-zA-Z]/.test(trimmed) || !/^[+\d\s\-().]+$/.test(trimmed)) {
    return null;
  }
  if (trimmed.indexOf('+', 1) !== -1) {
    return null;
  }

  const clean = trimmed.replace(/\D/g, '');
  if (!clean) return null;

  const target = (dialOrCode || '').trim();
  const country = target
    ? findCountryByCode(target) || findCountryByDial(target)
    : getSelectedSignupCountry();
  const dialDigits = country.dial.replace(/\D/g, '');
  const allowsTrunkZero = doesCountryUseTrunkZero(country);

  // Explicit international prefix (+ or 00) must match selected country's dial code strictly
  if (trimmed.startsWith('+') || trimmed.startsWith('00')) {
    const intlDigits = trimmed.startsWith('00') ? clean.slice(2) : clean;
    if (!intlDigits.startsWith(dialDigits)) {
      return null;
    }
    const remainder = intlDigits.slice(dialDigits.length);
    if (remainder.length < country.minDigits || remainder.length > country.maxDigits) {
      return null;
    }
    const national = allowsTrunkZero ? remainder.replace(/^0/, '') : remainder;
    return country.nationalPattern.test(national) ? `+${dialDigits}${national}` : null;
  }

  let rawNational = clean;
  if (clean.startsWith(dialDigits) && clean.length > country.maxDigits) {
    rawNational = clean.slice(dialDigits.length);
  }

  if (rawNational.length < country.minDigits || rawNational.length > country.maxDigits) {
    return null;
  }

  const national = allowsTrunkZero ? rawNational.replace(/^0/, '') : rawNational;
  if (!country.nationalPattern.test(national)) {
    return null;
  }
  return `+${dialDigits}${national}`;
}

export function showAuthScreen(): void {
  document.getElementById('screen-welcome')?.classList.add('hidden');
  document.getElementById('screen-auth')?.classList.remove('hidden');
}

export function setAuthMode(isSignUp: boolean): void {
  const title = document.getElementById('auth-title');
  const subtitle = document.getElementById('auth-subtitle');
  const btn = document.getElementById('auth-btn');
  const toggleText = document.getElementById('auth-toggle-text');
  const signupFields = document.getElementById('auth-signup-fields');
  const confPassGroup = document.getElementById('auth-conf-pass-group');
  const emailGroup = document.getElementById('auth-email-group');
  const passInput = document.getElementById('auth-pass') as HTMLInputElement | null;

  document.getElementById('auth-error-email')?.classList.add('hidden');
  document.getElementById('auth-error-pass')?.classList.add('hidden');
  document.getElementById('auth-error-signup')?.classList.add('hidden');
  document.getElementById('auth-phone-row')?.classList.remove('border-red-500');

  appState.isSignUpMode = isSignUp;

  if (appState.isSignUpMode) {
    if (title) title.textContent = 'Create Account';
    if (subtitle) subtitle.textContent = 'Sign up using your phone number';
    if (btn) btn.textContent = 'Complete Sign Up';
    if (toggleText) {
      toggleText.innerHTML =
        'Already have an account? <span onclick="toggleAuthMode()" class="text-blue-500 font-extrabold cursor-pointer hover:underline">Sign In</span>';
    }
    signupFields?.classList.remove('hidden');
    confPassGroup?.classList.remove('hidden');
    emailGroup?.classList.add('hidden');
    document.getElementById('auth-forgot-row')?.classList.add('hidden');
    if (passInput) passInput.placeholder = 'Create Password';
  } else {
    if (title) title.textContent = 'Welcome to Syphra';
    if (subtitle) subtitle.textContent = 'Sign in with email, username, or phone number';
    if (btn) btn.textContent = 'Sign In';
    if (toggleText) {
      toggleText.innerHTML =
        'Don\'t have an account? <span onclick="toggleAuthMode()" class="text-blue-500 font-extrabold cursor-pointer hover:underline">Sign Up</span>';
    }
    signupFields?.classList.add('hidden');
    confPassGroup?.classList.add('hidden');
    emailGroup?.classList.remove('hidden');
    document.getElementById('auth-forgot-row')?.classList.remove('hidden');
    if (passInput) passInput.placeholder = 'Password';
  }
}

export function toggleAuthMode(): void {
  setAuthMode(!appState.isSignUpMode);
}

export function normalizeLoginPhoneCandidates(raw: string): string[] {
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
    // Bangladesh local 11-digit number e.g. 01712345678
    push(`+880${normalized.slice(1)}`);
  } else if (/^1[3-9]\d{8}$/.test(normalized)) {
    // Bangladesh 10-digit number without leading zero e.g. 1712345678
    push(`+880${normalized}`);
    push(`+${normalized}`);
  } else if (/^8801[3-9]\d{8}$/.test(normalized)) {
    push(`+${normalized}`);
  } else {
    push(`+${normalized}`);
  }
  return candidates;
}

async function resolveLoginViaServer(
  identifier: string,
): Promise<{ reached: true; found: boolean; loginEmail?: string } | { reached: false }> {
  const payload = JSON.stringify({ action: 'resolve_login', identifier, email: identifier.includes('@') ? identifier.toLowerCase() : undefined });
  for (const url of ['/.netlify/functions/auth-email-otp', '/api/auth-email-otp']) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
      if (!res.ok) continue;
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; found?: boolean; loginEmail?: string };
      if (data && data.ok === true) {
        return {
          reached: true,
          found: Boolean(data.found && data.loginEmail),
          loginEmail: data.loginEmail ? data.loginEmail.toLowerCase() : undefined,
        };
      }
    } catch {
      // try next endpoint or fall back below
    }
  }
  return { reached: false };
}

async function postAuthAccount(
  payload: Record<string, unknown>,
  bearerToken?: string,
): Promise<{ reached: true; status: number; data: Record<string, unknown> } | { reached: false }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
  const body = JSON.stringify(payload);

  for (const url of ['/api/auth-account', '/.netlify/functions/auth-account']) {
    try {
      const res = await fetch(url, { method: 'POST', headers, body });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) continue;
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (data.code === 'ADMIN_NOT_CONFIGURED' || res.status === 404 && !data.code && !data.ok) {
        return { reached: false };
      }
      return { reached: true, status: res.status, data };
    } catch {
      // try alternate mount path
    }
  }
  return { reached: false };
}

export async function signInWithServerAccount(
  identifier: string,
  password: string,
): Promise<
  | { status: 'ok'; user: User }
  | { status: 'error'; code: string; message: string }
  | { status: 'unavailable' }
> {
  const res = await postAuthAccount({ action: 'login', identifier, password });
  if (!res.reached) return { status: 'unavailable' };
  if (res.status >= 200 && res.status < 300 && res.data.ok === true && typeof res.data.customToken === 'string') {
    const cred = await signInWithCustomToken(auth, res.data.customToken);
    return { status: 'ok', user: cred.user };
  }
  const code = typeof res.data.code === 'string' ? res.data.code : 'LOGIN_FAILED';
  const message =
    typeof res.data.error === 'string' && res.data.error.trim()
      ? res.data.error
      : 'Unable to sign in right now. Please try again.';
  return { status: 'error', code, message };
}

export async function verifyCurrentUserPassword(
  password: string,
): Promise<{ ok: boolean; error?: string; gateToken?: string }> {
  const user = auth.currentUser;
  if (!user) return { ok: false, error: 'Please sign in again to continue.' };
  if (!password) return { ok: false, error: 'Please enter your account password.' };

  const token = await user.getIdToken().catch(() => '');
  if (token) {
    const res = await postAuthAccount({ action: 'verify_password', password }, token);
    if (res.reached) {
      if (res.status >= 200 && res.status < 300 && res.data.ok === true) {
        const gateToken = typeof res.data.gateToken === 'string' ? res.data.gateToken : undefined;
        if (gateToken) {
          void user.getIdToken(true).catch(() => undefined);
        } else {
          await user.getIdToken(true).catch(() => undefined);
        }
        return { ok: true, gateToken };
      }
      return {
        ok: false,
        error: typeof res.data.error === 'string' ? res.data.error : 'Account password is incorrect. Please try again.',
      };
    }
  }

  // Fallback for legacy email-linked accounts only when server endpoint is unavailable
  if (user.email) {
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
      await user.getIdToken(true).catch(() => undefined);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Account password is incorrect. Please try again.' };
    }
  }
  return { ok: false, error: 'Server authentication is unavailable right now. Please try again.' };
}

export async function changeCurrentUserPassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: boolean; error?: string }> {
  const user = auth.currentUser;
  if (!user) return { ok: false, error: 'Please sign in again to continue.' };

  const token = await user.getIdToken().catch(() => '');
  if (token) {
    const res = await postAuthAccount({ action: 'change_password', currentPassword, newPassword }, token);
    if (res.reached) {
      if (res.status >= 200 && res.status < 300 && res.data.ok === true) {
        if (typeof res.data.customToken === 'string') {
          await signInWithCustomToken(auth, res.data.customToken).catch(() => undefined);
        }
        return { ok: true };
      }
      return {
        ok: false,
        error: typeof res.data.error === 'string' ? res.data.error : 'Current password is incorrect. Please try again.',
      };
    }
  }

  if (user.email) {
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, currentPassword));
      await updatePassword(user, newPassword);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Current password is incorrect. Please try again.' };
    }
  }
  return { ok: false, error: 'Server authentication is unavailable right now. Please try again.' };
}

export async function resolveLoginEmailFromIdentifier(
  rawIdentifier: string,
): Promise<{ ok: true; loginEmail: string; fallbackEmails?: string[] } | { ok: false; error: string }> {
  const identifier = (rawIdentifier || '').trim();
  if (!identifier) {
    return { ok: false, error: 'Please enter email address, phone number, or username.' };
  }

  const serverResolved = await resolveLoginViaServer(identifier);
  if (serverResolved.reached && serverResolved.found && serverResolved.loginEmail) {
    return { ok: true, loginEmail: serverResolved.loginEmail };
  }

  if (identifier.includes('@') && !identifier.startsWith('@')) {
    return { ok: true, loginEmail: identifier.toLowerCase() };
  }

  const normalizedRaw = identifier.replace(/[\s\-()]/g, '');
  const isPhone = /^\+?[0-9]{7,15}$/.test(normalizedRaw);
  if (isPhone) {
    if (serverResolved.reached && !serverResolved.found) {
      return {
        ok: false,
        error: 'Phone number not registered. Include country code (e.g. +8801... or +1...).',
      };
    }
    const candidates = normalizeLoginPhoneCandidates(normalizedRaw);
    const primaryPhone = candidates[0] || `+${normalizedRaw.replace(/^\+/, '')}`;
    let sawPermissionDenied = false;

    for (const formattedPhone of candidates) {
      const legacyPhoneEmail = `user_${formattedPhone.replace('+', '')}@nexagen.com`;
      try {
        const phoneSnap = await get(ref(rtdb, `phone_index/${formattedPhone}`));
        if (phoneSnap.exists()) {
          const uid = String(phoneSnap.val());
          try {
            const userSnap = await get(ref(rtdb, `users/${uid}`));
            const userObj = userSnap.val() as UserProfile | null;
            const verifiedEmail =
              userObj?.emailVerified === true && userObj?.verifiedEmail && userObj.verifiedEmail.includes('@')
                ? userObj.verifiedEmail.trim().toLowerCase()
                : '';
            const unverifiedDbEmail =
              userObj?.email && userObj.email.includes('@') ? userObj.email.trim().toLowerCase() : '';

            // Always prefer verified Gmail first; otherwise prefer legacy phone Auth email BEFORE any unverified DB email
            const ordered: string[] = [];
            const push = (e: string) => {
              if (e && !ordered.includes(e)) ordered.push(e);
            };
            if (verifiedEmail) {
              push(verifiedEmail);
              push(legacyPhoneEmail);
              push(unverifiedDbEmail);
            } else {
              push(legacyPhoneEmail);
              push(unverifiedDbEmail);
            }
            return {
              ok: true,
              loginEmail: ordered[0],
              fallbackEmails: ordered.slice(1),
            };
          } catch {
            return { ok: true, loginEmail: legacyPhoneEmail };
          }
        }
      } catch {
        sawPermissionDenied = true;
      }
    }

    if (sawPermissionDenied) {
      return { ok: true, loginEmail: `user_${primaryPhone.replace('+', '')}@nexagen.com` };
    }
    return {
      ok: false,
      error: 'Phone number not registered. Include country code (e.g. +8801... or +1...).',
    };
  }

  const cleanUsername = identifier.replace(/^@+/, '').trim().toLowerCase();
  if (!cleanUsername) {
    return { ok: false, error: 'Please enter a valid username.' };
  }
  if (serverResolved.reached && !serverResolved.found) {
    return { ok: false, error: 'Username is not registered on the system.' };
  }
  try {
    const usernameSnap = await get(ref(rtdb, `username_index/${cleanUsername}`));
    if (!usernameSnap.exists()) {
      return { ok: false, error: 'Username is not registered on the system.' };
    }
    const uid = String(usernameSnap.val());
    const userSnap = await get(ref(rtdb, `users/${uid}`));
    const userObj = userSnap.val() as UserProfile | null;
    const digits = (userObj?.phone || '').replace(/\D/g, '');
    const legacyPhoneEmail = digits ? `user_${digits}@nexagen.com` : '';
    const verifiedEmail =
      userObj?.emailVerified === true && userObj?.verifiedEmail && userObj.verifiedEmail.includes('@')
        ? userObj.verifiedEmail.trim().toLowerCase()
        : '';
    const unverifiedDbEmail =
      userObj?.email && userObj.email.includes('@') ? userObj.email.trim().toLowerCase() : '';

    const ordered: string[] = [];
    const push = (e: string) => {
      if (e && !ordered.includes(e)) ordered.push(e);
    };
    if (verifiedEmail) {
      push(verifiedEmail);
      push(legacyPhoneEmail);
      push(unverifiedDbEmail);
    } else {
      push(legacyPhoneEmail);
      push(unverifiedDbEmail);
    }
    if (ordered.length > 0) {
      return { ok: true, loginEmail: ordered[0], fallbackEmails: ordered.slice(1) };
    }
    return { ok: false, error: 'Account login email is not configured.' };
  } catch {
    return { ok: false, error: 'Server problem. Please try again later.' };
  }
}

export async function handleAuthAction(): Promise<void> {
  if (!requireOnline()) return;

  await runLockedAction('auth:submit', async () => {
    const authBtn = document.getElementById('auth-btn') as HTMLButtonElement | null;
    const emailOrPhoneInput = document.getElementById('auth-email') as HTMLInputElement | null;
    const passInput = document.getElementById('auth-pass') as HTMLInputElement | null;
    const confPassInput = document.getElementById('auth-conf-pass') as HTMLInputElement | null;

    const emailErr = document.getElementById('auth-error-email');
    const passErr = document.getElementById('auth-error-pass');
    const signupErr = document.getElementById('auth-error-signup');

    emailErr?.classList.add('hidden');
    passErr?.classList.add('hidden');
    signupErr?.classList.add('hidden');

    const identifier = emailOrPhoneInput?.value.trim() ?? '';
    const pass = passInput?.value.trim() ?? '';

    if (authBtn) {
      authBtn.disabled = true;
      authBtn.textContent = appState.isSignUpMode ? 'Creating Account...' : 'Signing In...';
    }

    try {
    if (appState.isSignUpMode) {
      const fname = (document.getElementById('auth-fname') as HTMLInputElement | null)?.value.trim() ?? '';
      const lname = (document.getElementById('auth-lname') as HTMLInputElement | null)?.value.trim() ?? '';
      const phoneRaw = (document.getElementById('auth-phone') as HTMLInputElement | null)?.value.trim() ?? '';
      const confPass = confPassInput?.value.trim() ?? '';

      if (!fname || !lname || !phoneRaw) {
        if (signupErr) {
          signupErr.textContent = 'First name, last name, and phone number are required.';
          signupErr.classList.remove('hidden');
        }
        return;
      }

      const countryInfo = getSelectedSignupCountry();
      const phoneRow = document.getElementById('auth-phone-row');
      const fullPhone = parseAndFormatSignUpPhone(phoneRaw, countryInfo.code);
      if (!fullPhone) {
        phoneRow?.classList.add('border-red-500');
        if (signupErr) {
          signupErr.textContent = `Please enter a valid ${countryInfo.name} (${countryInfo.dial}) number, e.g. ${countryInfo.example}.`;
          signupErr.classList.remove('hidden');
        }
        return;
      }

      if (pass.length < 6) {
        if (passErr) {
          passErr.textContent = 'Password must be at least 6 characters.';
          passErr.classList.remove('hidden');
        }
        return;
      }
      if (pass !== confPass) {
        if (passErr) {
          passErr.textContent = 'Passwords do not match.';
          passErr.classList.remove('hidden');
        }
        return;
      }

      appState.isSigningUp = true;

      // Primary path: zero-email server signup using Firebase Admin SDK + Custom Token
      const signupRes = await postAuthAccount({
        action: 'signup',
        name: `${fname} ${lname}`,
        phone: fullPhone,
        password: pass,
      });

      if (signupRes.reached) {
        if (signupRes.status >= 200 && signupRes.status < 300 && signupRes.data.ok === true && typeof signupRes.data.customToken === 'string') {
          if (signupRes.data.profile) {
            appState.myData = signupRes.data.profile as UserProfile;
          }
          const userCred = await signInWithCustomToken(auth, signupRes.data.customToken);
          appState.isSigningUp = false;
          await checkUser(userCred.user);
          return;
        }
        const errCode = String(signupRes.data.code || '');
        const errMsg = String(signupRes.data.error || 'Unable to create account. Please try again.');
        if (errCode === 'PHONE_TAKEN') {
          phoneRow?.classList.add('border-red-500');
        }
        if (signupErr) {
          signupErr.textContent = errMsg;
          signupErr.classList.remove('hidden');
        }
        appState.isSigningUp = false;
        return;
      }

      appState.isSigningUp = false;
      if (signupErr) {
        signupErr.textContent = 'Account server is not available right now. Please try again shortly.';
        signupErr.classList.remove('hidden');
      }
      return;
    }

    if (!identifier) {
      if (emailErr) {
        emailErr.textContent = 'Please enter email address, phone number, or username.';
        emailErr.classList.remove('hidden');
      }
      return;
    }
    if (!pass) {
      if (passErr) {
        passErr.textContent = 'Please enter your password.';
        passErr.classList.remove('hidden');
      }
      return;
    }

    // Optional server-side rate-limit pre-check
    try {
      await apiFetch('/api/auth-login-check', {
        method: 'POST',
        body: JSON.stringify({ phase: 'precheck', identifier }),
      });
    } catch (preErr) {
      if (preErr instanceof Error && preErr.message.toLowerCase().includes('too many')) {
        showToast(preErr.message, 'error');
        return;
      }
    }

    // Primary path: authoritative server Custom Token login (zero fake emails + auto-migrates legacy accounts!)
    const serverLogin = await signInWithServerAccount(identifier, pass);
    if (serverLogin.status === 'ok') {
      await checkUser(serverLogin.user);
      return;
    }
    if (serverLogin.status === 'error') {
      void apiFetch('/api/auth-login-check', {
        method: 'POST',
        body: JSON.stringify({ phase: 'failed', identifier }),
      }).catch(() => undefined);

      if (serverLogin.code === 'INVALID_PASSWORD') {
        if (passErr) {
          passErr.textContent = serverLogin.message;
          passErr.classList.remove('hidden');
        }
      } else if (emailErr) {
        emailErr.textContent = serverLogin.message;
        emailErr.classList.remove('hidden');
      }
      return;
    }

    // Fallback path (only when server endpoint is unreachable): smart ordered email retry
    const resolved = await resolveLoginEmailFromIdentifier(identifier);
    if (!resolved.ok) {
      if (emailErr) {
        emailErr.textContent = resolved.error;
        emailErr.classList.remove('hidden');
      }
      return;
    }
    const candidates = [resolved.loginEmail, ...(resolved.fallbackEmails || [])];
    let lastErr: unknown = null;

    for (const loginEmail of candidates) {
      try {
        const result = await signInWithEmailAndPassword(auth, loginEmail, pass);
        await checkUser(result.user);
        return;
      } catch (err) {
        lastErr = err;
        const code = (err as { code?: string })?.code;
        if (code !== 'auth/user-not-found' && code !== 'auth/invalid-credential') {
          break;
        }
      }
    }

    void apiFetch('/api/auth-login-check', {
      method: 'POST',
      body: JSON.stringify({ phase: 'failed', identifier }),
    }).catch(() => undefined);

    const code = (lastErr as { code?: string })?.code;
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      if (passErr) {
        passErr.textContent = 'Password is incorrect. Please try again.';
        passErr.classList.remove('hidden');
      }
    } else if (emailErr) {
      emailErr.textContent = formatFriendlyError(lastErr, 'Server problem. Please try again later.');
      emailErr.classList.remove('hidden');
    }
    } finally {
      appState.isSigningUp = false;
      if (authBtn) {
        authBtn.disabled = false;
        authBtn.textContent = appState.isSignUpMode ? 'Complete Sign Up' : 'Sign In';
      }
    }
  });
}

function withAuthTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

export function syncMeDisplayCache(profile: UserProfile): void {
  writeMeCache(profile);
}

function readMeDisplayCache(uid: string): UserProfile | null {
  return readMeCache(uid);
}

function writeMeDisplayCache(profile: UserProfile): void {
  writeMeCache(profile);
}

function hideLoadingScreen(): void {
  const loading = document.getElementById('screen-loading');
  if (loading) loading.classList.add('hidden');
}

let activeCheckUser: { uid: string; promise: Promise<void> } | null = null;
const linkedSecurityAccountUids = new Set<string>();

export async function checkUser(user: User): Promise<void> {
  if (activeCheckUser && activeCheckUser.uid === user.uid) {
    return activeCheckUser.promise;
  }
  const run = runCheckUser(user).finally(() => {
    if (activeCheckUser?.uid === user.uid) {
      activeCheckUser = null;
    }
  });
  activeCheckUser = { uid: user.uid, promise: run };
  return run;
}

async function runCheckUser(user: User): Promise<void> {
  try {
    const idTokenResult = await user.getIdTokenResult().catch(() => null);
    const isAdminAccount = idTokenResult?.claims?.admin === true;
    const targetUid = isAdminAccount ? 'nexgen_officials' : user.uid;

    // Clear previous user's listeners & lock state when switching accounts
    if (appState.myData?.uid && appState.myData.uid !== targetUid) {
      appState.listeners.clearAll();
      appState.isChatUnlocked = false;
      appState.chatLockToken = null;
      appState.currentChatWithId = null;
    }

    // Instant 0ms cold launch when a slim cached profile is already available
    const cachedMe = readMeDisplayCache(targetUid);
    if (cachedMe) {
      appState.myData = cachedMe;
      watchBroadcastChannel();
      void ensureBroadcastChatNode(cachedMe.uid);
      setupPresence(cachedMe.uid);
      initNotificationsListener(cachedMe.uid);
      if (!linkedSecurityAccountUids.has(cachedMe.uid)) {
        linkedSecurityAccountUids.add(cachedMe.uid);
        void apiFetch('/api/security-accounts', {
          method: 'POST',
          body: JSON.stringify({ action: 'link' }),
        }).catch(() => {
          linkedSecurityAccountUids.delete(cachedMe.uid);
        });
      }
      showMain();

      void Promise.all([
        withAuthTimeout(get(ref(rtdb, `users/${targetUid}`)), 5000, null),
        withAuthTimeout(get(ref(rtdb, 'system_settings/feature_limits')), 5000, null),
      ])
        .then(([freshSnap, freshSettings]) => {
          if (freshSettings && freshSettings.exists()) {
            appState.featureLimits = freshSettings.val() as FeatureLimitsConfig;
          }
          if (!freshSnap || !freshSnap.exists()) return;
          const rawFresh = freshSnap.val() as Record<string, unknown>;
          const pickImg = (...vals: unknown[]): string => {
            for (const v of vals) {
              if (typeof v === 'string' && v.trim()) return v.trim();
            }
            return '';
          };
          const freshProfile = {
            ...cachedMe,
            ...(rawFresh as unknown as UserProfile),
            phone: pickImg(rawFresh.phone, rawFresh.phoneNumber, rawFresh.mobile, user.phoneNumber, cachedMe.phone),
            email:
              getPublicEmail(rawFresh.verifiedEmail) ||
              getPublicEmail(rawFresh.email) ||
              getPublicEmail(rawFresh.userEmail) ||
              getPublicEmail(user.email) ||
              getPublicEmail(cachedMe.email),
            pfp: sanitizeUrl(
              pickImg(
                rawFresh.pfp,
                rawFresh.photoURL,
                rawFresh.photoUrl,
                rawFresh.photo,
                rawFresh.avatar,
                rawFresh.avatarUrl,
                rawFresh.profilePic,
                rawFresh.profile_pic,
                rawFresh.profilePhoto,
                rawFresh.image,
                rawFresh.picture,
                user.photoURL,
                cachedMe.pfp,
              ),
            ),
            coverPhoto: sanitizeUrl(
              pickImg(
                rawFresh.coverPhoto,
                rawFresh.coverUrl,
                rawFresh.cover,
                rawFresh.banner,
                rawFresh.bannerUrl,
                rawFresh.coverImage,
                cachedMe.coverPhoto,
              ),
            ),
          } as UserProfile;
          if (isAdminAccount) freshProfile.uid = 'nexgen_officials';
          if (!isAdminAccount && freshProfile.permanentlyDisabled === true) {
            appState.myData = freshProfile;
            writeMeDisplayCache(freshProfile);
            hideLoadingScreen();
            document.getElementById('screen-welcome')?.classList.add('hidden');
            document.getElementById('screen-auth')?.classList.add('hidden');
            document.getElementById('screen-main')?.classList.add('hidden');
            document.getElementById('modal-disabled-account')?.classList.remove('hidden');
            appState.hasInitializedSucceeded = true;
            return;
          }
          const freshBlockedUntil = Number(freshProfile.blocked_until || 0);
          const freshLastProcessed = Number(freshProfile.lastProcessedSuspension || 0);
          if (!isAdminAccount && freshBlockedUntil > Date.now() && freshBlockedUntil > freshLastProcessed) {
            appState.myData = freshProfile;
            writeMeDisplayCache(freshProfile);
            const remainingDays = Math.ceil((freshBlockedUntil - Date.now()) / (24 * 60 * 60 * 1000));
            hideLoadingScreen();
            document.getElementById('screen-welcome')?.classList.add('hidden');
            document.getElementById('screen-auth')?.classList.add('hidden');
            document.getElementById('screen-main')?.classList.add('hidden');
            const durEl = document.getElementById('suspension-duration');
            const dateEl = document.getElementById('suspension-date');
            if (durEl) durEl.textContent = `${remainingDays} Day(s)`;
            if (dateEl) dateEl.textContent = new Date(freshBlockedUntil).toLocaleString();
            document.getElementById('modal-suspension')?.classList.remove('hidden');
            appState.hasInitializedSucceeded = true;
            return;
          }
          appState.myData = freshProfile;
          writeMeDisplayCache(freshProfile);
          applyMyProfileToShellUI(freshProfile);
          authHooks.onConnectionRecovered?.();
        })
        .catch(() => undefined);
      return;
    }

    let [snap, settingsSnap] = await Promise.all([
      withAuthTimeout(get(ref(rtdb, `users/${targetUid}`)), 2800, null),
      withAuthTimeout(get(ref(rtdb, 'system_settings/feature_limits')), 2200, null),
    ]);

    // Brief retry if RTDB returned empty immediately after fresh sign-in / Custom Token exchange
    if (snap && !snap.exists() && !appState.isSigningUp) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      snap = await withAuthTimeout(get(ref(rtdb, `users/${targetUid}`)), 2800, snap);
    }

    if (settingsSnap && settingsSnap.exists()) {
      appState.featureLimits = settingsSnap.val() as FeatureLimitsConfig;
    }

    if (!snap) {
      const errMsgEl = document.getElementById('loader-error-message');
      if (errMsgEl) {
        errMsgEl.textContent = 'Connection is slow. Check your internet and tap Retry.';
      }
      document.getElementById('loader-normal-container')?.classList.add('hidden');
      document.getElementById('loader-error-container')?.classList.remove('hidden');
      appState.hasInitializedSucceeded = true;
      return;
    }

    if (snap.exists()) {
      const rawInit = snap.val() as Record<string, unknown>;
      const pickImg = (...vals: unknown[]): string => {
        for (const v of vals) {
          if (typeof v === 'string' && v.trim()) return v.trim();
        }
        return '';
      };
      const profile = {
        ...(rawInit as unknown as UserProfile),
        phone: pickImg(rawInit.phone, rawInit.phoneNumber, rawInit.mobile, user.phoneNumber),
        email:
          getPublicEmail(rawInit.verifiedEmail) ||
          getPublicEmail(rawInit.email) ||
          getPublicEmail(rawInit.userEmail) ||
          getPublicEmail(user.email),
        pfp: sanitizeUrl(
          pickImg(
            rawInit.pfp,
            rawInit.photoURL,
            rawInit.photoUrl,
            rawInit.photo,
            rawInit.avatar,
            rawInit.avatarUrl,
            rawInit.profilePic,
            rawInit.profile_pic,
            rawInit.profilePhoto,
            rawInit.image,
            rawInit.picture,
            user.photoURL,
          ),
        ),
        coverPhoto: sanitizeUrl(
          pickImg(
            rawInit.coverPhoto,
            rawInit.coverUrl,
            rawInit.cover,
            rawInit.banner,
            rawInit.bannerUrl,
            rawInit.coverImage,
          ),
        ),
      } as UserProfile;
      if (isAdminAccount) profile.uid = 'nexgen_officials';
      appState.myData = profile;
      writeMeDisplayCache(profile);

      // Remote Admin App: permanent disable check
      if (!isAdminAccount && profile.permanentlyDisabled === true) {
        hideLoadingScreen();
        document.getElementById('screen-welcome')?.classList.add('hidden');
        document.getElementById('screen-auth')?.classList.add('hidden');
        document.getElementById('screen-main')?.classList.add('hidden');
        document.getElementById('modal-disabled-account')?.classList.remove('hidden');
        appState.hasInitializedSucceeded = true;
        return;
      }

      // Remote Admin App: suspension & 3-strike warning escalation
      const blockedUntil = Number(profile.blocked_until) || 0;
      const lastProcessed = Number(profile.lastProcessedSuspension) || 0;

      if (!isAdminAccount && blockedUntil && blockedUntil > lastProcessed) {
        if (blockedUntil > Date.now()) {
          if (profile.isVerified) {
            profile.isVerified = false;
            await set(ref(rtdb, `users/${profile.uid}/isVerified`), false).catch(() => undefined);
          }
          const remainingDays = Math.ceil((blockedUntil - Date.now()) / (24 * 60 * 60 * 1000));
          hideLoadingScreen();
          document.getElementById('screen-welcome')?.classList.add('hidden');
          document.getElementById('screen-auth')?.classList.add('hidden');
          document.getElementById('screen-main')?.classList.add('hidden');
          const durEl = document.getElementById('suspension-duration');
          const dateEl = document.getElementById('suspension-date');
          if (durEl) durEl.textContent = `${remainingDays} Day(s)`;
          if (dateEl) dateEl.textContent = new Date(blockedUntil).toLocaleString();
          document.getElementById('modal-suspension')?.classList.remove('hidden');
          appState.hasInitializedSucceeded = true;
          return;
        }

        let currentLevel = 0;
        if (profile.warning?.active) {
          const warnTime = Number(profile.warning.timestamp) || 0;
          if (Date.now() - warnTime <= 30 * 24 * 60 * 60 * 1000) {
            currentLevel = Number(profile.warning.level) || 1;
          }
        }

        const nextLevel = currentLevel + 1;
        if (nextLevel === 1 || nextLevel === 2) {
          const warnObj = {
            active: true,
            level: nextLevel as 1 | 2,
            reason:
              nextLevel === 1
                ? 'Official account warning due to policy violations.'
                : 'Repeated safety violations. Account at High Risk.',
            timestamp: Date.now(),
          };
          await set(ref(rtdb, `users/${profile.uid}/warning`), warnObj).catch(() => undefined);
          await set(ref(rtdb, `users/${profile.uid}/lastProcessedSuspension`), blockedUntil).catch(() => undefined);
          profile.warning = warnObj;
          profile.lastProcessedSuspension = blockedUntil;
          showToast(
            nextLevel === 1 ? 'Your account received a Profile Warning.' : 'High Risk Warning issued on your account.',
            'warning',
          );
        } else {
          await set(ref(rtdb, `users/${profile.uid}/permanentlyDisabled`), true).catch(() => undefined);
          await set(ref(rtdb, `users/${profile.uid}/lastProcessedSuspension`), blockedUntil).catch(() => undefined);
          hideLoadingScreen();
          document.getElementById('screen-welcome')?.classList.add('hidden');
          document.getElementById('screen-auth')?.classList.add('hidden');
          document.getElementById('screen-main')?.classList.add('hidden');
          document.getElementById('modal-disabled-account')?.classList.remove('hidden');
          appState.hasInitializedSucceeded = true;
          return;
        }
      }

      // Expire 30-day warning automatically
      if (profile.warning?.active) {
        const warnTime = Number(profile.warning.timestamp) || 0;
        if (Date.now() - warnTime > 30 * 24 * 60 * 60 * 1000) {
          profile.warning = null;
          await set(ref(rtdb, `users/${profile.uid}/warning`), null).catch(() => undefined);
        }
      }

      const passed2FA = await verify2FAIfRequired(profile);
      if (!passed2FA) {
        appState.hasInitializedSucceeded = true;
        return;
      }

      watchBroadcastChannel();
      void ensureBroadcastChatNode(profile.uid);
      setupPresence(profile.uid);
      initNotificationsListener(profile.uid);
      void registerActiveSession();
      if (!linkedSecurityAccountUids.has(profile.uid)) {
        linkedSecurityAccountUids.add(profile.uid);
        void apiFetch('/api/security-accounts', {
          method: 'POST',
          body: JSON.stringify({ action: 'link' }),
        }).catch(() => {
          linkedSecurityAccountUids.delete(profile.uid);
        });
      }
      void apiFetch('/api/auth-login-check', {
        method: 'POST',
        body: JSON.stringify({ phase: 'success' }),
      }).catch(() => undefined);

      showMain();
      return;
    }

    if (appState.isSigningUp) return;

    if (isAdminAccount) {
      const adminProfile: UserProfile = {
        uid: 'nexgen_officials',
        name: DEFAULT_BROADCAST_CONFIG.name,
        username: DEFAULT_BROADCAST_CONFIG.username,
        pfp: DEFAULT_BROADCAST_CONFIG.pfp,
        bio: DEFAULT_BROADCAST_CONFIG.bio,
        phone: DEFAULT_BROADCAST_CONFIG.phone,
        email: user.email || '',
        isVerified: true,
        channelLink: DEFAULT_BROADCAST_CONFIG.channelLink,
        joined: Date.now(),
      };
      await set(ref(rtdb, 'users/nexgen_officials'), adminProfile);
      await set(ref(rtdb, 'broadcast_channel'), adminProfile);
      appState.myData = adminProfile;
      watchBroadcastChannel();
      void ensureBroadcastChatNode(adminProfile.uid);
      setupPresence(adminProfile.uid);
      initNotificationsListener(adminProfile.uid);
      showMain();
      return;
    }

    hideLoadingScreen();
    setAuthMode(false);
    document.getElementById('screen-welcome')?.classList.remove('hidden');
    document.getElementById('screen-auth')?.classList.remove('hidden');
    appState.hasInitializedSucceeded = true;
  } catch (err) {
    console.error('Initialization error:', err);
    hideLoadingScreen();
    try {
      localStorage.removeItem(ME_DISPLAY_CACHE_KEY);
    } catch {
      // ignore
    }
    showToast('Unable to initialize session. Please retry.', 'error');
  }
}

export function applyMyProfileToShellUI(user: UserProfile): void {
  const safePfp = sanitizeUrl(user.pfp, buildAvatarFallback(user.name));
  const safeCover = sanitizeUrl(user.coverPhoto);
  if (typeof Image !== 'undefined') {
    const pfpPreload = new Image();
    pfpPreload.src = safePfp;
    if (safeCover) {
      const coverPreload = new Image();
      coverPreload.src = safeCover;
    }
  }

  // Pre-hydrate My Profile DOM immediately so first tab visit has zero cover/avatar flash
  const profImg = document.getElementById('prof-img') as HTMLImageElement | null;
  if (profImg) profImg.src = safePfp;
  const profCoverWrap = document.getElementById('prof-cover-wrap');
  const profCoverImg = document.getElementById('prof-cover-img') as HTMLImageElement | null;
  const profCoverBlur = document.getElementById('prof-cover-blur');
  const profCoverGrad = document.getElementById('prof-cover-grad');
  const profHeaderInner = document.getElementById('prof-header-inner');
  const profInfoCol = document.getElementById('prof-info-col');
  const hasCover = Boolean(safeCover);
  if (profCoverImg) {
    profCoverImg.src = safeCover;
    profCoverImg.classList.toggle('hidden', !hasCover);
  }
  profCoverBlur?.classList.toggle('hidden', !hasCover);
  profCoverGrad?.classList.toggle('hidden', !hasCover);
  if (profCoverWrap) {
    profCoverWrap.classList.toggle('h-40', hasCover);
    profCoverWrap.classList.toggle('sm:h-44', hasCover);
    profCoverWrap.classList.toggle('h-14', !hasCover);
  }
  if (profHeaderInner) {
    profHeaderInner.classList.toggle('-mt-16', hasCover);
    profHeaderInner.classList.toggle('mt-0', !hasCover);
  }
  if (profInfoCol) {
    profInfoCol.classList.remove('pt-2');
    profInfoCol.classList.add('pt-1');
  }

  const smallPfp = document.getElementById('home-small-pfp') as HTMLImageElement | null;
  if (smallPfp) smallPfp.src = safePfp;

  const navPfp = document.getElementById('nav-profile-img') as HTMLImageElement | null;
  if (navPfp) {
    navPfp.src = safePfp;
    navPfp.classList.remove('hidden');
  }

  const drawerPfp = document.getElementById('drawer-profile-img') as HTMLImageElement | null;
  if (drawerPfp) drawerPfp.src = safePfp;

  document.querySelectorAll<HTMLImageElement>('img[data-my-story-avatar]').forEach((img) => {
    img.src = safePfp;
  });

  const promptEl = document.getElementById('home-composer-prompt');
  if (promptEl) {
    const firstName = (user.name || 'Friend').split(' ')[0];
    promptEl.textContent = `What's on your mind, ${firstName}?`;
  }

  const homeName = document.getElementById('home-user-name');
  if (homeName) {
    homeName.classList.add('inline-flex', 'items-center', 'min-w-0', 'max-w-full');
    homeName.innerHTML = `<span class="truncate leading-tight">${escapeHtml(user.name)}</span>${user.isVerified ? getVerifiedBadgeMarkup(15) : ''}`;
  }

  // Profile warning badge
  const homeWarnBadge = document.getElementById('home-warning-pfp-badge');
  const profWarnBanner = document.getElementById('warning-profile-banner');
  const hasWarning = Boolean(user.warning?.active);
  homeWarnBadge?.classList.toggle('hidden', !hasWarning);
  profWarnBanner?.classList.toggle('hidden', !hasWarning);

  const onlineToggle = document.getElementById('toggle-online-status') as HTMLInputElement | null;
  if (onlineToggle) {
    onlineToggle.checked = localStorage.getItem('statusInvisible') !== 'true';
  }

  syncDrawerProfileCard();
  syncTelegramSettingsOverview();
}

export function showMain(): void {
  const user = appState.myData;
  if (!user) return;
  appState.hasInitializedSucceeded = true;

  hideLoadingScreen();
  document.getElementById('screen-welcome')?.classList.add('hidden');
  document.getElementById('screen-auth')?.classList.add('hidden');
  document.getElementById('screen-main')?.classList.remove('hidden');

  // Always start fresh on Home with overlays closed
  [
    'chat-room',
    'screen-other-profile',
    'screen-group-chat',
    'screen-create-post',
    'screen-story-viewer',
    'screen-notifications',
    'screen-security-center',
    'screen-settings-account',
    'screen-settings-accounts',
    'screen-settings-chatlock',
    'screen-settings-2fa',
    'screen-settings-privacy',
    'screen-chat-bubble-themes',
    'profile-accounts-popover',
  ].forEach((id) => document.getElementById(id)?.classList.add('hidden'));
  appState.currentChatWithId = null;

  const homeTab = document.getElementById('tab-home');
  if (homeTab) homeTab.scrollTop = 0;

  syncNavActiveIndicator('home');
  applyMyProfileToShellUI(user);
  void switchTab('home');
  authHooks.onShowMain?.();
}

export function watchBroadcastChannel(): void {
  const unsub = onValue(
    ref(rtdb, 'broadcast_channel'),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.val() as Partial<BroadcastChannelConfig>;
      const prev = appState.broadcastConfig;
      const next: BroadcastChannelConfig = {
        name: data.name || DEFAULT_BROADCAST_CONFIG.name,
        username: data.username || DEFAULT_BROADCAST_CONFIG.username,
        bio: data.bio || DEFAULT_BROADCAST_CONFIG.bio,
        pfp: data.pfp || BRAND_FALLBACK_ICON,
        phone: data.phone || '+4257',
        email: data.email || '',
        isVerified: data.isVerified !== undefined ? data.isVerified : true,
        channelLink: data.channelLink || DEFAULT_BROADCAST_CONFIG.channelLink,
      };
      const changed =
        prev.name !== next.name ||
        prev.pfp !== next.pfp ||
        prev.isVerified !== next.isVerified;
      appState.broadcastConfig = next;

      if (appState.currentChatWithId === 'nexgen_broadcast') {
        const nameHeader = document.getElementById('chat-with-name');
        if (nameHeader) {
          const badge = next.isVerified ? getVerifiedBadgeMarkup(16) : '';
          nameHeader.classList.add('inline-flex', 'items-center', 'min-w-0', 'max-w-full');
          nameHeader.innerHTML = `<span class="truncate leading-tight">${escapeHtml(next.name)}</span>${badge}`;
        }
        const chatImg = document.getElementById('chat-with-img') as HTMLImageElement | null;
        if (chatImg) chatImg.src = sanitizeUrl(next.pfp, BRAND_FALLBACK_ICON);
      }

      if (changed) {
        authHooks.onRefreshChatList?.();
      }
    },
    () => undefined,
  );

  appState.listeners.register('global:broadcast_channel', unsub);
}

export async function ensureBroadcastChatNode(uid: string): Promise<void> {
  if (uid === 'nexgen_officials') return;
  if (auth?.currentUser && auth.currentUser.uid !== uid) return;
  const cacheKey = `syphra_bc_init_${uid}`;
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(cacheKey) === '1') {
      return;
    }
    const broadcastRef = ref(rtdb, `user_chats/${uid}/nexgen_broadcast`);
    const snap = await get(broadcastRef);
    if (!snap.exists()) {
      await set(broadcastRef, {
        name: appState.broadcastConfig.name,
        pfp: appState.broadcastConfig.pfp,
        lastMsg: 'Welcome to Syphra Official Channel',
        time: Date.now(),
      });
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(cacheKey, '1');
    }
  } catch {
    // non-fatal
  }
}

export function setupPresence(uid: string): void {
  if (!uid || !rtdb) return;
  if (auth?.currentUser && auth.currentUser.uid !== uid) return;
  const isInvisible = localStorage.getItem('statusInvisible') === 'true';
  const myStatusRef = ref(rtdb, `status/${uid}`);
  const connectedRef = ref(rtdb, '.info/connected');

  const unsub = onValue(
    connectedRef,
    (snap) => {
      if (snap.val() === true) {
        if (auth?.currentUser && auth.currentUser.uid !== uid) return;
        void onDisconnect(myStatusRef)
          .set({ state: 'offline', lastChanged: Date.now() })
          .then(() => {
            return set(myStatusRef, {
              state: isInvisible ? 'offline' : 'online',
              lastChanged: Date.now(),
            });
          })
          .catch(() => undefined);
      }
    },
    () => undefined,
  );

  appState.listeners.register('global:presence', unsub);
}

export async function isFeatureAllowed(type: 'post' | 'story'): Promise<{ allowed: boolean; msg?: string }> {
  const uid = appState.myData?.uid;
  if (!uid) return { allowed: false, msg: 'Please sign in first.' };

  const cached = appState.featureLimits;
  if (cached) {
    const isUnlimited =
      type === 'post'
        ? (cached.post_setting || 'unlimited') === 'unlimited' && cached.post_disabled !== true
        : (cached.story_setting || 'unlimited') === 'unlimited' && cached.story_disabled !== true;
    if (isUnlimited) {
      if (rtdb) {
        void get(ref(rtdb, 'system_settings/feature_limits'))
          .then((s) => {
            if (s.exists()) appState.featureLimits = s.val() as FeatureLimitsConfig;
          })
          .catch(() => undefined);
      }
      return { allowed: true };
    }
  }

  if (!rtdb) return { allowed: true };

  try {
    const snap = await get(ref(rtdb, 'system_settings/feature_limits'));
    if (!snap.exists()) return { allowed: true };
    const settings = snap.val() as FeatureLimitsConfig;
    appState.featureLimits = settings;

    if (type === 'post') {
      const setting = settings.post_setting || 'unlimited';
      if (setting === 'disabled' || settings.post_disabled === true) {
        return { allowed: false, msg: 'Posting has been temporarily disabled.' };
      }
      if (setting !== 'unlimited') {
        const maxCount = Number(setting);
        const postsSnap = await get(ref(rtdb, `posts/${uid}`));
        if (postsSnap.exists()) {
          const now = Date.now();
          const recentCount = Object.values(postsSnap.val() as Record<string, { time?: number }>).filter(
            (p) => p?.time && now - p.time < 24 * 60 * 60 * 1000,
          ).length;
          if (recentCount >= maxCount) {
            return { allowed: false, msg: `Limit reached! You can publish ${maxCount} post(s) every 24 hours.` };
          }
        }
      }
    } else if (type === 'story') {
      const setting = settings.story_setting || 'unlimited';
      if (setting === 'disabled' || settings.story_disabled === true) {
        return { allowed: false, msg: 'Story sharing has been temporarily disabled.' };
      }
      if (setting !== 'unlimited') {
        const maxCount = Number(setting);
        const storiesSnap = await get(ref(rtdb, `stories/${uid}`));
        if (storiesSnap.exists()) {
          const now = Date.now();
          const recentCount = Object.values(storiesSnap.val() as Record<string, { time?: number }>).filter(
            (s) => s?.time && now - s.time < 24 * 60 * 60 * 1000,
          ).length;
          if (recentCount >= maxCount) {
            return { allowed: false, msg: `Limit reached! You can share ${maxCount} story/stories every 24 hours.` };
          }
        }
      }
    }

    return { allowed: true };
  } catch {
    return { allowed: true };
  }
}

export function openWarningDetailsModal(): void {
  const warning = appState.myData?.warning;
  if (!warning) return;

  const titleEl = document.getElementById('warning-details-title');
  const descEl = document.getElementById('warning-details-desc');
  const issueEl = document.getElementById('warning-details-issue-date');
  const expEl = document.getElementById('warning-details-expiry-date');

  if (titleEl) {
    titleEl.textContent = warning.level === 2 ? 'HIGH RISK SAFETY WARNING' : 'Safety Guidelines Warning';
  }
  if (descEl) {
    descEl.innerHTML = `<p>${escapeHtml(warning.reason || 'Official account warning due to policy violations.')}</p>`;
  }
  if (issueEl) issueEl.textContent = new Date(warning.timestamp).toLocaleDateString();
  if (expEl) expEl.textContent = new Date(warning.timestamp + 30 * 24 * 60 * 60 * 1000).toLocaleDateString();

  openBottomSheet('sheet-warning-details');
}

export function openCommunityGuidelines(): void {
  openBottomSheet('sheet-community-guidelines');
}

export function retryAppLoading(): void {
  window.location.reload();
}

export async function logout(options?: { skipConfirm?: boolean } | Event): Promise<void> {
  const skipConfirm = Boolean(
    options &&
      typeof options === 'object' &&
      !('target' in options) &&
      (options as { skipConfirm?: boolean }).skipConfirm === true,
  );

  if (!skipConfirm) {
    const confirmed = await openConfirmSheet({
      title: 'Log Out?',
      message: 'You will need to sign in again to access your messages.',
      confirmLabel: 'Log Out',
      danger: true,
    });
    if (!confirmed) return;
  }

  appState.listeners.clearAll();
  appState.usersCache.clear();
  appState.isChatUnlocked = false;
  appState.chatLockToken = null;
  resetConversationLockState();
  try {
    localStorage.removeItem(ME_DISPLAY_CACHE_KEY);
    clearAllAppCaches();
  } catch {
    // ignore storage errors
  }
  if (auth) {
    await signOut(auth);
  }
  window.location.reload();
}

export async function handleSuspensionLogout(): Promise<void> {
  await logout({ skipConfirm: true });
}
