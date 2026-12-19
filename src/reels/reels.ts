import { get, onValue, ref } from 'firebase/database';
import { appState } from '../app/state';
import { rtdb } from '../firebase/client';
import {
  fetchAllFeedPosts,
  openPostDetail,
  openSharePostSheet,
  togglePostReaction,
  type EnrichedFeedPost,
} from '../posts/posts';
import { rankFeedItemsWithAI, recordFeedInteraction } from '../utils/ranking';
import {
  buildAvatarFallback,
  escapeHtml,
  getRelativeTimeString,
  getVerifiedBadgeMarkup,
  sanitizeUrl,
} from '../utils/sanitize';

export const INITIAL_REELS_COUNT = 4;
export const REELS_PREFETCH_BATCH = 4;
export const REELS_LOOKAHEAD_WINDOW = 3;

let reelsObserver: IntersectionObserver | null = null;
let reelsQueue: EnrichedFeedPost[] = [];
let renderedReelsCount = 0;
let activeScrollCleanup: (() => void) | null = null;
let reelsPreloadedOnce = false;

export function updateReelPreloadWindow(activeIndex: number): void {
  const videos = document.querySelectorAll<HTMLVideoElement>('#reels-feed-container video.sy-reel-video');
  videos.forEach((vid) => {
    const idx = Number(vid.dataset.reelIndex ?? -1);
    if (idx < 0) return;
    if (idx >= activeIndex - 1 && idx <= activeIndex + REELS_LOOKAHEAD_WINDOW) {
      if (vid.preload !== 'auto') vid.preload = 'auto';
    } else if (Math.abs(idx - activeIndex) > 6) {
      vid.pause();
      if (vid.preload !== 'none') vid.preload = 'none';
    } else {
      if (vid.preload !== 'metadata') vid.preload = 'metadata';
    }
  });
}

function createReelCard(reel: EnrichedFeedPost, index: number, myUid: string): HTMLElement {
  const card = document.createElement('article');
  card.className =
    'relative rounded-3xl overflow-hidden bg-black border border-[var(--sy-border)] shadow-xl h-[74vh] max-h-[680px] flex flex-col justify-end';
  card.dataset.reelIndex = String(index);

  const safeVideoUrl = sanitizeUrl(reel.url);
  const safePoster = sanitizeUrl(reel.thumbnail);
  const safeAvatar = sanitizeUrl(reel.author.pfp, buildAvatarFallback(reel.author.name));
  const badge = reel.author.isVerified ? getVerifiedBadgeMarkup(14) : '';
  const compositeKey = `${reel.authorUid}_${reel.postId}`;
  const initialPreload = index < REELS_LOOKAHEAD_WINDOW ? 'auto' : 'metadata';

  card.innerHTML = `
    <video
      src="${escapeHtml(safeVideoUrl)}"
      ${safePoster ? `poster="${escapeHtml(safePoster)}"` : ''}
      data-reel-index="${index}"
      class="sy-reel-video absolute inset-0 w-full h-full object-cover cursor-pointer"
      playsinline
      loop
      muted
      preload="${initialPreload}"
    ></video>
    <div class="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/30 pointer-events-none"></div>

    <button type="button" class="sy-reel-mute-btn absolute top-4 right-4 z-20 w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center border border-white/15">
      <i class="fas fa-volume-mute text-xs"></i>
    </button>

    <div class="relative z-10 p-4 flex items-end justify-between gap-3">
      <div class="space-y-2 min-w-0 flex-1">
        <button type="button" onclick="viewUserProfile('${escapeHtml(reel.authorUid)}')" class="flex items-center gap-2.5 text-left">
          <img src="${escapeHtml(safeAvatar)}" alt="" class="w-9 h-9 rounded-full object-cover border-2 border-white/80 shrink-0" loading="lazy">
          <div class="min-w-0">
            <p class="text-xs font-black text-white truncate flex items-center">${escapeHtml(reel.author.name)}${badge}</p>
            <p class="text-[10px] text-zinc-300">@${escapeHtml(reel.author.username)} • ${escapeHtml(getRelativeTimeString(reel.time))}</p>
          </div>
        </button>
        ${reel.caption ? `<p class="text-xs text-zinc-100 line-clamp-3 break-words">${escapeHtml(reel.caption)}</p>` : ''}
      </div>

      <div class="flex flex-col items-center gap-4 shrink-0 text-white">
        <button type="button" id="reel-like-btn-${escapeHtml(reel.postId)}" class="flex flex-col items-center gap-1 text-xs font-bold">
          <span id="reel-like-icon-${escapeHtml(reel.postId)}" class="w-10 h-10 rounded-full bg-black/50 border border-white/15 flex items-center justify-center text-base"><i class="far fa-heart"></i></span>
          <span id="reel-like-count-${escapeHtml(reel.postId)}">${reel.likesCount}</span>
        </button>
        <button type="button" class="flex flex-col items-center gap-1 text-xs font-bold" onclick="openPostDetail('${escapeHtml(reel.postId)}','${escapeHtml(reel.authorUid)}')">
          <span class="w-10 h-10 rounded-full bg-black/50 border border-white/15 flex items-center justify-center text-base"><i class="far fa-comment"></i></span>
          <span>${reel.commentsCount}</span>
        </button>
        <button type="button" class="flex flex-col items-center gap-1 text-xs font-bold" onclick="openSharePostSheet('${escapeHtml(reel.postId)}','${escapeHtml(reel.authorUid)}')">
          <span class="w-10 h-10 rounded-full bg-black/50 border border-white/15 flex items-center justify-center text-base"><i class="fas fa-share"></i></span>
          <span>Share</span>
        </button>
      </div>
    </div>`;

  const video = card.querySelector<HTMLVideoElement>('video.sy-reel-video');
  const muteBtn = card.querySelector<HTMLButtonElement>('.sy-reel-mute-btn');
  if (video && muteBtn) {
    video.addEventListener('click', () => {
      if (video.paused) void video.play().catch(() => undefined);
      else video.pause();
    });
    muteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      video.muted = !video.muted;
      muteBtn.innerHTML = video.muted
        ? '<i class="fas fa-volume-mute text-xs"></i>'
        : '<i class="fas fa-volume-up text-xs"></i>';
    });
    reelsObserver?.observe(video);
  }

  card.querySelector(`#reel-like-btn-${reel.postId}`)?.addEventListener('click', () => {
    void togglePostReaction(reel.postId, reel.authorUid, '❤️');
  });

  if (rtdb) {
    const unsub = onValue(ref(rtdb, `post_reactions/${compositeKey}`), (rxSnap) => {
      const data = (rxSnap.val() as Record<string, string | boolean>) || {};
      const countEl = document.getElementById(`reel-like-count-${reel.postId}`);
      const iconEl = document.getElementById(`reel-like-icon-${reel.postId}`);
      if (countEl) countEl.textContent = String(Object.keys(data).length);
      if (iconEl) {
        iconEl.innerHTML = data[myUid]
          ? '<i class="fas fa-heart text-red-500"></i>'
          : '<i class="far fa-heart"></i>';
      }
    });
    appState.listeners.register(`reels:rx:${compositeKey}`, unsub);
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
  reelsObserver?.disconnect();
  reelsObserver = null;
}

export async function loadReelsFeed(forceRefresh = false, backgroundPreload = false): Promise<void> {
  const container = document.getElementById('reels-feed-container');
  const myUid = appState.myData?.uid;
  if (!container || !myUid) return;

  if (backgroundPreload && reelsPreloadedOnce && !forceRefresh) return;
  if (!backgroundPreload && !reelsPreloadedOnce) {
    container.innerHTML = `<div class="py-16 text-center text-xs font-bold text-[var(--sy-text-muted)]"><i class="fas fa-spinner fa-spin mr-1.5"></i> Loading reels...</div>`;
  }

  try {
    const items = await fetchAllFeedPosts(80, forceRefresh);
    const rawReels = items.filter((p) => (p.isReel || p.type === 'reel' || p.type === 'video') && sanitizeUrl(p.url));
    const reels = rankFeedItemsWithAI(rawReels, {
      mode: 'reels',
      myUid,
      followingSet: appState.followingUidSet,
    });

    appState.listeners.unregisterByPrefix('reels:rx:');
    reelsObserver?.disconnect();
    activeScrollCleanup?.();
    activeScrollCleanup = null;

    reelsQueue = reels;
    renderedReelsCount = 0;
    reelsPreloadedOnce = true;

    if (reels.length === 0) {
      container.innerHTML = `
        <div class="py-20 px-6 text-center space-y-3 bg-[var(--sy-surface)] border border-[var(--sy-border)] rounded-3xl shadow-sm">
          <div class="w-14 h-14 mx-auto rounded-full bg-blue-600/15 text-blue-500 flex items-center justify-center text-2xl">
            <i class="fas fa-clapperboard"></i>
          </div>
          <p class="text-sm font-black">No Reels Yet</p>
          <p class="text-xs text-[var(--sy-text-secondary)]">Tap Create Reel above to share short vertical videos with Syphra.</p>
        </div>`;
      return;
    }

    container.innerHTML = '';

    if (typeof IntersectionObserver !== 'undefined') {
      reelsObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            const vid = entry.target as HTMLVideoElement;
            const idx = Number(vid.dataset.reelIndex ?? -1);
            if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
              void vid.play().catch(() => undefined);
              if (idx >= 0) {
                const activeReel = reelsQueue[idx];
                if (activeReel) {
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
        { threshold: [0.35, 0.6] },
      );
    }

    appendNextReelsBatch(INITIAL_REELS_COUNT);
    updateReelPreloadWindow(0);

    const reelsTab = document.getElementById('tab-reels');
    if (reelsTab) {
      const onScroll = () => {
        if (renderedReelsCount >= reelsQueue.length) return;
        const remaining = reelsTab.scrollHeight - reelsTab.scrollTop - reelsTab.clientHeight;
        if (remaining < 680) {
          appendNextReelsBatch(REELS_PREFETCH_BATCH);
        }
      };
      reelsTab.addEventListener('scroll', onScroll, { passive: true });
      activeScrollCleanup = () => reelsTab.removeEventListener('scroll', onScroll);
    }
  } catch (err) {
    console.error('Failed to load reels:', err);
    container.innerHTML = `<p class="text-center text-xs text-red-400 py-10">Unable to load reels right now.</p>`;
  }
}

export async function openReelByPostId(postId: string, authorUid: string): Promise<void> {
  const snap = await get(ref(rtdb, `posts/${authorUid}/${postId}`));
  if (snap.exists()) {
    void openPostDetail(postId, authorUid);
  }
}

export { openSharePostSheet };
