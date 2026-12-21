import { EmailAuthProvider, reauthenticateWithCredential, signOut, updatePassword } from 'firebase/auth';
import { get, ref, remove, set } from 'firebase/database';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { appState } from '../app/state';
import { closeBottomSheet, openBottomSheet } from '../components/bottomSheet';
import { openConfirmSheet } from '../components/confirmModal';
import { showToast } from '../components/toast';
import { auth, firestore, rtdb } from '../firebase/client';
import { closeDrawer, syncDrawerProfileCard } from '../navigation/navigation';
import { syncTelegramSettingsOverview } from '../settings/settings';
import { apiFetch } from '../services/api';
import type { SecurityEventRecord, UserProfile, UserSessionRecord } from '../types/models';
import { requireOnline, runLockedAction } from '../utils/network';
import { buildAvatarFallback, escapeHtml, getRelativeTimeString, sanitizeUrl } from '../utils/sanitize';

let chatLockEnabledCache: boolean | null = null;
let pendingUnlockResolve: ((unlocked: boolean) => void) | null = null;

interface NavigatorUAData {
  mobile?: boolean;
  platform?: string;
  brands?: Array<{ brand: string; version: string }>;
  getHighEntropyValues?: (hints: string[]) => Promise<{
    model?: string;
    platform?: string;
    platformVersion?: string;
    brands?: Array<{ brand: string; version: string }>;
    mobile?: boolean;
  }>;
}

const DEVICE_MODEL_CACHE_KEY = 'syphra_real_device_label';

function formatModelWithBrand(rawModel: string): string {
  const m = rawModel.trim();
  if (!m) return '';
  if (/^(samsung|galaxy|oppo|vivo|realme|xiaomi|redmi|poco|oneplus|google|pixel|motorola|moto|iphone|ipad|honor|huawei|infinix|tecno|itel|nokia|sony|asus|nothing)/i.test(m)) {
    return m;
  }
  if (/^SM-/i.test(m) || /^GT-/i.test(m) || /^SCH-/i.test(m)) return `Samsung ${m}`;
  if (/^(CPH|P[A-Z]{2}M|PG[A-Z]{2})/i.test(m)) return `OPPO ${m}`;
  if (/^RMX/i.test(m)) return `Realme ${m}`;
  if (/^V2\d{3}/i.test(m) || /^PD\d{4}/i.test(m)) return `vivo ${m}`;
  if (/^(M2\d|22\d{2}|23\d{2}|24\d{2}|25\d{2})/i.test(m)) return `Xiaomi / Redmi ${m}`;
  if (/^(IN2\d|LE2\d|CPH2449|CPH2451|NE2\d|BE2\d|KB2\d|GM19)/i.test(m)) return `OnePlus ${m}`;
  if (/^XT\d{4}/i.test(m)) return `Motorola ${m}`;
  if (/^(X6\d{2}|X7\d{2})/i.test(m)) return `Infinix ${m}`;
  if (/^(KG|KI|KJ|LH|CK)\d/i.test(m)) return `TECNO ${m}`;
  if (/^(A063|A065|A142)/i.test(m)) return `Nothing Phone (${m})`;
  return m;
}

function detectBrowserName(ua: string): string {
  if (/EdgA?\/|EdgiOS/i.test(ua)) return 'Edge';
  if (/OPR\/|Opera/i.test(ua)) return 'Opera';
  if (/SamsungBrowser/i.test(ua)) return 'Samsung Internet';
  if (/Firefox|FxiOS/i.test(ua)) return 'Firefox';
  if (/Brave/i.test(ua)) return 'Brave';
  if (/CriOS|Chrome/i.test(ua)) return 'Chrome';
  if (/Safari/i.test(ua)) return 'Safari';
  return 'Browser';
}

function buildDeviceLabel(): string {
  try {
    const cached = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(DEVICE_MODEL_CACHE_KEY) : '';
    if (cached) return cached;
  } catch {
    // ignore
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const browser = detectBrowserName(ua);

  // Extract real model token from Android UA when available: e.g. "; SM-S928B Build/"
  const androidMatch = ua.match(/Android\s*([\d.]+)?;\s*(?:[a-z]{2}[-_][A-Z]{2};\s*)?([^;)]+?)\s*(?:Build\/|\))/i);
  if (androidMatch) {
    const androidVer = androidMatch[1] ? `Android ${androidMatch[1]}` : 'Android';
    const rawModel = (androidMatch[2] || '').trim();
    const isGenericK = !rawModel || rawModel === 'K' || /^wv$/i.test(rawModel) || /^Linux$/i.test(rawModel);
    if (!isGenericK) {
      return `${formatModelWithBrand(rawModel)} • ${browser}`;
    }
    return `${androidVer} • ${browser}`;
  }
  if (/iPhone/i.test(ua)) {
    const iosVer = ua.match(/OS\s+(\d+[_\d]*)/i)?.[1]?.replace(/_/g, '.');
    return `iPhone${iosVer ? ` (iOS ${iosVer})` : ''} • ${browser}`;
  }
  if (/iPad/i.test(ua)) {
    return `iPad • ${browser}`;
  }
  if (/Windows NT/i.test(ua)) return `Windows PC • ${browser}`;
  if (/Mac OS X|Macintosh/i.test(ua)) return `Mac • ${browser}`;
  if (/CrOS/i.test(ua)) return `Chromebook • ${browser}`;
  if (/Linux/i.test(ua)) return `Linux PC • ${browser}`;
  return `${browser} • Web`;
}

async function detectRealDeviceInfo(): Promise<{ label: string; platform: string; browser: string }> {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const browser = detectBrowserName(ua);
  let platform = typeof navigator !== 'undefined' ? navigator.platform || 'Web' : 'Web';
  let label = buildDeviceLabel();

  const uaData = (typeof navigator !== 'undefined'
    ? (navigator as unknown as { userAgentData?: NavigatorUAData }).userAgentData
    : undefined);

  if (uaData?.getHighEntropyValues) {
    try {
      const hints = await uaData.getHighEntropyValues(['model', 'platform', 'platformVersion', 'mobile']);
      if (hints.platform) {
        platform = hints.platformVersion
          ? `${hints.platform} ${hints.platformVersion.split('.')[0]}`
          : hints.platform;
      }
      if (hints.model && hints.model.trim()) {
        const formatted = formatModelWithBrand(hints.model);
        label = `${formatted} • ${browser}`;
      } else if (hints.platform && /Android/i.test(hints.platform) && ua) {
        const ver = hints.platformVersion ? ` ${hints.platformVersion.split('.')[0]}` : '';
        label = `Android${ver} Phone • ${browser}`;
      } else if (hints.platform) {
        label = `${hints.platform} • ${browser}`;
      }
      if (typeof sessionStorage !== 'undefined' && label) {
        sessionStorage.setItem(DEVICE_MODEL_CACHE_KEY, label);
      }
    } catch {
      // keep UA-parsed label
    }
  }

  return { label, platform, browser };
}

export function getOrCreateSessionId(): string {
  const key = 'syphra_device_session_id';
  let sid = sessionStorage.getItem(key);
  if (!sid) {
    sid = `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(key, sid);
  }
  appState.currentSessionId = sid;
  return sid;
}

export async function registerActiveSession(): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const sessionId = getOrCreateSessionId();
  const device = await detectRealDeviceInfo();
  try {
    await apiFetch('/api/security-session', {
      method: 'POST',
      body: JSON.stringify({
        action: 'register',
        sessionId,
        deviceLabel: device.label,
        platform: device.platform,
        browser: device.browser,
      }),
    });
  } catch {
    // Graceful no-op when backend admin keys are not yet configured locally
  }
}

export async function refreshChatLockStatus(): Promise<boolean> {
  try {
    const res = await apiFetch<{ enabled: boolean; configured?: boolean }>('/api/security-chatlock', {
      method: 'POST',
      body: JSON.stringify({ action: 'status' }),
    });
    chatLockEnabledCache = Boolean(res.enabled);
    const disableBtn = document.getElementById('btn-disable-chatlock');
    if (disableBtn) disableBtn.classList.toggle('hidden', !chatLockEnabledCache);
    return chatLockEnabledCache;
  } catch {
    chatLockEnabledCache = false;
    return false;
  }
}

function setPasswordInlineError(elementId: string, message: string | null): void {
  const el = document.getElementById(elementId);
  if (!el) return;
  if (!message) {
    el.textContent = '';
    el.classList.add('hidden');
  } else {
    el.textContent = message;
    el.classList.remove('hidden');
  }
}

export async function requireChatUnlock(): Promise<boolean> {
  if (appState.isChatUnlocked && appState.chatLockToken) return true;

  const isEnabled = chatLockEnabledCache !== null ? chatLockEnabledCache : await refreshChatLockStatus();
  if (!isEnabled) {
    appState.isChatUnlocked = true;
    return true;
  }

  return new Promise<boolean>((resolve) => {
    pendingUnlockResolve = resolve;
    const input = document.getElementById('chat-lock-pass-input') as HTMLInputElement | null;
    if (input) input.value = '';
    setPasswordInlineError('chat-lock-verify-error', null);
    document.getElementById('modal-chat-lock-verify')?.classList.remove('hidden');
    setTimeout(() => input?.focus(), 60);
  });
}

export async function submitChatUnlockVerify(): Promise<void> {
  if (!requireOnline()) return;
  const input = document.getElementById('chat-lock-pass-input') as HTMLInputElement | null;
  const password = input?.value ?? '';
  setPasswordInlineError('chat-lock-verify-error', null);
  if (!password) {
    setPasswordInlineError('chat-lock-verify-error', 'Please enter your Chat Lock password.');
    return;
  }

  try {
    const res = await apiFetch<{ verified: boolean; unlockToken?: string }>('/api/security-chatlock', {
      method: 'POST',
      body: JSON.stringify({ action: 'verify', password }),
    });
    if (res.verified) {
      appState.isChatUnlocked = true;
      appState.chatLockToken = res.unlockToken || 'unlocked';
      document.getElementById('modal-chat-lock-verify')?.classList.add('hidden');
      if (input) input.value = '';
      setPasswordInlineError('chat-lock-verify-error', null);
      showToast('Chats unlocked', 'success');
      pendingUnlockResolve?.(true);
      pendingUnlockResolve = null;
      return;
    }
    setPasswordInlineError('chat-lock-verify-error', 'Incorrect password. Please try again.');
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to verify Chat Lock password.';
    setPasswordInlineError('chat-lock-verify-error', msg);
  }
}

export function cancelChatUnlockVerify(): void {
  document.getElementById('modal-chat-lock-verify')?.classList.add('hidden');
  pendingUnlockResolve?.(false);
  pendingUnlockResolve = null;
}

export function challengePasscodeSecurity(): void {
  const input = document.getElementById('challenge-password-input') as HTMLInputElement | null;
  if (input) input.value = '';
  openBottomSheet('sheet-challenge-password');
}

export async function submitPasswordChallenge(): Promise<void> {
  if (!requireOnline()) return;
  const input = document.getElementById('challenge-password-input') as HTMLInputElement | null;
  const password = input?.value ?? '';
  const user = auth.currentUser;
  if (!user || !user.email || !password) {
    showToast('Please enter your account password.', 'warning');
    return;
  }

  try {
    const cred = EmailAuthProvider.credential(user.email, password);
    await reauthenticateWithCredential(user, cred);
    closeBottomSheet('sheet-challenge-password');
    if (input) input.value = '';
    await refreshChatLockStatus();
    const destructToggle = document.getElementById('secure-destruct') as HTMLInputElement | null;
    if (destructToggle) {
      destructToggle.checked = localStorage.getItem('syphra_secure_destruct') === 'true';
    }
    openBottomSheet('sheet-chat-secure');
  } catch {
    showToast('Account password verification failed.', 'error');
  }
}

export function openChatLockSetup(): void {
  closeBottomSheet('sheet-chat-secure');
  const p1 = document.getElementById('setup-chatlock-pass') as HTMLInputElement | null;
  const p2 = document.getElementById('setup-chatlock-conf') as HTMLInputElement | null;
  if (p1) p1.value = '';
  if (p2) p2.value = '';
  setPasswordInlineError('setup-chatlock-error', null);
  void refreshChatLockStatus();
  openBottomSheet('sheet-chat-lock-setup');
}

export async function submitNewChatLockPassword(): Promise<void> {
  if (!requireOnline()) return;
  const p1 = (document.getElementById('setup-chatlock-pass') as HTMLInputElement | null)?.value ?? '';
  const p2 = (document.getElementById('setup-chatlock-conf') as HTMLInputElement | null)?.value ?? '';
  setPasswordInlineError('setup-chatlock-error', null);

  if (p1.length < 8) {
    setPasswordInlineError('setup-chatlock-error', 'Password must be at least 8 characters.');
    return;
  }
  if (p1 !== p2) {
    setPasswordInlineError('setup-chatlock-error', 'Passwords do not match.');
    return;
  }

  try {
    await apiFetch('/api/security-chatlock', {
      method: 'POST',
      body: JSON.stringify({ action: 'set', password: p1 }),
    });
    chatLockEnabledCache = true;
    appState.isChatUnlocked = true;
    setPasswordInlineError('setup-chatlock-error', null);
    closeBottomSheet('sheet-chat-lock-setup');
    showToast('Chat Lock password enabled securely!', 'success');
  } catch (err) {
    setPasswordInlineError(
      'setup-chatlock-error',
      err instanceof Error ? err.message : 'Unable to save Chat Lock password.',
    );
  }
}

export async function disableChatLock(): Promise<void> {
  const confirmed = await openConfirmSheet({
    title: 'Disable Chat Lock?',
    message: 'Your chats will no longer require a separate password when opening the Chats tab.',
    confirmLabel: 'Disable Lock',
    danger: true,
  });
  if (!confirmed || !requireOnline()) return;

  try {
    await apiFetch('/api/security-chatlock', {
      method: 'POST',
      body: JSON.stringify({ action: 'disable' }),
    });
    chatLockEnabledCache = false;
    appState.isChatUnlocked = true;
    appState.chatLockToken = null;
    closeBottomSheet('sheet-chat-lock-setup');
    showToast('Chat Lock disabled.', 'info');
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Failed to disable Chat Lock.', 'error');
  }
}

export function openPrivacySecurityModal(): void {
  closeBottomSheet('sheet-chat-secure');
  const ids = ['ps-current-pass', 'ps-new-pass', 'ps-conf-pass'];
  ids.forEach((id) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.value = '';
  });
  setPasswordInlineError('ps-pass-error', null);
  openBottomSheet('sheet-privacy-security');
}

export async function updatePasswordAction(): Promise<void> {
  if (!requireOnline()) return;
  const cur = (document.getElementById('ps-current-pass') as HTMLInputElement | null)?.value ?? '';
  const next = (document.getElementById('ps-new-pass') as HTMLInputElement | null)?.value ?? '';
  const conf = (document.getElementById('ps-conf-pass') as HTMLInputElement | null)?.value ?? '';
  setPasswordInlineError('ps-pass-error', null);

  if (!cur) {
    setPasswordInlineError('ps-pass-error', 'Please enter your current password.');
    return;
  }
  if (next.length < 6) {
    setPasswordInlineError('ps-pass-error', 'Password must be at least 6 characters.');
    return;
  }
  if (next !== conf) {
    setPasswordInlineError('ps-pass-error', 'Passwords do not match.');
    return;
  }

  const user = auth.currentUser;
  if (!user || !user.email) return;

  await runLockedAction('security:password', async () => {
    try {
      const cred = EmailAuthProvider.credential(user.email!, cur);
      await reauthenticateWithCredential(user, cred);
      await updatePassword(user, next);
      setPasswordInlineError('ps-pass-error', null);
      closeBottomSheet('sheet-privacy-security');
      showToast('Account password updated!', 'success');
    } catch {
      setPasswordInlineError('ps-pass-error', 'Current password is incorrect. Please try again.');
    }
  });
}

export function saveSecureSettings(): void {
  const destruct = (document.getElementById('secure-destruct') as HTMLInputElement | null)?.checked ?? false;
  localStorage.setItem('syphra_secure_destruct', destruct ? 'true' : 'false');
  closeBottomSheet('sheet-chat-secure');
  showToast(destruct ? '24h self-destruct messages enabled.' : 'Security settings saved.', 'success');
}

export async function toggleOnlineStatusVisibility(): Promise<void> {
  if (!requireOnline()) {
    const checkbox = document.getElementById('toggle-online-status') as HTMLInputElement | null;
    if (checkbox) checkbox.checked = localStorage.getItem('statusInvisible') !== 'true';
    return;
  }
  const checkbox = document.getElementById('toggle-online-status') as HTMLInputElement | null;
  const uid = appState.myData?.uid;
  if (!checkbox || !uid) return;

  const invisible = !checkbox.checked;
  localStorage.setItem('statusInvisible', invisible ? 'true' : 'false');
  syncDrawerProfileCard();
  syncTelegramSettingsOverview();

  try {
    await set(ref(rtdb, `status/${uid}`), {
      state: invisible ? 'offline' : 'online',
      lastChanged: Date.now(),
    });
    showToast(invisible ? 'Online status hidden (Invisible)' : 'Online status visible', 'info');
  } catch {
    showToast('Unable to update status preference.', 'error');
  }
}

export async function open2FASetupModal(): Promise<void> {
  ['setup-2fa-current-pass', 'setup-2fa-new-pass', 'setup-2fa-conf-pass'].forEach((id) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.value = '';
  });
  let enabled = Boolean(appState.myData?.twoFactorEnabled || appState.myData?.two_factor_pass);
  try {
    const res = await apiFetch<{ enabled: boolean }>('/api/security-2fa', {
      method: 'POST',
      body: JSON.stringify({ action: 'status' }),
    });
    enabled = Boolean(res.enabled);
  } catch {
    // use local flag if backend unreachable
  }
  setPasswordInlineError('setup-2fa-error', null);
  document.getElementById('setup-2fa-disable-container')?.classList.toggle('hidden', !enabled);
  openBottomSheet('sheet-2fa-setup');
}

export async function save2FASettings(): Promise<void> {
  if (!requireOnline()) return;
  const curPass = (document.getElementById('setup-2fa-current-pass') as HTMLInputElement | null)?.value ?? '';
  const code = (document.getElementById('setup-2fa-new-pass') as HTMLInputElement | null)?.value ?? '';
  const conf = (document.getElementById('setup-2fa-conf-pass') as HTMLInputElement | null)?.value ?? '';
  setPasswordInlineError('setup-2fa-error', null);

  if (!curPass) {
    setPasswordInlineError('setup-2fa-error', 'Please enter your current password.');
    return;
  }
  if (code.length < 6) {
    setPasswordInlineError('setup-2fa-error', 'Passcode must be at least 6 characters.');
    return;
  }
  if (code !== conf) {
    setPasswordInlineError('setup-2fa-error', 'Passcodes do not match.');
    return;
  }

  const user = auth.currentUser;
  if (!user || !user.email) return;

  await runLockedAction('security:2fa-save', async () => {
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email!, curPass));
      await apiFetch('/api/security-2fa', {
        method: 'POST',
        body: JSON.stringify({ action: 'enable', passcode: code }),
      });
      if (appState.myData) {
        appState.myData.twoFactorEnabled = true;
        appState.myData.two_factor_pass = null;
      }
      syncTelegramSettingsOverview();
      const twoFaEl = document.getElementById('privacy-sub-2fa-status');
      if (twoFaEl) twoFaEl.textContent = 'Enabled';
      setPasswordInlineError('setup-2fa-error', null);
      closeBottomSheet('sheet-2fa-setup');
      showToast('Two-Factor Authentication activated!', 'success');
    } catch (err) {
      setPasswordInlineError(
        'setup-2fa-error',
        err instanceof Error ? err.message : 'Failed to activate 2FA.',
      );
    }
  });
}

export async function disable2FA(): Promise<void> {
  if (!requireOnline()) return;
  try {
    await apiFetch('/api/security-2fa', {
      method: 'POST',
      body: JSON.stringify({ action: 'disable' }),
    });
    if (appState.myData) {
      appState.myData.twoFactorEnabled = false;
      appState.myData.two_factor_pass = null;
    }
    syncTelegramSettingsOverview();
    const twoFaEl = document.getElementById('privacy-sub-2fa-status');
    if (twoFaEl) twoFaEl.textContent = 'Off';
    closeBottomSheet('sheet-2fa-setup');
    showToast('2FA disabled.', 'info');
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Failed to disable 2FA.', 'error');
  }
}

let pending2FAResolve: ((ok: boolean) => void) | null = null;

export async function verify2FAIfRequired(profile: UserProfile): Promise<boolean> {
  // Check server 2FA or legacy RTDB two_factor_pass (which migrates lazily on verify)
  let serverEnabled = Boolean(profile.twoFactorEnabled);
  try {
    const res = await apiFetch<{ enabled: boolean }>('/api/security-2fa', {
      method: 'POST',
      body: JSON.stringify({ action: 'status' }),
    });
    serverEnabled = Boolean(res.enabled);
  } catch {
    // fallback to profile state
  }

  const hasLegacy = Boolean(profile.two_factor_pass);
  if (!serverEnabled && !hasLegacy) return true;

  document.getElementById('screen-loading')?.classList.add('hidden');
  document.getElementById('screen-welcome')?.classList.add('hidden');
  document.getElementById('screen-auth')?.classList.add('hidden');
  const input = document.getElementById('2fa-verify-input') as HTMLInputElement | null;
  if (input) input.value = '';
  document.getElementById('modal-2fa-verify')?.classList.remove('hidden');

  return new Promise<boolean>((resolve) => {
    pending2FAResolve = resolve;
  });
}

export async function submit2FAVerification(): Promise<void> {
  const input = document.getElementById('2fa-verify-input') as HTMLInputElement | null;
  const code = input?.value.trim() ?? '';
  if (!code) {
    showToast('Enter your 2FA passcode.', 'warning');
    return;
  }

  try {
    const res = await apiFetch<{ verified: boolean }>('/api/security-2fa', {
      method: 'POST',
      body: JSON.stringify({ action: 'verify', passcode: code }),
    });
    if (res.verified) {
      document.getElementById('modal-2fa-verify')?.classList.add('hidden');
      pending2FAResolve?.(true);
      pending2FAResolve = null;
      return;
    }
    showToast('Incorrect 2FA passcode.', 'error');
  } catch {
    // Legacy client fallback ONLY if server is unconfigured and legacy field exists
    if (appState.myData?.two_factor_pass && code === String(appState.myData.two_factor_pass)) {
      document.getElementById('modal-2fa-verify')?.classList.add('hidden');
      pending2FAResolve?.(true);
      pending2FAResolve = null;
      return;
    }
    showToast('Incorrect 2FA passcode.', 'error');
  }
}

export async function logoutFrom2FA(): Promise<void> {
  pending2FAResolve?.(false);
  pending2FAResolve = null;
  await signOut(auth);
  window.location.reload();
}

function syncSecurityCenterStatusPills(): void {
  const chatLockPill = document.getElementById('security-chatlock-pill');
  if (chatLockPill) {
    const enabled = Boolean(chatLockEnabledCache);
    chatLockPill.textContent = enabled ? 'On' : 'Off';
    chatLockPill.className = enabled
      ? 'px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold'
      : 'px-2.5 py-1 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] text-[11px] font-bold';
  }
  const twoFaPill = document.getElementById('security-2fa-pill');
  if (twoFaPill) {
    const enabled = Boolean(appState.myData?.twoFactorEnabled || appState.myData?.two_factor_pass);
    twoFaPill.textContent = enabled ? 'Enabled' : 'Off';
    twoFaPill.className = enabled
      ? 'px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold'
      : 'px-2.5 py-1 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] text-[11px] font-bold';
  }
}

export async function openSecurityCenter(): Promise<void> {
  document.getElementById('screen-security-center')?.classList.remove('hidden');
  const scrollWrap = document.getElementById('security-center-scroll');
  if (scrollWrap) scrollWrap.scrollTop = 0;
  syncSecurityCenterStatusPills();
  await Promise.all([loadActiveSessions(), loadSecurityEvents(), loadBlockedUsersList()]);
  syncSecurityCenterStatusPills();
}

function resolveSessionIconClass(label: string, platform?: string): string {
  const txt = `${label} ${platform || ''}`.toLowerCase();
  if (/iphone|android|phone|mobile|samsung|oppo|vivo|realme|xiaomi|redmi|poco|oneplus|pixel|infinix|tecno/.test(txt)) {
    return 'fas fa-mobile-alt';
  }
  if (/ipad|tablet/.test(txt)) {
    return 'fas fa-tablet-alt';
  }
  return 'fas fa-desktop';
}

async function loadActiveSessions(): Promise<void> {
  const container = document.getElementById('security-sessions-list');
  const countEl = document.getElementById('security-sessions-count');
  const uid = appState.myData?.uid;
  if (!container || !uid) return;
  const realDevice = await detectRealDeviceInfo();
  container.innerHTML = `<p class="text-[var(--sy-text-muted)] text-xs px-4 py-3">Loading active sessions...</p>`;

  try {
    const res = await apiFetch<{ sessions: UserSessionRecord[] }>('/api/security-session', {
      method: 'POST',
      body: JSON.stringify({ action: 'list' }),
    });
    renderSessionsList(container, res.sessions || [], realDevice, countEl);
  } catch {
    try {
      const q = query(
        collection(firestore, 'user_sessions'),
        where('uid', '==', uid),
        orderBy('lastActiveAt', 'desc'),
        limit(12),
      );
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => d.data() as UserSessionRecord);
      renderSessionsList(container, list, realDevice, countEl);
    } catch {
      renderSessionsList(container, [], realDevice, countEl);
    }
  }
}

function renderSessionsList(
  container: HTMLElement,
  sessions: UserSessionRecord[],
  realDevice: { label: string; platform: string; browser: string },
  countEl?: HTMLElement | null,
): void {
  const currentId = getOrCreateSessionId();
  const active = sessions.filter((s) => !s.revoked);
  const totalCount = Math.max(1, active.length);
  if (countEl) {
    countEl.textContent = `${totalCount} ${totalCount === 1 ? 'device' : 'devices'} logged in`;
  }

  if (active.length === 0) {
    const icon = resolveSessionIconClass(realDevice.label, realDevice.platform);
    container.innerHTML = `
      <div class="px-4 py-3.5 bg-emerald-500/[0.06] flex items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-10 h-10 rounded-xl bg-[var(--sy-surface)] text-blue-600 flex items-center justify-center shrink-0">
            <i class="${icon} text-lg"></i>
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <p class="font-extrabold text-[13px] truncate">${escapeHtml(realDevice.label)}</p>
              <span class="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0">This Device</span>
            </div>
            <p class="text-[11px] text-[var(--sy-text-muted)] font-medium truncate mt-0.5">${escapeHtml(realDevice.platform)} • Active now</p>
          </div>
        </div>
        <span class="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0 mr-1"></span>
      </div>`;
    return;
  }

  container.innerHTML = active
    .map((s) => {
      const isCurrent = s.sessionId === currentId;
      const displayLabel = isCurrent ? realDevice.label : s.deviceLabel || realDevice.label;
      const subText = isCurrent
        ? `${realDevice.platform} • Active now`
        : `${s.platform || 'Web'} • ${getRelativeTimeString(s.lastActiveAt)}`;
      const icon = resolveSessionIconClass(displayLabel, s.platform || realDevice.platform);
      if (isCurrent) {
        return `
          <div class="px-4 py-3.5 bg-emerald-500/[0.06] flex items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-10 h-10 rounded-xl bg-[var(--sy-surface)] text-blue-600 flex items-center justify-center shrink-0">
                <i class="${icon} text-lg"></i>
              </div>
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <p class="font-extrabold text-[13px] truncate">${escapeHtml(displayLabel)}</p>
                  <span class="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold shrink-0">This Device</span>
                </div>
                <p class="text-[11px] text-[var(--sy-text-muted)] font-medium truncate mt-0.5">${escapeHtml(subText)}</p>
              </div>
            </div>
            <span class="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0 mr-1"></span>
          </div>`;
      }
      return `
        <div class="px-4 py-3.5 flex items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-10 h-10 rounded-xl bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] flex items-center justify-center shrink-0">
              <i class="${icon} text-lg"></i>
            </div>
            <div class="min-w-0">
              <p class="font-extrabold text-[13px] truncate">${escapeHtml(displayLabel)}</p>
              <p class="text-[11px] text-[var(--sy-text-muted)] font-medium truncate mt-0.5">${escapeHtml(subText)}</p>
            </div>
          </div>
          <button type="button" onclick="revokeSingleSession('${escapeHtml(s.sessionId)}')" class="px-3 py-1.5 rounded-full border border-[var(--sy-border)] text-rose-500 text-[11px] font-bold hover:bg-rose-500/10 shrink-0 transition">Sign out</button>
        </div>`;
    })
    .join('');
}

export async function revokeSingleSession(sessionId: string): Promise<void> {
  if (!sessionId) return;
  const confirmed = await openConfirmSheet({
    title: 'Sign Out This Device?',
    message: 'This session will be signed out remotely.',
    confirmLabel: 'Sign out',
    danger: true,
  });
  if (!confirmed || !requireOnline()) return;

  try {
    await apiFetch('/api/security-session', {
      method: 'POST',
      body: JSON.stringify({
        action: 'revoke',
        sessionId,
      }),
    });
    showToast('Device signed out', 'success');
    await loadActiveSessions();
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Unable to sign out remote device.', 'error');
  }
}

export async function revokeOtherSessions(): Promise<void> {
  const confirmed = await openConfirmSheet({
    title: 'Logout Other Sessions?',
    message: 'This revokes refresh tokens across all other signed-in devices.',
    confirmLabel: 'Logout Others',
    danger: true,
  });
  if (!confirmed || !requireOnline()) return;

  try {
    await apiFetch('/api/security-session', {
      method: 'POST',
      body: JSON.stringify({
        action: 'revokeOthers',
        sessionId: getOrCreateSessionId(),
      }),
    });
    showToast('All other sessions revoked!', 'success');
    await loadActiveSessions();
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Unable to revoke remote sessions.', 'error');
  }
}

async function loadSecurityEvents(): Promise<void> {
  const container = document.getElementById('security-events-list');
  const uid = appState.myData?.uid;
  if (!container || !uid) return;

  try {
    const q = query(
      collection(firestore, 'security_events'),
      where('uid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(10),
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      container.innerHTML = `<p class="text-[var(--sy-text-muted)] px-4 py-3.5">No recent security events.</p>`;
      return;
    }
    container.innerHTML = snap.docs
      .map((d) => {
        const ev = d.data() as SecurityEventRecord;
        return `
          <div class="px-4 py-3 flex items-center justify-between gap-2">
            <span class="font-semibold truncate">${escapeHtml(ev.summary)}</span>
            <span class="text-[10px] text-[var(--sy-text-muted)] shrink-0">${escapeHtml(getRelativeTimeString(ev.createdAt))}</span>
          </div>`;
      })
      .join('');
  } catch {
    container.innerHTML = `<p class="text-[var(--sy-text-muted)] px-4 py-3.5">Security event log ready once connected.</p>`;
  }
}

async function loadBlockedUsersList(): Promise<void> {
  const container = document.getElementById('security-blocked-users-list');
  const uid = appState.myData?.uid;
  if (!container || !uid) return;

  try {
    const snap = await get(ref(rtdb, `blocks/${uid}`));
    if (!snap.exists()) {
      container.innerHTML = `<p class="text-[var(--sy-text-muted)] px-4 py-3.5">No blocked users.</p>`;
      return;
    }
    const blockedUids = Object.keys(snap.val() || {});
    const profiles = await Promise.all(
      blockedUids.map(async (bUid) => {
        const uSnap = await get(ref(rtdb, `users/${bUid}`));
        return { uid: bUid, profile: (uSnap.exists() ? (uSnap.val() as UserProfile) : null) };
      }),
    );

    container.innerHTML = profiles
      .map(({ uid: targetUid, profile }) => {
        const name = (profile?.name || '').trim();
        if (!name || ['syphra user', 'user', 'none', 'null', 'undefined'].includes(name.toLowerCase())) return '';
        const avatar = sanitizeUrl(profile?.pfp, buildAvatarFallback(name));
        return `
          <div class="px-4 py-3 flex items-center justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              <img src="${escapeHtml(avatar)}" alt="" class="w-8 h-8 rounded-full object-cover">
              <span class="font-bold truncate">${escapeHtml(name)}</span>
            </div>
            <button type="button" data-unblock-uid="${escapeHtml(targetUid)}" class="px-3 py-1 rounded-lg bg-blue-600/15 text-blue-500 text-[10px] font-bold">Unblock</button>
          </div>`;
      })
      .filter(Boolean)
      .join('');

    container.querySelectorAll<HTMLButtonElement>('[data-unblock-uid]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!requireOnline()) return;
        const targetUid = btn.dataset.unblockUid;
        if (!targetUid) return;
        await remove(ref(rtdb, `blocks/${uid}/${targetUid}`));
        showToast('User unblocked', 'info');
        await loadBlockedUsersList();
      });
    });
  } catch {
    container.innerHTML = `<p class="text-[var(--sy-text-muted)]">Unable to load blocked users.</p>`;
  }
}
