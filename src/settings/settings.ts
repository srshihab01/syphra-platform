import { get, push, ref, update } from 'firebase/database';
import { appState } from '../app/state';
import { openConfirmSheet } from '../components/confirmModal';
import {
  registerCustomSelectHandler,
  setCustomSelectValue,
  syncAllCustomSelectLabels,
} from '../components/customSelect';
import { showToast } from '../components/toast';
import { rtdb } from '../firebase/client';
import { openNotificationsPage, pushAppNotification } from '../notifications/notifications';
import { openInfoPage, openReportPage, openSupportPage } from '../pages/subpages';
import { isHomeFollowButtonEnabled, syncHomeFollowButtonVisibility } from '../posts/posts';
import {
  challengePasscodeSecurity,
  open2FASetupModal,
  openPrivacySecurityModal,
  openSecurityCenter,
} from '../security/security';
import { applyAppTheme, getElementCenter, getSavedTheme } from '../styles/theme';
import type { ProfileVisibility } from '../types/models';
import { requireOnline, runLockedAction } from '../utils/network';

export type SettingsSubPageId =
  | 'screen-settings-account'
  | 'screen-settings-verification'
  | 'screen-settings-notifications'
  | 'screen-settings-privacy'
  | 'screen-settings-appearance'
  | 'screen-settings-storage'
  | 'screen-settings-collections'
  | 'screen-settings-faq';

export const SETTINGS_SUBPAGE_IDS: SettingsSubPageId[] = [
  'screen-settings-account',
  'screen-settings-verification',
  'screen-settings-notifications',
  'screen-settings-privacy',
  'screen-settings-appearance',
  'screen-settings-storage',
  'screen-settings-collections',
  'screen-settings-faq',
];

export function syncTelegramSettingsOverview(): void {
  const user = appState.myData;
  const theme = getSavedTheme();
  const isInvisible = typeof localStorage !== 'undefined' && localStorage.getItem('statusInvisible') === 'true';
  const notifSounds = typeof localStorage === 'undefined' || localStorage.getItem('syphra_notif_sounds') !== 'false';
  const notifAlerts = typeof localStorage === 'undefined' || localStorage.getItem('syphra_notif_alerts') !== 'false';
  const enterToSend = typeof localStorage === 'undefined' || localStorage.getItem('syphra_enter_sends') !== 'false';
  const selfDestruct = typeof localStorage !== 'undefined' && localStorage.getItem('syphra_secure_destruct') === 'true';
  const readReceipts = typeof localStorage === 'undefined' || localStorage.getItem('syphra_read_receipts') !== 'false';
  const dataSaver = typeof localStorage !== 'undefined' && localStorage.getItem('syphra_data_saver') === 'true';

  if (user) {
    // Account sub-page details
    const accName = document.getElementById('set-acc-name');
    const accUsername = document.getElementById('set-acc-username');
    const accPhone = document.getElementById('set-acc-phone');
    const accEmail = document.getElementById('set-acc-email');
    const accBio = document.getElementById('set-acc-bio');
    if (accName) accName.textContent = user.name || 'Not set';
    if (accUsername) accUsername.textContent = user.username ? `@${user.username}` : 'Not set';
    if (accPhone) accPhone.textContent = user.phone || 'Not set';
    if (accEmail) accEmail.textContent = user.email || 'Not set';
    if (accBio) accBio.textContent = user.bio || 'No bio added yet.';
  }

  const onlineSub = document.getElementById('settings-sub-online');
  if (onlineSub) onlineSub.textContent = isInvisible ? 'Hidden' : 'Visible';

  // Sync sub-page toggles
  const toggleOnline = document.getElementById('toggle-online-status') as HTMLInputElement | null;
  if (toggleOnline) toggleOnline.checked = !isInvisible;

  const toggleSound = document.getElementById('toggle-notif-sounds') as HTMLInputElement | null;
  if (toggleSound) toggleSound.checked = notifSounds;

  const toggleAlerts = document.getElementById('toggle-notif-alerts') as HTMLInputElement | null;
  if (toggleAlerts) toggleAlerts.checked = notifAlerts;

  const toggleEnter = document.getElementById('toggle-enter-sends') as HTMLInputElement | null;
  if (toggleEnter) toggleEnter.checked = enterToSend;

  const toggleDestruct = document.getElementById('toggle-privacy-destruct') as HTMLInputElement | null;
  if (toggleDestruct) toggleDestruct.checked = selfDestruct;

  const toggleReadReceipts = document.getElementById('toggle-read-receipts') as HTMLInputElement | null;
  if (toggleReadReceipts) toggleReadReceipts.checked = readReceipts;

  const toggleDataSaver = document.getElementById('toggle-data-saver') as HTMLInputElement | null;
  if (toggleDataSaver) toggleDataSaver.checked = dataSaver;

  const toggleHomeFollow = document.getElementById('toggle-home-follow-btn') as HTMLInputElement | null;
  if (toggleHomeFollow) toggleHomeFollow.checked = isHomeFollowButtonEnabled();

  // Sync profile privacy visibility custom selectors
  const followingVisEl = document.getElementById('privacy-following-visibility') as HTMLInputElement | null;
  if (followingVisEl) followingVisEl.value = user?.followingVisibility || 'public';

  const postsVisEl = document.getElementById('privacy-posts-visibility') as HTMLInputElement | null;
  if (postsVisEl) postsVisEl.value = user?.postsVisibility || 'public';

  syncAllCustomSelectLabels();

  // Highlight active theme card in Appearance sub-page
  const darkBtn = document.getElementById('theme-card-dark');
  const lightBtn = document.getElementById('theme-card-light');
  darkBtn?.classList.toggle('border-blue-500', theme === 'dark');
  darkBtn?.classList.toggle('bg-blue-600/10', theme === 'dark');
  lightBtn?.classList.toggle('border-blue-500', theme === 'light');
  lightBtn?.classList.toggle('bg-blue-600/10', theme === 'light');
}

export function initSettingsCustomSelects(): void {
  registerCustomSelectHandler('privacy-following-visibility', (value) => {
    void saveProfileVisibilitySetting('followingVisibility', value);
  });
  registerCustomSelectHandler('privacy-posts-visibility', (value) => {
    void saveProfileVisibilitySetting('postsVisibility', value);
  });
}

export function openSettingsSubPage(id: SettingsSubPageId): void {
  syncTelegramSettingsOverview();
  document.getElementById(id)?.classList.remove('hidden');

  if (id === 'screen-settings-privacy') {
    const twoFaEl = document.getElementById('privacy-sub-2fa-status');
    if (twoFaEl) {
      const has2fa = Boolean(appState.myData?.twoFactorEnabled || appState.myData?.two_factor_pass);
      twoFaEl.textContent = has2fa ? 'Enabled' : 'Off';
    }
  } else if (id === 'screen-settings-verification') {
    void refreshVerificationSubPageStatus();
  } else if (id === 'screen-settings-storage') {
    refreshStorageStats();
  }
}

export function closeSettingsSubPage(id: SettingsSubPageId): void {
  document.getElementById(id)?.classList.add('hidden');
  syncTelegramSettingsOverview();
}

export function selectAppearanceTheme(mode: 'dark' | 'light', ev?: Event): void {
  const target = ev?.currentTarget as HTMLElement | null;
  const fallbackEl = document.getElementById(mode === 'dark' ? 'theme-card-dark' : 'theme-card-light');
  const origin =
    ev && 'clientX' in ev && typeof (ev as MouseEvent).clientX === 'number' && (ev as MouseEvent).clientX > 0
      ? { x: (ev as MouseEvent).clientX, y: (ev as MouseEvent).clientY }
      : getElementCenter(target || fallbackEl);
  applyAppTheme(mode, { animate: true, origin });
  syncTelegramSettingsOverview();
}

export function saveNotificationPreference(key: 'syphra_notif_sounds' | 'syphra_notif_alerts', checkboxId: string): void {
  const el = document.getElementById(checkboxId) as HTMLInputElement | null;
  if (!el) return;
  localStorage.setItem(key, el.checked ? 'true' : 'false');
  syncTelegramSettingsOverview();
  showToast('Notification preference updated', 'success');
}

export function saveAppearancePreference(key: 'syphra_enter_sends', checkboxId: string): void {
  const el = document.getElementById(checkboxId) as HTMLInputElement | null;
  if (!el) return;
  localStorage.setItem(key, el.checked ? 'true' : 'false');
  showToast('Chat input preference saved', 'success');
}

export function saveHomeFollowPreference(): void {
  const el = document.getElementById('toggle-home-follow-btn') as HTMLInputElement | null;
  if (!el) return;
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('syphra_show_home_follow', el.checked ? 'true' : 'false');
  }
  syncHomeFollowButtonVisibility();
  showToast(
    el.checked ? 'Follow buttons enabled on Home posts' : 'Follow buttons hidden on Home posts',
    'success',
  );
}

export function toggleSelfDestructFromPrivacy(): void {
  const el = document.getElementById('toggle-privacy-destruct') as HTMLInputElement | null;
  if (!el) return;
  localStorage.setItem('syphra_secure_destruct', el.checked ? 'true' : 'false');
  const modalCheckbox = document.getElementById('secure-destruct') as HTMLInputElement | null;
  if (modalCheckbox) modalCheckbox.checked = el.checked;
  showToast(el.checked ? '24h self-destruct messages enabled' : 'Self-destruct messages disabled', 'info');
}

export function savePrivacyPreference(
  key: 'syphra_read_receipts' | 'syphra_data_saver',
  checkboxId: string,
  label: string,
): void {
  const el = document.getElementById(checkboxId) as HTMLInputElement | null;
  if (!el) return;
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(key, el.checked ? 'true' : 'false');
  }
  showToast(`${label} ${el.checked ? 'enabled' : 'disabled'}`, 'success');
}

export async function saveProfileVisibilitySetting(
  field: 'followingVisibility' | 'postsVisibility',
  rawValue: string,
): Promise<void> {
  const user = appState.myData;
  if (!user) return;
  const controlId = field === 'followingVisibility' ? 'privacy-following-visibility' : 'privacy-posts-visibility';
  const prevValue: ProfileVisibility = user[field] || 'public';
  const value: ProfileVisibility =
    rawValue === 'contacts' || rawValue === 'private' ? rawValue : 'public';

  if (!requireOnline()) {
    setCustomSelectValue(controlId, prevValue);
    return;
  }
  if (prevValue === value) return;

  user[field] = value;
  try {
    await update(ref(rtdb, `users/${user.uid}`), { [field]: value });
    showToast(
      field === 'followingVisibility'
        ? `Following list set to ${value}`
        : `Profile posts set to ${value}`,
      'success',
    );
  } catch {
    user[field] = prevValue;
    setCustomSelectValue(controlId, prevValue);
    showToast('Failed to update privacy setting.', 'error');
  }
}

async function refreshVerificationSubPageStatus(): Promise<void> {
  const user = appState.myData;
  const badgeEl = document.getElementById('verify-page-status-badge');
  const descEl = document.getElementById('verify-page-status-desc');
  const formWrap = document.getElementById('verify-page-form-wrap');
  if (!user || !badgeEl || !descEl || !formWrap) return;

  if (user.isVerified) {
    badgeEl.textContent = 'Verified Account';
    badgeEl.className = 'text-xs font-extrabold text-blue-500';
    descEl.textContent = 'Your Syphra account carries the official verified Blue Tick badge across feeds, profiles, and chats.';
    formWrap.classList.add('hidden');
    return;
  }

  badgeEl.textContent = 'Standard Account';
  badgeEl.className = 'text-xs font-extrabold text-[var(--sy-text-secondary)]';
  descEl.textContent = 'Submit a verification request with a brief note explaining your public profile or channel.';
  formWrap.classList.remove('hidden');

  try {
    const snap = await get(ref(rtdb, 'blue_tick_requests'));
    if (snap.exists()) {
      const entries = Object.values(snap.val() as Record<string, { uid?: string; status?: string; rejected_time?: number }>);
      const pending = entries.find((r) => r.uid === user.uid && r.status === 'pending');
      if (pending) {
        badgeEl.textContent = 'Pending Review';
        badgeEl.className = 'text-xs font-extrabold text-amber-500';
        descEl.textContent = 'Your verification request is currently under review by the moderation team.';
        formWrap.classList.add('hidden');
      }
    }
  } catch {
    // ignore read error
  }
}

export async function submitVerificationFromSubPage(): Promise<void> {
  if (!requireOnline()) return;
  const user = appState.myData;
  const input = document.getElementById('verify-page-reason-input') as HTMLTextAreaElement | null;
  const reason = input?.value.trim() ?? '';
  if (!user) return;
  if (reason.length < 10) {
    showToast('Please write at least 10 characters describing why your account should be verified.', 'warning');
    return;
  }

  await runLockedAction('settings:verify', async () => {
    await push(ref(rtdb, 'blue_tick_requests'), {
      uid: user.uid,
      name: user.name,
      username: user.username,
      pfp: user.pfp,
      reason,
      status: 'pending',
      time: Date.now(),
    });

    if (input) input.value = '';
    showToast('Blue Tick request submitted!', 'success');
    void pushAppNotification({
      recipientUid: user.uid,
      type: 'verification',
      title: 'Verification Request Submitted',
      body: 'Your Blue Tick verification request is now under review.',
      targetId: user.uid,
    });
    await refreshVerificationSubPageStatus();
  });
}

function refreshStorageStats(): void {
  const cacheEl = document.getElementById('storage-cache-summary');
  if (!cacheEl) return;
  try {
    let bytes = 0;
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i) || '';
      const v = localStorage.getItem(k) || '';
      bytes += k.length + v.length;
    }
    const kb = Math.max(1, Math.round((bytes * 2) / 1024));
    cacheEl.textContent = `${kb} KB cached locally (${appState.usersCache.size} profile entries in memory)`;
  } catch {
    cacheEl.textContent = `${appState.usersCache.size} profile entries in memory`;
  }
}

export async function clearLocalAppCache(): Promise<void> {
  const ok = await openConfirmSheet({
    title: 'Clear Local Cache?',
    message: 'Clears cached profiles and local UI preferences without signing you out.',
    confirmLabel: 'Clear Cache',
  });
  if (!ok) return;

  appState.usersCache.clear();
  appState.postsRegistry = {};
  refreshStorageStats();
  showToast('Local cache cleared', 'success');
}

export function openNotificationsFromSettings(): void {
  openNotificationsPage();
}

export function openSupportFromSettings(): void {
  openSupportPage();
}

export function openReportFromSettings(): void {
  openReportPage();
}

export function openPrivacyActions(action: 'chatlock' | '2fa' | 'password' | 'devices'): void {
  if (action === 'chatlock') {
    void challengePasscodeSecurity();
  } else if (action === '2fa') {
    void open2FASetupModal();
  } else if (action === 'password') {
    openPrivacySecurityModal();
  } else {
    void openSecurityCenter();
  }
}

export function openFaqDoc(doc: 'about' | 'contact' | 'disclaimer' | 'privacy' | 'terms'): void {
  openInfoPage(doc);
}
