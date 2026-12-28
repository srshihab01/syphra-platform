import { get, onValue, push, ref, remove, set, update } from 'firebase/database';
import { appState } from '../app/state';
import { isFeatureAllowed } from '../auth/auth';
import { fetchResolvedShareChats, getMyBlockedUidSet, openAppMediaModal } from '../chat/chat';
import { closeBottomSheet, openBottomSheet, registerSheetCloseHandler } from '../components/bottomSheet';
import { openConfirmSheet } from '../components/confirmModal';
import { showToast } from '../components/toast';
import { clearSyphraVideoContainer, mountSyphraVideoPlayer } from '../components/videoPlayer';
import { rtdb } from '../firebase/client';
import { pushAppNotification } from '../notifications/notifications';
import {
  fetchActiveContactUidSet,
  getCachedUserProfile,
  pauseAllFeedVideos,
  spawnFloatingReactionBurst,
} from '../posts/posts';
import { extractModerationFrames, scheduleThreePassSafetyCheck } from '../moderation/safetyGuard';
import type {
  StoryChainUser,
  StoryEffectId,
  StoryRecord,
  StoryStickerItem,
  StoryTextOverlay,
  UserProfile,
} from '../types/models';
import { triggerHaptic } from '../utils/haptics';
import { sanitizeCacheableImageUrl } from '../utils/appCache';
import { openSafeFilePicker, readMediaDurationSec, uploadMediaFile } from '../utils/media';
import { requireOnline, runLockedAction } from '../utils/network';
import {
  buildAvatarFallback,
  escapeHtml,
  formatFriendlyError,
  getRelativeTimeString,
  getVerifiedBadgeMarkup,
  sanitizeUrl,
} from '../utils/sanitize';
import { attachAutoGrowTextarea, autoGrowTextarea } from '../utils/textarea';
import { POPULAR_LOCATIONS } from '../posts/postCreatorConfig';
import {
  clampStoryCoordinatePct,
  computeNextPinchFontSize,
  getStoryEffectFilterCss,
  STORY_AUDIO_PRESETS,
  STORY_CAPTION_DEFAULT_FONT_PX,
  STORY_CAPTION_MAX_FONT_PX,
  STORY_CAPTION_MIN_FONT_PX,
  STORY_EFFECT_OPTIONS,
  STORY_FONT_CHOICES,
  STORY_STICKER_CHOICES,
  STORY_STICKER_DEFAULT_SIZE_PX,
  STORY_STICKER_MAX_SIZE_PX,
  STORY_STICKER_MIN_SIZE_PX,
  STORY_TEXT_COLORS,
} from './storyCreatorConfig';
import {
  applyStoryRingToElement,
  getStoryRingState,
  getStoryRingWrapperClasses,
  setStoryRingStateMap,
  syncStoryAvatarRings,
  updateStoryRingState,
} from './storyRing';

const STORY_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_STORY_VIDEO_SEC = 30;
export const DEFAULT_STORY_PHOTO_SEC = 15;
export const MAX_STORY_PHOTO_AUDIO_SEC = 15;
export const STORY_REACTIONS = ['❤️', '👍', '👎', '🔥', '🥰', '👏', '😁'] as const;

let pendingStoryFile: File | null = null;
let pendingStoryObjectUrl = '';
let pendingStoryMusicFile: File | null = null;
let pendingStoryAudioTitle = '';
let pendingStoryVideoDurationSec: number | null = null;
let pendingStoryAudioDurationSec: number | null = null;
let storyCreatorEffect: StoryEffectId = 'normal';
let storyCreatorLocation = '';
let storyCreatorTextOverlay: StoryTextOverlay | null = null;
let storyCreatorStickers: StoryStickerItem[] = [];
let activeStoryToolSheet: 'audio' | 'effects' | 'stickers' | 'location' | null = null;
let selectedStickerId: string | null = null;

// Draft Text Editor state
let draftTextFontId = STORY_FONT_CHOICES[0].id;
let draftTextColor = STORY_TEXT_COLORS[0];
let draftTextHasBg = true;
let storyGesturesBound = false;

let storyAudioPlayer: HTMLAudioElement | null = null;
let activeStoryVideoEl: HTMLVideoElement | null = null;
let activeStoryFillEl: HTMLElement | null = null;
let storyProgressRafId: number | null = null;
let activeStoryDurationMs = DEFAULT_STORY_PHOTO_SEC * 1000;
let elapsedBeforePauseMs = 0;
let playStartedAt = 0;
let isStoryPaused = false;
let isStoryMuted = false;
let holdStartedAt = 0;
let suppressNextStoryTap = false;
const preloadedMediaUrls = new Set<string>();

export interface StoriesHooks {
  onOpenUserProfile?: (uid: string) => void;
}

let storiesHooks: StoriesHooks = {};

export function configureStoriesHooks(hooks: StoriesHooks): void {
  storiesHooks = { ...storiesHooks, ...hooks };
}

const COMPACT_STORY_MAX = 3;
const INITIAL_STORIES_BATCH = 8;
const STORY_CACHE_TTL_MS = 45_000;
export const STORY_SWIPE_TRAVEL_PX = 104;
export const STORY_SWIPE_THRESHOLD_RATIO = 0.6;
export const STORY_SWIPE_OPEN_RATIO = 0.6;
export const STORY_SWIPE_CLOSE_RATIO = 0.4;
let lastStoriesLoadedAt = 0;
let storiesLoadToken = 0;
let inFlightStoriesPromise: Promise<void> | null = null;
let storySlideToken = 0;
let storyInsightsToken = 0;
let activeInsightsTab: 'views' | 'reactions' = 'views';
let cachedInsightsViewerIds: string[] = [];
let cachedInsightsReactions: Array<[string, string]> = [];

const VIEWED_STORIES_STORAGE_PREFIX = 'syphra_viewed_stories_v1_';
const MAX_LOCAL_VIEWED_STORY_IDS = 300;
const rtdbViewedStoryKeys = new Set<string>();
const localViewedStoryCache = new Map<string, Set<string>>();
const STORY_LOVE_LONG_PRESS_MS = 320;

function readLocalViewedStorySet(myUid: string): Set<string> {
  if (!myUid) return new Set();
  const existing = localViewedStoryCache.get(myUid);
  if (existing) return existing;
  const setObj = new Set<string>();
  try {
    const raw = localStorage.getItem(`${VIEWED_STORIES_STORAGE_PREFIX}${myUid}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        parsed.forEach((entry) => {
          if (typeof entry === 'string' && entry) setObj.add(entry);
        });
      }
    }
  } catch {
    // ignore storage errors
  }
  localViewedStoryCache.set(myUid, setObj);
  return setObj;
}

function persistLocalViewedStorySet(myUid: string, viewed: Set<string>): void {
  if (!myUid) return;
  try {
    const arr = Array.from(viewed);
    const trimmed = arr.length > MAX_LOCAL_VIEWED_STORY_IDS ? arr.slice(arr.length - MAX_LOCAL_VIEWED_STORY_IDS) : arr;
    localStorage.setItem(`${VIEWED_STORIES_STORAGE_PREFIX}${myUid}`, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

function isStoryViewedByMe(myUid: string, ownerUid: string, storyId: string): boolean {
  if (!myUid || !ownerUid || !storyId) return false;
  const key = `${ownerUid}:${storyId}`;
  if (rtdbViewedStoryKeys.has(key)) return true;
  const localSet = readLocalViewedStorySet(myUid);
  return localSet.has(key) || localSet.has(storyId);
}

function computeOwnerRingState(
  myUid: string,
  ownerUid: string,
  stories: Array<[string, StoryRecord]>,
): 'none' | 'unseen' | 'seen' {
  if (!ownerUid || stories.length === 0) return 'none';
  const hasUnseen = stories.some(([storyId]) => !isStoryViewedByMe(myUid, ownerUid, storyId));
  return hasUnseen ? 'unseen' : 'seen';
}

function markStoryViewedByMe(myUid: string, ownerUid: string, storyId: string): void {
  if (!myUid || !ownerUid || !storyId) return;
  const key = `${ownerUid}:${storyId}`;
  const localSet = readLocalViewedStorySet(myUid);
  localSet.add(key);
  rtdbViewedStoryKeys.add(key);
  persistLocalViewedStorySet(myUid, localSet);

  if (myUid !== ownerUid && rtdb) {
    void set(ref(rtdb, `stories/${ownerUid}/${storyId}/views/${myUid}`), true).catch(() => undefined);
  }

  const chainEntry = appState.allUsersStoriesChain.find((c) => c.uid === ownerUid);
  if (chainEntry) {
    const nextState = computeOwnerRingState(myUid, ownerUid, chainEntry.stories);
    updateStoryRingState(ownerUid, nextState);
    syncStoryAvatarRings();
  }
}

export function isAllowedStoryOwner(params: {
  ownerUid: string;
  myUid: string;
  contactUidSet: ReadonlySet<string>;
  followingUidSet?: ReadonlySet<string>;
  blockedUidSet: ReadonlySet<string>;
  blockedByOwner?: boolean;
}): boolean {
  const { ownerUid, myUid, blockedUidSet, blockedByOwner } = params;
  if (!ownerUid || !myUid) return false;
  if (ownerUid === myUid) return true;
  if (blockedUidSet.has(ownerUid) || blockedByOwner) return false;
  // International public stories: everyone except blocked users is viewable; priority ranking orders Chat List > Following > Public
  return true;
}

let cachedBlocksUid = '';
let cachedBlocksAt = 0;

async function fetchStoryAccessSets(myUid: string): Promise<{
  contactUidSet: Set<string>;
  followingUidSet: Set<string>;
  blockedUidSet: Set<string>;
}> {
  const liveBlockedSet = getMyBlockedUidSet();
  const shouldFetchBlocks =
    Boolean(rtdb && myUid) && (cachedBlocksUid !== myUid || Date.now() - cachedBlocksAt > 60_000);
  const shouldFetchFollows =
    Boolean(rtdb && myUid) &&
    (appState.followingUidSet.size === 0 || cachedBlocksUid !== myUid || Date.now() - cachedBlocksAt > 60_000);

  // Force-refresh contacts when cache is empty so chat-list stories never stay hidden
  const forceContactsRefresh = !appState.contactUidSet || appState.contactUidSet.size === 0;
  const [contactUidSet, followsRes, blocksRes] = await Promise.all([
    fetchActiveContactUidSet(myUid, forceContactsRefresh),
    shouldFetchFollows ? get(ref(rtdb, `follows/${myUid}`)).catch(() => null) : Promise.resolve(null),
    shouldFetchBlocks ? get(ref(rtdb, `blocks/${myUid}`)).catch(() => null) : Promise.resolve(null),
  ]);

  const followingUidSet = new Set<string>(appState.followingUidSet);
  if (followsRes && followsRes.exists()) {
    const val = (followsRes.val() as Record<string, unknown>) || {};
    Object.keys(val).forEach((key) => {
      if (key) {
        followingUidSet.add(key);
        appState.followingUidSet.add(key);
      }
    });
  }

  const blockedUidSet = new Set<string>(liveBlockedSet);
  if (blocksRes) {
    cachedBlocksUid = myUid;
    cachedBlocksAt = Date.now();
    blockedUidSet.clear();
    liveBlockedSet.clear();
    if (blocksRes.exists()) {
      const val = (blocksRes.val() as Record<string, unknown>) || {};
      Object.keys(val).forEach((key) => {
        if (key) {
          blockedUidSet.add(key);
          liveBlockedSet.add(key);
        }
      });
    }
  }

  return { contactUidSet, followingUidSet, blockedUidSet };
}

async function isPairBlocked(myUid: string, ownerUid: string): Promise<boolean> {
  if (!myUid || !ownerUid || ownerUid === myUid) return false;
  if (getMyBlockedUidSet().has(ownerUid)) return true;
  if (!rtdb) return false;
  const [myBlockRes, theirBlockRes] = await Promise.allSettled([
    get(ref(rtdb, `blocks/${myUid}/${ownerUid}`)),
    get(ref(rtdb, `blocks/${ownerUid}/${myUid}`)),
  ]);
  const iBlocked = myBlockRes.status === 'fulfilled' && myBlockRes.value.exists();
  const theyBlocked = theirBlockRes.status === 'fulfilled' && theirBlockRes.value.exists();
  return iBlocked || theyBlocked;
}

/**
 * Checks RTDB directly for a specific user's active non-expired story so ANY user's
 * profile avatar ring lights up (even if they are outside the viewer's chat list).
 */
export async function hydrateProfileStoryRing(
  ownerUid: string,
  isStillCurrent?: () => boolean,
): Promise<void> {
  if (!ownerUid || !rtdb) return;
  const myUid = appState.myData?.uid || '';
  if (myUid && ownerUid !== myUid) {
    const blocked = await isPairBlocked(myUid, ownerUid);
    if (blocked) return;
  }
  try {
    const snap = await get(ref(rtdb, `stories/${ownerUid}`));
    if (isStillCurrent && !isStillCurrent()) return;
    if (!snap.exists()) {
      updateStoryRingState(ownerUid, 'none');
      applyStoryRingToElement(document.getElementById('up-img-ring'), ownerUid, 'profile');
      return;
    }
    const raw = snap.val() as Record<string, Partial<StoryRecord> & { views?: Record<string, boolean> }>;
    const now = Date.now();
    const valid: Array<[string, StoryRecord]> = [];
    for (const [id, s] of Object.entries(raw)) {
      const time = Number(s?.time || 0);
      if (time > 0 && now - time < STORY_TTL_MS && sanitizeUrl(s?.url)) {
        if (myUid && s?.views && typeof s.views === 'object' && s.views[myUid]) {
          rtdbViewedStoryKeys.add(`${ownerUid}:${id}`);
        }
        valid.push([
          id,
          {
            storyId: id,
            uid: ownerUid,
            url: String(s.url),
            type: s.type === 'video' ? 'video' : 'image',
            time,
          },
        ]);
      }
    }
    const nextState = myUid ? computeOwnerRingState(myUid, ownerUid, valid) : valid.length > 0 ? 'unseen' : 'none';
    updateStoryRingState(ownerUid, nextState);
    if (!isStillCurrent || isStillCurrent()) {
      applyStoryRingToElement(document.getElementById('up-img-ring'), ownerUid, 'profile');
    }
  } catch {
    // ignore transient read errors
  }
}

export function shouldCommitStorySwipe(
  direction: 'down' | 'up',
  absDy: number,
  travelPx = STORY_SWIPE_TRAVEL_PX,
): boolean {
  const ratio = direction === 'down' ? STORY_SWIPE_OPEN_RATIO : STORY_SWIPE_CLOSE_RATIO;
  return absDy / Math.max(1, travelPx) >= ratio;
}

export function isStoryVideoDurationValid(durationSec: number | null | undefined): boolean {
  if (durationSec == null || !Number.isFinite(durationSec) || durationSec <= 0) return true;
  return durationSec <= MAX_STORY_VIDEO_SEC + 0.25;
}

export function computeStoryDurationSec(opts: {
  type: 'image' | 'video';
  videoDurationSec?: number | null;
  audioDurationSec?: number | null;
  savedDurationSec?: number | null;
}): number {
  if (opts.type === 'video') {
    const raw = opts.videoDurationSec ?? opts.savedDurationSec ?? MAX_STORY_VIDEO_SEC;
    if (!Number.isFinite(raw) || raw <= 0) return MAX_STORY_VIDEO_SEC;
    return Math.min(MAX_STORY_VIDEO_SEC, Math.max(1, raw));
  }
  const audioCandidate = opts.audioDurationSec ?? opts.savedDurationSec ?? null;
  if (audioCandidate != null && Number.isFinite(audioCandidate) && audioCandidate > 0) {
    return Math.min(MAX_STORY_PHOTO_AUDIO_SEC, Math.max(1, audioCandidate));
  }
  return DEFAULT_STORY_PHOTO_SEC;
}

// formatDurationBadge removed from upload preview UI (internal durations computed directly)

function preloadStoryAsset(story?: StoryRecord | null): void {
  if (!story || story.type !== 'image' || typeof Image === 'undefined') return;
  const safe = sanitizeUrl(story.url);
  if (!safe || preloadedMediaUrls.has(safe)) return;
  if (preloadedMediaUrls.size > 40) preloadedMediaUrls.clear();
  preloadedMediaUrls.add(safe);
  const img = new Image();
  img.src = safe;
}

const STORIES_SNAPSHOT_STORAGE_KEY = 'syphra_stories_cache_v2';
const STORIES_SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60_000;

function readStoriesSnapshot(myUid: string): StoryChainUser[] | null {
  try {
    if (typeof localStorage === 'undefined' || !myUid) return null;
    const raw = localStorage.getItem(STORIES_SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { uid?: string; savedAt?: number; items?: StoryChainUser[] };
    if (parsed.uid !== myUid || !Array.isArray(parsed.items) || parsed.items.length === 0) {
      localStorage.removeItem(STORIES_SNAPSHOT_STORAGE_KEY);
      return null;
    }
    const now = Date.now();
    if (now - Number(parsed.savedAt || 0) > STORIES_SNAPSHOT_MAX_AGE_MS) {
      localStorage.removeItem(STORIES_SNAPSHOT_STORAGE_KEY);
      return null;
    }
    const freshEntries = parsed.items
      .map((entry) => {
        const freshStories = Array.isArray(entry.stories)
          ? entry.stories.filter(([, s]) => {
              if (!s?.url || !sanitizeUrl(s.url)) return false;
              const ts = Number(s.time || 0);
              return ts > 0 && now - ts <= STORY_TTL_MS;
            })
          : [];
        if (freshStories.length === 0) return null;
        return {
          ...entry,
          user: {
            ...entry.user,
            pfp: sanitizeCacheableImageUrl(entry.user?.pfp, 65_000),
          },
          stories: freshStories,
        };
      })
      .filter((entry): entry is StoryChainUser => entry !== null);

    if (freshEntries.length === 0) {
      localStorage.removeItem(STORIES_SNAPSHOT_STORAGE_KEY);
      return null;
    }
    return freshEntries;
  } catch {
    return null;
  }
}

function writeStoriesSnapshot(myUid: string, items: StoryChainUser[]): void {
  try {
    if (typeof localStorage === 'undefined' || !myUid) return;
    const now = Date.now();
    const realItems = items
      .map((entry) => {
        const cleanName = (entry.user?.name || '').trim().toLowerCase();
        if (!cleanName || cleanName === 'syphra user') return null;
        const freshStories = Array.isArray(entry.stories)
          ? entry.stories.filter(([, s]) => {
              if (!s?.url || !sanitizeUrl(s.url)) return false;
              const ts = Number(s.time || 0);
              return ts > 0 && now - ts <= STORY_TTL_MS;
            })
          : [];
        if (freshStories.length === 0) return null;
        return {
          ...entry,
          stories: freshStories,
        };
      })
      .filter((entry): entry is StoryChainUser => entry !== null);
    if (realItems.length === 0) {
      localStorage.removeItem(STORIES_SNAPSHOT_STORAGE_KEY);
      return;
    }
    const slim = realItems.slice(0, COMPACT_STORY_MAX).map((entry) => ({
      uid: entry.uid,
      user: {
        uid: entry.user.uid,
        name: entry.user.name,
        username: entry.user.username,
        phone: '',
        email: '',
        bio: '',
        pfp: sanitizeCacheableImageUrl(entry.user.pfp, 65_000),
        joined: entry.user.joined,
        isVerified: entry.user.isVerified,
      },
      stories: entry.stories.slice(0, 2),
    }));
    localStorage.setItem(
      STORIES_SNAPSHOT_STORAGE_KEY,
      JSON.stringify({ uid: myUid, savedAt: now, items: slim }),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function invalidateStoriesCache(): void {
  lastStoriesLoadedAt = 0;
  storiesLoadToken += 1;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORIES_SNAPSHOT_STORAGE_KEY);
      localStorage.removeItem('syphra_stories_cache_v1');
    }
  } catch {
    // ignore
  }
}

export function selectCompactStoryEntries(chain: StoryChainUser[], myUid: string): StoryChainUser[] {
  if (chain.length === 0) return [];
  const myEntry = chain.find((c) => c.uid === myUid);
  const others = chain.filter((c) => c.uid !== myUid);
  if (myEntry) {
    return [myEntry, ...others.slice(0, COMPACT_STORY_MAX - 1)];
  }
  return others.slice(0, COMPACT_STORY_MAX);
}

export function renderCompactStoryCircles(chain: StoryChainUser[], myUid: string): void {
  const compactCircles = document.getElementById('compact-stories-circles');
  if (!compactCircles) return;

  const selected = selectCompactStoryEntries(chain, myUid);
  if (selected.length === 0) {
    compactCircles.innerHTML = '';
    compactCircles.classList.add('is-empty');
    return;
  }

  compactCircles.classList.remove('is-empty');
  compactCircles.innerHTML = selected
    .map((entry, idx) => {
      const avatar = sanitizeUrl(entry.user.pfp, buildAvatarFallback(entry.user.name));
      const zIndex = 30 - idx * 10;
      const computedState = computeOwnerRingState(myUid, entry.uid, entry.stories);
      const ringState = computedState === 'none' ? getStoryRingState(entry.uid) : computedState;
      const effectiveState = ringState === 'none' ? 'unseen' : ringState;
      const ringClasses = getStoryRingWrapperClasses(effectiveState, 'compact');
      return `
        <span style="z-index:${zIndex}" class="inline-flex rounded-full p-[2px] bg-[var(--sy-bg)] shrink-0 shadow-sm">
          <span data-story-ring-uid="${escapeHtml(entry.uid)}" data-story-ring-variant="compact" data-story-ring-state="${effectiveState}" class="w-7 h-7 rounded-full ${ringClasses} flex items-center justify-center">
            <img src="${escapeHtml(avatar)}" alt="${escapeHtml(entry.user.name)}" data-avatar-name="${escapeHtml(entry.user.name)}" class="w-full h-full rounded-full object-cover border border-[var(--sy-bg)] bg-[var(--sy-surface)]">
          </span>
        </span>`;
    })
    .join('');
}

function renderExpandedStoryBubbles(chain: StoryChainUser[], myUid: string): void {
  const expandedList = document.getElementById('chats-stories-expanded-list');
  if (!expandedList) return;

  const myEntry = chain.find((c) => c.uid === myUid);
  const myName = appState.myData?.name || 'My Story';
  const myAvatar = sanitizeUrl(appState.myData?.pfp, buildAvatarFallback(myName));
  const myRingState = myEntry ? computeOwnerRingState(myUid, myUid, myEntry.stories) : 'none';
  const myRingMarkup = myEntry
    ? `data-story-ring-uid="${escapeHtml(myUid)}" data-story-ring-variant="bubble" data-story-ring-state="${myRingState}" class="relative w-14 h-14 rounded-full ${getStoryRingWrapperClasses(myRingState, 'bubble')}"`
    : `class="relative w-14 h-14 rounded-full p-0 border-2 border-dashed border-zinc-400/60 dark:border-zinc-600"`;

  const myBubbleHtml = `
    <div data-my-story-bubble="true" class="flex flex-col items-center gap-1 shrink-0 w-16 cursor-pointer" onclick="${myEntry ? 'openMyStoryChain()' : "promptStoragePermission('story')"}">
      <div ${myRingMarkup}>
        <img data-my-story-avatar="true" data-avatar-name="${escapeHtml(myName)}" src="${escapeHtml(myAvatar)}" alt="" class="w-full h-full rounded-full object-cover border-2 border-[var(--sy-bg)] bg-zinc-900">
        <span onclick="event.stopPropagation(); promptStoragePermission('story')" class="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] flex items-center justify-center border-2 border-[var(--sy-bg)]"><i class="fas fa-plus"></i></span>
      </div>
      <span class="text-[10px] font-bold truncate w-full text-center">My Story</span>
    </div>`;

  const othersHtml = chain
    .filter((c) => c.uid !== myUid)
    .map((entry) => buildOtherStoryBubbleHtml(entry, chain.findIndex((x) => x.uid === entry.uid), myUid))
    .join('');

  expandedList.innerHTML = myBubbleHtml + othersHtml;
}

function buildOtherStoryBubbleHtml(entry: StoryChainUser, chainIdx: number, myUid = appState.myData?.uid || ''): string {
  const avatar = sanitizeUrl(entry.user.pfp, buildAvatarFallback(entry.user.name));
  const computedState = myUid ? computeOwnerRingState(myUid, entry.uid, entry.stories) : getStoryRingState(entry.uid);
  const effectiveState = computedState === 'none' ? 'unseen' : computedState;
  const ringClasses = getStoryRingWrapperClasses(effectiveState, 'bubble');
  return `
    <button type="button" data-story-uid="${escapeHtml(entry.uid)}" onclick="openStoryChainAt(${chainIdx})" class="flex flex-col items-center gap-1 shrink-0 w-16">
      <div data-story-ring-uid="${escapeHtml(entry.uid)}" data-story-ring-variant="bubble" data-story-ring-state="${effectiveState}" class="w-14 h-14 rounded-full ${ringClasses}">
        <img src="${escapeHtml(avatar)}" alt="" data-avatar-name="${escapeHtml(entry.user.name)}" class="w-full h-full rounded-full object-cover border-2 border-[var(--sy-bg)] bg-zinc-900" loading="lazy">
      </div>
      <span class="text-[10px] font-bold truncate w-full text-center">${escapeHtml(entry.user.name.split(' ')[0])}</span>
    </button>`;
}

export function toggleStoriesExpand(expand: boolean): void {
  appState.isStoriesExpanded = expand;
  const container = document.getElementById('chats-stories-container');
  const circles = document.getElementById('compact-stories-circles');
  const expanded = document.getElementById('expanded-story-header');
  const chatsList = document.getElementById('chats-list');
  if (!container || !expanded) return;

  // Clear live drag inline styles so spring CSS transitions animate smoothly
  expanded.style.transition = '';
  expanded.style.maxHeight = '';
  expanded.style.opacity = '';
  expanded.style.transform = '';
  if (circles) {
    circles.style.transition = '';
    circles.style.maxWidth = '';
    circles.style.opacity = '';
    circles.style.transform = '';
    circles.style.marginRight = '';
  }

  container.classList.toggle('is-stories-open', expand);
  if (chatsList) {
    chatsList.classList.toggle('is-story-scroll-locked', expand);
    if (expand) chatsList.scrollTop = 0;
  }

  if (expand) {
    const myUid = appState.myData?.uid;
    const expandedList = document.getElementById('chats-stories-expanded-list');
    if (myUid && expandedList && !expandedList.querySelector('[data-my-story-bubble]')) {
      renderExpandedStoryBubbles(appState.allUsersStoriesChain, myUid);
    }
    expanded.classList.remove('is-collapsed');
    expanded.classList.add('is-expanded');
    if (
      myUid &&
      rtdb &&
      (lastStoriesLoadedAt === 0 || Date.now() - lastStoriesLoadedAt > STORY_CACHE_TTL_MS) &&
      !inFlightStoriesPromise
    ) {
      void loadStoriesBar();
    }
  } else {
    expanded.classList.remove('is-expanded');
    expanded.classList.add('is-collapsed');
  }
}

export function setupChatsStorySwipeGesture(): void {
  const chatsTab = document.getElementById('tab-chats');
  const storiesContainer = document.getElementById('chats-stories-container');
  const chatsList = document.getElementById('chats-list');
  const circles = document.getElementById('compact-stories-circles');
  const expanded = document.getElementById('expanded-story-header');
  if (!chatsTab || !storiesContainer || !chatsList || !expanded) return;

  let startY = 0;
  let startX = 0;
  let tracking = false;
  let draggingDirection: 'down' | 'up' | null = null;
  let wasAtTop = false;
  let thresholdTicked = false;

  const resetInline = () => {
    expanded.style.transition = '';
    expanded.style.maxHeight = '';
    expanded.style.opacity = '';
    expanded.style.transform = '';
    if (circles) {
      circles.style.transition = '';
      circles.style.maxWidth = '';
      circles.style.opacity = '';
      circles.style.transform = '';
      circles.style.marginRight = '';
    }
  };

  const applyDragProgress = (progress: number) => {
    const p = Math.max(0, Math.min(1, progress));
    expanded.style.transition = 'none';
    expanded.style.maxHeight = `${Math.round(p * 116)}px`;
    expanded.style.opacity = String(p);
    expanded.style.transform = `translateY(${Math.round((p - 1) * 8)}px) scaleY(${0.94 + 0.06 * p})`;

    if (circles && !circles.classList.contains('is-empty')) {
      circles.style.transition = 'none';
      circles.style.maxWidth = `${Math.round((1 - p) * 112)}px`;
      circles.style.opacity = String(Math.max(0, 1 - p * 1.15));
      circles.style.transform = `scale(${1 - 0.35 * p}) translateY(${Math.round(p * 8)}px)`;
      circles.style.marginRight = `${Math.round((1 - p) * 8)}px`;
    }
  };

  const begin = (clientX: number, clientY: number, target: EventTarget | null) => {
    const insideStories = target instanceof Node && storiesContainer.contains(target);
    wasAtTop = insideStories || chatsList.scrollTop <= 2;
    if (!wasAtTop && !appState.isStoriesExpanded) return;
    startX = clientX;
    startY = clientY;
    tracking = true;
    draggingDirection = null;
    thresholdTicked = false;
  };

  const move = (clientX: number, clientY: number, ev?: Event) => {
    if (!tracking) return;
    const dy = clientY - startY;
    const dx = Math.abs(clientX - startX);
    if (!draggingDirection) {
      if (dx > Math.abs(dy) && dx > 8) {
        tracking = false;
        return;
      }
      if (!appState.isStoriesExpanded && wasAtTop && dy > 6) {
        draggingDirection = 'down';
      } else if (appState.isStoriesExpanded && dy < -6) {
        draggingDirection = 'up';
      }
    }

    if (draggingDirection === 'down' && dy > 0) {
      if (ev?.cancelable) ev.preventDefault();
      const myUid = appState.myData?.uid;
      const expandedList = document.getElementById('chats-stories-expanded-list');
      if (myUid && expandedList && !expandedList.querySelector('[data-my-story-bubble]')) {
        renderExpandedStoryBubbles(appState.allUsersStoriesChain, myUid);
      }
      chatsList.scrollTop = 0;
      applyDragProgress(dy / STORY_SWIPE_TRAVEL_PX);
      if (!thresholdTicked && shouldCommitStorySwipe('down', dy)) {
        thresholdTicked = true;
        triggerHaptic('selection');
      }
    } else if (draggingDirection === 'up' && dy < 0) {
      if (ev?.cancelable) ev.preventDefault();
      chatsList.scrollTop = 0;
      applyDragProgress(1 - Math.abs(dy) / STORY_SWIPE_TRAVEL_PX);
      if (!thresholdTicked && shouldCommitStorySwipe('up', Math.abs(dy))) {
        thresholdTicked = true;
        triggerHaptic('selection');
      }
    }
  };

  const finish = (clientX: number, clientY: number) => {
    if (!tracking) return;
    tracking = false;
    const dy = clientY - startY;
    const dx = Math.abs(clientX - startX);
    resetInline();

    if (dx > Math.abs(dy)) return;

    if (!appState.isStoriesExpanded && wasAtTop && dy > 0 && shouldCommitStorySwipe('down', dy)) {
      triggerHaptic('medium');
      toggleStoriesExpand(true);
    } else if (appState.isStoriesExpanded && dy < 0 && shouldCommitStorySwipe('up', Math.abs(dy))) {
      triggerHaptic('medium');
      toggleStoriesExpand(false);
    }
  };

  chatsTab.addEventListener(
    'touchstart',
    (e) => {
      const t = e.touches[0];
      if (t) begin(t.clientX, t.clientY, e.target);
    },
    { passive: true },
  );

  chatsTab.addEventListener(
    'touchmove',
    (e) => {
      const t = e.touches[0];
      if (t) move(t.clientX, t.clientY, e);
    },
    { passive: false },
  );

  chatsTab.addEventListener(
    'touchend',
    (e) => {
      const t = e.changedTouches[0];
      if (t) finish(t.clientX, t.clientY);
    },
    { passive: true },
  );
  chatsTab.addEventListener(
    'touchcancel',
    () => {
      tracking = false;
      draggingDirection = null;
      resetInline();
    },
    { passive: true },
  );

  chatsTab.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return;
    begin(e.clientX, e.clientY, e.target);
  });
  chatsTab.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    move(e.clientX, e.clientY);
  });
  chatsTab.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'touch') return;
    finish(e.clientX, e.clientY);
  });
  chatsTab.addEventListener('pointercancel', (e) => {
    if (e.pointerType === 'touch') return;
    tracking = false;
    draggingDirection = null;
    resetInline();
  });

  // Fallback guard: if chat list ever begins scrolling while stories are open, hide stories first
  chatsList.addEventListener('scroll', () => {
    if (appState.isStoriesExpanded && chatsList.scrollTop > 0) {
      chatsList.scrollTop = 0;
      toggleStoriesExpand(false);
    }
  });
}

export async function loadStoriesBar(forceRefresh = false): Promise<void> {
  const compactCircles = document.getElementById('compact-stories-circles');
  const expandedList = document.getElementById('chats-stories-expanded-list');
  const myUid = appState.myData?.uid;
  if (!compactCircles || !expandedList || !myUid) return;

  const now = Date.now();
  if (!forceRefresh && appState.allUsersStoriesChain.length > 0 && now - lastStoriesLoadedAt < STORY_CACHE_TTL_MS) {
    renderCompactStoryCircles(appState.allUsersStoriesChain, myUid);
    renderExpandedStoryBubbles(appState.allUsersStoriesChain, myUid);
    syncStoryAvatarRings();
    return;
  }

  // Stage 0: Always paint My Story + any cached story circles instantly at 0ms while RTDB loads
  if (appState.allUsersStoriesChain.length > 0) {
    renderCompactStoryCircles(appState.allUsersStoriesChain, myUid);
    renderExpandedStoryBubbles(appState.allUsersStoriesChain, myUid);
  } else {
    const snapCache = !forceRefresh ? readStoriesSnapshot(myUid) : null;
    if (snapCache && snapCache.length > 0) {
      appState.allUsersStoriesChain = snapCache;
      renderCompactStoryCircles(snapCache, myUid);
      renderExpandedStoryBubbles(snapCache, myUid);
    } else {
      renderExpandedStoryBubbles([], myUid);
    }
  }

  if (!rtdb) {
    return;
  }

  // Share an in-flight load started alongside Home feed so switching tabs never cancels it
  if (!forceRefresh && inFlightStoriesPromise) {
    return inFlightStoriesPromise;
  }

  const currentToken = ++storiesLoadToken;

  const task = (async () => {
  try {
    const storiesSnapPromise = new Promise<Awaited<ReturnType<typeof get>> | null>((resolve) => {
      const timer = setTimeout(() => {
        console.warn('loadStoriesBar timeout after 8000ms');
        resolve(null);
      }, 8000);
      get(ref(rtdb, 'stories'))
        .then((res) => {
          clearTimeout(timer);
          resolve(res);
        })
        .catch((err) => {
          clearTimeout(timer);
          console.warn('loadStoriesBar error:', err);
          resolve(null);
        });
    });
    const [snap, access] = await Promise.all([
      storiesSnapPromise,
      fetchStoryAccessSets(myUid).catch(() => ({
        contactUidSet: new Set<string>(),
        followingUidSet: new Set<string>(appState.followingUidSet),
        blockedUidSet: getMyBlockedUidSet(),
      })),
    ]);
    if (currentToken !== storiesLoadToken) return;
    if (!snap) {
      renderExpandedStoryBubbles(appState.allUsersStoriesChain, myUid);
      return;
    }

    const rawStories = (snap.exists() ? snap.val() : {}) as Record<
      string,
      Record<string, Partial<StoryRecord> & { views?: Record<string, boolean> }>
    >;
    const validByUser = new Map<string, Array<[string, StoryRecord]>>();
    const expiredOwnIds: string[] = [];

    const candidateUids: string[] = [];
    for (const [uid, storiesObj] of Object.entries(rawStories)) {
      if (!storiesObj || typeof storiesObj !== 'object') continue;
      if (
        !isAllowedStoryOwner({
          ownerUid: uid,
          myUid,
          contactUidSet: access.contactUidSet,
          followingUidSet: access.followingUidSet,
          blockedUidSet: access.blockedUidSet,
        })
      ) {
        continue;
      }
      candidateUids.push(uid);
    }

    // Reverse-block checks run non-blocking in the background after Phase 1 paint
    const otherCandidateUids = candidateUids.filter((uid) => uid !== myUid);
    const nextRingStateMap = new Map<string, 'unseen' | 'seen'>();

    for (const uid of candidateUids) {
      const storiesObj = rawStories[uid];
      if (!storiesObj || typeof storiesObj !== 'object') continue;
      const valid: Array<[string, StoryRecord]> = [];
      for (const [id, s] of Object.entries(storiesObj)) {
        if (s?.archived === true) continue;
        const time = Number(s?.time || 0);
        if (time > 0 && now - time < STORY_TTL_MS && sanitizeUrl(s?.url)) {
          if (s?.views && typeof s.views === 'object' && s.views[myUid]) {
            rtdbViewedStoryKeys.add(`${uid}:${id}`);
          }
          const type = s?.type === 'video' ? 'video' : 'image';
          const savedDur = typeof s?.durationSec === 'number' && Number.isFinite(s.durationSec) ? s.durationSec : undefined;
          valid.push([
            id,
            {
              storyId: id,
              uid,
              url: s?.url || '',
              type,
              thumbnail: s?.thumbnail || '',
              musicUrl: s?.musicUrl || '',
              musicTitle: typeof s?.musicTitle === 'string' ? s.musicTitle : '',
              caption: s?.caption || '',
              effect: (s?.effect as StoryEffectId) || 'normal',
              location: typeof s?.location === 'string' ? s.location : '',
              textOverlay: s?.textOverlay && typeof s.textOverlay === 'object' ? s.textOverlay : null,
              stickers: Array.isArray(s?.stickers) ? s.stickers : undefined,
              durationSec: savedDur,
              time,
            },
          ]);
        } else if (uid === myUid && time > 0) {
          expiredOwnIds.push(id);
        }
      }
      valid.sort((a, b) => a[1].time - b[1].time);

      if (valid.length > 0) {
        validByUser.set(uid, valid);
        const ownerState = computeOwnerRingState(myUid, uid, valid);
        if (ownerState === 'unseen' || ownerState === 'seen') {
          nextRingStateMap.set(uid, ownerState);
        }
      }
    }

    setStoryRingStateMap(nextRingStateMap);
    syncStoryAvatarRings();

    // Lazily prune own expired stories in background to keep RTDB light
    if (expiredOwnIds.length > 0) {
      void Promise.allSettled(expiredOwnIds.map((id) => remove(ref(rtdb, `stories/${myUid}/${id}`))));
    }

    // Priority order:
    // 1) Self, 2) Unseen chat-list contacts, 3) Unseen following, 4) Unseen other public users (verified boosted),
    // 5) Seen stories in the same tier order, newest active story first within each tier.
    const getTierScore = (uid: string): number => {
      if (uid === myUid) return 100;
      const isUnseen = nextRingStateMap.get(uid) === 'unseen';
      const isContact = access.contactUidSet.has(uid);
      const isFollowing = access.followingUidSet.has(uid);
      const isVerifiedBoost = appState.usersCache.get(uid)?.isVerified ? 1 : 0;
      const base = isContact ? 60 : isFollowing ? 40 : 20;
      return (isUnseen ? base : base - 50) + isVerifiedBoost;
    };

    const sortedUids = Array.from(validByUser.keys()).sort((uidA, uidB) => {
      if (uidA === myUid) return -1;
      if (uidB === myUid) return 1;
      const tierDiff = getTierScore(uidB) - getTierScore(uidA);
      if (tierDiff !== 0) return tierDiff;
      const listA = validByUser.get(uidA) || [];
      const listB = validByUser.get(uidB) || [];
      const lastA = listA[listA.length - 1]?.[1].time || 0;
      const lastB = listB[listB.length - 1]?.[1].time || 0;
      return lastB - lastA;
    });

    const priorityUids = sortedUids.slice(0, INITIAL_STORIES_BATCH);
    const remainingUids = sortedUids.slice(INITIAL_STORIES_BATCH);

    const resolveChainUser = async (uid: string): Promise<StoryChainUser | null> => {
      const stories = validByUser.get(uid) || [];
      if (stories.length === 0) return null;
      const syncHit =
        appState.myData?.uid === uid ? appState.myData : appState.usersCache.get(uid) || null;
      const needsFreshAvatar = Boolean(syncHit && !sanitizeCacheableImageUrl(syncHit.pfp, 65_000));
      const fetched =
        !syncHit || needsFreshAvatar
          ? await getCachedUserProfile(uid, { forceRefresh: needsFreshAvatar })
          : null;
      const resolved = fetched
        ? {
            ...syncHit,
            ...fetched,
            pfp:
              sanitizeCacheableImageUrl(fetched.pfp, 65_000) ||
              sanitizeCacheableImageUrl(syncHit?.pfp, 65_000) ||
              '',
          }
        : syncHit;
      if (!resolved) return null;
      const rawName = (resolved.name || '').trim();
      const isPlaceholder = !rawName || ['syphra user', 'user', 'none', 'null', 'undefined'].includes(rawName.toLowerCase());
      const cleanName = isPlaceholder
        ? (resolved.username ? `@${resolved.username.replace(/^@+/, '')}` : 'Syphra Member')
        : rawName;
      return {
        uid,
        user: {
          ...resolved,
          pfp: sanitizeUrl(resolved.pfp, buildAvatarFallback(cleanName)),
        },
        stories,
      };
    };

    // Phase 1: Load priority first 3 stories concurrently & render immediately + prewarm first slide images
    const priorityEntries = (await Promise.all(priorityUids.map((uid) => resolveChainUser(uid)))).filter(
      (x): x is StoryChainUser => Boolean(x),
    );
    if (currentToken !== storiesLoadToken && appState.allUsersStoriesChain.length > 0) return;

    appState.allUsersStoriesChain = priorityEntries;
    lastStoriesLoadedAt = Date.now();
    renderCompactStoryCircles(priorityEntries, myUid);
    renderExpandedStoryBubbles(priorityEntries, myUid);
    syncStoryAvatarRings();
    writeStoriesSnapshot(myUid, priorityEntries);
    priorityEntries.forEach((entry) => preloadStoryAsset(entry.stories[0]?.[1]));

    // Background reverse-block check: prune any owner who blocked me without delaying initial paint
    if (otherCandidateUids.length > 0) {
      void Promise.allSettled(
        otherCandidateUids.map((ownerUid) => get(ref(rtdb, `blocks/${ownerUid}/${myUid}`))),
      ).then((checks) => {
        if (currentToken !== storiesLoadToken) return;
        const blocked = new Set<string>();
        checks.forEach((res, idx) => {
          if (res.status === 'fulfilled' && res.value.exists()) {
            blocked.add(otherCandidateUids[idx]);
          }
        });
        if (blocked.size === 0) return;
        const filtered = appState.allUsersStoriesChain.filter((entry) => !blocked.has(entry.uid));
        if (filtered.length !== appState.allUsersStoriesChain.length) {
          appState.allUsersStoriesChain = filtered;
          renderCompactStoryCircles(filtered, myUid);
          renderExpandedStoryBubbles(filtered, myUid);
          writeStoriesSnapshot(myUid, filtered);
        }
      });
    }

    // Phase 2: Gently hydrate remaining story users in small non-blocking batches
    if (remainingUids.length > 0) {
      void (async () => {
        const BATCH_SIZE = 6;
        for (let i = 0; i < remainingUids.length; i += BATCH_SIZE) {
          if (i > 0) await new Promise((r) => setTimeout(r, 60));
          if (currentToken !== storiesLoadToken) return;
          const batchUids = remainingUids.slice(i, i + BATCH_SIZE);
          const batchEntries = (await Promise.all(batchUids.map((uid) => resolveChainUser(uid)))).filter(
            (x): x is StoryChainUser => Boolean(x),
          );
          if (currentToken !== storiesLoadToken || batchEntries.length === 0) continue;

          const seen = new Set(appState.allUsersStoriesChain.map((e) => e.uid));
          const uniqueBatch = batchEntries.filter((e) => !seen.has(e.uid));
          if (uniqueBatch.length === 0) continue;

          const startIdx = appState.allUsersStoriesChain.length;
          appState.allUsersStoriesChain.push(...uniqueBatch);

          // Append smoothly to expanded list and keep snapshot + compact circles updated
          const listEl = document.getElementById('chats-stories-expanded-list');
          if (listEl) {
            const extraHtml = uniqueBatch
              .map((entry, offset) => buildOtherStoryBubbleHtml(entry, startIdx + offset, myUid))
              .join('');
            listEl.insertAdjacentHTML('beforeend', extraHtml);
          }
          renderCompactStoryCircles(appState.allUsersStoriesChain, myUid);
          writeStoriesSnapshot(myUid, appState.allUsersStoriesChain);
          uniqueBatch.slice(0, 3).forEach((entry) => preloadStoryAsset(entry.stories[0]?.[1]));
        }
      })();
    }
  } catch (err) {
    console.warn('Failed to load stories bar:', err);
    renderExpandedStoryBubbles(appState.allUsersStoriesChain, myUid);
  } finally {
    if (currentToken === storiesLoadToken) {
      inFlightStoriesPromise = null;
    }
  }
  })();

  inFlightStoriesPromise = task;
  return task;
}

export function openMyStoryChain(subIdx = 0): void {
  const myUid = appState.myData?.uid;
  if (!myUid) return;
  const myChainIdx = appState.allUsersStoriesChain.findIndex((c) => c.uid === myUid);
  if (myChainIdx < 0) {
    void startStoryUploadFlow();
    return;
  }
  openStoryChainAt(myChainIdx, subIdx);
}

export function addAnotherStoryFromViewer(): void {
  closeStoryView();
  void startStoryUploadFlow();
}

export async function deleteActiveOwnStory(): Promise<void> {
  const myUid = appState.myData?.uid;
  const ownerUid = appState.activeStoryUserId;
  const storyId = appState.activeStoryId;
  if (!myUid || !ownerUid || !storyId || myUid !== ownerUid) return;

  pauseStoryPlayback();
  const confirmed = await openConfirmSheet({
    title: 'Delete Story?',
    message: 'This story will be removed immediately.',
    confirmLabel: 'Delete',
    danger: true,
  });
  if (!confirmed) {
    resumeStoryPlayback();
    return;
  }
  if (!requireOnline()) {
    resumeStoryPlayback();
    return;
  }

  await remove(ref(rtdb, `stories/${myUid}/${storyId}`));
  invalidateStoriesCache();
  showToast('Story deleted', 'info');
  await loadStoriesBar(true);

  const myChainIdx = appState.allUsersStoriesChain.findIndex((c) => c.uid === myUid);
  if (myChainIdx < 0) {
    closeStoryView();
    return;
  }
  appState.currentUserChainIndex = myChainIdx;
  appState.currentStorySubIndex = Math.min(
    appState.currentStorySubIndex,
    Math.max(0, appState.allUsersStoriesChain[myChainIdx].stories.length - 1),
  );
  playActiveStoryChainIndex();
}

export async function archiveActiveOwnStory(): Promise<void> {
  showToast('Only chats and groups can be archived.', 'info');
}

export function openStoryChainAt(chainIdx: number, subIdx = 0): void {
  if (chainIdx < 0 || chainIdx >= appState.allUsersStoriesChain.length) return;
  pauseAllFeedVideos();
  appState.currentUserChainIndex = chainIdx;
  appState.currentStorySubIndex = subIdx;

  const modal = document.getElementById('modal-story-viewer');
  if (!modal) return;
  modal.classList.remove('hidden', 'tg-story-close');
  modal.classList.add('tg-story-open');
  playActiveStoryChainIndex();
}

export async function openStoryByTarget(ownerUid: string, storyId?: string): Promise<void> {
  if (!ownerUid) return;
  const myUid = appState.myData?.uid;
  if (myUid && ownerUid !== myUid) {
    const blocked = await isPairBlocked(myUid, ownerUid);
    if (blocked) {
      showToast('This story is unavailable.', 'info');
      return;
    }
  }
  let chainIdx = appState.allUsersStoriesChain.findIndex((c) => c.uid === ownerUid);
  let subIdx = 0;

  if (chainIdx >= 0 && storyId) {
    const found = appState.allUsersStoriesChain[chainIdx].stories.findIndex(([id]) => id === storyId);
    if (found >= 0) {
      openStoryChainAt(chainIdx, found);
      return;
    }
  }

  if (chainIdx < 0) {
    await loadStoriesBar(true);
    chainIdx = appState.allUsersStoriesChain.findIndex((c) => c.uid === ownerUid);
  }

  // Fallback: fetch owner's stories directly from RTDB (handles Phase 2 users beyond first 3 or freshly posted slides)
  if (rtdb && (chainIdx < 0 || (storyId && !appState.allUsersStoriesChain[chainIdx].stories.some(([id]) => id === storyId)))) {
    try {
      const snap = await get(ref(rtdb, `stories/${ownerUid}`));
      if (snap.exists()) {
        const raw = snap.val() as Record<string, Partial<StoryRecord>>;
        const now = Date.now();
        const valid = Object.entries(raw)
          .filter(([, s]) => {
            if (!s?.url) return false;
            const ts = Number(s.time || 0);
            const isFresh = ts > 0 && now - ts <= STORY_TTL_MS;
            return isFresh;
          })
          .map(([id, s]): [string, StoryRecord] => [
            id,
            {
              storyId: id,
              uid: ownerUid,
              url: String(s.url),
              type: s.type === 'video' ? 'video' : 'image',
              thumbnail: s.thumbnail || '',
              musicUrl: s.musicUrl || '',
              musicTitle: typeof s.musicTitle === 'string' ? s.musicTitle : '',
              caption: s.caption || '',
              effect: (s.effect as StoryEffectId) || 'normal',
              location: typeof s.location === 'string' ? s.location : '',
              textOverlay: s.textOverlay && typeof s.textOverlay === 'object' ? s.textOverlay : null,
              stickers: Array.isArray(s.stickers) ? s.stickers : undefined,
              durationSec: Number(s.durationSec) || DEFAULT_STORY_PHOTO_SEC,
              time: Number(s.time) || now,
            },
          ])
          .sort((a, b) => a[1].time - b[1].time);

        if (valid.length > 0) {
          const resolved =
            appState.myData?.uid === ownerUid
              ? appState.myData
              : appState.usersCache.get(ownerUid) || (await getCachedUserProfile(ownerUid));
          const cleanName = (resolved?.name || '').trim();
          if (resolved && cleanName && !['syphra user', 'user', 'none', 'null', 'undefined'].includes(cleanName.toLowerCase())) {
            const nextEntry: StoryChainUser = { uid: ownerUid, user: resolved, stories: valid };
            if (chainIdx >= 0) {
              appState.allUsersStoriesChain[chainIdx] = nextEntry;
            } else {
              appState.allUsersStoriesChain.push(nextEntry);
              chainIdx = appState.allUsersStoriesChain.length - 1;
            }
            if (myUid) {
              updateStoryRingState(ownerUid, computeOwnerRingState(myUid, ownerUid, valid));
              syncStoryAvatarRings();
            }
          }
        } else if (storyId && raw[storyId]) {
          showToast('This story has expired.', 'info');
          return;
        }
      }
    } catch {
      // fall through to unavailable toast below
    }
  }

  if (chainIdx < 0) {
    showToast(storyId ? 'This story has expired.' : 'Story is no longer available.', 'info');
    return;
  }
  const chain = appState.allUsersStoriesChain[chainIdx];
  const nowOpen = Date.now();
  chain.stories = chain.stories.filter(([, s]) => {
    const ts = Number(s?.time || 0);
    return ts > 0 && nowOpen - ts <= STORY_TTL_MS;
  });
  if (chain.stories.length === 0) {
    appState.allUsersStoriesChain.splice(chainIdx, 1);
    showToast('This story has expired.', 'info');
    return;
  }
  subIdx = storyId ? Math.max(0, chain.stories.findIndex(([id]) => id === storyId)) : 0;
  openStoryChainAt(chainIdx, subIdx);
}

function stopStoryMediaAndTimers(): void {
  if (storyProgressRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(storyProgressRafId);
    storyProgressRafId = null;
  }
  if (activeStoryVideoEl) {
    activeStoryVideoEl.pause();
    activeStoryVideoEl = null;
  }
  activeStoryFillEl = null;
  isStoryPaused = false;
  elapsedBeforePauseMs = 0;
  playStartedAt = 0;
  if (storyAudioPlayer) {
    storyAudioPlayer.pause();
    storyAudioPlayer.src = '';
    storyAudioPlayer = null;
  }
  toggleStoryReactionTray(false, false);
  appState.listeners.unregister('story:active-reactions');
  appState.listeners.unregister('story:active-views');
}

function updateStoryMuteButtonUI(_hasSound: boolean): void {
  const btn = document.getElementById('story-viewer-mute-btn');
  const icon = document.getElementById('story-viewer-mute-icon');
  if (!btn) return;
  btn.classList.remove('hidden');
  btn.setAttribute('aria-pressed', isStoryMuted ? 'true' : 'false');
  btn.setAttribute('aria-label', isStoryMuted ? 'Unmute story' : 'Mute story');
  btn.classList.toggle('opacity-80', isStoryMuted);
  if (icon) {
    icon.className = isStoryMuted ? 'fas fa-volume-mute' : 'fas fa-volume-up';
  }
}

export function toggleStoryMute(): void {
  triggerHaptic('selection');
  const domForcedMuted =
    !isStoryMuted &&
    Boolean((activeStoryVideoEl && activeStoryVideoEl.muted) || (storyAudioPlayer && storyAudioPlayer.muted));
  if (domForcedMuted) {
    isStoryMuted = false;
  } else {
    isStoryMuted = !isStoryMuted;
  }
  if (activeStoryVideoEl) {
    activeStoryVideoEl.muted = isStoryMuted;
    if (!isStoryMuted) {
      activeStoryVideoEl.volume = 1;
      void activeStoryVideoEl.play().catch(() => undefined);
    }
  }
  if (storyAudioPlayer) {
    storyAudioPlayer.muted = isStoryMuted;
    if (!isStoryMuted) {
      storyAudioPlayer.volume = 1;
      void storyAudioPlayer.play().catch(() => undefined);
    }
  }
  updateStoryMuteButtonUI(true);
}

function tickStoryProgress(): void {
  if (isStoryPaused) {
    storyProgressRafId = null;
    return;
  }

  let pct = 0;
  let completed = false;

  if (activeStoryVideoEl) {
    const curMs = activeStoryVideoEl.currentTime * 1000;
    const durMs = Math.max(1000, activeStoryDurationMs);
    pct = Math.min(100, Math.max(0, (curMs / durMs) * 100));
    if (activeStoryVideoEl.ended || (activeStoryVideoEl.currentTime > 0 && curMs >= durMs)) {
      completed = true;
    }
  } else {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsed = elapsedBeforePauseMs + Math.max(0, now - playStartedAt);
    pct = Math.min(100, Math.max(0, (elapsed / Math.max(1000, activeStoryDurationMs)) * 100));
    if (elapsed >= activeStoryDurationMs) {
      completed = true;
    }
  }

  if (activeStoryFillEl) {
    activeStoryFillEl.style.width = `${pct.toFixed(2)}%`;
  }

  if (completed) {
    storyProgressRafId = null;
    nextStorySlide();
    return;
  }

  if (typeof requestAnimationFrame === 'function') {
    storyProgressRafId = requestAnimationFrame(tickStoryProgress);
  }
}

function startStoryProgressClock(): void {
  if (storyProgressRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(storyProgressRafId);
    storyProgressRafId = null;
  }
  isStoryPaused = false;
  playStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (typeof requestAnimationFrame === 'function') {
    storyProgressRafId = requestAnimationFrame(tickStoryProgress);
  }
}

export function pauseStoryPlayback(): void {
  if (isStoryPaused) return;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (playStartedAt > 0 && !activeStoryVideoEl) {
    elapsedBeforePauseMs += Math.max(0, now - playStartedAt);
  }
  isStoryPaused = true;
  if (storyProgressRafId !== null && typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(storyProgressRafId);
    storyProgressRafId = null;
  }
  if (activeStoryVideoEl && !activeStoryVideoEl.paused) {
    activeStoryVideoEl.pause();
  }
  if (storyAudioPlayer && !storyAudioPlayer.paused) {
    storyAudioPlayer.pause();
  }
}

export function resumeStoryPlayback(): void {
  const modal = document.getElementById('modal-story-viewer');
  if (!modal || modal.classList.contains('hidden')) return;
  if (!isStoryPaused) return;
  isStoryPaused = false;
  playStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (activeStoryVideoEl) {
    void activeStoryVideoEl.play().catch(() => undefined);
  }
  if (storyAudioPlayer) {
    void storyAudioPlayer.play().catch(() => undefined);
  }
  if (typeof requestAnimationFrame === 'function' && storyProgressRafId === null) {
    storyProgressRafId = requestAnimationFrame(tickStoryProgress);
  }
}

export function pauseActiveStoryForBackground(): void {
  const modal = document.getElementById('modal-story-viewer');
  if (modal && !modal.classList.contains('hidden')) {
    pauseStoryPlayback();
    return;
  }
  if (storyAudioPlayer && !storyAudioPlayer.paused) {
    try {
      storyAudioPlayer.pause();
    } catch {
      // ignore
    }
  }
  if (activeStoryVideoEl && !activeStoryVideoEl.paused) {
    try {
      activeStoryVideoEl.pause();
    } catch {
      // ignore
    }
  }
}

function updateStoryLoveButtonUI(myReaction?: string): void {
  const btn = document.getElementById('story-love-btn');
  if (!btn) return;
  if (myReaction) {
    btn.innerHTML = `<span class="text-[22px] leading-none sy-story-love-pop">${escapeHtml(myReaction)}</span>`;
  } else {
    btn.innerHTML = `<i class="far fa-heart"></i>`;
  }
}

function spawnReactionBurst(emoji: string): void {
  const loveBtn = document.getElementById('story-love-btn');
  const layer = document.getElementById('story-reaction-burst-layer');
  spawnFloatingReactionBurst(loveBtn, emoji, layer);
}

export function toggleStoryReactionTray(force?: boolean, managePlayback = true): void {
  const tray = document.getElementById('story-reaction-tray');
  if (!tray) return;
  const shouldOpen = typeof force === 'boolean' ? force : tray.classList.contains('hidden');
  tray.classList.toggle('hidden', !shouldOpen);
  if (managePlayback) {
    if (shouldOpen) pauseStoryPlayback();
    else resumeStoryPlayback();
  }
}

export function playActiveStoryChainIndex(): void {
  const slideToken = ++storySlideToken;
  stopStoryMediaAndTimers();

  const chainUser = appState.allUsersStoriesChain[appState.currentUserChainIndex];
  if (!chainUser || appState.currentStorySubIndex >= chainUser.stories.length) {
    if (appState.currentUserChainIndex + 1 < appState.allUsersStoriesChain.length) {
      appState.currentUserChainIndex += 1;
      appState.currentStorySubIndex = 0;
      playActiveStoryChainIndex();
    } else {
      closeStoryView();
    }
    return;
  }

  const [storyId, story] = chainUser.stories[appState.currentStorySubIndex];
  appState.activeStoryUserId = chainUser.uid;
  appState.activeStoryId = storyId;

  // Preload next slide in background for instant swipe/advance
  const nextSameUser = chainUser.stories[appState.currentStorySubIndex + 1]?.[1];
  const nextChainFirst = appState.allUsersStoriesChain[appState.currentUserChainIndex + 1]?.stories[0]?.[1];
  preloadStoryAsset(nextSameUser || nextChainFirst);

  const progressWrap = document.getElementById('story-progress-container');
  const pfpEl = document.getElementById('story-viewer-pfp') as HTMLImageElement | null;
  const nameEl = document.getElementById('story-viewer-name');
  const timeEl = document.getElementById('story-viewer-time');
  const capEl = document.getElementById('story-viewer-caption');
  const mediaContainer = document.getElementById('story-media-render-container');
  const profileTrigger = document.getElementById('story-viewer-profile-trigger');
  const replyInput = document.getElementById('story-reply-input') as HTMLTextAreaElement | null;
  const replySendBtn = document.getElementById('story-reply-send-btn');
  const ownerBar = document.getElementById('story-owner-controls-bar');
  const composerRow = document.getElementById('story-viewer-composer-row');
  const viewsCountEl = document.getElementById('story-views-count');
  const likesCountEl = document.getElementById('story-like-count');
  const privateBox = document.getElementById('story-private-reactions-container');

  const myUid = appState.myData?.uid;
  const isOwner = Boolean(myUid && myUid === chainUser.uid);

  ownerBar?.classList.toggle('hidden', !isOwner);
  composerRow?.classList.toggle('hidden', isOwner);
  if (viewsCountEl) viewsCountEl.textContent = '0';
  if (likesCountEl) likesCountEl.textContent = '0';
  if (privateBox) {
    privateBox.innerHTML = '';
    privateBox.classList.add('hidden');
  }

  if (replyInput) {
    replyInput.value = '';
    autoGrowTextarea(replyInput, 88);
  }
  replySendBtn?.classList.add('hidden');
  updateStoryLoveButtonUI(undefined);

  if (progressWrap) {
    progressWrap.innerHTML = chainUser.stories
      .map((_, i) => {
        const width = i < appState.currentStorySubIndex ? '100%' : '0%';
        return `<div class="flex-1 h-[3px] rounded-full bg-white/30 overflow-hidden"><div id="story-progress-fill-${i}" class="h-full bg-white rounded-full" style="width:${width}"></div></div>`;
      })
      .join('');
    activeStoryFillEl = document.getElementById(`story-progress-fill-${appState.currentStorySubIndex}`);
  }

  if (pfpEl) {
    pfpEl.dataset.avatarName = chainUser.user.name;
    pfpEl.dataset.avatarFallbackApplied = '';
    pfpEl.src = sanitizeUrl(chainUser.user.pfp, buildAvatarFallback(chainUser.user.name));
  }
  if (nameEl) {
    nameEl.innerHTML = `<span class="truncate leading-tight">${escapeHtml(chainUser.user.name)}</span>${chainUser.user.isVerified ? getVerifiedBadgeMarkup(13, 'white') : ''}`;
    nameEl.classList.add('inline-flex', 'items-center', 'min-w-0', 'max-w-full');
  }
  if (timeEl) {
    const timeText = escapeHtml(getRelativeTimeString(story.time));
    timeEl.innerHTML = story.musicTitle
      ? `${timeText} • <i class="fas fa-music text-[9px] mr-1 opacity-85"></i>${escapeHtml(story.musicTitle)}`
      : timeText;
  }
  const captionText = story.textOverlay?.text ? '' : story.caption || '';
  const revealStoryCaption = () => {
    if (slideToken !== storySlideToken) return;
    if (capEl && captionText) {
      capEl.classList.remove('opacity-0');
    }
  };
  if (capEl) {
    capEl.textContent = captionText;
    if (captionText) {
      capEl.classList.add('opacity-0');
    } else {
      capEl.classList.remove('opacity-0');
    }
  }

  if (profileTrigger) {
    profileTrigger.onclick = () => {
      closeStoryView();
      storiesHooks.onOpenUserProfile?.(chainUser.uid);
    };
  }

  const safeMedia = sanitizeUrl(story.url);
  const safeMusic = sanitizeUrl(story.musicUrl);
  const effectCss = getStoryEffectFilterCss(story.effect);
  elapsedBeforePauseMs = 0;

  if (story.type === 'video') {
    activeStoryDurationMs = computeStoryDurationSec({
      type: 'video',
      savedDurationSec: story.durationSec,
    }) * 1000;
    updateStoryMuteButtonUI(true);

    if (mediaContainer) {
      mediaContainer.innerHTML = `
        <video src="${escapeHtml(safeMedia)}" autoplay playsinline webkit-playsinline preload="auto" class="relative z-10 w-full h-full object-cover" style="filter:${escapeHtml(effectCss)}"></video>
        <div id="story-video-spinner" class="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/25">
          <div class="w-9 h-9 rounded-full border-2 border-white/80 border-t-transparent animate-spin"></div>
        </div>`;
      const vid = mediaContainer.querySelector('video');
      const spinner = mediaContainer.querySelector<HTMLElement>('#story-video-spinner');
      const hideSpinner = () => {
        spinner?.classList.add('hidden');
        revealStoryCaption();
      };
      const showSpinner = () => spinner?.classList.remove('hidden');
      if (vid) {
        vid.volume = 1;
        vid.muted = isStoryMuted;
        activeStoryVideoEl = vid;
        vid.addEventListener('loadedmetadata', () => {
          if (Number.isFinite(vid.duration) && vid.duration > 0) {
            activeStoryDurationMs = computeStoryDurationSec({
              type: 'video',
              videoDurationSec: vid.duration,
              savedDurationSec: story.durationSec,
            }) * 1000;
          }
        });
        vid.addEventListener('canplay', hideSpinner);
        vid.addEventListener('waiting', showSpinner);
        vid.addEventListener('playing', () => {
          hideSpinner();
          if (activeStoryVideoEl === vid && !isStoryMuted && vid.muted === false) {
            vid.volume = 1;
          }
          if (storyProgressRafId === null && !isStoryPaused) {
            startStoryProgressClock();
          }
        });
        vid.addEventListener('error', () => {
          hideSpinner();
          if (slideToken !== storySlideToken) return;
          showToast('Story video failed to load — skipping.', 'warning');
          setTimeout(() => {
            if (slideToken === storySlideToken && !isStoryPaused) {
              nextStorySlide();
            }
          }, 1200);
        });
        vid.addEventListener('ended', () => nextStorySlide());
        const tryPlayVideoWithSound = () => {
          vid.volume = 1;
          vid.muted = isStoryMuted;
          void vid.play().then(() => {
            if (activeStoryVideoEl === vid) {
              updateStoryMuteButtonUI(true);
            }
          }).catch(() => {
            // Browser blocked unmuted autoplay; start muted right away and sync icon truthfully,
            // then unmute cleanly on the very next gesture inside the story viewer.
            vid.muted = true;
            const muteBtn = document.getElementById('story-mute-btn');
            const muteIcon = document.getElementById('story-mute-icon');
            if (muteBtn) muteBtn.setAttribute('aria-label', 'Tap to unmute story');
            if (muteIcon && !isStoryMuted) muteIcon.className = 'fas fa-volume-mute';
            void vid.play().catch(() => hideSpinner());
            if (!isStoryMuted) {
              const unmuteOnce = () => {
                if (activeStoryVideoEl === vid && !isStoryMuted) {
                  vid.muted = false;
                  vid.volume = 1;
                  void vid.play().catch(() => undefined);
                  updateStoryMuteButtonUI(true);
                }
              };
              document.addEventListener('pointerdown', unmuteOnce, { once: true, capture: true });
            }
          });
        };
        tryPlayVideoWithSound();
        startStoryProgressClock();
      }
    }
  } else {
    activeStoryDurationMs = computeStoryDurationSec({
      type: 'image',
      savedDurationSec: story.durationSec,
    }) * 1000;
    updateStoryMuteButtonUI(Boolean(safeMusic));

    if (mediaContainer) {
      mediaContainer.innerHTML = `<img src="${escapeHtml(safeMedia)}" alt="" decoding="async" class="relative z-10 w-full h-full object-cover" style="filter:${escapeHtml(effectCss)}">`;
      const img = mediaContainer.querySelector('img');
      if (img) {
        if (img.complete && img.naturalWidth > 0) {
          revealStoryCaption();
        } else {
          img.addEventListener('load', revealStoryCaption, { once: true });
          img.addEventListener('error', revealStoryCaption, { once: true });
        }
      } else {
        revealStoryCaption();
      }
    } else {
      revealStoryCaption();
    }

    if (safeMusic) {
      storyAudioPlayer = new Audio(safeMusic);
      storyAudioPlayer.preload = 'auto';
      storyAudioPlayer.volume = 1;
      storyAudioPlayer.loop = false;
      storyAudioPlayer.muted = isStoryMuted;
      storyAudioPlayer.addEventListener('loadedmetadata', () => {
        if (storyAudioPlayer && Number.isFinite(storyAudioPlayer.duration) && storyAudioPlayer.duration > 0) {
          activeStoryDurationMs = computeStoryDurationSec({
            type: 'image',
            audioDurationSec: storyAudioPlayer.duration,
          }) * 1000;
        }
      });
      void storyAudioPlayer.play().then(() => {
        if (storyAudioPlayer && !isStoryMuted) {
          storyAudioPlayer.muted = false;
          storyAudioPlayer.volume = 1;
          updateStoryMuteButtonUI(true);
        }
      }).catch(() => {
        const player = storyAudioPlayer;
        if (!player) return;
        const muteIcon = document.getElementById('story-mute-icon');
        if (muteIcon && !isStoryMuted) muteIcon.className = 'fas fa-volume-mute';
        const resumeAudio = () => {
          if (storyAudioPlayer === player && !isStoryMuted && !isStoryPaused) {
            player.muted = false;
            player.volume = 1;
            void player.play().then(() => updateStoryMuteButtonUI(true)).catch(() => undefined);
          }
        };
        document.addEventListener('pointerdown', resumeAudio, { once: true, capture: true });
      });
    }

    startStoryProgressClock();
  }

  // Preload next story slide in the background to eliminate first-frame stutter
  try {
    const nextEntry = chainUser.stories?.[appState.currentStorySubIndex + 1];
    const nextStory = nextEntry?.[1];
    const nextUrl = nextStory ? sanitizeUrl(nextStory.url) : '';
    if (nextUrl && nextStory?.type === 'image' && typeof Image !== 'undefined') {
      const preloadImg = new Image();
      preloadImg.src = nextUrl;
    }
  } catch {
    // ignore preload errors
  }

  renderStoryViewerOverlays(story);

  // Mark story viewed locally & in RTDB (for non-owners) and refresh story rings immediately
  if (myUid) {
    markStoryViewedByMe(myUid, chainUser.uid, storyId);
  }

  // Listen to live reactions & owner views with token protection (no async import race)
  if (rtdb) {
    const unsubRx = onValue(ref(rtdb, `stories/${chainUser.uid}/${storyId}/reactions`), (rxSnap) => {
      if (slideToken !== storySlideToken) return;
      const rx = (rxSnap.val() as Record<string, string>) || {};
      const values = Object.values(rx);
      if (likesCountEl) likesCountEl.textContent = String(values.length);

      const myReaction = myUid ? rx[myUid] : undefined;
      updateStoryLoveButtonUI(myReaction);

      if (isOwner && privateBox) {
        privateBox.classList.toggle('hidden', values.length === 0);
        const counts = STORY_REACTIONS.map((emoji) => [emoji, values.filter((v) => v === emoji).length] as const).filter(
          ([, c]) => c > 0,
        );
        privateBox.innerHTML = counts
          .map(([emoji, c]) => `<span>${escapeHtml(String(emoji))} ${Number(c) || 0}</span>`)
          .join('');
      }
    });
    appState.listeners.register('story:active-reactions', unsubRx);

    if (isOwner) {
      const unsubViews = onValue(ref(rtdb, `stories/${chainUser.uid}/${storyId}/views`), (vSnap) => {
        if (slideToken !== storySlideToken) return;
        const viewsObj = (vSnap.val() as Record<string, boolean>) || {};
        if (viewsCountEl) viewsCountEl.textContent = String(Object.keys(viewsObj).length);
      });
      appState.listeners.register('story:active-views', unsubViews);
    }
  }
}

export function switchStoryInsightsTab(tab: 'views' | 'reactions'): void {
  activeInsightsTab = tab;
  const viewsBtn = document.getElementById('story-insights-tab-views');
  const reactionsBtn = document.getElementById('story-insights-tab-reactions');
  if (viewsBtn) {
    viewsBtn.className = tab === 'views' ? 'py-2 rounded-lg bg-blue-600 text-white' : 'py-2 rounded-lg text-[var(--sy-text-secondary)]';
  }
  if (reactionsBtn) {
    reactionsBtn.className = tab === 'reactions' ? 'py-2 rounded-lg bg-blue-600 text-white' : 'py-2 rounded-lg text-[var(--sy-text-secondary)]';
  }
  void renderStoryInsightsList();
}

async function renderStoryInsightsList(): Promise<void> {
  const listEl = document.getElementById('story-insights-list');
  if (!listEl) return;

  const token = ++storyInsightsToken;
  listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-8">Loading...</p>`;

  if (activeInsightsTab === 'views') {
    if (cachedInsightsViewerIds.length === 0) {
      listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-8">No views yet.</p>`;
      return;
    }
    const profiles = await Promise.all(cachedInsightsViewerIds.map((uid) => getCachedUserProfile(uid)));
    if (token !== storyInsightsToken) return;
    listEl.innerHTML = cachedInsightsViewerIds
      .map((uid, idx) => {
        const user = profiles[idx];
        const name = (user?.name || '').trim();
        if (!name || ['syphra user', 'user', 'none', 'null', 'undefined'].includes(name.toLowerCase())) return '';
        const avatar = sanitizeUrl(user?.pfp, buildAvatarFallback(name));
        const uname = (user?.username || '').trim();
        return `
          <button type="button" onclick="closeBottomSheet('sheet-story-insights'); closeStoryView(); viewUserProfile('${escapeHtml(uid)}')" class="w-full p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] flex items-center justify-between gap-2 text-left">
            <div class="flex items-center gap-2.5 min-w-0">
              <img src="${escapeHtml(avatar)}" alt="" class="w-9 h-9 rounded-full object-cover">
              <div class="min-w-0">
                <p class="text-xs font-bold truncate">${escapeHtml(name)}</p>
                ${uname ? `<p class="text-[10px] text-[var(--sy-text-muted)] truncate">@${escapeHtml(uname)}</p>` : ''}
              </div>
            </div>
            <i class="far fa-eye text-xs text-sky-400"></i>
          </button>`;
      })
      .filter(Boolean)
      .join('');
    return;
  }

  if (cachedInsightsReactions.length === 0) {
    listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-8">No reactions yet.</p>`;
    return;
  }
  const profiles = await Promise.all(cachedInsightsReactions.map(([uid]) => getCachedUserProfile(uid)));
  if (token !== storyInsightsToken) return;
  listEl.innerHTML = cachedInsightsReactions
    .map(([uid, emoji], idx) => {
      const user = profiles[idx];
      const name = (user?.name || '').trim();
      if (!name || ['syphra user', 'user', 'none', 'null', 'undefined'].includes(name.toLowerCase())) return '';
      const avatar = sanitizeUrl(user?.pfp, buildAvatarFallback(name));
      const uname = (user?.username || '').trim();
      return `
        <button type="button" onclick="closeBottomSheet('sheet-story-insights'); closeStoryView(); viewUserProfile('${escapeHtml(uid)}')" class="w-full p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] flex items-center justify-between gap-2 text-left">
          <div class="flex items-center gap-2.5 min-w-0">
            <img src="${escapeHtml(avatar)}" alt="" class="w-9 h-9 rounded-full object-cover">
            <div class="min-w-0">
              <p class="text-xs font-bold truncate">${escapeHtml(name)}</p>
              ${uname ? `<p class="text-[10px] text-[var(--sy-text-muted)] truncate">@${escapeHtml(uname)}</p>` : ''}
            </div>
          </div>
          <span class="text-lg">${escapeHtml(emoji)}</span>
        </button>`;
    })
    .filter(Boolean)
    .join('');
}

export async function openStoryInsightsSheet(): Promise<void> {
  const myUid = appState.myData?.uid;
  const ownerUid = appState.activeStoryUserId;
  const storyId = appState.activeStoryId;
  if (!myUid || !ownerUid || !storyId || myUid !== ownerUid) return;

  const token = ++storyInsightsToken;
  pauseStoryPlayback();
  activeInsightsTab = 'views';

  const viewsBtn = document.getElementById('story-insights-tab-views');
  const reactionsBtn = document.getElementById('story-insights-tab-reactions');
  const listEl = document.getElementById('story-insights-list');
  if (viewsBtn) viewsBtn.textContent = 'Views (0)';
  if (reactionsBtn) reactionsBtn.textContent = 'Reactions (0)';
  if (listEl) listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-8">Loading...</p>`;

  registerSheetCloseHandler('sheet-story-insights', () => {
    storyInsightsToken += 1;
    resumeStoryPlayback();
  });
  openBottomSheet('sheet-story-insights');

  if (!rtdb) {
    cachedInsightsViewerIds = [];
    cachedInsightsReactions = [];
    switchStoryInsightsTab('views');
    return;
  }

  const [viewsSnap, reactionsSnap] = await Promise.all([
    get(ref(rtdb, `stories/${ownerUid}/${storyId}/views`)),
    get(ref(rtdb, `stories/${ownerUid}/${storyId}/reactions`)),
  ]);
  if (token !== storyInsightsToken) return;

  cachedInsightsViewerIds = viewsSnap.exists() ? Object.keys(viewsSnap.val() || {}) : [];
  cachedInsightsReactions = reactionsSnap.exists()
    ? Object.entries((reactionsSnap.val() as Record<string, string>) || {})
    : [];

  if (viewsBtn) viewsBtn.textContent = `Views (${cachedInsightsViewerIds.length})`;
  if (reactionsBtn) reactionsBtn.textContent = `Reactions (${cachedInsightsReactions.length})`;
  switchStoryInsightsTab('views');
}

function nextStorySlide(): void {
  const chainUser = appState.allUsersStoriesChain[appState.currentUserChainIndex];
  if (!chainUser) {
    closeStoryView();
    return;
  }
  if (appState.currentStorySubIndex + 1 < chainUser.stories.length) {
    appState.currentStorySubIndex += 1;
  } else {
    appState.currentUserChainIndex += 1;
    appState.currentStorySubIndex = 0;
  }
  playActiveStoryChainIndex();
}

function prevStorySlide(): void {
  if (appState.currentStorySubIndex > 0) {
    appState.currentStorySubIndex -= 1;
  } else if (appState.currentUserChainIndex > 0) {
    appState.currentUserChainIndex -= 1;
    const prevChain = appState.allUsersStoriesChain[appState.currentUserChainIndex];
    appState.currentStorySubIndex = Math.max(0, (prevChain?.stories.length || 1) - 1);
  }
  playActiveStoryChainIndex();
}

export function handleStoryTap(event: MouseEvent): void {
  if (suppressNextStoryTap) {
    suppressNextStoryTap = false;
    return;
  }
  const tray = document.getElementById('story-reaction-tray');
  if (tray && !tray.classList.contains('hidden')) {
    toggleStoryReactionTray(false);
    return;
  }
  const el = event.currentTarget as HTMLElement | null;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const x = event.clientX - rect.left;
  if (x < rect.width * 0.35) {
    triggerHaptic('selection');
    prevStorySlide();
  } else {
    triggerHaptic('selection');
    nextStorySlide();
  }
}

export function closeStoryView(): void {
  storySlideToken += 1;
  stopStoryMediaAndTimers();
  const modal = document.getElementById('modal-story-viewer');
  if (!modal) return;
  modal.classList.remove('tg-story-open');
  modal.classList.add('tg-story-close');
  setTimeout(() => {
    modal.classList.add('hidden');
    modal.classList.remove('tg-story-close');
  }, 260);
}

const lastStoryReactionMap = new Map<string, { emoji: string; at: number }>();

export async function reactToStory(emoji: string): Promise<void> {
  if (!requireOnline()) return;
  const myUid = appState.myData?.uid;
  const ownerUid = appState.activeStoryUserId;
  const storyId = appState.activeStoryId;
  if (!myUid || !ownerUid || !storyId) return;

  const reactionKey = `${ownerUid}:${storyId}`;
  const now = Date.now();
  const prev = lastStoryReactionMap.get(reactionKey);
  const isDuplicateSameEmoji = Boolean(prev && prev.emoji === emoji && now - prev.at < 15_000);
  const isRapidSameTap = Boolean(prev && prev.emoji === emoji && now - prev.at < 350);
  if (isRapidSameTap) return;

  triggerHaptic('light');
  toggleStoryReactionTray(false);

  if (!rtdb) {
    updateStoryLoveButtonUI(emoji);
    spawnReactionBurst(emoji);
    lastStoryReactionMap.set(reactionKey, { emoji, at: now });
    return;
  }

  try {
    const rxRef = ref(rtdb, `stories/${ownerUid}/${storyId}/reactions/${myUid}`);
    const existing = await get(rxRef);
    if (existing.exists() && existing.val() === emoji) {
      await remove(rxRef);
      lastStoryReactionMap.delete(reactionKey);
      updateStoryLoveButtonUI('');
      return;
    }

    updateStoryLoveButtonUI(emoji);
    spawnReactionBurst(emoji);
    lastStoryReactionMap.set(reactionKey, { emoji, at: now });
    await set(rxRef, emoji);
    if (ownerUid !== myUid && !isDuplicateSameEmoji) {
      void pushAppNotification({
        recipientUid: ownerUid,
        type: 'reaction',
        title: 'Story Reaction',
        body: `${appState.myData?.name || 'Someone'} reacted ${emoji} to your story.`,
        targetId: `story:${ownerUid}:${storyId}`,
      });
    }
  } catch (err) {
    console.warn('[RTDB denied] reactToStory:', err);
    lastStoryReactionMap.delete(reactionKey);
    showToast('Unable to react to this story right now.', 'error');
  }
}

export async function sendStoryPrivateReply(): Promise<void> {
  if (!requireOnline()) return;
  const myUser = appState.myData;
  const ownerUid = appState.activeStoryUserId;
  const storyId = appState.activeStoryId;
  const input = document.getElementById('story-reply-input') as HTMLTextAreaElement | null;
  const text = input?.value.trim() ?? '';
  if (!myUser || !ownerUid || !storyId || !text) return;

  if (ownerUid === myUser.uid) {
    showToast('You cannot privately reply to your own story.', 'info');
    return;
  }

  await runLockedAction(`story:reply:${storyId}`, async () => {
    const chainUser = appState.allUsersStoriesChain.find((c) => c.uid === ownerUid);
    const storyTuple = chainUser?.stories.find(([id]) => id === storyId);
    const story = storyTuple?.[1];
    const chatId = [myUser.uid, ownerUid].sort().join('_');
    const now = Date.now();

    try {
      await push(ref(rtdb, `chats/${chatId}/messages`), {
        sender: myUser.uid,
        text,
        mediaUrl: story?.url || null,
        mediaType: story?.type === 'video' ? 'video' : story?.url ? 'image' : null,
        replyTo: {
          key: storyId,
          senderUid: ownerUid,
          senderName: chainUser?.user.name || 'Story',
          text: story?.caption ? `Story: ${story.caption.slice(0, 60)}` : 'Replied to story',
        },
        time: now,
        status: 'sent',
      });

      await Promise.all([
        update(ref(rtdb, `user_chats/${myUser.uid}/${ownerUid}`), {
          name: chainUser?.user.name || '',
          pfp: sanitizeCacheableImageUrl(chainUser?.user.pfp, 65_000),
          lastMsg: `Replied to story: ${text}`,
          time: now,
        }),
        update(ref(rtdb, `user_chats/${ownerUid}/${myUser.uid}`), {
          name: myUser.name,
          pfp: sanitizeCacheableImageUrl(myUser.pfp, 65_000),
          lastMsg: `Replied to your story: ${text}`,
          time: now,
        }),
      ]);

      if (input) {
        input.value = '';
        autoGrowTextarea(input, 88);
        input.blur();
      }
      document.getElementById('story-reply-send-btn')?.classList.add('hidden');
      resumeStoryPlayback();
      void pushAppNotification({
        recipientUid: ownerUid,
        type: 'comment',
        title: 'Story Reply',
        body: `${myUser.name}: ${text.slice(0, 70)}`,
        targetId: `story:${ownerUid}:${storyId}`,
      });
      showToast('Reply sent privately', 'success');
    } catch {
      showToast('Failed to send reply.', 'error');
    }
  });
}

export async function openStoryShareSheet(): Promise<void> {
  const myUid = appState.myData?.uid;
  const ownerUid = appState.activeStoryUserId;
  const storyId = appState.activeStoryId;
  const listEl = document.getElementById('share-chats-list');
  if (!myUid || !ownerUid || !storyId || !listEl) return;

  const chainUser = appState.allUsersStoriesChain.find((c) => c.uid === ownerUid);
  const story = chainUser?.stories.find(([id]) => id === storyId)?.[1];
  if (!story) return;

  pauseStoryPlayback();

  const titleEl = document.getElementById('share-sheet-title');
  if (titleEl) titleEl.textContent = 'Share Story';

  const copyBtn = document.getElementById('btn-copy-share-link') as HTMLButtonElement | null;
  if (copyBtn) {
    copyBtn.onclick = async () => {
      const url = `${window.location.origin}/?story=${encodeURIComponent(`${ownerUid}_${storyId}`)}`;
      try {
        await navigator.clipboard.writeText(url);
        showToast('Story link copied!', 'success');
      } catch {
        showToast('Unable to copy link automatically.', 'info');
      }
    };
  }

  listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">Loading recent chats...</p>`;
  registerSheetCloseHandler('sheet-share-post', () => {
    resumeStoryPlayback();
  });
  openBottomSheet('sheet-share-post');

  try {
    const chats = await fetchResolvedShareChats(myUid, 25);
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
            <button type="button" data-story-share-target="${escapeHtml(chat.id)}" data-story-share-name="${escapeHtml(chat.name)}" data-story-share-pfp="${escapeHtml(chat.pfp)}" class="px-3.5 py-1.5 rounded-xl bg-blue-600 text-white text-[11px] font-bold">Send</button>
          </div>`,
      )
      .join('');

    listEl.querySelectorAll<HTMLButtonElement>('[data-story-share-target]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const targetId = btn.dataset.storyShareTarget;
        const targetName = btn.dataset.storyShareName || '';
        const targetPfp = btn.dataset.storySharePfp || '';
        if (!targetId || !appState.myData) return;

        await runLockedAction(`story:share:${targetId}`, async () => {
          const isGroup = targetId.startsWith('-');
          const msgPath = isGroup
            ? `group_messages/${targetId}`
            : `chats/${[myUid, targetId].sort().join('_')}/messages`;
          const summaryText = `Shared ${chainUser?.user.name || 'a'}'s story${story.caption ? `: ${story.caption.slice(0, 70)}` : ''}`;
          const now = Date.now();

          await push(ref(rtdb, msgPath), {
            sender: myUid,
            text: summaryText,
            mediaUrl: story.url || null,
            mediaType: story.type === 'video' ? 'video' : 'image',
            time: now,
            status: 'sent',
            forwarded: true,
          });

          await update(ref(rtdb, `user_chats/${myUid}/${targetId}`), {
            name: targetName,
            pfp: targetPfp,
            lastMsg: 'Shared a story',
            time: now,
          });
          if (!isGroup) {
            await update(ref(rtdb, `user_chats/${targetId}/${myUid}`), {
              name: appState.myData!.name,
              pfp: appState.myData!.pfp,
              lastMsg: 'Shared a story',
              time: now,
            });
          }
          showToast('Story shared!', 'success');
          closeBottomSheet('sheet-share-post');
        });
      });
    });
  } catch {
    listEl.innerHTML = `<p class="text-xs text-red-500 text-center py-4">Unable to load chats.</p>`;
  }
}

export function setupStoryViewerHandlers(): void {
  const replyInput = document.getElementById('story-reply-input') as HTMLTextAreaElement | null;
  const replySendBtn = document.getElementById('story-reply-send-btn');
  const mediaContainer = document.getElementById('story-media-render-container');

  attachAutoGrowTextarea('story-reply-input', 88);
  attachAutoGrowTextarea('captured-preview-caption', 96);

  replyInput?.addEventListener('focus', () => pauseStoryPlayback());
  replyInput?.addEventListener('blur', () => resumeStoryPlayback());
  replyInput?.addEventListener('input', () => {
    const hasText = Boolean(replyInput.value.trim());
    replySendBtn?.classList.toggle('hidden', !hasText);
  });

  let viewerSwipeStartY = 0;
  let viewerSwipeStartX = 0;
  let viewerSwipeTracking = false;
  mediaContainer?.addEventListener('pointerdown', (ev) => {
    holdStartedAt = Date.now();
    viewerSwipeStartY = ev.clientY;
    viewerSwipeStartX = ev.clientX;
    viewerSwipeTracking = true;
    pauseStoryPlayback();
  });
  mediaContainer?.addEventListener('pointerup', (ev) => {
    const dy = viewerSwipeTracking ? ev.clientY - viewerSwipeStartY : 0;
    const dx = viewerSwipeTracking ? Math.abs(ev.clientX - viewerSwipeStartX) : 0;
    viewerSwipeTracking = false;

    if (Math.abs(dy) >= 56 && Math.abs(dy) > dx * 1.2) {
      suppressNextStoryTap = true;
      holdStartedAt = 0;
      triggerHaptic('medium');
      if (dy > 0) {
        // Swipe down closes the story viewer
        closeStoryView();
        return;
      }
      // Swipe up opens activity sheet (owner) or focuses reply input (viewer)
      const isOwner = Boolean(appState.myData?.uid && appState.activeStoryUserId === appState.myData.uid);
      if (isOwner) {
        void openStoryInsightsSheet();
      } else {
        replyInput?.focus();
      }
      return;
    }

    if (holdStartedAt > 0 && Date.now() - holdStartedAt > 180) {
      suppressNextStoryTap = true;
    }
    holdStartedAt = 0;
    const tray = document.getElementById('story-reaction-tray');
    if (!tray || tray.classList.contains('hidden')) {
      resumeStoryPlayback();
    }
  });
  mediaContainer?.addEventListener('pointercancel', () => {
    viewerSwipeTracking = false;
    holdStartedAt = 0;
    resumeStoryPlayback();
  });

  // Story react button: single tap sends Love (❤️); long press opens multi-reaction tray
  const loveBtn = document.getElementById('story-love-btn');
  if (loveBtn && loveBtn.dataset.loveBound !== '1') {
    loveBtn.dataset.loveBound = '1';
    let loveHoldTimer: ReturnType<typeof setTimeout> | null = null;
    let loveLongPressTriggered = false;
    let lovePointerDownActive = false;
    let lastLovePointerHandledAt = 0;

    const clearLoveHoldTimer = (): void => {
      if (loveHoldTimer !== null) {
        clearTimeout(loveHoldTimer);
        loveHoldTimer = null;
      }
    };

    loveBtn.addEventListener('pointerdown', (ev) => {
      ev.stopPropagation();
      lovePointerDownActive = true;
      loveLongPressTriggered = false;
      clearLoveHoldTimer();
      loveHoldTimer = setTimeout(() => {
        loveHoldTimer = null;
        loveLongPressTriggered = true;
        triggerHaptic('selection');
        toggleStoryReactionTray(true);
      }, STORY_LOVE_LONG_PRESS_MS);
    });

    loveBtn.addEventListener('pointerup', (ev) => {
      ev.stopPropagation();
      clearLoveHoldTimer();
      if (!lovePointerDownActive) return;
      lovePointerDownActive = false;
      lastLovePointerHandledAt = Date.now();
      if (loveLongPressTriggered) {
        loveLongPressTriggered = false;
        return;
      }
      void reactToStory('❤️');
    });

    loveBtn.addEventListener('pointercancel', () => {
      clearLoveHoldTimer();
      lovePointerDownActive = false;
      loveLongPressTriggered = false;
    });

    loveBtn.addEventListener('pointerleave', () => {
      clearLoveHoldTimer();
      lovePointerDownActive = false;
      loveLongPressTriggered = false;
    });

    loveBtn.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      clearLoveHoldTimer();
      loveLongPressTriggered = true;
      lastLovePointerHandledAt = Date.now();
      toggleStoryReactionTray(true);
    });

    loveBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (Date.now() - lastLovePointerHandledAt < 800) {
        return;
      }
      void reactToStory('❤️');
    });
  }
}

function renderStoryViewerOverlays(story: StoryRecord): void {
  const host = document.getElementById('story-viewer-overlays');
  if (!host) return;

  const chunks: string[] = [];

  if (story.textOverlay && story.textOverlay.text.trim()) {
    const t = story.textOverlay;
    const x = clampStoryCoordinatePct(t.x);
    const y = clampStoryCoordinatePct(t.y);
    const size = Math.min(STORY_CAPTION_MAX_FONT_PX, Math.max(STORY_CAPTION_MIN_FONT_PX, Math.round(t.fontSize || STORY_CAPTION_DEFAULT_FONT_PX)));
    const bgStyle = t.hasBg
      ? t.color.toLowerCase() === '#ffffff'
        ? 'background-color:rgba(15,23,42,0.74);'
        : 'background-color:rgba(255,255,255,0.92);'
      : '';
    chunks.push(`
      <div
        class="sy-story-canvas-text ${t.hasBg ? 'has-bg' : ''} pointer-events-none"
        style="left:${x}%;top:${y}%;font-size:${size}px;font-family:${escapeHtml(t.fontFamily || "'Inter', sans-serif")};color:${escapeHtml(t.color || '#ffffff')};font-weight:700;${bgStyle}"
      >${escapeHtml(t.text)}</div>`);
  }

  if (Array.isArray(story.stickers)) {
    story.stickers.forEach((st) => {
      const x = clampStoryCoordinatePct(st.x);
      const y = clampStoryCoordinatePct(st.y);
      const sz = Math.min(STORY_STICKER_MAX_SIZE_PX, Math.max(STORY_STICKER_MIN_SIZE_PX, Math.round(st.size || STORY_STICKER_DEFAULT_SIZE_PX)));
      chunks.push(`
        <div class="sy-story-canvas-sticker pointer-events-none" style="left:${x}%;top:${y}%;font-size:${sz}px;">${escapeHtml(st.emoji)}</div>`);
    });
  }

  if (story.location) {
    chunks.push(`
      <div class="absolute bottom-24 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/20 text-white text-[11px] font-bold flex items-center gap-1.5 pointer-events-none shadow-lg max-w-[82%] truncate">
        <i class="fas fa-map-marker-alt text-rose-400 text-[10px]"></i>
        <span class="truncate">${escapeHtml(story.location)}</span>
      </div>`);
  }

  host.innerHTML = chunks.join('');
}

function revokePendingStoryObjectUrl(): void {
  if (pendingStoryObjectUrl) {
    try {
      URL.revokeObjectURL(pendingStoryObjectUrl);
    } catch {
      // ignore
    }
    pendingStoryObjectUrl = '';
  }
}

function resetStoryCreatorState(): void {
  pendingStoryFile = null;
  revokePendingStoryObjectUrl();
  pendingStoryMusicFile = null;
  pendingStoryAudioTitle = '';
  pendingStoryVideoDurationSec = null;
  pendingStoryAudioDurationSec = null;
  storyCreatorEffect = 'normal';
  storyCreatorLocation = '';
  storyCreatorTextOverlay = null;
  storyCreatorStickers = [];
  activeStoryToolSheet = null;
  selectedStickerId = null;
  draftTextFontId = STORY_FONT_CHOICES[0].id;
  draftTextColor = STORY_TEXT_COLORS[0];
  draftTextHasBg = true;

  const mediaHost = document.getElementById('story-canvas-media-host');
  if (mediaHost) {
    mediaHost.querySelectorAll('video').forEach((v) => v.pause());
    mediaHost.innerHTML = '';
  }
  const overlays = document.getElementById('story-canvas-overlays');
  if (overlays) overlays.innerHTML = '';
}

let storyCreatorViewportCleanup: (() => void) | null = null;

function bindStoryCreatorViewportSync(): void {
  storyCreatorViewportCleanup?.();
  const modal = document.getElementById('modal-story-creator');
  const textOverlay = document.getElementById('story-text-editor-overlay');
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (!modal || !vv) return;

  const sync = () => {
    if (modal.classList.contains('hidden')) return;
    const h = `${Math.round(vv.height)}px`;
    const t = `${Math.round(vv.offsetTop)}px`;
    modal.style.height = h;
    modal.style.top = t;
    modal.style.bottom = 'auto';
    if (textOverlay) {
      textOverlay.style.height = h;
      textOverlay.style.top = t;
      textOverlay.style.bottom = 'auto';
    }
  };

  vv.addEventListener('resize', sync);
  vv.addEventListener('scroll', sync);
  sync();

  storyCreatorViewportCleanup = () => {
    vv.removeEventListener('resize', sync);
    vv.removeEventListener('scroll', sync);
    modal.style.height = '';
    modal.style.top = '';
    modal.style.bottom = '';
    if (textOverlay) {
      textOverlay.style.height = '';
      textOverlay.style.top = '';
      textOverlay.style.bottom = '';
    }
  };
}

export async function startStoryUploadFlow(): Promise<void> {
  const check = await isFeatureAllowed('story');
  if (!check.allowed) {
    showToast(check.msg || 'Story sharing is disabled right now.', 'warning');
    return;
  }

  resetStoryCreatorState();
  const modal = document.getElementById('modal-story-creator');
  const stepPicker = document.getElementById('story-creator-step-picker');
  const stepCanvas = document.getElementById('story-creator-step-canvas');
  const textOverlay = document.getElementById('story-text-editor-overlay');
  const toolDrawer = document.getElementById('story-creator-tool-drawer');

  stepPicker?.classList.remove('hidden');
  stepCanvas?.classList.add('hidden');
  textOverlay?.classList.add('hidden');
  toolDrawer?.classList.add('hidden');
  modal?.classList.remove('hidden');
  document.body.classList.add('overflow-hidden');
  bindStoryCreatorViewportSync();
}

export function closeStoryCreator(): void {
  resetStoryCreatorState();
  storyCreatorViewportCleanup?.();
  storyCreatorViewportCleanup = null;
  document.getElementById('story-text-editor-overlay')?.classList.add('hidden');
  document.getElementById('story-creator-tool-drawer')?.classList.add('hidden');
  document.getElementById('modal-story-creator')?.classList.add('hidden');
  if (!appState.isDrawerOpen && !document.querySelector('[data-bottom-sheet]:not(.hidden)')) {
    document.body.classList.remove('overflow-hidden');
  }
}

export function resetStoryMediaPicker(): void {
  const mediaHost = document.getElementById('story-canvas-media-host');
  if (mediaHost) {
    mediaHost.querySelectorAll('video').forEach((v) => v.pause());
  }
  document.getElementById('story-text-editor-overlay')?.classList.add('hidden');
  document.getElementById('story-creator-tool-drawer')?.classList.add('hidden');
  document.getElementById('story-creator-step-canvas')?.classList.add('hidden');
  document.getElementById('story-creator-step-picker')?.classList.remove('hidden');
}

export function triggerStoryCreatorPicker(kind: 'image' | 'video' | 'all' = 'all'): void {
  const input = document.getElementById('story-file-input') as HTMLInputElement | null;
  if (!input) return;
  input.accept = kind === 'image' ? 'image/*' : kind === 'video' ? 'video/*' : 'image/*,video/*';
  openSafeFilePicker(input);
}

function applyStoryCanvasMediaFilter(): void {
  const filterCss = getStoryEffectFilterCss(storyCreatorEffect);
  const mediaHost = document.getElementById('story-canvas-media-host');
  mediaHost?.querySelectorAll<HTMLElement>('img, video').forEach((el) => {
    el.style.filter = filterCss;
  });
}

function renderStoryCanvasStatusBar(): void {
  const bar = document.getElementById('story-creator-active-tags');
  if (bar) {
    const badges: string[] = [];
    if (pendingStoryAudioTitle) {
      badges.push(
        `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/12 text-white text-[10px] font-bold truncate max-w-[160px]"><i class="fas fa-music text-sky-400"></i><span class="truncate">${escapeHtml(pendingStoryAudioTitle)}</span></span>`,
      );
    }
    if (storyCreatorEffect !== 'normal') {
      const eff = STORY_EFFECT_OPTIONS.find((e) => e.id === storyCreatorEffect);
      if (eff) {
        badges.push(
          `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/12 text-white text-[10px] font-bold"><i class="fas fa-wand-magic-sparkles text-amber-300"></i><span>${escapeHtml(eff.label)}</span></span>`,
        );
      }
    }
    bar.innerHTML = badges.join('');
    bar.classList.toggle('hidden', badges.length === 0);
  }

  document.getElementById('story-tool-text-btn')?.classList.toggle('is-tool-active', Boolean(storyCreatorTextOverlay?.text));
  document.getElementById('story-tool-audio-btn')?.classList.toggle('is-tool-active', Boolean(pendingStoryAudioTitle));
  document.getElementById('story-tool-effects-btn')?.classList.toggle('is-tool-active', storyCreatorEffect !== 'normal');
  document.getElementById('story-tool-stickers-btn')?.classList.toggle('is-tool-active', storyCreatorStickers.length > 0);
  document.getElementById('story-tool-location-btn')?.classList.toggle('is-tool-active', Boolean(storyCreatorLocation));
}

export function renderStoryCanvasOverlays(): void {
  const host = document.getElementById('story-canvas-overlays');
  if (!host) return;

  const chunks: string[] = [];

  if (storyCreatorTextOverlay && storyCreatorTextOverlay.text.trim()) {
    const t = storyCreatorTextOverlay;
    const x = clampStoryCoordinatePct(t.x);
    const y = clampStoryCoordinatePct(t.y);
    const size = Math.min(STORY_CAPTION_MAX_FONT_PX, Math.max(STORY_CAPTION_MIN_FONT_PX, Math.round(t.fontSize)));
    const bgStyle = t.hasBg
      ? t.color.toLowerCase() === '#ffffff'
        ? 'background-color:rgba(15,23,42,0.74);'
        : 'background-color:rgba(255,255,255,0.92);'
      : '';
    chunks.push(`
      <div
        id="story-canvas-caption-el"
        class="sy-story-canvas-text ${t.hasBg ? 'has-bg' : ''} z-20"
        style="left:${x}%;top:${y}%;font-size:${size}px;font-family:${escapeHtml(t.fontFamily)};color:${escapeHtml(t.color)};font-weight:700;${bgStyle}"
      >${escapeHtml(t.text)}</div>`);
  }

  storyCreatorStickers.forEach((st) => {
    const x = clampStoryCoordinatePct(st.x);
    const y = clampStoryCoordinatePct(st.y);
    const sz = Math.min(STORY_STICKER_MAX_SIZE_PX, Math.max(STORY_STICKER_MIN_SIZE_PX, Math.round(st.size)));
    const isSelected = selectedStickerId === st.id;
    chunks.push(`
      <div
        data-story-sticker-id="${escapeHtml(st.id)}"
        class="sy-story-canvas-sticker z-20 ${isSelected ? 'ring-2 ring-white/80 rounded-xl p-0.5' : ''}"
        style="left:${x}%;top:${y}%;font-size:${sz}px;"
      >
        <span>${escapeHtml(st.emoji)}</span>
        ${
          isSelected
            ? `<button type="button" data-remove-sticker="${escapeHtml(st.id)}" aria-label="Remove sticker" class="absolute -top-2.5 -right-2.5 w-5 h-5 rounded-full bg-red-600 text-white text-[10px] flex items-center justify-center shadow"><i class="fas fa-times"></i></button>`
            : ''
        }
      </div>`);
  });

  if (storyCreatorLocation) {
    chunks.push(`
      <button
        id="story-canvas-location-el"
        type="button"
        onclick="openStoryCreatorToolSheet('location')"
        class="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/25 text-white text-[11px] font-bold flex items-center gap-1.5 shadow-lg max-w-[82%] truncate"
      >
        <i class="fas fa-map-marker-alt text-rose-400 text-[10px]"></i>
        <span class="truncate">${escapeHtml(storyCreatorLocation)}</span>
      </button>`);
  }

  host.innerHTML = chunks.join('');

  host.querySelectorAll<HTMLButtonElement>('[data-remove-sticker]').forEach((btn) => {
    btn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const id = btn.dataset.removeSticker;
      storyCreatorStickers = storyCreatorStickers.filter((s) => s.id !== id);
      selectedStickerId = null;
      renderStoryCanvasOverlays();
    });
  });

  renderStoryCanvasStatusBar();
}

function renderTextEditorControls(): void {
  const input = document.getElementById('story-text-editor-input') as HTMLTextAreaElement | null;
  const bgBtn = document.getElementById('story-text-bg-btn');
  const fontChoice = STORY_FONT_CHOICES.find((f) => f.id === draftTextFontId) || STORY_FONT_CHOICES[0];

  if (input) {
    input.style.fontFamily = fontChoice.fontFamily;
    input.style.color = draftTextColor;
    if (draftTextHasBg) {
      input.style.backgroundColor = draftTextColor.toLowerCase() === '#ffffff' ? 'rgba(15, 23, 42, 0.78)' : 'rgba(255, 255, 255, 0.94)';
      input.style.padding = '8px 16px';
      input.style.borderRadius = '14px';
    } else {
      input.style.backgroundColor = 'transparent';
      input.style.padding = '4px 8px';
      input.style.borderRadius = '0px';
    }
  }

  if (bgBtn) {
    bgBtn.classList.toggle('bg-white', draftTextHasBg);
    bgBtn.classList.toggle('text-zinc-950', draftTextHasBg);
    bgBtn.classList.toggle('bg-white/15', !draftTextHasBg);
    bgBtn.classList.toggle('text-white', !draftTextHasBg);
  }

  const swatchesHost = document.getElementById('story-text-color-swatches');
  if (swatchesHost) {
    swatchesHost.innerHTML = STORY_TEXT_COLORS.map((hex) => {
      const active = draftTextColor.toLowerCase() === hex.toLowerCase();
      return `<button type="button" onclick="selectStoryTextColor('${hex}')" aria-label="Text color ${hex}" class="w-6 h-6 rounded-full shrink-0 border-2 ${
        active ? 'border-blue-400 scale-110' : 'border-white/70'
      } transition" style="background:${hex}"></button>`;
    }).join('');
  }

  const fontPicker = document.getElementById('story-font-picker');
  if (fontPicker) {
    fontPicker.innerHTML = STORY_FONT_CHOICES.map((f) => {
      const active = f.id === draftTextFontId;
      return `
        <button
          type="button"
          data-story-font-id="${escapeHtml(f.id)}"
          onclick="selectStoryTextFont('${escapeHtml(f.id)}')"
          class="shrink-0 px-3 py-1.5 rounded-full text-xs font-bold border transition ${
            active ? 'bg-white text-zinc-950 border-white' : 'bg-black/45 text-white border-white/25 hover:bg-white/15'
          }"
          style="font-family:${escapeHtml(f.fontFamily)}"
        >${escapeHtml(f.label)}</button>`;
    }).join('');
  }
}

export function openStoryTextEditor(): void {
  activeStoryToolSheet = null;
  document.getElementById('story-creator-tool-drawer')?.classList.add('hidden');

  const overlay = document.getElementById('story-text-editor-overlay');
  const input = document.getElementById('story-text-editor-input') as HTMLTextAreaElement | null;
  if (!overlay || !input) return;

  if (storyCreatorTextOverlay) {
    input.value = storyCreatorTextOverlay.text;
    const matchFont = STORY_FONT_CHOICES.find((f) => f.fontFamily === storyCreatorTextOverlay?.fontFamily);
    draftTextFontId = matchFont?.id || STORY_FONT_CHOICES[0].id;
    draftTextColor = storyCreatorTextOverlay.color || STORY_TEXT_COLORS[0];
    draftTextHasBg = storyCreatorTextOverlay.hasBg;
  } else {
    input.value = '';
    draftTextFontId = STORY_FONT_CHOICES[0].id;
    draftTextColor = STORY_TEXT_COLORS[0];
    draftTextHasBg = true;
  }

  renderTextEditorControls();
  overlay.classList.remove('hidden');
  bindStoryCreatorViewportSync();
  setTimeout(() => input.focus(), 20);
}

export function toggleStoryTextBg(): void {
  draftTextHasBg = !draftTextHasBg;
  renderTextEditorControls();
}

export function selectStoryTextColor(hex: string): void {
  draftTextColor = hex;
  renderTextEditorControls();
}

export function selectStoryTextFont(fontId: string): void {
  draftTextFontId = fontId;
  renderTextEditorControls();
}

export function saveStoryTextEditor(): void {
  const input = document.getElementById('story-text-editor-input') as HTMLTextAreaElement | null;
  const rawText = input?.value.trim() ?? '';
  const fontChoice = STORY_FONT_CHOICES.find((f) => f.id === draftTextFontId) || STORY_FONT_CHOICES[0];

  if (!rawText) {
    storyCreatorTextOverlay = null;
  } else {
    storyCreatorTextOverlay = {
      text: rawText.slice(0, 220),
      x: storyCreatorTextOverlay?.x ?? 50,
      y: storyCreatorTextOverlay?.y ?? 48,
      fontSize: storyCreatorTextOverlay?.fontSize ?? STORY_CAPTION_DEFAULT_FONT_PX,
      fontFamily: fontChoice.fontFamily,
      color: draftTextColor,
      hasBg: draftTextHasBg,
    };
  }

  document.getElementById('story-text-editor-overlay')?.classList.add('hidden');
  renderStoryCanvasOverlays();
}

function renderStoryToolDrawer(): void {
  const drawer = document.getElementById('story-creator-tool-drawer');
  if (!drawer) return;
  if (!activeStoryToolSheet) {
    drawer.innerHTML = '';
    drawer.classList.add('hidden');
    return;
  }
  drawer.classList.remove('hidden');

  if (activeStoryToolSheet === 'effects') {
    drawer.innerHTML = `
      <div class="space-y-2.5">
        <div class="flex items-center justify-between">
          <span class="text-xs font-extrabold uppercase tracking-wider text-white/80">Effects</span>
          <button type="button" onclick="openStoryCreatorToolSheet('effects')" class="text-xs font-bold text-blue-400">Done</button>
        </div>
        <div class="flex items-center gap-2.5 overflow-x-auto hide-scrollbar pb-1">
          ${STORY_EFFECT_OPTIONS.map((eff) => {
            const active = storyCreatorEffect === eff.id;
            return `
              <button type="button" onclick="selectStoryEffect('${eff.id}')" class="shrink-0 flex flex-col items-center gap-1.5">
                <span class="w-12 h-12 rounded-2xl border-2 ${active ? 'border-blue-500 scale-105' : 'border-white/25'} flex items-center justify-center transition" style="background:${eff.swatchBg}">
                  <i class="${escapeHtml(eff.icon)} text-white text-sm drop-shadow"></i>
                </span>
                <span class="text-[10px] font-bold ${active ? 'text-blue-400' : 'text-white/80'}">${escapeHtml(eff.label)}</span>
              </button>`;
          }).join('')}
        </div>
      </div>`;
    return;
  }

  if (activeStoryToolSheet === 'audio') {
    const isVideo = Boolean(pendingStoryFile?.type.startsWith('video/'));
    drawer.innerHTML = `
      <div class="space-y-2.5">
        <div class="flex items-center justify-between">
          <span class="text-xs font-extrabold uppercase tracking-wider text-white/80">Story Audio</span>
          <div class="flex items-center gap-3">
            ${pendingStoryAudioTitle ? '<button type="button" onclick="clearPendingStoryMusic()" class="text-xs font-bold text-rose-400">Remove</button>' : ''}
            <button type="button" onclick="openStoryCreatorToolSheet('audio')" class="text-xs font-bold text-blue-400">Done</button>
          </div>
        </div>
        ${
          isVideo
            ? '<p class="text-[11px] text-white/70 font-medium">Video stories keep their original video audio.</p>'
            : `
          <div class="flex items-center gap-2 overflow-x-auto hide-scrollbar pb-1">
            ${STORY_AUDIO_PRESETS.map((track) => {
              const active = pendingStoryAudioTitle === track.title && !pendingStoryMusicFile;
              return `
                <button type="button" onclick="selectStoryPresetAudio('${escapeHtml(track.id)}')" class="shrink-0 px-3 py-2 rounded-xl border text-left transition ${
                  active ? 'border-blue-500 bg-blue-600/25 text-white' : 'border-white/15 bg-white/5 text-white/80'
                }">
                  <p class="text-[11px] font-extrabold truncate"><i class="fas fa-music mr-1 text-sky-400"></i>${escapeHtml(track.title)}</p>
                  <p class="text-[9px] text-white/60">${escapeHtml(track.artist)}</p>
                </button>`;
            }).join('')}
          </div>
          <button type="button" onclick="document.getElementById('story-music-input')?.click()" class="w-full py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold border border-white/15 transition">
            <i class="fas fa-folder-open mr-1.5"></i>Choose Audio File from Device
          </button>`
        }
      </div>`;
    return;
  }

  if (activeStoryToolSheet === 'stickers') {
    drawer.innerHTML = `
      <div class="space-y-2.5">
        <div class="flex items-center justify-between">
          <span class="text-xs font-extrabold uppercase tracking-wider text-white/80">Stickers</span>
          <button type="button" onclick="openStoryCreatorToolSheet('stickers')" class="text-xs font-bold text-blue-400">Close</button>
        </div>
        <div class="grid grid-cols-5 gap-2">
          ${STORY_STICKER_CHOICES.map(
            (em) => `<button type="button" onclick="addStorySticker('${em}')" class="h-11 rounded-xl bg-white/10 hover:bg-white/20 text-2xl flex items-center justify-center active:scale-110 transition">${em}</button>`,
          ).join('')}
        </div>
      </div>`;
    return;
  }

  if (activeStoryToolSheet === 'location') {
    drawer.innerHTML = `
      <div class="space-y-2.5">
        <div class="flex items-center justify-between">
          <span class="text-xs font-extrabold uppercase tracking-wider text-white/80">Location Tag</span>
          <div class="flex items-center gap-3">
            ${storyCreatorLocation ? '<button type="button" onclick="clearStoryLocationTag()" class="text-xs font-bold text-rose-400">Clear</button>' : ''}
            <button type="button" onclick="openStoryCreatorToolSheet('location')" class="text-xs font-bold text-blue-400">Close</button>
          </div>
        </div>
        <div class="flex gap-2">
          <input id="story-location-input" type="text" value="${escapeHtml(storyCreatorLocation)}" placeholder="Add location..." class="flex-1 px-3 py-2 rounded-xl bg-white/10 border border-white/20 text-xs text-white placeholder-white/50 outline-none focus:border-blue-400">
          <button type="button" id="btn-apply-story-location" class="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold">Add</button>
        </div>
        <div class="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
          ${POPULAR_LOCATIONS.map(
            (loc) => `<button type="button" onclick="selectStoryLocationTag('${escapeHtml(loc)}')" class="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white text-[10px] font-bold transition">${escapeHtml(loc)}</button>`,
          ).join('')}
        </div>
      </div>`;
    const locIn = document.getElementById('story-location-input') as HTMLInputElement | null;
    document.getElementById('btn-apply-story-location')?.addEventListener('click', () => {
      const val = locIn?.value.trim() || '';
      if (val) selectStoryLocationTag(val);
    });
  }
}

export function openStoryCreatorToolSheet(tool: 'audio' | 'effects' | 'stickers' | 'location'): void {
  activeStoryToolSheet = activeStoryToolSheet === tool ? null : tool;
  renderStoryToolDrawer();
}

export function selectStoryEffect(effectId: StoryEffectId): void {
  storyCreatorEffect = effectId;
  applyStoryCanvasMediaFilter();
  renderStoryCanvasStatusBar();
  renderStoryToolDrawer();
}

export function selectStoryPresetAudio(presetId: string): void {
  const track = STORY_AUDIO_PRESETS.find((t) => t.id === presetId);
  if (!track) return;
  pendingStoryMusicFile = null;
  pendingStoryAudioTitle = `${track.title} — ${track.artist}`;
  pendingStoryAudioDurationSec = track.durationSec;
  activeStoryToolSheet = null;
  renderStoryToolDrawer();
  renderStoryCanvasStatusBar();
}

export function addStorySticker(emoji: string): void {
  const id = `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const offset = (storyCreatorStickers.length % 4) * 5;
  storyCreatorStickers.push({
    id,
    emoji,
    x: clampStoryCoordinatePct(50 + (storyCreatorStickers.length % 2 === 0 ? offset : -offset)),
    y: clampStoryCoordinatePct(34 + offset),
    size: STORY_STICKER_DEFAULT_SIZE_PX,
  });
  selectedStickerId = id;
  activeStoryToolSheet = null;
  renderStoryToolDrawer();
  renderStoryCanvasOverlays();
}

export function selectStoryLocationTag(loc: string): void {
  storyCreatorLocation = loc.trim().slice(0, 70);
  activeStoryToolSheet = null;
  renderStoryToolDrawer();
  renderStoryCanvasOverlays();
}

export function clearStoryLocationTag(): void {
  storyCreatorLocation = '';
  activeStoryToolSheet = null;
  renderStoryToolDrawer();
  renderStoryCanvasOverlays();
}

function setupStoryCanvasGestures(): void {
  if (storyGesturesBound) return;
  const stage = document.getElementById('story-creator-canvas-stage');
  if (!stage) return;
  storyGesturesBound = true;

  const activePointers = new Map<number, { x: number; y: number }>();
  let dragTarget: { kind: 'text' } | { kind: 'sticker'; id: string } | null = null;
  let dragStartClientX = 0;
  let dragStartClientY = 0;
  let dragOriginPctX = 50;
  let dragOriginPctY = 50;
  let didDragMove = false;

  let pinchStartDistance = 0;
  let pinchStartSize = STORY_CAPTION_DEFAULT_FONT_PX;
  let pinchTarget: { kind: 'text' } | { kind: 'sticker'; id: string } | null = null;

  const getPinchDistance = (): number => {
    const pts = Array.from(activePointers.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  };

  stage.addEventListener('pointerdown', (ev) => {
    const target = ev.target as HTMLElement | null;
    if (target?.closest('[data-remove-sticker]') || target?.closest('#story-canvas-location-el')) return;

    activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    try {
      stage.setPointerCapture(ev.pointerId);
    } catch {
      // ignore
    }

    const captionEl = target?.closest('#story-canvas-caption-el');
    const stickerEl = target?.closest<HTMLElement>('[data-story-sticker-id]');

    if (activePointers.size === 2) {
      dragTarget = null;
      pinchStartDistance = getPinchDistance();
      if (stickerEl && stickerEl.dataset.storyStickerId) {
        const stk = storyCreatorStickers.find((s) => s.id === stickerEl.dataset.storyStickerId);
        if (stk) {
          pinchTarget = { kind: 'sticker', id: stk.id };
          pinchStartSize = stk.size;
          return;
        }
      }
      if (storyCreatorTextOverlay) {
        pinchTarget = { kind: 'text' };
        pinchStartSize = storyCreatorTextOverlay.fontSize;
      }
      return;
    }

    if (activePointers.size === 1) {
      didDragMove = false;
      dragStartClientX = ev.clientX;
      dragStartClientY = ev.clientY;
      if (captionEl && storyCreatorTextOverlay) {
        selectedStickerId = null;
        dragTarget = { kind: 'text' };
        dragOriginPctX = storyCreatorTextOverlay.x;
        dragOriginPctY = storyCreatorTextOverlay.y;
      } else if (stickerEl && stickerEl.dataset.storyStickerId) {
        const stk = storyCreatorStickers.find((s) => s.id === stickerEl.dataset.storyStickerId);
        if (stk) {
          selectedStickerId = stk.id;
          dragTarget = { kind: 'sticker', id: stk.id };
          dragOriginPctX = stk.x;
          dragOriginPctY = stk.y;
          renderStoryCanvasOverlays();
        }
      } else if (selectedStickerId) {
        selectedStickerId = null;
        renderStoryCanvasOverlays();
      }
    }
  });

  stage.addEventListener('pointermove', (ev) => {
    if (!activePointers.has(ev.pointerId)) return;
    activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

    if (activePointers.size >= 2 && pinchTarget && pinchStartDistance > 4) {
      const dist = getPinchDistance();
      if (pinchTarget.kind === 'text' && storyCreatorTextOverlay) {
        const nextSize = computeNextPinchFontSize(
          pinchStartSize,
          pinchStartDistance,
          dist,
          STORY_CAPTION_MIN_FONT_PX,
          STORY_CAPTION_MAX_FONT_PX,
        );
        storyCreatorTextOverlay.fontSize = nextSize;
        const captionDom = document.getElementById('story-canvas-caption-el');
        if (captionDom) captionDom.style.fontSize = `${nextSize}px`;
      } else if (pinchTarget.kind === 'sticker') {
        const targetId = pinchTarget.id;
        const stk = storyCreatorStickers.find((s) => s.id === targetId);
        if (stk) {
          const nextSize = computeNextPinchFontSize(
            pinchStartSize,
            pinchStartDistance,
            dist,
            STORY_STICKER_MIN_SIZE_PX,
            STORY_STICKER_MAX_SIZE_PX,
          );
          stk.size = nextSize;
          const stkDom = stage.querySelector<HTMLElement>(`[data-story-sticker-id="${stk.id}"]`);
          if (stkDom) stkDom.style.fontSize = `${nextSize}px`;
        }
      }
      return;
    }

    if (activePointers.size === 1 && dragTarget) {
      const dx = ev.clientX - dragStartClientX;
      const dy = ev.clientY - dragStartClientY;
      if (Math.hypot(dx, dy) > 4) didDragMove = true;

      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const nextX = clampStoryCoordinatePct(dragOriginPctX + (dx / rect.width) * 100);
      const nextY = clampStoryCoordinatePct(dragOriginPctY + (dy / rect.height) * 100);

      if (dragTarget.kind === 'text' && storyCreatorTextOverlay) {
        storyCreatorTextOverlay.x = nextX;
        storyCreatorTextOverlay.y = nextY;
        const captionDom = document.getElementById('story-canvas-caption-el');
        if (captionDom) {
          captionDom.style.left = `${nextX}%`;
          captionDom.style.top = `${nextY}%`;
        }
      } else if (dragTarget.kind === 'sticker') {
        const targetId = dragTarget.id;
        const stk = storyCreatorStickers.find((s) => s.id === targetId);
        if (stk) {
          stk.x = nextX;
          stk.y = nextY;
          const stkDom = stage.querySelector<HTMLElement>(`[data-story-sticker-id="${targetId}"]`);
          if (stkDom) {
            stkDom.style.left = `${nextX}%`;
            stkDom.style.top = `${nextY}%`;
          }
        }
      }
    }
  });

  const handlePointerRelease = (ev: PointerEvent) => {
    const wasTextTap = !didDragMove && dragTarget?.kind === 'text' && activePointers.size === 1;
    activePointers.delete(ev.pointerId);
    if (activePointers.size < 2) {
      pinchTarget = null;
      pinchStartDistance = 0;
    }
    if (activePointers.size === 0) {
      dragTarget = null;
      if (wasTextTap) {
        openStoryTextEditor();
      }
    }
  };

  stage.addEventListener('pointerup', handlePointerRelease);
  stage.addEventListener('pointercancel', handlePointerRelease);

  stage.addEventListener(
    'wheel',
    (ev) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest('#story-canvas-caption-el') && storyCreatorTextOverlay) {
        ev.preventDefault();
        const delta = ev.deltaY < 0 ? 2 : -2;
        const nextSize = Math.min(
          STORY_CAPTION_MAX_FONT_PX,
          Math.max(STORY_CAPTION_MIN_FONT_PX, Math.round(storyCreatorTextOverlay.fontSize + delta)),
        );
        storyCreatorTextOverlay.fontSize = nextSize;
        const captionDom = document.getElementById('story-canvas-caption-el');
        if (captionDom) captionDom.style.fontSize = `${nextSize}px`;
      }
    },
    { passive: false },
  );
}

function updateStoryDurationBadge(): void {
  const badge = document.getElementById('story-duration-badge');
  const clearMusicBtn = document.getElementById('btn-clear-story-music');
  if (badge) {
    badge.classList.add('hidden');
    badge.textContent = '';
  }
  const isVideo = Boolean(pendingStoryFile?.type.startsWith('video/'));
  clearMusicBtn?.classList.toggle('hidden', isVideo || !pendingStoryMusicFile);
}

export function clearPendingStoryMusic(): void {
  pendingStoryMusicFile = null;
  pendingStoryAudioTitle = '';
  pendingStoryAudioDurationSec = null;
  const musicInput = document.getElementById('story-music-input') as HTMLInputElement | null;
  if (musicInput) musicInput.value = '';
  const status = document.getElementById('story-music-status');
  if (status) status.textContent = 'No Music Selected';
  updateStoryDurationBadge();
  renderStoryToolDrawer();
  renderStoryCanvasStatusBar();
}

export function setupStoryFileHandlers(): void {
  const storyInput = document.getElementById('story-file-input') as HTMLInputElement | null;
  const musicInput = document.getElementById('story-music-input') as HTMLInputElement | null;
  const textEditorInput = document.getElementById('story-text-editor-input') as HTMLTextAreaElement | null;

  textEditorInput?.addEventListener('input', () => {
    autoGrowTextarea(textEditorInput, 180);
  });

  storyInput?.addEventListener('change', async (ev) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    storyInput.value = '';
    if (!file) return;

    const isVideo = file.type.startsWith('video/');
    pendingStoryVideoDurationSec = null;

    if (isVideo) {
      const videoDur = await readMediaDurationSec(file, 'video');
      if (!isStoryVideoDurationValid(videoDur)) {
        showToast(
          `Video is ${Math.ceil(videoDur || MAX_STORY_VIDEO_SEC + 1)}s — it will be auto-cut to ${MAX_STORY_VIDEO_SEC}s on upload.`,
          'info',
        );
        pendingStoryVideoDurationSec = MAX_STORY_VIDEO_SEC;
      } else {
        pendingStoryVideoDurationSec = videoDur;
      }
      pendingStoryMusicFile = null;
      pendingStoryAudioTitle = '';
      pendingStoryAudioDurationSec = null;
    }

    pendingStoryFile = file;
    revokePendingStoryObjectUrl();
    pendingStoryObjectUrl = URL.createObjectURL(file);

    const mediaHost = document.getElementById('story-canvas-media-host');
    if (mediaHost) {
      mediaHost.innerHTML = isVideo
        ? `<video src="${escapeHtml(pendingStoryObjectUrl)}" autoplay loop playsinline class="w-full h-full object-cover"></video>`
        : `<img src="${escapeHtml(pendingStoryObjectUrl)}" alt="" class="w-full h-full object-cover">`;
      applyStoryCanvasMediaFilter();
    }

    document.getElementById('story-creator-step-picker')?.classList.add('hidden');
    document.getElementById('story-creator-step-canvas')?.classList.remove('hidden');
    document.getElementById('modal-story-creator')?.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
    bindStoryCreatorViewportSync();

    setupStoryCanvasGestures();
    renderStoryCanvasOverlays();
  });

  musicInput?.addEventListener('change', async (ev) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    musicInput.value = '';
    if (!file) return;
    pendingStoryMusicFile = file;
    pendingStoryAudioTitle = file.name.replace(/\.[^/.]+$/, '').slice(0, 48) || 'Custom Audio';
    pendingStoryAudioDurationSec = await readMediaDurationSec(file, 'audio');
    const status = document.getElementById('story-music-status');
    if (status) {
      status.textContent = file.name;
    }
    updateStoryDurationBadge();
    activeStoryToolSheet = null;
    renderStoryToolDrawer();
    renderStoryCanvasStatusBar();
  });
}

export async function shareStoryFromCreator(): Promise<void> {
  const uid = appState.myData?.uid;
  if (!uid || !pendingStoryFile) {
    showToast('Please select a photo or video first.', 'warning');
    return;
  }
  if (!requireOnline()) return;

  const isVideo = pendingStoryFile.type.startsWith('video/');
  const effectiveStoryVideoDur =
    isVideo && !isStoryVideoDurationValid(pendingStoryVideoDurationSec)
      ? MAX_STORY_VIDEO_SEC
      : pendingStoryVideoDurationSec;

  const fileToUpload = pendingStoryFile;
  const musicToUpload = pendingStoryMusicFile;
  const kind = isVideo ? 'video' : 'image';
  const durationSec = computeStoryDurationSec({
    type: kind,
    videoDurationSec: effectiveStoryVideoDur,
    audioDurationSec: pendingStoryAudioDurationSec,
  });
  const snapEffect = storyCreatorEffect;
  const snapLocation = storyCreatorLocation;
  const snapTextOverlay = storyCreatorTextOverlay ? { ...storyCreatorTextOverlay } : null;
  const snapStickers = storyCreatorStickers.map((s) => ({ ...s }));
  const snapMusicTitle = pendingStoryAudioTitle;
  const caption = snapTextOverlay?.text || '';

  // Close story creator immediately and show clear lifecycle toast
  closeStoryCreator();
  showToast('Posting Story...', 'loading', { durationMs: 30_000 });

  void runLockedAction('story:publish', async () => {
    const moderationFramesPromise = extractModerationFrames(fileToUpload, kind);
    const shareBtn = document.getElementById('story-creator-share-btn') as HTMLButtonElement | null;
    if (shareBtn) {
      shareBtn.disabled = true;
      shareBtn.textContent = 'Sharing...';
    }

    try {
      const mediaRes = await uploadMediaFile(fileToUpload, kind, {
        folder: 'syphra/stories',
        ...(isVideo ? { maxDurationSec: MAX_STORY_VIDEO_SEC } : {}),
      });

      let musicUrl = '';
      if (musicToUpload && !isVideo) {
        const audioRes = await uploadMediaFile(musicToUpload, 'audio', {
          folder: 'syphra/stories',
          resourceType: 'video',
        });
        musicUrl = audioRes.url;
      }

      const storyRef = push(ref(rtdb, `stories/${uid}`));
      const payload: Record<string, unknown> = {
        url: mediaRes.url,
        type: kind,
        musicUrl,
        caption,
        effect: snapEffect,
        durationSec: Number(durationSec.toFixed(2)),
        time: Date.now(),
      };
      if (snapMusicTitle) payload.musicTitle = snapMusicTitle;
      if (snapLocation) payload.location = snapLocation;
      if (snapTextOverlay) payload.textOverlay = snapTextOverlay;
      if (snapStickers.length > 0) payload.stickers = snapStickers;

      await set(storyRef, payload);

      const publishedStoryId = storyRef.key || uid;
      const moderationFrames = await moderationFramesPromise.catch(() => []);
      void scheduleThreePassSafetyCheck({
        kind: 'story',
        uid,
        itemId: publishedStoryId,
        mediaType: kind,
        mediaUrl: mediaRes.url,
        caption,
        sampledFrames: moderationFrames,
        onFlagged: async () => {
          invalidateStoriesCache();
          await loadStoriesBar(true);
        },
      });

      invalidateStoriesCache();
      showToast('Story posted!', 'success');
      void pushAppNotification({
        recipientUid: uid,
        type: 'system',
        title: 'Story Published',
        body: caption ? caption.slice(0, 75) : 'Your 24-hour story is now live.',
        targetId: `story:${uid}:${publishedStoryId}`,
      });
      await loadStoriesBar(true);
    } catch (err) {
      showToast(formatFriendlyError(err, 'Story upload failed. Please try again.'), 'error');
    } finally {
      if (shareBtn) {
        shareBtn.disabled = false;
        shareBtn.textContent = 'Share Story';
      }
    }
  });
}
