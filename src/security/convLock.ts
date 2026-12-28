import { get, ref } from 'firebase/database';
import { appState, BRAND_FALLBACK_ICON } from '../app/state';
import { verifyCurrentUserPassword } from '../auth/auth';
import { closeBottomSheet, openBottomSheet } from '../components/bottomSheet';
import { showToast } from '../components/toast';
import { rtdb } from '../firebase/client';
import { apiFetch } from '../services/api';
import type { ChatSummary } from '../types/models';
import { requireOnline, runLockedAction } from '../utils/network';
import { buildAvatarFallback, escapeHtml, formatFriendlyError, sanitizeUrl } from '../utils/sanitize';

const MAX_LOCKED_CONVERSATIONS = 3;

type ConvLockPickerRow = {
  id: string;
  name: string;
  pfp: string;
  isGroup: boolean;
  lastMsg: string;
};

let convLockOwnerUid = '';
let convLockEnabled = false;
let convLockedIds: string[] = [];
let convLockGateToken = '';
const sessionUnlockedConvIds = new Set<string>();
let pickerRows: ConvLockPickerRow[] = [];
let pendingUnlockCallback: (() => void) | null = null;
let pendingUnlockPartnerId = '';
let statusLoadedForUid = '';

function setInlineErr(elId: string, msg: string | null): void {
  const el = document.getElementById(elId);
  if (!el) return;
  if (!msg) {
    el.textContent = '';
    el.classList.add('hidden');
  } else {
    el.textContent = msg;
    el.classList.remove('hidden');
  }
}

export function resetConversationLockState(): void {
  convLockOwnerUid = '';
  convLockEnabled = false;
  convLockedIds = [];
  convLockGateToken = '';
  sessionUnlockedConvIds.clear();
  pickerRows = [];
  pendingUnlockCallback = null;
  pendingUnlockPartnerId = '';
  statusLoadedForUid = '';
  syncConvLockPrivacyPill();
}

export function getLockedConversationIds(): string[] {
  const uid = appState.myData?.uid || '';
  if (!uid || convLockOwnerUid !== uid || !convLockEnabled) return [];
  return [...convLockedIds];
}

export function isConversationLocked(partnerId: string | null | undefined): boolean {
  const uid = appState.myData?.uid || '';
  if (!uid || !partnerId || partnerId === 'nexgen_broadcast') return false;
  if (convLockOwnerUid !== uid || !convLockEnabled) return false;
  return convLockedIds.includes(partnerId);
}

export function isConversationLockedAndNeedsUnlock(partnerId: string | null | undefined): boolean {
  if (!partnerId) return false;
  if (!isConversationLocked(partnerId)) return false;
  return !sessionUnlockedConvIds.has(partnerId);
}

export function markConversationLockedUiRefresh(): void {
  document.querySelectorAll<HTMLElement>('.sy-chat-list-row').forEach((row) => {
    const pid = row.dataset.chatPartnerId || '';
    const locked = isConversationLocked(pid);
    row.dataset.chatConvLocked = locked ? '1' : '0';
    let badge = row.querySelector<HTMLElement>('[data-conv-lock-badge]');
    if (locked && !badge) {
      const slot = row.querySelector<HTMLElement>('[data-conv-lock-slot]');
      if (slot) {
        slot.innerHTML = `<i data-conv-lock-badge class="fas fa-lock text-[10px] text-amber-400 shrink-0" aria-label="Locked"></i>`;
      }
    } else if (!locked && badge) {
      badge.remove();
    }
  });
}

export function syncConvLockPrivacyPill(): void {
  const pill = document.getElementById('privacy-sub-convlock-status');
  if (!pill) return;
  const uid = appState.myData?.uid || '';
  if (uid && convLockOwnerUid === uid && convLockEnabled) {
    pill.textContent = `${convLockedIds.length}/${MAX_LOCKED_CONVERSATIONS}`;
    pill.className = 'text-xs font-semibold text-emerald-500';
  } else {
    pill.textContent = 'Off';
    pill.className = 'text-xs font-semibold text-blue-500';
  }
}

export async function refreshConversationLockStatus(force = false): Promise<void> {
  const uid = appState.myData?.uid || '';
  if (!uid) return;
  if (!force && statusLoadedForUid === uid && convLockOwnerUid === uid) {
    syncConvLockPrivacyPill();
    return;
  }

  convLockOwnerUid = uid;
  // Fast non-sensitive read from RTDB mirror first so chat list badges paint immediately
  if (rtdb) {
    try {
      const snap = await get(ref(rtdb, `conv_lock_meta/${uid}`));
      if (snap.exists() && appState.myData?.uid === uid) {
        const val = snap.val() as { enabled?: boolean; lockedIds?: Record<string, boolean> } | null;
        convLockEnabled = Boolean(val?.enabled);
        convLockedIds = val?.lockedIds
          ? Object.keys(val.lockedIds).filter((k) => Boolean(val.lockedIds?.[k])).slice(0, MAX_LOCKED_CONVERSATIONS)
          : [];
        syncConvLockPrivacyPill();
        markConversationLockedUiRefresh();
      }
    } catch {
      // ignore if offline or rules not yet deployed
    }
  }

  try {
    const res = await apiFetch<{
      configured?: boolean;
      enabled?: boolean;
      lockedIds?: string[];
    }>('/api/security-convlock', {
      method: 'POST',
      body: JSON.stringify({ action: 'status' }),
    });
    if (appState.myData?.uid !== uid) return;
    convLockOwnerUid = uid;
    convLockEnabled = Boolean(res.enabled);
    convLockedIds = Array.isArray(res.lockedIds)
      ? res.lockedIds.slice(0, MAX_LOCKED_CONVERSATIONS)
      : [];
    statusLoadedForUid = uid;
    syncConvLockPrivacyPill();
    markConversationLockedUiRefresh();
  } catch {
    // Keep RTDB mirror state if server unavailable
  }
}

function syncConvLockSetupMode(mode: 'create' | 'manage' | 'change'): void {
  const manageWrap = document.getElementById('convlock-manage-view');
  const formWrap = document.getElementById('convlock-form-view');
  const titleEl = document.getElementById('convlock-setup-title');
  const subEl = document.getElementById('convlock-setup-sub');
  const countEl = document.getElementById('convlock-manage-count');
  const passEl = document.getElementById('convlock-setup-pass') as HTMLInputElement | null;
  const confEl = document.getElementById('convlock-setup-conf') as HTMLInputElement | null;
  const saveBtn = document.getElementById('btn-convlock-save');

  setInlineErr('convlock-setup-error', null);
  if (passEl) passEl.value = '';
  if (confEl) confEl.value = '';

  if (mode === 'manage') {
    manageWrap?.classList.remove('hidden');
    formWrap?.classList.add('hidden');
    if (titleEl) titleEl.textContent = 'Conversation Lock';
    if (subEl) subEl.textContent = `Active • ${convLockedIds.length} of ${MAX_LOCKED_CONVERSATIONS} chats locked`;
    if (countEl) countEl.textContent = `${convLockedIds.length}/${MAX_LOCKED_CONVERSATIONS}`;
  } else {
    manageWrap?.classList.add('hidden');
    formWrap?.classList.remove('hidden');
    if (titleEl) titleEl.textContent = mode === 'change' ? 'Change Lock Password' : 'Set Conversation Lock';
    if (subEl) subEl.textContent = 'Minimum 6 characters. Any letters, numbers, or symbols allowed.';
    if (saveBtn) saveBtn.textContent = mode === 'change' ? 'Save New Password' : 'Confirm & Choose Chats';
    setTimeout(() => passEl?.focus(), 60);
  }
}

export function openConversationLockFlow(): void {
  const passEl = document.getElementById('convlock-gate-pass') as HTMLInputElement | null;
  if (passEl) passEl.value = '';
  setInlineErr('convlock-gate-error', null);
  openBottomSheet('sheet-convlock-gate');
  setTimeout(() => passEl?.focus(), 60);
}

export function closeConvLockSetupPage(): void {
  document.getElementById('screen-convlock-setup')?.classList.add('hidden');
  setInlineErr('convlock-setup-error', null);
}

export async function verifyConvLockAccountGate(): Promise<void> {
  if (!requireOnline()) return;
  const input = document.getElementById('convlock-gate-pass') as HTMLInputElement | null;
  const password = input?.value ?? '';
  setInlineErr('convlock-gate-error', null);
  if (!password) {
    setInlineErr('convlock-gate-error', 'Please enter your account password.');
    return;
  }

  await runLockedAction('security:convlock-gate', async () => {
    const check = await verifyCurrentUserPassword(password);
    if (!check.ok) {
      setInlineErr('convlock-gate-error', check.error || 'Account password is incorrect.');
      return;
    }
    convLockGateToken = check.gateToken || '';
    if (input) input.value = '';
    closeBottomSheet('sheet-convlock-gate');
    const uid = appState.myData?.uid || '';
    const hasCachedStatus = Boolean(uid && convLockOwnerUid === uid && statusLoadedForUid === uid);
    syncConvLockSetupMode(convLockEnabled ? 'manage' : 'create');
    document.getElementById('screen-convlock-setup')?.classList.remove('hidden');
    void refreshConversationLockStatus(true).then(() => {
      if (document.getElementById('screen-convlock-setup')?.classList.contains('hidden')) return;
      if (!hasCachedStatus) {
        syncConvLockSetupMode(convLockEnabled ? 'manage' : 'create');
      } else if (convLockEnabled) {
        const countEl = document.getElementById('convlock-manage-count');
        const subEl = document.getElementById('convlock-setup-sub');
        if (countEl) countEl.textContent = `${convLockedIds.length}/${MAX_LOCKED_CONVERSATIONS}`;
        if (subEl) subEl.textContent = `Active • ${convLockedIds.length} of ${MAX_LOCKED_CONVERSATIONS} chats locked`;
      }
    });
  });
}

export function switchConvLockToChangePassword(): void {
  syncConvLockSetupMode('change');
}

export async function submitConvLockPassword(): Promise<void> {
  if (!requireOnline()) return;
  const p1 = (document.getElementById('convlock-setup-pass') as HTMLInputElement | null)?.value ?? '';
  const p2 = (document.getElementById('convlock-setup-conf') as HTMLInputElement | null)?.value ?? '';
  setInlineErr('convlock-setup-error', null);

  if (p1.length < 6) {
    setInlineErr('convlock-setup-error', 'Password must be at least 6 characters.');
    return;
  }
  if (p1 !== p2) {
    setInlineErr('convlock-setup-error', 'Passwords do not match.');
    return;
  }

  await runLockedAction('security:convlock-set', async () => {
    try {
      const res = await apiFetch<{ enabled: boolean; lockedIds?: string[] }>('/api/security-convlock', {
        method: 'POST',
        body: JSON.stringify({
          action: 'set',
          password: p1,
          gateToken: convLockGateToken || undefined,
        }),
      });
      convLockOwnerUid = appState.myData?.uid || '';
      convLockEnabled = Boolean(res.enabled);
      convLockedIds = Array.isArray(res.lockedIds)
        ? res.lockedIds.slice(0, MAX_LOCKED_CONVERSATIONS)
        : convLockedIds;
      syncConvLockPrivacyPill();
      markConversationLockedUiRefresh();
      syncConvLockSetupMode('manage');
      showToast('Conversation Lock password saved!', 'success');
      await openConvLockPickerSheet();
    } catch (err) {
      setInlineErr('convlock-setup-error', formatFriendlyError(err, 'Unable to save Conversation Lock right now.'));
    }
  });
}

export async function disableConvLockFromSheet(): Promise<void> {
  if (!requireOnline()) return;
  const input = document.getElementById('convlock-disable-pass') as HTMLInputElement | null;
  const password = input?.value ?? '';
  setInlineErr('convlock-disable-error', null);
  if (!password) {
    setInlineErr('convlock-disable-error', 'Enter your Conversation Lock password to turn it off.');
    return;
  }
  await runLockedAction('security:convlock-disable', async () => {
    try {
      await apiFetch('/api/security-convlock', {
        method: 'POST',
        body: JSON.stringify({ action: 'disable', password }),
      });
      convLockEnabled = false;
      convLockedIds = [];
      sessionUnlockedConvIds.clear();
      if (input) input.value = '';
      syncConvLockPrivacyPill();
      markConversationLockedUiRefresh();
      closeBottomSheet('sheet-convlock-disable');
      closeConvLockSetupPage();
      showToast('Conversation Lock turned off', 'info');
    } catch (err) {
      setInlineErr('convlock-disable-error', formatFriendlyError(err, 'Incorrect Conversation Lock password.'));
    }
  });
}

export function openDisableConvLockConfirmSheet(): void {
  const input = document.getElementById('convlock-disable-pass') as HTMLInputElement | null;
  if (input) input.value = '';
  setInlineErr('convlock-disable-error', null);
  openBottomSheet('sheet-convlock-disable');
  setTimeout(() => input?.focus(), 60);
}

function renderConvLockPickerRows(): void {
  const listEl = document.getElementById('convlock-picker-list');
  const searchEl = document.getElementById('convlock-picker-search') as HTMLInputElement | null;
  if (!listEl) return;

  const q = (searchEl?.value || '').trim().toLowerCase();
  const filtered = pickerRows.filter((row) => !q || row.name.toLowerCase().includes(q));

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="py-12 text-center text-xs font-semibold text-[var(--sy-text-muted)]">No conversations found</div>`;
    return;
  }

  const atLimit = convLockedIds.length >= MAX_LOCKED_CONVERSATIONS;

  listEl.innerHTML = filtered
    .map((row) => {
      const isLocked = convLockedIds.includes(row.id);
      const safePfp = sanitizeUrl(row.pfp, buildAvatarFallback(row.name));
      const btnCls = isLocked
        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
        : atLimit
          ? 'bg-[var(--sy-surface-muted)] text-[var(--sy-text-muted)] border-[var(--sy-border)] opacity-60'
          : 'bg-[var(--sy-bg)] text-[var(--sy-text-secondary)] border-[var(--sy-border)] hover:border-blue-500/50 hover:text-blue-400';

      return `
        <div class="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 rounded-2xl bg-[var(--sy-surface)] border border-[var(--sy-border)]">
          <div class="flex items-center gap-3 min-w-0 flex-1">
            <img src="${escapeHtml(safePfp)}" alt="" class="w-10 h-10 rounded-full object-cover border border-[var(--sy-border)] shrink-0">
            <div class="min-w-0 flex-1">
              <p class="text-[13px] font-extrabold truncate">${escapeHtml(row.name)}</p>
              <p class="text-[10.5px] text-[var(--sy-text-muted)] truncate">${row.isGroup ? 'Group' : 'Chat'}${row.lastMsg ? ` • ${escapeHtml(row.lastMsg)}` : ''}</p>
            </div>
          </div>
          <button
            type="button"
            onclick="toggleConversationLockItem('${escapeHtml(row.id)}')"
            aria-label="${isLocked ? 'Unlock conversation' : 'Lock conversation'}"
            aria-pressed="${isLocked ? 'true' : 'false'}"
            class="h-9 px-3 rounded-xl border text-[11px] font-extrabold flex items-center gap-1.5 shrink-0 active:scale-95 transition ${btnCls}"
          >
            <i class="fas ${isLocked ? 'fa-lock' : 'fa-lock-open'} text-[11px]"></i>
            <span>${isLocked ? 'Locked' : 'Lock'}</span>
          </button>
        </div>`;
    })
    .join('');
}

export function filterConvLockPicker(): void {
  renderConvLockPickerRows();
}

export async function openConvLockPickerSheet(): Promise<void> {
  const myUid = appState.myData?.uid;
  const listEl = document.getElementById('convlock-picker-list');
  const searchEl = document.getElementById('convlock-picker-search') as HTMLInputElement | null;
  if (!myUid || !listEl || !rtdb) return;

  if (searchEl) searchEl.value = '';
  if (pickerRows.length > 0) {
    renderConvLockPickerRows();
  } else {
    listEl.innerHTML = `<div class="py-10 flex justify-center"><span class="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></span></div>`;
  }
  openBottomSheet('sheet-convlock-picker');

  try {
    const snap = await get(ref(rtdb, `user_chats/${myUid}`));
    const raw = (snap.exists() ? snap.val() : {}) as Record<string, Partial<ChatSummary>>;
    pickerRows = Object.entries(raw)
      .filter(([id, val]) => id !== 'nexgen_broadcast' && val && (val.lastMsg || Number(val.time || 0) > 0))
      .sort((a, b) => Number(b[1]?.time || 0) - Number(a[1]?.time || 0))
      .map(([id, val]) => ({
        id,
        name: (val.name || (id.startsWith('-') ? 'Group' : 'Chat')).trim(),
        pfp: val.pfp || BRAND_FALLBACK_ICON,
        isGroup: id.startsWith('-'),
        lastMsg: (val.lastMsg || '').trim(),
      }));
    renderConvLockPickerRows();
  } catch {
    if (pickerRows.length === 0) {
      listEl.innerHTML = `<div class="py-10 text-center text-xs text-rose-400">Unable to load conversations.</div>`;
    }
  }
}

export async function toggleConversationLockItem(partnerId: string): Promise<void> {
  if (!partnerId || !requireOnline()) return;
  const isCurrentlyLocked = convLockedIds.includes(partnerId);
  const nextLocked = !isCurrentlyLocked;

  if (nextLocked && convLockedIds.length >= MAX_LOCKED_CONVERSATIONS) {
    showToast(`Maximum ${MAX_LOCKED_CONVERSATIONS} conversations can be locked.`, 'warning');
    return;
  }

  await runLockedAction(`security:convlock-toggle:${partnerId}`, async () => {
    try {
      const res = await apiFetch<{ lockedIds?: string[] }>('/api/security-convlock', {
        method: 'POST',
        body: JSON.stringify({
          action: 'toggle',
          partnerId,
          locked: nextLocked,
          gateToken: convLockGateToken || undefined,
        }),
      });
      convLockedIds = Array.isArray(res.lockedIds)
        ? res.lockedIds.slice(0, MAX_LOCKED_CONVERSATIONS)
        : nextLocked
          ? [...convLockedIds, partnerId].slice(0, MAX_LOCKED_CONVERSATIONS)
          : convLockedIds.filter((id) => id !== partnerId);
      if (!nextLocked) sessionUnlockedConvIds.delete(partnerId);
      syncConvLockPrivacyPill();
      markConversationLockedUiRefresh();
      renderConvLockPickerRows();
      showToast(nextLocked ? 'Conversation locked' : 'Conversation unlocked', nextLocked ? 'success' : 'info');
    } catch (err) {
      showToast(formatFriendlyError(err, 'Unable to update conversation lock right now.'), 'error');
    }
  });
}

export function promptUnlockConversation(partnerId: string, partnerName: string, onUnlocked: () => void): void {
  pendingUnlockPartnerId = partnerId;
  pendingUnlockCallback = onUnlocked;
  const input = document.getElementById('convlock-unlock-pass') as HTMLInputElement | null;
  const nameEl = document.getElementById('convlock-unlock-name');
  if (input) input.value = '';
  if (nameEl) nameEl.textContent = partnerName || 'Locked Conversation';
  setInlineErr('convlock-unlock-error', null);
  openBottomSheet('sheet-convlock-unlock');
  setTimeout(() => input?.focus(), 60);
}

export async function submitUnlockConversation(): Promise<void> {
  if (!requireOnline()) return;
  const input = document.getElementById('convlock-unlock-pass') as HTMLInputElement | null;
  const password = input?.value ?? '';
  setInlineErr('convlock-unlock-error', null);
  if (!password) {
    setInlineErr('convlock-unlock-error', 'Enter your Conversation Lock password.');
    return;
  }

  await runLockedAction('security:convlock-unlock', async () => {
    try {
      const res = await apiFetch<{ verified?: boolean }>('/api/security-convlock', {
        method: 'POST',
        body: JSON.stringify({ action: 'verify', password }),
      });
      if (!res.verified) {
        setInlineErr('convlock-unlock-error', 'Incorrect password. Please try again.');
        return;
      }
      if (pendingUnlockPartnerId) {
        sessionUnlockedConvIds.add(pendingUnlockPartnerId);
      }
      const cb = pendingUnlockCallback;
      pendingUnlockCallback = null;
      pendingUnlockPartnerId = '';
      if (input) input.value = '';
      closeBottomSheet('sheet-convlock-unlock');
      cb?.();
    } catch (err) {
      setInlineErr('convlock-unlock-error', formatFriendlyError(err, 'Unable to verify password right now.'));
    }
  });
}

export function cancelUnlockConversation(): void {
  pendingUnlockCallback = null;
  pendingUnlockPartnerId = '';
  closeBottomSheet('sheet-convlock-unlock');
}
