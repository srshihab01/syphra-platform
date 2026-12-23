import { equalTo, get, orderByChild, push, query, ref, update } from 'firebase/database';
import { appState } from '../app/state';
import { openConfirmSheet } from '../components/confirmModal';
import {
  registerCustomSelectHandler,
  setCustomSelectValue,
  syncAllCustomSelectLabels,
} from '../components/customSelect';
import { showToast } from '../components/toast';
import { auth, rtdb } from '../firebase/client';
import { applyTranslationsToDom } from '../i18n/i18n';
import { openNotificationsPage, pushAppNotification } from '../notifications/notifications';
import { openInfoPage, openReportPage, openSupportPage } from '../pages/subpages';
import { isHomeFollowButtonEnabled, syncHomeFollowButtonVisibility } from '../posts/posts';
import {
  open2FASetupModal,
  openChatLockSetup,
  openPrivacySecurityModal,
  openSecurityCenter,
} from '../security/security';
import { applyAppTheme, getElementCenter, getSavedTheme } from '../styles/theme';
import { syncBubbleThemeSettingsLabel } from '../chat/bubbleThemes';
import { syncSavedAccountsBadge } from '../auth/accounts';
import type { ProfileVisibility, ThemeMode } from '../types/models';
import { clearAllAppCaches, writeMeCache } from '../utils/appCache';
import { requireOnline, runLockedAction } from '../utils/network';
import {
  buildAvatarFallback,
  escapeHtml,
  getPublicEmail,
  getVerifiedBadgeMarkup,
  sanitizeUrl,
} from '../utils/sanitize';

export type SettingsSubPageId =
  | 'screen-settings-account'
  | 'screen-settings-verification'
  | 'screen-settings-notifications'
  | 'screen-settings-privacy'
  | 'screen-settings-appearance'
  | 'screen-settings-language'
  | 'screen-settings-storage'
  | 'screen-settings-collections'
  | 'screen-settings-accounts'
  | 'screen-settings-chatlock'
  | 'screen-settings-2fa'
  | 'screen-settings-faq';

export const SETTINGS_SUBPAGE_IDS: SettingsSubPageId[] = [
  'screen-settings-account',
  'screen-settings-verification',
  'screen-settings-notifications',
  'screen-settings-privacy',
  'screen-settings-appearance',
  'screen-settings-language',
  'screen-settings-storage',
  'screen-settings-collections',
  'screen-settings-accounts',
  'screen-settings-chatlock',
  'screen-settings-2fa',
  'screen-settings-faq',
];

export function syncTelegramSettingsOverview(overrideTheme?: ThemeMode): void {
  const user = appState.myData;
  const theme = overrideTheme ?? getSavedTheme();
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
    const resolvedPhone = (user.phone || auth?.currentUser?.phoneNumber || '').trim();
    const resolvedEmail = getPublicEmail(user.email) || getPublicEmail(auth?.currentUser?.email);
    if (accPhone) accPhone.textContent = resolvedPhone || 'Not set';
    if (accEmail) accEmail.textContent = resolvedEmail || 'Not set';
    if (accBio) accBio.textContent = user.bio || 'No bio added yet.';

    // Single-account top Settings profile card
    const cardPfp = document.getElementById('settings-card-pfp') as HTMLImageElement | null;
    const cardName = document.getElementById('settings-card-name');
    const cardSub = document.getElementById('settings-card-sub');
    if (cardPfp) cardPfp.src = sanitizeUrl(user.pfp, buildAvatarFallback(user.name));
    if (cardName) {
      cardName.innerHTML = `<span class="truncate leading-tight">${escapeHtml(user.name || 'Syphra Member')}</span>${user.isVerified ? getVerifiedBadgeMarkup(15) : ''}`;
    }
    if (cardSub) {
      cardSub.textContent = resolvedPhone || (user.username ? `@${user.username}` : 'Syphra Account');
    }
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

  const phoneVisEl = document.getElementById('privacy-phone-visibility') as HTMLInputElement | null;
  if (phoneVisEl) phoneVisEl.value = user?.phoneVisibility || 'private';

  const emailVisEl = document.getElementById('privacy-email-visibility') as HTMLInputElement | null;
  if (emailVisEl) emailVisEl.value = user?.emailVisibility || 'private';

  syncAllCustomSelectLabels();

  // Sync mutually-exclusive Dark Mode / Light Mode toggle switches
  const toggleDark = document.getElementById('toggle-theme-dark') as HTMLInputElement | null;
  const toggleLight = document.getElementById('toggle-theme-light') as HTMLInputElement | null;
  if (toggleDark) toggleDark.checked = theme === 'dark';
  if (toggleLight) toggleLight.checked = theme === 'light';
  syncBubbleThemeSettingsLabel();
  syncSavedAccountsBadge();
}

export function initSettingsCustomSelects(): void {
  registerCustomSelectHandler('privacy-following-visibility', (value) => {
    void saveProfileVisibilitySetting('followingVisibility', value);
  });
  registerCustomSelectHandler('privacy-posts-visibility', (value) => {
    void saveProfileVisibilitySetting('postsVisibility', value);
  });
  registerCustomSelectHandler('privacy-phone-visibility', (value) => {
    void saveProfileVisibilitySetting('phoneVisibility', value);
  });
  registerCustomSelectHandler('privacy-email-visibility', (value) => {
    void saveProfileVisibilitySetting('emailVisibility', value);
  });
}

export function openSettingsSubPage(id: SettingsSubPageId): void {
  syncTelegramSettingsOverview();
  const pageEl = document.getElementById(id);
  pageEl?.classList.remove('hidden');
  if (pageEl) applyTranslationsToDom(pageEl);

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
  } else if (id === 'screen-settings-account') {
    const user = appState.myData;
    if (user?.uid && rtdb) {
      void get(ref(rtdb, `users/${user.uid}`))
        .then((snap) => {
          if (!snap.exists()) return;
          const raw = snap.val() as Record<string, unknown>;
          const pick = (...vals: unknown[]) => {
            for (const v of vals) {
              if (typeof v === 'string' && v.trim()) return v.trim();
            }
            return '';
          };
          const phone = pick(raw.phone, raw.phoneNumber, raw.mobile, auth?.currentUser?.phoneNumber, user.phone);
          const email =
            getPublicEmail(raw.email) ||
            getPublicEmail(raw.userEmail) ||
            getPublicEmail(auth?.currentUser?.email) ||
            getPublicEmail(user.email);
          const bio = pick(raw.bio, user.bio);
          const name = pick(raw.name, user.name);
          const username = pick(raw.username, user.username);
          appState.myData = {
            ...user,
            name: name || user.name,
            username: username || user.username,
            bio,
            phone,
            email,
          };
          syncTelegramSettingsOverview();
        })
        .catch(() => undefined);
    }
  }
}

export function closeSettingsSubPage(id: SettingsSubPageId): void {
  document.getElementById(id)?.classList.add('hidden');
  syncTelegramSettingsOverview();
}

export function selectAppearanceTheme(mode: 'dark' | 'light', ev?: Event): void {
  const target = ev?.currentTarget as HTMLElement | null;
  const fallbackEl = document.getElementById(mode === 'dark' ? 'row-theme-dark' : 'row-theme-light');
  const origin =
    ev && 'clientX' in ev && typeof (ev as MouseEvent).clientX === 'number' && (ev as MouseEvent).clientX > 0
      ? { x: (ev as MouseEvent).clientX, y: (ev as MouseEvent).clientY }
      : getElementCenter(target || fallbackEl);
  const applied = applyAppTheme(mode, { animate: true, origin });
  syncTelegramSettingsOverview(applied);
}

export function toggleAppearanceThemeSwitch(mode: 'dark' | 'light', ev?: Event): void {
  const checkbox = document.getElementById(mode === 'dark' ? 'toggle-theme-dark' : 'toggle-theme-light') as HTMLInputElement | null;
  // Mutually exclusive: turning OFF the active mode switches straight to the opposite mode
  const targetMode: 'dark' | 'light' = checkbox && !checkbox.checked ? (mode === 'dark' ? 'light' : 'dark') : mode;
  selectAppearanceTheme(targetMode, ev);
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
  ['chatlock-destruct-toggle', 'chatlock-off-destruct-toggle', 'secure-destruct'].forEach((id) => {
    const cb = document.getElementById(id) as HTMLInputElement | null;
    if (cb) cb.checked = el.checked;
  });
  const uid = auth?.currentUser?.uid || appState.myData?.uid || '';
  if (uid && rtdb) {
    void update(ref(rtdb, `users/${uid}`), { selfDestructChats: el.checked }).catch(() => undefined);
  }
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
  field: 'followingVisibility' | 'postsVisibility' | 'phoneVisibility' | 'emailVisibility',
  rawValue: string,
): Promise<void> {
  const user = appState.myData;
  if (!user) return;
  const controlIdMap: Record<typeof field, string> = {
    followingVisibility: 'privacy-following-visibility',
    postsVisibility: 'privacy-posts-visibility',
    phoneVisibility: 'privacy-phone-visibility',
    emailVisibility: 'privacy-email-visibility',
  };
  const labelMap: Record<typeof field, string> = {
    followingVisibility: 'Following list',
    postsVisibility: 'Profile posts',
    phoneVisibility: 'Mobile number',
    emailVisibility: 'Email',
  };
  const defaultMap: Record<typeof field, ProfileVisibility> = {
    followingVisibility: 'public',
    postsVisibility: 'public',
    phoneVisibility: 'private',
    emailVisibility: 'private',
  };
  const controlId = controlIdMap[field];
  const prevValue: ProfileVisibility = user[field] || defaultMap[field];
  const value: ProfileVisibility =
    rawValue === 'contacts' || rawValue === 'private' ? rawValue : 'public';

  if (!requireOnline()) {
    setCustomSelectValue(controlId, prevValue);
    return;
  }
  if (prevValue === value) return;

  user[field] = value;
  writeMeCache(user);
  try {
    await update(ref(rtdb, `users/${user.uid}`), { [field]: value });
    const displayVal = value === 'private' ? 'hidden' : value;
    showToast(`${labelMap[field]} set to ${displayVal}`, 'success');
  } catch {
    user[field] = prevValue;
    writeMeCache(user);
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
    const q = query(ref(rtdb, 'blue_tick_requests'), orderByChild('uid'), equalTo(user.uid));
    const snap = await get(q);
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
    try {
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
    } catch (err) {
      console.warn('[RTDB denied] submitVerificationFromSubPage:', err);
      showToast('Unable to submit verification request right now.', 'error');
    }
  });
}

const STORAGE_AUTO_DOWNLOAD_KEY = 'syphra_auto_download_rule';
const STORAGE_UPLOAD_QUALITY_KEY = 'syphra_upload_quality';

const AUTO_DOWNLOAD_RULES = ['Wi-Fi Only', 'Always', 'Never'] as const;
const UPLOAD_QUALITY_MODES = ['HD Quality', 'Standard', 'Data Saver'] as const;

export function syncStorageControlsUi(): void {
  const dataSaver = typeof localStorage !== 'undefined' && localStorage.getItem('syphra_data_saver') === 'true';
  const toggleEl = document.getElementById('storage-data-saver-toggle') as HTMLInputElement | null;
  if (toggleEl) toggleEl.checked = dataSaver;

  const autoRule = (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_AUTO_DOWNLOAD_KEY)) || 'Wi-Fi Only';
  const autoEl = document.getElementById('storage-auto-download-label');
  if (autoEl) autoEl.textContent = autoRule;

  const quality = (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_UPLOAD_QUALITY_KEY)) || 'HD Quality';
  const qualityEl = document.getElementById('storage-upload-quality-label');
  if (qualityEl) qualityEl.textContent = quality;
}

export function toggleDataSaverMode(): void {
  const el = document.getElementById('storage-data-saver-toggle') as HTMLInputElement | null;
  const enabled = Boolean(el?.checked);
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('syphra_data_saver', enabled ? 'true' : 'false');
  }
  const privacyToggle = document.getElementById('toggle-data-saver') as HTMLInputElement | null;
  if (privacyToggle) privacyToggle.checked = enabled;
  showToast(enabled ? 'Data Saver Mode enabled' : 'Data Saver Mode disabled', 'success');
}

export function cycleStorageAutoDownload(): void {
  const current = (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_AUTO_DOWNLOAD_KEY)) || 'Wi-Fi Only';
  const idx = AUTO_DOWNLOAD_RULES.indexOf(current as (typeof AUTO_DOWNLOAD_RULES)[number]);
  const next = AUTO_DOWNLOAD_RULES[(idx + 1) % AUTO_DOWNLOAD_RULES.length];
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_AUTO_DOWNLOAD_KEY, next);
  }
  syncStorageControlsUi();
  showToast(`Auto-download set to ${next}`, 'info');
}

export function cycleStorageUploadQuality(): void {
  const current = (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_UPLOAD_QUALITY_KEY)) || 'HD Quality';
  const idx = UPLOAD_QUALITY_MODES.indexOf(current as (typeof UPLOAD_QUALITY_MODES)[number]);
  const next = UPLOAD_QUALITY_MODES[(idx + 1) % UPLOAD_QUALITY_MODES.length];
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_UPLOAD_QUALITY_KEY, next);
  }
  syncStorageControlsUi();
  showToast(`Upload quality set to ${next}`, 'info');
}

function refreshStorageStats(): void {
  syncStorageControlsUi();
  const totalEl = document.getElementById('storage-total-kb');
  const entriesEl = document.getElementById('storage-profile-entries');
  const photosKbEl = document.getElementById('storage-photos-kb');
  const chatKbEl = document.getElementById('storage-chat-kb');
  const barPhotos = document.getElementById('storage-bar-photos');
  const barChat = document.getElementById('storage-bar-chat');
  const legacySummaryEl = document.getElementById('storage-cache-summary');

  try {
    let mediaBytes = 0;
    let otherBytes = 0;
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i) || '';
      const v = localStorage.getItem(k) || '';
      const size = (k.length + v.length) * 2;
      if (k.includes('home_cache') || k.includes('reels_cache') || k.includes('stories_cache')) {
        mediaBytes += size;
      } else {
        otherBytes += size;
      }
    }
    const totalKb = Math.max(1, Math.round((mediaBytes + otherBytes) / 1024));
    const photosKb = Math.max(mediaBytes > 0 ? 1 : 0, Math.round(mediaBytes / 1024));
    const chatKb = Math.max(0, totalKb - photosKb);
    const ratio = totalKb > 0 ? Math.min(92, Math.max(12, Math.round((photosKb / totalKb) * 100))) : 60;

    if (totalEl) totalEl.textContent = `${totalKb} KB`;
    if (entriesEl) entriesEl.textContent = `(${appState.usersCache.size} profile entries)`;
    if (photosKbEl) photosKbEl.textContent = `${photosKb} KB`;
    if (chatKbEl) chatKbEl.textContent = `${chatKb} KB`;
    if (barPhotos) barPhotos.style.width = `${ratio}%`;
    if (barChat) barChat.style.width = `${100 - ratio}%`;
    if (legacySummaryEl) {
      legacySummaryEl.textContent = `${totalKb} KB cached locally (${appState.usersCache.size} profile entries in memory)`;
    }
  } catch {
    if (entriesEl) entriesEl.textContent = `(${appState.usersCache.size} profile entries)`;
    if (legacySummaryEl) {
      legacySummaryEl.textContent = `${appState.usersCache.size} profile entries in memory`;
    }
  }
}

export async function clearLocalAppCache(): Promise<void> {
  const ok = await openConfirmSheet({
    title: 'Clear Local Cache?',
    message: 'Clears cached profiles, feed snapshots, and media cache without signing you out.',
    confirmLabel: 'Clear Cache',
  });
  if (!ok) return;

  appState.usersCache.clear();
  appState.postsRegistry = {};
  clearAllAppCaches();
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
    openChatLockSetup();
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
