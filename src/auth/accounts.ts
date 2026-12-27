import { signInWithCustomToken, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { appState } from '../app/state';
import { openConfirmSheet } from '../components/confirmModal';
import { showToast } from '../components/toast';
import { auth } from '../firebase/client';
import { apiFetch } from '../services/api';
import type { UserProfile } from '../types/models';
import {
  buildAvatarFallback,
  escapeHtml,
  formatFriendlyError,
  getPublicEmail,
  getVerifiedBadgeMarkup,
  sanitizeUrl,
} from '../utils/sanitize';
import { resolveLoginEmailFromIdentifier, signInWithServerAccount } from './auth';

const linkedSessionUids = new Set<string>();

export const MAX_SAVED_ACCOUNTS = 3;
export const SAVED_ACCOUNTS_STORAGE_KEY = 'syphra_saved_accounts';

export interface SavedAccountEntry {
  uid: string;
  name: string;
  username: string;
  phone?: string;
  email: string;
  /** Internal auth login identifier for phone-registered accounts (never displayed in UI). */
  loginEmail?: string;
  pfp: string;
  isVerified?: boolean;
  lastUsedAt: number;
}

export function readSavedAccounts(): SavedAccountEntry[] {
  try {
    const raw = localStorage.getItem(SAVED_ACCOUNTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is SavedAccountEntry =>
        Boolean(item && typeof item === 'object' && typeof (item as SavedAccountEntry).uid === 'string'),
      )
      .slice(0, MAX_SAVED_ACCOUNTS);
  } catch {
    return [];
  }
}

function writeSavedAccounts(list: SavedAccountEntry[]): void {
  try {
    localStorage.setItem(SAVED_ACCOUNTS_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_SAVED_ACCOUNTS)));
  } catch {
    // ignore storage quota errors
  }
  syncSavedAccountsBadge();
}

export function syncSavedAccountsBadge(): void {
  const list = readSavedAccounts();
  const badgeEl = document.getElementById('settings-accounts-badge');
  if (badgeEl) {
    badgeEl.textContent = `${list.length}/${MAX_SAVED_ACCOUNTS}`;
  }
  const countEl = document.getElementById('accounts-page-count');
  if (countEl) {
    countEl.textContent = `${list.length} of ${MAX_SAVED_ACCOUNTS} accounts saved`;
  }
  const addBtn = document.getElementById('btn-add-account-toggle') as HTMLButtonElement | null;
  if (addBtn) {
    const atLimit = list.length >= MAX_SAVED_ACCOUNTS;
    addBtn.classList.toggle('opacity-55', atLimit);
  }
  renderSettingsTopAccounts();
  renderAccountSubPageAccounts();
}

export function renderSettingsTopAccounts(): void {
  const listEl = document.getElementById('settings-top-accounts-list');
  if (!listEl) return;
  const activeProfile = appState.myData;
  const saved = readSavedAccounts();
  const activeUid = activeProfile?.uid || '';

  const entries: SavedAccountEntry[] = [...saved];
  if (activeProfile?.uid && !entries.some((a) => a.uid === activeProfile.uid)) {
    entries.unshift({
      uid: activeProfile.uid,
      name: (activeProfile.name || activeProfile.username || '').trim(),
      username: (activeProfile.username || '').trim(),
      phone: (activeProfile.phone || auth?.currentUser?.phoneNumber || '').trim(),
      email: getPublicEmail(activeProfile.email) || getPublicEmail(auth?.currentUser?.email),
      loginEmail: (auth?.currentUser?.email || activeProfile.email || '').trim(),
      pfp: sanitizeUrl(activeProfile.pfp),
      isVerified: Boolean(activeProfile.isVerified),
      lastUsedAt: Date.now(),
    });
  }

  if (entries.length === 0) {
    listEl.innerHTML = `<p class="px-4 py-3 text-xs font-semibold text-[var(--sy-text-muted)]">No active account.</p>`;
    return;
  }

  listEl.innerHTML = entries
    .slice(0, MAX_SAVED_ACCOUNTS)
    .map((acc) => {
      const isCurrent = acc.uid === activeUid;
      const displayName = acc.name || acc.username || getPublicEmail(acc.email) || 'Account';
      const avatar = sanitizeUrl(acc.pfp, buildAvatarFallback(displayName));
      const badge = acc.isVerified ? getVerifiedBadgeMarkup(13) : '';
      const actionAttr = isCurrent
        ? `onclick="openSettingsSubPage('screen-settings-account')"`
        : `onclick="promptSwitchAccount('${escapeHtml(acc.uid)}')"`;
      return `
        <button type="button" ${actionAttr} class="w-full min-h-[56px] px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div class="flex items-center gap-3 min-w-0">
            <img src="${escapeHtml(avatar)}" alt="" class="w-9 h-9 rounded-full object-cover border border-[var(--sy-border)] shrink-0">
            <span class="text-sm font-bold text-[var(--sy-text)] truncate flex items-center gap-1">${escapeHtml(displayName)}${badge}</span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            ${
              isCurrent
                ? `<span class="px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-500 text-[10.5px] font-extrabold">Current</span>`
                : ''
            }
            <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)]"></i>
          </div>
        </button>`;
    })
    .join('');
}

export function renderAccountSubPageAccounts(): void {
  const listEl = document.getElementById('account-page-saved-list');
  if (!listEl) return;
  const activeProfile = appState.myData;
  const saved = readSavedAccounts();
  const activeUid = activeProfile?.uid || '';

  const entries: SavedAccountEntry[] = [...saved];
  if (activeProfile?.uid && !entries.some((a) => a.uid === activeProfile.uid)) {
    entries.unshift({
      uid: activeProfile.uid,
      name: (activeProfile.name || activeProfile.username || '').trim(),
      username: (activeProfile.username || '').trim(),
      phone: (activeProfile.phone || auth?.currentUser?.phoneNumber || '').trim(),
      email: getPublicEmail(activeProfile.email) || getPublicEmail(auth?.currentUser?.email),
      loginEmail: (auth?.currentUser?.email || activeProfile.email || '').trim(),
      pfp: sanitizeUrl(activeProfile.pfp),
      isVerified: Boolean(activeProfile.isVerified),
      lastUsedAt: Date.now(),
    });
  }

  listEl.innerHTML = entries
    .slice(0, MAX_SAVED_ACCOUNTS)
    .map((acc) => {
      const isCurrent = acc.uid === activeUid;
      const displayName = acc.name || acc.username || getPublicEmail(acc.email) || 'Account';
      const avatar = sanitizeUrl(acc.pfp, buildAvatarFallback(displayName));
      const badge = acc.isVerified ? getVerifiedBadgeMarkup(13) : '';
      return `
        <button type="button" ${isCurrent ? '' : `onclick="promptSwitchAccount('${escapeHtml(acc.uid)}')"`} class="w-full min-h-[52px] px-4 py-2.5 flex items-center justify-between gap-3 text-left ${isCurrent ? 'cursor-default' : 'hover:bg-[var(--sy-surface-muted)]'} transition">
          <div class="flex items-center gap-3 min-w-0">
            <img src="${escapeHtml(avatar)}" alt="" class="w-8 h-8 rounded-full object-cover border border-[var(--sy-border)] shrink-0">
            <span class="text-sm font-bold text-[var(--sy-text)] truncate flex items-center gap-1">${escapeHtml(displayName)}${badge}</span>
          </div>
          ${
            isCurrent
              ? `<span class="px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-500 text-[10.5px] font-extrabold shrink-0">Current</span>`
              : `<i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>`
          }
        </button>`;
    })
    .join('');
}

export function closeProfileAccountPopover(): void {
  document.getElementById('profile-accounts-popover')?.classList.add('hidden');
}

export function openProfileAccountPopover(): void {
  const popover = document.getElementById('profile-accounts-popover');
  const listEl = document.getElementById('profile-accounts-popover-list');
  if (!popover || !listEl) return;

  if (appState.myData) registerCurrentAccountInSwitcher(appState.myData);
  const accounts = readSavedAccounts();
  const activeUid = appState.myData?.uid || '';

  listEl.innerHTML = accounts
    .slice(0, MAX_SAVED_ACCOUNTS)
    .map((acc) => {
      const isCurrent = acc.uid === activeUid;
      const displayName = acc.name || acc.username || getPublicEmail(acc.email) || 'Account';
      const avatar = sanitizeUrl(acc.pfp, buildAvatarFallback(displayName));
      return `
        <button type="button" onclick="closeProfileAccountPopover(); ${isCurrent ? `switchTab('profile')` : `promptSwitchAccount('${escapeHtml(acc.uid)}')`}" class="w-full px-4 py-2.5 flex items-center justify-between gap-2.5 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div class="flex items-center gap-2.5 min-w-0">
            <img src="${escapeHtml(avatar)}" alt="" class="w-8 h-8 rounded-full object-cover border border-[var(--sy-border)] shrink-0">
            <span class="text-sm font-bold truncate">${escapeHtml(displayName)}</span>
          </div>
          ${isCurrent ? `<i class="fas fa-check text-blue-500 text-xs shrink-0"></i>` : ''}
        </button>`;
    })
    .join('');

  popover.classList.remove('hidden');
}

let profileLongPressBound = false;
export function bindProfileTabLongPress(): void {
  if (profileLongPressBound || typeof document === 'undefined') return;
  const navProfile = document.getElementById('nav-profile');
  if (!navProfile) return;
  profileLongPressBound = true;

  let pressTimer: ReturnType<typeof setTimeout> | null = null;
  let longPressed = false;

  const cancelPress = () => {
    if (pressTimer) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
  };

  navProfile.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    longPressed = false;
    cancelPress();
    pressTimer = setTimeout(() => {
      longPressed = true;
      pressTimer = null;
      openProfileAccountPopover();
    }, 420);
  });

  navProfile.addEventListener('pointerup', cancelPress);
  navProfile.addEventListener('pointerleave', cancelPress);
  navProfile.addEventListener('pointercancel', cancelPress);

  navProfile.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    cancelPress();
    longPressed = true;
    openProfileAccountPopover();
  });

  navProfile.addEventListener(
    'click',
    (e) => {
      if (longPressed) {
        e.preventDefault();
        e.stopPropagation();
        longPressed = false;
      }
    },
    true,
  );
}

export function registerCurrentAccountInSwitcher(profile: UserProfile | null | undefined): void {
  if (!profile?.uid) return;
  const existing = readSavedAccounts();
  const entry: SavedAccountEntry = {
    uid: profile.uid,
    name: (profile.name || profile.username || '').trim(),
    username: (profile.username || '').trim(),
    phone: (profile.phone || auth?.currentUser?.phoneNumber || '').trim(),
    email: getPublicEmail(profile.email) || getPublicEmail(auth?.currentUser?.email),
    loginEmail: (auth?.currentUser?.email || profile.email || '').trim(),
    pfp: sanitizeUrl(profile.pfp),
    isVerified: Boolean(profile.isVerified),
    lastUsedAt: Date.now(),
  };

  const idx = existing.findIndex((a) => a.uid === profile.uid);
  if (idx >= 0) {
    existing[idx] = { ...existing[idx], ...entry };
    writeSavedAccounts(existing);
  } else if (existing.length < MAX_SAVED_ACCOUNTS) {
    writeSavedAccounts([entry, ...existing]);
  } else {
    syncSavedAccountsBadge();
  }

  if (auth?.currentUser?.uid === profile.uid && !linkedSessionUids.has(profile.uid)) {
    linkedSessionUids.add(profile.uid);
    void apiFetch('/api/security-accounts', {
      method: 'POST',
      body: JSON.stringify({ action: 'link' }),
    }).catch(() => {
      linkedSessionUids.delete(profile.uid);
    });
  }
}

export function renderSavedAccountsList(): void {
  const listEl = document.getElementById('saved-accounts-list');
  if (!listEl) return;
  const accounts = readSavedAccounts();
  const activeUid = appState.myData?.uid || '';

  syncSavedAccountsBadge();

  if (accounts.length === 0) {
    listEl.innerHTML = `<p class="px-4 py-8 text-center text-xs font-semibold text-[var(--sy-text-muted)]">No saved accounts yet.</p>`;
    return;
  }

  listEl.innerHTML = accounts
    .map((acc) => {
      const isActive = acc.uid === activeUid;
      const publicEmail = getPublicEmail(acc.email);
      const displayName = acc.name || acc.username || publicEmail || 'Account';
      const resolvedPhone =
        (acc.phone || '').trim() ||
        (isActive ? (appState.myData?.phone || auth?.currentUser?.phoneNumber || '').trim() : '');
      const subtitle = resolvedPhone || 'No mobile number';
      const avatar = sanitizeUrl(acc.pfp, buildAvatarFallback(displayName));
      const badge = acc.isVerified ? getVerifiedBadgeMarkup(13) : '';
      return `
        <div class="px-4 py-3.5 flex items-center justify-between gap-3 bg-[var(--sy-surface)]">
          <div class="flex items-center gap-3 min-w-0 flex-1">
            <div class="relative shrink-0">
              <img src="${escapeHtml(avatar)}" alt="" class="w-11 h-11 rounded-full object-cover border border-[var(--sy-border)]">
              ${isActive ? `<span class="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-emerald-500 border-2 border-[var(--sy-surface)] flex items-center justify-center"><i class="fas fa-check text-[8px] text-white"></i></span>` : ''}
            </div>
            <div class="min-w-0">
              <p class="text-sm font-extrabold text-[var(--sy-text)] truncate flex items-center gap-1">${escapeHtml(displayName)}${badge}</p>
              <p class="text-[11px] font-semibold text-[var(--sy-text-muted)] truncate">${escapeHtml(subtitle)}</p>
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            ${
              isActive
                ? `<span class="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-500 text-[10.5px] font-extrabold">Active</span>`
                : `<button type="button" onclick="promptSwitchAccount('${escapeHtml(acc.uid)}')" class="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-extrabold active:scale-95 transition">Switch</button>`
            }
            ${
              !isActive
                ? `<button type="button" onclick="removeSavedAccount('${escapeHtml(acc.uid)}')" aria-label="Remove account" class="w-8 h-8 rounded-xl hover:bg-red-500/10 text-[var(--sy-text-muted)] hover:text-red-500 flex items-center justify-center transition"><i class="fas fa-trash-alt text-xs"></i></button>`
                : ''
            }
          </div>
        </div>`;
    })
    .join('');
}

export function openAccountsSubPage(): void {
  if (appState.myData) registerCurrentAccountInSwitcher(appState.myData);
  renderSavedAccountsList();
  hideAddAccountForm();
  document.getElementById('screen-settings-accounts')?.classList.remove('hidden');
}

export function closeAccountsSubPage(): void {
  hideAddAccountForm();
  document.getElementById('screen-settings-accounts')?.classList.add('hidden');
}

export function showAddAccountForm(prefillEmail = '', heading = 'Add Account'): void {
  const accounts = readSavedAccounts();
  if (!prefillEmail && accounts.length >= MAX_SAVED_ACCOUNTS) {
    showToast(`Maximum ${MAX_SAVED_ACCOUNTS} accounts can be added.`, 'warning');
    return;
  }
  const wrap = document.getElementById('add-account-form-wrap');
  const titleEl = document.getElementById('add-account-form-title');
  const emailInput = document.getElementById('add-account-email') as HTMLInputElement | null;
  const passInput = document.getElementById('add-account-password') as HTMLInputElement | null;
  const errEl = document.getElementById('add-account-error');
  if (titleEl) titleEl.textContent = heading;
  if (emailInput) emailInput.value = prefillEmail;
  if (passInput) passInput.value = '';
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
  wrap?.classList.remove('hidden');
  setTimeout(() => (prefillEmail ? passInput?.focus() : emailInput?.focus()), 80);
}

export function hideAddAccountForm(): void {
  document.getElementById('add-account-form-wrap')?.classList.add('hidden');
  const errEl = document.getElementById('add-account-error');
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
}

export async function promptSwitchAccount(uid: string): Promise<void> {
  const target = readSavedAccounts().find((a) => a.uid === uid);
  if (!target) return;
  if (target.uid === appState.myData?.uid) {
    showToast('This account is already active.', 'info');
    return;
  }
  closeProfileAccountPopover();

  // Attempt instant passwordless switch via server-signed HttpOnly session ring cookie
  showToast('Switching account...', 'loading', { durationMs: 12_000 });
  try {
    const res = await apiFetch<{ ok: boolean; customToken?: string }>('/api/security-accounts', {
      method: 'POST',
      body: JSON.stringify({ action: 'switch', targetUid: target.uid }),
    });
    if (res.ok && res.customToken && auth) {
      if (appState.myData) registerCurrentAccountInSwitcher(appState.myData);
      appState.listeners.clearAll();
      await signInWithCustomToken(auth, res.customToken);
      closeAccountsSubPage();
      showToast('Account switched!', 'success');
      return;
    }
  } catch {
    // Fallback to password sign-in only if this device hasn't linked the target account yet
    showToast('Enter password to switch to this account.', 'info', { durationMs: 2600 });
  }

  openAccountsSubPage();
  const prefill = getPublicEmail(target.email) || (target.username ? `@${target.username}` : '');
  showAddAccountForm(prefill, `Switch to ${target.name || target.username || 'Account'}`);
}

export async function removeSavedAccount(uid: string): Promise<void> {
  if (uid === appState.myData?.uid) {
    showToast('Cannot remove the currently active account.', 'warning');
    return;
  }
  const confirmed = await openConfirmSheet({
    title: 'Remove Saved Account',
    message: 'This removes the account from your quick switcher list on this device.',
    confirmLabel: 'Remove',
    destructive: true,
  });
  if (!confirmed) return;
  const next = readSavedAccounts().filter((a) => a.uid !== uid);
  writeSavedAccounts(next);
  renderSavedAccountsList();
  void apiFetch('/api/security-accounts', {
    method: 'POST',
    body: JSON.stringify({ action: 'unlink', targetUid: uid }),
  }).catch(() => undefined);
  showToast('Account removed from switcher.', 'info');
}

export async function submitAddOrSwitchAccount(): Promise<void> {
  const emailEl = document.getElementById('add-account-email') as HTMLInputElement | null;
  const passEl = document.getElementById('add-account-password') as HTMLInputElement | null;
  const errEl = document.getElementById('add-account-error');
  const submitBtn = document.getElementById('btn-submit-add-account') as HTMLButtonElement | null;
  const identifier = (emailEl?.value || '').trim();
  const password = passEl?.value || '';

  const showErr = (msg: string) => {
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    }
  };

  if (!identifier || !password) {
    showErr('Enter your email, username, or phone number and password.');
    return;
  }

  const existing = readSavedAccounts();
  const cleanHandle = identifier.replace(/^@+/, '').toLowerCase();
  const matchedSaved = existing.find(
    (a) =>
      getPublicEmail(a.email).toLowerCase() === identifier.toLowerCase() ||
      (a.username && a.username.toLowerCase() === cleanHandle) ||
      (a.loginEmail && a.loginEmail.toLowerCase() === identifier.toLowerCase()),
  );
  if (!matchedSaved && existing.length >= MAX_SAVED_ACCOUNTS) {
    showErr(`Maximum ${MAX_SAVED_ACCOUNTS} accounts reached. Remove one first.`);
    showToast(`Maximum ${MAX_SAVED_ACCOUNTS} accounts allowed.`, 'warning');
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Signing in...';
  }
  showToast('Switching account...', 'loading', { durationMs: 12_000 });

  try {
    if (appState.myData) registerCurrentAccountInSwitcher(appState.myData);

    const serverLogin = await signInWithServerAccount(identifier, password);
    if (serverLogin.status === 'ok') {
      linkedSessionUids.delete(serverLogin.user.uid);
      appState.listeners.clearAll();
      closeAccountsSubPage();
      showToast('Account switched!', 'success');
      return;
    }
    if (serverLogin.status === 'error') {
      showErr(serverLogin.message);
      showToast(serverLogin.message, 'error');
      return;
    }

    let candidates: string[] = [];
    if (matchedSaved?.loginEmail) candidates.push(matchedSaved.loginEmail);
    const resolved = await resolveLoginEmailFromIdentifier(identifier);
    if (resolved.ok) {
      for (const e of [resolved.loginEmail, ...(resolved.fallbackEmails || [])]) {
        if (e && !candidates.includes(e)) candidates.push(e);
      }
    } else if (candidates.length === 0) {
      showErr(resolved.error);
      showToast(resolved.error, 'error');
      return;
    }

    await signOut(auth).catch(() => undefined);
    let lastErr: unknown = null;
    for (const authEmail of candidates) {
      try {
        const cred = await signInWithEmailAndPassword(auth, authEmail, password);
        if (cred.user) {
          linkedSessionUids.delete(cred.user.uid);
          appState.listeners.clearAll();
          closeAccountsSubPage();
          showToast('Account switched!', 'success');
          return;
        }
      } catch (err) {
        lastErr = err;
        const code = (err as { code?: string })?.code || '';
        if (code !== 'auth/user-not-found' && code !== 'auth/invalid-credential') {
          break;
        }
      }
    }
    throw lastErr || new Error('Unable to sign in to that account.');
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const msg =
      code === 'auth/invalid-credential' || code === 'auth/wrong-password'
        ? 'Incorrect login details or password.'
        : code === 'auth/too-many-requests'
          ? 'Too many attempts. Try again shortly.'
          : formatFriendlyError(err, 'Unable to sign in to that account.');
    showErr(msg);
    showToast(msg, 'error');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Continue';
    }
  }
}
