import {
  sendPasswordResetEmail,
  signInWithCustomToken,
  signOut,
} from 'firebase/auth';
import { get, ref, remove, set, update } from 'firebase/database';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { appState } from '../app/state';
import { changeCurrentUserPassword, verifyCurrentUserPassword } from '../auth/auth';
import { closeBottomSheet, openBottomSheet } from '../components/bottomSheet';
import { openConfirmSheet } from '../components/confirmModal';
import { showToast } from '../components/toast';
import { auth, firestore, rtdb } from '../firebase/client';
import { t } from '../i18n/i18n';
import { closeDrawer, syncDrawerProfileCard } from '../navigation/navigation';
import { syncTelegramSettingsOverview } from '../settings/settings';
import { apiFetch } from '../services/api';
import type { SecurityEventRecord, UserProfile, UserSessionRecord } from '../types/models';
import { createManagedAbortController, requireOnline, runLockedAction } from '../utils/network';
import { startOtpResendTimer, stopOtpResendTimer } from '../utils/otpTimer';
import {
  buildAvatarFallback,
  escapeHtml,
  formatFriendlyError,
  getPublicEmail,
  getRelativeTimeString,
  isValidEmailAddress,
  maskEmailAddress,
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
let chatLockRecoveryEmailCache = '';
let chatLockRecoveryEmailVerifiedCache = false;
let twoFactorRecoveryEmailCache = '';
let twoFactorRecoveryEmailVerifiedCache = false;
let chatLockGateVerified = false;
let twoFactorGateVerified = false;
let activeRecoveryTarget: 'chatlock' | '2fa' = 'chatlock';
let activeResetTarget: 'chatlock' | '2fa' = 'chatlock';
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
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    if (msg.includes('signed out remotely') || msg.includes('session_revoked')) {
      showToast('This device was signed out from another session.', 'warning');
      await signOut(auth).catch(() => undefined);
      return;
    }
    // Graceful no-op when backend admin keys are not yet configured locally
  }
}

function getChatLockCacheKey(uid: string): string {
  return `syphra_chatlock_enabled_${uid}`;
}

function readCachedChatLockEnabled(uid: string): boolean | null {
  if (!uid || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(getChatLockCacheKey(uid));
    if (raw === '1') return true;
    if (raw === '0') return false;
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedChatLockEnabled(uid: string, enabled: boolean): void {
  if (!uid || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(getChatLockCacheKey(uid), enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export async function refreshChatLockStatus(): Promise<boolean> {
  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  const { controller, cleanup } = createManagedAbortController(2_500);
  try {
    const res = await apiFetch<{
      enabled: boolean;
      configured?: boolean;
      recoveryEmail?: string;
      recoveryEmailVerified?: boolean;
    }>(
      '/api/security-chatlock',
      {
        method: 'POST',
        body: JSON.stringify({ action: 'status' }),
        signal: controller.signal,
      },
    );
    chatLockEnabledCache = Boolean(res.enabled);
    if (typeof res.recoveryEmail === 'string') {
      chatLockRecoveryEmailCache = res.recoveryEmail;
    }
    const sec = uid ? await readUserSecurityNode(uid) : {};
    if (typeof sec.chatLockRecoveryEmail === 'string' && !chatLockRecoveryEmailCache) {
      chatLockRecoveryEmailCache = sec.chatLockRecoveryEmail;
    }
    chatLockRecoveryEmailVerifiedCache = Boolean(
      chatLockRecoveryEmailCache &&
        (typeof res.recoveryEmailVerified === 'boolean'
          ? res.recoveryEmailVerified
          : sec.chatLockRecoveryEmailVerified === true),
    );
  } catch {
    if (uid) {
      const sec = await readUserSecurityNode(uid);
      chatLockEnabledCache = Boolean(sec.chatLockEnabled && sec.chatLockHash);
      if (typeof sec.chatLockRecoveryEmail === 'string') {
        chatLockRecoveryEmailCache = sec.chatLockRecoveryEmail;
      }
      chatLockRecoveryEmailVerifiedCache = Boolean(
        chatLockRecoveryEmailCache && sec.chatLockRecoveryEmailVerified === true,
      );
    } else {
      chatLockEnabledCache = readCachedChatLockEnabled(uid) ?? false;
    }
  } finally {
    cleanup();
  }
  if (uid) writeCachedChatLockEnabled(uid, chatLockEnabledCache);
  syncRecoveryEmailLabels();
  syncSelfDestructToggles();
  const disableBtn = document.getElementById('btn-disable-chatlock');
  if (disableBtn) disableBtn.classList.toggle('hidden', !chatLockEnabledCache);
  const gateVisible = !document.getElementById('chatlock-gate-view')?.classList.contains('hidden');
  const formVisible = !document.getElementById('chatlock-form-view')?.classList.contains('hidden');
  if (!gateVisible && !formVisible) {
    syncChatLockView(chatLockEnabledCache ? 'on' : 'off');
  } else {
    updateChatLockHeaderPill();
  }
  syncSecurityCenterStatusPills();
  return chatLockEnabledCache;
}

export function isChatLockCurrentlyEnabled(): boolean {
  if (chatLockEnabledCache !== null) return chatLockEnabledCache;
  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  if (!uid) return false;
  return Boolean(readCachedChatLockEnabled(uid));
}

const CHATLOCK_AUTOLOCK_KEY = 'syphra_chatlock_autolock_min';
const CHATLOCK_AUTOLOCK_OPTIONS: Array<{ min: number; label: string }> = [
  { min: 0, label: 'Immediately' },
  { min: 1, label: 'After 1 min' },
  { min: 5, label: 'After 5 min' },
  { min: 15, label: 'After 15 min' },
];

function syncChatLockAutoLockLabel(): void {
  const el = document.getElementById('chatlock-autolock-label');
  if (!el) return;
  const saved = Number(localStorage.getItem(CHATLOCK_AUTOLOCK_KEY) || 0);
  const opt = CHATLOCK_AUTOLOCK_OPTIONS.find((o) => o.min === saved) || CHATLOCK_AUTOLOCK_OPTIONS[0];
  el.textContent = opt.label;
}

export function cycleChatLockAutoTimer(): void {
  const saved = Number(localStorage.getItem(CHATLOCK_AUTOLOCK_KEY) || 0);
  const idx = CHATLOCK_AUTOLOCK_OPTIONS.findIndex((o) => o.min === saved);
  const next = CHATLOCK_AUTOLOCK_OPTIONS[(idx + 1) % CHATLOCK_AUTOLOCK_OPTIONS.length];
  localStorage.setItem(CHATLOCK_AUTOLOCK_KEY, String(next.min));
  syncChatLockAutoLockLabel();
  showToast(`Auto-lock set to ${next.label.toLowerCase()}.`, 'info');
}

function updateChatLockHeaderPill(): void {
  const pillEl = document.getElementById('chatlock-header-pill');
  if (!pillEl) return;
  const active = Boolean(chatLockEnabledCache);
  pillEl.textContent = active ? 'Active' : 'Off';
  pillEl.className = active
    ? 'px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-500 text-[11px] font-bold'
    : 'px-2.5 py-1 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-muted)] text-[11px] font-bold';
}

function syncRecoveryEmailLabels(): void {
  const clLabel = document.getElementById('chatlock-recovery-label');
  if (clLabel) {
    clLabel.textContent = chatLockRecoveryEmailCache
      ? maskEmailAddress(chatLockRecoveryEmailCache)
      : 'Not set';
  }
  const clVerifyBtn = document.getElementById('btn-chatlock-verify-recovery');
  const clVerifiedBadge = document.getElementById('chatlock-recovery-verified-badge');
  if (clVerifyBtn) {
    clVerifyBtn.classList.toggle('hidden', !chatLockRecoveryEmailCache || chatLockRecoveryEmailVerifiedCache);
  }
  if (clVerifiedBadge) {
    clVerifiedBadge.classList.toggle('hidden', !chatLockRecoveryEmailCache || !chatLockRecoveryEmailVerifiedCache);
  }

  const tfaLabel = document.getElementById('twofa-recovery-label');
  if (tfaLabel) {
    tfaLabel.textContent = twoFactorRecoveryEmailCache
      ? maskEmailAddress(twoFactorRecoveryEmailCache)
      : 'Not set';
  }
  const tfaVerifyBtn = document.getElementById('btn-twofa-verify-recovery');
  const tfaVerifiedBadge = document.getElementById('twofa-recovery-verified-badge');
  if (tfaVerifyBtn) {
    tfaVerifyBtn.classList.toggle('hidden', !twoFactorRecoveryEmailCache || twoFactorRecoveryEmailVerifiedCache);
  }
  if (tfaVerifiedBadge) {
    tfaVerifiedBadge.classList.toggle('hidden', !twoFactorRecoveryEmailCache || !twoFactorRecoveryEmailVerifiedCache);
  }
}

function syncSelfDestructToggles(): void {
  const enabled = localStorage.getItem('syphra_secure_destruct') === 'true';
  ['chatlock-destruct-toggle', 'chatlock-off-destruct-toggle', 'toggle-privacy-destruct', 'secure-destruct'].forEach(
    (id) => {
      const el = document.getElementById(id) as HTMLInputElement | null;
      if (el) el.checked = enabled;
    },
  );
}

export async function toggleSelfDestructFromChatLock(enabled: boolean): Promise<void> {
  localStorage.setItem('syphra_secure_destruct', enabled ? 'true' : 'false');
  syncSelfDestructToggles();
  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  if (uid && rtdb) {
    await update(ref(rtdb, `users/${uid}`), { selfDestructChats: enabled }).catch(() => undefined);
  }
  showToast(enabled ? '24h self-destruct messages enabled.' : 'Self-destruct messages disabled.', 'info');
}

function syncChatLockView(mode: 'gate' | 'off' | 'on' | 'form'): void {
  const gateEl = document.getElementById('chatlock-gate-view');
  const offEl = document.getElementById('chatlock-off-view');
  const onEl = document.getElementById('chatlock-on-view');
  const formEl = document.getElementById('chatlock-form-view');
  gateEl?.classList.toggle('hidden', mode !== 'gate');
  offEl?.classList.toggle('hidden', mode !== 'off');
  onEl?.classList.toggle('hidden', mode !== 'on');
  formEl?.classList.toggle('hidden', mode !== 'form');
  updateChatLockHeaderPill();
  syncChatLockAutoLockLabel();
  syncRecoveryEmailLabels();
  syncSelfDestructToggles();
}

export function showChatLockForm(kind: 'setup' | 'change' = 'setup'): void {
  const p1 = document.getElementById('setup-chatlock-pass') as HTMLInputElement | null;
  const p2 = document.getElementById('setup-chatlock-conf') as HTMLInputElement | null;
  const rec = document.getElementById('setup-chatlock-recovery') as HTMLInputElement | null;
  if (p1) p1.value = '';
  if (p2) p2.value = '';
  if (rec) rec.value = chatLockRecoveryEmailCache || '';
  setPasswordInlineError('setup-chatlock-error', null);
  const titleEl = document.getElementById('chatlock-form-title');
  if (titleEl) {
    titleEl.textContent = kind === 'change' ? 'Change Chat Lock Passcode' : 'Set Chat Lock Passcode';
  }
  syncChatLockView('form');
  setTimeout(() => p1?.focus(), 60);
}

export function cancelChatLockForm(): void {
  setPasswordInlineError('setup-chatlock-error', null);
  syncChatLockView(chatLockEnabledCache ? 'on' : 'off');
}

function setPasswordInlineError(elementId: string, message: string | null): void {
  const el = document.getElementById(elementId);
  if (!el) return;
  if (!message) {
    el.textContent = '';
    el.classList.add('hidden');
  } else {
    el.textContent = t(message);
    el.classList.remove('hidden');
  }
}

const CHATLOCK_LAST_UNLOCK_KEY = 'syphra_chatlock_last_unlock_at';

function isWithinAutoLockWindow(): boolean {
  try {
    const autoLockMin = Number(localStorage.getItem(CHATLOCK_AUTOLOCK_KEY) || 0);
    if (!Number.isFinite(autoLockMin) || autoLockMin <= 0) return false;
    const lastUnlockAt = Number(localStorage.getItem(CHATLOCK_LAST_UNLOCK_KEY) || 0);
    if (!lastUnlockAt) return false;
    return Date.now() - lastUnlockAt < autoLockMin * 60_000;
  } catch {
    return false;
  }
}

export async function requireChatUnlock(): Promise<boolean> {
  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  if (chatLockEnabledCache === null && uid) {
    const cached = readCachedChatLockEnabled(uid);
    if (cached !== null) {
      chatLockEnabledCache = cached;
      // Silently verify in the background so Inbox opens instantaneously at 0ms
      void refreshChatLockStatus().catch(() => undefined);
    }
  }

  // Fast 0ms path when Chat Lock is known to be OFF
  if (chatLockEnabledCache === false) {
    appState.isChatUnlocked = true;
    return true;
  }

  // Fast 0ms path when already unlocked in this session or within Auto-Lock window
  if (appState.isChatUnlocked && (appState.chatLockToken || isWithinAutoLockWindow())) {
    return true;
  }

  let isEnabled = false;
  if (chatLockEnabledCache !== null) {
    isEnabled = chatLockEnabledCache;
  } else {
    // Unknown cold device: open Inbox smoothly at 0ms while checking status in background
    void refreshChatLockStatus().catch(() => undefined);
    appState.isChatUnlocked = true;
    return true;
  }
  if (!isEnabled) {
    appState.isChatUnlocked = true;
    return true;
  }
  if (isWithinAutoLockWindow()) {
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
    try {
      localStorage.setItem(CHATLOCK_LAST_UNLOCK_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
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
  openChatLockSetup();
}

export async function submitPasswordChallenge(): Promise<void> {
  if (!requireOnline()) return;
  const input = document.getElementById('challenge-password-input') as HTMLInputElement | null;
  const password = input?.value ?? '';
  const user = auth.currentUser;
  setPasswordInlineError('challenge-password-error', null);
  if (!user || !password) {
    setPasswordInlineError('challenge-password-error', 'Please enter your account password.');
    return;
  }

  await runLockedAction('security:challenge', async () => {
    const check = await verifyCurrentUserPassword(password);
    if (!check.ok) {
      setPasswordInlineError('challenge-password-error', check.error || 'Account password is incorrect. Please try again.');
      return;
    }
    closeBottomSheet('sheet-challenge-password');
    if (input) input.value = '';
    chatLockGateVerified = true;
    openChatLockSetup(true);
  });
}

export function openChatLockSetup(skipGate = false): void {
  closeBottomSheet('sheet-chat-secure');
  const gateInput = document.getElementById('chatlock-gate-pass') as HTMLInputElement | null;
  const p1 = document.getElementById('setup-chatlock-pass') as HTMLInputElement | null;
  const p2 = document.getElementById('setup-chatlock-conf') as HTMLInputElement | null;
  const rec = document.getElementById('setup-chatlock-recovery') as HTMLInputElement | null;
  if (gateInput) gateInput.value = '';
  if (p1) p1.value = '';
  if (p2) p2.value = '';
  if (rec) rec.value = chatLockRecoveryEmailCache || '';
  setPasswordInlineError('chatlock-gate-error', null);
  setPasswordInlineError('setup-chatlock-error', null);

  chatLockGateVerified = skipGate;
  syncChatLockView(skipGate ? (chatLockEnabledCache ? 'on' : 'off') : 'gate');
  document.getElementById('screen-settings-chatlock')?.classList.remove('hidden');
  void refreshChatLockStatus();
  if (!skipGate) {
    setTimeout(() => gateInput?.focus(), 60);
  }
}

export async function verifyChatLockAccountGate(): Promise<void> {
  if (!requireOnline()) return;
  const input = document.getElementById('chatlock-gate-pass') as HTMLInputElement | null;
  const password = input?.value ?? '';
  setPasswordInlineError('chatlock-gate-error', null);
  if (!password) {
    setPasswordInlineError('chatlock-gate-error', 'Please enter your account password.');
    return;
  }
  const user = auth.currentUser;
  if (!user) {
    setPasswordInlineError('chatlock-gate-error', 'Please sign in again to continue.');
    return;
  }

  await runLockedAction('security:chatlock-gate', async () => {
    const check = await verifyCurrentUserPassword(password);
    if (!check.ok) {
      setPasswordInlineError('chatlock-gate-error', check.error || 'Account password is incorrect. Please try again.');
      return;
    }
    chatLockGateVerified = true;
    if (input) input.value = '';
    setPasswordInlineError('chatlock-gate-error', null);
    await refreshChatLockStatus();
    syncChatLockView(chatLockEnabledCache ? 'on' : 'off');
  });
}

export async function submitNewChatLockPassword(): Promise<void> {
  if (!requireOnline()) return;
  const p1 = (document.getElementById('setup-chatlock-pass') as HTMLInputElement | null)?.value ?? '';
  const p2 = (document.getElementById('setup-chatlock-conf') as HTMLInputElement | null)?.value ?? '';
  const rawRecovery = (document.getElementById('setup-chatlock-recovery') as HTMLInputElement | null)?.value.trim() ?? '';
  setPasswordInlineError('setup-chatlock-error', null);

  if (p1.length < 8) {
    setPasswordInlineError('setup-chatlock-error', 'Password must be at least 8 characters.');
    return;
  }
  if (p1 !== p2) {
    setPasswordInlineError('setup-chatlock-error', 'Passwords do not match.');
    return;
  }
  if (rawRecovery && !isValidEmailAddress(rawRecovery)) {
    setPasswordInlineError('setup-chatlock-error', 'Please enter a valid real recovery email address.');
    return;
  }
  const cleanRecovery = rawRecovery ? rawRecovery.toLowerCase() : '';

  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  const markSaved = () => {
    chatLockEnabledCache = true;
    if (cleanRecovery) chatLockRecoveryEmailCache = cleanRecovery;
    if (uid) writeCachedChatLockEnabled(uid, true);
    appState.isChatUnlocked = true;
    try {
      localStorage.setItem(CHATLOCK_LAST_UNLOCK_KEY, String(Date.now()));
    } catch {
      // ignore
    }
    const disableBtn = document.getElementById('btn-disable-chatlock');
    if (disableBtn) disableBtn.classList.remove('hidden');
    syncSecurityCenterStatusPills();
    syncRecoveryEmailLabels();
    syncChatLockView('on');
    setPasswordInlineError('setup-chatlock-error', null);
    showToast('Chat Lock password enabled securely!', 'success');
  };

  try {
    await apiFetch('/api/security-chatlock', {
      method: 'POST',
      body: JSON.stringify({
        action: 'set',
        password: p1,
        ...(cleanRecovery ? { recoveryEmail: cleanRecovery } : {}),
      }),
    });
    markSaved();
  } catch (err) {
    if (uid && isServerUnavailableError(err)) {
      try {
        const chatLockHash = await hashSecretClient(p1);
        await update(ref(rtdb, `user_security/${uid}`), {
          chatLockEnabled: true,
          chatLockHash,
          ...(cleanRecovery ? { chatLockRecoveryEmail: cleanRecovery } : {}),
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

export function openDisableChatLockSheet(): void {
  const input = document.getElementById('disable-chatlock-pass-input') as HTMLInputElement | null;
  if (input) input.value = '';
  setPasswordInlineError('disable-chatlock-error', null);
  openBottomSheet('sheet-disable-chatlock');
  setTimeout(() => input?.focus(), 60);
}

export async function confirmDisableChatLockWithPasscode(): Promise<void> {
  if (!requireOnline()) return;
  const input = document.getElementById('disable-chatlock-pass-input') as HTMLInputElement | null;
  const password = input?.value ?? '';
  setPasswordInlineError('disable-chatlock-error', null);
  if (!password) {
    setPasswordInlineError('disable-chatlock-error', 'Please enter your current Chat Lock passcode.');
    return;
  }

  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  const markDisabled = () => {
    chatLockEnabledCache = false;
    if (uid) writeCachedChatLockEnabled(uid, false);
    try {
      localStorage.removeItem(CHATLOCK_LAST_UNLOCK_KEY);
    } catch {
      // ignore
    }
    appState.isChatUnlocked = true;
    appState.chatLockToken = null;
    if (input) input.value = '';
    setPasswordInlineError('disable-chatlock-error', null);
    closeBottomSheet('sheet-disable-chatlock');
    const disableBtn = document.getElementById('btn-disable-chatlock');
    if (disableBtn) disableBtn.classList.add('hidden');
    syncSecurityCenterStatusPills();
    syncChatLockView('off');
    showToast('Chat Lock disabled.', 'info');
  };

  await runLockedAction('security:chatlock-disable', async () => {
    try {
      await apiFetch('/api/security-chatlock', {
        method: 'POST',
        body: JSON.stringify({ action: 'disable', password }),
      });
      markDisabled();
    } catch (err) {
      if (uid && isServerUnavailableError(err)) {
        try {
          const sec = await readUserSecurityNode(uid);
          const hash = typeof sec.chatLockHash === 'string' ? sec.chatLockHash : '';
          if (hash && !(await verifySecretClient(password, hash))) {
            setPasswordInlineError('disable-chatlock-error', 'Incorrect Chat Lock passcode. Please try again.');
            return;
          }
          await update(ref(rtdb, `user_security/${uid}`), {
            chatLockEnabled: false,
            chatLockHash: null,
            chatLockUpdatedAt: Date.now(),
          });
          markDisabled();
          return;
        } catch (fbErr) {
          setPasswordInlineError(
            'disable-chatlock-error',
            isPermissionDeniedError(fbErr)
              ? 'Security rules need to be published in Firebase to update Chat Lock.'
              : formatFriendlyError(fbErr, 'Failed to disable Chat Lock.'),
          );
          return;
        }
      }
      setPasswordInlineError(
        'disable-chatlock-error',
        formatFriendlyError(err, 'Incorrect Chat Lock passcode. Please try again.'),
      );
    }
  });
}

export async function disableChatLock(): Promise<void> {
  openDisableChatLockSheet();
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
  if (!user) return;

  await runLockedAction('security:password', async () => {
    const res = await changeCurrentUserPassword(cur, next);
    if (!res.ok) {
      setPasswordInlineError('ps-pass-error', res.error || 'Current password is incorrect. Please try again.');
      return;
    }
    setPasswordInlineError('ps-pass-error', null);
    closeBottomSheet('sheet-privacy-security');
    showToast('Account password updated!', 'success');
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

function sync2FAView(mode: 'gate' | 'off' | 'on' | 'form', enabledFlag?: boolean): void {
  const gateEl = document.getElementById('twofa-gate-view');
  const offEl = document.getElementById('twofa-off-view');
  const onEl = document.getElementById('twofa-on-view');
  const formEl = document.getElementById('twofa-form-view');
  const pillEl = document.getElementById('twofa-header-pill');
  const active =
    enabledFlag !== undefined
      ? enabledFlag
      : Boolean(appState.myData?.twoFactorEnabled || appState.myData?.two_factor_pass);
  gateEl?.classList.toggle('hidden', mode !== 'gate');
  offEl?.classList.toggle('hidden', mode !== 'off');
  onEl?.classList.toggle('hidden', mode !== 'on');
  formEl?.classList.toggle('hidden', mode !== 'form');
  if (pillEl) {
    pillEl.textContent = active ? 'Active' : 'Off';
    pillEl.className = active
      ? 'px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-500 text-[11px] font-bold'
      : 'px-2.5 py-1 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-muted)] text-[11px] font-bold';
  }
  syncRecoveryEmailLabels();
}

export function show2FAForm(kind: 'setup' | 'change' = 'setup'): void {
  ['setup-2fa-new-pass', 'setup-2fa-conf-pass'].forEach((id) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.value = '';
  });
  setPasswordInlineError('setup-2fa-error', null);
  const titleEl = document.getElementById('twofa-form-title');
  const saveBtn = document.getElementById('btn-save-2fa');
  if (titleEl) {
    titleEl.textContent = kind === 'change' ? 'Change 2FA Passcode' : 'Set Up 2FA Passcode';
  }
  if (saveBtn) {
    saveBtn.textContent = kind === 'change' ? 'Update Passcode' : 'Activate 2FA';
  }
  sync2FAView('form');
  setTimeout(() => document.getElementById('setup-2fa-new-pass')?.focus(), 60);
}

export function cancel2FAForm(): void {
  setPasswordInlineError('setup-2fa-error', null);
  const active = Boolean(appState.myData?.twoFactorEnabled || appState.myData?.two_factor_pass);
  sync2FAView(active ? 'on' : 'off', active);
}

export async function open2FASetupModal(): Promise<void> {
  ['setup-2fa-current-pass', 'setup-2fa-new-pass', 'setup-2fa-conf-pass'].forEach((id) => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.value = '';
  });
  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  const initialEnabled = Boolean(appState.myData?.twoFactorEnabled || appState.myData?.two_factor_pass);

  // Always start with Step 1: Account Password Verification Gate
  twoFactorGateVerified = false;
  setPasswordInlineError('twofa-gate-error', null);
  setPasswordInlineError('setup-2fa-error', null);
  sync2FAView('gate', initialEnabled);
  document.getElementById('screen-settings-2fa')?.classList.remove('hidden');
  setTimeout(() => document.getElementById('setup-2fa-current-pass')?.focus(), 60);

  // Refresh live 2FA status & recovery email in the background
  void (async () => {
    let enabled = initialEnabled;
    const { controller, cleanup } = createManagedAbortController(3_000);
    try {
      const res = await apiFetch<{
        enabled: boolean;
        recoveryEmail?: string;
        recoveryEmailVerified?: boolean;
      }>('/api/security-2fa', {
        method: 'POST',
        body: JSON.stringify({ action: 'status' }),
        signal: controller.signal,
      });
      enabled = Boolean(res.enabled);
      if (typeof res.recoveryEmail === 'string') {
        twoFactorRecoveryEmailCache = res.recoveryEmail;
      }
      if (uid) {
        const sec = await readUserSecurityNode(uid);
        if (typeof sec.twoFactorRecoveryEmail === 'string' && !twoFactorRecoveryEmailCache) {
          twoFactorRecoveryEmailCache = sec.twoFactorRecoveryEmail;
        }
        twoFactorRecoveryEmailVerifiedCache = Boolean(
          twoFactorRecoveryEmailCache &&
            (typeof res.recoveryEmailVerified === 'boolean'
              ? res.recoveryEmailVerified
              : sec.twoFactorRecoveryEmailVerified === true),
        );
      } else {
        twoFactorRecoveryEmailVerifiedCache = Boolean(
          twoFactorRecoveryEmailCache && res.recoveryEmailVerified === true,
        );
      }
    } catch {
      if (uid) {
        const sec = await readUserSecurityNode(uid);
        if (typeof sec.twoFactorEnabled === 'boolean') {
          enabled = sec.twoFactorEnabled || Boolean(appState.myData?.two_factor_pass);
        }
        if (typeof sec.twoFactorRecoveryEmail === 'string') {
          twoFactorRecoveryEmailCache = sec.twoFactorRecoveryEmail;
        }
        twoFactorRecoveryEmailVerifiedCache = Boolean(
          twoFactorRecoveryEmailCache && sec.twoFactorRecoveryEmailVerified === true,
        );
      }
    } finally {
      cleanup();
    }
    if (appState.myData) appState.myData.twoFactorEnabled = enabled;
    syncRecoveryEmailLabels();
    syncSecurityCenterStatusPills();
    const gateOpen = !document.getElementById('twofa-gate-view')?.classList.contains('hidden');
    const formOpen = !document.getElementById('twofa-form-view')?.classList.contains('hidden');
    if (!gateOpen && !formOpen) {
      sync2FAView(enabled ? 'on' : 'off', enabled);
    }
  })();
}

export async function verify2FAAccountGate(): Promise<void> {
  if (!requireOnline()) return;
  const input = document.getElementById('setup-2fa-current-pass') as HTMLInputElement | null;
  const password = input?.value ?? '';
  setPasswordInlineError('twofa-gate-error', null);
  if (!password) {
    setPasswordInlineError('twofa-gate-error', 'Please enter your current account password.');
    return;
  }
  const user = auth.currentUser;
  if (!user) {
    setPasswordInlineError('twofa-gate-error', 'Please sign in again to manage 2FA.');
    return;
  }

  await runLockedAction('security:2fa-gate', async () => {
    const check = await verifyCurrentUserPassword(password);
    if (!check.ok) {
      setPasswordInlineError('twofa-gate-error', check.error || 'Current password is incorrect. Please try again.');
      return;
    }
    twoFactorGateVerified = true;
    setPasswordInlineError('twofa-gate-error', null);
    const active = Boolean(appState.myData?.twoFactorEnabled || appState.myData?.two_factor_pass);
    sync2FAView(active ? 'on' : 'off', active);
  });
}

export async function save2FASettings(): Promise<void> {
  if (!requireOnline()) return;
  const curPass = (document.getElementById('setup-2fa-current-pass') as HTMLInputElement | null)?.value ?? '';
  const code = (document.getElementById('setup-2fa-new-pass') as HTMLInputElement | null)?.value ?? '';
  const conf = (document.getElementById('setup-2fa-conf-pass') as HTMLInputElement | null)?.value ?? '';
  setPasswordInlineError('setup-2fa-error', null);

  if (!twoFactorGateVerified && !curPass) {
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
    syncRecoveryEmailLabels();
    const twoFaEl = document.getElementById('privacy-sub-2fa-status');
    if (twoFaEl) twoFaEl.textContent = 'Enabled';
    setPasswordInlineError('setup-2fa-error', null);
    sync2FAView('on', true);
    showToast('Two-Factor Authentication activated!', 'success');
  };

  await runLockedAction('security:2fa-save', async () => {
    if (!twoFactorGateVerified) {
      const check = await verifyCurrentUserPassword(curPass);
      if (!check.ok) {
        setPasswordInlineError('setup-2fa-error', check.error || 'Current password is incorrect.');
        return;
      }
      twoFactorGateVerified = true;
    }
    try {
      await apiFetch('/api/security-2fa', {
        method: 'POST',
        body: JSON.stringify({
          action: 'enable',
          passcode: code,
        }),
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

export function openDisable2FASheet(): void {
  const input = document.getElementById('disable-2fa-pass-input') as HTMLInputElement | null;
  if (input) input.value = '';
  setPasswordInlineError('disable-2fa-error', null);
  openBottomSheet('sheet-disable-2fa');
  setTimeout(() => input?.focus(), 60);
}

export async function confirmDisable2FAWithPasscode(): Promise<void> {
  if (!requireOnline()) return;
  const input = document.getElementById('disable-2fa-pass-input') as HTMLInputElement | null;
  const passcode = input?.value.trim() ?? '';
  setPasswordInlineError('disable-2fa-error', null);
  if (!passcode) {
    setPasswordInlineError('disable-2fa-error', 'Please enter your current 2FA passcode.');
    return;
  }

  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  const markDisabled = () => {
    if (appState.myData) {
      appState.myData.twoFactorEnabled = false;
      appState.myData.two_factor_pass = null;
    }
    if (input) input.value = '';
    setPasswordInlineError('disable-2fa-error', null);
    closeBottomSheet('sheet-disable-2fa');
    syncTelegramSettingsOverview();
    syncSecurityCenterStatusPills();
    const twoFaEl = document.getElementById('privacy-sub-2fa-status');
    if (twoFaEl) twoFaEl.textContent = 'Off';
    sync2FAView('off', false);
    showToast('2FA disabled.', 'info');
  };

  await runLockedAction('security:2fa-disable', async () => {
    try {
      await apiFetch('/api/security-2fa', {
        method: 'POST',
        body: JSON.stringify({ action: 'disable', passcode }),
      });
      markDisabled();
    } catch (err) {
      if (uid && isServerUnavailableError(err)) {
        try {
          const sec = await readUserSecurityNode(uid);
          const hash = typeof sec.twoFactorHash === 'string' ? sec.twoFactorHash : '';
          const legacyPass = appState.myData?.two_factor_pass ? String(appState.myData.two_factor_pass) : '';
          if (hash) {
            if (!(await verifySecretClient(passcode, hash))) {
              setPasswordInlineError('disable-2fa-error', 'Incorrect 2FA passcode. Please try again.');
              return;
            }
          } else if (legacyPass && passcode !== legacyPass) {
            setPasswordInlineError('disable-2fa-error', 'Incorrect 2FA passcode. Please try again.');
            return;
          }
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
          setPasswordInlineError('disable-2fa-error', formatFriendlyError(fbErr, 'Failed to disable 2FA.'));
          return;
        }
      }
      setPasswordInlineError('disable-2fa-error', formatFriendlyError(err, 'Incorrect 2FA passcode. Please try again.'));
    }
  });
}

export async function disable2FA(): Promise<void> {
  openDisable2FASheet();
}

export function openRecoveryEmailSheet(target: 'chatlock' | '2fa'): void {
  activeRecoveryTarget = target;
  const titleEl = document.getElementById('recovery-email-sheet-title');
  const input = document.getElementById('recovery-email-input') as HTMLInputElement | null;
  if (titleEl) {
    titleEl.textContent = target === '2fa' ? '2FA Recovery Email' : 'Chat Lock Recovery Email';
  }
  if (input) {
    input.value = target === '2fa' ? twoFactorRecoveryEmailCache : chatLockRecoveryEmailCache;
  }
  setPasswordInlineError('recovery-email-error', null);
  openBottomSheet('sheet-recovery-email');
  setTimeout(() => input?.focus(), 60);
}

export async function saveRecoveryEmailAction(): Promise<void> {
  if (!requireOnline()) return;
  const input = document.getElementById('recovery-email-input') as HTMLInputElement | null;
  const cleanEmail = (input?.value ?? '').trim().toLowerCase();
  setPasswordInlineError('recovery-email-error', null);
  if (!isValidEmailAddress(cleanEmail)) {
    setPasswordInlineError(
      'recovery-email-error',
      'Please enter a valid real email address (no fake or internal addresses).',
    );
    return;
  }

  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  const target = activeRecoveryTarget;
  const endpoint = target === '2fa' ? '/api/security-2fa' : '/api/security-chatlock';
  const fieldName = target === '2fa' ? 'twoFactorRecoveryEmail' : 'chatLockRecoveryEmail';

  const verifiedField = target === '2fa' ? 'twoFactorRecoveryEmailVerified' : 'chatLockRecoveryEmailVerified';

  const onSaved = () => {
    if (target === '2fa') {
      twoFactorRecoveryEmailCache = cleanEmail;
      twoFactorRecoveryEmailVerifiedCache = false;
    } else {
      chatLockRecoveryEmailCache = cleanEmail;
      chatLockRecoveryEmailVerifiedCache = false;
    }
    if (uid && rtdb) {
      void update(ref(rtdb, `user_security/${uid}`), {
        [verifiedField]: false,
      }).catch(() => undefined);
    }
    syncRecoveryEmailLabels();
    closeBottomSheet('sheet-recovery-email');
    showToast('Recovery email added! Tap Verify to confirm with a 6-digit code.', 'success');
  };

  await runLockedAction(`security:recovery:${target}`, async () => {
    try {
      await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({ action: 'setRecoveryEmail', recoveryEmail: cleanEmail }),
      });
      onSaved();
    } catch (err) {
      if (uid && isServerUnavailableError(err)) {
        try {
          await update(ref(rtdb, `user_security/${uid}`), {
            [fieldName]: cleanEmail,
            [verifiedField]: false,
            updatedAt: Date.now(),
          });
          onSaved();
          return;
        } catch (fbErr) {
          setPasswordInlineError(
            'recovery-email-error',
            formatFriendlyError(fbErr, 'Unable to save recovery email.'),
          );
          return;
        }
      }
      setPasswordInlineError('recovery-email-error', formatFriendlyError(err, 'Unable to save recovery email.'));
    }
  });
}

let pendingResetEmail = '';
let pendingVerifyEmail = '';
let pendingVerifyMode: 'account' | 'recovery-2fa' | 'recovery-chatlock' = 'account';
let pendingVerifyOnSuccess: ((verifiedEmail: string) => void) | null = null;

let pendingResetToken = '';

function setForgotPasswordStep(step: 1 | 2 | 3): void {
  document.getElementById('forgot-password-step-1')?.classList.toggle('hidden', step !== 1);
  document.getElementById('forgot-password-step-2')?.classList.toggle('hidden', step !== 2);
  document.getElementById('forgot-password-step-3')?.classList.toggle('hidden', step !== 3);
}

export function backToForgotPasswordStep1(): void {
  pendingResetToken = '';
  setPasswordInlineError('forgot-password-step2-error', null);
  setPasswordInlineError('forgot-password-step3-error', null);
  setForgotPasswordStep(1);
}

export function openForgotPasswordSheet(prefillEmail?: string): void {
  pendingResetEmail = '';
  pendingResetToken = '';
  const input = document.getElementById('forgot-password-email') as HTMLInputElement | null;
  const fallback =
    prefillEmail ||
    getPublicEmail(auth?.currentUser?.email) ||
    getPublicEmail(appState.myData?.email) ||
    twoFactorRecoveryEmailCache ||
    chatLockRecoveryEmailCache ||
    '';
  if (input) input.value = fallback;
  const otpInput = document.getElementById('forgot-password-otp') as HTMLInputElement | null;
  const newPass = document.getElementById('forgot-password-new-pass') as HTMLInputElement | null;
  const confPass = document.getElementById('forgot-password-conf-pass') as HTMLInputElement | null;
  if (otpInput) otpInput.value = '';
  if (newPass) newPass.value = '';
  if (confPass) confPass.value = '';
  setPasswordInlineError('forgot-password-error', null);
  setPasswordInlineError('forgot-password-step2-error', null);
  setPasswordInlineError('forgot-password-step3-error', null);
  setForgotPasswordStep(1);
  stopOtpResendTimer('btn-resend-forgot-otp', 'Resend 6-digit code');
  openBottomSheet('sheet-forgot-password');
  setTimeout(() => input?.focus(), 60);
}

export async function submitForgotPasswordEmail(): Promise<void> {
  if (!requireOnline()) return;
  const input = document.getElementById('forgot-password-email') as HTMLInputElement | null;
  const email = (input?.value ?? '').trim().toLowerCase();
  setPasswordInlineError('forgot-password-error', null);
  if (!isValidEmailAddress(email)) {
    setPasswordInlineError(
      'forgot-password-error',
      'Please enter a valid registered email address (phone-only dummy emails cannot receive links).',
    );
    return;
  }

  await runLockedAction('auth:forgot-password', async () => {
    try {
      const res = await fetch('/.netlify/functions/auth-email-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'request_reset_otp', email }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        error?: string;
      };

      if (res.status === 404 || data.code === 'ACCOUNT_NOT_FOUND') {
        setPasswordInlineError('forgot-password-error', 'Account not found for this email address.');
        return;
      }

      if (!res.ok || !data.ok) {
        if (data.code === 'MAILER_UNCONFIGURED') {
          setPasswordInlineError(
            'forgot-password-error',
            data.error || 'Email OTP service is not configured yet in Netlify.',
          );
          return;
        }
        const fallbackMsg =
          !data.error && res.status
            ? `Unable to send reset code (HTTP ${res.status}). Check /.netlify/functions/health for details.`
            : 'Unable to send reset code right now.';
        setPasswordInlineError('forgot-password-error', data.error || fallbackMsg);
        return;
      }

      pendingResetEmail = email;
      pendingResetToken = '';
      const targetLabel = document.getElementById('forgot-password-email-label');
      if (targetLabel) targetLabel.textContent = email;
      const otpInput = document.getElementById('forgot-password-otp') as HTMLInputElement | null;
      if (otpInput) otpInput.value = '';
      setForgotPasswordStep(2);
      startOtpResendTimer('btn-resend-forgot-otp', 60, 'Resend 6-digit code');
      setTimeout(() => otpInput?.focus(), 60);
      showToast('Password reset code sent! Check your inbox or Spam folder.', 'success');
    } catch (err) {
      setPasswordInlineError(
        'forgot-password-error',
        formatFriendlyError(err, 'Unable to send password reset email.'),
      );
    }
  });
}

export async function resendForgotPasswordOtp(): Promise<void> {
  if (!pendingResetEmail) {
    setForgotPasswordStep(1);
    return;
  }
  const input = document.getElementById('forgot-password-email') as HTMLInputElement | null;
  if (input) input.value = pendingResetEmail;
  await submitForgotPasswordEmail();
}

export async function submitForgotPasswordVerifyOtp(): Promise<void> {
  if (!requireOnline()) return;
  const otpInput = document.getElementById('forgot-password-otp') as HTMLInputElement | null;
  const code = (otpInput?.value ?? '').replace(/\D/g, '').trim();
  setPasswordInlineError('forgot-password-step2-error', null);
  if (!pendingResetEmail) {
    setForgotPasswordStep(1);
    return;
  }
  if (!/^\d{6}$/.test(code)) {
    setPasswordInlineError('forgot-password-step2-error', 'Enter the 6-digit verification code.');
    return;
  }

  await runLockedAction('auth:forgot-password-verify-otp', async () => {
    try {
      const res = await fetch('/.netlify/functions/auth-email-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify_reset_otp',
          email: pendingResetEmail,
          code,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        verified?: boolean;
        resetToken?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.resetToken) {
        setPasswordInlineError('forgot-password-step2-error', data.error || 'Incorrect verification code.');
        return;
      }
      pendingResetToken = data.resetToken;
      stopOtpResendTimer('btn-resend-forgot-otp', 'Resend 6-digit code');
      const newPassInput = document.getElementById('forgot-password-new-pass') as HTMLInputElement | null;
      const confPassInput = document.getElementById('forgot-password-conf-pass') as HTMLInputElement | null;
      if (newPassInput) newPassInput.value = '';
      if (confPassInput) confPassInput.value = '';
      setPasswordInlineError('forgot-password-step3-error', null);
      setForgotPasswordStep(3);
      setTimeout(() => newPassInput?.focus(), 60);
    } catch (err) {
      setPasswordInlineError('forgot-password-step2-error', formatFriendlyError(err, 'Could not verify code.'));
    }
  });
}

export async function submitForgotPasswordConfirmOtp(): Promise<void> {
  if (!requireOnline()) return;
  const newPassInput = document.getElementById('forgot-password-new-pass') as HTMLInputElement | null;
  const confPassInput = document.getElementById('forgot-password-conf-pass') as HTMLInputElement | null;
  const newPassword = newPassInput?.value ?? '';
  const confPassword = confPassInput?.value ?? '';

  setPasswordInlineError('forgot-password-step3-error', null);
  if (!pendingResetEmail || !pendingResetToken) {
    setForgotPasswordStep(1);
    return;
  }
  if (newPassword.length < 6) {
    setPasswordInlineError('forgot-password-step3-error', 'Password must be at least 6 characters.');
    return;
  }
  if (newPassword !== confPassword) {
    setPasswordInlineError('forgot-password-step3-error', 'Passwords do not match.');
    return;
  }

  await runLockedAction('auth:forgot-password-confirm', async () => {
    try {
      const res = await fetch('/.netlify/functions/auth-email-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'confirm_reset_otp',
          email: pendingResetEmail,
          resetToken: pendingResetToken,
          newPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setPasswordInlineError('forgot-password-step3-error', data.error || 'Could not reset password.');
        return;
      }
      pendingResetEmail = '';
      pendingResetToken = '';
      closeBottomSheet('sheet-forgot-password');
      showToast('Password updated! You can now sign in with your new password.', 'success');
    } catch (err) {
      setPasswordInlineError('forgot-password-step3-error', formatFriendlyError(err, 'Could not reset password.'));
    }
  });
}

let verifyEmailOtpBoxesBound = false;

function getVerifyEmailOtpBoxes(): HTMLInputElement[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>('#verify-email-otp-boxes [data-verify-otp-idx]'));
}

function syncHiddenVerifyEmailOtp(): string {
  const code = getVerifyEmailOtpBoxes()
    .map((b) => (b.value || '').replace(/\D/g, '').slice(0, 1))
    .join('');
  const hidden = document.getElementById('verify-email-otp-code') as HTMLInputElement | null;
  if (hidden) hidden.value = code;
  return code;
}

function clearVerifyEmailOtpBoxes(): void {
  getVerifyEmailOtpBoxes().forEach((b) => {
    b.value = '';
  });
  const hidden = document.getElementById('verify-email-otp-code') as HTMLInputElement | null;
  if (hidden) hidden.value = '';
}

function applyVerifyEmailOtpDigits(raw: string): void {
  const boxes = getVerifyEmailOtpBoxes();
  const digits = (raw || '').replace(/\D/g, '').slice(0, 6);
  if (!digits || boxes.length === 0) return;
  boxes.forEach((b, i) => {
    b.value = digits[i] || '';
  });
  const focusIdx = Math.min(boxes.length - 1, digits.length);
  boxes[focusIdx]?.focus();
  const code = syncHiddenVerifyEmailOtp();
  if (code.length === 6) {
    void submitVerifyEmailOtp();
  }
}

export async function pasteVerifyEmailOtp(): Promise<void> {
  try {
    const text = await navigator.clipboard?.readText?.();
    const digits = (text || '').replace(/\D/g, '').slice(0, 6);
    if (!digits) {
      showToast('No 6-digit code found in clipboard.', 'info');
      getVerifyEmailOtpBoxes()[0]?.focus();
      return;
    }
    applyVerifyEmailOtpDigits(digits);
  } catch {
    showToast('Long-press the first box to paste your code.', 'info');
    getVerifyEmailOtpBoxes()[0]?.focus();
  }
}

function bindVerifyEmailOtpBoxes(): void {
  if (verifyEmailOtpBoxesBound) return;
  const boxes = getVerifyEmailOtpBoxes();
  if (boxes.length === 0) return;
  verifyEmailOtpBoxesBound = true;

  boxes.forEach((box, idx) => {
    box.addEventListener('input', () => {
      const digits = (box.value || '').replace(/\D/g, '');
      if (digits.length > 1) {
        if (idx === 0 || digits.length >= 6) {
          applyVerifyEmailOtpDigits(digits);
          return;
        }
        digits
          .slice(0, 6 - idx)
          .split('')
          .forEach((d, offset) => {
            const target = boxes[idx + offset];
            if (target) target.value = d;
          });
        boxes[Math.min(boxes.length - 1, idx + digits.length)]?.focus();
      } else {
        box.value = digits;
        if (digits && idx < boxes.length - 1) boxes[idx + 1]?.focus();
      }
      const code = syncHiddenVerifyEmailOtp();
      if (code.length === 6) {
        void submitVerifyEmailOtp();
      }
    });

    box.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !box.value && idx > 0) {
        boxes[idx - 1]?.focus();
        boxes[idx - 1].value = '';
        syncHiddenVerifyEmailOtp();
      } else if (e.key === 'ArrowLeft' && idx > 0) {
        boxes[idx - 1]?.focus();
      } else if (e.key === 'ArrowRight' && idx < boxes.length - 1) {
        boxes[idx + 1]?.focus();
      }
    });

    box.addEventListener('paste', (e) => {
      const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
      if (!pasted) return;
      e.preventDefault();
      applyVerifyEmailOtpDigits(pasted);
    });
  });
}

function setVerifyEmailSheetView(
  mode: 'sending' | 'ready' | 'error' | 'success',
  email = '',
  errorMsg = '',
  meta?: { code?: string; mode?: 'account' | 'recovery-2fa' | 'recovery-chatlock' },
): void {
  document.getElementById('verify-email-sending-state')?.classList.toggle('hidden', mode !== 'sending');
  document.getElementById('verify-email-send-failed')?.classList.toggle('hidden', mode !== 'error');
  document.getElementById('verify-email-otp-area')?.classList.toggle('hidden', mode !== 'ready');
  document.getElementById('verify-email-success-state')?.classList.toggle('hidden', mode !== 'success');

  if (mode === 'sending') {
    const targetEl = document.getElementById('verify-email-sending-target');
    if (targetEl) {
      targetEl.innerHTML = email
        ? `Sending a 6-digit verification code to <strong data-i18n-skip class="text-[var(--sy-text)]">${escapeHtml(email)}</strong>...`
        : 'Sending a 6-digit verification code to your email...';
    }
  } else if (mode === 'error') {
    const titleEl = document.getElementById('verify-email-send-failed-title');
    const msgEl = document.getElementById('verify-email-send-failed-msg');
    const retryBtn = document.getElementById('btn-verify-email-retry') as HTMLButtonElement | null;
    const isLimit = meta?.code === 'OTP_DAILY_LIMIT' || meta?.code === 'EMAIL_CHANGE_COOLDOWN';
    if (titleEl) {
      titleEl.textContent =
        meta?.code === 'EMAIL_CHANGE_COOLDOWN'
          ? 'Email change locked'
          : meta?.code === 'OTP_DAILY_LIMIT'
            ? 'Daily code limit reached'
            : 'Could not send code';
    }
    if (msgEl) msgEl.textContent = errorMsg || 'Unable to send verification code.';
    if (retryBtn) retryBtn.disabled = isLimit;
  } else if (mode === 'ready') {
    const statusEl = document.getElementById('verify-email-otp-status');
    if (statusEl && email) {
      statusEl.innerHTML = `We sent a 6-digit code to <strong data-i18n-skip class="text-[var(--sy-text)]">${escapeHtml(email)}</strong>.`;
    }
    bindVerifyEmailOtpBoxes();
    setTimeout(() => getVerifyEmailOtpBoxes()[0]?.focus(), 80);
  } else if (mode === 'success') {
    const emailEl = document.getElementById('verify-email-success-email');
    const subEl = document.getElementById('verify-email-success-sub');
    if (emailEl) emailEl.textContent = email;
    if (subEl) {
      subEl.textContent =
        meta?.mode === 'account'
          ? 'Your email is now securely linked to your account. You can change it again after 72 hours.'
          : 'Your recovery email has been verified successfully.';
    }
  }
}

async function sendVerifyOtpRequest(
  email: string,
  mode: 'account' | 'recovery-2fa' | 'recovery-chatlock' = 'account',
): Promise<{ ok: boolean; error?: string; code?: string; resetAt?: number; retryAfterSec?: number }> {
  const user = auth.currentUser;
  if (!user) return { ok: false, error: 'Please sign in first.' };
  const token = await user.getIdToken();
  const payload =
    mode === 'account'
      ? { action: 'send_verify_otp', email }
      : {
          action: 'send_recovery_otp',
          target: mode === 'recovery-2fa' ? '2fa' : 'chatlock',
          email,
        };
  const res = await fetch('/.netlify/functions/auth-email-otp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    code?: string;
    resetAt?: number;
    retryAfterSec?: number;
  };
  if (!res.ok || !data.ok) {
    return {
      ok: false,
      error: data.error || 'Unable to send verification code.',
      code: data.code,
      resetAt: data.resetAt,
      retryAfterSec: data.retryAfterSec,
    };
  }
  return { ok: true };
}

export async function openVerifyEmailOtpSheet(
  rawEmail: string,
  onVerified?: (verifiedEmail: string) => void,
  mode: 'account' | 'recovery-2fa' | 'recovery-chatlock' = 'account',
): Promise<boolean> {
  if (!requireOnline()) return false;
  const email = (rawEmail || '').trim().toLowerCase();
  if (!isValidEmailAddress(email)) {
    showToast('Please enter a valid real email address.', 'error');
    return false;
  }

  pendingVerifyEmail = email;
  pendingVerifyMode = mode;
  pendingVerifyOnSuccess = onVerified || null;

  const titleEl = document.getElementById('verify-email-otp-title');
  if (titleEl) {
    titleEl.textContent =
      mode === 'recovery-2fa'
        ? 'Verify 2FA Recovery Email'
        : mode === 'recovery-chatlock'
          ? 'Verify Recovery Email'
          : 'Verify Email';
  }
  clearVerifyEmailOtpBoxes();
  bindVerifyEmailOtpBoxes();
  setPasswordInlineError('verify-email-otp-error', null);
  stopOtpResendTimer('btn-resend-verify-otp', 'Resend 6-digit code');
  setVerifyEmailSheetView('sending', email);
  openBottomSheet('sheet-verify-email-otp');

  try {
    const result = await sendVerifyOtpRequest(email, mode);
    if (!result.ok) {
      setVerifyEmailSheetView('error', email, result.error || 'Unable to send verification code.', {
        code: result.code,
        mode,
      });
      return false;
    }
    setVerifyEmailSheetView('ready', email, '', { mode });
    startOtpResendTimer('btn-resend-verify-otp', 60, 'Resend 6-digit code');
    showToast('6-digit verification code sent!', 'success');
    return true;
  } catch (err) {
    setVerifyEmailSheetView('error', email, formatFriendlyError(err, 'Unable to send verification code.'), { mode });
    return false;
  }
}

export async function verifyRecoveryEmail(target: '2fa' | 'chatlock'): Promise<void> {
  const email = target === '2fa' ? twoFactorRecoveryEmailCache : chatLockRecoveryEmailCache;
  if (!email) {
    openRecoveryEmailSheet(target);
    return;
  }
  await openVerifyEmailOtpSheet(
    email,
    () => {
      if (target === '2fa') twoFactorRecoveryEmailVerifiedCache = true;
      else chatLockRecoveryEmailVerifiedCache = true;
      syncRecoveryEmailLabels();
    },
    target === '2fa' ? 'recovery-2fa' : 'recovery-chatlock',
  );
}

export async function resendVerifyEmailOtp(): Promise<void> {
  if (!pendingVerifyEmail) return;
  setPasswordInlineError('verify-email-otp-error', null);
  clearVerifyEmailOtpBoxes();
  setVerifyEmailSheetView('sending', pendingVerifyEmail);
  try {
    const res = await sendVerifyOtpRequest(pendingVerifyEmail, pendingVerifyMode);
    if (!res.ok) {
      setVerifyEmailSheetView('error', pendingVerifyEmail, res.error || 'Unable to resend code.', {
        code: res.code,
        mode: pendingVerifyMode,
      });
      return;
    }
    setVerifyEmailSheetView('ready', pendingVerifyEmail, '', { mode: pendingVerifyMode });
    startOtpResendTimer('btn-resend-verify-otp', 60, 'Resend 6-digit code');
    showToast('Verification code sent!', 'success');
  } catch (err) {
    setVerifyEmailSheetView('error', pendingVerifyEmail, formatFriendlyError(err, 'Unable to resend code.'), {
      mode: pendingVerifyMode,
    });
  }
}

export async function submitVerifyEmailOtp(): Promise<void> {
  if (!requireOnline()) return;
  const user = auth.currentUser;
  if (!user || !pendingVerifyEmail) return;
  const codeInput = document.getElementById('verify-email-otp-code') as HTMLInputElement | null;
  const code = (codeInput?.value ?? '').replace(/\D/g, '').trim();
  setPasswordInlineError('verify-email-otp-error', null);

  if (!/^\d{6}$/.test(code)) {
    setPasswordInlineError('verify-email-otp-error', 'Enter the 6-digit verification code.');
    return;
  }

  await runLockedAction('auth:verify-email-otp', async () => {
    try {
      const token = await user.getIdToken();
      const payload =
        pendingVerifyMode === 'account'
          ? {
              action: 'confirm_verify_otp',
              email: pendingVerifyEmail,
              code,
            }
          : {
              action: 'confirm_recovery_otp',
              target: pendingVerifyMode === 'recovery-2fa' ? '2fa' : 'chatlock',
              email: pendingVerifyEmail,
              code,
            };
      const res = await fetch('/.netlify/functions/auth-email-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        email?: string;
        error?: string;
        emailVerifiedAt?: number;
        emailChangeAllowedAt?: number;
      };
      if (!res.ok || !data.ok) {
        setPasswordInlineError('verify-email-otp-error', data.error || 'Incorrect verification code.');
        return;
      }

      const verifiedEmail = data.email || pendingVerifyEmail;
      if (pendingVerifyMode === 'account' && appState.myData) {
        appState.myData.email = verifiedEmail;
        appState.myData.verifiedEmail = verifiedEmail;
        appState.myData.emailVerified = true;
        appState.myData.emailVerifiedAt = Number(data.emailVerifiedAt || Date.now());
        appState.myData.emailChangeAllowedAt = Number(
          data.emailChangeAllowedAt || appState.myData.emailVerifiedAt + 72 * 60 * 60 * 1000,
        );
        await user.getIdToken(true).catch(() => {});
      }
      if (pendingVerifyMode === 'recovery-2fa') {
        twoFactorRecoveryEmailCache = verifiedEmail;
        twoFactorRecoveryEmailVerifiedCache = true;
        syncRecoveryEmailLabels();
      }
      if (pendingVerifyMode === 'recovery-chatlock') {
        chatLockRecoveryEmailCache = verifiedEmail;
        chatLockRecoveryEmailVerifiedCache = true;
        syncRecoveryEmailLabels();
      }
      const modeWas = pendingVerifyMode;
      const cb = pendingVerifyOnSuccess;
      pendingVerifyEmail = '';
      pendingVerifyMode = 'account';
      pendingVerifyOnSuccess = null;
      stopOtpResendTimer('btn-resend-verify-otp', 'Resend 6-digit code');
      setVerifyEmailSheetView('success', verifiedEmail, '', { mode: modeWas });
      cb?.(verifiedEmail);
    } catch (err) {
      setPasswordInlineError('verify-email-otp-error', formatFriendlyError(err, 'Verification failed.'));
    }
  });
}

export async function removeVerifiedAccountEmail(): Promise<boolean> {
  if (!requireOnline()) return false;
  const user = auth.currentUser;
  if (!user) return false;
  const phoneDigits = (appState.myData?.phone || '').replace(/\D/g, '');
  if (!phoneDigits) {
    showToast('Please link a phone number before removing your login email.', 'warning');
    return false;
  }
  try {
    const token = await user.getIdToken();
    const res = await fetch('/.netlify/functions/auth-email-otp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: 'remove_email' }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      showToast(data.error || 'Could not remove email.', 'error');
      return false;
    }
    if (appState.myData) {
      appState.myData.email = '';
      appState.myData.emailVerified = false;
      appState.myData.verifiedEmail = '';
      appState.myData.emailVerifiedAt = 0;
      appState.myData.emailChangeAllowedAt = 0;
    }
    const input = document.getElementById('account-email-input') as HTMLInputElement | null;
    if (input) input.value = '';
    document.getElementById('btn-account-email-remove')?.classList.add('hidden');
    syncTelegramSettingsOverview();
    await user.getIdToken(true).catch(() => {});
    closeBottomSheet('sheet-account-email-verify');
    showToast('Email removed and freed for reuse.', 'success');
    return true;
  } catch (err) {
    showToast(formatFriendlyError(err, 'Could not remove email.'), 'error');
    return false;
  }
}

export function openResetPasscodeSheet(target: 'chatlock' | '2fa'): void {
  activeResetTarget = target;
  const titleEl = document.getElementById('reset-passcode-title');
  const descEl = document.getElementById('reset-passcode-desc');
  const input = document.getElementById('reset-passcode-account-pass') as HTMLInputElement | null;
  if (titleEl) {
    titleEl.textContent = target === '2fa' ? 'Reset 2FA Passcode' : 'Reset Chat Lock Passcode';
  }
  if (descEl) {
    descEl.textContent =
      target === '2fa'
        ? 'Verify your Syphra account password to remove the forgotten 2FA passcode, or send a reset link to your email.'
        : 'Verify your Syphra account password to turn off the forgotten Chat Lock passcode, or send a reset link to your email.';
  }
  if (input) input.value = '';
  setPasswordInlineError('reset-passcode-error', null);
  openBottomSheet('sheet-reset-passcode');
  setTimeout(() => input?.focus(), 60);
}

export async function confirmResetPasscodeWithAccountPassword(): Promise<void> {
  if (!requireOnline()) return;
  const input = document.getElementById('reset-passcode-account-pass') as HTMLInputElement | null;
  const accountPass = input?.value ?? '';
  setPasswordInlineError('reset-passcode-error', null);
  if (!accountPass) {
    setPasswordInlineError('reset-passcode-error', 'Please enter your Syphra account password.');
    return;
  }
  const user = auth.currentUser;
  if (!user) {
    setPasswordInlineError('reset-passcode-error', 'Please sign in again to reset.');
    return;
  }

  const target = activeResetTarget;
  const uid = user.uid;

  await runLockedAction(`security:reset:${target}`, async () => {
    const check = await verifyCurrentUserPassword(accountPass);
    if (!check.ok) {
      setPasswordInlineError('reset-passcode-error', check.error || 'Incorrect account password. Please try again.');
      return;
    }

    const endpoint = target === '2fa' ? '/api/security-2fa' : '/api/security-chatlock';
    const finishReset = () => {
      closeBottomSheet('sheet-reset-passcode');
      if (target === '2fa') {
        if (appState.myData) {
          appState.myData.twoFactorEnabled = false;
          appState.myData.two_factor_pass = null;
        }
        document.getElementById('modal-2fa-verify')?.classList.add('hidden');
        pending2FAResolve?.(true);
        pending2FAResolve = null;
        showToast('2FA passcode reset. You can set a new one in Settings.', 'success');
      } else {
        chatLockEnabledCache = false;
        writeCachedChatLockEnabled(uid, false);
        try {
          localStorage.removeItem(CHATLOCK_LAST_UNLOCK_KEY);
        } catch {
          // ignore
        }
        appState.isChatUnlocked = true;
        appState.chatLockToken = null;
        document.getElementById('modal-chat-lock-verify')?.classList.add('hidden');
        pendingUnlockResolve?.(true);
        pendingUnlockResolve = null;
        showToast('Chat Lock passcode reset. You can set a new one in Settings.', 'success');
      }
      syncSecurityCenterStatusPills();
    };

    try {
      await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({ action: 'resetWithFreshAuth' }),
      });
      finishReset();
    } catch (err) {
      if (isServerUnavailableError(err)) {
        try {
          if (target === '2fa') {
            await update(ref(rtdb, `user_security/${uid}`), {
              twoFactorEnabled: false,
              twoFactorHash: null,
              twoFactorUpdatedAt: Date.now(),
            }).catch(() => undefined);
            await update(ref(rtdb, `users/${uid}`), {
              twoFactorEnabled: false,
              two_factor_pass: null,
            });
          } else {
            await update(ref(rtdb, `user_security/${uid}`), {
              chatLockEnabled: false,
              chatLockHash: null,
              chatLockUpdatedAt: Date.now(),
            });
          }
          finishReset();
          return;
        } catch (fbErr) {
          setPasswordInlineError('reset-passcode-error', formatFriendlyError(fbErr, 'Failed to reset lock.'));
          return;
        }
      }
      setPasswordInlineError('reset-passcode-error', formatFriendlyError(err, 'Failed to reset lock.'));
    }
  });
}

export function sendResetEmailFromPasscodeSheet(): void {
  closeBottomSheet('sheet-reset-passcode');
  const preferred =
    activeResetTarget === '2fa'
      ? twoFactorRecoveryEmailCache || getPublicEmail(auth?.currentUser?.email)
      : chatLockRecoveryEmailCache || getPublicEmail(auth?.currentUser?.email);
  openForgotPasswordSheet(preferred);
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
  setPasswordInlineError('2fa-verify-error', null);
  document.getElementById('modal-2fa-verify')?.classList.remove('hidden');

  return new Promise<boolean>((resolve) => {
    pending2FAResolve = resolve;
  });
}

export async function submit2FAVerification(): Promise<void> {
  const input = document.getElementById('2fa-verify-input') as HTMLInputElement | null;
  const code = input?.value.trim() ?? '';
  setPasswordInlineError('2fa-verify-error', null);
  if (!code) {
    setPasswordInlineError('2fa-verify-error', 'Enter your 2FA passcode.');
    return;
  }

  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  const complete2FA = () => {
    setPasswordInlineError('2fa-verify-error', null);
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
    setPasswordInlineError('2fa-verify-error', 'Incorrect 2FA passcode. Please try again.');
  } catch (err) {
    if (uid && isServerUnavailableError(err)) {
      const sec = await readUserSecurityNode(uid);
      const hash = typeof sec.twoFactorHash === 'string' ? sec.twoFactorHash : '';
      if (hash && (await verifySecretClient(code, hash))) {
        complete2FA();
        return;
      }
      if (!hash && appState.myData?.two_factor_pass && code === String(appState.myData.two_factor_pass)) {
        complete2FA();
        return;
      }
    }
    setPasswordInlineError('2fa-verify-error', 'Incorrect 2FA passcode. Please try again.');
  }
}

export async function logoutFrom2FA(): Promise<void> {
  pending2FAResolve?.(false);
  pending2FAResolve = null;
  await signOut(auth);
  window.location.reload();
}

function syncSecurityCenterStatusPills(): void {
  const chatLockEnabled = Boolean(chatLockEnabledCache);
  const twoFaEnabled = Boolean(appState.myData?.twoFactorEnabled || appState.myData?.two_factor_pass);

  const chatLockPill = document.getElementById('security-chatlock-pill');
  if (chatLockPill) {
    chatLockPill.textContent = chatLockEnabled ? 'On' : 'Off';
    chatLockPill.className = chatLockEnabled
      ? 'px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold'
      : 'px-2.5 py-1 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] text-[11px] font-bold';
  }
  const twoFaPill = document.getElementById('security-2fa-pill');
  if (twoFaPill) {
    twoFaPill.textContent = twoFaEnabled ? 'Enabled' : 'Off';
    twoFaPill.className = twoFaEnabled
      ? 'px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold'
      : 'px-2.5 py-1 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] text-[11px] font-bold';
  }
  const centerBadge = document.getElementById('security-center-status-badge');
  if (centerBadge) {
    const isProtected = chatLockEnabled || twoFaEnabled;
    centerBadge.textContent = isProtected ? 'Protected' : 'Standard';
    centerBadge.className = isProtected
      ? 'px-3 py-1 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold shrink-0'
      : 'px-3 py-1 rounded-full bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] text-[11px] font-bold shrink-0';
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
    const res = await apiFetch<{ ok?: boolean; customToken?: string }>('/api/security-session', {
      method: 'POST',
      body: JSON.stringify({
        action: 'revokeOthers',
        sessionId: getOrCreateSessionId(),
      }),
    });
    if (res?.customToken) {
      await signInWithCustomToken(auth, res.customToken).catch(() => undefined);
    }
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
