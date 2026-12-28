import { get, onValue, ref, set } from 'firebase/database';
import { appState } from '../app/state';
import { shouldAutoPreloadMedia } from '../utils/preferences';
import { triggerHaptic } from '../utils/haptics';
import { buildShareUrl } from '../utils/shareLinks';
import { closeBottomSheet, openBottomSheet } from '../components/bottomSheet';
import { showToast } from '../components/toast';
import { rtdb } from '../firebase/client';
import { switchTab } from '../navigation/navigation';
import { isPostSavedInAnyCollection, openSaveToCollectionSheet } from '../posts/collections';
import {
  canAutoplayInContext,
  fetchReelsFast,
  getCachedFeedReels,
  getCachedUserProfile,
  openPostDetail,
  openPostReportSheet,
  openSharePostSheet,
  pauseAllFeedVideos,
  recordPostView,
  toggleArchivePostRecord,
  toggleFeedFollowAuthor,
  togglePostReaction,
  type EnrichedFeedPost,
} from '../posts/posts';
import { sanitizeCacheableImageUrl } from '../utils/appCache';
import { rankFeedItemsWithAI, recordFeedInteraction } from '../utils/ranking';
import {
  buildAvatarFallback,
  escapeHtml,
  getVerifiedBadgeMarkup,
  sanitizeUrl,
} from '../utils/sanitize';

export const INITIAL_REELS_COUNT = 4;
export const REELS_PREFETCH_BATCH = 4;
export const REELS_LOOKAHEAD_WINDOW = 1;
export const REEL_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '🔥', '🥰'] as const;

const HOME_REELS_SHELF_HIDDEN_KEY = 'syphra_home_reels_shelf_hidden';
const REELS_AUTOSCROLL_KEY = 'syphra_reels_autoscroll';
const REELS_NOT_INTERESTED_KEY = 'syphra_reels_not_interested';
const REELS_SNAPSHOT_STORAGE_KEY = 'syphra_reels_cache_v2';
const REELS_SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60_000;

export type ReelQualityMode = 'auto' | 'hd' | 'data-saver';
export type ReelAudioLanguage = 'original' | 'bn' | 'en';

let reelsObserver: IntersectionObserver | null = null;
let reelsQueue: EnrichedFeedPost[] = [];
let renderedReelsCount = 0;
let activeScrollCleanup: (() => void) | null = null;
let reelsPreloadedOnce = false;
let shelfOutsideClickBound = false;

// Audio is ALWAYS ON (unmuted) — no mute/unmute button in Reels UI.
let autoScrollToNextReel = readBoolPref(REELS_AUTOSCROLL_KEY, false);
let reelPlaybackSpeed = 1;
let reelQuality: ReelQualityMode = 'auto';
let reelCaptionsEnabled = true;
let reelClearMode = false;
let reelAudioLanguage: ReelAudioLanguage = 'original';
let pendingTargetReelKey: string | null = null;
let activeReelIndex = 0;
let activeOptionsTarget: { postId: string; authorUid: string } | null = null;

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function writeBoolPref(key: string, value: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value ? 'true' : 'false');
    }
  } catch {
    // ignore storage errors
  }
}

function readNotInterestedIds(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(REELS_NOT_INTERESTED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function addNotInterestedId(postId: string): void {
  const next = readNotInterestedIds();
  next.add(postId);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(REELS_NOT_INTERESTED_KEY, JSON.stringify(Array.from(next).slice(-200)));
    }
  } catch {
    // ignore storage errors
  }
}

export function isHomeReelsShelfHidden(): boolean {
  return readBoolPref(HOME_REELS_SHELF_HIDDEN_KEY, false);
}

export function closeHomeReelsShelfMenu(): void {
  document.getElementById('home-reels-shelf-menu')?.classList.add('hidden');
}

function ensureShelfOutsideClickBound(): void {
  if (shelfOutsideClickBound) return;
  shelfOutsideClickBound = true;
  document.addEventListener('click', (ev) => {
    const target = ev.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('#home-reels-shelf-menu') || target.closest('#home-reels-shelf-menu-btn')) {
      return;
    }
    closeHomeReelsShelfMenu();
    if (!target.closest('[data-reel-like-wrap]')) {
      closeAllReelReactionTrays();
    }
  });
}

export function toggleHomeReelsShelfMenu(event?: Event): void {
  event?.stopPropagation();
  ensureShelfOutsideClickBound();
  const menu = document.getElementById('home-reels-shelf-menu');
  if (!menu) return;
  menu.classList.toggle('hidden');
}

export function hideHomeReelsShelf(): void {
  writeBoolPref(HOME_REELS_SHELF_HIDDEN_KEY, true);
  closeHomeReelsShelfMenu();
  const shelf = document.getElementById('home-reels-shelf');
  if (shelf) shelf.remove();
  showToast('Reels shelf hidden', 'info');
}

export function closeAllReelReactionTrays(): void {
  document.querySelectorAll<HTMLElement>('[data-reel-reaction-tray]').forEach((el) => el.classList.add('hidden'));
}

export function deriveVideoThumbnailUrl(videoUrl: string): string {
  const safe = sanitizeUrl(videoUrl);
  if (!safe) return '';
  // Automatically ask Cloudinary for a tiny cached JPG poster frame so Home shelf never spawns <video> decoders
  if (safe.includes('res.cloudinary.com') && safe.includes('/video/upload/')) {
    const transformed = safe.replace('/video/upload/', '/video/upload/so_0.1,f_jpg,q_auto,w_320/');
    return transformed.replace(/\.(mp4|mov|webm|m4v|mkv|avi)(\?.*)?$/i, '.jpg$2');
  }
  return '';
}

function isPlaceholderAuthorName(name: string | undefined): boolean {
  const cleaned = String(name || '').trim().toLowerCase();
  if (!cleaned) return true;
  if (['syphra user', 'syphra chat', 'user', 'none', 'null', 'undefined', 'loading', 'loading...'].includes(cleaned)) {
    return true;
  }
  return /^@/.test(cleaned);
}

function applyResolvedAuthorToReelDom(uid: string, name: string, username: string, pfp: string, isVerified: boolean): void {
  if (isPlaceholderAuthorName(name)) return;
  const safeName = name.trim();
  const safeUsername = (username || '').trim();
  const safeAvatar = sanitizeUrl(pfp, buildAvatarFallback(safeName));
  const badgeHtml = isVerified ? getVerifiedBadgeMarkup(14, 'white') : '';

  reelsQueue.forEach((r) => {
    if (r.authorUid === uid) {
      r.author = { ...r.author, name: safeName, username: safeUsername, pfp: pfp || r.author.pfp, isVerified };
    }
  });

  document.querySelectorAll<HTMLElement>(`[data-reel-author-name]`).forEach((el) => {
    if (el.dataset.reelAuthorName === uid) {
      el.innerHTML = `<span class="truncate leading-tight">${escapeHtml(safeName)}</span>${badgeHtml}`;
    }
  });
  document.querySelectorAll<HTMLElement>(`[data-reel-author-audio]`).forEach((el) => {
    if (el.dataset.reelAuthorAudio === uid && el.dataset.audioIsOriginal === 'true') {
      const span = el.querySelector('span');
      if (span) span.textContent = `Original audio · ${safeName}`;
    }
  });
  document.querySelectorAll<HTMLImageElement>(`img[data-reel-author-pfp]`).forEach((img) => {
    if (img.dataset.reelAuthorPfp === uid) {
      img.src = safeAvatar;
    }
  });
}

function hydrateReelAuthorsInBackground(reels: EnrichedFeedPost[], myUid: string): void {
  const uidsToFetch = Array.from(
    new Set(
      reels
        .filter((r) => isPlaceholderAuthorName(r.author?.name) || !r.author?.username)
        .map((r) => r.authorUid)
        .filter(Boolean),
    ),
  );
  if (uidsToFetch.length === 0) return;

  void Promise.all(
    uidsToFetch.map(async (uid) => {
      const profile = await getCachedUserProfile(uid);
      if (profile && !isPlaceholderAuthorName(profile.name)) {
        applyResolvedAuthorToReelDom(uid, profile.name, profile.username, profile.pfp, Boolean(profile.isVerified));
      }
    }),
  ).then(() => {
    if (myUid && reelsQueue.length > 0) {
      writeReelsSnapshot(myUid, reelsQueue);
    }
  });
}

export function buildHomeReelsShelfElement(reels: EnrichedFeedPost[]): HTMLElement | null {
  if (isHomeReelsShelfHidden()) return null;
  const blockedIds = readNotInterestedIds();
  const seenIds = new Set<string>();
  const validReels = reels.filter((r) => {
    if (!((r.isReel || r.type === 'reel') && r.archived !== true && sanitizeUrl(r.url) && !blockedIds.has(r.postId))) {
      return false;
    }
    if (seenIds.has(r.postId)) return false;
    seenIds.add(r.postId);
    return true;
  });
  if (validReels.length === 0) return null;

  ensureShelfOutsideClickBound();

  // Rotate starting position each render so users always see a fresh batch of up to 7 unique reels
  const HOME_SHELF_LIMIT = 7;
  let shelfPool = validReels;
  if (validReels.length > 1) {
    let cursor = 0;
    try {
      const saved = Number(sessionStorage.getItem('syphra_home_reel_cursor_v1') || '0');
      cursor = Number.isFinite(saved) && saved >= 0 ? Math.floor(saved) : 0;
      sessionStorage.setItem('syphra_home_reel_cursor_v1', String((cursor + 1) % validReels.length));
    } catch {
      cursor = Math.floor(Math.random() * validReels.length);
    }
    const start = cursor % validReels.length;
    shelfPool = [...validReels.slice(start), ...validReels.slice(0, start)];
  }

  const shelf = document.createElement('section');
  shelf.id = 'home-reels-shelf';
  shelf.className = 'sy-home-reels-shelf py-3 border-y border-[var(--sy-border)] bg-[var(--sy-bg)] space-y-2.5';

  const cardsHtml = shelfPool
    .slice(0, HOME_SHELF_LIMIT)
    .map((reel) => {
      const safePoster = sanitizeUrl(reel.thumbnail) || deriveVideoThumbnailUrl(reel.url || '');
      const safeAvatar = sanitizeUrl(reel.author.pfp, buildAvatarFallback(reel.author.name));
      const shortCaption = reel.caption ? reel.caption.trim() : '';
      // Never spin up <video> decoders inside the Home feed shelf — always render fast lazy <img> or lightweight poster surface
      const mediaHtml = safePoster
        ? `<img src="${escapeHtml(safePoster)}" alt="" loading="lazy" decoding="async" class="w-full h-full object-cover">`
        : `<div class="w-full h-full bg-gradient-to-br from-slate-800 via-zinc-900 to-slate-950 flex items-center justify-center"><i class="fas fa-clapperboard text-2xl text-white/30"></i></div>`;

      return `
        <button
          type="button"
          data-home-reel-card="${escapeHtml(reel.postId)}"
          onclick="openReelFromHomeShelf('${escapeHtml(reel.postId)}','${escapeHtml(reel.authorUid)}')"
          class="sy-home-reel-card relative w-[142px] h-[228px] shrink-0 rounded-2xl overflow-hidden bg-zinc-900 border border-[var(--sy-border)] text-left focus:outline-none active:scale-[0.98]"
        >
          ${mediaHtml}
          <div class="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/90 via-black/45 to-transparent pointer-events-none"></div>
          <div class="absolute inset-x-0 bottom-0 p-2.5 space-y-1 pointer-events-none">
            <div class="flex items-center gap-1.5 min-w-0">
              <img src="${escapeHtml(safeAvatar)}" data-reel-author-pfp="${escapeHtml(reel.authorUid)}" alt="" loading="lazy" decoding="async" class="w-6 h-6 rounded-full object-cover border border-white/75 shrink-0">
              <span data-reel-author-name="${escapeHtml(reel.authorUid)}" class="sy-reel-text-shadow text-[11px] font-bold text-white inline-flex items-center min-w-0 max-w-full"><span class="truncate leading-tight">${escapeHtml(reel.author.name)}</span>${reel.author.isVerified ? getVerifiedBadgeMarkup(12, 'white') : ''}</span>
            </div>
            ${
              shortCaption
                ? `<p class="sy-reel-text-shadow text-[10px] leading-snug text-zinc-200 line-clamp-2">${escapeHtml(shortCaption)}</p>`
                : ''
            }
          </div>
        </button>`;
    })
    .join('');

  hydrateReelAuthorsInBackground(validReels, appState.myData?.uid || '');

  shelf.innerHTML = `
    <div id="home-reels-shelf-header" class="flex items-center justify-between px-3.5 relative">
      <div class="flex items-center gap-2 text-[var(--sy-text)]">
        <i class="fas fa-clapperboard text-[15px] text-blue-500"></i>
        <span class="text-[15px] font-black tracking-tight">Reels</span>
      </div>

      <div class="flex items-center gap-1 relative">
        <button
          id="home-reels-shelf-menu-btn"
          type="button"
          onclick="toggleHomeReelsShelfMenu(event)"
          aria-label="Reels shelf options"
          class="w-8 h-8 rounded-full hover:bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] flex items-center justify-center transition active:scale-90"
        >
          <i class="fas fa-ellipsis-h text-sm"></i>
        </button>
        <button
          id="home-reels-shelf-close-btn"
          type="button"
          onclick="hideHomeReelsShelf()"
          aria-label="Close Reels shelf"
          class="w-8 h-8 rounded-full hover:bg-[var(--sy-surface-muted)] text-[var(--sy-text-secondary)] flex items-center justify-center transition active:scale-90"
        >
          <i class="fas fa-times text-sm"></i>
        </button>
        <div
          id="home-reels-shelf-menu"
          class="hidden absolute right-0 top-9 z-30 min-w-[140px] rounded-2xl bg-[var(--sy-surface)] border border-[var(--sy-border)] shadow-xl overflow-hidden py-1"
        >
          <button
            type="button"
            onclick="hideHomeReelsShelf()"
            class="w-full px-3.5 py-2.5 text-left text-xs font-bold text-[var(--sy-text)] hover:bg-[var(--sy-surface-muted)] flex items-center gap-2.5 transition"
          >
            <i class="fas fa-eye-slash text-[var(--sy-text-secondary)]"></i>
            <span>Hide</span>
          </button>
        </div>
      </div>
    </div>

    <div class="sy-home-reels-shelf-scroll flex items-stretch gap-2.5 overflow-x-auto hide-scrollbar px-3.5 pb-1">
      ${cardsHtml}
    </div>
  `;

  return shelf;
}

function readReelsSnapshot(myUid: string): EnrichedFeedPost[] | null {
  try {
    if (typeof localStorage === 'undefined' || !myUid) return null;
    const raw = localStorage.getItem(REELS_SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { uid?: string; savedAt?: number; items?: EnrichedFeedPost[] };
    if (parsed.uid !== myUid || !Array.isArray(parsed.items) || parsed.items.length === 0) return null;
    if (Date.now() - Number(parsed.savedAt || 0) > REELS_SNAPSHOT_MAX_AGE_MS) return null;
    return parsed.items;
  } catch {
    return null;
  }
}

function writeReelsSnapshot(myUid: string, items: EnrichedFeedPost[]): void {
  try {
    if (typeof localStorage === 'undefined' || !myUid) return;
    // Never poison cache with placeholder 'Syphra User' entries
    const realItems = items.filter((item) => !isPlaceholderAuthorName(item.author?.name));
    if (realItems.length === 0) return;
    const slim = realItems.slice(0, 4).map((item) => ({
      ...item,
      author: {
        uid: item.author.uid,
        name: item.author.name,
        username: item.author.username,
        phone: '',
        email: '',
        bio: '',
        pfp: sanitizeCacheableImageUrl(item.author.pfp),
        joined: item.author.joined,
        isVerified: item.author.isVerified,
      },
    }));
    localStorage.setItem(
      REELS_SNAPSHOT_STORAGE_KEY,
      JSON.stringify({ uid: myUid, savedAt: Date.now(), items: slim }),
    );
  } catch {
    // ignore storage quota errors
  }
}

function formatCompactReelViews(count: number): string {
  const safe = Math.max(0, Math.floor(count || 0));
  if (safe >= 1_000_000) return `${(safe / 1_000_000).toFixed(safe >= 10_000_000 ? 0 : 1)}M`;
  if (safe >= 1_000) return `${(safe / 1_000).toFixed(safe >= 10_000 ? 0 : 1)}K`;
  return String(safe);
}

function tryPlayReelVideo(vid: HTMLVideoElement): void {
  if (vid.dataset.userPaused === 'true') return;
  if (!canAutoplayInContext('reels')) {
    vid.pause();
    return;
  }
  vid.muted = false;
  vid.playbackRate = reelPlaybackSpeed;
  vid.loop = !autoScrollToNextReel;
  void vid.play().catch(() => {
    if (!canAutoplayInContext('reels')) {
      vid.pause();
      return;
    }
    // Fallback to muted playback if browser blocks unmuted autoplay before gesture
    vid.muted = true;
    void vid.play().catch(() => undefined);
    const unlockSound = () => {
      if (!canAutoplayInContext('reels')) return;
      vid.muted = false;
      vid.volume = 1;
    };
    document.addEventListener('pointerdown', unlockSound, { once: true, capture: true });
  });
}

export function resumeActiveReelIfVisible(): void {
  if (!canAutoplayInContext('reels')) return;
  const container = document.getElementById('reels-feed-container');
  const activeVideo =
    container?.querySelector<HTMLVideoElement>(`article[data-reel-index="${activeReelIndex}"] video.sy-reel-video`) ||
    container?.querySelector<HTMLVideoElement>('video.sy-reel-video');
  if (!activeVideo || activeVideo.dataset.userPaused === 'true') return;
  tryPlayReelVideo(activeVideo);
}

export function pauseAllReelsVideos(): void {
  document.querySelectorAll<HTMLVideoElement>('#reels-feed-container video.sy-reel-video').forEach((vid) => {
    try {
      vid.pause();
    } catch {
      // ignore
    }
  });
}

function syncReelOptionsUi(): void {
  const speedVal = document.getElementById('reel-opt-speed-val');
  if (speedVal) speedVal.textContent = `${reelPlaybackSpeed}x`;
  document.querySelectorAll<HTMLButtonElement>('[data-reel-speed]').forEach((btn) => {
    const active = Number(btn.dataset.reelSpeed) === reelPlaybackSpeed;
    btn.classList.toggle('bg-blue-600', active);
    btn.classList.toggle('text-white', active);
    btn.classList.toggle('bg-white/[0.07]', !active);
    btn.classList.toggle('text-zinc-200', !active);
  });

  const qualityLabelMap: Record<ReelQualityMode, string> = {
    auto: 'Auto',
    hd: 'HD',
    'data-saver': 'Data Saver',
  };
  const qualityVal = document.getElementById('reel-opt-quality-val');
  if (qualityVal) qualityVal.textContent = qualityLabelMap[reelQuality];
  document.querySelectorAll<HTMLButtonElement>('[data-reel-quality]').forEach((btn) => {
    const active = btn.dataset.reelQuality === reelQuality;
    btn.classList.toggle('bg-blue-600', active);
    btn.classList.toggle('text-white', active);
    btn.classList.toggle('bg-white/[0.07]', !active);
    btn.classList.toggle('text-zinc-200', !active);
  });

  const captionsVal = document.getElementById('reel-opt-captions-val');
  if (captionsVal) captionsVal.textContent = reelCaptionsEnabled ? 'On' : 'Off';

  const clearVal = document.getElementById('reel-opt-clearmode-val');
  if (clearVal) clearVal.textContent = reelClearMode ? 'On' : 'Off';

  const langLabelMap: Record<ReelAudioLanguage, string> = {
    original: 'Original',
    bn: 'Bengali',
    en: 'English',
  };
  const audioVal = document.getElementById('reel-opt-audio-val');
  if (audioVal) audioVal.textContent = langLabelMap[reelAudioLanguage];
  document.querySelectorAll<HTMLButtonElement>('[data-reel-lang]').forEach((btn) => {
    const active = btn.dataset.reelLang === reelAudioLanguage;
    btn.classList.toggle('bg-blue-600', active);
    btn.classList.toggle('text-white', active);
    btn.classList.toggle('bg-white/[0.07]', !active);
    btn.classList.toggle('text-zinc-200', !active);
  });

  const autoSwitch = document.getElementById('reel-opt-autoscroll-toggle');
  const autoTrack = document.getElementById('reel-opt-autoscroll-track');
  const autoThumb = document.getElementById('reel-opt-autoscroll-thumb');
  if (autoSwitch) autoSwitch.setAttribute('aria-checked', autoScrollToNextReel ? 'true' : 'false');
  if (autoTrack) {
    autoTrack.classList.toggle('bg-blue-600', autoScrollToNextReel);
    autoTrack.classList.toggle('bg-zinc-600', !autoScrollToNextReel);
  }
  if (autoThumb) {
    autoThumb.classList.toggle('translate-x-5', autoScrollToNextReel);
    autoThumb.classList.toggle('translate-x-0', !autoScrollToNextReel);
  }

  const feedContainer = document.getElementById('reels-feed-container');
  if (feedContainer) {
    feedContainer.classList.toggle('is-clear-mode', reelClearMode);
    feedContainer.classList.toggle('is-captions-hidden', !reelCaptionsEnabled);
  }
  const clearExit = document.getElementById('reels-clear-mode-exit');
  if (clearExit) clearExit.classList.toggle('hidden', !reelClearMode);

  if (activeOptionsTarget) {
    const saved = isPostSavedInAnyCollection(activeOptionsTarget.postId);
    const saveIcon = document.getElementById('reel-opt-save-icon');
    const saveTitle = document.getElementById('reel-opt-save-title');
    const saveSub = document.getElementById('reel-opt-save-sub');
    if (saveIcon) {
      saveIcon.innerHTML = saved
        ? '<i class="fas fa-bookmark text-blue-400"></i>'
        : '<i class="fas fa-bookmark text-white/90"></i>';
    }
    if (saveTitle) saveTitle.textContent = saved ? 'Saved' : 'Save reel';
    if (saveSub) {
      saveSub.textContent = saved ? 'Manage collections for this reel.' : 'Add this to your saved reels.';
    }

    const reel = reelsQueue.find(
      (r) => r.postId === activeOptionsTarget?.postId && r.authorUid === activeOptionsTarget?.authorUid,
    );
    const audioTrackEl = document.getElementById('reel-opt-audio-track-label');
    if (audioTrackEl) {
      const trackName = reel?.reelAudio?.title ? `${reel.reelAudio.title}` : 'Original audio';
      audioTrackEl.textContent = `Audio track: ${trackName}`;
    }

    const ownerArchiveBtn = document.getElementById('reel-opt-archive-btn');
    const isOwnReel = Boolean(appState.myData?.uid && activeOptionsTarget.authorUid === appState.myData.uid);
    ownerArchiveBtn?.classList.toggle('hidden', !isOwnReel);
    const archiveTitle = document.getElementById('reel-opt-archive-title');
    const archiveSub = document.getElementById('reel-opt-archive-sub');
    if (archiveTitle) archiveTitle.textContent = reel?.archived ? 'Unarchive reel' : 'Archive reel';
    if (archiveSub) {
      archiveSub.textContent = reel?.archived
        ? 'Restore this reel to your profile and Reels feed.'
        : 'Hide this reel privately in your Archive.';
    }
  }
}

export function syncReelSaveButton(postId: string): void {
  const iconWrap = document.getElementById(`reel-save-icon-${postId}`);
  if (!iconWrap) return;
  const saved = isPostSavedInAnyCollection(postId);
  iconWrap.innerHTML = saved
    ? '<i class="fas fa-bookmark text-blue-400"></i>'
    : '<i class="fas fa-bookmark text-white/90"></i>';
}

export function updateReelPreloadWindow(activeIndex: number): void {
  const videos = document.querySelectorAll<HTMLVideoElement>('#reels-feed-container video.sy-reel-video');
  videos.forEach((vid) => {
    const idx = Number(vid.dataset.reelIndex ?? -1);
    if (idx < 0) return;
    // Keep at most active + 1 lookahead buffered to prevent mobile decoder & bandwidth stutter
    if (idx >= activeIndex && idx <= activeIndex + REELS_LOOKAHEAD_WINDOW) {
      if (vid.preload !== 'auto') vid.preload = 'auto';
    } else if (Math.abs(idx - activeIndex) > 2) {
      vid.pause();
      if (vid.preload !== 'none') vid.preload = 'none';
    } else {
      if (vid.preload !== 'metadata') vid.preload = 'metadata';
    }
  });
}

function scrollToReelIndex(index: number, instant = false): void {
  const container = document.getElementById('reels-feed-container');
  if (!container) return;
  if (index >= renderedReelsCount && renderedReelsCount < reelsQueue.length) {
    appendNextReelsBatch(Math.max(REELS_PREFETCH_BATCH, index - renderedReelsCount + 2));
  }
  const slide = container.querySelector<HTMLElement>(`article[data-reel-index="${index}"]`);
  if (!slide) return;

  activeReelIndex = index;
  pauseAllReelsVideos();
  if (typeof slide.scrollIntoView === 'function') {
    slide.scrollIntoView({ behavior: instant ? 'auto' : 'smooth', block: 'start' });
  } else {
    container.scrollTop = slide.offsetTop;
  }

  updateReelPreloadWindow(index);
  const activeReel = reelsQueue[index];
  if (activeReel) {
    recordPostView(activeReel.postId, activeReel.authorUid);
  }
  const video = slide.querySelector<HTMLVideoElement>('video.sy-reel-video');
  if (video) {
    video.preload = 'auto';
    video.volume = 1;
    video.muted = false;
    video.playbackRate = reelPlaybackSpeed;
    video.loop = !autoScrollToNextReel;
    if (!canAutoplayInContext('reels')) {
      video.pause();
      return;
    }
    void video.play().catch(() => {
      if (!canAutoplayInContext('reels')) {
        video.pause();
        return;
      }
      video.muted = true;
      void video.play().catch(() => undefined);
      const unmuteOnce = () => {
        if (!video.paused && video.muted && canAutoplayInContext('reels')) {
          video.muted = false;
          video.volume = 1;
        }
      };
      document.addEventListener('pointerdown', unmuteOnce, { once: true, capture: true });
    });
  }
}

function spawnReelDoubleTapHeart(container: HTMLElement, clientX: number, clientY: number): void {
  const rect = container.getBoundingClientRect();
  const heart = document.createElement('span');
  heart.className = 'sy-post-dbltap-heart pointer-events-none absolute z-30 text-white drop-shadow-2xl';
  heart.style.left = `${rect.width > 0 ? clientX - rect.left : 180}px`;
  heart.style.top = `${rect.height > 0 ? clientY - rect.top : 300}px`;
  heart.style.fontSize = '68px';
  heart.innerHTML = '<i class="fas fa-heart text-rose-500"></i>';
  container.appendChild(heart);
  setTimeout(() => heart.remove(), 750);
}

function createReelCard(reel: EnrichedFeedPost, index: number, myUid: string): HTMLElement {
  const card = document.createElement('article');
  card.className =
    'sy-reel-slide relative w-full h-full shrink-0 snap-start snap-always overflow-hidden bg-black text-white flex flex-col justify-end';
  card.dataset.reelIndex = String(index);
  const compositeKey = `${reel.authorUid}_${reel.postId}`;
  card.dataset.reelKey = compositeKey;

  const safeVideoUrl = sanitizeUrl(reel.url);
  const safePoster = sanitizeUrl(reel.thumbnail) || deriveVideoThumbnailUrl(reel.url || '');
  const safeAvatar = sanitizeUrl(reel.author.pfp, buildAvatarFallback(reel.author.name));
  const badge = reel.author.isVerified ? getVerifiedBadgeMarkup(14, 'white') : '';
  const hasCustomAudio = Boolean(reel.reelAudio?.title && reel.reelAudio.title.trim());
  const audioLabel = hasCustomAudio
    ? reel.reelAudio?.artist && reel.reelAudio.artist.trim() && reel.reelAudio.artist !== 'Video Sound'
      ? `${reel.reelAudio.artist.trim()} · ${reel.reelAudio!.title.trim()}`
      : reel.reelAudio!.title.trim()
    : `Original audio · ${reel.author.name || 'Syphra'}`;
  const rawCaption = (reel.caption || '').trim();
  const isLongCaption = rawCaption.length > 42 || rawCaption.includes('\n');
  const firstLineCaption = rawCaption.split('\n')[0].trim();
  const collapsedCaption = isLongCaption
    ? (firstLineCaption.length > 42 ? firstLineCaption.slice(0, 42).trimEnd() : firstLineCaption)
    : rawCaption;
  const allowAutoPreload = shouldAutoPreloadMedia();
  const initialPreload = allowAutoPreload && index <= REELS_LOOKAHEAD_WINDOW ? 'auto' : 'none';
  const isSaved = isPostSavedInAnyCollection(reel.postId);
  const isOwnReel = reel.authorUid === myUid;
  const isFollowingAuthor = appState.followingUidSet.has(reel.authorUid);
  const reactionTrayButtons = REEL_REACTIONS.map(
    (emoji) =>
      `<button type="button" data-reel-tray-emoji="${escapeHtml(emoji)}" aria-label="React ${escapeHtml(emoji)}" class="w-9 h-9 rounded-full hover:bg-white/15 flex items-center justify-center text-[20px] leading-none transition active:scale-125">${escapeHtml(emoji)}</button>`,
  ).join('');

  card.innerHTML = `
    <video
      src="${escapeHtml(safeVideoUrl)}"
      ${safePoster ? `poster="${escapeHtml(safePoster)}"` : ''}
      data-reel-index="${index}"
      data-reel-post-id="${escapeHtml(reel.postId)}"
      class="sy-reel-video absolute inset-0 w-full h-full object-cover cursor-pointer bg-black"
      playsinline
      webkit-playsinline
      ${autoScrollToNextReel ? '' : 'loop'}
      preload="${initialPreload}"
    ></video>
    <div class="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/25 pointer-events-none"></div>
    <div class="sy-reel-tap-indicator" aria-hidden="true"><i class="fas fa-pause"></i></div>

    <div class="sy-reel-overlay-hideable sy-reel-content-pad pointer-events-none relative z-10 px-3.5 pt-4 flex items-end justify-between gap-3">
      <div class="space-y-1.5 min-w-0 flex-1 pr-2">
        <div class="flex items-center gap-2 max-w-full">
          <button type="button" onclick="window.pauseAllFeedVideos?.(); viewUserProfile('${escapeHtml(reel.authorUid)}')" class="pointer-events-auto flex items-center gap-2.5 text-left min-w-0">
            <img src="${escapeHtml(safeAvatar)}" data-reel-author-pfp="${escapeHtml(reel.authorUid)}" alt="" class="w-9 h-9 rounded-full object-cover border-2 border-white/80 shrink-0" loading="lazy" decoding="async">
            <div class="min-w-0">
              <div class="flex items-center gap-1 min-w-0">
                <p data-reel-author-name="${escapeHtml(reel.authorUid)}" class="sy-reel-text-shadow text-[13.5px] font-black text-white inline-flex items-center min-w-0 max-w-full"><span class="truncate leading-tight">${escapeHtml(reel.author.name)}</span>${badge}</p>
                <i class="fas fa-globe-americas text-[11px] text-white/85 shrink-0 ml-0.5" aria-hidden="true"></i>
              </div>
              <p data-reel-author-audio="${escapeHtml(reel.authorUid)}" data-audio-is-original="${hasCustomAudio ? 'false' : 'true'}" class="sy-reel-text-shadow text-[11px] text-zinc-200/95 flex items-center gap-1.5 truncate"><i class="fas fa-music text-[10px] shrink-0"></i><span class="truncate">${escapeHtml(audioLabel)}</span></p>
            </div>
          </button>
          ${
            !isOwnReel
              ? `<button type="button" data-reel-follow-uid="${escapeHtml(reel.authorUid)}" aria-pressed="${isFollowingAuthor ? 'true' : 'false'}" class="pointer-events-auto px-3 py-1 rounded-full text-[11.5px] font-bold border transition active:scale-95 shrink-0 ${
                  isFollowingAuthor
                    ? 'bg-white/20 border-white/45 text-white'
                    : 'bg-white border-white text-black hover:bg-zinc-200'
                }">${isFollowingAuthor ? 'Following' : 'Follow'}</button>`
              : ''
          }
        </div>
        ${
          rawCaption
            ? `<div data-reel-caption-wrap class="${isLongCaption ? 'flex items-baseline min-w-0 max-w-full' : ''}">
                <span data-reel-caption-text data-full-caption="${escapeHtml(rawCaption)}" data-short-caption="${escapeHtml(collapsedCaption)}" class="sy-reel-caption-text sy-reel-text-shadow text-[13px] leading-snug text-zinc-100 ${isLongCaption ? 'truncate' : 'break-words'}">${escapeHtml(collapsedCaption)}</span>${
                  isLongCaption
                    ? `<button type="button" data-reel-see-more aria-expanded="false" class="pointer-events-auto sy-reel-text-shadow shrink-0 text-[12.5px] font-bold text-white/80 hover:text-white leading-snug ml-0.5 transition">... more</button>`
                    : ''
                }
              </div>`
            : ''
        }
      </div>

      <div class="pointer-events-auto flex flex-col items-center gap-3.5 shrink-0 text-white">
        <div data-reel-like-wrap class="relative flex flex-col items-center">
          <div id="reel-reaction-tray-${escapeHtml(reel.postId)}" data-reel-reaction-tray class="hidden absolute right-full mr-2.5 top-1/2 -translate-y-1/2 bg-zinc-900/95 border border-white/20 rounded-full px-2 py-1 shadow-2xl flex items-center gap-0.5 z-40 sy-reel-reaction-tray">
            ${reactionTrayButtons}
          </div>
          <button type="button" id="reel-like-btn-${escapeHtml(reel.postId)}" aria-label="Like reel" class="flex flex-col items-center gap-1 text-[11px] font-bold active:scale-90 transition select-none">
            <span id="reel-like-icon-${escapeHtml(reel.postId)}" class="w-10 h-10 rounded-full bg-black/50 flex items-center justify-center text-[19px]"><i class="fas fa-heart text-white"></i></span>
            <span id="reel-like-count-${escapeHtml(reel.postId)}" class="sy-reel-text-shadow">${reel.likesCount}</span>
          </button>
        </div>
        <button type="button" data-reel-comment-btn aria-label="Comments" class="flex flex-col items-center gap-1 text-[11px] font-bold active:scale-90 transition">
          <span class="w-10 h-10 rounded-full bg-black/50 flex items-center justify-center text-[19px]"><i class="fas fa-comment-dots text-white"></i></span>
          <span id="reel-comment-count-${escapeHtml(reel.postId)}" class="sy-reel-text-shadow">${reel.commentsCount}</span>
        </button>
        <button type="button" aria-label="Share reel" class="flex flex-col items-center gap-1 text-[11px] font-bold active:scale-90 transition" onclick="openSharePostSheet('${escapeHtml(reel.postId)}','${escapeHtml(reel.authorUid)}')">
          <span class="w-10 h-10 rounded-full bg-black/50 flex items-center justify-center text-[18px]"><i class="fas fa-share text-white"></i></span>
          <span class="sy-reel-text-shadow">Share</span>
        </button>
        <button type="button" id="reel-save-btn-${escapeHtml(reel.postId)}" data-reel-bookmark="${escapeHtml(reel.postId)}" aria-label="Save reel" class="flex flex-col items-center gap-1 text-[11px] font-bold active:scale-90 transition">
          <span id="reel-save-icon-${escapeHtml(reel.postId)}" class="w-10 h-10 rounded-full bg-black/50 flex items-center justify-center text-[18px]"><i class="${isSaved ? 'fas fa-bookmark text-blue-400' : 'fas fa-bookmark text-white/90'}"></i></span>
        </button>
        <button type="button" id="reel-options-btn-${escapeHtml(reel.postId)}" data-reel-options-btn="${escapeHtml(reel.postId)}" aria-label="More options" class="w-10 h-10 rounded-full bg-black/50 flex items-center justify-center text-[17px] active:scale-90 transition" onclick="openReelOptionsSheet('${escapeHtml(reel.postId)}','${escapeHtml(reel.authorUid)}')">
          <i class="fas fa-ellipsis-h"></i>
        </button>
      </div>
    </div>

    <div class="sy-reel-progress-wrap" role="slider" aria-label="Reel progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
      <div class="sy-reel-progress-track">
        <div class="sy-reel-progress-fill"></div>
      </div>
    </div>`;

  const video = card.querySelector<HTMLVideoElement>('video.sy-reel-video');
  const tapIndicator = card.querySelector<HTMLElement>('.sy-reel-tap-indicator');
  const progressWrap = card.querySelector<HTMLElement>('.sy-reel-progress-wrap');
  const progressFill = card.querySelector<HTMLElement>('.sy-reel-progress-fill');

  let tapIndicatorTimer: ReturnType<typeof setTimeout> | null = null;
  const showPausedIcon = () => {
    if (!tapIndicator) return;
    if (tapIndicatorTimer) {
      clearTimeout(tapIndicatorTimer);
      tapIndicatorTimer = null;
    }
    tapIndicator.innerHTML = '<i class="fas fa-play pl-0.5"></i>';
    tapIndicator.classList.add('is-visible');
  };

  const flashTapIndicator = (mode: 'play' | 'pause') => {
    if (!tapIndicator) return;
    if (tapIndicatorTimer) {
      clearTimeout(tapIndicatorTimer);
      tapIndicatorTimer = null;
    }
    if (mode === 'pause') {
      showPausedIcon();
      return;
    }
    tapIndicator.innerHTML = '<i class="fas fa-pause"></i>';
    tapIndicator.classList.add('is-visible');
    tapIndicatorTimer = setTimeout(() => {
      tapIndicator.classList.remove('is-visible');
      tapIndicatorTimer = null;
    }, 650);
  };

  if (video) {
    // Always unmuted (sound ON by default, no mute button)
    video.volume = 1;
    video.muted = false;
    video.playbackRate = reelPlaybackSpeed;
    video.loop = !autoScrollToNextReel;

    video.addEventListener('play', () => {
      if (tapIndicator && !tapIndicatorTimer) {
        tapIndicator.classList.remove('is-visible');
      }
    });
    video.addEventListener('pause', () => {
      if (!video.ended && video.dataset.userPaused === 'true') {
        showPausedIcon();
      }
    });
    video.addEventListener('error', () => {
      if (card.querySelector('.sy-reel-error-overlay')) return;
      const errOverlay = document.createElement('div');
      errOverlay.className = 'sy-reel-error-overlay absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/80 text-white px-6 text-center gap-2';
      errOverlay.innerHTML = `
        <i class="fas fa-video-slash text-2xl text-zinc-400"></i>
        <p class="text-xs font-bold text-zinc-200">Unable to load this reel</p>
        <button type="button" class="px-4 py-1.5 rounded-full bg-blue-600 text-white text-[11px] font-bold">Retry</button>`;
      errOverlay.querySelector('button')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        errOverlay.remove();
        video.load();
        tryPlayReelVideo(video);
      });
      card.appendChild(errOverlay);
    });

    // Single-tap pauses (keeps play icon visible) / resumes (flashes pause icon briefly); double-tap Likes + heart burst
    let lastTapAt = 0;
    let singleTapTimer: ReturnType<typeof setTimeout> | null = null;
    video.addEventListener('click', (ev) => {
      const now = Date.now();
      if (now - lastTapAt < 230) {
        if (singleTapTimer) {
          clearTimeout(singleTapTimer);
          singleTapTimer = null;
        }
        lastTapAt = 0;
        triggerHaptic('light');
        spawnReelDoubleTapHeart(card, ev.clientX, ev.clientY);
        void togglePostReaction(reel.postId, reel.authorUid, '❤️', undefined, true);
        return;
      }
      lastTapAt = now;
      singleTapTimer = setTimeout(() => {
        singleTapTimer = null;
        if (video.paused) {
          if (!canAutoplayInContext('reels')) return;
          video.dataset.userPaused = 'false';
          video.muted = false;
          void video.play().catch(() => undefined);
          flashTapIndicator('play');
        } else {
          video.dataset.userPaused = 'true';
          video.pause();
          flashTapIndicator('pause');
        }
      }, 200);
    });

    const syncProgress = () => {
      if (!progressFill || !Number.isFinite(video.duration) || video.duration <= 0) return;
      const ratio = Math.min(1, Math.max(0, video.currentTime / video.duration));
      progressFill.style.transform = `scaleX(${ratio})`;
      progressWrap?.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    };
    video.addEventListener('timeupdate', syncProgress);
    video.addEventListener('loadedmetadata', syncProgress);

    video.addEventListener('ended', () => {
      if (!autoScrollToNextReel) return;
      if (index + 1 < reelsQueue.length) {
        scrollToReelIndex(index + 1, false);
      }
    });

    if (progressWrap) {
      let isScrubbing = false;
      const seekFromEvent = (clientX: number) => {
        if (!Number.isFinite(video.duration) || video.duration <= 0) return;
        const rect = progressWrap.getBoundingClientRect();
        if (rect.width <= 0) return;
        const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
        video.currentTime = ratio * video.duration;
        if (progressFill) progressFill.style.transform = `scaleX(${ratio})`;
        progressWrap.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
      };

      progressWrap.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation();
        isScrubbing = true;
        progressWrap.classList.add('is-scrubbing');
        try {
          progressWrap.setPointerCapture(ev.pointerId);
        } catch {
          // ignore if unsupported in test DOM
        }
        seekFromEvent(ev.clientX);
      });
      progressWrap.addEventListener('pointermove', (ev) => {
        if (!isScrubbing) return;
        ev.stopPropagation();
        seekFromEvent(ev.clientX);
      });
      const finishScrub = (ev: PointerEvent) => {
        if (!isScrubbing) return;
        ev.stopPropagation();
        isScrubbing = false;
        progressWrap.classList.remove('is-scrubbing');
        try {
          progressWrap.releasePointerCapture(ev.pointerId);
        } catch {
          // ignore
        }
      };
      progressWrap.addEventListener('pointerup', finishScrub);
      progressWrap.addEventListener('pointercancel', finishScrub);
    }

    reelsObserver?.observe(video);
  }

  ensureShelfOutsideClickBound();

  card.querySelector<HTMLButtonElement>('[data-reel-follow-uid]')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    void toggleFeedFollowAuthor(reel.authorUid, reel.author.name);
  });

  // Caption inline ... more / less toggle (1-line inline clamp matching screenshot)
  const reelSeeMoreBtn = card.querySelector<HTMLButtonElement>('[data-reel-see-more]');
  const reelCaptionEl = card.querySelector<HTMLElement>('[data-reel-caption-text]');
  const reelCaptionWrap = card.querySelector<HTMLElement>('[data-reel-caption-wrap]');
  if (reelSeeMoreBtn && reelCaptionEl && reelCaptionWrap) {
    reelSeeMoreBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const expanded = reelSeeMoreBtn.getAttribute('aria-expanded') === 'true';
      const nextExpanded = !expanded;
      const fullText = reelCaptionEl.dataset.fullCaption || '';
      const shortText = reelCaptionEl.dataset.shortCaption || '';
      if (nextExpanded) {
        reelCaptionWrap.classList.remove('flex', 'items-baseline', 'min-w-0', 'max-w-full');
        reelCaptionEl.classList.remove('truncate');
        reelCaptionEl.classList.add('whitespace-pre-wrap', 'break-words');
        reelCaptionEl.textContent = fullText;
        reelSeeMoreBtn.textContent = ' less';
      } else {
        reelCaptionWrap.classList.add('flex', 'items-baseline', 'min-w-0', 'max-w-full');
        reelCaptionEl.classList.add('truncate');
        reelCaptionEl.classList.remove('whitespace-pre-wrap', 'break-words');
        reelCaptionEl.textContent = shortText;
        reelSeeMoreBtn.textContent = '... more';
      }
      reelSeeMoreBtn.setAttribute('aria-expanded', nextExpanded ? 'true' : 'false');
    });
  }

  // Open comments-only sheet (no duplicate video player)
  card.querySelector<HTMLButtonElement>('[data-reel-comment-btn]')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    void openPostDetail(reel.postId, reel.authorUid, { commentsOnly: true });
  });

  // Single-tap Love toggles ❤️; long-press (320ms) or right-click floats multi-reaction picker
  const likeBtn = card.querySelector<HTMLButtonElement>('[data-reel-like-wrap] > button');
  const reactionTray = card.querySelector<HTMLElement>('[data-reel-reaction-tray]');
  if (likeBtn) {
    let pressTimer: ReturnType<typeof setTimeout> | null = null;
    let suppressNextClick = false;
    const clearPress = () => {
      if (pressTimer) {
        clearTimeout(pressTimer);
        pressTimer = null;
      }
    };
    likeBtn.addEventListener('pointerdown', (ev) => {
      if (ev.button === 2) return;
      ev.stopPropagation();
      clearPress();
      suppressNextClick = false;
      pressTimer = setTimeout(() => {
        suppressNextClick = true;
        triggerHaptic('selection');
        closeAllReelReactionTrays();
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
      closeAllReelReactionTrays();
      reactionTray?.classList.remove('hidden');
    });
    likeBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (suppressNextClick) {
        suppressNextClick = false;
        return;
      }
      closeAllReelReactionTrays();
      void togglePostReaction(reel.postId, reel.authorUid, '❤️', likeBtn);
    });
  }
  if (reactionTray) {
    reactionTray.querySelectorAll<HTMLButtonElement>('[data-reel-tray-emoji]').forEach((emojiBtn) => {
      emojiBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const emoji = emojiBtn.dataset.reelTrayEmoji || '❤️';
        closeAllReelReactionTrays();
        void togglePostReaction(reel.postId, reel.authorUid, emoji, likeBtn, true);
      });
    });
  }

  card.querySelector<HTMLButtonElement>('[data-reel-bookmark]')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    openSaveToCollectionSheet(reel.postId, reel.authorUid);
  });

  if (rtdb) {
    const unsubRx = onValue(
      ref(rtdb, `post_reactions/${compositeKey}`),
      (rxSnap) => {
        const data = (rxSnap.val() as Record<string, string | boolean>) || {};
        const countEl = document.getElementById(`reel-like-count-${reel.postId}`);
        const iconEl = document.getElementById(`reel-like-icon-${reel.postId}`);
        if (countEl) countEl.textContent = String(Object.keys(data).length);
        const myRx = data[myUid];
        if (likeBtn) {
          likeBtn.dataset.myReaction = typeof myRx === 'string' ? myRx : myRx ? '❤️' : '';
        }
        if (iconEl) {
          if (typeof myRx === 'string' && myRx && myRx !== '❤️') {
            iconEl.innerHTML = `<span class="text-[20px] leading-none sy-story-love-pop">${escapeHtml(myRx)}</span>`;
          } else if (myRx) {
            iconEl.innerHTML = '<i class="fas fa-heart text-rose-500"></i>';
          } else {
            iconEl.innerHTML = '<i class="fas fa-heart text-white"></i>';
          }
        }
      },
      () => undefined,
    );
    appState.listeners.register(`reels:rx:${compositeKey}`, unsubRx);

    const unsubCm = onValue(
      ref(rtdb, `post_comments/${compositeKey}`),
      (cmSnap) => {
        const countEl = document.getElementById(`reel-comment-count-${reel.postId}`);
        if (countEl) {
          const val = cmSnap.val() as Record<string, unknown> | null;
          countEl.textContent = String(val ? Object.keys(val).length : 0);
        }
      },
      () => undefined,
    );
    appState.listeners.register(`reels:cm:${compositeKey}`, unsubCm);
  }

  return card;
}

export function appendNextReelsBatch(count = REELS_PREFETCH_BATCH): number {
  const container = document.getElementById('reels-feed-container');
  const myUid = appState.myData?.uid;
  if (!container || !myUid || renderedReelsCount >= reelsQueue.length) return 0;

  const start = renderedReelsCount;
  const end = Math.min(reelsQueue.length, start + count);
  const frag = document.createDocumentFragment();

  for (let i = start; i < end; i += 1) {
    frag.appendChild(createReelCard(reelsQueue[i], i, myUid));
  }

  container.appendChild(frag);
  renderedReelsCount = end;
  return end - start;
}

export function setReelsQueueForTest(items: EnrichedFeedPost[]): void {
  reelsQueue = items;
  renderedReelsCount = 0;
  activeReelIndex = 0;
  reelsObserver?.disconnect();
  reelsObserver = null;
}

function focusPendingTargetReelIfSet(): boolean {
  if (!pendingTargetReelKey) return false;
  const targetKey = pendingTargetReelKey;
  const idx = reelsQueue.findIndex((r) => `${r.authorUid}_${r.postId}` === targetKey);
  pendingTargetReelKey = null;
  if (idx < 0) return false;
  scrollToReelIndex(idx, true);
  return true;
}

function attachReelsObserverAndScroll(container: HTMLElement): void {
  reelsObserver?.disconnect();
  activeScrollCleanup?.();
  activeScrollCleanup = null;

  if (typeof IntersectionObserver !== 'undefined') {
    reelsObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const vid = entry.target as HTMLVideoElement;
          const idx = Number(vid.dataset.reelIndex ?? -1);
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6 && canAutoplayInContext('reels')) {
            activeReelIndex = idx >= 0 ? idx : activeReelIndex;
            tryPlayReelVideo(vid);
            if (idx >= 0) {
              const activeReel = reelsQueue[idx];
              if (activeReel) {
                recordPostView(activeReel.postId, activeReel.authorUid);
                recordFeedInteraction({
                  postId: activeReel.postId,
                  authorUid: activeReel.authorUid,
                  caption: activeReel.caption,
                  type: 'reel',
                  weight: 0.75,
                  markSeen: true,
                });
              }
              updateReelPreloadWindow(idx);
              if (idx >= renderedReelsCount - 2 && renderedReelsCount < reelsQueue.length) {
                appendNextReelsBatch(REELS_PREFETCH_BATCH);
              }
            }
          } else {
            vid.pause();
          }
        });
      },
      { root: container, threshold: [0.35, 0.6] },
    );
  }

  const onScroll = () => {
    if (renderedReelsCount >= reelsQueue.length) return;
    const remaining = container.scrollHeight - container.scrollTop - container.clientHeight;
    if (remaining < 900) {
      appendNextReelsBatch(REELS_PREFETCH_BATCH);
    }
  };
  container.addEventListener('scroll', onScroll, { passive: true });
  activeScrollCleanup = () => container.removeEventListener('scroll', onScroll);
}

function renderReelsList(container: HTMLElement, reels: EnrichedFeedPost[], backgroundPreload: boolean): void {
  appState.listeners.unregisterByPrefix('reels:rx:');
  appState.listeners.unregisterByPrefix('reels:cm:');
  const validAuthorReels = reels.filter((r) => !isPlaceholderAuthorName(r.author?.name));
  reelsQueue = validAuthorReels;
  renderedReelsCount = 0;
  activeReelIndex = 0;
  reelsPreloadedOnce = true;

  if (validAuthorReels.length === 0) {
    container.innerHTML = `
      <div class="h-full flex flex-col items-center justify-center px-6 text-center space-y-3 bg-[var(--sy-bg)] text-[var(--sy-text)]">
        <div class="w-14 h-14 mx-auto rounded-full bg-blue-600/15 text-blue-500 flex items-center justify-center text-2xl">
          <i class="fas fa-clapperboard"></i>
        </div>
        <p class="text-sm font-black">No Reels Yet</p>
        <p class="text-xs text-[var(--sy-text-secondary)]">Tap Create above to share short vertical videos with Syphra.</p>
      </div>`;
    return;
  }

  container.innerHTML = '';
  attachReelsObserverAndScroll(container);
  appendNextReelsBatch(INITIAL_REELS_COUNT);
  updateReelPreloadWindow(0);
  hydrateReelAuthorsInBackground(reels, appState.myData?.uid || '');

  if (!backgroundPreload) {
    const jumped = focusPendingTargetReelIfSet();
    if (!jumped) {
      const firstReel = reelsQueue[0];
      if (firstReel) recordPostView(firstReel.postId, firstReel.authorUid);
      const firstVid = container.querySelector<HTMLVideoElement>('video[data-reel-index="0"]');
      if (firstVid && canAutoplayInContext('reels')) {
        tryPlayReelVideo(firstVid);
      }
    }
  }
}

let lastReelsSessionShuffleAt = 0;
let activeReelsSessionSeed = Math.random();

function refreshReelsSessionSeed(): number {
  const now = Date.now();
  // Rotate seed when opening Reels again or after 12 seconds so users get fresh variety every visit
  if (now - lastReelsSessionShuffleAt > 12_000) {
    activeReelsSessionSeed = Math.random();
  }
  lastReelsSessionShuffleAt = now;
  return activeReelsSessionSeed;
}

export async function loadReelsFeed(forceRefresh = false, backgroundPreload = false): Promise<void> {
  const container = document.getElementById('reels-feed-container');
  const myUid = appState.myData?.uid;
  if (!container || !myUid) return;

  if (!backgroundPreload) {
    pauseAllFeedVideos();
    syncReelOptionsUi();
  }

  const sessionSeed = forceRefresh ? (activeReelsSessionSeed = Math.random()) : refreshReelsSessionSeed();

  if (backgroundPreload && reelsPreloadedOnce && !forceRefresh) return;

  if (!forceRefresh && reelsPreloadedOnce && reelsQueue.length > 0 && container.querySelector('article')) {
    if (!backgroundPreload) {
      const jumped = focusPendingTargetReelIfSet();
      if (!jumped) {
        const activeVid = container.querySelector<HTMLVideoElement>(
          `video[data-reel-index="${activeReelIndex}"]`,
        );
        if (activeVid && canAutoplayInContext('reels')) {
          tryPlayReelVideo(activeVid);
        }
      }
    }
    return;
  }

  const blockedIds = readNotInterestedIds();

  // Stage 0 (0ms INSTANT): Show cached memory Reels OR localStorage snapshot immediately with zero spinner!
  if (!forceRefresh) {
    const instantPool = getCachedFeedReels();
    const instantSource = instantPool.length > 0 ? instantPool : readReelsSnapshot(myUid) || [];
    const baseInstant = instantSource.filter((p) => !blockedIds.has(p.postId) && Boolean(sanitizeUrl(p.url)));
    const otherInstant = baseInstant.filter((p) => p.authorUid !== myUid);
    const instantFiltered = otherInstant.length > 0 ? otherInstant : baseInstant;
    if (instantFiltered.length > 0) {
      const rankedInstant = rankFeedItemsWithAI(instantFiltered, {
        mode: 'reels',
        myUid,
        followingSet: appState.followingUidSet,
        sessionSeed,
        shuffleVariety: true,
      });
      renderReelsList(container, rankedInstant, backgroundPreload);
      if (instantPool.length > 0) return;
    }
  }

  if (!backgroundPreload && !container.querySelector('article')) {
    container.innerHTML = `
      <div class="h-full w-full relative bg-black text-white flex flex-col justify-end p-5 pb-28 overflow-hidden">
        <div class="absolute inset-0 sy-skeleton-dark opacity-55"></div>
        <div class="relative z-10 flex items-end justify-between gap-4">
          <div class="space-y-2.5 flex-1">
            <div class="flex items-center gap-2.5">
              <div class="w-10 h-10 rounded-full sy-skeleton-dark"></div>
              <div class="h-3.5 w-28 rounded-full sy-skeleton-dark"></div>
            </div>
            <div class="h-3 w-48 rounded-full sy-skeleton-dark"></div>
            <div class="h-3 w-36 rounded-full sy-skeleton-dark"></div>
          </div>
          <div class="flex flex-col gap-3.5">
            <div class="w-10 h-10 rounded-full sy-skeleton-dark"></div>
            <div class="w-10 h-10 rounded-full sy-skeleton-dark"></div>
            <div class="w-10 h-10 rounded-full sy-skeleton-dark"></div>
          </div>
        </div>
      </div>`;
  }

  try {
    const allFetchedReels = (await fetchReelsFast(forceRefresh)).filter(
      (p) =>
        (p.isReel || p.type === 'reel') &&
        p.archived !== true &&
        sanitizeUrl(p.url) &&
        !blockedIds.has(p.postId),
    );
    const otherReels = allFetchedReels.filter((p) => p.authorUid !== myUid);
    const rawReels = otherReels.length > 0 ? otherReels : allFetchedReels;
    const reels = rankFeedItemsWithAI(rawReels, {
      mode: 'reels',
      myUid,
      followingSet: appState.followingUidSet,
      sessionSeed,
      shuffleVariety: true,
    });
    writeReelsSnapshot(myUid, reels);
    renderReelsList(container, reels, backgroundPreload);
  } catch (err) {
    const rawErr = err instanceof Error ? err.message : String(err || '');
    const isTimeout = /timed out/i.test(rawErr);
    if (isTimeout) {
      console.warn('Reels feed load timed out:', rawErr);
    } else {
      console.warn('Failed to load reels:', err);
    }

    if (!container.querySelector('article')) {
      const snapFallback = (readReelsSnapshot(myUid) || []).filter(
        (p) => !blockedIds.has(p.postId) && Boolean(sanitizeUrl(p.url)),
      );
      if (snapFallback.length > 0) {
        renderReelsList(container, snapFallback, backgroundPreload);
        return;
      }
      const isPerm = /permission/i.test(rawErr);
      const detail = isPerm
        ? 'Please sign out and sign in again to refresh access.'
        : 'Connection is slow right now. Tap Retry to load reels.';
      container.innerHTML = `
        <div class="h-full flex flex-col items-center justify-center bg-[var(--sy-bg)] px-6 text-center space-y-3">
          <i class="fas fa-exclamation-circle text-2xl text-red-500"></i>
          <p class="text-sm font-black text-[var(--sy-text)]">Unable to load reels</p>
          <p class="text-xs text-[var(--sy-text-secondary)] max-w-xs">${escapeHtml(detail)}</p>
          <button type="button" onclick="loadReelsFeed(true)" class="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition active:scale-95">
            <i class="fas fa-sync-alt mr-1.5"></i> Retry
          </button>
        </div>`;
    }
  }
}

export async function openReelFromHomeShelf(postId: string, authorUid: string): Promise<void> {
  pendingTargetReelKey = `${authorUid}_${postId}`;
  // Always dismiss the User Profile modal so Reels tapped from a profile appear right in front
  const profileModal = document.getElementById('modal-user-profile');
  if (profileModal && !profileModal.classList.contains('hidden')) {
    profileModal.classList.add('hidden');
    appState.listeners.unregister('profile:up-following');
    appState.listeners.unregister('profile:up-followers');
    appState.listeners.unregister('profile:am-following');
    appState.viewingProfileUid = null;
    appState.viewingProfileUserObj = null;
  }
  pauseAllFeedVideos();
  await switchTab('reels');
}

export function openReelOptionsSheet(postId: string, authorUid: string): void {
  activeOptionsTarget = { postId, authorUid };
  document.getElementById('reel-opt-sub-speed')?.classList.add('hidden');
  document.getElementById('reel-opt-sub-quality')?.classList.add('hidden');
  document.getElementById('reel-opt-sub-audio')?.classList.add('hidden');
  syncReelOptionsUi();
  openBottomSheet('sheet-reel-options');
}

export function toggleReelOptionsSubPanel(panel: 'speed' | 'quality' | 'audio'): void {
  const idMap: Record<'speed' | 'quality' | 'audio', string> = {
    speed: 'reel-opt-sub-speed',
    quality: 'reel-opt-sub-quality',
    audio: 'reel-opt-sub-audio',
  };
  Object.entries(idMap).forEach(([key, id]) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (key === panel) el.classList.toggle('hidden');
    else el.classList.add('hidden');
  });
}

export function setReelPlaybackSpeed(speed: number): void {
  if (!Number.isFinite(speed) || speed <= 0) return;
  reelPlaybackSpeed = speed;
  document.querySelectorAll<HTMLVideoElement>('#reels-feed-container video.sy-reel-video').forEach((vid) => {
    vid.playbackRate = reelPlaybackSpeed;
  });
  syncReelOptionsUi();
  showToast(`Playback speed: ${speed}x`, 'info');
}

export function setReelQuality(quality: ReelQualityMode): void {
  reelQuality = quality;
  syncReelOptionsUi();
  const label = quality === 'hd' ? 'HD' : quality === 'data-saver' ? 'Data Saver' : 'Auto';
  showToast(`Quality: ${label}`, 'info');
}

export function setReelAudioLanguage(lang: ReelAudioLanguage): void {
  reelAudioLanguage = lang;
  syncReelOptionsUi();
  const label = lang === 'bn' ? 'Bengali' : lang === 'en' ? 'English' : 'Original';
  showToast(`Audio language: ${label}`, 'info');
}

export function toggleReelClearMode(force?: boolean): void {
  reelClearMode = typeof force === 'boolean' ? force : !reelClearMode;
  syncReelOptionsUi();
}

export function handleReelOptionAction(
  action:
    | 'interested'
    | 'not-interested'
    | 'toggle-captions'
    | 'toggle-clear-mode'
    | 'toggle-autoscroll'
    | 'save'
    | 'copy-link'
    | 'archive'
    | 'report',
): void {
  const target = activeOptionsTarget;
  const reel = target
    ? reelsQueue.find((r) => r.postId === target.postId && r.authorUid === target.authorUid)
    : undefined;

  if (action === 'interested') {
    if (reel) {
      recordFeedInteraction({
        postId: reel.postId,
        authorUid: reel.authorUid,
        caption: reel.caption,
        type: 'reel',
        weight: 2.5,
      });
    }
    closeBottomSheet('sheet-reel-options');
    showToast("We'll show you more reels like this", 'success');
    return;
  }

  if (action === 'not-interested') {
    if (target) {
      addNotInterestedId(target.postId);
      const slideIdx = reelsQueue.findIndex(
        (r) => r.postId === target.postId && r.authorUid === target.authorUid,
      );
      const slide = document.querySelector<HTMLElement>(
        `#reels-feed-container article[data-reel-key="${target.authorUid}_${target.postId}"]`,
      );
      slide?.remove();
      if (slideIdx >= 0) {
        reelsQueue.splice(slideIdx, 1);
        renderedReelsCount = Math.max(0, renderedReelsCount - 1);
        if (reelsQueue.length > 0) {
          const nextIdx = Math.min(slideIdx, reelsQueue.length - 1);
          scrollToReelIndex(nextIdx, false);
        }
      }
    }
    closeBottomSheet('sheet-reel-options');
    showToast("We'll show fewer reels like this", 'info');
    return;
  }

  if (action === 'toggle-captions') {
    reelCaptionsEnabled = !reelCaptionsEnabled;
    syncReelOptionsUi();
    return;
  }

  if (action === 'toggle-clear-mode') {
    toggleReelClearMode();
    closeBottomSheet('sheet-reel-options');
    return;
  }

  if (action === 'toggle-autoscroll') {
    autoScrollToNextReel = !autoScrollToNextReel;
    writeBoolPref(REELS_AUTOSCROLL_KEY, autoScrollToNextReel);
    document.querySelectorAll<HTMLVideoElement>('#reels-feed-container video.sy-reel-video').forEach((vid) => {
      vid.loop = !autoScrollToNextReel;
    });
    syncReelOptionsUi();
    return;
  }

  if (action === 'save') {
    closeBottomSheet('sheet-reel-options');
    if (target) {
      openSaveToCollectionSheet(target.postId, target.authorUid);
    }
    return;
  }

  if (action === 'copy-link') {
    closeBottomSheet('sheet-reel-options');
    if (target) {
      const url = buildShareUrl('reel', target.postId);
      if (appState.myData?.uid && target.authorUid === appState.myData.uid && rtdb) {
        void set(ref(rtdb, `share_index/${target.postId}`), {
          authorUid: target.authorUid,
          postId: target.postId,
          kind: 'reel',
          updatedAt: Date.now(),
        }).catch(() => undefined);
      }
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(url).catch(() => undefined);
      }
      showToast('Reel link copied', 'success');
    }
    return;
  }

  if (action === 'archive') {
    closeBottomSheet('sheet-reel-options');
    if (target && appState.myData?.uid === target.authorUid) {
      const shouldArchive = !reel?.archived;
      void toggleArchivePostRecord(target.postId, target.authorUid, shouldArchive).then((ok) => {
        if (!ok) return;
        const slideIdx = reelsQueue.findIndex(
          (r) => r.postId === target.postId && r.authorUid === target.authorUid,
        );
        if (shouldArchive) {
          document
            .querySelector<HTMLElement>(
              `#reels-feed-container article[data-reel-key="${target.authorUid}_${target.postId}"]`,
            )
            ?.remove();
          if (slideIdx >= 0) {
            reelsQueue.splice(slideIdx, 1);
            renderedReelsCount = Math.max(0, renderedReelsCount - 1);
            if (reelsQueue.length > 0) {
              scrollToReelIndex(Math.min(slideIdx, reelsQueue.length - 1), false);
            }
          }
        }
      });
    }
    return;
  }

  if (action === 'report') {
    closeBottomSheet('sheet-reel-options');
    if (target) {
      openPostReportSheet(target.postId, target.authorUid);
    }
  }
}

export async function openReelByPostId(postId: string, authorUid: string): Promise<void> {
  const snap = await get(ref(rtdb, `posts/${authorUid}/${postId}`));
  if (snap.exists()) {
    void openPostDetail(postId, authorUid);
  }
}

export { openSharePostSheet };
