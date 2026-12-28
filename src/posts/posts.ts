import { get, onValue, push, ref, remove, set, update } from 'firebase/database';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { appState } from '../app/state';
import { shouldAutoPreloadMedia } from '../utils/preferences';
import { triggerHaptic } from '../utils/haptics';
import { buildPostShareUrl, resolvePostShareKind } from '../utils/shareLinks';
import { isFeatureAllowed } from '../auth/auth';
import {
  fetchResolvedShareChats,
  openAppMediaModal,
  openFullscreenVideoPreview,
  openPhotoGalleryPreview,
} from '../chat/chat';
import { closeBottomSheet, openBottomSheet, registerSheetCloseHandler } from '../components/bottomSheet';
import { openConfirmSheet } from '../components/confirmModal';
import { registerCustomSelectHandler, setCustomSelectValue } from '../components/customSelect';
import { showToast } from '../components/toast';
import { clearSyphraVideoContainer, mountSyphraVideoPlayer } from '../components/videoPlayer';
import { auth, firestore, rtdb } from '../firebase/client';
import { extractModerationFrames, scheduleThreePassSafetyCheck } from '../moderation/safetyGuard';
import { pushAppNotification } from '../notifications/notifications';
import { getStoryRingState, getStoryRingWrapperClasses } from '../stories/storyRing';
import { apiFetch } from '../services/api';
import type {
  CommentRecord,
  PostPhotoLayout,
  PostRecord,
  PostReelAudio,
  ProfileVisibility,
  UserProfile,
} from '../types/models';
import {
  isPlaceholderDisplayName,
  mergeUserCacheEntry,
  readUsersCacheStore,
  sanitizeCacheableImageUrl,
  sanitizePostEmbeddedAvatar,
  USERS_SNAPSHOT_STORAGE_KEY,
  writeUsersCacheStore,
  type CachedUserEntry,
} from '../utils/appCache';
import {
  captureVideoThumbnail,
  MAX_POST_VIDEO_DURATION_SEC,
  MAX_REEL_VIDEO_DURATION_SEC,
  openSafeFilePicker,
  readMediaDurationSec,
  uploadMediaFile,
} from '../utils/media';
import { requireOnline, runLockedAction } from '../utils/network';
import { rankFeedItemsWithAI, recordFeedInteraction } from '../utils/ranking';
import { attachAutoGrowTextarea, autoGrowTextarea } from '../utils/textarea';
import {
  buildAvatarFallback,
  escapeHtml,
  formatFriendlyError,
  formatRichPostText,
  getRelativeTimeString,
  getVerifiedBadgeMarkup,
  linkifyText,
  sanitizeUrl,
} from '../utils/sanitize';
import { buildHomeReelsShelfElement } from '../reels/reels';
import { isPostSavedInAnyCollection, openSaveToCollectionSheet } from './collections';
import {
  CREATE_POST_MAX_CAPTION,
  CREATE_POST_MAX_PHOTOS,
  CREATE_POST_TITLES,
  getPostFeelingMeta,
  isCreatePostSubmittable,
  POPULAR_LOCATIONS,
  POST_EMOJI_CHOICES,
  POST_FEELING_OPTIONS,
  REEL_AUDIO_PRESETS,
  stripFeelingEmoji,
} from './postCreatorConfig';

const POST_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🔥', '🥰'] as const;
const HIDDEN_POSTS_STORAGE_KEY = 'syphra_hidden_posts';
const HOME_FOLLOW_PREF_KEY = 'syphra_show_home_follow';
let activeReportPostTarget: { postId: string; authorUid: string } | null = null;
let selectedPostReportReason = 'nudity';
let postReactionOutsideBound = false;
let subscribedFollowsUid = '';

export function isHomeFollowButtonEnabled(): boolean {
  return typeof localStorage === 'undefined' || localStorage.getItem(HOME_FOLLOW_PREF_KEY) !== 'false';
}

export function syncHomeFollowButtonVisibility(): void {
  const showFollow = isHomeFollowButtonEnabled();
  document.querySelectorAll<HTMLElement>('[data-feed-follow-wrap]').forEach((wrap) => {
    wrap.className = showFollow ? 'inline-flex items-center gap-1.5' : 'hidden';
  });
}

export function syncFollowStateAcrossUI(targetUid?: string): void {
  syncHomeFollowButtonVisibility();
  document.querySelectorAll<HTMLButtonElement>('[data-feed-follow-uid]').forEach((btn) => {
    const uid = btn.dataset.feedFollowUid || '';
    if (targetUid && uid !== targetUid) return;
    const isFollowing = Boolean(uid && appState.followingUidSet.has(uid));
    btn.textContent = isFollowing ? 'Following' : 'Follow';
    btn.classList.toggle('text-blue-500', !isFollowing);
    btn.classList.toggle('text-[var(--sy-text-muted)]', isFollowing);
    btn.setAttribute('aria-pressed', isFollowing ? 'true' : 'false');
  });

  document.querySelectorAll<HTMLButtonElement>('[data-reel-follow-uid]').forEach((btn) => {
    const uid = btn.dataset.reelFollowUid || '';
    if (targetUid && uid !== targetUid) return;
    const isFollowing = Boolean(uid && appState.followingUidSet.has(uid));
    btn.textContent = isFollowing ? 'Following' : 'Follow';
    btn.classList.toggle('bg-white/20', isFollowing);
    btn.classList.toggle('border-white/45', isFollowing);
    btn.classList.toggle('bg-transparent', !isFollowing);
    btn.classList.toggle('border-white/85', !isFollowing);
    btn.classList.toggle('hover:bg-white/15', !isFollowing);
    btn.setAttribute('aria-pressed', isFollowing ? 'true' : 'false');
  });

  const activeViewingUid = appState.viewingProfileUid;
  if (activeViewingUid && (!targetUid || activeViewingUid === targetUid)) {
    const upBtn = document.getElementById('up-follow-btn');
    if (upBtn) {
      const isFollowing = appState.followingUidSet.has(activeViewingUid);
      if (isFollowing) {
        upBtn.innerHTML = '<i class="fas fa-user-check text-blue-500"></i> Following';
        upBtn.classList.remove('bg-blue-600', 'hover:bg-blue-700', 'text-white');
        upBtn.classList.add('bg-[var(--sy-surface)]', 'text-[var(--sy-text)]', 'border', 'border-[var(--sy-border)]');
      } else {
        upBtn.innerHTML = '<i class="fas fa-user-plus"></i> Follow';
        upBtn.classList.add('bg-blue-600', 'hover:bg-blue-700', 'text-white');
        upBtn.classList.remove('bg-[var(--sy-surface)]', 'text-[var(--sy-text)]', 'border', 'border-[var(--sy-border)]');
      }
    }
  }
}

export function subscribeMyFollowsRealtime(uid?: string): void {
  const myUid = uid || appState.myData?.uid;
  if (!myUid || !rtdb) return;
  if (subscribedFollowsUid === myUid) return;
  subscribedFollowsUid = myUid;

  const unsub = onValue(
    ref(rtdb, `follows/${myUid}`),
    (snap) => {
      const val = snap.exists() ? (snap.val() as Record<string, boolean>) : {};
      appState.followingUidSet = new Set(Object.keys(val).filter((k) => Boolean(val[k])));
      syncFollowStateAcrossUI();
    },
    () => undefined,
  );
  appState.listeners.register('follows:me', unsub);
}

export function normalizePostVisibility(raw?: string): ProfileVisibility {
  if (raw === 'contacts' || raw === 'private') return raw;
  return 'public';
}

export function formatPostVisibilityLabel(vis?: ProfileVisibility): string {
  const normalized = normalizePostVisibility(vis);
  if (normalized === 'private') return 'Only Me';
  if (normalized === 'contacts') return 'Contacts';
  return 'Public';
}

export function formatCreatePostPrivacyLabel(vis?: ProfileVisibility): string {
  const normalized = normalizePostVisibility(vis);
  if (normalized === 'private') return 'Only Me';
  if (normalized === 'contacts') return 'Contacts';
  return 'Public';
}

export function toggleCreatePostPrivacyMenu(force?: boolean): void {
  const menu = document.getElementById('create-post-privacy-menu');
  if (!menu) return;
  const shouldOpen = typeof force === 'boolean' ? force : menu.classList.contains('hidden');
  menu.classList.toggle('hidden', !shouldOpen);
}

export function selectCreatePostPrivacy(rawValue: string): void {
  toggleCreatePostPrivacyMenu(false);
  syncPostVisibilityPickerUi(rawValue);
}

export function syncPostVisibilityPickerUi(rawValue: string): void {
  const vis = normalizePostVisibility(rawValue);
  appState.createPostVisibility = vis;
  setCustomSelectValue('post-visibility-select', vis);

  const iconClass =
    vis === 'private'
      ? 'fas fa-lock text-amber-400'
      : vis === 'contacts'
        ? 'fas fa-user-friends text-emerald-400'
        : 'fas fa-globe-americas text-sky-400';

  const homeIcon = document.getElementById('home-composer-visibility-icon');
  if (homeIcon) homeIcon.className = iconClass;

  const modalLabel = document.getElementById('create-post-visibility-label');
  if (modalLabel) modalLabel.textContent = formatCreatePostPrivacyLabel(vis);

  const modalIcon = document.getElementById('create-post-visibility-icon');
  if (modalIcon) modalIcon.className = iconClass;

  document.querySelectorAll<HTMLButtonElement>('[data-create-privacy-opt]').forEach((btn) => {
    const active = btn.dataset.createPrivacyOpt === vis;
    btn.classList.toggle('bg-blue-600/12', active);
    btn.classList.toggle('text-blue-500', active);
  });
}

const CONTACTS_CACHE_TTL_MS = 60_000;
let cachedContactsUid = '';
let cachedContactsAt = 0;
let inFlightContactsLoad: Promise<Set<string>> | null = null;

export function seedContactsCache(myUid: string, contacts: Set<string>): void {
  if (!myUid) return;
  appState.contactUidSet = contacts;
  cachedContactsUid = myUid;
  cachedContactsAt = Date.now();
}

export function invalidateContactsCache(): void {
  cachedContactsUid = '';
  cachedContactsAt = 0;
  inFlightContactsLoad = null;
}

export async function fetchActiveContactUidSet(myUid: string, forceRefresh = false): Promise<Set<string>> {
  if (!myUid || !rtdb) return new Set<string>();
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedContactsUid === myUid &&
    now - cachedContactsAt < CONTACTS_CACHE_TTL_MS &&
    appState.contactUidSet
  ) {
    return appState.contactUidSet;
  }
  if (!forceRefresh && inFlightContactsLoad && cachedContactsUid === myUid) {
    return inFlightContactsLoad;
  }

  cachedContactsUid = myUid;
  const pending = (async () => {
    try {
      const snap = await get(ref(rtdb, `user_chats/${myUid}`));
      const contacts = new Set<string>();
      if (snap.exists()) {
        const val = snap.val() as Record<string, Record<string, unknown> | null>;
        Object.entries(val).forEach(([partnerId, meta]) => {
          if (!partnerId || partnerId.startsWith('-') || !meta || typeof meta !== 'object') return;
          if (meta.deleted === true) return;
          contacts.add(partnerId);
        });
      }
      seedContactsCache(myUid, contacts);
      return contacts;
    } catch {
      return appState.contactUidSet || new Set<string>();
    } finally {
      inFlightContactsLoad = null;
    }
  })();

  inFlightContactsLoad = pending;
  return pending;
}

export function canViewerAccessPostVisibility(
  post: Pick<PostRecord, 'authorUid' | 'visibility'>,
  myUid: string,
  contactUidSet: Set<string>,
): boolean {
  if (!post.authorUid) return false;
  if (myUid && post.authorUid === myUid) return true;
  const vis = normalizePostVisibility(post.visibility);
  if (vis === 'public') return true;
  if (vis === 'contacts') return contactUidSet.has(post.authorUid);
  return false;
}

function readHiddenPostIds(): Set<string> {
  try {
    const raw = localStorage.getItem(HIDDEN_POSTS_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function writeHiddenPostIds(ids: Set<string>): void {
  try {
    localStorage.setItem(HIDDEN_POSTS_STORAGE_KEY, JSON.stringify(Array.from(ids).slice(-200)));
  } catch {
    // ignore quota errors
  }
}

function formatCaptionWithHashtags(rawText: string): string {
  return formatRichPostText(rawText);
}

export async function toggleFeedFollowAuthor(targetUid: string, targetName: string): Promise<void> {
  if (!requireOnline()) return;
  const myUid = appState.myData?.uid;
  if (!myUid || !targetUid || targetUid === myUid || !rtdb) return;

  await runLockedAction(`feed:follow:${targetUid}`, async () => {
    const followRef = ref(rtdb, `follows/${myUid}/${targetUid}`);
    const followerRef = ref(rtdb, `followers/${targetUid}/${myUid}`);
    let nextFollowing = false;
    let prevFollowing = appState.followingUidSet.has(targetUid);
    try {
      const snap = await get(followRef);
      prevFollowing = snap.exists();
      nextFollowing = !prevFollowing;

      if (nextFollowing) {
        appState.followingUidSet.add(targetUid);
        syncFollowStateAcrossUI(targetUid);
        await Promise.all([set(followRef, true), set(followerRef, true)]);
        showToast(`Following ${targetName}`, 'success');
        void pushAppNotification({
          recipientUid: targetUid,
          type: 'follow',
          title: 'New Follower',
          body: `${appState.myData?.name || 'Someone'} started following you.`,
          targetId: myUid,
        });
      } else {
        appState.followingUidSet.delete(targetUid);
        syncFollowStateAcrossUI(targetUid);
        await Promise.all([remove(followRef), remove(followerRef)]);
        showToast(`Unfollowed ${targetName}`, 'info');
      }
    } catch (err) {
      if (prevFollowing) appState.followingUidSet.add(targetUid);
      else appState.followingUidSet.delete(targetUid);
      syncFollowStateAcrossUI(targetUid);
      console.warn('[RTDB denied] toggleFeedFollowAuthor:', err);
      showToast('Unable to update follow status right now.', 'error');
    }
  });
}

export interface PostsHooks {
  onOpenUserProfile?: (uid: string) => void;
  onOpenChatFromShare?: (partnerUid: string, partnerName: string, partnerPfp: string) => void;
}

let postsHooks: PostsHooks = {};
let activeCreateMode: 'text' | 'image' | 'video' | 'reel' = 'text';
let selectedPostFiles: File[] = [];
let selectedPostPhotoLayout: PostPhotoLayout = 'grid';

const POST_PHOTO_LAYOUT_OPTIONS: Array<{ id: PostPhotoLayout; label: string; icon: string }> = [
  { id: 'grid', label: 'Grid', icon: 'fa-th-large' },
  { id: 'split-v', label: 'Columns', icon: 'fa-columns' },
  { id: 'split-h', label: 'Stacked', icon: 'fa-grip-lines' },
  { id: 'hero-top', label: 'Hero', icon: 'fa-window-maximize' },
  { id: 'mosaic', label: 'Mosaic', icon: 'fa-border-all' },
  { id: 'carousel', label: 'Swipe', icon: 'fa-images' },
];

function resolvePostPhotoLayout(raw: unknown): PostPhotoLayout {
  if (
    raw === 'grid' ||
    raw === 'split-v' ||
    raw === 'split-h' ||
    raw === 'hero-top' ||
    raw === 'mosaic' ||
    raw === 'carousel'
  ) {
    return raw;
  }
  return 'grid';
}

function getMultiPhotoLayoutClass(layout: PostPhotoLayout): string {
  switch (layout) {
    case 'split-v':
      return 'sy-photo-layout-split-v';
    case 'split-h':
      return 'sy-photo-layout-split-h';
    case 'hero-top':
      return 'sy-photo-layout-hero-top';
    case 'mosaic':
      return 'sy-photo-layout-mosaic';
    case 'carousel':
      return 'sy-photo-layout-carousel hide-scrollbar';
    default:
      return 'sy-photo-layout-grid';
  }
}

function buildMultiPhotoLayoutHtml(
  urls: string[],
  layout: PostPhotoLayout,
  options: { previewMode?: boolean } = {},
): string {
  const preview = Boolean(options.previewMode);
  const isCarousel = layout === 'carousel';
  const maxVisible = isCarousel ? urls.length : preview ? Math.min(urls.length, 4) : 4;
  const visible = urls.slice(0, maxVisible);
  const extraCount = preview ? 0 : Math.max(0, urls.length - visible.length);
  const layoutCls = getMultiPhotoLayoutClass(layout);

  const renderTile = (u: string, idx: number, extraCls = '') => {
    const isLastMore = !isCarousel && idx === visible.length - 1 && extraCount > 0;
    const roundedCls = preview ? 'rounded-xl border border-[var(--sy-border)]' : '';
    const imgAttrs = preview
      ? `data-post-preview-idx="${idx}"`
      : `loading="lazy"`;
    const wrapAttrs = preview
      ? ''
      : `data-feed-grid-photo="${escapeHtml(u)}" data-feed-grid-index="${idx}"`;
    const removeBtn = preview
      ? `<button type="button" onclick="removeCreatePostPhotoAt(${idx})" aria-label="Remove photo" class="sy-keep-white absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 text-white text-[10px] flex items-center justify-center shadow hover:bg-red-600 transition"><i class="sy-keep-white fas fa-times"></i></button>`
      : '';
    const carouselBadge =
      isCarousel && urls.length > 1
        ? `<span class="sy-keep-white absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-bold tabular-nums pointer-events-none">${idx + 1}/${urls.length}</span>`
        : '';
    const moreOverlay = isLastMore
      ? `<div class="sy-keep-white absolute inset-0 bg-black/60 flex items-center justify-center text-white text-lg font-black">+${extraCount}</div>`
      : '';
    return `
      <div class="relative overflow-hidden cursor-pointer bg-zinc-900 ${roundedCls} ${extraCls}" ${wrapAttrs}>
        <img src="${escapeHtml(u)}" alt="" ${imgAttrs} class="w-full h-full object-cover block">
        ${removeBtn}
        ${carouselBadge}
        ${moreOverlay}
      </div>`;
  };

  if (layout === 'hero-top' && visible.length >= 2) {
    const main = renderTile(visible[0], 0, 'sy-photo-hero-main');
    const rest = visible.slice(1).map((u, i) => renderTile(u, i + 1)).join('');
    return `<div ${preview ? 'id="create-post-photo-grid"' : ''} class="${layoutCls} w-full">${main}<div class="sy-photo-hero-row">${rest}</div></div>`;
  }

  if (layout === 'mosaic' && visible.length >= 2) {
    const main = renderTile(visible[0], 0, 'sy-photo-mosaic-main');
    const side = visible.slice(1).map((u, i) => renderTile(u, i + 1)).join('');
    return `<div ${preview ? 'id="create-post-photo-grid"' : ''} class="${layoutCls} w-full">${main}<div class="sy-photo-mosaic-side">${side}</div></div>`;
  }

  const tileCls =
    layout === 'grid'
      ? visible.length === 2
        ? 'aspect-[4/5]'
        : 'aspect-square'
      : '';

  return `<div ${preview ? 'id="create-post-photo-grid"' : ''} class="${layoutCls} w-full">${visible
    .map((u, idx) => renderTile(u, idx, tileCls))
    .join('')}</div>`;
}

export function setCreatePostPhotoLayout(layout: PostPhotoLayout): void {
  selectedPostPhotoLayout = resolvePostPhotoLayout(layout);
  renderCreatePostMediaPreview();
}
let selectedPostObjectUrls: string[] = [];
let selectedPostVideoThumb = '';
let selectedPostMediaKind: 'image' | 'video' | null = null;
let selectedPostFeeling = '';
let selectedPostLocation = '';
let activeCreateTool: 'emoji' | 'feeling' | 'location' | null = null;
let selectedReelAudio: PostReelAudio | null = REEL_AUDIO_PRESETS[0];
let videoObserver: IntersectionObserver | null = null;
let feedInitialised = false;

export type EnrichedFeedPost = PostRecord & {
  author: UserProfile;
  likesCount: number;
  commentsCount: number;
};

export const INITIAL_HOME_FEED_BATCH = 5;
export const HOME_FEED_CHUNK_SIZE = 6;
const FEED_CACHE_TTL_MS = 120_000;
let cachedFeedPosts: EnrichedFeedPost[] | null = null;
let cachedFeedComplete = false;
let cachedFeedAt = 0;
let homeFeedLoadToken = 0;
let postDetailToken = 0;
let sharePostToken = 0;
const inFlightProfileLoads = new Map<string, Promise<UserProfile | null>>();

const HOME_SNAPSHOT_STORAGE_KEY = 'syphra_home_cache_v2';
const HOME_SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60_000;
export { USERS_SNAPSHOT_STORAGE_KEY };
let persistentUsersHydrated = false;
let persistUsersTimer: ReturnType<typeof setTimeout> | null = null;
const persistentUsersMap = new Map<string, CachedUserEntry>();
const hydratedFullProfiles = new Set<string>();

function isPlaceholderAuthorName(name: string | undefined | null): boolean {
  return isPlaceholderDisplayName(name);
}

export function hydratePersistentUsersCache(): void {
  if (persistentUsersHydrated) return;
  persistentUsersHydrated = true;
  const stored = readUsersCacheStore();
  Object.entries(stored).forEach(([uid, entry]) => {
    persistentUsersMap.set(uid, entry);
    if (!appState.usersCache.get(uid)) {
      appState.usersCache.set(uid, {
        uid: entry.uid,
        name: entry.name,
        username: entry.username,
        phone: '',
        email: '',
        bio: entry.bio || '',
        pfp: entry.pfp || '',
        coverPhoto: entry.coverPhoto || '',
        joined: entry.joined || 0,
        isVerified: Boolean(entry.isVerified),
        channelLink: entry.channelLink,
        followingVisibility: entry.followingVisibility,
        postsVisibility: entry.postsVisibility,
        phoneVisibility: entry.phoneVisibility,
        emailVisibility: entry.emailVisibility,
      });
    }
  });
}

function schedulePersistUsersCache(latestProfile?: UserProfile): void {
  hydratePersistentUsersCache();
  if (latestProfile && latestProfile.uid && !isPlaceholderAuthorName(latestProfile.name)) {
    const existing = persistentUsersMap.get(latestProfile.uid);
    persistentUsersMap.set(latestProfile.uid, mergeUserCacheEntry(existing, latestProfile));
  }
  if (persistUsersTimer) return;
  persistUsersTimer = setTimeout(() => {
    persistUsersTimer = null;
    writeUsersCacheStore(persistentUsersMap);
  }, 250);
}

function deriveCloudinaryVideoThumb(videoUrl: string): string {
  const safe = sanitizeUrl(videoUrl);
  if (!safe) return '';
  if (/res\.cloudinary\.com\/[^/]+\/video\/upload\//i.test(safe)) {
    return safe
      .replace(/\/video\/upload\/(?:[^/]+\/)?/, '/video/upload/so_0,w_720,q_auto:good,f_jpg/')
      .replace(/\.(mp4|webm|mov|m4v)(\?.*)?$/i, '.jpg$2');
  }
  return '';
}

function readHomeSnapshot(myUid: string): EnrichedFeedPost[] | null {
  try {
    if (typeof localStorage === 'undefined' || !myUid) return null;
    const raw = localStorage.getItem(HOME_SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { uid?: string; savedAt?: number; items?: EnrichedFeedPost[] };
    if (parsed.uid !== myUid || !Array.isArray(parsed.items) || parsed.items.length === 0) return null;
    if (Date.now() - Number(parsed.savedAt || 0) > HOME_SNAPSHOT_MAX_AGE_MS) return null;
    return parsed.items;
  } catch {
    return null;
  }
}

function writeHomeSnapshot(myUid: string, items: EnrichedFeedPost[]): void {
  try {
    if (typeof localStorage === 'undefined' || !myUid) return;
    // Never poison cache with placeholder author entries or fake SVG fallback avatars
    const slim = items
      .filter((item) => !isReelPost(item) && !isPlaceholderAuthorName(item.author?.name))
      .slice(0, INITIAL_HOME_FEED_BATCH)
      .map((item) => ({
        ...item,
        author: {
          uid: item.author.uid,
          name: item.author.name,
          username: item.author.username,
          phone: '',
          email: '',
          bio: '',
          pfp: sanitizeCacheableImageUrl(item.author.pfp),
          coverPhoto: sanitizeCacheableImageUrl(item.author.coverPhoto),
          joined: item.author.joined,
          isVerified: item.author.isVerified,
        },
      }));
    if (slim.length === 0) return;
    localStorage.setItem(
      HOME_SNAPSHOT_STORAGE_KEY,
      JSON.stringify({ uid: myUid, savedAt: Date.now(), items: slim }),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function invalidateFeedCache(): void {
  cachedFeedPosts = null;
  cachedFeedComplete = false;
  cachedFeedAt = 0;
  cachedRawPostsMap = null;
  cachedRawPostsAt = 0;
  inFlightRawPostsPromise = null;
  homeFeedLoadToken += 1;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(HOME_SNAPSHOT_STORAGE_KEY);
      localStorage.removeItem('syphra_home_cache_v1');
      localStorage.removeItem('syphra_reels_cache_v1');
      localStorage.removeItem('syphra_reels_cache_v2');
    }
  } catch {
    // ignore
  }
}

export function configurePostsHooks(hooks: PostsHooks): void {
  postsHooks = { ...postsHooks, ...hooks };
}

export function normalizeUserProfile(uid: string, raw: Record<string, unknown> | null | undefined): UserProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const pickString = (...values: unknown[]): string => {
    for (const v of values) {
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return '';
  };
  const firstLast = [
    typeof raw.firstName === 'string' ? raw.firstName.trim() : '',
    typeof raw.lastName === 'string' ? raw.lastName.trim() : '',
  ]
    .filter(Boolean)
    .join(' ');
  const emailRaw = typeof raw.email === 'string' ? raw.email.trim() : '';
  const emailPrefix = emailRaw.includes('@') ? emailRaw.split('@')[0].trim() : '';
  const fallbackName = pickString(
    raw.name,
    raw.displayName,
    raw.fullName,
    raw.fullname,
    firstLast,
    raw.username,
    raw.handle,
    emailPrefix,
  );
  const username = pickString(raw.username, raw.handle, emailPrefix, uid.slice(0, 6));
  const rawPfp = pickString(
    raw.pfp,
    raw.photoURL,
    raw.photoUrl,
    raw.avatar,
    raw.avatarUrl,
    raw.profilePic,
    raw.profilePhoto,
    raw.image,
  );
  const rawCover = pickString(
    raw.coverPhoto,
    raw.coverUrl,
    raw.cover,
    raw.banner,
    raw.bannerUrl,
    raw.coverImage,
  );
  return {
    ...(raw as unknown as UserProfile),
    uid: pickString(raw.uid) || uid,
    name: fallbackName || username,
    username: username || uid.slice(0, 6),
    phone: typeof raw.phone === 'string' ? raw.phone : '',
    email: emailRaw,
    bio: typeof raw.bio === 'string' ? raw.bio : '',
    pfp: sanitizeUrl(rawPfp),
    coverPhoto: sanitizeUrl(rawCover),
    joined: Number(raw.joined) || Date.now(),
  };
}

export async function getCachedUserProfile(
  uid: string,
  options?: { forceRefresh?: boolean },
): Promise<UserProfile | null> {
  if (!uid) return null;
  if (appState.myData?.uid === uid && !options?.forceRefresh) return appState.myData;
  hydratePersistentUsersCache();
  const cached = appState.usersCache.get(uid);
  const hasRealCachedPfp = Boolean(cached && sanitizeCacheableImageUrl(cached.pfp));
  if (
    !options?.forceRefresh &&
    cached &&
    !isPlaceholderAuthorName(cached.name) &&
    (hydratedFullProfiles.has(uid) || hasRealCachedPfp)
  ) {
    return cached;
  }

  const existing = inFlightProfileLoads.get(uid);
  if (existing && !options?.forceRefresh) return existing;

  const pending = (async () => {
    const evictDeleted = () => {
      hydratedFullProfiles.delete(uid);
      appState.usersCache.invalidate(uid);
    };
    const tryFetch = async (): Promise<{ status: 'found'; profile: UserProfile } | { status: 'deleted' } | { status: 'error' }> => {
      try {
        const snap = await withTimeout(get(ref(rtdb, `users/${uid}`)), 5000, null);
        if (!snap) return { status: 'error' };
        if (!snap.exists()) return { status: 'deleted' };
        const raw = snap.val() as Record<string, unknown>;
        if (!raw || raw.deletedAt) return { status: 'deleted' };
        const profile = normalizeUserProfile(uid, raw);
        if (!profile) return { status: 'deleted' };
        const merged: UserProfile = {
          ...cached,
          ...profile,
          pfp: profile.pfp || sanitizeCacheableImageUrl(cached?.pfp) || '',
          coverPhoto:
            profile.coverPhoto === '' ? '' : profile.coverPhoto || sanitizeCacheableImageUrl(cached?.coverPhoto) || '',
        };
        hydratedFullProfiles.add(uid);
        appState.usersCache.set(uid, merged);
        if (appState.myData?.uid === uid) {
          appState.myData = { ...appState.myData, ...merged };
        }
        if (!isPlaceholderAuthorName(merged.name)) {
          schedulePersistUsersCache(merged);
        }
        return { status: 'found', profile: merged };
      } catch {
        return { status: 'error' };
      }
    };
    try {
      const first = await tryFetch();
      if (first.status === 'found') return first.profile;
      if (first.status === 'deleted') {
        evictDeleted();
        return null;
      }
      await new Promise((r) => setTimeout(r, 200));
      const second = await tryFetch();
      if (second.status === 'found') return second.profile;
      if (second.status === 'deleted') {
        evictDeleted();
        return null;
      }
      return cached && !isPlaceholderAuthorName(cached.name) ? cached : null;
    } catch {
      return cached && !isPlaceholderAuthorName(cached.name) ? cached : null;
    }
  })().finally(() => {
    inFlightProfileLoads.delete(uid);
  });

  inFlightProfileLoads.set(uid, pending);
  return pending;
}

function resolveAuthorFallbackFromPost(post: PostRecord): UserProfile | null {
  const cached = appState.usersCache.get(post.authorUid);
  const embeddedPfp = sanitizeCacheableImageUrl(post.authorPfp);
  if (cached && !isPlaceholderAuthorName(cached.name)) {
    if (!sanitizeCacheableImageUrl(cached.pfp) && embeddedPfp) {
      return { ...cached, pfp: embeddedPfp };
    }
    return cached;
  }
  const rawName = (post.authorName || '').trim();
  if (isPlaceholderAuthorName(rawName)) return null;
  const safeUsername = (post.authorUsername || '').trim();
  const liveSelfVerified = appState.myData?.uid === post.authorUid ? appState.myData.isVerified : undefined;
  return {
    uid: post.authorUid,
    name: rawName,
    username: safeUsername,
    phone: '',
    email: '',
    bio: '',
    pfp: embeddedPfp || buildAvatarFallback(rawName),
    joined: post.time,
    isVerified: liveSelfVerified !== undefined ? Boolean(liveSelfVerified) : Boolean(post.authorVerified),
  };
}

const extraBackgroundPausers = new Set<() => void>();

export function registerBackgroundAudioPauser(pauser: () => void): () => void {
  extraBackgroundPausers.add(pauser);
  return () => {
    extraBackgroundPausers.delete(pauser);
  };
}

export function pauseAllFeedVideos(): void {
  document.querySelectorAll<HTMLVideoElement>('video').forEach((vid) => {
    if (vid.id === 'local-video' || vid.id === 'remote-video' || vid.closest('#modal-call-screen')) {
      return;
    }
    try {
      vid.pause();
    } catch {
      // ignore
    }
  });
  document.querySelectorAll<HTMLAudioElement>('audio').forEach((aud) => {
    if (aud.id === 'remote-audio' || aud.closest('#modal-call-screen')) {
      return;
    }
    try {
      aud.pause();
    } catch {
      // ignore
    }
  });
  extraBackgroundPausers.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore
    }
  });
}

const recordedPostViewsSet = new Set<string>();
const pendingPostViewsSet = new Set<string>();
const LOCAL_VIEWED_STORAGE_KEY = 'syphra_viewed_posts_v1';

function readLocalViewedKeys(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(LOCAL_VIEWED_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveLocalViewedKey(dedupeKey: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const existing = Array.from(readLocalViewedKeys());
    if (existing.includes(dedupeKey)) return;
    existing.push(dedupeKey);
    localStorage.setItem(LOCAL_VIEWED_STORAGE_KEY, JSON.stringify(existing.slice(-250)));
  } catch {
    // ignore storage errors
  }
}

export function getEffectivePostViewCount(
  compositeKey: string,
  serverCount: number,
  likesCount = 0,
): number {
  const myUid = appState.myData?.uid || '';
  const hasLocal = myUid
    ? recordedPostViewsSet.has(`${myUid}:${compositeKey}`) ||
      readLocalViewedKeys().has(`${myUid}:${compositeKey}`)
    : false;
  return Math.max(
    Math.max(0, Number(serverCount) || 0),
    Math.max(0, Number(likesCount) || 0),
    hasLocal ? 1 : 0,
  );
}

function formatCompactFeedViews(count: number): string {
  const safe = Math.max(0, Math.round(count || 0));
  if (safe >= 1_000_000) return `${(safe / 1_000_000).toFixed(safe >= 10_000_000 ? 0 : 1)}M`;
  if (safe >= 1_000) return `${(safe / 1_000).toFixed(safe >= 10_000 ? 0 : 1)}K`;
  return String(safe);
}

function bumpDisplayedViewCounts(compositeKey: string): void {
  const formatted = formatCompactFeedViews(getEffectivePostViewCount(compositeKey, 0));
  document
    .querySelectorAll<HTMLElement>(`[data-prof-views="${compositeKey}"]`)
    .forEach((el) => {
      const current = parseInt((el.textContent || '0').replace(/[^0-9]/g, ''), 10) || 0;
      if (current < 1) {
        el.textContent = formatted;
      }
    });
}

export function recordPostView(postId: string, authorUid: string): void {
  const myUid = appState.myData?.uid;
  if (!myUid || !postId || !authorUid) return;
  const compositeKey = `${authorUid}_${postId}`;
  const dedupeKey = `${myUid}:${compositeKey}`;
  const confirmedLocal = readLocalViewedKeys().has(dedupeKey);
  recordedPostViewsSet.add(dedupeKey);
  bumpDisplayedViewCounts(compositeKey);
  if (confirmedLocal || pendingPostViewsSet.has(dedupeKey) || !rtdb) return;

  pendingPostViewsSet.add(dedupeKey);
  void set(ref(rtdb, `post_views/${compositeKey}/${myUid}`), true)
    .then(() => {
      saveLocalViewedKey(dedupeKey);
    })
    .catch((err) => {
      console.warn('Unable to record view count (will retry):', err);
    })
    .finally(() => {
      pendingPostViewsSet.delete(dedupeKey);
    });
}

function syncFeedMuteButtonUi(videoEl: HTMLVideoElement, muteBtn: HTMLButtonElement | null): void {
  if (!muteBtn) return;
  const icon = muteBtn.querySelector('i');
  if (icon) {
    icon.className = videoEl.muted ? 'fas fa-volume-mute text-xs' : 'fas fa-volume-up text-xs';
  }
  muteBtn.setAttribute('aria-pressed', videoEl.muted ? 'true' : 'false');
}

let userUnmutedGestureBound = false;
export function canAutoplayInContext(context: 'home' | 'reels' | 'profile'): boolean {
  if (typeof document === 'undefined' || document.hidden) return false;
  if (appState.currentChatWithId) return false;

  if (appState.isDrawerOpen || appState.activeSubPage) return false;
  const alwaysBlockers = [
    'chat-room',
    'syphra-drawer-backdrop',
    'screen-notifications',
    'screen-search',
    'screen-security-center',
    'screen-support',
    'screen-report',
    'screen-info-page',
    'screen-account-edit',
    'screen-settings-account',
    'screen-settings-blocked',
    'screen-settings-delete',
    'screen-accounts-switcher',
    'modal-edit-profile',
    'modal-blue-tick',
    'modal-comments',
    'modal-call-screen',
    'modal-story-viewer',
    'modal-story-creator',
    'modal-chat-media-fullview',
    'sheet-create-post',
    'sheet-captured-preview',
    'screen-settings-devices',
    'screen-settings-privacy',
    'screen-settings-notifications',
    'screen-settings-storage',
    'screen-settings-language',
    'screen-settings-chatlock',
    'screen-settings-2fa',
    'screen-chat-bubble-themes',
    'modal-group-profile',
    'modal-post-detail',
    'modal-confirm-dialog',
    'modal-delete-account',
    'sheet-reel-options',
    'sheet-post-options',
    'sheet-post-comments',
    'sheet-share-post',
    'sheet-report-post',
    'sheet-story-insights',
    'sheet-forgot-password',
    'sheet-verify-email-otp',
    'sheet-account-email-verify',
  ];
  if (
    alwaysBlockers.some((id) => {
      const el = document.getElementById(id);
      return el && !el.classList.contains('hidden');
    })
  ) {
    return false;
  }
  if (document.querySelector('[data-bottom-sheet]:not(.hidden)')) {
    return false;
  }

  if (context === 'profile') {
    const upModal = document.getElementById('modal-user-profile');
    const upOpen = Boolean(upModal && !upModal.classList.contains('hidden'));
    return upOpen || appState.currentTab === 'profile';
  }

  const upModal = document.getElementById('modal-user-profile');
  if (upModal && !upModal.classList.contains('hidden')) return false;

  return appState.currentTab === context;
}

function bindOneTimeAutoUnmute(): void {
  if (userUnmutedGestureBound || typeof document === 'undefined') return;
  userUnmutedGestureBound = true;
  const unlock = () => {
    if (!canAutoplayInContext('home')) return;
    document.querySelectorAll<HTMLVideoElement>('video.sy-feed-video').forEach((v) => {
      if (!v.paused && v.dataset.userMuted !== 'true') {
        v.muted = false;
        const btn = v.closest('[data-feed-video-host]')?.querySelector<HTMLButtonElement>('[data-feed-mute-btn]') || null;
        syncFeedMuteButtonUi(v, btn);
      }
    });
  };
  document.addEventListener('pointerdown', unlock, { passive: true, once: true });
}

function setupVideoViewportObserver(): void {
  videoObserver?.disconnect();
  if (typeof IntersectionObserver === 'undefined') return;
  bindOneTimeAutoUnmute();

  videoObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const video = entry.target as HTMLVideoElement;
        const host = video.closest('[data-feed-video-host]');
        const muteBtn = host?.querySelector<HTMLButtonElement>('[data-feed-mute-btn]') || null;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.5 && canAutoplayInContext('home')) {
          const preferUnmuted = video.dataset.userMuted !== 'true';
          video.muted = !preferUnmuted;
          syncFeedMuteButtonUi(video, muteBtn);
          void video.play().catch(() => {
            if (!canAutoplayInContext('home')) {
              video.pause();
              return;
            }
            if (preferUnmuted) {
              // Browser autoplay policy blocked unmuted autoplay — start muted until user interacts
              video.muted = true;
              syncFeedMuteButtonUi(video, muteBtn);
              void video.play().catch(() => undefined);
            }
          });
          const pId = video.dataset.feedPostId || '';
          const aUid = video.dataset.feedAuthorUid || '';
          if (pId && aUid) recordPostView(pId, aUid);
        } else {
          video.pause();
        }
      });
    },
    { threshold: [0.35, 0.5] },
  );

  document.querySelectorAll<HTMLVideoElement>('video.sy-feed-video').forEach((v) => {
    videoObserver?.observe(v);
  });
}

let homeFeedSessionSeed = Math.random();

export function rankAndSortFeed(
  posts: Array<PostRecord & { author: UserProfile; likesCount: number; commentsCount: number }>,
): Array<PostRecord & { author: UserProfile; likesCount: number; commentsCount: number }> {
  return rankFeedItemsWithAI(posts, {
    mode: 'home',
    myUid: appState.myData?.uid,
    followingSet: appState.followingUidSet,
    sessionSeed: homeFeedSessionSeed,
    shuffleVariety: true,
  });
}

export type RawPostsFetchResult =
  | { status: 'ok'; data: Record<string, Record<string, Partial<PostRecord>>> }
  | { status: 'empty' }
  | { status: 'error'; error: string };

const RAW_POSTS_CACHE_TTL_MS = 120_000;
let cachedRawPostsMap: Record<string, Record<string, Partial<PostRecord>>> | null = null;
let cachedRawPostsAt = 0;
let inFlightRawPostsPromise: Promise<RawPostsFetchResult> | null = null;

export function hasLoadedFeedSuccessfully(): boolean {
  return Boolean(cachedFeedPosts && cachedFeedPosts.length > 0);
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(fallback);
      });
  });
}

function withTimeoutReject<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export async function fetchRawPostsResult(forceRefresh = false): Promise<RawPostsFetchResult> {
  const now = Date.now();
  if (!forceRefresh && cachedRawPostsMap && now - cachedRawPostsAt < RAW_POSTS_CACHE_TTL_MS) {
    return { status: 'ok', data: cachedRawPostsMap };
  }
  if (!forceRefresh && inFlightRawPostsPromise) {
    return inFlightRawPostsPromise;
  }
  if (!rtdb) {
    return { status: 'error', error: 'Server problem. Please try again later.' };
  }

  const pending = (async (): Promise<RawPostsFetchResult> => {
    const startPostsRead = () => {
      const readPromise = get(ref(rtdb, 'posts'));
      // Warm cache even if a caller's timeout fires before the socket delivers data
      readPromise
        .then((lateSnap) => {
          if (lateSnap && lateSnap.exists()) {
            cachedRawPostsMap = lateSnap.val() as Record<string, Record<string, Partial<PostRecord>>>;
            cachedRawPostsAt = Date.now();
          }
        })
        .catch(() => undefined);
      return withTimeoutReject(readPromise, 15_000, 'Posts load');
    };
    try {
      let snap;
      try {
        snap = await startPostsRead();
      } catch (firstErr) {
        const msg = firstErr instanceof Error ? firstErr.message : String(firstErr || '');
        if (/permission/i.test(msg) && auth?.currentUser) {
          await auth.currentUser.getIdToken(true);
          snap = await startPostsRead();
        } else if (/timed out/i.test(msg)) {
          // Single automatic retry on transient timeout before giving up
          snap = await startPostsRead();
        } else {
          throw firstErr;
        }
      }
      if (!snap || !snap.exists()) {
        return { status: 'empty' };
      }
      const val = snap.val() as Record<string, Record<string, Partial<PostRecord>>>;
      cachedRawPostsMap = val;
      cachedRawPostsAt = Date.now();
      return { status: 'ok', data: val };
    } catch (err) {
      if (cachedRawPostsMap) {
        return { status: 'ok', data: cachedRawPostsMap };
      }
      console.warn('fetchRawPostsResult error:', err);
      return { status: 'error', error: formatFriendlyError(err, 'Server problem. Please try again later.') };
    } finally {
      inFlightRawPostsPromise = null;
    }
  })();

  inFlightRawPostsPromise = pending;
  return pending;
}

export function getCachedFeedReels(): EnrichedFeedPost[] {
  if (!cachedFeedPosts || cachedFeedPosts.length === 0) return [];
  return cachedFeedPosts.filter((p) => isReelPost(p) && Boolean(sanitizeUrl(p.url)));
}

export async function fetchReelsFast(forceRefresh = false): Promise<EnrichedFeedPost[]> {
  const myUid = appState.myData?.uid || '';
  if (!forceRefresh) {
    const memReels = getCachedFeedReels();
    if (memReels.length > 0) return memReels;
  }

  const [contactSet, rawResult] = await Promise.all([
    myUid ? withTimeout(fetchActiveContactUidSet(myUid), 2500, new Set<string>()) : Promise.resolve(new Set<string>()),
    fetchRawPostsResult(forceRefresh),
  ]);
  if (rawResult.status === 'error') {
    const fallbackReels = getCachedFeedReels();
    if (fallbackReels.length > 0) return fallbackReels;
    if (!cachedRawPostsMap) {
      throw new Error(rawResult.error);
    }
  }
  const sourceMap = rawResult.status === 'ok' ? rawResult.data : cachedRawPostsMap;
  if (!sourceMap) return [];
  if (rawResult.status === 'empty' && !cachedRawPostsMap) return [];

  const reelPosts = parseCandidatePosts(sourceMap, 40)
    .filter((p) => isReelPost(p) && Boolean(sanitizeUrl(p.url)) && canViewerAccessPostVisibility(p, myUid, contactSet))
    .slice(0, 20);

  // Deduplicate unique author UIDs: reuse cached/embedded real author names instantly without blocking
  hydratePersistentUsersCache();
  const authorMap = new Map<string, UserProfile | null>();
  const missingAuthorUids: string[] = [];
  for (const post of reelPosts) {
    if (authorMap.has(post.authorUid)) continue;
    const cachedAuthor = appState.myData?.uid === post.authorUid ? appState.myData : appState.usersCache.get(post.authorUid);
    if (cachedAuthor && !isPlaceholderAuthorName(cachedAuthor.name)) {
      authorMap.set(post.authorUid, cachedAuthor);
      continue;
    }
    const embedded = resolveAuthorFallbackFromPost(post);
    if (embedded) {
      authorMap.set(post.authorUid, embedded);
      continue;
    }
    authorMap.set(post.authorUid, null);
    missingAuthorUids.push(post.authorUid);
  }
  if (missingAuthorUids.length > 0) {
    await Promise.all(
      missingAuthorUids.map(async (uid) => {
        authorMap.set(uid, await withTimeout(getCachedUserProfile(uid), 1800, null));
      }),
    );
  }

  // Never emit placeholder @handle, None, or 'Syphra User' cards — only show reels with a real author name
  const resolved: EnrichedFeedPost[] = [];
  for (const post of reelPosts) {
    const author = authorMap.get(post.authorUid);
    const candidate =
      author && !isPlaceholderAuthorName(author.name)
        ? author
        : resolveAuthorFallbackFromPost(post);
    if (!candidate) continue;
    resolved.push({ ...post, author: candidate, likesCount: 0, commentsCount: 0 });
  }
  return resolved;
}

async function enrichPostBatch(posts: PostRecord[]): Promise<EnrichedFeedPost[]> {
  // Fast path: paint any post whose real author name is already cached or embedded in 0ms!
  // Only wait for users/${uid} when a post has NO real author name yet.
  hydratePersistentUsersCache();
  const authorMap = new Map<string, UserProfile | null>();
  const missingUids: string[] = [];

  for (const post of posts) {
    const uid = post.authorUid;
    if (!uid || authorMap.has(uid)) continue;
    const cached = appState.myData?.uid === uid ? appState.myData : appState.usersCache.get(uid);
    if (cached && !isPlaceholderAuthorName(cached.name)) {
      authorMap.set(uid, cached);
      continue;
    }
    const embedded = resolveAuthorFallbackFromPost(post);
    if (embedded) {
      authorMap.set(uid, embedded);
      continue;
    }
    authorMap.set(uid, null);
    missingUids.push(uid);
  }

  if (missingUids.length > 0) {
    await Promise.all(
      missingUids.map(async (uid) => {
        authorMap.set(uid, await withTimeout(getCachedUserProfile(uid), 1800, null));
      }),
    );
  }

  // Zero reaction/comment waterfall before paint — onValue populates live reactions smoothly right after render
  const out: EnrichedFeedPost[] = [];
  for (const post of posts) {
    const author = authorMap.get(post.authorUid) || null;
    const resolvedAuthor =
      author && !isPlaceholderAuthorName(author.name)
        ? author
        : resolveAuthorFallbackFromPost(post);
    if (!resolvedAuthor) continue;
    out.push({ ...post, author: resolvedAuthor, likesCount: 0, commentsCount: 0 });
  }
  return out;
}

let lastAuthorSyncKey = '';

export async function syncAuthorIdentityToOwnPosts(profile: UserProfile): Promise<void> {
  if (!rtdb || !profile?.uid || isPlaceholderAuthorName(profile.name)) return;
  if (auth?.currentUser && auth.currentUser.uid !== profile.uid) return;
  const safeName = profile.name.trim();
  const safeUsername = (profile.username || '').trim();
  const safePfp = sanitizePostEmbeddedAvatar(profile.pfp);
  const isVerified = Boolean(profile.isVerified);
  const stamp = `${profile.uid}|${safeName}|${safeUsername}|${safePfp}|${isVerified}`;
  if (lastAuthorSyncKey === stamp) return;

  try {
    const snap = await get(ref(rtdb, `posts/${profile.uid}`));
    if (!snap.exists()) {
      lastAuthorSyncKey = stamp;
      return;
    }
    const rawPosts = snap.val() as Record<string, Partial<PostRecord> | null>;
    const updates: Record<string, unknown> = {};
    Object.entries(rawPosts).forEach(([postId, post]) => {
      if (!post || typeof post !== 'object') return;
      const nextPfp = safePfp || sanitizePostEmbeddedAvatar(post.authorPfp);
      if (
        post.authorName !== safeName ||
        post.authorUsername !== safeUsername ||
        (post.authorPfp || '') !== nextPfp ||
        Boolean(post.authorVerified) !== isVerified
      ) {
        updates[`posts/${profile.uid}/${postId}/authorName`] = safeName;
        updates[`posts/${profile.uid}/${postId}/authorUsername`] = safeUsername;
        if (nextPfp) updates[`posts/${profile.uid}/${postId}/authorPfp`] = nextPfp;
        updates[`posts/${profile.uid}/${postId}/authorVerified`] = isVerified;
      }
    });
    if (Object.keys(updates).length > 0) {
      await update(ref(rtdb), updates);
    }
    lastAuthorSyncKey = stamp;

    // Also update currently mounted cards & cached feed immediately
    const badge = isVerified ? getVerifiedBadgeMarkup(14) : '';
    const displayPfp = sanitizeUrl(profile.pfp, buildAvatarFallback(safeName));
    document.querySelectorAll<HTMLElement>('[data-feed-author-name]').forEach((el) => {
      if (el.dataset.feedAuthorName === profile.uid) {
        el.innerHTML = `<span class="truncate leading-tight">${escapeHtml(safeName)}</span>${badge}`;
      }
    });
    document.querySelectorAll<HTMLImageElement>('[data-feed-author-pfp]').forEach((img) => {
      if (img.dataset.feedAuthorPfp === profile.uid) img.src = displayPfp;
    });
    if (cachedFeedPosts) {
      cachedFeedPosts.forEach((entry) => {
        if (entry.authorUid === profile.uid) entry.author = { ...profile };
      });
    }
  } catch {
    // non-fatal background backfill
  }
}

function hydrateHomeAuthorsInBackground(items: EnrichedFeedPost[], myUid: string): void {
  const missingUids = Array.from(
    new Set(
      items
        .filter((item) => {
          if (!item.authorUid || hydratedFullProfiles.has(item.authorUid)) return false;
          // Always hydrate once per session so fresh pfp and newly granted verified Blue Tick stay in sync
          const missingName = isPlaceholderAuthorName(item.author?.name);
          const missingPfp = !sanitizeCacheableImageUrl(item.author?.pfp);
          const needsBadgeCheck = !item.author?.isVerified && item.authorUid !== myUid;
          return missingName || missingPfp || needsBadgeCheck;
        })
        .map((item) => item.authorUid),
    ),
  );
  if (missingUids.length === 0) return;

  void Promise.all(
    missingUids.map(async (uid) => {
      const profile = await getCachedUserProfile(uid, { forceRefresh: true });
      if (!profile || isPlaceholderAuthorName(profile.name)) return;
      hydratedFullProfiles.add(uid);
      const safePfp = sanitizeUrl(profile.pfp, buildAvatarFallback(profile.name));
      const badge = profile.isVerified ? getVerifiedBadgeMarkup(14) : '';
      document.querySelectorAll<HTMLElement>('[data-feed-author-name]').forEach((el) => {
        if (el.dataset.feedAuthorName === uid) {
          el.innerHTML = `<span class="truncate leading-tight">${escapeHtml(profile.name)}</span>${badge}`;
        }
      });
      document.querySelectorAll<HTMLImageElement>('[data-feed-author-pfp]').forEach((img) => {
        if (img.dataset.feedAuthorPfp === uid) {
          img.src = safePfp;
        }
      });
      if (uid === myUid && sanitizeUrl(profile.pfp)) {
        if (appState.myData) appState.myData.pfp = safePfp;
        ['home-small-pfp', 'nav-profile-img', 'prof-img', 'drawer-profile-img'].forEach((elId) => {
          const el = document.getElementById(elId) as HTMLImageElement | null;
          if (el) el.src = safePfp;
        });
        document.querySelectorAll<HTMLImageElement>('img[data-my-story-avatar]').forEach((img) => {
          img.src = safePfp;
        });
      }
      items.forEach((entry) => {
        if (entry.authorUid === uid) entry.author = profile;
      });
      if (cachedFeedPosts) {
        cachedFeedPosts.forEach((entry) => {
          if (entry.authorUid === uid) entry.author = profile;
        });
      }
    }),
  ).then(() => {
    if (myUid && cachedFeedPosts && cachedFeedPosts.length > 0) {
      writeHomeSnapshot(myUid, cachedFeedPosts);
    }
  });
}

function parseCandidatePosts(rawByAuthor: Record<string, Record<string, Partial<PostRecord>>>, maxCount = 30): PostRecord[] {
  const candidatePosts: PostRecord[] = [];
  for (const [authorUid, userPosts] of Object.entries(rawByAuthor)) {
    if (!userPosts || typeof userPosts !== 'object') continue;
    for (const [postId, data] of Object.entries(userPosts)) {
      if (!data || !data.time || data.archived === true) continue;
      const mediaUrls = Array.isArray(data.mediaUrls)
        ? data.mediaUrls.filter((u): u is string => typeof u === 'string' && Boolean(sanitizeUrl(u)))
        : undefined;
      const post: PostRecord = {
        postId,
        authorUid,
        caption: data.caption || '',
        type: (data.type as PostRecord['type']) || (data.url || mediaUrls?.length ? 'image' : 'text'),
        url: data.url || mediaUrls?.[0] || '',
        mediaUrls: mediaUrls && mediaUrls.length > 0 ? mediaUrls : undefined,
        photoLayout: mediaUrls && mediaUrls.length > 1 ? resolvePostPhotoLayout((data as { photoLayout?: unknown }).photoLayout) : undefined,
        thumbnail: data.thumbnail || '',
        time: Number(data.time) || Date.now(),
        isReel: Boolean(data.isReel || data.type === 'reel'),
        visibility: normalizePostVisibility(data.visibility),
        feeling: typeof data.feeling === 'string' ? data.feeling : undefined,
        location: typeof data.location === 'string' ? data.location : undefined,
        reelAudio: data.reelAudio && typeof data.reelAudio === 'object' ? data.reelAudio : null,
        authorName: typeof data.authorName === 'string' ? data.authorName.trim() : undefined,
        authorUsername: typeof data.authorUsername === 'string' ? data.authorUsername.trim() : undefined,
        authorPfp: typeof data.authorPfp === 'string' ? data.authorPfp.trim() : undefined,
        authorVerified: Boolean(data.authorVerified),
        archived: false,
      };
      candidatePosts.push(post);
      appState.postsRegistry[`${authorUid}_${postId}`] = post;
    }
  }
  candidatePosts.sort((a, b) => b.time - a.time);
  return candidatePosts.slice(0, maxCount);
}

export async function fetchAllFeedPosts(
  maxUsers = 25,
  forceRefresh = false,
): Promise<EnrichedFeedPost[]> {
  const now = Date.now();
  const myUid = appState.myData?.uid || '';
  const contactSet = myUid ? await fetchActiveContactUidSet(myUid) : new Set<string>();

  if (!forceRefresh && cachedFeedComplete && cachedFeedPosts && now - cachedFeedAt < FEED_CACHE_TTL_MS) {
    return cachedFeedPosts.filter((p) => canViewerAccessPostVisibility(p, myUid, contactSet));
  }

  const rawResult = await fetchRawPostsResult(forceRefresh);
  if (rawResult.status === 'error') {
    throw new Error(rawResult.error);
  }
  if (rawResult.status === 'empty') {
    cachedFeedPosts = [];
    cachedFeedComplete = true;
    cachedFeedAt = Date.now();
    return [];
  }

  const visiblePosts = parseCandidatePosts(rawResult.data, Math.min(Math.max(maxUsers, 25), 40))
    .filter((p) => canViewerAccessPostVisibility(p, myUid, contactSet))
    .slice(0, 28);
  const enriched = await enrichPostBatch(visiblePosts);
  const ranked = rankAndSortFeed(enriched);
  cachedFeedPosts = ranked;
  cachedFeedComplete = true;
  cachedFeedAt = Date.now();
  return ranked;
}

export function spawnFloatingReactionBurst(
  anchorEl: HTMLElement | null,
  emoji: string,
  hostContainer?: HTMLElement | null,
): void {
  if (typeof document === 'undefined') return;
  const host = hostContainer || document.body;
  const rect = anchorEl?.getBoundingClientRect();
  const baseX = rect && rect.width > 0 ? rect.left + rect.width / 2 : (typeof window !== 'undefined' ? window.innerWidth / 2 : 180);
  const baseY = rect && rect.height > 0 ? rect.top : (typeof window !== 'undefined' ? window.innerHeight * 0.72 : 420);

  const offsets = [-30, -16, 0, 16, -22, 22];
  offsets.forEach((drift, idx) => {
    const particle = document.createElement('span');
    particle.className = 'sy-story-float-emoji';
    particle.textContent = emoji;
    particle.style.left = `${Math.round(baseX - 12)}px`;
    particle.style.top = `${Math.round(baseY - 8)}px`;
    particle.style.setProperty('--sy-drift-x', `${drift}px`);
    particle.style.animationDelay = `${idx * 45}ms`;
    host.appendChild(particle);
    setTimeout(() => {
      particle.remove();
    }, 1250);
  });
}

function spawnPostHeartBurst(targetWrap: HTMLElement): void {
  const heart = document.createElement('i');
  heart.className = 'fas fa-heart sy-post-dbltap-heart';
  targetWrap.appendChild(heart);
  setTimeout(() => {
    heart.remove();
  }, 750);
}

export function closeAllPostReactionPickers(): void {
  document.querySelectorAll<HTMLElement>('[data-feed-reaction-tray]').forEach((tray) => {
    tray.classList.add('hidden');
  });
}

function ensureOutsidePostReactionCloseBound(): void {
  if (postReactionOutsideBound || typeof document === 'undefined') return;
  postReactionOutsideBound = true;
  document.addEventListener('pointerdown', (ev) => {
    const target = ev.target as HTMLElement | null;
    if (target?.closest('[data-feed-reaction-tray]') || target?.closest('[data-feed-like-wrap]')) return;
    closeAllPostReactionPickers();
  });
}

function buildFeedCardElement(item: EnrichedFeedPost, myUid: string): HTMLElement {
  const card = document.createElement('article');
  card.className =
    'sy-feed-card relative w-full bg-[var(--sy-surface)] pt-4 pb-3.5 transition-colors select-none';
  card.dataset.feedItemId = item.postId;
  const safePfp = sanitizeUrl(item.author.pfp, buildAvatarFallback(item.author.name));
  const badge = item.author.isVerified ? getVerifiedBadgeMarkup(14) : '';
  const cleanMediaUrls = (item.mediaUrls || [])
    .map((u) => sanitizeUrl(u))
    .filter((u): u is string => Boolean(u));
  const safeMediaUrl = sanitizeUrl(item.url) || cleanMediaUrls[0] || '';
  const safeThumb = sanitizeUrl(item.thumbnail);
  const compositeKey = `${item.authorUid}_${item.postId}`;
  const isSelf = item.authorUid === myUid;
  const isSaved = isPostSavedInAnyCollection(item.postId);

  let mediaMarkup = '';
  if ((item.type === 'video' || item.type === 'reel') && safeMediaUrl) {
    const resolvedPoster = safeThumb || deriveCloudinaryVideoThumb(safeMediaUrl);
    const audioBadge =
      item.isReel && item.reelAudio && item.reelAudio.title
        ? `<span class="absolute bottom-3 left-3 z-20 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-white text-[10px] font-bold pointer-events-none max-w-[68%] truncate"><i class="fas fa-music mr-1 text-sky-400"></i>${escapeHtml(item.reelAudio.title)}</span>`
        : '';
    mediaMarkup = `
      <div data-post-media-wrap data-feed-video-host class="relative w-full overflow-hidden bg-black select-none min-h-[210px] cursor-pointer">
        <video data-feed-post-id="${escapeHtml(item.postId)}" data-feed-author-uid="${escapeHtml(item.authorUid)}" class="sy-feed-video w-full max-h-[500px] object-cover block bg-black" src="${escapeHtml(safeMediaUrl)}" ${resolvedPoster ? `poster="${escapeHtml(resolvedPoster)}"` : ''} playsinline loop preload="${shouldAutoPreloadMedia() ? 'auto' : 'metadata'}"></video>
        <div data-feed-video-spinner class="hidden pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/25">
          <div class="w-9 h-9 rounded-full border-2 border-white/85 border-t-transparent animate-spin shadow"></div>
        </div>
        ${item.isReel ? '<span class="sy-keep-white absolute top-3 left-3 z-20 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/20 text-white text-[10px] font-extrabold tracking-wide pointer-events-none"><i class="sy-keep-white fas fa-clapperboard mr-1 text-blue-400"></i>Reel</span>' : ''}
        ${audioBadge}
        <div data-feed-seek-flash class="pointer-events-none opacity-0 transition-opacity duration-200 absolute inset-0 flex items-center justify-center z-20">
          <span class="sy-keep-white px-4 py-2 rounded-full bg-black/70 backdrop-blur-md border border-white/25 text-white text-xs font-extrabold flex items-center gap-2 shadow-xl">
            <i data-feed-seek-icon class="sy-keep-white fas fa-forward"></i>
            <span data-feed-seek-text class="sy-keep-white">+10s</span>
          </span>
        </div>
        <button type="button" data-feed-mute-btn aria-label="Toggle mute" aria-pressed="false" class="sy-keep-white absolute bottom-3 right-3 z-20 w-9 h-9 rounded-full bg-black/70 backdrop-blur-md border border-white/25 text-white flex items-center justify-center active:scale-90 transition shadow-lg">
          <i class="sy-keep-white fas fa-volume-up text-xs"></i>
        </button>
      </div>`;
  } else if (item.type === 'image' && cleanMediaUrls.length > 1) {
    const layout = resolvePostPhotoLayout(item.photoLayout);
    const countPill = `<span class="sy-keep-white absolute top-2.5 right-2.5 z-10 px-2 py-0.5 rounded-full bg-black/70 border border-white/20 text-white text-[10.5px] font-extrabold tabular-nums pointer-events-none shadow"><i class="sy-keep-white fas fa-images mr-1 text-[9.5px]"></i>${cleanMediaUrls.length}</span>`;
    mediaMarkup = `
      <div data-post-media-wrap class="relative w-full overflow-hidden bg-[var(--sy-surface-muted)] select-none">
        ${countPill}
        ${buildMultiPhotoLayoutHtml(cleanMediaUrls, layout)}
      </div>`;
  } else if (item.type === 'image' && safeMediaUrl) {
    mediaMarkup = `
      <div data-post-media-wrap class="relative w-full overflow-hidden bg-[var(--sy-surface-muted)] select-none cursor-pointer">
        <img src="${escapeHtml(safeMediaUrl)}" alt="" loading="lazy" class="w-full max-h-[520px] object-cover block">
      </div>`;
  }

  const rawCaption = (item.caption || '').trim();
  const captionLines = rawCaption.split('\n');
  const isLongCaption = rawCaption.length > 82 || captionLines.length > 2;
  const captionTextClass = safeMediaUrl
    ? 'text-[12px] leading-relaxed font-medium break-words whitespace-pre-wrap text-[var(--sy-text)]'
    : 'text-[12.5px] leading-relaxed font-medium break-words whitespace-pre-wrap text-[var(--sy-text)]';

  const collapsedCaptionHtml = formatCaptionWithHashtags(rawCaption);
  const expandedCaptionHtml = `${formatCaptionWithHashtags(rawCaption)}<button type="button" data-feed-see-more aria-expanded="true" class="inline ml-1.5 text-[12px] font-semibold text-[var(--sy-text-muted)] hover:underline cursor-pointer">See less</button>`;

  const captionMarkup = rawCaption
    ? `
      <div class="px-4 pb-3 flex items-stretch gap-3">
        <span data-caption-accent-bar class="w-[3px] shrink-0 rounded-full bg-[var(--sy-caption-bar)] my-0.5"></span>
        <div class="flex-1 min-w-0 relative" data-feed-caption-wrap>
          <p data-feed-caption-text class="${captionTextClass}${isLongCaption ? ' line-clamp-2' : ''}">${collapsedCaptionHtml}</p>
          ${
            isLongCaption
              ? `<button type="button" data-feed-see-more data-feed-see-more-inline aria-expanded="false" class="absolute bottom-0 right-0 pl-12 bg-gradient-to-l from-[var(--sy-surface)] from-65% via-[var(--sy-surface)] to-transparent text-[12px] leading-relaxed font-semibold text-[var(--sy-text-muted)] hover:opacity-80 cursor-pointer">... see more</button>`
              : ''
          }
        </div>
      </div>`
    : '';

  const visibilityIcon =
    item.visibility === 'contacts'
      ? '<i class="fas fa-user-friends text-[10px]" title="Contacts" aria-label="Contacts"></i>'
      : item.visibility === 'private'
        ? '<i class="fas fa-lock text-[10px]" title="Only Me" aria-label="Only Me"></i>'
        : '<i class="fas fa-globe-americas text-[10px]" title="Public" aria-label="Public"></i>';
  const metaParts: string[] = [
    escapeHtml(getRelativeTimeString(item.time)),
    item.isReel ? `Reel • ${visibilityIcon}` : visibilityIcon,
  ];
  if (item.feeling) {
    const feelingMeta = getPostFeelingMeta(item.feeling);
    metaParts.push(`<i class="${escapeHtml(feelingMeta.icon)} text-[9px] mr-1"></i>Feeling ${escapeHtml(feelingMeta.label)}`);
  }
  if (item.location) metaParts.push(`<i class="fas fa-map-marker-alt text-[9px] mr-0.5 text-rose-500"></i>${escapeHtml(item.location)}`);

  const reactionTrayButtons = POST_REACTIONS.map(
    (emoji) =>
      `<button type="button" data-tray-emoji="${emoji}" class="w-8 h-8 rounded-full hover:bg-[var(--sy-surface-muted)] active:scale-125 transition text-lg flex items-center justify-center">${emoji}</button>`,
  ).join('');

  const authorRingState = getStoryRingState(item.authorUid);
  const authorRingClasses = getStoryRingWrapperClasses(authorRingState, 'feed');

  card.innerHTML = `
    <div class="px-4 pb-2.5 flex items-center justify-between gap-3">
      <div class="flex items-center gap-2.5 min-w-0 flex-1">
        <button type="button" onclick="viewUserProfile('${escapeHtml(item.authorUid)}')" data-story-ring-uid="${escapeHtml(item.authorUid)}" data-story-ring-variant="feed" data-story-ring-state="${authorRingState}" class="w-10 h-10 rounded-full shrink-0 ${authorRingClasses}">
          <img data-feed-author-pfp="${escapeHtml(item.authorUid)}" src="${escapeHtml(safePfp)}" alt="" class="w-full h-full rounded-full object-cover border border-[var(--sy-surface)] bg-[var(--sy-surface-muted)]" loading="lazy">
        </button>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" data-feed-author-name="${escapeHtml(item.authorUid)}" onclick="viewUserProfile('${escapeHtml(item.authorUid)}')" class="text-[14px] font-extrabold inline-flex items-center min-w-0 max-w-full hover:text-blue-500 transition text-left"><span class="truncate leading-tight">${escapeHtml(item.author.name)}</span>${badge}</button>
            ${
              !isSelf
                ? (() => {
                    const isFollowing = appState.followingUidSet.has(item.authorUid);
                    const showFollow = isHomeFollowButtonEnabled();
                    return `<span data-feed-follow-wrap class="${showFollow ? 'inline-flex items-center gap-1.5' : 'hidden'}"><span class="text-[var(--sy-text-muted)] text-xs">•</span><button type="button" data-feed-follow-uid="${escapeHtml(item.authorUid)}" aria-pressed="${isFollowing ? 'true' : 'false'}" class="text-[12.5px] font-bold ${isFollowing ? 'text-[var(--sy-text-muted)]' : 'text-blue-500'} hover:underline shrink-0">${isFollowing ? 'Following' : 'Follow'}</button></span>`;
                  })()
                : ''
            }
          </div>
          <p class="text-[11px] text-[var(--sy-text-muted)] font-medium truncate">${metaParts.join(' • ')}</p>
        </div>
      </div>
      <button type="button" onclick="openPostOptionsSheet('${escapeHtml(item.postId)}','${escapeHtml(item.authorUid)}')" class="w-9 h-9 rounded-full hover:bg-[var(--sy-surface-muted)] text-[var(--sy-text-muted)] hover:text-[var(--sy-text)] flex items-center justify-center transition shrink-0" aria-label="Post options">
        <i class="fas fa-ellipsis-h text-xs"></i>
      </button>
    </div>
    ${captionMarkup}
    ${mediaMarkup}
    <div class="px-4 pt-3 flex items-center justify-between gap-2 text-xs font-bold text-[var(--sy-text-secondary)]">
      <div class="flex items-center gap-2">
        <div data-feed-like-wrap class="relative inline-flex items-center">
          <div id="feed-reaction-tray-${escapeHtml(item.postId)}" data-feed-reaction-tray class="hidden absolute bottom-full left-0 mb-2 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-full px-2 py-1 shadow-2xl flex items-center gap-0.5 z-40 sy-story-reaction-tray">
            ${reactionTrayButtons}
          </div>
          <button type="button" id="feed-like-btn-${escapeHtml(item.postId)}" class="px-3.5 py-1.5 rounded-full bg-[var(--sy-surface-muted)] hover:bg-rose-500/10 flex items-center gap-1.5 transition active:scale-95">
            <span id="feed-like-icon-${escapeHtml(item.postId)}"><i class="far fa-heart"></i></span>
            <span id="feed-like-count-${escapeHtml(item.postId)}">${item.likesCount}</span>
          </button>
        </div>
        <button type="button" onclick="openPostDetail('${escapeHtml(item.postId)}','${escapeHtml(item.authorUid)}')" class="px-3.5 py-1.5 rounded-full bg-[var(--sy-surface-muted)] hover:bg-blue-600/10 flex items-center gap-1.5 transition active:scale-95">
          <i class="far fa-comment"></i> <span>${item.commentsCount}</span>
        </button>
        <button type="button" onclick="openSharePostSheet('${escapeHtml(item.postId)}','${escapeHtml(item.authorUid)}')" class="px-3.5 py-1.5 rounded-full bg-[var(--sy-surface-muted)] hover:bg-blue-600/10 flex items-center gap-1.5 transition active:scale-95">
          <i class="fas fa-share-alt text-[11px]"></i> <span>Share</span>
        </button>
      </div>
      <button type="button" data-feed-bookmark="${escapeHtml(item.postId)}" aria-label="Save post" class="w-9 h-9 rounded-full bg-[var(--sy-surface-muted)] hover:bg-blue-600/10 flex items-center justify-center transition active:scale-90 ${isSaved ? 'text-blue-500' : ''}">
        <i class="${isSaved ? 'fas' : 'far'} fa-bookmark text-xs"></i>
      </button>
    </div>`;

  const followBtn = card.querySelector<HTMLButtonElement>(`[data-feed-follow-uid="${item.authorUid}"]`);
  if (followBtn) {
    followBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      void toggleFeedFollowAuthor(item.authorUid, item.author.name);
    });
  }

  const captionWrap = card.querySelector<HTMLElement>('[data-feed-caption-wrap]');
  const captionEl = card.querySelector<HTMLElement>('[data-feed-caption-text]');
  const inlineMoreBtn = card.querySelector<HTMLButtonElement>('[data-feed-see-more-inline]');
  if (captionWrap && captionEl && isLongCaption) {
    let expanded = false;
    captionWrap.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement | null;
      if (!target?.closest('[data-feed-see-more]')) return;
      ev.stopPropagation();
      expanded = !expanded;
      captionEl.classList.toggle('line-clamp-2', !expanded);
      captionEl.innerHTML = expanded ? expandedCaptionHtml : collapsedCaptionHtml;
      inlineMoreBtn?.classList.toggle('hidden', expanded);
    });
  }

  const bookmarkBtn = card.querySelector<HTMLButtonElement>('[data-feed-bookmark]');
  if (bookmarkBtn) {
    bookmarkBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openSaveToCollectionSheet(item.postId, item.authorUid);
    });
  }

  const likeBtn = card.querySelector<HTMLButtonElement>(`#feed-like-btn-${item.postId}`);
  const reactionTray = card.querySelector<HTMLElement>(`#feed-reaction-tray-${item.postId}`);

  if (likeBtn) {
    let pressTimer: ReturnType<typeof setTimeout> | null = null;
    let suppressNextLikeClick = false;
    const clearPress = () => {
      if (pressTimer) {
        clearTimeout(pressTimer);
        pressTimer = null;
      }
    };
    likeBtn.addEventListener('pointerdown', (ev) => {
      if (ev.button === 2) return;
      clearPress();
      suppressNextLikeClick = false;
      pressTimer = setTimeout(() => {
        suppressNextLikeClick = true;
        triggerHaptic('selection');
        closeAllPostReactionPickers();
        reactionTray?.classList.remove('hidden');
      }, 320);
    });
    likeBtn.addEventListener('pointerup', clearPress);
    likeBtn.addEventListener('pointercancel', clearPress);
    likeBtn.addEventListener('pointerleave', clearPress);
    likeBtn.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      clearPress();
      closeAllPostReactionPickers();
      reactionTray?.classList.remove('hidden');
    });
    likeBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (suppressNextLikeClick) {
        suppressNextLikeClick = false;
        return;
      }
      closeAllPostReactionPickers();
      void togglePostReaction(item.postId, item.authorUid, '❤️', likeBtn);
    });
  }

  if (reactionTray) {
    reactionTray.querySelectorAll<HTMLButtonElement>('[data-tray-emoji]').forEach((emojiBtn) => {
      emojiBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const emoji = emojiBtn.dataset.trayEmoji || '❤️';
        closeAllPostReactionPickers();
        void togglePostReaction(item.postId, item.authorUid, emoji, likeBtn, true);
      });
    });
  }

  const mediaWrap = card.querySelector<HTMLElement>('[data-post-media-wrap]');
  const triggerDoubleTapLike = () => {
    spawnPostHeartBurst(mediaWrap || card);
    spawnFloatingReactionBurst(likeBtn, '❤️');
    void togglePostReaction(item.postId, item.authorUid, '❤️', likeBtn, true);
  };

  if (mediaWrap) {
    if ((item.type === 'video' || item.type === 'reel') && safeMediaUrl) {
      const videoEl = mediaWrap.querySelector<HTMLVideoElement>('video.sy-feed-video');
      const muteBtn = mediaWrap.querySelector<HTMLButtonElement>('[data-feed-mute-btn]');
      const spinnerEl = mediaWrap.querySelector<HTMLElement>('[data-feed-video-spinner]');
      const resolvedPoster = safeThumb || deriveCloudinaryVideoThumb(safeMediaUrl);

      if (videoEl && spinnerEl) {
        const showLoader = () => spinnerEl.classList.remove('hidden');
        const hideLoader = () => spinnerEl.classList.add('hidden');
        videoEl.addEventListener('loadstart', showLoader);
        videoEl.addEventListener('waiting', showLoader);
        videoEl.addEventListener('stalled', showLoader);
        videoEl.addEventListener('canplay', hideLoader);
        videoEl.addEventListener('canplaythrough', hideLoader);
        videoEl.addEventListener('playing', hideLoader);
        videoEl.addEventListener('error', hideLoader);
        videoEl.addEventListener('pause', hideLoader);
      }

      if (muteBtn && videoEl) {
        muteBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          videoEl.muted = !videoEl.muted;
          videoEl.dataset.userMuted = videoEl.muted ? 'true' : 'false';
          syncFeedMuteButtonUi(videoEl, muteBtn);
        });
      }

      const seekFlash = mediaWrap.querySelector<HTMLElement>('[data-feed-seek-flash]');
      const seekIcon = mediaWrap.querySelector<HTMLElement>('[data-feed-seek-icon]');
      const seekText = mediaWrap.querySelector<HTMLElement>('[data-feed-seek-text]');
      let seekFlashTimer: ReturnType<typeof setTimeout> | null = null;
      const triggerVideoSkip = (deltaSec: number) => {
        if (!videoEl) return;
        const duration = Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : Infinity;
        try {
          videoEl.currentTime = Math.max(0, Math.min(duration, (videoEl.currentTime || 0) + deltaSec));
        } catch {
          // ignore unseekable state
        }
        if (seekFlash && seekIcon && seekText) {
          seekIcon.className = deltaSec < 0 ? 'fas fa-backward' : 'fas fa-forward';
          seekText.textContent = deltaSec < 0 ? `${deltaSec}s` : `+${deltaSec}s`;
          seekFlash.classList.remove('opacity-0');
          if (seekFlashTimer) clearTimeout(seekFlashTimer);
          seekFlashTimer = setTimeout(() => {
            seekFlash.classList.add('opacity-0');
          }, 550);
        }
      };

      const isLongVideo = !item.isReel;
      let lastVideoTap = 0;
      let singleTapTimer: ReturnType<typeof setTimeout> | null = null;

      mediaWrap.addEventListener('click', (ev) => {
        const target = ev.target as HTMLElement | null;
        if (target?.closest('[data-feed-mute-btn]')) return;
        ev.stopPropagation();

        if (!isLongVideo) {
          recordPostView(item.postId, item.authorUid);
          if (videoEl) {
            try {
              videoEl.pause();
            } catch {
              // ignore
            }
          }
          openFullscreenVideoPreview(safeMediaUrl, resolvedPoster);
          return;
        }

        const now = Date.now();
        if (now - lastVideoTap < 270) {
          if (singleTapTimer) {
            clearTimeout(singleTapTimer);
            singleTapTimer = null;
          }
          lastVideoTap = 0;
          const rect = mediaWrap.getBoundingClientRect();
          const tapX = ev.clientX - rect.left;
          const isLeftSide = rect.width > 0 ? tapX < rect.width / 2 : false;
          triggerVideoSkip(isLeftSide ? -10 : 10);
        } else {
          lastVideoTap = now;
          singleTapTimer = setTimeout(() => {
            singleTapTimer = null;
            recordPostView(item.postId, item.authorUid);
            if (videoEl) {
              try {
                videoEl.pause();
              } catch {
                // ignore
              }
            }
            openFullscreenVideoPreview(safeMediaUrl, resolvedPoster);
          }, 250);
        }
      });
    } else if (item.type === 'image') {
      const allPhotoUrls = cleanMediaUrls.length > 0 ? cleanMediaUrls : safeMediaUrl ? [safeMediaUrl] : [];
      const gridTiles = mediaWrap.querySelectorAll<HTMLElement>('[data-feed-grid-photo]');
      if (gridTiles.length > 0) {
        gridTiles.forEach((tile) => {
          tile.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const idx = Math.max(0, Number(tile.dataset.feedGridIndex || 0));
            openPhotoGalleryPreview(allPhotoUrls, idx);
          });
        });
      } else if (allPhotoUrls.length > 0) {
        let lastTap = 0;
        let singleTapTimer: ReturnType<typeof setTimeout> | null = null;

        mediaWrap.addEventListener('dblclick', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (singleTapTimer) {
            clearTimeout(singleTapTimer);
            singleTapTimer = null;
          }
          triggerDoubleTapLike();
        });

        mediaWrap.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const now = Date.now();
          if (now - lastTap < 270) {
            if (singleTapTimer) {
              clearTimeout(singleTapTimer);
              singleTapTimer = null;
            }
            lastTap = 0;
            triggerDoubleTapLike();
          } else {
            lastTap = now;
            singleTapTimer = setTimeout(() => {
              singleTapTimer = null;
              openPhotoGalleryPreview(allPhotoUrls, 0);
            }, 260);
          }
        });
      }
    }
  }

  let lastCardTap = 0;
  card.addEventListener('dblclick', (ev) => {
    const target = ev.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select, video, [data-feed-reaction-tray], [data-post-media-wrap]')) return;
    ev.preventDefault();
    triggerDoubleTapLike();
  });
  card.addEventListener('click', (ev) => {
    const target = ev.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select, video, [data-feed-reaction-tray], [data-post-media-wrap]')) return;
    const now = Date.now();
    if (now - lastCardTap < 280) {
      lastCardTap = 0;
      triggerDoubleTapLike();
    } else {
      lastCardTap = now;
    }
  });

  if (rtdb) {
    const unsubRx = onValue(
      ref(rtdb, `post_reactions/${compositeKey}`),
      (rxSnap) => {
        const val = (rxSnap.val() as Record<string, string | boolean>) || {};
        const total = Object.keys(val).length;
        const myReaction = val[myUid];
        const countEl = card.querySelector<HTMLElement>(`#feed-like-count-${item.postId}`);
        const iconEl = card.querySelector<HTMLElement>(`#feed-like-icon-${item.postId}`);
        const btnEl = card.querySelector<HTMLButtonElement>(`#feed-like-btn-${item.postId}`);
        if (countEl) countEl.textContent = String(total);
        if (iconEl && btnEl) {
          if (myReaction) {
            const resolvedEmoji = typeof myReaction === 'string' ? myReaction : '❤️';
            iconEl.textContent = resolvedEmoji;
            btnEl.dataset.myReaction = resolvedEmoji;
            btnEl.classList.add('text-rose-500', 'bg-rose-500/15');
            btnEl.classList.remove('bg-[var(--sy-surface-muted)]');
          } else {
            iconEl.innerHTML = '<i class="far fa-heart"></i>';
            delete btnEl.dataset.myReaction;
            btnEl.classList.remove('text-rose-500', 'bg-rose-500/15');
            btnEl.classList.add('bg-[var(--sy-surface-muted)]');
          }
        }
      },
      () => undefined,
    );
    appState.listeners.register(`feed:rx:${compositeKey}:${Math.random().toString(36).slice(2, 6)}`, unsubRx);
  }

  return card;
}

export function isReelPost(post: Pick<PostRecord, 'isReel' | 'type'>): boolean {
  return Boolean(post.isReel || post.type === 'reel');
}

function mountOrUpdateHomeReelsShelf(container: HTMLElement, reelsSource: EnrichedFeedPost[]): void {
  const existingShelf = container.querySelector('#home-reels-shelf');
  existingShelf?.remove();

  const reels = reelsSource.filter((item) => isReelPost(item) && sanitizeUrl(item.url));
  const shelf = buildHomeReelsShelfElement(reels);
  if (!shelf) return;

  const regularCards = container.querySelectorAll<HTMLElement>('[data-feed-item-id]');
  if (regularCards.length >= 2) {
    regularCards[1].insertAdjacentElement('afterend', shelf);
  } else if (regularCards.length === 1) {
    regularCards[0].insertAdjacentElement('afterend', shelf);
  } else {
    container.appendChild(shelf);
  }
}

export function appendFeedCards(
  container: HTMLElement,
  items: EnrichedFeedPost[],
  myUid: string,
  options?: { includeReels?: boolean },
): void {
  ensureOutsidePostReactionCloseBound();
  const hiddenSet = readHiddenPostIds();
  const frag = document.createDocumentFragment();
  items.forEach((item) => {
    if (!options?.includeReels && isReelPost(item)) return;
    if (hiddenSet.has(item.postId)) return;
    frag.appendChild(buildFeedCardElement(item, myUid));
  });
  container.appendChild(frag);
}

export function prependFeedCard(container: HTMLElement, item: EnrichedFeedPost, myUid: string): void {
  if (isReelPost(item)) return;
  ensureOutsidePostReactionCloseBound();
  const hiddenSet = readHiddenPostIds();
  if (hiddenSet.has(item.postId)) return;
  if (container.querySelector('.fa-newspaper')) {
    container.innerHTML = '';
  }
  const existing = container.querySelector(`[data-feed-item-id="${item.postId}"]`);
  existing?.remove();
  const card = buildFeedCardElement(item, myUid);
  container.prepend(card);
}

export async function loadHomeFeed(forceRefresh = false, options?: { silent?: boolean }): Promise<void> {
  const container = document.getElementById('home-feed-container');
  const myUid = appState.myData?.uid;
  if (!container || !myUid) return;

  subscribeMyFollowsRealtime(myUid);
  const currentToken = ++homeFeedLoadToken;
  const hasVisibleFeedCards = Boolean(container.querySelector('[data-feed-item-id]'));
  const silentRefresh = Boolean(options?.silent && hasVisibleFeedCards);
  if (!silentRefresh) {
    homeFeedSessionSeed = Math.random();
  }

  if (!silentRefresh && (!feedInitialised || forceRefresh)) {
    // Stage 0: Instant 0ms paint from local snapshot while fresh RTDB data loads quietly
    const snapshot = !forceRefresh ? readHomeSnapshot(myUid) : null;
    if (snapshot && snapshot.length > 0) {
      feedInitialised = true;
      container.innerHTML = '';
      appendFeedCards(container, snapshot, myUid);
      hydrateHomeAuthorsInBackground(snapshot, myUid);
      const cachedReels = getCachedFeedReels();
      if (cachedReels.length > 0) {
        mountOrUpdateHomeReelsShelf(container, cachedReels);
      }
      setupVideoViewportObserver();
    } else if (!hasVisibleFeedCards) {
      const skelCard = `
        <div class="bg-[var(--sy-surface)] border-y border-[var(--sy-border)] py-3.5 px-4 space-y-3">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-full sy-skeleton shrink-0"></div>
            <div class="space-y-1.5 flex-1">
              <div class="h-3 w-32 rounded-full sy-skeleton"></div>
              <div class="h-2.5 w-20 rounded-full sy-skeleton"></div>
            </div>
          </div>
          <div class="h-3 w-4/5 rounded-full sy-skeleton"></div>
          <div class="h-52 w-full rounded-xl sy-skeleton"></div>
        </div>`;
      container.innerHTML = `<div class="space-y-2.5">${skelCard}${skelCard}</div>`;
    }
  }

  try {
    const now = Date.now();
    const useCache =
      !forceRefresh && cachedFeedComplete && cachedFeedPosts && now - cachedFeedAt < FEED_CACHE_TTL_MS;

    let contactSet: Set<string>;

    if (useCache && cachedFeedPosts) {
      // Render instantly from in-memory cache without awaiting contacts round-trip
      contactSet = appState.contactUidSet || new Set<string>();
      feedInitialised = true;
      appState.listeners.unregisterByPrefix('feed:rx:');
      const visibleCached = cachedFeedPosts.filter((p) => canViewerAccessPostVisibility(p, myUid, contactSet));
      if (visibleCached.length === 0) {
        container.innerHTML = `
          <div class="text-center py-14 px-6 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-2xl space-y-2">
            <i class="fas fa-newspaper text-2xl text-blue-500"></i>
            <p class="text-sm font-black">No posts yet</p>
            <p class="text-xs text-[var(--sy-text-secondary)]">Create the first post or reel to share with the community.</p>
          </div>`;
        return;
      }
      container.innerHTML = '';
      appendFeedCards(container, visibleCached, myUid);
      hydrateHomeAuthorsInBackground(visibleCached, myUid);
      mountOrUpdateHomeReelsShelf(container, visibleCached);
      setupVideoViewportObserver();
      void fetchActiveContactUidSet(myUid);
      return;
    }

    // Stage 1: Shared deduplicated direct fetch + shared cached contacts
    const [resolvedContacts, rawResult] = await Promise.all([
      fetchActiveContactUidSet(myUid),
      fetchRawPostsResult(forceRefresh),
    ]);
    contactSet = resolvedContacts;
    if (currentToken !== homeFeedLoadToken) return;

    feedInitialised = true;
    appState.listeners.unregisterByPrefix('feed:rx:');

    if (rawResult.status === 'error') {
      if (container.querySelector('[data-feed-item-id]')) {
        if (!silentRefresh) {
          showToast('Unable to refresh feed. Check your connection.', 'warning');
        }
        return;
      }
      const isPerm = /permission/i.test(rawResult.error);
      const detail = isPerm
        ? 'Please sign out and sign in again to refresh access.'
        : 'Check your internet connection and tap Retry.';
      container.innerHTML = `
        <div class="text-center py-14 px-6 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-2xl space-y-3">
          <i class="fas fa-exclamation-circle text-2xl text-red-500"></i>
          <p class="text-sm font-black">Unable to load feed</p>
          <p class="text-xs text-[var(--sy-text-secondary)]">${escapeHtml(detail)}</p>
          <button type="button" onclick="loadHomeFeed(true)" class="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition active:scale-95">
            <i class="fas fa-sync-alt mr-1.5"></i> Retry
          </button>
        </div>`;
      return;
    }

    if (rawResult.status === 'empty') {
      cachedFeedPosts = [];
      cachedFeedComplete = true;
      cachedFeedAt = Date.now();
      container.innerHTML = `
        <div class="text-center py-14 px-6 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-2xl space-y-2">
          <i class="fas fa-newspaper text-2xl text-blue-500"></i>
          <p class="text-sm font-black">No posts yet</p>
          <p class="text-xs text-[var(--sy-text-secondary)]">Create the first post or reel to share with the community.</p>
        </div>`;
      return;
    }

    const allAccessible = parseCandidatePosts(rawResult.data, 120).filter((p) =>
      canViewerAccessPostVisibility(p, myUid, contactSet),
    );
    const regularCandidates = allAccessible.filter((p) => !isReelPost(p)).slice(0, 28);
    // Extract Reels from the full accessible pool so older Reels are never squeezed out by >36 regular posts
    const reelCandidates = allAccessible.filter((p) => isReelPost(p) && sanitizeUrl(p.url)).slice(0, 14);
    const candidates = [...regularCandidates, ...reelCandidates];
    if (candidates.length === 0) {
      cachedFeedPosts = [];
      cachedFeedComplete = true;
      cachedFeedAt = Date.now();
      container.innerHTML = `
        <div class="text-center py-14 px-6 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-2xl space-y-2">
          <i class="fas fa-newspaper text-2xl text-blue-500"></i>
          <p class="text-sm font-black">No posts yet</p>
          <p class="text-xs text-[var(--sy-text-secondary)]">Create the first post or reel to share with the community.</p>
        </div>`;
      return;
    }

    // Phase 1 (FASTEST PAINT): Enrich ONLY the first batch of regular posts first (zero Reels blocking paint!)
    const initialRaw = regularCandidates.slice(0, INITIAL_HOME_FEED_BATCH);
    const initialIds = new Set(initialRaw.map((p) => `${p.authorUid}_${p.postId}`));
    const remainingReelsFirst = [
      ...reelCandidates.slice(0, 8),
      ...regularCandidates.filter((p) => !initialIds.has(`${p.authorUid}_${p.postId}`)),
      ...reelCandidates.slice(8),
    ];

    const initialEnriched = rankAndSortFeed(await enrichPostBatch(initialRaw));
    if (currentToken !== homeFeedLoadToken) return;

    container.innerHTML = '';
    appendFeedCards(container, initialEnriched, myUid);
    hydrateHomeAuthorsInBackground(initialEnriched, myUid);
    setupVideoViewportObserver();
    writeHomeSnapshot(myUid, initialEnriched);

    const collected: EnrichedFeedPost[] = [...initialEnriched];
    cachedFeedPosts = collected;
    cachedFeedComplete = remainingReelsFirst.length === 0;
    cachedFeedAt = Date.now();

    // Phase 2 (PROGRESSIVE): Gently load Home Reels shelf & remaining posts without blocking scroll/tap
    if (remainingReelsFirst.length > 0) {
      void (async () => {
        for (let i = 0; i < remainingReelsFirst.length; i += HOME_FEED_CHUNK_SIZE) {
          await new Promise((r) => setTimeout(r, i === 0 ? 60 : 140));
          if (currentToken !== homeFeedLoadToken) return;
          const chunk = remainingReelsFirst.slice(i, i + HOME_FEED_CHUNK_SIZE);
          const enrichedChunk = rankAndSortFeed(await enrichPostBatch(chunk));
          if (currentToken !== homeFeedLoadToken) return;

          collected.push(...enrichedChunk);
          cachedFeedPosts = collected;
          cachedFeedAt = Date.now();
          appendFeedCards(container, enrichedChunk, myUid);
          hydrateHomeAuthorsInBackground(enrichedChunk, myUid);
          if (enrichedChunk.some((item) => isReelPost(item))) {
            mountOrUpdateHomeReelsShelf(container, collected);
          }
          setupVideoViewportObserver();
        }
        if (currentToken === homeFeedLoadToken) {
          cachedFeedComplete = true;
          cachedFeedAt = Date.now();
          hydrateHomeAuthorsInBackground(collected, myUid);
          mountOrUpdateHomeReelsShelf(container, collected);
        }
      })();
    }
  } catch (err) {
    console.error('Load home feed error:', err);
    container.innerHTML = `<p class="text-center text-xs text-red-500 py-8">Failed to load feed. Pull down to refresh.</p>`;
  }
}

const pendingPostReactionKeys = new Set<string>();

export async function togglePostReaction(
  postId: string,
  authorUid: string,
  emoji = '❤️',
  anchorBtn?: HTMLElement | null,
  onlyAdd = false,
): Promise<void> {
  if (!requireOnline()) return;
  const uid = appState.myData?.uid;
  if (!uid) return;

  const lockKey = `${uid}:${authorUid}_${postId}`;
  if (pendingPostReactionKeys.has(lockKey)) return;
  pendingPostReactionKeys.add(lockKey);

  const targetBtn =
    anchorBtn ||
    document.getElementById(`feed-like-btn-${postId}`) ||
    document.getElementById(`reel-like-btn-${postId}`);
  const currentLocal = targetBtn?.dataset.myReaction || '';
  if (onlyAdd || currentLocal !== emoji) {
    triggerHaptic('light');
    spawnFloatingReactionBurst(targetBtn, emoji);
  } else {
    triggerHaptic('selection');
  }

  if (!rtdb) {
    pendingPostReactionKeys.delete(lockKey);
    return;
  }
  try {
    const rxRef = ref(rtdb, `post_reactions/${authorUid}_${postId}/${uid}`);
    const existing = await get(rxRef);
    if (existing.exists() && existing.val() === emoji) {
      if (!onlyAdd) {
        await remove(rxRef);
        if (targetBtn) targetBtn.dataset.myReaction = '';
      }
    } else {
      await set(rxRef, emoji);
      if (targetBtn) targetBtn.dataset.myReaction = emoji;
      recordPostView(postId, authorUid);
      const postMeta = appState.postsRegistry[`${authorUid}_${postId}`];
      recordFeedInteraction({
        postId,
        authorUid,
        caption: postMeta?.caption,
        type: postMeta?.isReel ? 'reel' : postMeta?.type,
        weight: 3,
      });
      if (authorUid !== uid) {
        void pushAppNotification({
          recipientUid: authorUid,
          type: 'reaction',
          title: 'Post Reaction',
          body: `${appState.myData?.name || 'Someone'} reacted ${emoji} to your post.`,
          targetId: `post:${authorUid}:${postId}`,
        });
      }
    }
  } catch (err) {
    console.warn('[RTDB denied] togglePostReaction:', err);
    showToast('Unable to save reaction right now.', 'error');
  } finally {
    pendingPostReactionKeys.delete(lockKey);
  }
}

export function openPostReactionPicker(event: Event, postId: string, _authorUid: string): void {
  event.preventDefault();
  event.stopPropagation();
  closeAllPostReactionPickers();
  document.getElementById(`feed-reaction-tray-${postId}`)?.classList.remove('hidden');
}

function revokeSelectedPostUrls(): void {
  selectedPostObjectUrls.forEach((url) => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  });
  selectedPostObjectUrls = [];
}

export function updateCreatePostSubmitState(): void {
  const capEl = document.getElementById('create-post-caption') as HTMLTextAreaElement | null;
  const counterEl = document.getElementById('create-post-char-count');
  const btn = document.getElementById('btn-publish-post') as HTMLButtonElement | null;
  const caption = capEl?.value ?? '';
  if (counterEl) {
    counterEl.textContent = `${caption.length}/${CREATE_POST_MAX_CAPTION}`;
  }
  const canPost = isCreatePostSubmittable({
    mode: activeCreateMode,
    caption,
    fileCount: selectedPostFiles.length,
  });
  if (btn) {
    btn.disabled = !canPost;
  }
}

function renderCreatePostBadges(): void {
  const box = document.getElementById('create-post-active-badges');
  if (!box) return;
  const chips: string[] = [];
  if (selectedPostFeeling) {
    const feelingMeta = getPostFeelingMeta(selectedPostFeeling);
    chips.push(`
      <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/12 text-amber-500 text-[10px] font-bold">
        <i class="${escapeHtml(feelingMeta.icon)} text-[10px]"></i>
        <span>Feeling ${escapeHtml(feelingMeta.label)}</span>
        <button type="button" onclick="clearCreatePostFeeling()" aria-label="Remove feeling" class="hover:opacity-75 ml-0.5"><i class="fas fa-times text-[9px]"></i></button>
      </span>`);
  }
  if (selectedPostLocation) {
    chips.push(`
      <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/12 text-rose-500 text-[10px] font-bold">
        <i class="fas fa-map-marker-alt text-[9px]"></i>
        <span class="truncate max-w-[140px]">${escapeHtml(selectedPostLocation)}</span>
        <button type="button" onclick="clearCreatePostLocation()" aria-label="Remove location" class="hover:opacity-75 ml-0.5"><i class="fas fa-times text-[9px]"></i></button>
      </span>`);
  }
  box.innerHTML = chips.join('');
  box.classList.toggle('hidden', chips.length === 0);
}

function renderReelAudioTrackSelector(): void {
  const wrap = document.getElementById('create-post-reel-audio-list');
  if (!wrap) return;
  wrap.innerHTML = REEL_AUDIO_PRESETS.map((track) => {
    const active = selectedReelAudio?.id === track.id;
    return `
      <button type="button" onclick="selectCreatePostReelAudio('${escapeHtml(track.id)}')" class="shrink-0 px-3 py-2 rounded-xl border text-left transition ${
        active
          ? 'border-blue-500 bg-blue-600/12 text-blue-500'
          : 'border-[var(--sy-border)] bg-[var(--sy-bg)] text-[var(--sy-text-secondary)] hover:bg-[var(--sy-surface-muted)]'
      }">
        <p class="text-[11px] font-extrabold truncate"><i class="fas fa-music mr-1 text-[10px]"></i>${escapeHtml(track.title)}</p>
        <p class="text-[9px] text-[var(--sy-text-muted)] font-semibold">${escapeHtml(track.artist || 'Syphra')} • ${escapeHtml(track.bpmHint)}</p>
      </button>`;
  }).join('');
}

export function selectCreatePostReelAudio(trackId: string): void {
  const track = REEL_AUDIO_PRESETS.find((t) => t.id === trackId) || REEL_AUDIO_PRESETS[0];
  selectedReelAudio = track;
  renderReelAudioTrackSelector();
}

function syncCreatePostToolButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-post-tool]').forEach((btn) => {
    const isAct = btn.dataset.postTool === activeCreateTool;
    btn.classList.toggle('bg-blue-600/15', isAct);
    btn.classList.toggle('ring-1', isAct);
    btn.classList.toggle('ring-blue-500/40', isAct);
  });
}

let createPostToolSheetBound = false;

function ensureCreatePostToolSheetHandler(): void {
  if (createPostToolSheetBound) return;
  createPostToolSheetBound = true;
  registerSheetCloseHandler('sheet-create-post-tool', () => {
    activeCreateTool = null;
    syncCreatePostToolButtons();
  });
}

function renderCreatePostToolPanel(): void {
  syncCreatePostToolButtons();
  const titleEl = document.getElementById('create-post-tool-sheet-title');
  const actionEl = document.getElementById('create-post-tool-sheet-action');
  const bodyEl = document.getElementById('create-post-tool-sheet-body');
  const inlinePanel = document.getElementById('create-post-tool-panel');
  if (inlinePanel) {
    inlinePanel.innerHTML = '';
    inlinePanel.classList.add('hidden');
  }

  if (!bodyEl) return;
  if (!activeCreateTool) {
    bodyEl.innerHTML = '';
    if (actionEl) actionEl.innerHTML = '';
    closeBottomSheet('sheet-create-post-tool');
    return;
  }

  ensureCreatePostToolSheetHandler();

  if (activeCreateTool === 'emoji') {
    if (titleEl) titleEl.textContent = 'Insert Emoji';
    if (actionEl) {
      actionEl.innerHTML = `<button type="button" onclick="toggleCreatePostTool('emoji')" class="text-[11px] font-bold text-[var(--sy-text-muted)] hover:text-[var(--sy-text)]">Close</button>`;
    }
    bodyEl.innerHTML = `
      <div class="grid grid-cols-8 gap-1.5 py-1">
        ${POST_EMOJI_CHOICES.map((e) => `<button type="button" onclick="insertPostEmoji('${e}')" class="h-10 rounded-xl hover:bg-[var(--sy-surface-muted)] text-xl flex items-center justify-center transition active:scale-110">${e}</button>`).join('')}
      </div>`;
    openBottomSheet('sheet-create-post-tool');
    return;
  }

  if (activeCreateTool === 'feeling') {
    if (titleEl) titleEl.textContent = 'How are you feeling?';
    if (actionEl) {
      actionEl.innerHTML = `
        ${selectedPostFeeling ? '<button type="button" onclick="clearCreatePostFeeling()" class="text-[11px] font-bold text-rose-500">Clear</button>' : ''}
        <button type="button" onclick="toggleCreatePostTool('feeling')" class="text-[11px] font-bold text-[var(--sy-text-muted)]">Close</button>`;
    }
    bodyEl.innerHTML = `
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-2 py-1">
        ${POST_FEELING_OPTIONS.map((f) => {
          const active = stripFeelingEmoji(selectedPostFeeling).toLowerCase() === f.label.toLowerCase();
          return `<button type="button" onclick="selectCreatePostFeeling('${escapeHtml(f.label)}')" class="px-3 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 transition ${
            active ? 'border-blue-500 bg-blue-600/12 text-blue-500' : 'border-[var(--sy-border)] bg-[var(--sy-bg)] hover:bg-[var(--sy-surface-muted)]'
          }"><i class="${escapeHtml(f.icon)} text-xs w-4 text-center shrink-0"></i><span class="truncate">${escapeHtml(f.label)}</span></button>`;
        }).join('')}
      </div>`;
    openBottomSheet('sheet-create-post-tool');
    return;
  }

  if (activeCreateTool === 'location') {
    if (titleEl) titleEl.textContent = 'Add Location';
    if (actionEl) {
      actionEl.innerHTML = `
        ${selectedPostLocation ? '<button type="button" onclick="clearCreatePostLocation()" class="text-[11px] font-bold text-rose-500">Clear</button>' : ''}
        <button type="button" onclick="toggleCreatePostTool('location')" class="text-[11px] font-bold text-[var(--sy-text-muted)]">Close</button>`;
    }
    bodyEl.innerHTML = `
      <div class="space-y-3 py-1">
        <div class="flex gap-2">
          <input id="create-post-location-input" type="text" value="${escapeHtml(selectedPostLocation)}" placeholder="Type a city or place..." class="flex-1 px-3 py-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] text-xs font-semibold outline-none focus:border-blue-500">
          <button type="button" id="btn-apply-post-location" class="px-4 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-bold shrink-0">Apply</button>
        </div>
        <div class="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
          ${POPULAR_LOCATIONS.map(
            (loc) => `<button type="button" onclick="selectCreatePostLocation('${escapeHtml(loc)}')" class="px-3 py-1.5 rounded-full border border-[var(--sy-border)] bg-[var(--sy-bg)] hover:border-blue-500 text-[11px] font-bold transition">${escapeHtml(loc)}</button>`,
          ).join('')}
        </div>
      </div>`;
    const locInput = document.getElementById('create-post-location-input') as HTMLInputElement | null;
    document.getElementById('btn-apply-post-location')?.addEventListener('click', () => {
      const v = locInput?.value.trim() || '';
      if (v) selectCreatePostLocation(v);
    });
    openBottomSheet('sheet-create-post-tool');
  }
}

export function toggleCreatePostTool(tool: 'emoji' | 'feeling' | 'location'): void {
  activeCreateTool = activeCreateTool === tool ? null : tool;
  renderCreatePostToolPanel();
}

export function insertPostEmoji(emoji: string): void {
  const capEl = document.getElementById('create-post-caption') as HTMLTextAreaElement | null;
  if (!capEl) return;
  const start = capEl.selectionStart ?? capEl.value.length;
  const end = capEl.selectionEnd ?? capEl.value.length;
  const nextVal = capEl.value.slice(0, start) + emoji + capEl.value.slice(end);
  capEl.value = nextVal.slice(0, CREATE_POST_MAX_CAPTION);
  const caret = Math.min(capEl.value.length, start + emoji.length);
  capEl.focus();
  try {
    capEl.setSelectionRange(caret, caret);
  } catch {
    // ignore
  }
  updateCreatePostSubmitState();
}

export function selectCreatePostFeeling(val: string): void {
  selectedPostFeeling = stripFeelingEmoji(val);
  activeCreateTool = null;
  renderCreatePostBadges();
  renderCreatePostToolPanel();
}

export function clearCreatePostFeeling(): void {
  selectedPostFeeling = '';
  renderCreatePostBadges();
  if (activeCreateTool === 'feeling') renderCreatePostToolPanel();
}

export function selectCreatePostLocation(val: string): void {
  selectedPostLocation = val.trim().slice(0, 80);
  activeCreateTool = null;
  renderCreatePostBadges();
  renderCreatePostToolPanel();
}

export function clearCreatePostLocation(): void {
  selectedPostLocation = '';
  renderCreatePostBadges();
  if (activeCreateTool === 'location') renderCreatePostToolPanel();
}

function renderCreatePostMediaPreview(): void {
  const preview = document.getElementById('create-post-media-preview');
  const clearBtn = document.getElementById('btn-clear-post-media');
  const addMoreBtn = document.getElementById('btn-add-more-photos');
  const chooseBtnLabel = document.getElementById('create-post-choose-label');
  const thumbSec = document.getElementById('video-thumbnail-section');

  if (chooseBtnLabel) {
    if (activeCreateMode === 'image') {
      chooseBtnLabel.textContent = selectedPostFiles.length > 0 ? 'Replace Photos' : 'Select Photos';
    } else if (activeCreateMode === 'reel') {
      chooseBtnLabel.textContent = selectedPostFiles.length > 0 ? 'Replace Reel' : 'Select 9:16 Video';
    } else {
      chooseBtnLabel.textContent = selectedPostFiles.length > 0 ? 'Replace Video' : 'Select Video';
    }
  }

  clearBtn?.classList.toggle('hidden', selectedPostFiles.length === 0);
  addMoreBtn?.classList.toggle(
    'hidden',
    !(activeCreateMode === 'image' && selectedPostFiles.length > 0 && selectedPostFiles.length < CREATE_POST_MAX_PHOTOS),
  );

  if (!preview) {
    updateCreatePostSubmitState();
    return;
  }

  revokeSelectedPostUrls();
  clearSyphraVideoContainer(preview);

  if (selectedPostFiles.length === 0) {
    preview.innerHTML = '';
    preview.classList.add('hidden');
    thumbSec?.classList.add('hidden');
    updateCreatePostSubmitState();
    return;
  }

  preview.classList.remove('hidden');

  if (selectedPostMediaKind === 'video') {
    const file = selectedPostFiles[0];
    const objUrl = URL.createObjectURL(file);
    selectedPostObjectUrls.push(objUrl);

    const isReel = activeCreateMode === 'reel';
    thumbSec?.classList.toggle('hidden', isReel);

    const vidEl = mountSyphraVideoPlayer(preview, {
      src: objUrl,
      videoId: 'create-post-preview-video',
      videoClass: isReel
        ? 'block w-full h-full object-cover'
        : 'block w-auto max-w-full max-h-[260px] object-contain',
      wrapperClass: isReel
        ? 'sy-reel-stage-9x16 w-[180px] mx-auto rounded-2xl overflow-hidden bg-zinc-950'
        : 'w-fit max-w-full mx-auto rounded-2xl',
      muted: false,
      loop: isReel,
      preload: 'metadata',
    });

    if (vidEl && !isReel) {
      vidEl.addEventListener(
        'loadeddata',
        async () => {
          try {
            if (vidEl.duration > 1) vidEl.currentTime = Math.min(1, vidEl.duration / 2);
            selectedPostVideoThumb = await captureVideoThumbnail(vidEl);
            const thumbBox = document.getElementById('thumbnail-preview-container');
            if (thumbBox && selectedPostVideoThumb) {
              thumbBox.innerHTML = `<img src="${escapeHtml(selectedPostVideoThumb)}" alt="" class="w-full h-full object-cover">`;
            }
          } catch {
            // ignore
          }
        },
        { once: true },
      );
    }
    updateCreatePostSubmitState();
    return;
  }

  thumbSec?.classList.add('hidden');
  const layoutPicker = document.getElementById('create-post-layout-picker');
  const isSingle = selectedPostFiles.length === 1;
  if (layoutPicker) {
    if (selectedPostFiles.length > 1) {
      layoutPicker.classList.remove('hidden');
      layoutPicker.innerHTML = `
        <p class="text-[10px] font-extrabold uppercase tracking-wider text-[var(--sy-text-muted)] px-0.5">Photo Layout Style</p>
        <div class="flex items-center gap-1.5 overflow-x-auto hide-scrollbar pb-0.5">
          ${POST_PHOTO_LAYOUT_OPTIONS.map((opt) => {
            const active = selectedPostPhotoLayout === opt.id;
            return `<button type="button" onclick="setCreatePostPhotoLayout('${opt.id}')" class="px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 shrink-0 transition active:scale-95 ${
              active
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-[var(--sy-surface)] text-[var(--sy-text-secondary)] border-[var(--sy-border)] hover:border-blue-500/50'
            }"><i class="fas ${opt.icon} text-[10px]"></i><span>${opt.label}</span></button>`;
          }).join('')}
        </div>`;
    } else {
      layoutPicker.classList.add('hidden');
      layoutPicker.innerHTML = '';
    }
  }

  const previewUrls = selectedPostFiles.map((f) => {
    const objUrl = URL.createObjectURL(f);
    selectedPostObjectUrls.push(objUrl);
    return objUrl;
  });

  if (isSingle) {
    preview.innerHTML = `
      <div id="create-post-photo-grid" class="grid grid-cols-1 w-full">
        <div class="relative rounded-xl overflow-hidden border border-[var(--sy-border)] max-h-[260px]">
          <img src="${escapeHtml(previewUrls[0])}" alt="" data-post-preview-idx="0" class="w-full h-full max-h-[260px] object-contain block cursor-pointer">
          <button type="button" onclick="removeCreatePostPhotoAt(0)" aria-label="Remove photo" class="sy-keep-white absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 text-white text-[10px] flex items-center justify-center shadow hover:bg-red-600 transition">
            <i class="sy-keep-white fas fa-times"></i>
          </button>
        </div>
      </div>`;
  } else {
    preview.innerHTML = buildMultiPhotoLayoutHtml(previewUrls, selectedPostPhotoLayout, {
      previewMode: true,
    });
  }

  preview.querySelectorAll<HTMLImageElement>('img[data-post-preview-idx]').forEach((img) => {
    img.addEventListener('click', () => {
      openAppMediaModal('image', img.src, 'Photo Preview');
    });
  });

  updateCreatePostSubmitState();
}

export function removeCreatePostPhotoAt(idx: number): void {
  if (idx < 0 || idx >= selectedPostFiles.length) return;
  selectedPostFiles.splice(idx, 1);
  if (selectedPostFiles.length === 0) {
    selectedPostMediaKind = null;
  }
  renderCreatePostMediaPreview();
}

export function setCreatePostMode(mode: 'text' | 'image' | 'video' | 'reel'): void {
  const prevKind = selectedPostMediaKind;
  activeCreateMode = mode;

  const titleEl = document.getElementById('create-post-title');
  if (titleEl) titleEl.textContent = CREATE_POST_TITLES[mode];

  document.querySelectorAll<HTMLButtonElement>('[data-create-mode]').forEach((btn) => {
    const active = btn.dataset.createMode === mode;
    btn.className = active
      ? 'py-2 rounded-xl bg-blue-600 text-white flex items-center justify-center gap-1.5 transition'
      : 'py-2 rounded-xl text-[var(--sy-text-secondary)] flex items-center justify-center gap-1.5 transition';
  });

  const chooseIcon = document.getElementById('create-post-choose-icon');
  if (chooseIcon) {
    chooseIcon.className =
      mode === 'reel'
        ? 'fas fa-clapperboard text-blue-500'
        : mode === 'video'
          ? 'fas fa-film text-blue-500'
          : 'fas fa-images text-blue-500';
  }

  if (mode === 'text' || (mode === 'image' && prevKind === 'video') || ((mode === 'video' || mode === 'reel') && prevKind === 'image')) {
    if (selectedPostFiles.length > 0 && mode !== 'text') {
      clearCreatePostMedia();
    }
  }

  const mediaBox = document.getElementById('create-post-media-box');
  mediaBox?.classList.toggle('hidden', mode === 'text');

  const reelAudioBox = document.getElementById('create-post-reel-audio-box');
  reelAudioBox?.classList.toggle('hidden', mode !== 'reel');
  if (mode === 'reel') {
    if (!selectedReelAudio) selectedReelAudio = REEL_AUDIO_PRESETS[0];
    renderReelAudioTrackSelector();
  }

  renderCreatePostMediaPreview();
}

export function clearCreatePostMedia(): void {
  selectedPostFiles = [];
  selectedPostPhotoLayout = 'grid';
  selectedPostVideoThumb = '';
  selectedPostMediaKind = null;
  revokeSelectedPostUrls();

  const preview = document.getElementById('create-post-media-preview');
  if (preview) {
    clearSyphraVideoContainer(preview);
    preview.innerHTML = '';
    preview.classList.add('hidden');
  }
  const layoutPicker = document.getElementById('create-post-layout-picker');
  if (layoutPicker) {
    layoutPicker.classList.add('hidden');
    layoutPicker.innerHTML = '';
  }
  const thumbBox = document.getElementById('thumbnail-preview-container');
  if (thumbBox) thumbBox.innerHTML = '';
  document.getElementById('btn-clear-post-media')?.classList.add('hidden');
  document.getElementById('btn-add-more-photos')?.classList.add('hidden');
  document.getElementById('video-thumbnail-section')?.classList.add('hidden');
  updateCreatePostSubmitState();
}

let createPostViewportCleanup: (() => void) | null = null;

function bindCreatePostViewportSync(): void {
  createPostViewportCleanup?.();
  const page = document.getElementById('sheet-create-post');
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (!page || !vv) return;

  const sync = () => {
    if (page.classList.contains('hidden')) return;
    page.style.height = `${Math.round(vv.height)}px`;
    page.style.top = `${Math.round(vv.offsetTop)}px`;
    page.style.bottom = 'auto';
  };

  vv.addEventListener('resize', sync);
  vv.addEventListener('scroll', sync);
  sync();

  createPostViewportCleanup = () => {
    vv.removeEventListener('resize', sync);
    vv.removeEventListener('scroll', sync);
    page.style.height = '';
    page.style.top = '';
    page.style.bottom = '';
  };
}

export function closeCreatePostPage(): void {
  const page = document.getElementById('sheet-create-post');
  toggleCreatePostPrivacyMenu(false);
  activeCreateTool = null;
  closeBottomSheet('sheet-create-post-tool');
  syncCreatePostToolButtons();
  const preview = document.getElementById('create-post-media-preview');
  preview?.querySelectorAll<HTMLVideoElement>('video').forEach((v) => v.pause());
  createPostViewportCleanup?.();
  createPostViewportCleanup = null;
  page?.classList.add('hidden');
  if (!appState.isDrawerOpen && !document.querySelector('[data-bottom-sheet]:not(.hidden)')) {
    document.body.classList.remove('overflow-hidden');
  }
  if (appState.currentTab === 'reels') {
    (window as unknown as { resumeActiveReelIfVisible?: () => void }).resumeActiveReelIfVisible?.();
  }
}

export async function openPostSelectorModal(initialMode: 'text' | 'image' | 'video' | 'reel' = 'text'): Promise<void> {
  // Always pause background Reels and Home feed videos when entering the Create Post page
  pauseAllFeedVideos();

  const check = await isFeatureAllowed('post');
  if (!check.allowed) {
    showToast(check.msg || 'Posting is currently disabled.', 'warning');
    return;
  }

  clearCreatePostMedia();
  selectedPostFeeling = '';
  selectedPostLocation = '';
  activeCreateTool = null;
  selectedReelAudio = REEL_AUDIO_PRESETS[0];
  toggleCreatePostPrivacyMenu(false);

  const authorPfp = document.getElementById('create-post-author-pfp') as HTMLImageElement | null;
  const authorName = document.getElementById('create-post-author-name');
  if (authorPfp) {
    authorPfp.src = sanitizeUrl(appState.myData?.pfp, buildAvatarFallback(appState.myData?.name));
  }
  if (authorName) {
    authorName.textContent = appState.myData?.name || appState.myData?.username || '';
  }

  const capEl = document.getElementById('create-post-caption') as HTMLTextAreaElement | null;
  if (capEl) {
    capEl.value = '';
    const firstName = (appState.myData?.name || 'Friend').split(' ')[0];
    capEl.placeholder = `What's on your mind, ${firstName}?`;
  }
  document.getElementById('post-upload-progress-wrap')?.classList.add('hidden');
  syncPostVisibilityPickerUi(appState.createPostVisibility);
  renderCreatePostBadges();
  renderCreatePostToolPanel();
  setCreatePostMode(initialMode);
  updateCreatePostSubmitState();

  const page = document.getElementById('sheet-create-post');
  page?.classList.remove('hidden');
  document.body.classList.add('overflow-hidden');
  const scrollBody = document.getElementById('create-post-scroll-body');
  if (scrollBody) scrollBody.scrollTop = 0;
  bindCreatePostViewportSync();
}

export function triggerPostMediaPicker(appendMode = false): void {
  const input = document.getElementById('post-file-input') as HTMLInputElement | null;
  if (!input) return;
  input.dataset.appendMode = appendMode ? 'true' : 'false';
  input.multiple = activeCreateMode === 'image';
  input.accept =
    activeCreateMode === 'image'
      ? 'image/*'
      : activeCreateMode === 'video' || activeCreateMode === 'reel'
        ? 'video/*'
        : 'image/*,video/*';
  openSafeFilePicker(input);
}

export function handlePostFileSelected(event: Event): void {
  const input = event.target as HTMLInputElement;
  const fileList = Array.from(input.files || []);
  input.value = '';
  if (fileList.length === 0) return;

  const isAppend = input.dataset.appendMode === 'true' && activeCreateMode === 'image';
  input.dataset.appendMode = 'false';

  const firstFile = fileList[0];
  const isVideo = firstFile.type.startsWith('video/');

  if (isVideo) {
    selectedPostFiles = [firstFile];
    selectedPostVideoThumb = '';
    selectedPostMediaKind = 'video';
    if (activeCreateMode === 'image' || activeCreateMode === 'text') {
      activeCreateMode = 'video';
      const titleEl = document.getElementById('create-post-title');
      if (titleEl) titleEl.textContent = CREATE_POST_TITLES.video;
    }
    const maxSec = activeCreateMode === 'reel' ? MAX_REEL_VIDEO_DURATION_SEC : MAX_POST_VIDEO_DURATION_SEC;
    void readMediaDurationSec(firstFile, 'video').then((dur) => {
      if (dur !== null && dur > maxSec + 0.25) {
        const label = activeCreateMode === 'reel' ? 'Reel' : 'Video';
        showToast(
          `${label} is ${Math.ceil(dur)}s — it will be auto-cut to ${maxSec}s on upload.`,
          'info',
        );
      }
    });
    renderCreatePostMediaPreview();
    return;
  }

  const imageFiles = fileList.filter((f) => f.type.startsWith('image/'));
  if (imageFiles.length === 0) return;

  selectedPostMediaKind = 'image';
  selectedPostVideoThumb = '';
  const merged = isAppend ? [...selectedPostFiles, ...imageFiles] : imageFiles;
  if (merged.length > CREATE_POST_MAX_PHOTOS) {
    showToast(`Maximum ${CREATE_POST_MAX_PHOTOS} photos allowed per post.`, 'info');
  }
  selectedPostFiles = merged.slice(0, CREATE_POST_MAX_PHOTOS);

  if (activeCreateMode !== 'image') {
    setCreatePostMode('image');
    return;
  }
  renderCreatePostMediaPreview();
}

export function setupPostMediaHelpers(): void {
  registerCustomSelectHandler('post-visibility-select', (value) => {
    syncPostVisibilityPickerUi(value);
  });
  syncPostVisibilityPickerUi(appState.createPostVisibility);

  document.querySelectorAll<HTMLButtonElement>('[data-create-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.createMode as 'text' | 'image' | 'video' | 'reel' | undefined;
      if (m) setCreatePostMode(m);
    });
  });

  const capEl = document.getElementById('create-post-caption') as HTMLTextAreaElement | null;
  capEl?.addEventListener('input', () => {
    if (capEl.value.length > CREATE_POST_MAX_CAPTION) {
      capEl.value = capEl.value.slice(0, CREATE_POST_MAX_CAPTION);
    }
    updateCreatePostSubmitState();
  });

  document.getElementById('post-file-input')?.addEventListener('change', handlePostFileSelected);
  attachAutoGrowTextarea('pd-comment-input', 110);

  document.getElementById('btn-auto-thumbnail')?.addEventListener('click', async () => {
    const vidEl = document.getElementById('create-post-preview-video') as HTMLVideoElement | null;
    if (!vidEl) return;
    selectedPostVideoThumb = await captureVideoThumbnail(vidEl);
    const thumbBox = document.getElementById('thumbnail-preview-container');
    if (thumbBox && selectedPostVideoThumb) {
      thumbBox.innerHTML = `<img src="${escapeHtml(selectedPostVideoThumb)}" alt="" class="w-full h-full object-cover">`;
    }
    showToast('Thumbnail snapshot captured', 'success');
  });

  document.getElementById('btn-custom-thumbnail')?.addEventListener('click', () => {
    document.getElementById('thumbnail-file-input')?.click();
  });

  document.getElementById('thumbnail-file-input')?.addEventListener('change', async (ev) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        selectedPostVideoThumb = reader.result;
        const thumbBox = document.getElementById('thumbnail-preview-container');
        if (thumbBox) {
          thumbBox.innerHTML = `<img src="${escapeHtml(selectedPostVideoThumb)}" alt="" class="w-full h-full object-cover">`;
        }
      }
    };
    reader.readAsDataURL(file);
  });

  // Pull-to-refresh on Home feed: keep existing feed visible, show ONLY animated circle spinner
  const tabHome = document.getElementById('tab-home');
  const pullSpinner = document.getElementById('pull-spinner');
  if (tabHome && pullSpinner) {
    let startY = 0;
    let pulling = false;
    let readyToRefresh = false;
    let isPullRefreshing = false;
    tabHome.addEventListener(
      'touchstart',
      (e) => {
        if (isPullRefreshing) return;
        if (tabHome.scrollTop <= 0) {
          startY = e.touches[0].clientY;
          pulling = true;
          readyToRefresh = false;
        }
      },
      { passive: true },
    );
    tabHome.addEventListener(
      'touchmove',
      (e) => {
        if (!pulling || isPullRefreshing) return;
        const delta = e.touches[0].clientY - startY;
        if (delta > 16) {
          const offset = Math.min(28, Math.round((delta - 16) * 0.35));
          pullSpinner.style.transform = `translateY(${offset}px)`;
        }
        if (delta > 56) {
          readyToRefresh = true;
          pullSpinner.style.opacity = '1';
        }
      },
      { passive: true },
    );
    tabHome.addEventListener('touchend', () => {
      if (readyToRefresh && !isPullRefreshing) {
        isPullRefreshing = true;
        pullSpinner.style.opacity = '1';
        pullSpinner.style.transform = 'translateY(12px)';
        void loadHomeFeed(true, { silent: true }).finally(() => {
          isPullRefreshing = false;
          readyToRefresh = false;
          pullSpinner.style.opacity = '0';
          pullSpinner.style.transform = 'translateY(0px)';
        });
      } else if (!isPullRefreshing) {
        pullSpinner.style.opacity = '0';
        pullSpinner.style.transform = 'translateY(0px)';
      }
      pulling = false;
    });
  }
}

export async function submitUnifiedPost(): Promise<void> {
  const uid = appState.myData?.uid;
  const myProfile = appState.myData;
  if (!uid || !myProfile) return;
  if (!requireOnline()) return;

  const capInput = document.getElementById('create-post-caption') as HTMLTextAreaElement | null;
  const caption = (capInput?.value.trim() ?? '').slice(0, CREATE_POST_MAX_CAPTION);
  const btn = document.getElementById('btn-publish-post') as HTMLButtonElement | null;
  const progWrap = document.getElementById('post-upload-progress-wrap');
  const progBar = document.getElementById('post-upload-progress-bar');
  const progPct = document.getElementById('post-upload-progress-pct');

  if (
    !isCreatePostSubmittable({
      mode: activeCreateMode,
      caption,
      fileCount: selectedPostFiles.length,
    })
  ) {
    showToast(activeCreateMode === 'text' ? 'Please write something first.' : 'Please select media first.', 'warning');
    return;
  }

  const snapMode = activeCreateMode;
  const snapFiles = [...selectedPostFiles];
  const snapKind = selectedPostMediaKind === 'video' ? 'video' : 'image';
  const snapPhotoLayout = resolvePostPhotoLayout(selectedPostPhotoLayout);
  const snapThumb = selectedPostVideoThumb || '';
  const snapFeeling = selectedPostFeeling;
  const snapLocation = selectedPostLocation;
  const snapReelAudio = snapMode === 'reel' ? selectedReelAudio : null;
  const snapVisibility = normalizePostVisibility(appState.createPostVisibility);

  // Close creator immediately and show clear lifecycle toast
  closeCreatePostPage();
  clearCreatePostMedia();
  if (capInput) capInput.value = '';
  selectedPostFeeling = '';
  selectedPostLocation = '';
  activeCreateTool = null;

  const uploadLabel =
    snapMode === 'reel'
      ? 'Reel'
      : snapFiles.length > 0 && snapKind === 'video'
        ? 'Video'
        : snapFiles.length > 0
          ? 'Photo'
          : 'Post';
  showToast(`Posting ${uploadLabel}...`, 'loading', { durationMs: 30_000 });

  void runLockedAction('post:publish', async () => {
    if (btn) btn.disabled = true;
    const setProgress = (pct: number) => {
      progWrap?.classList.remove('hidden');
      if (progBar) progBar.style.width = `${pct}%`;
      if (progPct) progPct.textContent = `${pct}%`;
    };

    try {
      setProgress(15);
      const firstFile = snapFiles[0] || null;
      const sampledFramesPromise = firstFile
        ? extractModerationFrames(firstFile, snapKind).catch(() => [] as string[])
        : Promise.resolve([] as string[]);

      let mediaUrl = '';
      let mediaUrls: string[] = [];
      let postType: PostRecord['type'] = snapMode;

      const safeSnapThumb = snapThumb.length <= 120_000 ? snapThumb : '';
      if (snapFiles.length > 0) {
        let completed = 0;
        const maxVideoDurationSec =
          snapMode === 'reel' ? MAX_REEL_VIDEO_DURATION_SEC : MAX_POST_VIDEO_DURATION_SEC;
        const uploads = await Promise.all(
          snapFiles.map(async (file) => {
            const res = await uploadMediaFile(file, snapKind, {
              folder: snapMode === 'reel' ? 'syphra/reels' : 'syphra/posts',
              ...(snapKind === 'video' ? { maxDurationSec: maxVideoDurationSec } : {}),
            });
            completed += 1;
            setProgress(20 + Math.round((completed / snapFiles.length) * 65));
            return res.url;
          }),
        );
        mediaUrls = uploads.filter(Boolean);
        mediaUrl = mediaUrls[0] || '';
        if (snapMode !== 'reel') {
          postType = snapKind;
        }
      } else {
        setProgress(60);
      }

      setProgress(90);
      const sampledFrames = await sampledFramesPromise;
      const newPostRef = push(ref(rtdb, `posts/${uid}`));
      const now = Date.now();
      const payload: Record<string, unknown> = {
        caption,
        type: postType,
        url: mediaUrl,
        thumbnail: safeSnapThumb,
        isReel: snapMode === 'reel',
        visibility: snapVisibility,
        time: now,
        authorName: myProfile.name || myProfile.username || '',
        authorUsername: myProfile.username || '',
        authorPfp: sanitizePostEmbeddedAvatar(myProfile.pfp),
        authorVerified: Boolean(myProfile.isVerified),
      };
      if (mediaUrls.length > 1) {
        payload.mediaUrls = mediaUrls;
        payload.photoLayout = snapPhotoLayout;
      }
      if (snapFeeling) payload.feeling = snapFeeling;
      if (snapLocation) payload.location = snapLocation;
      if (snapReelAudio) payload.reelAudio = snapReelAudio;

      await set(newPostRef, payload);
      if (newPostRef.key) {
        void set(ref(rtdb, `share_index/${newPostRef.key}`), {
          authorUid: uid,
          postId: newPostRef.key,
          kind: resolvePostShareKind({ postType, isReel: snapMode === 'reel' }),
          updatedAt: now,
        }).catch(() => undefined);
      }
      setProgress(100);

      if ((snapMode === 'reel' || postType === 'video') && newPostRef.key) {
        void addDoc(collection(firestore, 'reels_meta'), {
          postId: newPostRef.key,
          authorUid: uid,
          caption,
          url: mediaUrl,
          thumbnail: safeSnapThumb,
          visibility: snapVisibility,
          createdAt: serverTimestamp(),
        }).catch(() => undefined);
      }

      const postId = newPostRef.key || `post_${now}`;
      const newPostRecord: EnrichedFeedPost = {
        postId,
        authorUid: uid,
        caption,
        type: postType,
        url: mediaUrl,
        mediaUrls: mediaUrls.length > 1 ? mediaUrls : undefined,
        photoLayout: mediaUrls.length > 1 ? snapPhotoLayout : undefined,
        thumbnail: safeSnapThumb,
        time: now,
        isReel: snapMode === 'reel',
        visibility: snapVisibility,
        feeling: snapFeeling || undefined,
        location: snapLocation || undefined,
        reelAudio: snapReelAudio,
        author: myProfile,
        likesCount: 0,
        commentsCount: 0,
      };
      appState.postsRegistry[`${uid}_${postId}`] = newPostRecord;
      cachedFeedPosts = [newPostRecord, ...(cachedFeedPosts || [])];
      cachedFeedAt = Date.now();

      const feedContainer = document.getElementById('home-feed-container');
      if (feedContainer) {
        if (isReelPost(newPostRecord)) {
          mountOrUpdateHomeReelsShelf(feedContainer, cachedFeedPosts);
        } else {
          prependFeedCard(feedContainer, newPostRecord, uid);
          mountOrUpdateHomeReelsShelf(feedContainer, cachedFeedPosts);
        }
        setupVideoViewportObserver();
      }

      showToast(`${uploadLabel} posted!`, 'success');
      void pushAppNotification({
        recipientUid: uid,
        type: 'system',
        title: `${uploadLabel} Posted`,
        body: caption ? caption.slice(0, 75) : `Your ${uploadLabel.toLowerCase()} is now live.`,
        targetId: `post:${uid}:${postId}`,
      });

      if (newPostRef.key) {
        void scheduleThreePassSafetyCheck({
          kind: snapMode === 'reel' ? 'reel' : 'post',
          uid,
          itemId: newPostRef.key,
          mediaType: mediaUrl ? snapKind : 'text',
          mediaUrl,
          caption,
          sampledFrames,
          onFlagged: () => {
            invalidateFeedCache();
            void loadHomeFeed(true);
          },
        });
      }
    } catch (err) {
      showToast(formatFriendlyError(err, 'Unable to publish post right now.'), 'error');
    } finally {
      progWrap?.classList.add('hidden');
      if (progBar) progBar.style.width = '0%';
      updateCreatePostSubmitState();
    }
  });
}

export async function openPostDetail(
  postId: string,
  authorUid: string,
  options?: { commentsOnly?: boolean },
): Promise<void> {
  const token = ++postDetailToken;
  appState.listeners.unregister('postdetail:rx');
  appState.listeners.unregister('postdetail:comments');

  appState.currentDetailPostId = postId;
  appState.currentDetailAuthorUid = authorUid;
  const forceCommentsOnly = Boolean(options?.commentsOnly);

  const myUid = appState.myData?.uid;
  const key = `${authorUid}_${postId}`;

  const pfpEl = document.getElementById('pd-user-img') as HTMLImageElement | null;
  const nameEl = document.getElementById('pd-user-name');
  const timeEl = document.getElementById('pd-time');
  const capEl = document.getElementById('pd-caption');
  const mediaEl = document.getElementById('pd-media-container');
  const editBtn = document.getElementById('pd-edit-btn');
  const archiveBtn = document.getElementById('pd-archive-btn');
  const delBtn = document.getElementById('pd-delete-btn');
  const countEl = document.getElementById('pd-like-count');
  const iconEl = document.getElementById('pd-like-icon');
  const cmContainer = document.getElementById('pd-comments-container');

  // Clear previous post & comments DOM immediately before any async fetch
  pauseAllFeedVideos();
  if (pfpEl) pfpEl.src = buildAvatarFallback('User');
  if (nameEl) nameEl.textContent = 'Loading...';
  if (timeEl) timeEl.textContent = '...';
  if (capEl) capEl.textContent = '';
  if (mediaEl) {
    clearSyphraVideoContainer(mediaEl);
    mediaEl.classList.add('hidden');
  }
  editBtn?.classList.add('hidden');
  archiveBtn?.classList.add('hidden');
  delBtn?.classList.add('hidden');
  if (countEl) countEl.textContent = '0';
  if (iconEl) iconEl.className = 'far fa-heart';
  if (cmContainer) {
    cmContainer.innerHTML = `<p class="text-center text-[var(--sy-text-muted)] text-xs py-4 font-semibold"><i class="fas fa-spinner fa-spin mr-1.5"></i>Loading comments...</p>`;
  }

  registerSheetCloseHandler('sheet-post-detail', () => {
    postDetailToken += 1;
    appState.listeners.unregister('postdetail:rx');
    appState.listeners.unregister('postdetail:comments');
    if (cmContainer) cmContainer.innerHTML = '';
    if (mediaEl) {
      clearSyphraVideoContainer(mediaEl);
      mediaEl.classList.add('hidden');
    }
  });

  openBottomSheet('sheet-post-detail');

  let post: PostRecord | undefined = appState.postsRegistry[key];
  if (!post) {
    if (!rtdb) return;
    const snap = await get(ref(rtdb, `posts/${authorUid}/${postId}`));
    if (token !== postDetailToken) return;
    if (!snap.exists()) {
      closeBottomSheet('sheet-post-detail');
      showToast('Post not found.', 'error');
      return;
    }
    post = { postId, authorUid, ...(snap.val() as Omit<PostRecord, 'postId' | 'authorUid'>) };
    appState.postsRegistry[key] = post;
  }

  if (myUid && post.authorUid !== myUid && normalizePostVisibility(post.visibility) !== 'public') {
    const contactSet = await fetchActiveContactUidSet(myUid);
    if (token !== postDetailToken) return;
    if (!canViewerAccessPostVisibility(post, myUid, contactSet)) {
      closeBottomSheet('sheet-post-detail');
      showToast('You do not have permission to view this post.', 'warning');
      return;
    }
  }

  const author = await getCachedUserProfile(authorUid);
  if (token !== postDetailToken) return;

  if (pfpEl) pfpEl.src = sanitizeUrl(author?.pfp, buildAvatarFallback(author?.name || 'User'));
  if (nameEl) {
    const resolvedAuthorName = author?.name || author?.username || '';
    nameEl.classList.add('inline-flex', 'items-center', 'min-w-0', 'max-w-full');
    nameEl.innerHTML = `<span class="truncate leading-tight">${escapeHtml(resolvedAuthorName)}</span>${author?.isVerified ? getVerifiedBadgeMarkup(14) : ''}`;
  }
  if (timeEl) timeEl.textContent = getRelativeTimeString(post.time);
  if (capEl) capEl.innerHTML = post.caption ? formatRichPostText(post.caption) : '';

  const isOwner = myUid === authorUid;
  editBtn?.classList.toggle('hidden', !isOwner);
  archiveBtn?.classList.toggle('hidden', !isOwner);
  if (archiveBtn && isOwner) {
    archiveBtn.innerHTML = post.archived
      ? '<i class="fas fa-box-open"></i> Restore'
      : '<i class="fas fa-box-archive"></i> Archive';
  }
  delBtn?.classList.toggle('hidden', !isOwner);

  const isReelDetail = forceCommentsOnly || post.type === 'reel' || Boolean(post.isReel);
  if (mediaEl) {
    const safeUrl = sanitizeUrl(post.url);
    const safeThumb = sanitizeUrl(post.thumbnail) || (post.type === 'video' ? deriveCloudinaryVideoThumb(safeUrl) : '');
    // Reels comment sheet shows ONLY comments/header/caption — never a duplicate video player
    if (isReelDetail || !safeUrl) {
      clearSyphraVideoContainer(mediaEl);
      mediaEl.classList.add('hidden');
    } else {
      clearSyphraVideoContainer(mediaEl);
      mediaEl.classList.remove('hidden');
      if (post.type === 'video') {
        // Comment box shows ONLY static video thumbnail — zero playback while reading comments
        mediaEl.innerHTML = safeThumb
          ? `<div class="relative w-full max-w-full mx-auto rounded-2xl overflow-hidden bg-black cursor-pointer" data-pd-video-thumb>
              <img src="${escapeHtml(safeThumb)}" alt="" class="block w-full max-h-[240px] object-cover opacity-95">
              <div class="absolute inset-0 flex items-center justify-center bg-black/25 pointer-events-none">
                <span class="w-12 h-12 rounded-full bg-black/60 backdrop-blur-md border border-white/25 text-white flex items-center justify-center shadow-lg"><i class="fas fa-play text-sm ml-0.5"></i></span>
              </div>
            </div>`
          : `<div class="relative w-full h-36 rounded-2xl overflow-hidden bg-zinc-900 text-white/80 flex items-center justify-center gap-2 cursor-pointer" data-pd-video-thumb>
              <span class="w-11 h-11 rounded-full bg-white/15 border border-white/20 flex items-center justify-center"><i class="fas fa-play text-sm ml-0.5"></i></span>
              <span class="text-xs font-bold">Tap to play full video</span>
            </div>`;
        mediaEl.querySelector('[data-pd-video-thumb]')?.addEventListener('click', () => {
          openFullscreenVideoPreview(safeUrl, safeThumb);
        });
      } else {
        const galleryUrls = (post.mediaUrls || [])
          .map((u) => sanitizeUrl(u))
          .filter((u): u is string => Boolean(u));
        const finalGallery = galleryUrls.length > 0 ? galleryUrls : [safeUrl];
        mediaEl.innerHTML = `<img src="${escapeHtml(safeUrl)}" alt="" class="block w-auto max-w-full max-h-[260px] object-contain rounded-2xl cursor-pointer">`;
        mediaEl.querySelector('img')?.addEventListener('click', () => {
          openPhotoGalleryPreview(finalGallery, 0);
        });
      }
    }
  }

  const likeBtn = document.getElementById('pd-like-btn-action');
  if (likeBtn) {
    likeBtn.onclick = () => void togglePostReaction(postId, authorUid, '❤️');
  }

  if (rtdb) {
    const unsubRx = onValue(ref(rtdb, `post_reactions/${key}`), (snap) => {
      if (token !== postDetailToken) return;
      const data = (snap.val() as Record<string, string | boolean>) || {};
      if (countEl) countEl.textContent = String(Object.keys(data).length);
      if (iconEl && myUid) {
        iconEl.className = data[myUid] ? 'fas fa-heart text-red-500' : 'far fa-heart';
      }
    });
    appState.listeners.register('postdetail:rx', unsubRx);

    const unsubCm = onValue(ref(rtdb, `post_comments/${key}`), (snap) => {
      if (token !== postDetailToken || !cmContainer) return;
      if (!snap.exists()) {
        cmContainer.innerHTML = `<p class="text-center text-[var(--sy-text-muted)] text-xs py-4 font-semibold">No comments yet.</p>`;
        return;
      }

      const entries = Object.entries(snap.val() as Record<string, Omit<CommentRecord, 'commentId'>>).sort(
        (a, b) => a[1].time - b[1].time,
      );

      cmContainer.innerHTML = entries
        .map(([cId, c]) => {
          const avatar = sanitizeUrl(c.pfp, buildAvatarFallback(c.name));
          const badge = c.isVerified ? getVerifiedBadgeMarkup(12) : '';
          const canDel = myUid === c.uid || myUid === authorUid;
          return `
            <div class="flex items-start gap-2.5 p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)]">
              <img src="${escapeHtml(avatar)}" alt="" class="w-7 h-7 rounded-full object-cover shrink-0">
              <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[11px] font-black inline-flex items-center min-w-0 max-w-full"><span class="truncate leading-tight">${escapeHtml(c.name)}</span>${badge}</span>
                  <span class="text-[9px] text-[var(--sy-text-muted)] shrink-0">${escapeHtml(getRelativeTimeString(c.time))}</span>
                </div>
                <p class="text-xs text-[var(--sy-text-secondary)] break-words whitespace-pre-wrap mt-0.5">${linkifyText(c.text)}</p>
              </div>
              ${canDel ? `<button type="button" onclick="deletePostComment('${escapeHtml(cId)}')" class="text-red-500 text-[10px] p-1"><i class="fas fa-trash"></i></button>` : ''}
            </div>`;
        })
        .join('');
    });
    appState.listeners.register('postdetail:comments', unsubCm);
  }
}

export async function submitPostComment(): Promise<void> {
  if (!requireOnline()) return;
  const user = appState.myData;
  const postId = appState.currentDetailPostId;
  const authorUid = appState.currentDetailAuthorUid;
  const input = document.getElementById('pd-comment-input') as HTMLTextAreaElement | null;
  const text = input?.value.trim() ?? '';
  if (!user || !postId || !authorUid || !text) return;

  await runLockedAction(`post:comment:${postId}`, async () => {
    try {
      await push(ref(rtdb, `post_comments/${authorUid}_${postId}`), {
        uid: user.uid,
        name: user.name,
        pfp: user.pfp,
        text,
        isVerified: Boolean(user.isVerified),
        time: Date.now(),
      });
      recordPostView(postId, authorUid);
      if (input) {
        input.value = '';
        autoGrowTextarea(input, 110);
      }
      const postMeta = appState.postsRegistry[`${authorUid}_${postId}`];
      recordFeedInteraction({
        postId,
        authorUid,
        caption: `${postMeta?.caption || ''} ${text}`,
        type: postMeta?.isReel ? 'reel' : postMeta?.type,
        weight: 5,
      });
      if (authorUid !== user.uid) {
        void pushAppNotification({
          recipientUid: authorUid,
          type: 'comment',
          title: 'New Comment',
          body: `${user.name}: ${text.slice(0, 70)}`,
          targetId: `post:${authorUid}:${postId}`,
        });
      }
    } catch (err) {
      console.warn('[RTDB denied] submitPostComment:', err);
      showToast('Unable to post comment right now.', 'error');
    }
  });
}

export async function deletePostComment(commentId: string): Promise<void> {
  const postId = appState.currentDetailPostId;
  const authorUid = appState.currentDetailAuthorUid;
  if (!postId || !authorUid) return;

  const confirmed = await openConfirmSheet({
    title: 'Delete Comment?',
    message: 'This comment will be deleted permanently.',
    confirmLabel: 'Delete',
    danger: true,
  });
  if (!confirmed || !requireOnline()) return;

  if (rtdb) {
    try {
      await remove(ref(rtdb, `post_comments/${authorUid}_${postId}/${commentId}`));
      showToast('Comment deleted', 'info');
    } catch (err) {
      console.warn('[RTDB denied] deletePostComment:', err);
      showToast('Unable to delete comment right now.', 'error');
    }
  }
}

export async function editCurrentPostCaption(): Promise<void> {
  const postId = appState.currentDetailPostId;
  const authorUid = appState.currentDetailAuthorUid;
  const capEl = document.getElementById('pd-caption');
  if (!postId || !authorUid || appState.myData?.uid !== authorUid) return;

  const input = document.createElement('input');
  input.type = 'text';
  input.value = capEl?.textContent || '';
  input.className = 'w-full p-2 rounded-lg bg-[var(--sy-bg)] border border-blue-500 text-xs font-semibold';
  if (capEl && capEl.parentElement) {
    capEl.replaceWith(input);
    input.id = 'pd-caption-inline-edit';
    input.focus();
    input.addEventListener('keydown', async (ev) => {
      if (ev.key === 'Enter') {
        if (!requireOnline()) return;
        const nextCaption = input.value.trim();
        try {
          await update(ref(rtdb, `posts/${authorUid}/${postId}`), { caption: nextCaption });
          const restored = document.createElement('p');
          restored.id = 'pd-caption';
          restored.className = 'text-xs break-words leading-relaxed font-semibold';
          restored.innerHTML = formatRichPostText(nextCaption);
          input.replaceWith(restored);
          invalidateFeedCache();
          showToast('Post caption updated!', 'success');
          void loadHomeFeed(true);
        } catch (err) {
          console.warn('[RTDB denied] editCurrentPostCaption:', err);
          showToast('Unable to update caption right now.', 'error');
        }
      }
    });
    showToast('Edit caption and press Enter to save', 'info');
  }
}

export async function deleteCurrentPost(): Promise<void> {
  const postId = appState.currentDetailPostId;
  const authorUid = appState.currentDetailAuthorUid;
  if (!postId || !authorUid || appState.myData?.uid !== authorUid) return;

  const ok = await openConfirmSheet({
    title: 'Delete Post?',
    message: 'This removes the post, comments, and reactions permanently.',
    confirmLabel: 'Delete Post',
    danger: true,
  });
  if (!ok || !requireOnline()) return;

  try {
    await Promise.all([
      remove(ref(rtdb, `posts/${authorUid}/${postId}`)),
      remove(ref(rtdb, `post_reactions/${authorUid}_${postId}`)),
      remove(ref(rtdb, `post_comments/${authorUid}_${postId}`)),
    ]);
    closeBottomSheet('sheet-post-detail');
    invalidateFeedCache();
    showToast('Post deleted', 'info');
    await loadHomeFeed(true);
  } catch (err) {
    console.warn('[RTDB denied] deleteCurrentPost:', err);
    showToast('Unable to delete post right now.', 'error');
  }
}

export async function toggleArchivePostRecord(
  postId: string,
  authorUid: string,
  shouldArchive: boolean,
): Promise<boolean> {
  const myUid = appState.myData?.uid;
  if (!myUid || myUid !== authorUid || !postId || !rtdb) return false;
  if (!requireOnline()) return false;
  try {
    await update(ref(rtdb, `posts/${authorUid}/${postId}`), {
      archived: shouldArchive ? true : null,
      archivedAt: shouldArchive ? Date.now() : null,
    });
    const key = `${authorUid}_${postId}`;
    if (appState.postsRegistry[key]) {
      appState.postsRegistry[key].archived = shouldArchive;
      appState.postsRegistry[key].archivedAt = shouldArchive ? Date.now() : undefined;
    }
    invalidateFeedCache();
    if (shouldArchive) {
      document.querySelector(`[data-feed-item-id="${postId}"]`)?.remove();
    }
    showToast(
      shouldArchive ? 'Moved to Archive' : 'Restored from Archive',
      'success',
    );
    return true;
  } catch (err) {
    console.warn('[RTDB denied] toggleArchivePostRecord:', err);
    showToast('Unable to update archive status right now.', 'error');
    return false;
  }
}

export async function toggleArchiveCurrentPost(): Promise<void> {
  const postId = appState.currentDetailPostId;
  const authorUid = appState.currentDetailAuthorUid;
  if (!postId || !authorUid || appState.myData?.uid !== authorUid) return;
  const cached = appState.postsRegistry[`${authorUid}_${postId}`];
  const shouldArchive = !cached?.archived;
  const ok = await toggleArchivePostRecord(postId, authorUid, shouldArchive);
  if (ok) {
    closeBottomSheet('sheet-post-detail');
    await loadHomeFeed(true);
  }
}

export async function openSharePostSheet(postId: string, authorUid: string): Promise<void> {
  appState.currentlySharingPostId = postId;
  appState.currentlySharingAuthorUid = authorUid;
  const listEl = document.getElementById('share-chats-list');
  const myUid = appState.myData?.uid;
  if (!listEl || !myUid) return;

  const titleEl = document.getElementById('share-sheet-title');
  if (titleEl) titleEl.textContent = 'Share Post';
  const copyBtn = document.getElementById('btn-copy-share-link') as HTMLButtonElement | null;
  if (copyBtn) copyBtn.onclick = () => void copyCurrentShareLink();

  const token = ++sharePostToken;
  listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">Loading recent chats...</p>`;
  openBottomSheet('sheet-share-post');

  try {
    const chats = await fetchResolvedShareChats(myUid, 25);
    if (token !== sharePostToken) return;
    if (chats.length === 0) {
      listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">No active conversations yet.</p>`;
      return;
    }

    listEl.innerHTML = chats
      .map(
        (chat) => `
          <div class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] flex items-center justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              <img src="${escapeHtml(chat.pfp)}" alt="" class="w-9 h-9 rounded-full object-cover">
              <span class="text-xs font-bold truncate">${escapeHtml(chat.name)}</span>
            </div>
            <button type="button" data-share-target="${escapeHtml(chat.id)}" data-share-name="${escapeHtml(chat.name)}" data-share-pfp="${escapeHtml(chat.pfp)}" class="px-3.5 py-1.5 rounded-xl bg-blue-600 text-white text-[11px] font-bold">Send</button>
          </div>`,
      )
      .join('');

    listEl.querySelectorAll<HTMLButtonElement>('[data-share-target]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const targetId = btn.dataset.shareTarget;
        const targetName = btn.dataset.shareName || 'Chat';
        const targetPfp = btn.dataset.sharePfp || '';
        if (!targetId || !appState.myData) return;

        await runLockedAction(`post:share:${targetId}`, async () => {
          try {
            const post = appState.postsRegistry[`${authorUid}_${postId}`];
            const summaryText = `Shared post: ${post?.caption ? post.caption.slice(0, 80) : 'View post on Syphra'}`;
            const isGroup = targetId.startsWith('-');
            const msgPath = isGroup
              ? `group_messages/${targetId}`
              : `chats/${[myUid, targetId].sort().join('_')}/messages`;

            await push(ref(rtdb, msgPath), {
              sender: myUid,
              text: summaryText,
              mediaUrl: post?.url || null,
              mediaType: post?.type === 'video' || post?.type === 'reel' ? 'video' : post?.type === 'image' ? 'image' : null,
              time: Date.now(),
              status: 'sent',
              forwarded: true,
            });

            await update(ref(rtdb, `user_chats/${myUid}/${targetId}`), {
              name: targetName,
              pfp: targetPfp,
              lastMsg: 'Shared a post',
              time: Date.now(),
            });
            if (!isGroup) {
              await update(ref(rtdb, `user_chats/${targetId}/${myUid}`), {
                name: appState.myData!.name,
                pfp: appState.myData!.pfp,
                lastMsg: 'Shared a post',
                time: Date.now(),
              });
            }
            if (authorUid && authorUid !== myUid) {
              void pushAppNotification({
                recipientUid: authorUid,
                type: 'system',
                title: 'Post Shared',
                body: `${appState.myData?.name || 'Someone'} shared your post.`,
                targetId: `post:${authorUid}:${postId}`,
              });
            }
            showToast('Shared to chat!', 'success');
            closeBottomSheet('sheet-share-post');
          } catch (err) {
            console.warn('[RTDB denied] openSharePostSheet:', err);
            showToast('Unable to share post right now.', 'error');
          }
        });
      });
    });
  } catch {
    listEl.innerHTML = `<p class="text-xs text-red-500 text-center py-4">Unable to load chats.</p>`;
  }
}

export async function copyCurrentShareLink(): Promise<void> {
  const postId = appState.currentlySharingPostId;
  const authorUid = appState.currentlySharingAuthorUid;
  const myUid = appState.myData?.uid;
  const registryRec = postId ? appState.postsRegistry[postId] : undefined;
  const shareUrl = buildPostShareUrl(
    registryRec
      ? {
          id: postId || '',
          authorUid: authorUid || '',
          postType: registryRec.type,
          mediaType: registryRec.type,
          isReel: Boolean(registryRec.isReel),
        }
      : null,
    authorUid || undefined,
    postId || undefined,
  );

  // Best-effort index entry for clean single-ID resolution
  if (postId && authorUid && myUid && authorUid === myUid && rtdb) {
    void set(ref(rtdb, `share_index/${postId}`), {
      authorUid,
      postId,
      kind: resolvePostShareKind(registryRec ? { postType: registryRec.type, isReel: Boolean(registryRec.isReel) } : null),
      updatedAt: Date.now(),
    }).catch(() => undefined);
  }

  try {
    await navigator.clipboard.writeText(shareUrl);
    if (authorUid && postId && myUid && authorUid !== myUid) {
      void pushAppNotification({
        recipientUid: authorUid,
        type: 'system',
        title: 'Post Shared',
        body: `${appState.myData?.name || 'Someone'} copied a link to your post.`,
        targetId: `post:${authorUid}:${postId}`,
      });
    }
    showToast('Share link copied to clipboard!', 'success');
  } catch {
    showToast('Unable to copy link automatically.', 'info');
  }
}

export function viewUserProfileFromFeed(uid: string): void {
  postsHooks.onOpenUserProfile?.(uid);
}

export function hideFeedPostCard(postId: string): void {
  const hidden = readHiddenPostIds();
  hidden.add(postId);
  writeHiddenPostIds(hidden);
  document.querySelector(`[data-feed-item-id="${postId}"]`)?.remove();
  showToast('Post hidden from your feed', 'info');
}

export async function openPostOptionsSheet(postId: string, authorUid: string): Promise<void> {
  const listEl = document.getElementById('post-options-list');
  const subEl = document.getElementById('post-options-subtitle');
  if (!listEl) return;

  const myUid = appState.myData?.uid || '';
  const isSelf = Boolean(myUid && myUid === authorUid);
  const author = await getCachedUserProfile(authorUid);
  const authorName = author?.name || author?.username || '';
  if (subEl) subEl.textContent = authorName ? `Post by ${authorName}` : 'Post options';

  const isSaved = isPostSavedInAnyCollection(postId);
  const isFollowing = appState.followingUidSet.has(authorUid);

  const actions: Array<{
    id: string;
    icon: string;
    label: string;
    sub: string;
    danger?: boolean;
  }> = [
    {
      id: 'save',
      icon: `${isSaved ? 'fas' : 'far'} fa-bookmark text-blue-500`,
      label: isSaved ? 'Manage Saved Collections' : 'Save to Collection',
      sub: 'Organize this post into your saved folders',
    },
    {
      id: 'comments',
      icon: 'far fa-comment-dots text-sky-500',
      label: 'View Post & Comments',
      sub: 'Open full post details and discussion',
    },
    {
      id: 'share',
      icon: 'fas fa-share-alt text-emerald-500',
      label: 'Share to Chat',
      sub: 'Send this post to a friend or group',
    },
    {
      id: 'copy',
      icon: 'fas fa-link text-[var(--sy-text-secondary)]',
      label: 'Copy Post Link',
      sub: 'Copy shareable post URL to clipboard',
    },
  ];

  if (isSelf) {
    const isArchived = Boolean(appState.postsRegistry[`${authorUid}_${postId}`]?.archived);
    actions.push(
      {
        id: 'edit',
        icon: 'fas fa-pen text-amber-500',
        label: 'Edit Caption',
        sub: 'Update the caption for your post',
      },
      {
        id: 'archive',
        icon: isArchived ? 'fas fa-box-open text-emerald-500' : 'fas fa-box-archive text-indigo-400',
        label: isArchived ? 'Unarchive Post' : 'Archive Post',
        sub: isArchived ? 'Restore this post back to your profile' : 'Hide from profile & feed privately',
      },
      {
        id: 'delete',
        icon: 'fas fa-trash-alt text-red-500',
        label: 'Delete Post',
        sub: 'Permanently remove this post',
        danger: true,
      },
    );
  } else {
    actions.push(
      {
        id: 'follow',
        icon: `${isFollowing ? 'fas fa-user-check text-zinc-400' : 'fas fa-user-plus text-blue-500'}`,
        label: isFollowing ? `Unfollow ${authorName}` : `Follow ${authorName}`,
        sub: isFollowing ? 'Stop seeing priority updates' : 'Follow updates from this creator',
      },
      {
        id: 'hide',
        icon: 'fas fa-eye-slash text-amber-500',
        label: 'Hide Post',
        sub: 'Remove this post from your home feed',
      },
      {
        id: 'report',
        icon: 'fas fa-flag text-red-500',
        label: 'Report Post',
        sub: 'Flag inappropriate or unsafe content',
        danger: true,
      },
    );
  }

  listEl.innerHTML = actions
    .map(
      (a) => `
      <button
        type="button"
        data-post-opt-action="${a.id}"
        class="w-full p-3 rounded-2xl bg-[var(--sy-bg)] border border-[var(--sy-border)] hover:bg-[var(--sy-surface-muted)] flex items-center gap-3 text-left transition"
      >
        <span class="w-9 h-9 rounded-xl ${a.danger ? 'bg-red-500/10' : 'bg-[var(--sy-surface-muted)]'} flex items-center justify-center shrink-0">
          <i class="${a.icon} text-sm"></i>
        </span>
        <div class="min-w-0 flex-1">
          <p class="text-xs font-extrabold ${a.danger ? 'text-red-500' : ''} truncate">${escapeHtml(a.label)}</p>
          <p class="text-[10px] text-[var(--sy-text-muted)] font-medium truncate">${escapeHtml(a.sub)}</p>
        </div>
      </button>`,
    )
    .join('');

  listEl.querySelectorAll<HTMLButtonElement>('[data-post-opt-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = btn.dataset.postOptAction;
      closeBottomSheet('sheet-post-options');
      if (act === 'save') {
        openSaveToCollectionSheet(postId, authorUid);
      } else if (act === 'comments') {
        void openPostDetail(postId, authorUid);
      } else if (act === 'share') {
        void openSharePostSheet(postId, authorUid);
      } else if (act === 'copy') {
        appState.currentlySharingPostId = postId;
        appState.currentlySharingAuthorUid = authorUid;
        void copyCurrentShareLink();
      } else if (act === 'edit') {
        void openPostDetail(postId, authorUid).then(() => {
          setTimeout(() => void editCurrentPostCaption(), 180);
        });
      } else if (act === 'archive') {
        const isArchived = Boolean(appState.postsRegistry[`${authorUid}_${postId}`]?.archived);
        void toggleArchivePostRecord(postId, authorUid, !isArchived).then((ok) => {
          if (ok) void loadHomeFeed(true);
        });
      } else if (act === 'delete') {
        appState.currentDetailPostId = postId;
        appState.currentDetailAuthorUid = authorUid;
        void deleteCurrentPost();
      } else if (act === 'follow') {
        void toggleFeedFollowAuthor(authorUid, authorName);
      } else if (act === 'hide') {
        hideFeedPostCard(postId);
      } else if (act === 'report') {
        openPostReportSheet(postId, authorUid);
      }
    });
  });

  openBottomSheet('sheet-post-options');
}

export function selectPostReportReason(reason: string): void {
  selectedPostReportReason = reason;
  document.querySelectorAll<HTMLButtonElement>('[data-post-report-reason]').forEach((btn) => {
    const active = btn.dataset.postReportReason === reason;
    btn.classList.toggle('border-red-500', active);
    btn.classList.toggle('bg-red-500/10', active);
    btn.classList.toggle('text-red-500', active);
  });
}

export function openPostReportSheet(postId: string, authorUid: string): void {
  activeReportPostTarget = { postId, authorUid };
  const detailsEl = document.getElementById('post-report-details') as HTMLTextAreaElement | null;
  if (detailsEl) detailsEl.value = '';
  selectPostReportReason('nudity');
  openBottomSheet('sheet-post-report');
}

export async function submitPostReport(): Promise<void> {
  if (!requireOnline() || !activeReportPostTarget) return;
  const uid = appState.myData?.uid;
  if (!uid) return;

  const { postId } = activeReportPostTarget;
  const detailsEl = document.getElementById('post-report-details') as HTMLTextAreaElement | null;
  const rawDetails = detailsEl?.value.trim() ?? '';
  const details =
    rawDetails.length >= 6
      ? rawDetails.slice(0, 1500)
      : `Reported feed post (${postId}) for ${selectedPostReportReason}.`;

  await runLockedAction(`post:report:${postId}`, async () => {
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'post',
          targetId: postId,
          reason: selectedPostReportReason,
          details,
        }),
      });
    } catch {
      try {
        await addDoc(collection(firestore, 'reports'), {
          reporterUid: uid,
          targetType: 'post',
          targetId: postId.slice(0, 128),
          reason: selectedPostReportReason,
          details,
          status: 'open',
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        console.error('Post report failed:', err);
        showToast('Unable to submit report right now.', 'error');
        return;
      }
    }

    closeBottomSheet('sheet-post-report');
    showToast('Post reported for moderation review.', 'success');
  });
}
