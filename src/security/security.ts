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

function buildDeviceLabel(): string {
  const ua = navigator.userAgent || 'Browser';
  const mobile = /Android|iPhone|iPad|Mobile/i.test(ua) ? 'Mobile' : 'Desktop';
  let browser = 'Web Browser';
  if (ua.includes('Edg')) browser = 'Edge';
  else if (ua.includes('Chrome')) browser = 'Chrome';
  else if (ua.includes('Firefox')) browser = 'Firefox';
  else if (ua.includes('Safari')) browser = 'Safari';
  return `${browser} on ${mobile}`;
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
  try {
    await apiFetch('/api/security-session', {
      method: 'POST',
      body: JSON.stringify({
        action: 'register',
        sessionId,
        deviceLabel: buildDeviceLabel(),
        platform: navigator.platform || 'web',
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

export async function openSecurityCenter(): Promise<void> {
  document.getElementById('screen-security-center')?.classList.remove('hidden');
  const scrollWrap = document.getElementById('security-center-scroll');
  if (scrollWrap) scrollWrap.scrollTop = 0;
  await Promise.all([loadActiveSessions(), loadSecurityEvents(), loadBlockedUsersList()]);
}

async function loadActiveSessions(): Promise<void> {
  const container = document.getElementById('security-sessions-list');
  const uid = appState.myData?.uid;
  if (!container || !uid) return;
  container.innerHTML = `<p class="text-[var(--sy-text-muted)]">Loading active sessions...</p>`;

  try {
    const res = await apiFetch<{ sessions: UserSessionRecord[] }>('/api/security-session', {
      method: 'POST',
      body: JSON.stringify({ action: 'list' }),
    });
    renderSessionsList(container, res.sessions || []);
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
      renderSessionsList(container, list);
    } catch {
      container.innerHTML = `<p class="text-[var(--sy-text-muted)]">Current device: ${escapeHtml(buildDeviceLabel())}</p>`;
    }
  }
}

function renderSessionsList(container: HTMLElement, sessions: UserSessionRecord[]): void {
  const currentId = getOrCreateSessionId();
  const active = sessions.filter((s) => !s.revoked);
  if (active.length === 0) {
    container.innerHTML = `
      <div class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] flex items-center justify-between gap-2">
        <div class="min-w-0">
          <p class="font-bold truncate">${escapeHtml(buildDeviceLabel())} <span class="text-emerald-500 text-[10px] ml-1">(This Device)</span></p>
          <p class="text-[10px] text-[var(--sy-text-muted)]">Active now</p>
        </div>
        <span class="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
      </div>`;
    return;
  }

  container.innerHTML = active
    .map((s) => {
      const isCurrent = s.sessionId === currentId;
      return `
        <div class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] flex items-center justify-between gap-2">
          <div class="min-w-0">
            <p class="font-bold truncate">${escapeHtml(s.deviceLabel)} ${isCurrent ? '<span class="text-emerald-500 text-[10px] ml-1">(This Device)</span>' : ''}</p>
            <p class="text-[10px] text-[var(--sy-text-muted)]">Active ${escapeHtml(getRelativeTimeString(s.lastActiveAt))}</p>
          </div>
          <span class="w-2 h-2 rounded-full ${isCurrent ? 'bg-emerald-500' : 'bg-blue-500'} shrink-0"></span>
        </div>`;
    })
    .join('');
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
      container.innerHTML = `<p class="text-[var(--sy-text-muted)]">No recent security events.</p>`;
      return;
    }
    container.innerHTML = snap.docs
      .map((d) => {
        const ev = d.data() as SecurityEventRecord;
        return `
          <div class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] flex items-center justify-between gap-2">
            <span class="font-semibold truncate">${escapeHtml(ev.summary)}</span>
            <span class="text-[10px] text-[var(--sy-text-muted)] shrink-0">${escapeHtml(getRelativeTimeString(ev.createdAt))}</span>
          </div>`;
      })
      .join('');
  } catch {
    container.innerHTML = `<p class="text-[var(--sy-text-muted)]">Security event log ready once connected.</p>`;
  }
}

async function loadBlockedUsersList(): Promise<void> {
  const container = document.getElementById('security-blocked-users-list');
  const uid = appState.myData?.uid;
  if (!container || !uid) return;

  try {
    const snap = await get(ref(rtdb, `blocks/${uid}`));
    if (!snap.exists()) {
      container.innerHTML = `<p class="text-[var(--sy-text-muted)]">No blocked users.</p>`;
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
        const name = profile?.name || 'Syphra User';
        const avatar = sanitizeUrl(profile?.pfp, buildAvatarFallback(name));
        return `
          <div class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <img src="${escapeHtml(avatar)}" alt="" class="w-8 h-8 rounded-full object-cover">
              <span class="font-bold truncate">${escapeHtml(name)}</span>
            </div>
            <button type="button" data-unblock-uid="${escapeHtml(targetUid)}" class="px-3 py-1 rounded-lg bg-blue-600/15 text-blue-500 text-[10px] font-bold">Unblock</button>
          </div>`;
      })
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
