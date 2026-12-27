import { get, ref, remove, set, update } from 'firebase/database';
import QRCode from 'qrcode';
import { appState } from '../app/state';
import { closeBottomSheet, openBottomSheet } from '../components/bottomSheet';
import { openConfirmSheet } from '../components/confirmModal';
import { showToast } from '../components/toast';
import { rtdb } from '../firebase/client';
import { loadMyProfile } from './profile';
import { openSecurityCenter } from '../security/security';
import { invalidateFeedCache, loadHomeFeed } from '../posts/posts';
import type { PostRecord, ProfileVisibility, StoryRecord, UserProfile } from '../types/models';
import { requireOnline } from '../utils/network';
import {
  buildAvatarFallback,
  escapeHtml,
  getVerifiedBadgeMarkup,
  sanitizeUrl,
} from '../utils/sanitize';
import { buildShareUrl } from '../utils/shareLinks';
import { writeMeCache } from '../utils/appCache';

const MUTED_PROFILES_KEY = 'syphra_muted_profiles';
let activeQrUrl = '';
let activeQrHandle = 'profile';
let activeShareUrl = '';
let activeShareText = '';
let activeShareTitle = 'Syphra Profile';

function readMutedProfileUids(): Set<string> {
  try {
    const raw = localStorage.getItem(MUTED_PROFILES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeMutedProfileUids(uids: Set<string>): void {
  try {
    localStorage.setItem(MUTED_PROFILES_KEY, JSON.stringify(Array.from(uids)));
  } catch {
    // ignore quota errors
  }
}

function animateDrawerOpen(overlayId: string, panelId: string): void {
  const overlay = document.getElementById(overlayId);
  const panel = document.getElementById(panelId);
  if (!overlay || !panel) return;
  overlay.classList.remove('hidden');
  panel.classList.add('translate-x-full');
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      panel.classList.remove('translate-x-full');
    });
  });
}

function animateDrawerClose(overlayId: string, panelId: string): void {
  const overlay = document.getElementById(overlayId);
  const panel = document.getElementById(panelId);
  if (!overlay || !panel) return;
  panel.classList.add('translate-x-full');
  setTimeout(() => {
    if (panel.classList.contains('translate-x-full')) {
      overlay.classList.add('hidden');
    }
  }, 240);
}

export function openSelfProfileMenu(): void {
  animateDrawerOpen('drawer-self-profile', 'drawer-self-profile-panel');
}

export function closeSelfProfileMenu(): void {
  animateDrawerClose('drawer-self-profile', 'drawer-self-profile-panel');
}

async function syncUserProfileMenuLabels(): Promise<void> {
  const myUid = appState.myData?.uid;
  const targetUid = appState.viewingProfileUserObj?.uid || appState.viewingProfileUid;
  const muteLabel = document.getElementById('up-menu-mute-label');
  const muteIcon = document.getElementById('up-menu-mute-icon');
  const blockLabel = document.getElementById('up-menu-block-label');

  if (targetUid) {
    const muted = readMutedProfileUids().has(targetUid);
    if (muteLabel) muteLabel.textContent = muted ? 'Unmute Notifications' : 'Mute Notifications';
    if (muteIcon) muteIcon.className = `${muted ? 'fas fa-bell' : 'far fa-bell-slash'} w-5 text-center text-sm text-amber-500`;
  }

  if (blockLabel && myUid && targetUid && rtdb && myUid !== targetUid) {
    const snap = await get(ref(rtdb, `blocks/${myUid}/${targetUid}`)).catch(() => null);
    blockLabel.textContent = snap?.exists() ? 'Unblock Account' : 'Block Account';
  }
}

export function openUserProfileMenu(): void {
  void syncUserProfileMenuLabels();
  animateDrawerOpen('drawer-user-profile', 'drawer-user-profile-panel');
}

export function closeUserProfileMenu(): void {
  animateDrawerClose('drawer-user-profile', 'drawer-user-profile-panel');
}

function getProfileForScope(scope: 'self' | 'viewed'): UserProfile | null {
  if (scope === 'self') return appState.myData;
  return appState.viewingProfileUserObj || appState.myData;
}

function getCleanProfileShareUrl(user: UserProfile | null): string {
  const handle = user?.username || user?.uid || '';
  return handle ? buildShareUrl('profile', handle) : buildShareUrl('profile', '');
}

async function copyUrlWithToast(url: string, label: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      showToast(`${label} link copied!`, 'success');
      return;
    }
    showToast(url, 'info');
  } catch {
    showToast('Unable to copy link automatically.', 'info');
  }
}

export async function copyProfileLinkOnly(scope: 'self' | 'viewed'): Promise<void> {
  if (scope === 'self') closeSelfProfileMenu();
  else closeUserProfileMenu();
  const user = getProfileForScope(scope);
  if (!user) return;
  const url = getCleanProfileShareUrl(user);
  await copyUrlWithToast(url, scope === 'self' ? 'Profile' : user.name || 'Profile');
}

function openProfileShareSheetFallback(user: Pick<UserProfile, 'name' | 'username' | 'uid' | 'pfp' | 'bio' | 'isVerified'>, url: string): void {
  activeShareUrl = url;
  activeShareTitle = `${user.name || 'Syphra'} on Syphra`;
  activeShareText = user.bio ? user.bio.slice(0, 120) : `Check out ${user.name || 'this'} profile on Syphra`;

  const avatarEl = document.getElementById('share-profile-avatar') as HTMLImageElement | null;
  const nameEl = document.getElementById('share-profile-name');
  const urlEl = document.getElementById('share-profile-url');

  if (avatarEl) avatarEl.src = sanitizeUrl(user.pfp, buildAvatarFallback(user.name || 'S'));
  if (nameEl) {
    nameEl.innerHTML = `<span class="inline-flex items-center gap-1">${escapeHtml(user.name || 'Profile')}${user.isVerified ? getVerifiedBadgeMarkup(14) : ''}</span>`;
  }
  if (urlEl) urlEl.textContent = url.replace(/^https?:\/\//i, '');

  openBottomSheet('sheet-share-profile');
}

export async function shareProfileObject(
  user: Pick<UserProfile, 'name' | 'username' | 'uid' | 'pfp' | 'bio' | 'isVerified'> | null | undefined,
): Promise<void> {
  if (!user) return;
  const handle = user.username || user.uid || '';
  if (!handle) return;
  const url = buildShareUrl('profile', handle);
  const title = `${user.name || 'Syphra'} on Syphra`;
  const text = user.bio ? user.bio.slice(0, 120) : `Check out ${user.name || 'this'} profile on Syphra`;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return;
    } catch (err) {
      const name = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
      if (name === 'AbortError') return;
    }
  }
  // Fallback when native Web Share API is unavailable: open interactive Share sheet (never auto-copy!)
  openProfileShareSheetFallback(user, url);
}

export async function shareProfileToPlatform(platform: 'native' | 'whatsapp' | 'telegram' | 'facebook' | 'x'): Promise<void> {
  if (!activeShareUrl) return;
  const encodedUrl = encodeURIComponent(activeShareUrl);
  const encodedText = encodeURIComponent(`${activeShareText} ${activeShareUrl}`);
  if (platform === 'native') {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: activeShareTitle, text: activeShareText, url: activeShareUrl });
      } catch {
        // cancelled or unavailable
      }
    }
    return;
  }
  let target = '';
  if (platform === 'whatsapp') target = `https://wa.me/?text=${encodedText}`;
  else if (platform === 'telegram') target = `https://t.me/share/url?url=${encodedUrl}&text=${encodeURIComponent(activeShareText)}`;
  else if (platform === 'facebook') target = `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`;
  else if (platform === 'x') target = `https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodeURIComponent(activeShareText)}`;

  if (target) {
    closeBottomSheet('sheet-share-profile');
    window.location.href = target;
  }
}

export async function copyShareSheetLink(): Promise<void> {
  if (!activeShareUrl) return;
  await copyUrlWithToast(activeShareUrl, 'Profile');
}

export async function shareProfileAction(scope: 'self' | 'viewed'): Promise<void> {
  if (scope === 'self') closeSelfProfileMenu();
  else closeUserProfileMenu();
  await shareProfileObject(getProfileForScope(scope));
}

export function shareMyProfileMenuAction(): Promise<void> {
  return shareProfileAction('self');
}

export function shareViewedProfileMenuAction(): Promise<void> {
  return shareProfileAction('viewed');
}

export async function openProfileQrSheet(scope: 'self' | 'viewed'): Promise<void> {
  if (scope === 'self') closeSelfProfileMenu();
  else closeUserProfileMenu();
  const user = getProfileForScope(scope);
  if (!user) return;

  const url = getCleanProfileShareUrl(user);
  activeQrUrl = url;
  activeQrHandle = (user.username || user.uid || 'syphra').replace(/[^a-zA-Z0-9._-]/g, '');

  const avatarEl = document.getElementById('qr-profile-avatar') as HTMLImageElement | null;
  const nameEl = document.getElementById('qr-profile-name');
  const urlEl = document.getElementById('qr-profile-url');
  const canvas = document.getElementById('profile-qr-canvas') as HTMLCanvasElement | null;

  if (avatarEl) avatarEl.src = sanitizeUrl(user.pfp, buildAvatarFallback(user.name));
  if (nameEl) {
    nameEl.innerHTML = `<span class="inline-flex items-center gap-1">${escapeHtml(user.name)}${user.isVerified ? getVerifiedBadgeMarkup(14) : ''}</span>`;
  }
  if (urlEl) urlEl.textContent = url.replace(/^https?:\/\//i, '');

  openBottomSheet('sheet-profile-qr');

  if (canvas) {
    try {
      await QRCode.toCanvas(canvas, url, {
        width: 200,
        margin: 1,
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      });
    } catch {
      showToast('Unable to generate QR code right now.', 'error');
    }
  }
}

export async function copyQrProfileLink(): Promise<void> {
  if (!activeQrUrl) return;
  await copyUrlWithToast(activeQrUrl, 'Profile');
}

export function downloadProfileQrPng(): void {
  const canvas = document.getElementById('profile-qr-canvas') as HTMLCanvasElement | null;
  if (!canvas || typeof canvas.toDataURL !== 'function') return;
  try {
    const dataUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `syphra-${activeQrHandle}-qr.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast('QR code saved!', 'success');
  } catch {
    showToast('Unable to download QR code.', 'error');
  }
}

export type ArchiveTab = 'posts' | 'reels' | 'chats';
let activeArchiveTab: ArchiveTab = 'chats';
let archiveCache: {
  posts: Array<[string, Partial<PostRecord>]>;
  reels: Array<[string, Partial<PostRecord>]>;
  chats: Array<[string, Partial<{ name: string; pfp: string; lastMsg: string; time: number; archived: boolean; archivedAt: number }>]>;
} = { posts: [], reels: [], chats: [] };

function syncArchiveTabUi(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-archive-tab]').forEach((btn) => {
    const tab = btn.dataset.archiveTab as ArchiveTab;
    const active = tab === activeArchiveTab;
    btn.classList.toggle('bg-blue-600', active);
    btn.classList.toggle('text-white', active);
    btn.classList.toggle('bg-[var(--sy-bg)]', !active);
    btn.classList.toggle('text-[var(--sy-text-secondary)]', !active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  const countMap: Record<ArchiveTab, number> = {
    chats: archiveCache.chats.length,
    posts: archiveCache.posts.length,
    reels: archiveCache.reels.length,
  };
  (['chats', 'posts', 'reels'] as ArchiveTab[]).forEach((t) => {
    const badge = document.getElementById(`archive-count-${t}`);
    if (badge) badge.textContent = String(countMap[t]);
  });
}

function renderActiveArchiveTab(): void {
  const listEl = document.getElementById('profile-archive-list');
  if (!listEl) return;
  syncArchiveTabUi();

  const entries = archiveCache[activeArchiveTab];
  if (entries.length === 0) {
    const labelMap: Record<ArchiveTab, { title: string; sub: string; icon: string }> = {
      chats: {
        title: 'No archived chats',
        sub: 'Long press any chat or group in your Chats list and tap Archive.',
        icon: 'fa-comments',
      },
      posts: {
        title: 'No archived posts',
        sub: 'Tap the 3-dot menu on any of your posts and choose Archive Post.',
        icon: 'fa-box-archive',
      },
      reels: {
        title: 'No archived reels',
        sub: 'Open the options menu on any of your reels and choose Archive reel.',
        icon: 'fa-clapperboard',
      },
    };
    const meta = labelMap[activeArchiveTab];
    listEl.innerHTML = `
      <div class="py-12 text-center space-y-2 px-4">
        <div class="w-12 h-12 mx-auto rounded-full bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)] text-lg">
          <i class="fas ${meta.icon}"></i>
        </div>
        <p class="text-xs font-bold text-[var(--sy-text)]">${meta.title}</p>
        <p class="text-[11px] text-[var(--sy-text-muted)] leading-relaxed">${meta.sub}</p>
      </div>`;
    return;
  }

  if (activeArchiveTab === 'chats') {
    listEl.innerHTML = archiveCache.chats
      .map(([partnerId, item]) => {
        const isGroup = partnerId.startsWith('-');
        const name = (item.name || (isGroup ? 'Group' : 'Chat')).trim();
        const pfp = sanitizeUrl(item.pfp || '', buildAvatarFallback(name));
        const subtitle = (item.lastMsg || '').trim() || (isGroup ? 'Group conversation' : 'Direct chat');
        const ts = Number(item.archivedAt || item.time || 0);
        const dateStr = ts ? new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
        return `
          <div class="p-3 rounded-2xl border border-[var(--sy-border)] bg-[var(--sy-bg)] flex items-center gap-3">
            <button
              type="button"
              data-partner-id="${escapeHtml(partnerId)}"
              data-partner-name="${escapeHtml(name)}"
              data-partner-pfp="${escapeHtml(pfp)}"
              onclick="openArchivedChatFromArchive(this.dataset.partnerId || '', this.dataset.partnerName || '', this.dataset.partnerPfp || '')"
              class="flex items-center gap-3 min-w-0 flex-1 text-left active:opacity-80 transition"
            >
              <img src="${escapeHtml(pfp)}" alt="" class="w-11 h-11 rounded-full object-cover shrink-0 border border-[var(--sy-border)]">
              <div class="flex-1 min-w-0">
                <p class="text-xs font-extrabold truncate">${escapeHtml(name)}</p>
                <p class="text-[10.5px] text-[var(--sy-text-muted)] truncate">${escapeHtml(subtitle)}${dateStr ? ` • ${escapeHtml(dateStr)}` : ''}</p>
              </div>
            </button>
            <button type="button" onclick="event.stopPropagation(); unarchiveChatFromArchive('${escapeHtml(partnerId)}')" class="px-2.5 py-1.5 rounded-full bg-blue-600/15 text-blue-500 text-[10.5px] font-bold hover:bg-blue-600/25 transition shrink-0">Unarchive</button>
          </div>`;
      })
      .join('');
    return;
  }

  listEl.innerHTML = entries
    .map(([itemId, item]) => {
      const p = item as Partial<PostRecord & StoryRecord>;
      const thumb = sanitizeUrl(p.thumbnail || p.mediaUrls?.[0] || p.url || '');
      const kind = activeArchiveTab === 'reels' ? 'reel' : 'post';
      const caption = (p.caption || '').trim() || `Archived ${kind}`;
      const ts = Number(p.archivedAt || p.time || 0);
      const dateStr = ts ? new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
      return `
        <div class="p-3 rounded-2xl border border-[var(--sy-border)] bg-[var(--sy-bg)] flex items-center gap-3">
          ${
            thumb
              ? `<img src="${escapeHtml(thumb)}" alt="" class="w-12 h-12 rounded-xl object-cover shrink-0 border border-[var(--sy-border)]">`
              : `<div class="w-12 h-12 rounded-xl bg-[var(--sy-surface-muted)] flex items-center justify-center text-[var(--sy-text-muted)] shrink-0"><i class="fas ${kind === 'reel' ? 'fa-clapperboard' : 'fa-file-lines'}"></i></div>`
          }
          <div class="flex-1 min-w-0">
            <p class="text-xs font-bold truncate">${escapeHtml(caption)}</p>
            <p class="text-[10px] text-[var(--sy-text-muted)]">${escapeHtml(dateStr)}</p>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" onclick="restoreArchivedItem('${escapeHtml(itemId)}','${kind}')" class="px-2.5 py-1.5 rounded-full bg-blue-600/15 text-blue-500 text-[10.5px] font-bold hover:bg-blue-600/25 transition">Restore</button>
            <button type="button" onclick="deleteArchivedItem('${escapeHtml(itemId)}','${kind}')" aria-label="Delete archived ${kind}" class="w-8 h-8 rounded-full bg-red-500/10 text-red-500 text-[11px] flex items-center justify-center hover:bg-red-500/20 transition"><i class="fas fa-trash-alt"></i></button>
          </div>
        </div>`;
    })
    .join('');
}

export function switchArchiveTab(tab: ArchiveTab): void {
  activeArchiveTab = tab;
  renderActiveArchiveTab();
}

export async function openProfileArchiveSheet(initialTab?: ArchiveTab): Promise<void> {
  closeSelfProfileMenu();
  if (initialTab) activeArchiveTab = initialTab;
  const myUid = appState.myData?.uid;
  const listEl = document.getElementById('profile-archive-list');
  if (!myUid || !listEl || !rtdb) return;

  listEl.innerHTML = `<div class="py-10 flex justify-center"><span class="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></span></div>`;
  openBottomSheet('sheet-profile-archive');

  try {
    const [postsSnap, chatsSnap] = await Promise.all([
      get(ref(rtdb, `posts/${myUid}`)).catch(() => null),
      get(ref(rtdb, `user_chats/${myUid}`)).catch(() => null),
    ]);
    const rawPosts = postsSnap?.exists() ? (postsSnap.val() as Record<string, Partial<PostRecord>>) : {};
    const archivedPostEntries = Object.entries(rawPosts)
      .filter(([, p]) => p && p.archived === true)
      .sort((a, b) => Number(b[1].archivedAt || b[1].time || 0) - Number(a[1].archivedAt || a[1].time || 0));

    const rawChats = chatsSnap?.exists()
      ? (chatsSnap.val() as Record<string, Partial<{ name: string; pfp: string; lastMsg: string; time: number; archived: boolean; archivedAt: number }>>)
      : {};
    const archivedChatEntries = Object.entries(rawChats)
      .filter(([id, c]) => id !== 'nexgen_broadcast' && c && c.archived === true)
      .sort((a, b) => Number(b[1].archivedAt || b[1].time || 0) - Number(a[1].archivedAt || a[1].time || 0));

    archiveCache = {
      chats: archivedChatEntries,
      posts: archivedPostEntries.filter(([, p]) => !p.isReel && p.type !== 'reel'),
      reels: archivedPostEntries.filter(([, p]) => Boolean(p.isReel || p.type === 'reel')),
    };
    renderActiveArchiveTab();
  } catch {
    listEl.innerHTML = `<p class="text-xs text-red-400 text-center py-8">Unable to load archived items.</p>`;
  }
}

export function openArchivedChatFromArchive(partnerId: string, name: string, pfp: string): void {
  closeBottomSheet('sheet-profile-archive');
  const win = window as unknown as { openChat?: (id: string, name: string, pfp: string) => Promise<void> };
  if (typeof win.openChat === 'function') {
    void win.openChat(partnerId, name, pfp);
  }
}

export async function unarchiveChatFromArchive(partnerId: string): Promise<void> {
  if (!requireOnline()) return;
  const myUid = appState.myData?.uid;
  if (!myUid || !partnerId || !rtdb) return;
  try {
    await update(ref(rtdb, `user_chats/${myUid}/${partnerId}`), {
      archived: null,
      archivedAt: null,
    });
    showToast('Conversation unarchived', 'success');
    await openProfileArchiveSheet('chats');
  } catch {
    showToast('Unable to unarchive conversation right now.', 'error');
  }
}

export async function restoreArchivedPost(postId: string): Promise<void> {
  await restoreArchivedItem(postId, 'post');
}

export async function restoreArchivedItem(itemId: string, kind: 'post' | 'reel'): Promise<void> {
  if (!requireOnline()) return;
  const myUid = appState.myData?.uid;
  if (!myUid || !itemId || !rtdb) return;
  try {
    await update(ref(rtdb, `posts/${myUid}/${itemId}`), {
      archived: null,
      archivedAt: null,
    });
    invalidateFeedCache();
    showToast(kind === 'reel' ? 'Reel restored to your profile!' : 'Post restored to your profile!', 'success');
    loadMyProfile();
    void loadHomeFeed(true);
    await openProfileArchiveSheet(activeArchiveTab);
  } catch {
    showToast('Unable to restore item right now.', 'error');
  }
}

export async function deleteArchivedItem(itemId: string, kind: 'post' | 'reel'): Promise<void> {
  const myUid = appState.myData?.uid;
  if (!myUid || !itemId || !rtdb) return;
  const confirmed = await openConfirmSheet({
    title: `Delete archived ${kind}?`,
    message: 'This will permanently delete it from your Archive.',
    confirmLabel: 'Delete',
    danger: true,
  });
  if (!confirmed || !requireOnline()) return;
  try {
    await Promise.all([
      remove(ref(rtdb, `posts/${myUid}/${itemId}`)),
      remove(ref(rtdb, `post_reactions/${myUid}_${itemId}`)),
      remove(ref(rtdb, `post_comments/${myUid}_${itemId}`)),
    ]);
    invalidateFeedCache();
    showToast(`Archived ${kind} deleted`, 'info');
    await openProfileArchiveSheet(activeArchiveTab);
  } catch {
    showToast('Unable to delete item right now.', 'error');
  }
}

export { openProfileInsightsSheet } from './profileInsights';

function setFollowPrivacyChoice(targetId: string, value: string): void {
  const input = document.getElementById(targetId) as HTMLInputElement | null;
  if (input) input.value = value;
  const sheet = document.getElementById('sheet-follow-privacy');
  if (!sheet) return;
  sheet.querySelectorAll<HTMLButtonElement>(`button[data-fp-target="${targetId}"]`).forEach((btn) => {
    const active = btn.dataset.fpVal === value;
    btn.classList.toggle('bg-blue-600', active);
    btn.classList.toggle('text-white', active);
    btn.classList.toggle('border-blue-600', active);
    btn.classList.toggle('bg-[var(--sy-bg)]', !active);
    btn.classList.toggle('text-[var(--sy-text-secondary)]', !active);
    btn.classList.toggle('border-[var(--sy-border)]', !active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function bindFollowPrivacyButtons(): void {
  const sheet = document.getElementById('sheet-follow-privacy');
  if (!sheet) return;
  sheet.querySelectorAll<HTMLButtonElement>('button[data-fp-target]').forEach((btn) => {
    if (btn.dataset.fpBound === '1') return;
    btn.dataset.fpBound = '1';
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.fpTarget;
      const val = btn.dataset.fpVal;
      if (targetId && val) setFollowPrivacyChoice(targetId, val);
    });
  });
}

export function openFollowPrivacySheet(): void {
  closeSelfProfileMenu();
  const me = appState.myData;
  bindFollowPrivacyButtons();
  setFollowPrivacyChoice('fp-following-visibility', me?.followingVisibility || 'public');
  setFollowPrivacyChoice('fp-posts-visibility', me?.postsVisibility || 'public');
  setFollowPrivacyChoice('fp-who-can-follow', me?.whoCanFollow || 'everyone');
  openBottomSheet('sheet-follow-privacy');
}

export async function saveFollowPrivacySettings(): Promise<void> {
  if (!requireOnline()) return;
  const me = appState.myData;
  if (!me || !rtdb) return;

  const followVis = ((document.getElementById('fp-following-visibility') as HTMLInputElement | null)?.value ||
    'public') as ProfileVisibility;
  const postsVis = ((document.getElementById('fp-posts-visibility') as HTMLInputElement | null)?.value ||
    'public') as ProfileVisibility;
  const whoCanFollow = ((document.getElementById('fp-who-can-follow') as HTMLInputElement | null)?.value ||
    'everyone') as 'everyone' | 'contacts' | 'nobody';

  try {
    await update(ref(rtdb, `users/${me.uid}`), {
      followingVisibility: followVis,
      postsVisibility: postsVis,
      whoCanFollow,
    });
    me.followingVisibility = followVis;
    me.postsVisibility = postsVis;
    me.whoCanFollow = whoCanFollow;
    writeMeCache(me);
    closeBottomSheet('sheet-follow-privacy');
    showToast('Followers & Following settings saved!', 'success');
  } catch {
    showToast('Unable to save preferences right now.', 'error');
  }
}

export function openBlockedAccountsFromMenu(): void {
  closeSelfProfileMenu();
  void openSecurityCenter();
  setTimeout(() => {
    document.getElementById('security-blocked-users-list')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, 220);
}

export function openAboutAccountSheet(): void {
  closeUserProfileMenu();
  const user = getProfileForScope('viewed');
  const body = document.getElementById('about-account-body');
  if (!user || !body) return;

  const joinedLabel = user.joined ? new Date(Number(user.joined)).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : 'Unknown';
  const cleanLink = getCleanProfileShareUrl(user).replace(/^https?:\/\//i, '');
  const followersText = document.getElementById('up-followers-count')?.textContent || '0';
  const postsText = document.getElementById('up-posts-count')?.textContent || '0';

  body.innerHTML = `
    <div class="rounded-2xl border border-[var(--sy-border)] bg-[var(--sy-bg)] p-4 flex items-center gap-3">
      <img src="${escapeHtml(sanitizeUrl(user.pfp, buildAvatarFallback(user.name)))}" alt="" class="w-12 h-12 rounded-full object-cover border border-[var(--sy-border)]">
      <div class="min-w-0">
        <p class="text-sm font-black inline-flex items-center max-w-full"><span class="truncate">${escapeHtml(user.name)}</span>${user.isVerified ? getVerifiedBadgeMarkup(14) : ''}</p>
        <p class="text-[11px] text-[var(--sy-text-muted)] truncate">@${escapeHtml(user.username)}</p>
      </div>
    </div>
    <div class="rounded-2xl border border-[var(--sy-border)] bg-[var(--sy-bg)] divide-y divide-[var(--sy-border)]">
      <div class="px-4 py-3 flex items-center justify-between gap-2"><span class="text-[var(--sy-text-muted)] font-semibold">Profile Link</span><span class="font-bold text-blue-500 truncate">${escapeHtml(cleanLink)}</span></div>
      <div class="px-4 py-3 flex items-center justify-between gap-2"><span class="text-[var(--sy-text-muted)] font-semibold">Joined</span><span class="font-bold">${escapeHtml(joinedLabel)}</span></div>
      <div class="px-4 py-3 flex items-center justify-between gap-2"><span class="text-[var(--sy-text-muted)] font-semibold">Verified</span><span class="font-bold">${user.isVerified ? 'Yes' : 'No'}</span></div>
      <div class="px-4 py-3 flex items-center justify-between gap-2"><span class="text-[var(--sy-text-muted)] font-semibold">Followers</span><span class="font-bold">${escapeHtml(followersText)}</span></div>
      <div class="px-4 py-3 flex items-center justify-between gap-2"><span class="text-[var(--sy-text-muted)] font-semibold">Posts</span><span class="font-bold">${escapeHtml(postsText)}</span></div>
    </div>
  `;
  openBottomSheet('sheet-about-account');
}

export function toggleMuteViewedProfile(): void {
  const target = appState.viewingProfileUserObj;
  if (!target) return;
  const muted = readMutedProfileUids();
  if (muted.has(target.uid)) {
    muted.delete(target.uid);
    showToast(`Unmuted ${target.name}`, 'info');
  } else {
    muted.add(target.uid);
    showToast(`Muted notifications from ${target.name}`, 'info');
  }
  writeMutedProfileUids(muted);
  closeUserProfileMenu();
}

export async function toggleBlockViewedProfile(): Promise<void> {
  if (!requireOnline()) return;
  const myUid = appState.myData?.uid;
  const target = appState.viewingProfileUserObj;
  if (!myUid || !target || !rtdb || myUid === target.uid) return;

  const blockRef = ref(rtdb, `blocks/${myUid}/${target.uid}`);
  try {
    const snap = await get(blockRef);
    if (snap.exists()) {
      await remove(blockRef);
      showToast(`Unblocked ${target.name}`, 'success');
    } else {
      await set(blockRef, true);
      showToast(`Blocked ${target.name}`, 'info');
    }
    closeUserProfileMenu();
  } catch {
    showToast('Unable to update block status.', 'error');
  }
}
