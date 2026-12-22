import { EmailAuthProvider, reauthenticateWithCredential, signOut, updatePassword } from 'firebase/auth';
import { get, ref, remove, set, update } from 'firebase/database';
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
import { createManagedAbortController, requireOnline, runLockedAction } from '../utils/network';
import {
  buildAvatarFallback,
  escapeHtml,
  formatFriendlyError,
  getRelativeTimeString,
  sanitizeUrl,
} from '../utils/sanitize';

const CLIENT_PBKDF2_ITERATIONS = 100_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hashSecretClient(secret: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Secure hashing is not supported on this device.');
  }
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const enc = new TextEncoder().encode(secret);
  const keyMaterial = await subtle.importKey('raw', enc, 'PBKDF2', false, ['deriveBits']);
  const derived = await subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations: CLIENT_PBKDF2_ITERATIONS, hash: 'SHA-256' },
    keyMaterial,
    256,
  );
  return `pbkdf2$${CLIENT_PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(derived))}`;
}

async function verifySecretClient(secret: string, stored: string): Promise<boolean> {
  const parts = String(stored || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Math.max(10_000, Number(parts[1]) || CLIENT_PBKDF2_ITERATIONS);
  const saltHex = parts[2];
  const expectedHex = parts[3];
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || !saltHex || !expectedHex) return false;
  const salt = hexToBytes(saltHex);
  const enc = new TextEncoder().encode(secret);
  const keyMaterial = await subtle.importKey('raw', enc, 'PBKDF2', false, ['deriveBits']);
  const derived = await subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
    keyMaterial,
    256,
  );
  return timingSafeEqualHex(bytesToHex(new Uint8Array(derived)), expectedHex);
}

function isServerUnavailableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: number; code?: string; message?: string };
  const status = Number(e.status || 0);
  const code = String(e.code || '').toUpperCase();
  const msg = String(e.message || '').toLowerCase();
  return (
    status === 502 ||
    status === 503 ||
    status === 504 ||
    status === 0 ||
    code === 'SERVER_UNAVAILABLE' ||
    code === 'ADMIN_UNAVAILABLE' ||
    msg.includes('server problem') ||
    msg.includes('unavailable') ||
    msg.includes('failed to fetch') ||
    msg.includes('502') ||
    msg.includes('503')
  );
}

function isPermissionDeniedError(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  const combined = `${String(e?.code || '')} ${String(e?.message || '')}`.toLowerCase();
  return (
    combined.includes('permission_denied') ||
    combined.includes('permission-denied') ||
    combined.includes('permission denied')
  );
}

async function readUserSecurityNode(uid: string): Promise<Record<string, unknown>> {
  if (!rtdb || !uid) return {};
  try {
    const snap = await get(ref(rtdb, `user_security/${uid}`));
    return snap.exists() && snap.val() && typeof snap.val() === 'object'
      ? (snap.val() as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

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
  const m = rawModel.trim().replace(/\s+/g, ' ');
  if (!m) return '';
  if (/^(samsung|galaxy|oppo|vivo|realme|xiaomi|redmi|poco|oneplus|google|pixel|motorola|moto|iphone|ipad|honor|huawei|infinix|tecno|itel|nokia|sony|asus|nothing|lenovo|lg|zte|meizu|iqoo|sharp|htc)/i.test(m)) {
    return m;
  }
  if (/^(SM-|GT-|SCH-|SC-|SHV-)/i.test(m)) return `Samsung ${m}`;
  if (/^(CPH|P[A-Z]{2}M|PG[A-Z]{2}|PF[A-Z]{2}|PH[A-Z]{2})/i.test(m)) return `OPPO ${m}`;
  if (/^(RMX|RMP)/i.test(m)) return `Realme ${m}`;
  if (/^(V2\d{3}|V1\d{3}|PD\d{4}|I2\d{3})/i.test(m)) return `vivo ${m}`;
  if (/^(M2\d|M1\d|21\d{2}|22\d{2}|23\d{2}|24\d{2}|25\d{2})/i.test(m)) return `Xiaomi / Redmi ${m}`;
  if (/^(IN2\d|LE2\d|NE2\d|BE2\d|KB2\d|GM19|HD19|DN2\d|IV2\d)/i.test(m)) return `OnePlus ${m}`;
  if (/^(XT\d{4}|moto)/i.test(m)) return `Motorola ${m}`;
  if (/^(X6\d{2}|X7\d{2}|X5\d{2})/i.test(m)) return `Infinix ${m}`;
  if (/^(KG|KI|KJ|LH|CK|CH|CL|LI)\d/i.test(m)) return `TECNO ${m}`;
  if (/^(A063|A065|A142|A015)/i.test(m)) return `Nothing Phone (${m})`;
  if (/^(L\d{4}|A\d{4}|S\d{3})/i.test(m) && m.length >= 5) return `itel ${m}`;
  if (/^(XQ-|SO-|SOV)/i.test(m)) return `Sony Xperia ${m}`;
  if (/^(ASUS_|AI2\d)/i.test(m)) return `ASUS ${m}`;
  if (/^(TA-\d{4})/i.test(m)) return `Nokia ${m}`;
  return m;
}

function isRunningInsideAppShell(ua: string): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
    Android?: unknown;
    AndroidInterface?: unknown;
    SyphraApp?: unknown;
    ReactNativeWebView?: unknown;
    webkit?: { messageHandlers?: Record<string, unknown> };
  };
  if (win.Capacitor?.isNativePlatform?.()) return true;
  if (win.Android || win.AndroidInterface || win.SyphraApp || win.ReactNativeWebView) return true;
  if (/;\s*wv\)|Version\/\d+\.\d+.*Chrome\/|SyphraApp|WebView/i.test(ua)) return true;
  if (typeof document !== 'undefined' && /^android-app:\/\//i.test(document.referrer || '')) return true;
  try {
    if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
    if ((navigator as unknown as { standalone?: boolean }).standalone === true) return true;
  } catch {
    // ignore
  }
  return false;
}

function detectBrowserName(ua: string): string {
  if (isRunningInsideAppShell(ua)) return 'Syphra App';
  if (/EdgA?\/|EdgiOS/i.test(ua)) return 'Edge';
  if (/OPR\/|Opera/i.test(ua)) return 'Opera';
  if (/SamsungBrowser/i.test(ua)) return 'Samsung Internet';
  if (/Firefox|FxiOS/i.test(ua)) return 'Firefox';
  if (/Brave/i.test(ua)) return 'Brave';
  if (/CriOS|Chrome/i.test(ua)) return 'Chrome';
  if (/Safari/i.test(ua)) return 'Safari';
  return 'Browser';
}

function isGenericDeviceLabel(label: string): boolean {
  const clean = (label || '').trim().toLowerCase();
  if (!clean) return true;
  return /^(android(\s*\d+)?\s*(phone)?|linux\s*pc|browser|mobile|unknown)(\s*•.*)?$/.test(clean);
}

function extractAndroidModelFromUA(ua: string): string {
  const androidMatch = ua.match(/Android\s*[\d.]+;\s*(?:[a-z]{2}[-_][A-Z]{2};\s*)?([^;)]+?)\s*(?:Build\/|\)|;)/i);
  if (!androidMatch) return '';
  const rawModel = (androidMatch[1] || '').trim();
  if (!rawModel || rawModel === 'K' || /^wv$/i.test(rawModel) || /^Linux$/i.test(rawModel) || /^Android/i.test(rawModel)) {
    return '';
  }
  return formatModelWithBrand(rawModel);
}

async function readNativeBridgeDeviceModel(): Promise<string> {
  if (typeof window === 'undefined') return '';
  const win = window as unknown as {
    Android?: { getDeviceModel?: () => string; getDeviceName?: () => string; getModel?: () => string };
    AndroidInterface?: { getDeviceModel?: () => string; getDeviceName?: () => string };
    SyphraApp?: { getDeviceModel?: () => string; getDeviceName?: () => string };
    Capacitor?: { Plugins?: { Device?: { getInfo?: () => Promise<{ manufacturer?: string; model?: string; name?: string }> } } };
  };
  try {
    const syncModel =
      win.Android?.getDeviceModel?.() ||
      win.Android?.getDeviceName?.() ||
      win.Android?.getModel?.() ||
      win.AndroidInterface?.getDeviceModel?.() ||
      win.AndroidInterface?.getDeviceName?.() ||
      win.SyphraApp?.getDeviceModel?.() ||
      win.SyphraApp?.getDeviceName?.() ||
      '';
    if (syncModel && String(syncModel).trim()) {
      return formatModelWithBrand(String(syncModel));
    }
  } catch {
    // ignore native bridge error
  }
  try {
    const info = await win.Capacitor?.Plugins?.Device?.getInfo?.();
    if (info) {
      const m = (info.name || info.model || '').trim();
      const brand = (info.manufacturer || '').trim();
      if (m) {
        const combined = brand && !m.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${m}` : m;
        return formatModelWithBrand(combined);
      }
    }
  } catch {
    // ignore capacitor error
  }
  return '';
}

function buildDeviceLabel(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const browser = detectBrowserName(ua);

  try {
    const cached = typeof localStorage !== 'undefined' ? localStorage.getItem(DEVICE_MODEL_CACHE_KEY) : '';
    if (cached && !isGenericDeviceLabel(cached)) {
      const modelPart = cached.split('•')[0].trim();
      if (modelPart) return `${modelPart} • ${browser}`;
    }
  } catch {
    // ignore
  }

  const uaModel = extractAndroidModelFromUA(ua);
  if (uaModel) return `${uaModel} • ${browser}`;

  const androidMatch = ua.match(/Android\s*([\d.]+)?/i);
  if (androidMatch) {
    const androidVer = androidMatch[1] ? `Android ${androidMatch[1]}` : 'Android Phone';
    return `${androidVer} • ${browser}`;
  }
  if (/iPhone/i.test(ua)) {
    const iosVer = ua.match(/OS\s+(\d+[_\d]*)/i)?.[1]?.replace(/_/g, '.');
    return `iPhone${iosVer ? ` (iOS ${iosVer})` : ''} • ${browser}`;
  }
  if (/iPad/i.test(ua)) return `iPad • ${browser}`;
  if (/Windows NT/i.test(ua)) return `Windows PC • ${browser}`;
  if (/Mac OS X|Macintosh/i.test(ua)) return `Mac • ${browser}`;
  if (/CrOS/i.test(ua)) return `Chromebook • ${browser}`;
  if (/Linux/i.test(ua)) return `Linux PC • ${browser}`;
  return browser;
}

async function detectRealDeviceInfo(): Promise<{ label: string; platform: string; browser: string }> {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isApp = isRunningInsideAppShell(ua);
  const browser = detectBrowserName(ua);
  let platform = isApp ? 'Android App' : typeof navigator !== 'undefined' ? navigator.platform || 'Web' : 'Web';
  let label = buildDeviceLabel();
  let resolvedRealModel = extractAndroidModelFromUA(ua);

  const nativeModel = await readNativeBridgeDeviceModel();
  if (nativeModel) {
    resolvedRealModel = nativeModel;
    label = `${nativeModel} • ${browser}`;
  }

  const uaData =
    typeof navigator !== 'undefined'
      ? (navigator as unknown as { userAgentData?: NavigatorUAData }).userAgentData
      : undefined;

  if (uaData?.getHighEntropyValues) {
    try {
      const hints = await uaData.getHighEntropyValues(['model', 'platform', 'platformVersion', 'mobile']);
      if (hints.platform) {
        const ver = hints.platformVersion ? ` ${hints.platformVersion.split('.')[0]}` : '';
        platform = isApp && /Android/i.test(hints.platform) ? `Android${ver} App` : `${hints.platform}${ver}`;
      }
      if (!resolvedRealModel && hints.model && hints.model.trim() && hints.model.trim() !== 'K') {
        resolvedRealModel = formatModelWithBrand(hints.model);
        label = `${resolvedRealModel} • ${browser}`;
      } else if (!resolvedRealModel && hints.platform && /Android/i.test(hints.platform)) {
        const ver = hints.platformVersion ? ` ${hints.platformVersion.split('.')[0]}` : '';
        label = `Android${ver} Phone • ${browser}`;
      } else if (!resolvedRealModel && hints.platform) {
        label = `${hints.platform} • ${browser}`;
      }
    } catch {
      // keep UA-parsed label
    }
  }

  if (resolvedRealModel && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(DEVICE_MODEL_CACHE_KEY, `${resolvedRealModel} • ${browser}`);
    } catch {
      // ignore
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
  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  const { controller, cleanup } = createManagedAbortController(2_500);
  try {
    const res = await apiFetch<{ enabled: boolean; configured?: boolean }>('/api/security-chatlock', {
      method: 'POST',
      body: JSON.stringify({ action: 'status' }),
      signal: controller.signal,
    });
    chatLockEnabledCache = Boolean(res.enabled);
  } catch {
    if (uid) {
      const sec = await readUserSecurityNode(uid);
      chatLockEnabledCache = Boolean(sec.chatLockEnabled && sec.chatLockHash);
    } else {
      chatLockEnabledCache = false;
    }
  } finally {
    cleanup();
  }
  const disableBtn = document.getElementById('btn-disable-chatlock');
  if (disableBtn) disableBtn.classList.toggle('hidden', !chatLockEnabledCache);
  syncSecurityCenterStatusPills();
  return chatLockEnabledCache;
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

  let isEnabled = false;
  try {
    isEnabled = chatLockEnabledCache !== null ? chatLockEnabledCache : await refreshChatLockStatus();
  } catch {
    isEnabled = false;
  }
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

  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  const markUnlocked = (token: string) => {
    appState.isChatUnlocked = true;
    appState.chatLockToken = token;
    document.getElementById('modal-chat-lock-verify')?.classList.add('hidden');
    if (input) input.value = '';
    setPasswordInlineError('chat-lock-verify-error', null);
    showToast('Chats unlocked', 'success');
    pendingUnlockResolve?.(true);
    pendingUnlockResolve = null;
  };

  try {
    const res = await apiFetch<{ verified: boolean; unlockToken?: string }>('/api/security-chatlock', {
      method: 'POST',
      body: JSON.stringify({ action: 'verify', password }),
    });
    if (res.verified) {
      markUnlocked(res.unlockToken || 'unlocked');
      return;
    }
    setPasswordInlineError('chat-lock-verify-error', 'Incorrect password. Please try again.');
  } catch (err) {
    if (uid && isServerUnavailableError(err)) {
      const sec = await readUserSecurityNode(uid);
      const hash = typeof sec.chatLockHash === 'string' ? sec.chatLockHash : '';
      if (!hash) {
        markUnlocked('unlocked');
        return;
      }
      const ok = await verifySecretClient(password, hash);
      if (ok) {
        markUnlocked(`local_${Date.now().toString(36)}`);
        return;
      }
      setPasswordInlineError('chat-lock-verify-error', 'Incorrect password. Please try again.');
      return;
    }
    const msg = formatFriendlyError(err, 'Unable to verify Chat Lock password.');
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
  document.getElementById('screen-settings-chatlock')?.classList.remove('hidden');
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

  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  const markSaved = () => {
    chatLockEnabledCache = true;
    appState.isChatUnlocked = true;
    const disableBtn = document.getElementById('btn-disable-chatlock');
    if (disableBtn) disableBtn.classList.remove('hidden');
    syncSecurityCenterStatusPills();
    setPasswordInlineError('setup-chatlock-error', null);
    document.getElementById('screen-settings-chatlock')?.classList.add('hidden');
    showToast('Chat Lock password enabled securely!', 'success');
  };

  try {
    await apiFetch('/api/security-chatlock', {
      method: 'POST',
      body: JSON.stringify({ action: 'set', password: p1 }),
    });
    markSaved();
  } catch (err) {
    if (uid && isServerUnavailableError(err)) {
      try {
        const chatLockHash = await hashSecretClient(p1);
        await update(ref(rtdb, `user_security/${uid}`), {
          chatLockEnabled: true,
          chatLockHash,
          chatLockUpdatedAt: Date.now(),
        });
        markSaved();
        return;
      } catch (fbErr) {
        setPasswordInlineError(
          'setup-chatlock-error',
          isPermissionDeniedError(fbErr)
            ? 'Security rules need to be published in Firebase to save Chat Lock.'
            : formatFriendlyError(fbErr, 'Unable to save Chat Lock password.'),
        );
        return;
      }
    }
    setPasswordInlineError(
      'setup-chatlock-error',
      formatFriendlyError(err, 'Unable to save Chat Lock password.'),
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

  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  const markDisabled = () => {
    chatLockEnabledCache = false;
    appState.isChatUnlocked = true;
    appState.chatLockToken = null;
    const disableBtn = document.getElementById('btn-disable-chatlock');
    if (disableBtn) disableBtn.classList.add('hidden');
    syncSecurityCenterStatusPills();
    document.getElementById('screen-settings-chatlock')?.classList.add('hidden');
    showToast('Chat Lock disabled.', 'info');
  };

  try {
    await apiFetch('/api/security-chatlock', {
      method: 'POST',
      body: JSON.stringify({ action: 'disable' }),
    });
    markDisabled();
  } catch (err) {
    if (uid && isServerUnavailableError(err)) {
      try {
        await update(ref(rtdb, `user_security/${uid}`), {
          chatLockEnabled: false,
          chatLockHash: null,
          chatLockUpdatedAt: Date.now(),
        });
        markDisabled();
        return;
      } catch (fbErr) {
        showToast(
          isPermissionDeniedError(fbErr)
            ? 'Security rules need to be published in Firebase to update Chat Lock.'
            : formatFriendlyError(fbErr, 'Failed to disable Chat Lock.'),
          'error',
        );
        return;
      }
    }
    showToast(formatFriendlyError(err, 'Failed to disable Chat Lock.'), 'error');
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
  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  const initialEnabled = Boolean(appState.myData?.twoFactorEnabled || appState.myData?.two_factor_pass);

  // Open the full-screen 2FA sub-page immediately (0ms) so tapping in Settings never hangs
  setPasswordInlineError('setup-2fa-error', null);
  document.getElementById('setup-2fa-disable-container')?.classList.toggle('hidden', !initialEnabled);
  document.getElementById('screen-settings-2fa')?.classList.remove('hidden');

  // Refresh live 2FA status in the background with a short timeout + RTDB fallback
  void (async () => {
    let enabled = initialEnabled;
    const { controller, cleanup } = createManagedAbortController(3_000);
    try {
      const res = await apiFetch<{ enabled: boolean }>('/api/security-2fa', {
        method: 'POST',
        body: JSON.stringify({ action: 'status' }),
        signal: controller.signal,
      });
      enabled = Boolean(res.enabled);
    } catch {
      if (uid) {
        const sec = await readUserSecurityNode(uid);
        if (typeof sec.twoFactorEnabled === 'boolean') {
          enabled = sec.twoFactorEnabled || Boolean(appState.myData?.two_factor_pass);
        }
      }
    } finally {
      cleanup();
    }
    document.getElementById('setup-2fa-disable-container')?.classList.toggle('hidden', !enabled);
  })();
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
  if (!user) {
    setPasswordInlineError('setup-2fa-error', 'Please sign in again to update 2FA.');
    return;
  }

  const markEnabled = () => {
    if (appState.myData) {
      appState.myData.twoFactorEnabled = true;
      appState.myData.two_factor_pass = null;
    }
    syncTelegramSettingsOverview();
    syncSecurityCenterStatusPills();
    const twoFaEl = document.getElementById('privacy-sub-2fa-status');
    if (twoFaEl) twoFaEl.textContent = 'Enabled';
    setPasswordInlineError('setup-2fa-error', null);
    document.getElementById('screen-settings-2fa')?.classList.add('hidden');
    showToast('Two-Factor Authentication activated!', 'success');
  };

  await runLockedAction('security:2fa-save', async () => {
    if (user.email) {
      try {
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, curPass));
      } catch {
        setPasswordInlineError('setup-2fa-error', 'Current password is incorrect.');
        return;
      }
    }
    try {
      await apiFetch('/api/security-2fa', {
        method: 'POST',
        body: JSON.stringify({ action: 'enable', passcode: code }),
      });
      markEnabled();
    } catch (err) {
      if (isServerUnavailableError(err)) {
        try {
          const twoFactorHash = await hashSecretClient(code);
          await update(ref(rtdb, `user_security/${user.uid}`), {
            twoFactorEnabled: true,
            twoFactorHash,
            twoFactorUpdatedAt: Date.now(),
          });
          await update(ref(rtdb, `users/${user.uid}`), {
            twoFactorEnabled: true,
            two_factor_pass: null,
          }).catch(() => undefined);
          markEnabled();
          return;
        } catch (fbErr) {
          setPasswordInlineError(
            'setup-2fa-error',
            isPermissionDeniedError(fbErr)
              ? 'Security rules need to be published in Firebase (user_security) to enable 2FA.'
              : formatFriendlyError(fbErr, 'Failed to activate 2FA.'),
          );
          return;
        }
      }
      setPasswordInlineError('setup-2fa-error', formatFriendlyError(err, 'Failed to activate 2FA.'));
    }
  });
}

export async function disable2FA(): Promise<void> {
  if (!requireOnline()) return;
  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  const markDisabled = () => {
    if (appState.myData) {
      appState.myData.twoFactorEnabled = false;
      appState.myData.two_factor_pass = null;
    }
    syncTelegramSettingsOverview();
    syncSecurityCenterStatusPills();
    const twoFaEl = document.getElementById('privacy-sub-2fa-status');
    if (twoFaEl) twoFaEl.textContent = 'Off';
    document.getElementById('setup-2fa-disable-container')?.classList.add('hidden');
    document.getElementById('screen-settings-2fa')?.classList.add('hidden');
    showToast('2FA disabled.', 'info');
  };

  try {
    await apiFetch('/api/security-2fa', {
      method: 'POST',
      body: JSON.stringify({ action: 'disable' }),
    });
    markDisabled();
  } catch (err) {
    if (uid && isServerUnavailableError(err)) {
      try {
        await update(ref(rtdb, `user_security/${uid}`), {
          twoFactorEnabled: false,
          twoFactorHash: null,
          twoFactorUpdatedAt: Date.now(),
        }).catch(() => undefined);
        await update(ref(rtdb, `users/${uid}`), {
          twoFactorEnabled: false,
          two_factor_pass: null,
        });
        markDisabled();
        return;
      } catch (fbErr) {
        showToast(formatFriendlyError(fbErr, 'Failed to disable 2FA.'), 'error');
        return;
      }
    }
    showToast(formatFriendlyError(err, 'Failed to disable 2FA.'), 'error');
  }
}

let pending2FAResolve: ((ok: boolean) => void) | null = null;

export async function verify2FAIfRequired(profile: UserProfile): Promise<boolean> {
  let serverEnabled = Boolean(profile.twoFactorEnabled);
  try {
    const res = await apiFetch<{ enabled: boolean }>('/api/security-2fa', {
      method: 'POST',
      body: JSON.stringify({ action: 'status' }),
    });
    serverEnabled = Boolean(res.enabled);
  } catch (err) {
    if (profile.uid && isServerUnavailableError(err)) {
      const sec = await readUserSecurityNode(profile.uid);
      if (typeof sec.twoFactorEnabled === 'boolean') {
        serverEnabled = sec.twoFactorEnabled;
      }
    }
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

  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  const complete2FA = () => {
    document.getElementById('modal-2fa-verify')?.classList.add('hidden');
    pending2FAResolve?.(true);
    pending2FAResolve = null;
  };

  try {
    const res = await apiFetch<{ verified: boolean }>('/api/security-2fa', {
      method: 'POST',
      body: JSON.stringify({ action: 'verify', passcode: code }),
    });
    if (res.verified) {
      complete2FA();
      return;
    }
    showToast('Incorrect 2FA passcode.', 'error');
  } catch (err) {
    if (uid && isServerUnavailableError(err)) {
      const sec = await readUserSecurityNode(uid);
      const hash = typeof sec.twoFactorHash === 'string' ? sec.twoFactorHash : '';
      if (hash && (await verifySecretClient(code, hash))) {
        complete2FA();
        return;
      }
    }
    if (appState.myData?.two_factor_pass && code === String(appState.myData.two_factor_pass)) {
      complete2FA();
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
    showToast(formatFriendlyError(err, 'Unable to sign out remote device.'), 'error');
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
    showToast(formatFriendlyError(err, 'Unable to revoke remote sessions.'), 'error');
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
