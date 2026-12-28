import { get, onValue, push, ref, remove, set, update } from 'firebase/database';
import { appState, BRAND_FALLBACK_ICON } from '../app/state';
import { closeBottomSheet, openBottomSheet, registerSheetCloseHandler } from '../components/bottomSheet';
import { showToast } from '../components/toast';
import { validateUsernameFormat } from '../utils/username';
import { shareProfileObject } from './profileMenus';
import { rtdb } from '../firebase/client';
import { extractModerationFrames, scheduleThreePassSafetyCheck } from '../moderation/safetyGuard';
import { syncDrawerProfileCard, switchTab } from '../navigation/navigation';
import { syncGroupAvatarEverywhere } from '../groups/groups';
import { pushAppNotification } from '../notifications/notifications';
import { openReportPage } from '../pages/subpages';
import { openAppMediaModal, openFullscreenVideoPreview, openPhotoGalleryPreview } from '../chat/chat';
import {
  appendFeedCards,
  canAutoplayInContext,
  canViewerAccessPostVisibility,
  fetchActiveContactUidSet,
  getCachedUserProfile,
  getEffectivePostViewCount,
  isReelPost,
  openPostDetail,
  pauseAllFeedVideos,
  recordPostView,
  syncAuthorIdentityToOwnPosts,
  syncFollowStateAcrossUI,
  type EnrichedFeedPost,
} from '../posts/posts';
import { deriveVideoThumbnailUrl, openReelFromHomeShelf } from '../reels/reels';
import { auth } from '../firebase/client';
import { startOtpResendTimer, stopOtpResendTimer } from '../utils/otpTimer';
import { syncTelegramSettingsOverview } from '../settings/settings';
import { hydrateProfileStoryRing, openStoryByTarget } from '../stories/stories';
import { applyStoryRingToElement } from '../stories/storyRing';
import type { PostRecord, ProfileVisibility, UserProfile } from '../types/models';
import {
  AVATAR_FIXED_SIZE,
  computeInteractiveCoverCropRect,
  COVER_FIXED_HEIGHT,
  COVER_FIXED_WIDTH,
  prepareFixedCoverImageBlob,
  renderCroppedAvatarBlob,
  renderCroppedCoverBlob,
  uploadMediaFile,
} from '../utils/media';
import { requireOnline, runLockedAction } from '../utils/network';
import {
  buildAvatarFallback,
  escapeHtml,
  formatFriendlyError,
  getPublicEmail,
  getVerifiedBadgeMarkup,
  isValidEmailAddress,
  linkifyText,
  sanitizeUrl,
} from '../utils/sanitize';
import { writeMeCache } from '../utils/appCache';

let profileViewToken = 0;
let followsModalToken = 0;

export interface ProfileHooks {
  onStartChat?: (partnerUid: string, partnerName: string, partnerPfp: string) => void;
  verifyGroupAdmin?: (groupId: string) => Promise<boolean>;
  onStoryPosted?: () => Promise<void> | void;
}

let profileHooks: ProfileHooks = {};

export function configureProfileHooks(hooks: ProfileHooks): void {
  profileHooks = { ...profileHooks, ...hooks };
}

export function loadMyProfile(): void {
  const user = appState.myData;
  if (!user) return;

  const safePfp = sanitizeUrl(user.pfp, buildAvatarFallback(user.name));
  const nameEl = document.getElementById('prof-name');
  const usernameEl = document.getElementById('prof-username');
  const bioEl = document.getElementById('prof-bio');
  const phoneEl = document.getElementById('prof-phone');
  const emailEl = document.getElementById('prof-email');
  const imgEl = document.getElementById('prof-img') as HTMLImageElement | null;

  if (nameEl) {
    nameEl.classList.add('inline-flex', 'items-center', 'min-w-0', 'max-w-full');
    nameEl.innerHTML = `<span class="truncate leading-tight">${escapeHtml(user.name)}</span>${user.isVerified ? getVerifiedBadgeMarkup(18) : ''}`;
  }
  if (usernameEl) usernameEl.textContent = `@${user.username}`;
  if (bioEl) bioEl.innerHTML = user.bio ? linkifyText(user.bio) : 'No bio added yet.';
  const phoneVis: ProfileVisibility = user.phoneVisibility || 'private';
  const emailVis: ProfileVisibility = user.emailVisibility || 'private';
  if (phoneEl) {
    phoneEl.textContent = !user.phone
      ? 'Not set'
      : phoneVis === 'private'
        ? 'Hidden'
        : `${user.phone}${phoneVis === 'contacts' ? ' (Contacts)' : ''}`;
  }
  if (emailEl) {
    const publicEmail = getPublicEmail(user.email);
    const isVerifiedEmail = Boolean(
      publicEmail &&
        user.emailVerified &&
        (!user.verifiedEmail || user.verifiedEmail.trim().toLowerCase() === publicEmail.toLowerCase()),
    );
    emailEl.textContent = !publicEmail
      ? 'Not set'
      : emailVis === 'private'
        ? 'Hidden'
        : `${publicEmail}${emailVis === 'contacts' ? ' (Contacts)' : ''}`;
    const verifyBtn = document.getElementById('btn-prof-verify-email');
    const verifiedBadge = document.getElementById('prof-email-verified-badge');
    if (verifyBtn) {
      verifyBtn.classList.toggle('hidden', !publicEmail || isVerifiedEmail);
    }
    if (verifiedBadge) {
      verifiedBadge.classList.toggle('hidden', !publicEmail || !isVerifiedEmail);
    }
  }
  if (imgEl) imgEl.src = safePfp;
  applyStoryRingToElement(document.getElementById('prof-img-ring'), user.uid, 'profile');
  const safeCover = sanitizeUrl(user.coverPhoto);
  applyCoverPhotoLayout('prof', safeCover);
  syncTelegramSettingsOverview();

  // Self-heal missing profile avatar in case initial cache dropped an oversized/alias photo
  if (!sanitizeUrl(user.pfp) && rtdb) {
    void get(ref(rtdb, `users/${user.uid}`))
      .then((snap) => {
        if (!snap.exists()) return;
        const raw = snap.val() as Record<string, unknown>;
        const candidates = [
          raw.pfp,
          raw.photoURL,
          raw.photoUrl,
          raw.photo,
          raw.avatar,
          raw.avatarUrl,
          raw.profilePic,
          raw.profile_pic,
          raw.profilePhoto,
          raw.image,
          raw.picture,
        ];
        const found = candidates.find((v): v is string => typeof v === 'string' && Boolean(sanitizeUrl(v)));
        if (!found) return;
        const clean = sanitizeUrl(found);
        user.pfp = clean;
        writeMeCache(user);
        ['prof-img', 'home-small-pfp', 'nav-profile-img', 'drawer-profile-img'].forEach((elId) => {
          const el = document.getElementById(elId) as HTMLImageElement | null;
          if (el) el.src = clean;
        });
        document.querySelectorAll<HTMLImageElement>('img[data-my-story-avatar]').forEach((img) => {
          img.src = clean;
        });
        syncTelegramSettingsOverview();
      })
      .catch(() => undefined);
  }

  // Live followers / following counts
  const unsubFollowing = onValue(
    ref(rtdb, `follows/${user.uid}`),
    (snap) => {
      const count = snap.exists() ? Object.keys(snap.val() || {}).length : 0;
      const el = document.getElementById('prof-following-count');
      if (el) el.textContent = String(count);
    },
    () => undefined,
  );
  appState.listeners.register('profile:my-following', unsubFollowing);

  const unsubFollowers = onValue(
    ref(rtdb, `followers/${user.uid}`),
    (snap) => {
      const count = snap.exists() ? Object.keys(snap.val() || {}).length : 0;
      const el = document.getElementById('prof-followers-count');
      if (el) el.textContent = String(count);
    },
    () => undefined,
  );
  appState.listeners.register('profile:my-followers', unsubFollowers);

  void loadProfilePosts(user.uid, 'my', 'prof-posts-count', user);
}

export function canViewerAccessVisibility(params: {
  visibility?: ProfileVisibility;
  isOwner: boolean;
  isContact: boolean;
}): boolean {
  if (params.isOwner) return true;
  const vis = params.visibility || 'public';
  if (vis === 'public') return true;
  if (vis === 'contacts') return params.isContact;
  return false;
}

async function checkIsProfileContact(myUid: string | undefined, ownerUid: string): Promise<boolean> {
  if (!myUid || !ownerUid) return false;
  if (myUid === ownerUid) return true;
  try {
    const chatSnap = await get(ref(rtdb, `user_chats/${myUid}/${ownerUid}`));
    if (chatSnap.exists()) return true;
    const ownerFollowsMeSnap = await get(ref(rtdb, `follows/${ownerUid}/${myUid}`));
    return ownerFollowsMeSnap.exists();
  } catch {
    return false;
  }
}

function formatProfileCompactCount(value: number): string {
  const count = Math.max(0, Math.round(value || 0));
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(count);
}

function formatProfileVideoDuration(secRaw: unknown): string {
  const sec = Number(secRaw);
  if (!Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.round(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function hydrateProfileMediaCounts(
  authorUid: string,
  reelIds: string[],
  videoIds: string[],
): void {
  if (!rtdb || !authorUid) return;
  const viewIds = Array.from(new Set([...reelIds, ...videoIds]));
  if (viewIds.length > 0) {
    void Promise.allSettled(
      viewIds.map(async (id) => {
        const key = `${authorUid}_${id}`;
        const [viewSnap, rxSnap] = await Promise.all([
          get(ref(rtdb, `post_views/${key}`)),
          get(ref(rtdb, `post_reactions/${key}`)),
        ]);
        const serverViews = viewSnap.exists() ? Object.keys(viewSnap.val() || {}).length : 0;
        const serverLikes = rxSnap.exists() ? Object.keys(rxSnap.val() || {}).length : 0;
        const count = getEffectivePostViewCount(key, serverViews, serverLikes);
        const formatted = formatProfileCompactCount(count);
        document.querySelectorAll<HTMLElement>(`[data-prof-views="${key}"]`).forEach((el) => {
          el.textContent = formatted;
        });
      }),
    );
  }
  if (videoIds.length > 0) {
    void Promise.allSettled(
      Array.from(new Set(videoIds)).map(async (id) => {
        const key = `${authorUid}_${id}`;
        const snap = await get(ref(rtdb, `post_reactions/${key}`));
        const count = snap.exists() ? Object.keys(snap.val() || {}).length : 0;
        const formatted = formatProfileCompactCount(count);
        document.querySelectorAll<HTMLElement>(`[data-prof-likes="${key}"]`).forEach((el) => {
          el.textContent = formatted;
        });
      }),
    );
  }
}

let profileVideoObserver: IntersectionObserver | null = null;

function observeProfileFeedVideos(container: HTMLElement): void {
  if (typeof IntersectionObserver === 'undefined') return;
  if (!profileVideoObserver) {
    profileVideoObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const video = entry.target as HTMLVideoElement;
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6 && canAutoplayInContext('profile')) {
            void video.play().catch(() => undefined);
          } else {
            video.pause();
          }
        });
      },
      { threshold: [0.3, 0.6] },
    );
  }
  container.querySelectorAll<HTMLVideoElement>('video.sy-feed-video').forEach((vid) => {
    profileVideoObserver?.observe(vid);
  });
}

async function loadProfilePosts(
  uid: string,
  prefix: 'my' | 'up',
  postsCountId: string,
  ownerProfile?: UserProfile | null,
  expectedViewToken?: number,
): Promise<void> {
  const allFeedEl = document.getElementById(`${prefix}-all-posts-feed`);
  const photosGrid = document.getElementById(`${prefix === 'my' ? 'my' : 'up'}-posts-grid`);
  const reelsGrid = document.getElementById(`${prefix}-reels-grid`);
  const reelsCountLabel = document.getElementById(`${prefix}-reels-count-label`);
  const videosGrid = document.getElementById(`${prefix}-videos-grid`);
  const videosCountLabel = document.getElementById(`${prefix}-videos-count-label`);
  const postsCountEl = document.getElementById(postsCountId);
  if (!photosGrid || !videosGrid) return;

  const isStale = () => expectedViewToken !== undefined && expectedViewToken !== profileViewToken;

  try {
    const snap = await get(ref(rtdb, `posts/${uid}`));
    if (isStale()) return;

    const rawMap = snap.exists() ? (snap.val() as Record<string, Partial<PostRecord>>) : {};
    const entries = Object.entries(rawMap).sort(
      (a, b) => Number(b[1].time || 0) - Number(a[1].time || 0),
    );

    const myUid = appState.myData?.uid;
    const isOwner = Boolean(myUid && myUid === uid);
    const postsVis: ProfileVisibility = ownerProfile?.postsVisibility || 'public';

    if (!isOwner && postsVis !== 'public') {
      const isContact = postsVis === 'contacts' ? await checkIsProfileContact(myUid, uid) : false;
      if (isStale()) return;
      const allowed = canViewerAccessVisibility({
        visibility: postsVis,
        isOwner: false,
        isContact,
      });
      if (!allowed) {
        if (postsCountEl) postsCountEl.textContent = String(entries.length);
        const lockedMsg = postsVis === 'private' ? 'Posts are private.' : 'Posts are visible to contacts only.';
        const lockedMarkup = `
          <div class="col-span-3 text-center text-[var(--sy-text-muted)] py-10 space-y-2">
            <i class="fas fa-lock text-lg"></i>
            <p class="text-xs font-bold">${escapeHtml(lockedMsg)}</p>
          </div>`;
        if (allFeedEl) allFeedEl.innerHTML = lockedMarkup;
        photosGrid.innerHTML = lockedMarkup;
        if (reelsGrid) reelsGrid.innerHTML = lockedMarkup;
        videosGrid.innerHTML = lockedMarkup;
        if (reelsCountLabel) reelsCountLabel.textContent = '0 reels';
        if (videosCountLabel) videosCountLabel.textContent = '0 videos';
        return;
      }
    }

    const contactSet = !isOwner && myUid ? await fetchActiveContactUidSet(myUid) : new Set<string>();
    if (isStale()) return;

    const visibleEntries = entries.filter(([, p]) => {
      if (p.archived === true) return false;
      return isOwner
        ? true
        : canViewerAccessPostVisibility(
            { authorUid: uid, visibility: p.visibility },
            myUid || '',
            contactSet,
          );
    });

    if (postsCountEl) postsCountEl.textContent = String(visibleEntries.length);

    if (visibleEntries.length === 0) {
      if (allFeedEl) {
        allFeedEl.innerHTML = `<p class="text-center text-[var(--sy-text-muted)] text-xs py-10 font-semibold">No posts yet.</p>`;
      }
      photosGrid.innerHTML = `<p class="col-span-3 text-center text-[var(--sy-text-muted)] text-xs py-8 font-semibold">No photos yet.</p>`;
      if (reelsGrid) {
        reelsGrid.innerHTML = `<p class="col-span-3 text-center text-[var(--sy-text-muted)] text-xs py-8 font-semibold">No reels yet.</p>`;
      }
      if (reelsCountLabel) reelsCountLabel.textContent = '0 reels';
      videosGrid.innerHTML = `<p class="text-center text-[var(--sy-text-muted)] text-xs py-8 font-semibold">No videos yet.</p>`;
      if (videosCountLabel) videosCountLabel.textContent = '0 videos';
      return;
    }

    const resolvedAuthor: UserProfile =
      ownerProfile && ownerProfile.name
        ? ownerProfile
        : {
            uid,
            name: (appState.usersCache.get(uid)?.name || visibleEntries[0]?.[1]?.authorName || visibleEntries[0]?.[1]?.authorUsername || '').trim(),
            username: (appState.usersCache.get(uid)?.username || visibleEntries[0]?.[1]?.authorUsername || uid.slice(0, 6)).trim(),
            phone: '',
            email: '',
            bio: '',
            pfp: (appState.usersCache.get(uid)?.pfp || visibleEntries[0]?.[1]?.authorPfp || '').trim(),
            joined: Date.now(),
            isVerified: Boolean(appState.usersCache.get(uid)?.isVerified || visibleEntries[0]?.[1]?.authorVerified),
          };

    // 1. ALL TAB (Home-feed style cards)
    if (allFeedEl) {
      allFeedEl.innerHTML = '';
      const enrichedPosts: EnrichedFeedPost[] = visibleEntries
        .filter(([, p]) => !isReelPost({ isReel: p.isReel, type: (p.type || 'text') as PostRecord['type'] }))
        .map(([id, p]) => ({
          postId: id,
          authorUid: uid,
          type: (p.type || 'text') as PostRecord['type'],
          url: p.url || '',
          mediaUrls: p.mediaUrls,
          photoLayout: p.photoLayout,
          thumbnail: p.thumbnail,
          caption: p.caption || '',
          time: Number(p.time || 0),
          visibility: p.visibility,
          isReel: Boolean(p.isReel || p.type === 'reel'),
          feeling: p.feeling,
          location: p.location,
          reelAudio: p.reelAudio,
          author: resolvedAuthor,
          likesCount: Number(p.likesCount || 0),
          commentsCount: Number(p.commentsCount || 0),
        }));

      if (enrichedPosts.length > 0) {
        appendFeedCards(allFeedEl, enrichedPosts, myUid || '', { includeReels: false });
        observeProfileFeedVideos(allFeedEl);
      } else {
        allFeedEl.innerHTML = `<p class="text-center text-[var(--sy-text-muted)] text-xs py-10 font-semibold">No posts yet.</p>`;
      }
    }

    // Separate Photos (flattened incl. dual/multi photos), Reels, and Long Videos
    const photoItems: Array<{ postId: string; url: string }> = [];
    const reels: Array<[string, Partial<PostRecord>]> = [];
    const videos: Array<[string, Partial<PostRecord>]> = [];

    visibleEntries.forEach(([id, p]) => {
      const postType = (p.type || 'text') as PostRecord['type'];
      const isReel = isReelPost({ isReel: p.isReel, type: postType });
      const cleanUrl = sanitizeUrl(p.url);
      if (isReel && cleanUrl) {
        reels.push([id, p]);
      } else if (postType === 'video' && cleanUrl) {
        videos.push([id, p]);
      } else if (postType === 'image') {
        const multi = (p.mediaUrls || []).map((u) => sanitizeUrl(u)).filter((u): u is string => Boolean(u));
        if (multi.length > 0) {
          multi.forEach((u) => photoItems.push({ postId: id, url: u }));
        } else if (cleanUrl) {
          photoItems.push({ postId: id, url: cleanUrl });
        }
      }
    });

    // 2. PHOTOS TAB (Pic 5 Bento Mosaic: first photo 2x2 hero, next 2 stacked right, rest 3-col square)
    const allPhotoUrls = photoItems.map((item) => item.url);
    photosGrid.innerHTML = photoItems.length
      ? photoItems
          .map(
            (item, idx) => `
            <button type="button" data-prof-photo-idx="${idx}" class="${idx === 0 ? 'sy-bento-hero' : 'aspect-square'} bg-[var(--sy-surface-muted)] overflow-hidden rounded-2xl block w-full h-full active:scale-[0.98] transition">
              <img src="${escapeHtml(item.url)}" alt="" loading="lazy" class="w-full h-full object-cover">
            </button>`,
          )
          .join('')
      : `<p class="col-span-3 text-center text-[var(--sy-text-muted)] text-xs py-8 font-semibold">No photos yet.</p>`;

    photosGrid.querySelectorAll<HTMLButtonElement>('[data-prof-photo-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Math.max(0, Number(btn.dataset.profPhotoIdx || 0));
        openPhotoGalleryPreview(allPhotoUrls, idx);
      });
    });

    // 3. REELS TAB (Facebook-style 3-column 9:16 tiles with bright white play icon + real view count)
    if (reelsCountLabel) {
      reelsCountLabel.textContent = `${reels.length} ${reels.length === 1 ? 'reel' : 'reels'}`;
    }
    if (reelsGrid) {
      reelsGrid.innerHTML = reels.length
        ? reels
            .map(([id, p]) => {
              const videoUrl = sanitizeUrl(p.url);
              const thumb = sanitizeUrl(p.thumbnail) || deriveVideoThumbnailUrl(videoUrl);
              const compositeKey = `${uid}_${id}`;
              const initialViews = getEffectivePostViewCount(
                compositeKey,
                Number((p as { viewsCount?: number }).viewsCount || 0),
              );
              return `
                <button type="button" data-prof-reel-id="${escapeHtml(id)}" class="aspect-[9/16] bg-zinc-950 overflow-hidden rounded-xl relative block w-full active:scale-[0.98] transition">
                  ${
                    thumb
                      ? `<img src="${escapeHtml(thumb)}" alt="" loading="lazy" class="w-full h-full object-cover">`
                      : `<video src="${escapeHtml(videoUrl)}" class="w-full h-full object-cover" muted preload="metadata" playsinline></video>`
                  }
                  <div class="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/90 via-black/45 to-transparent pointer-events-none"></div>
                  <span class="sy-keep-white absolute bottom-2 left-2 flex items-center gap-1.5 text-white text-[12px] font-bold tracking-tight tabular-nums pointer-events-none" style="text-shadow:0 1px 4px rgba(0,0,0,0.9)">
                    <i class="sy-keep-white fas fa-play text-[10px] text-white"></i>
                    <span class="sy-keep-white" data-prof-views="${escapeHtml(compositeKey)}">${escapeHtml(formatProfileCompactCount(initialViews))}</span>
                  </span>
                </button>`;
            })
            .join('')
        : `<p class="col-span-3 text-center text-[var(--sy-text-muted)] text-xs py-8 font-semibold">No reels yet.</p>`;

      reelsGrid.querySelectorAll<HTMLButtonElement>('[data-prof-reel-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.profReelId;
          if (id) void openReelFromHomeShelf(id, uid);
        });
      });
    }

    // 4. VIDEOS TAB (Clean edge-rounded video overlay: caption, reactions beside views, duration — no footer card or timestamp)
    if (videosCountLabel) {
      videosCountLabel.textContent = `${videos.length} ${videos.length === 1 ? 'video' : 'videos'}`;
    }
    videosGrid.innerHTML = videos.length
      ? videos
          .map(([id, p]) => {
            const videoUrl = sanitizeUrl(p.url);
            const thumb = sanitizeUrl(p.thumbnail) || deriveVideoThumbnailUrl(videoUrl);
            const rawDuration = (p as { durationSec?: number; duration?: number }).durationSec ?? (p as { duration?: number }).duration;
            const durationText = formatProfileVideoDuration(rawDuration) || 'HD';
            const captionText = (p.caption || '').trim();
            const compositeKey = `${uid}_${id}`;
            const initialLikes = Number(p.likesCount || 0);
            const initialViews = Number((p as { viewsCount?: number }).viewsCount || 0);
            return `
              <button type="button" data-prof-video-id="${escapeHtml(id)}" data-prof-video-url="${escapeHtml(videoUrl)}" data-prof-video-thumb="${escapeHtml(thumb)}" class="relative aspect-video w-full text-left rounded-2xl overflow-hidden bg-zinc-950 block active:scale-[0.99] transition">
                ${
                  thumb
                    ? `<img src="${escapeHtml(thumb)}" alt="" loading="lazy" class="w-full h-full object-cover">`
                    : `<video src="${escapeHtml(videoUrl)}" class="w-full h-full object-cover" muted preload="metadata" playsinline></video>`
                }
                <span class="sy-keep-white absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-black/70 backdrop-blur-sm text-white text-[11px] font-bold tracking-wide tabular-nums pointer-events-none">${escapeHtml(durationText)}</span>
                <div class="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/90 via-black/45 to-transparent pointer-events-none"></div>
                <div class="sy-keep-white absolute inset-x-0 bottom-0 px-3 pb-2.5 pt-4 flex items-end justify-between gap-2.5 pointer-events-none" style="text-shadow:0 1px 4px rgba(0,0,0,0.9)">
                  <p class="sy-keep-white text-[13px] font-bold text-white line-clamp-1 flex-1 min-w-0">${escapeHtml(captionText)}</p>
                  <div class="sy-keep-white flex items-center gap-2.5 shrink-0 text-[11.5px] font-bold text-white tabular-nums">
                    <span class="sy-keep-white inline-flex items-center gap-1"><i class="fas fa-heart text-[10px] text-rose-400"></i><span class="sy-keep-white" data-prof-likes="${escapeHtml(compositeKey)}">${escapeHtml(formatProfileCompactCount(initialLikes))}</span></span>
                    <span class="sy-keep-white inline-flex items-center gap-1"><i class="sy-keep-white fas fa-eye text-[10px] text-white"></i><span class="sy-keep-white" data-prof-views="${escapeHtml(compositeKey)}">${escapeHtml(formatProfileCompactCount(initialViews))}</span></span>
                  </div>
                </div>
              </button>`;
          })
          .join('')
      : `<p class="text-center text-[var(--sy-text-muted)] text-xs py-8 font-semibold">No videos yet.</p>`;

    videosGrid.querySelectorAll<HTMLButtonElement>('[data-prof-video-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.profVideoId || '';
        const videoUrl = btn.dataset.profVideoUrl || '';
        const thumb = btn.dataset.profVideoThumb || '';
        pauseAllFeedVideos();
        if (id) recordPostView(id, uid);
        if (videoUrl) {
          openFullscreenVideoPreview(videoUrl, thumb);
        } else if (id) {
          void openPostDetail(id, uid);
        }
      });
    });

    hydrateProfileMediaCounts(
      uid,
      reels.map(([id]) => id),
      videos.map(([id]) => id),
    );
  } catch (err) {
    console.warn('Error loading profile posts:', err);
  }
}

type ProfileSubTab = 'all' | 'photos' | 'reels' | 'videos' | 'details';

function applyProfilePillTabUi(prefix: 'prof' | 'up', tab: ProfileSubTab): void {
  const tabs: ProfileSubTab[] = ['all', 'photos', 'reels', 'videos', 'details'];
  tabs.forEach((key) => {
    const btn = document.getElementById(`${prefix}-tab-${key}-btn`);
    const isActive = key === tab;
    btn?.classList.toggle('bg-blue-600', isActive);
    btn?.classList.toggle('text-white', isActive);
    btn?.classList.toggle('shadow-sm', isActive);
    btn?.classList.toggle('bg-[var(--sy-surface-muted)]', !isActive);
    btn?.classList.toggle('text-[var(--sy-text-secondary)]', !isActive);
    document.getElementById(`${prefix}-${key}-section`)?.classList.toggle('hidden', !isActive);
  });
}

export function switchProfileSubTab(tab: ProfileSubTab): void {
  applyProfilePillTabUi('prof', tab);
}

export function switchUpProfileSubTab(tab: ProfileSubTab): void {
  applyProfilePillTabUi('up', tab);
}

export function openMyUserProfile(): void {
  void switchTab('profile');
}

export async function shareMyProfileLink(): Promise<void> {
  await shareProfileObject(appState.myData);
}

export async function shareViewedProfileLink(): Promise<void> {
  const user = appState.viewingProfileUserObj;
  const uid = appState.viewingProfileUid;
  if (user) {
    await shareProfileObject(user);
    return;
  }
  if (!uid) return;
  await shareProfileObject({ name: 'Profile', username: '', uid, pfp: '', bio: '' });
}

export function closeUserProfileModal(): void {
  profileViewToken += 1;
  document.getElementById('modal-user-profile')?.classList.add('hidden');
  document.getElementById('up-buttons-container')?.classList.remove('hidden');
  appState.listeners.unregister('profile:up-following');
  appState.listeners.unregister('profile:up-followers');
  appState.listeners.unregister('profile:am-following');
  appState.viewingProfileUid = null;
  appState.viewingProfileUserObj = null;
  applyStoryRingToElement(document.getElementById('up-img-ring'), '', 'profile');
  const allFeed = document.getElementById('up-all-posts-feed');
  const photosGrid = document.getElementById('up-posts-grid');
  const reelsGrid = document.getElementById('up-reels-grid');
  const videosGrid = document.getElementById('up-videos-grid');
  if (allFeed) allFeed.innerHTML = '';
  if (photosGrid) photosGrid.innerHTML = '';
  if (reelsGrid) reelsGrid.innerHTML = '';
  if (videosGrid) videosGrid.innerHTML = '';
  if (appState.currentTab === 'reels') {
    (window as unknown as { resumeActiveReelIfVisible?: () => void }).resumeActiveReelIfVisible?.();
  }
}

export async function viewUserProfile(targetUid: string): Promise<void> {
  pauseAllFeedVideos();
  const myUid = appState.myData?.uid;
  if (!targetUid || targetUid === myUid) {
    openMyUserProfile();
    return;
  }

  const token = ++profileViewToken;
  appState.viewingProfileUid = targetUid;
  appState.viewingProfileUserObj = null;

  appState.listeners.unregister('profile:up-following');
  appState.listeners.unregister('profile:up-followers');
  appState.listeners.unregister('profile:am-following');

  const modal = document.getElementById('modal-user-profile');
  if (!modal) return;

  const nameEl = document.getElementById('up-name');
  const userEl = document.getElementById('up-username');
  const bioEl = document.getElementById('up-bio');
  const imgEl = document.getElementById('up-img') as HTMLImageElement | null;
  const phoneEl = document.getElementById('up-phone');
  const emailEl = document.getElementById('up-email');
  const channelBtn = document.getElementById('up-channel-btn') as HTMLAnchorElement | null;
  const followingCountEl = document.getElementById('up-following-count');
  const followersCountEl = document.getElementById('up-followers-count');
  const postsCountEl = document.getElementById('up-posts-count');
  const allFeed = document.getElementById('up-all-posts-feed');
  const photosGrid = document.getElementById('up-posts-grid');
  const reelsGrid = document.getElementById('up-reels-grid');
  const videosGrid = document.getElementById('up-videos-grid');

  // Paint immediately from memory cache if available so there is zero flash
  const cachedProfile = appState.usersCache.get(targetUid);
  if (cachedProfile && cachedProfile.name) {
    if (nameEl) {
      nameEl.classList.add('inline-flex', 'items-center', 'min-w-0', 'max-w-full');
      nameEl.innerHTML = `<span class="truncate leading-tight">${escapeHtml(cachedProfile.name)}</span>${cachedProfile.isVerified ? getVerifiedBadgeMarkup(18) : ''}`;
    }
    if (userEl) userEl.textContent = `@${cachedProfile.username}`;
    if (bioEl) bioEl.innerHTML = cachedProfile.bio ? linkifyText(cachedProfile.bio) : '';
    if (imgEl) imgEl.src = sanitizeUrl(cachedProfile.pfp, buildAvatarFallback(cachedProfile.name));
    applyCoverPhotoLayout('up', sanitizeUrl(cachedProfile.coverPhoto));
  } else {
    if (nameEl) nameEl.textContent = '';
    if (userEl) userEl.textContent = '';
    if (bioEl) bioEl.textContent = '';
    if (imgEl) imgEl.src = buildAvatarFallback('');
    applyCoverPhotoLayout('up', '');
  }
  applyStoryRingToElement(document.getElementById('up-img-ring'), '', 'profile');
  if (phoneEl) phoneEl.textContent = 'Hidden';
  if (emailEl) emailEl.textContent = 'Hidden';
  if (followingCountEl) followingCountEl.textContent = '0';
  if (followersCountEl) followersCountEl.textContent = '0';
  if (postsCountEl) postsCountEl.textContent = '0';
  channelBtn?.classList.add('hidden');
  if (allFeed) allFeed.innerHTML = `<div class="py-10 flex justify-center"><span class="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></span></div>`;
  if (photosGrid) photosGrid.innerHTML = '';
  if (reelsGrid) reelsGrid.innerHTML = '';
  if (videosGrid) videosGrid.innerHTML = '';
  switchUpProfileSubTab('all');

  modal.classList.remove('hidden');

  let userObj: UserProfile | null = null;
  if (targetUid === 'nexgen_broadcast' || targetUid === 'nexgen_officials') {
    const cfg = appState.broadcastConfig;
    userObj = {
      uid: 'nexgen_officials',
      name: cfg.name,
      username: cfg.username,
      bio: cfg.bio,
      pfp: cfg.pfp || BRAND_FALLBACK_ICON,
      phone: cfg.phone,
      email: cfg.email,
      phoneVisibility: 'public',
      emailVisibility: 'public',
      isVerified: cfg.isVerified,
      channelLink: cfg.channelLink,
      joined: Date.now(),
    };
  } else {
    userObj = await getCachedUserProfile(targetUid, { forceRefresh: true });
  }

  if (token !== profileViewToken) return;

  const buttonsEl = document.getElementById('up-buttons-container');
  const tabsBarEl = document.getElementById('up-tabs-bar');
  const notFoundEl = document.getElementById('up-not-found-state');
  const allSecEl = document.getElementById('up-all-section');
  const photosSecEl = document.getElementById('up-photos-section');
  const reelsSecEl = document.getElementById('up-reels-section');
  const videosSecEl = document.getElementById('up-videos-section');
  const detailsSecEl = document.getElementById('up-details-section');

  if (!userObj) {
    appState.usersCache.invalidate(targetUid);
    if (nameEl) {
      nameEl.classList.add('inline-flex', 'items-center', 'min-w-0', 'max-w-full');
      nameEl.innerHTML = `<span class="truncate leading-tight">Account Not Found</span>`;
    }
    if (userEl) userEl.textContent = '';
    if (bioEl) bioEl.textContent = '';
    if (imgEl) imgEl.src = buildAvatarFallback('?');
    applyCoverPhotoLayout('up', '');
    applyStoryRingToElement(document.getElementById('up-img-ring'), '', 'profile');
    if (followingCountEl) followingCountEl.textContent = '0';
    if (followersCountEl) followersCountEl.textContent = '0';
    if (postsCountEl) postsCountEl.textContent = '0';
    buttonsEl?.classList.add('hidden');
    tabsBarEl?.classList.add('hidden');
    allSecEl?.classList.add('hidden');
    photosSecEl?.classList.add('hidden');
    reelsSecEl?.classList.add('hidden');
    videosSecEl?.classList.add('hidden');
    detailsSecEl?.classList.add('hidden');
    notFoundEl?.classList.remove('hidden');
    return;
  }

  buttonsEl?.classList.remove('hidden');
  tabsBarEl?.classList.remove('hidden');
  notFoundEl?.classList.add('hidden');

  appState.viewingProfileUserObj = userObj;

  if (nameEl) {
    nameEl.classList.add('inline-flex', 'items-center', 'min-w-0', 'max-w-full');
    nameEl.innerHTML = `<span class="truncate leading-tight">${escapeHtml(userObj.name)}</span>${userObj.isVerified ? getVerifiedBadgeMarkup(18) : ''}`;
  }
  if (userEl) userEl.textContent = `@${userObj.username}`;
  if (bioEl) bioEl.innerHTML = userObj.bio ? linkifyText(userObj.bio) : 'No bio yet.';
  if (imgEl) imgEl.src = sanitizeUrl(userObj.pfp, buildAvatarFallback(userObj.name));
  applyStoryRingToElement(document.getElementById('up-img-ring'), userObj.uid, 'profile');
  void hydrateProfileStoryRing(userObj.uid, () => token === profileViewToken);
  const safeCover = sanitizeUrl(userObj.coverPhoto);
  applyCoverPhotoLayout('up', safeCover);

  const isOwner = Boolean(myUid && myUid === userObj.uid);
  const phoneVis: ProfileVisibility = userObj.phoneVisibility || 'private';
  const emailVis: ProfileVisibility = userObj.emailVisibility || 'private';
  const needsContactCheck = !isOwner && (phoneVis === 'contacts' || emailVis === 'contacts');
  const isContact = needsContactCheck ? await checkIsProfileContact(myUid, userObj.uid) : false;
  if (token !== profileViewToken) return;

  const canSeePhone = canViewerAccessVisibility({ visibility: phoneVis, isOwner, isContact });
  const canSeeEmail = canViewerAccessVisibility({ visibility: emailVis, isOwner, isContact });
  if (phoneEl) {
    phoneEl.textContent = canSeePhone ? userObj.phone || 'Not set' : 'Hidden';
  }
  if (emailEl) {
    emailEl.textContent = canSeeEmail ? userObj.email || 'Not set' : 'Hidden';
  }

  if (channelBtn) {
    const link = sanitizeUrl(userObj.channelLink);
    channelBtn.classList.toggle('hidden', !link);
    if (link) channelBtn.href = link;
  }

  const realUid = userObj.uid;
  const unsubFollowing = onValue(ref(rtdb, `follows/${realUid}`), (snap) => {
    if (token !== profileViewToken) return;
    const el = document.getElementById('up-following-count');
    if (el) el.textContent = String(snap.exists() ? Object.keys(snap.val() || {}).length : 0);
  });
  appState.listeners.register('profile:up-following', unsubFollowing);

  const unsubFollowers = onValue(ref(rtdb, `followers/${realUid}`), (snap) => {
    if (token !== profileViewToken) return;
    const el = document.getElementById('up-followers-count');
    if (el) el.textContent = String(snap.exists() ? Object.keys(snap.val() || {}).length : 0);
  });
  appState.listeners.register('profile:up-followers', unsubFollowers);

  if (myUid) {
    const unsubAmFollowing = onValue(ref(rtdb, `follows/${myUid}/${realUid}`), (snap) => {
      if (token !== profileViewToken) return;
      const btn = document.getElementById('up-follow-btn');
      if (!btn) return;
      if (snap.exists()) {
        btn.innerHTML = '<i class="fas fa-user-check text-blue-500"></i> Following';
        btn.classList.remove('bg-blue-600', 'hover:bg-blue-700', 'text-white');
        btn.classList.add('bg-[var(--sy-surface)]', 'text-[var(--sy-text)]', 'border', 'border-[var(--sy-border)]');
      } else {
        btn.innerHTML = '<i class="fas fa-user-plus"></i> Follow';
        btn.classList.add('bg-blue-600', 'hover:bg-blue-700', 'text-white');
        btn.classList.remove('bg-[var(--sy-surface)]', 'text-[var(--sy-text)]', 'border', 'border-[var(--sy-border)]');
      }
    });
    appState.listeners.register('profile:am-following', unsubAmFollowing);
  }

  void loadProfilePosts(realUid, 'up', 'up-posts-count', userObj, token);
}

export async function toggleFollowUser(): Promise<void> {
  const myUid = appState.myData?.uid;
  const target = appState.viewingProfileUserObj;
  if (!myUid || !target) return;

  await runLockedAction(`follow:${target.uid}`, async () => {
    const followRef = ref(rtdb, `follows/${myUid}/${target.uid}`);
    const followerRef = ref(rtdb, `followers/${target.uid}/${myUid}`);
    const snap = await get(followRef);
    if (snap.exists()) {
      appState.followingUidSet.delete(target.uid);
      syncFollowStateAcrossUI(target.uid);
      await Promise.all([remove(followRef), remove(followerRef)]);
      showToast(`Unfollowed ${target.name}`, 'info');
    } else {
      appState.followingUidSet.add(target.uid);
      syncFollowStateAcrossUI(target.uid);
      await Promise.all([set(followRef, true), set(followerRef, true)]);
      showToast(`Following ${target.name}`, 'success');
      if (target.uid !== myUid) {
        void pushAppNotification({
          recipientUid: target.uid,
          type: 'follow',
          title: 'New Follower',
          body: `${appState.myData?.name || 'Someone'} started following you.`,
          targetId: myUid,
        });
      }
    }
  });
}

export function profileStartChat(): void {
  const target = appState.viewingProfileUserObj;
  if (!target) return;
  closeUserProfileModal();
  const partnerId = target.uid === 'nexgen_officials' ? 'nexgen_broadcast' : target.uid;
  profileHooks.onStartChat?.(partnerId, target.name, target.pfp);
}

export function openReportFromProfile(): void {
  const target = appState.viewingProfileUserObj;
  closeUserProfileModal();
  openReportPage('user', target ? `@${target.username}` : '');
}

export function openEditInfoModal(): void {
  const user = appState.myData;
  if (!user) return;
  (document.getElementById('edit-name-input') as HTMLInputElement).value = user.name || '';
  (document.getElementById('edit-username-input') as HTMLInputElement).value = user.username || '';
  (document.getElementById('edit-bio-input') as HTMLTextAreaElement).value = user.bio || '';
  (document.getElementById('edit-phone-input') as HTMLInputElement).value = user.phone || '';
  document.getElementById('edit-username-error')?.classList.add('hidden');
  document.getElementById('edit-phone-error')?.classList.add('hidden');
  openBottomSheet('sheet-edit-info');
}

export async function saveEditedInfo(): Promise<void> {
  const user = appState.myData;
  if (!user) return;
  if (!requireOnline()) return;

  const name = (document.getElementById('edit-name-input') as HTMLInputElement).value.trim();
  const username = (document.getElementById('edit-username-input') as HTMLInputElement).value.trim().toLowerCase();
  const bio = (document.getElementById('edit-bio-input') as HTMLTextAreaElement).value.trim();
  const rawPhone = (document.getElementById('edit-phone-input') as HTMLInputElement).value.trim();
  const normalizedPhone = rawPhone ? rawPhone.replace(/[\s\-()]/g, '') : '';

  const uErr = document.getElementById('edit-username-error');
  const pErr = document.getElementById('edit-phone-error');
  uErr?.classList.add('hidden');
  pErr?.classList.add('hidden');

  const usernameCheck = validateUsernameFormat(username);
  if (!name || !usernameCheck.valid) {
    if (uErr) {
      uErr.textContent = usernameCheck.error || 'Enter a valid name and username.';
      uErr.classList.remove('hidden');
    }
    return;
  }

  if (normalizedPhone && normalizedPhone !== (user.phone || '') && !/^\+[1-9]\d{6,14}$/.test(normalizedPhone)) {
    if (pErr) {
      pErr.textContent = 'Enter a valid phone number with country code (e.g. +8801712345678).';
      pErr.classList.remove('hidden');
    }
    return;
  }

  const now = Date.now();
  const updates: Record<string, unknown> = {
    [`users/${user.uid}/name`]: name,
    [`users/${user.uid}/bio`]: bio,
  };

  if (username !== user.username) {
    const cooldownMs = 14 * 24 * 60 * 60 * 1000;
    if (user.usernameChangedAt && now - user.usernameChangedAt < cooldownMs) {
      if (uErr) {
        uErr.textContent = 'Username can only be changed once every 14 days.';
        uErr.classList.remove('hidden');
      }
      return;
    }
    const existing = await get(ref(rtdb, `username_index/${username}`));
    if (existing.exists() && existing.val() !== user.uid) {
      if (uErr) {
        uErr.textContent = 'Username already taken.';
        uErr.classList.remove('hidden');
      }
      return;
    }
    if (user.username) updates[`username_index/${user.username}`] = null;
    updates[`username_index/${username}`] = user.uid;
    updates[`users/${user.uid}/username`] = username;
    updates[`users/${user.uid}/usernameChangedAt`] = now;
  }

  let nextPhone = user.phone || '';
  if (normalizedPhone && normalizedPhone !== (user.phone || '')) {
    const existingPhone = await get(ref(rtdb, `phone_index/${normalizedPhone}`));
    if (existingPhone.exists() && existingPhone.val() !== user.uid) {
      if (pErr) {
        pErr.textContent = 'This phone number is already linked to another account.';
        pErr.classList.remove('hidden');
      }
      return;
    }
    if (user.phone) {
      updates[`phone_index/${user.phone}`] = null;
    }
    updates[`phone_index/${normalizedPhone}`] = user.uid;
    updates[`users/${user.uid}/phone`] = normalizedPhone;
    updates[`users/${user.uid}/phoneChangedAt`] = now;
    nextPhone = normalizedPhone;
  }

  try {
    await update(ref(rtdb), updates);
  } catch (err) {
    console.warn('[RTDB denied] saveEditedInfo:', err);
    showToast('Unable to save profile changes right now.', 'error');
    return;
  }

  user.name = name;
  user.username = username;
  user.bio = bio;
  user.phone = nextPhone;
  writeMeCache(user);

  syncDrawerProfileCard();
  loadMyProfile();
  syncTelegramSettingsOverview();
  void syncAuthorIdentityToOwnPosts(user);
  closeBottomSheet('sheet-edit-info');
  showToast('Profile info updated!', 'success');
}

// =========================================================================
// TELEGRAM-STYLE 1-BY-1 ACCOUNT FIELD SHEETS
// =========================================================================

let usernameCheckTimer: ReturnType<typeof setTimeout> | null = null;
let usernameCheckSeq = 0;
let lastUsernameCheckState: 'idle' | 'checking' | 'available' | 'same' | 'taken' | 'invalid' = 'idle';

function setUsernameLiveStatus(
  text: string,
  tone: 'muted' | 'green' | 'red' | 'amber',
): void {
  const el = document.getElementById('single-username-status');
  if (!el) return;
  el.textContent = text;
  el.className =
    tone === 'green'
      ? 'text-[11px] font-bold mt-2 min-h-[16px] text-emerald-500'
      : tone === 'red'
        ? 'text-[11px] font-bold mt-2 min-h-[16px] text-rose-500'
        : tone === 'amber'
          ? 'text-[11px] font-bold mt-2 min-h-[16px] text-amber-500'
          : 'text-[11px] font-bold mt-2 min-h-[16px] text-[var(--sy-text-muted)]';
}

export function checkUsernameAvailabilityLive(rawValue: string): void {
  const user = appState.myData;
  if (!user) return;
  const check = validateUsernameFormat(rawValue);
  const clean = check.clean;
  if (usernameCheckTimer) {
    clearTimeout(usernameCheckTimer);
    usernameCheckTimer = null;
  }

  if (!check.valid) {
    lastUsernameCheckState = 'invalid';
    setUsernameLiveStatus(check.error || 'Invalid username format.', clean ? 'red' : 'muted');
    return;
  }
  if (clean === (user.username || '').toLowerCase()) {
    lastUsernameCheckState = 'same';
    setUsernameLiveStatus('This is your current username.', 'muted');
    return;
  }

  const seq = ++usernameCheckSeq;
  lastUsernameCheckState = 'checking';
  setUsernameLiveStatus('Checking availability...', 'amber');

  usernameCheckTimer = setTimeout(async () => {
    try {
      const snap = await get(ref(rtdb, `username_index/${clean}`));
      if (seq !== usernameCheckSeq) return;
      if (snap.exists() && snap.val() !== user.uid) {
        lastUsernameCheckState = 'taken';
        setUsernameLiveStatus(`@${clean} is already taken.`, 'red');
      } else {
        lastUsernameCheckState = 'available';
        setUsernameLiveStatus(`@${clean} is available!`, 'green');
      }
    } catch {
      if (seq !== usernameCheckSeq) return;
      lastUsernameCheckState = 'idle';
      setUsernameLiveStatus('Could not check right now. Tap Save to verify.', 'muted');
    }
  }, 320);
}

export function openAccountFieldSheet(field: 'name' | 'username' | 'bio' | 'phone'): void {
  const user = appState.myData;
  if (!user) return;
  if (field === 'name') {
    const input = document.getElementById('single-name-input') as HTMLInputElement | null;
    if (input) input.value = user.name || '';
    document.getElementById('single-name-error')?.classList.add('hidden');
    openBottomSheet('sheet-edit-name');
    setTimeout(() => input?.focus(), 60);
    return;
  }
  if (field === 'username') {
    const input = document.getElementById('single-username-input') as HTMLInputElement | null;
    if (input) input.value = user.username || '';
    lastUsernameCheckState = 'same';
    setUsernameLiveStatus('This is your current username.', 'muted');
    openBottomSheet('sheet-edit-username');
    setTimeout(() => input?.focus(), 60);
    return;
  }
  if (field === 'bio') {
    const input = document.getElementById('single-bio-input') as HTMLTextAreaElement | null;
    if (input) input.value = user.bio || '';
    document.getElementById('single-bio-error')?.classList.add('hidden');
    openBottomSheet('sheet-edit-bio');
    setTimeout(() => input?.focus(), 60);
    return;
  }
  const input = document.getElementById('single-phone-input') as HTMLInputElement | null;
  if (input) input.value = user.phone || '';
  document.getElementById('single-phone-error')?.classList.add('hidden');
  openBottomSheet('sheet-edit-phone');
  setTimeout(() => input?.focus(), 60);
}

export async function saveAccountSingleField(field: 'name' | 'username' | 'bio' | 'phone'): Promise<void> {
  const user = appState.myData;
  if (!user || !requireOnline()) return;

  const setErr = (id: string, msg: string | null) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (msg) {
      el.textContent = msg;
      el.classList.remove('hidden');
    } else {
      el.textContent = '';
      el.classList.add('hidden');
    }
  };

  if (field === 'name') {
    const name = ((document.getElementById('single-name-input') as HTMLInputElement | null)?.value || '').trim();
    setErr('single-name-error', null);
    if (!name) {
      setErr('single-name-error', 'Name cannot be empty.');
      return;
    }
    await runLockedAction('account:edit-name', async () => {
      try {
        await update(ref(rtdb, `users/${user.uid}`), { name });
        user.name = name;
        writeMeCache(user);
        syncDrawerProfileCard();
        loadMyProfile();
        syncTelegramSettingsOverview();
        void syncAuthorIdentityToOwnPosts(user);
        closeBottomSheet('sheet-edit-name');
        showToast('Name updated!', 'success');
      } catch {
        setErr('single-name-error', 'Unable to update name right now.');
      }
    });
    return;
  }

  if (field === 'bio') {
    const bio = ((document.getElementById('single-bio-input') as HTMLTextAreaElement | null)?.value || '').trim();
    setErr('single-bio-error', null);
    await runLockedAction('account:edit-bio', async () => {
      try {
        await update(ref(rtdb, `users/${user.uid}`), { bio });
        user.bio = bio;
        writeMeCache(user);
        loadMyProfile();
        syncTelegramSettingsOverview();
        closeBottomSheet('sheet-edit-bio');
        showToast('Bio updated!', 'success');
      } catch {
        setErr('single-bio-error', 'Unable to update bio right now.');
      }
    });
    return;
  }

  if (field === 'username') {
    const raw = (document.getElementById('single-username-input') as HTMLInputElement | null)?.value || '';
    const check = validateUsernameFormat(raw);
    const username = check.clean;
    if (!check.valid) {
      lastUsernameCheckState = 'invalid';
      setUsernameLiveStatus(check.error || 'Invalid username format.', 'red');
      return;
    }
    if (username === (user.username || '').toLowerCase()) {
      closeBottomSheet('sheet-edit-username');
      return;
    }
    if (lastUsernameCheckState === 'taken') {
      setUsernameLiveStatus(`@${username} is already taken.`, 'red');
      return;
    }
    const now = Date.now();
    const cooldownMs = 14 * 24 * 60 * 60 * 1000;
    if (user.usernameChangedAt && now - user.usernameChangedAt < cooldownMs) {
      setUsernameLiveStatus('Username can only be changed once every 14 days.', 'red');
      return;
    }
    await runLockedAction('account:edit-username', async () => {
      try {
        const existing = await get(ref(rtdb, `username_index/${username}`));
        if (existing.exists() && existing.val() !== user.uid) {
          lastUsernameCheckState = 'taken';
          setUsernameLiveStatus(`@${username} is already taken.`, 'red');
          return;
        }
        const updates: Record<string, unknown> = {
          [`username_index/${username}`]: user.uid,
          [`users/${user.uid}/username`]: username,
          [`users/${user.uid}/usernameChangedAt`]: now,
        };
        if (user.username) updates[`username_index/${user.username}`] = null;
        await update(ref(rtdb), updates);
        user.username = username;
        user.usernameChangedAt = now;
        writeMeCache(user);
        syncDrawerProfileCard();
        loadMyProfile();
        syncTelegramSettingsOverview();
        void syncAuthorIdentityToOwnPosts(user);
        closeBottomSheet('sheet-edit-username');
        showToast('Username updated!', 'success');
      } catch {
        setUsernameLiveStatus('Unable to update username right now.', 'red');
      }
    });
    return;
  }

  // phone
  const rawPhone = ((document.getElementById('single-phone-input') as HTMLInputElement | null)?.value || '').trim();
  const normalizedPhone = rawPhone ? rawPhone.replace(/[\s\-()]/g, '') : '';
  setErr('single-phone-error', null);
  if (!normalizedPhone || !/^\+[1-9]\d{6,14}$/.test(normalizedPhone)) {
    setErr('single-phone-error', 'Enter a valid phone number with country code (e.g. +8801712345678).');
    return;
  }
  if (normalizedPhone === (user.phone || '')) {
    closeBottomSheet('sheet-edit-phone');
    return;
  }
  await runLockedAction('account:edit-phone', async () => {
    try {
      const existingPhone = await get(ref(rtdb, `phone_index/${normalizedPhone}`));
      if (existingPhone.exists() && existingPhone.val() !== user.uid) {
        setErr('single-phone-error', 'This phone number is already linked to another account.');
        return;
      }
      const updates: Record<string, unknown> = {
        [`phone_index/${normalizedPhone}`]: user.uid,
        [`users/${user.uid}/phone`]: normalizedPhone,
        [`users/${user.uid}/phoneChangedAt`]: Date.now(),
      };
      if (user.phone) updates[`phone_index/${user.phone}`] = null;
      await update(ref(rtdb), updates);
      user.phone = normalizedPhone;
      writeMeCache(user);
      loadMyProfile();
      syncTelegramSettingsOverview();
      closeBottomSheet('sheet-edit-phone');
      showToast('Phone number updated!', 'success');
    } catch {
      setErr('single-phone-error', 'Unable to update phone number right now.');
    }
  });
}

// =========================================================================
// 2-STEP ACCOUNT EMAIL + VERIFICATION OTP SHEET (Settings → Account → Email)
// =========================================================================

let pendingAccountEmailInput = '';
let accountEmailOtpBoxesBound = false;

function getAccountEmailOtpBoxes(): HTMLInputElement[] {
  return Array.from(
    document.querySelectorAll<HTMLInputElement>('#account-email-otp-boxes input[data-account-otp-idx]'),
  ).sort((a, b) => Number(a.dataset.accountOtpIdx || 0) - Number(b.dataset.accountOtpIdx || 0));
}

function syncHiddenAccountEmailOtp(): string {
  const boxes = getAccountEmailOtpBoxes();
  const hidden = document.getElementById('account-email-otp-input') as HTMLInputElement | null;
  if (boxes.length === 0) return (hidden?.value || '').replace(/\D/g, '').trim();
  const code = boxes
    .map((b) => {
      const d = (b.value || '').replace(/\D/g, '').slice(0, 1);
      b.classList.toggle('filled', d.length === 1);
      return d;
    })
    .join('');
  if (hidden) hidden.value = code;
  return code;
}

function clearAccountEmailOtpBoxes(): void {
  getAccountEmailOtpBoxes().forEach((b) => {
    b.value = '';
    b.classList.remove('filled');
  });
  const hidden = document.getElementById('account-email-otp-input') as HTMLInputElement | null;
  if (hidden) hidden.value = '';
}

function formatEmailCooldownDuration(ms: number): string {
  const totalMinutes = Math.max(1, Math.ceil(ms / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  return `${minutes} min`;
}

function getLocalEmailChangeLockMs(user: {
  emailVerified?: boolean;
  emailVerifiedAt?: number;
  emailChangeAllowedAt?: number;
}): number {
  if (!user.emailVerified) return 0;
  const explicit = Number(user.emailChangeAllowedAt || 0);
  const derived = Number(user.emailVerifiedAt || 0) > 0 ? Number(user.emailVerifiedAt) + 72 * 60 * 60 * 1000 : 0;
  const unlockAt = Math.max(explicit, derived);
  return unlockAt > Date.now() ? unlockAt : 0;
}

function applyAccountOtpDigits(raw: string): void {
  const boxes = getAccountEmailOtpBoxes();
  const digits = (raw || '').replace(/\D/g, '').slice(0, 6);
  if (!digits || boxes.length === 0) return;
  boxes.forEach((b, i) => {
    b.value = digits[i] || '';
  });
  const focusIdx = Math.min(boxes.length - 1, digits.length);
  boxes[focusIdx]?.focus();
  const code = syncHiddenAccountEmailOtp();
  if (code.length === 6) {
    void submitAccountEmailVerifyOtp();
  }
}

export async function pasteAccountEmailOtp(): Promise<void> {
  try {
    const text = await navigator.clipboard?.readText?.();
    const digits = (text || '').replace(/\D/g, '').slice(0, 6);
    if (!digits) {
      showToast('No 6-digit code found in clipboard.', 'info');
      getAccountEmailOtpBoxes()[0]?.focus();
      return;
    }
    applyAccountOtpDigits(digits);
  } catch {
    showToast('Long-press the first box to paste your code.', 'info');
    getAccountEmailOtpBoxes()[0]?.focus();
  }
}

function bindAccountEmailOtpBoxes(): void {
  if (accountEmailOtpBoxesBound) return;
  const boxes = getAccountEmailOtpBoxes();
  if (boxes.length === 0) return;
  accountEmailOtpBoxesBound = true;

  boxes.forEach((box, idx) => {
    box.addEventListener('input', () => {
      const digits = (box.value || '').replace(/\D/g, '');
      if (digits.length > 1) {
        if (idx === 0 || digits.length >= 6) {
          applyAccountOtpDigits(digits);
          return;
        }
        digits
          .slice(0, 6 - idx)
          .split('')
          .forEach((d, offset) => {
            const target = boxes[idx + offset];
            if (target) target.value = d;
          });
        const nextFocus = Math.min(boxes.length - 1, idx + digits.length);
        boxes[nextFocus]?.focus();
      } else {
        box.value = digits;
        if (digits && idx < boxes.length - 1) {
          boxes[idx + 1]?.focus();
        }
      }
      const code = syncHiddenAccountEmailOtp();
      if (code.length === 6) {
        void submitAccountEmailVerifyOtp();
      }
    });

    box.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !box.value && idx > 0) {
        boxes[idx - 1]?.focus();
        boxes[idx - 1].value = '';
        syncHiddenAccountEmailOtp();
      } else if (e.key === 'ArrowLeft' && idx > 0) {
        boxes[idx - 1]?.focus();
      } else if (e.key === 'ArrowRight' && idx < boxes.length - 1) {
        boxes[idx + 1]?.focus();
      }
    });

    box.addEventListener('paste', (e) => {
      const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
      if (!pasted) return;
      e.preventDefault();
      applyAccountOtpDigits(pasted);
    });
  });
}

function setAccountEmailStep2View(
  mode: 'sending' | 'ready' | 'error' | 'success',
  email = '',
  errorMsg = '',
  errorMeta?: { code?: string },
): void {
  document.getElementById('account-email-sending-state')?.classList.toggle('hidden', mode !== 'sending');
  document.getElementById('account-email-send-failed')?.classList.toggle('hidden', mode !== 'error');
  document.getElementById('account-email-otp-area')?.classList.toggle('hidden', mode !== 'ready');
  document.getElementById('account-email-success-state')?.classList.toggle('hidden', mode !== 'success');

  if (mode === 'sending') {
    const targetEl = document.getElementById('account-email-sending-target');
    if (targetEl) {
      targetEl.innerHTML = email
        ? `Sending a 6-digit verification code to <strong data-i18n-skip class="text-[var(--sy-text)]">${escapeHtml(email)}</strong>...`
        : 'Sending a 6-digit verification code to your email...';
    }
  } else if (mode === 'error') {
    const titleEl = document.getElementById('account-email-send-failed-title');
    const msgEl = document.getElementById('account-email-send-failed-msg');
    const retryBtn = document.getElementById('btn-account-email-retry') as HTMLButtonElement | null;
    const isLimit = errorMeta?.code === 'OTP_DAILY_LIMIT' || errorMeta?.code === 'EMAIL_CHANGE_COOLDOWN';
    if (titleEl) {
      titleEl.textContent =
        errorMeta?.code === 'EMAIL_CHANGE_COOLDOWN'
          ? 'Email change locked'
          : errorMeta?.code === 'OTP_DAILY_LIMIT'
            ? 'Daily code limit reached'
            : 'Could not send code';
    }
    if (msgEl) msgEl.textContent = errorMsg || 'Unable to send verification code.';
    if (retryBtn) retryBtn.disabled = isLimit;
  } else if (mode === 'ready') {
    const statusEl = document.getElementById('account-email-step2-status');
    if (statusEl && email) {
      statusEl.innerHTML = `We sent a 6-digit code to <strong data-i18n-skip class="text-[var(--sy-text)]">${escapeHtml(email)}</strong>.`;
    }
    bindAccountEmailOtpBoxes();
    setTimeout(() => getAccountEmailOtpBoxes()[0]?.focus(), 80);
  } else if (mode === 'success') {
    const emailEl = document.getElementById('account-email-success-email');
    if (emailEl) emailEl.textContent = email;
  }
}

function setAccountEmailSheetStep(step: 1 | 2): void {
  document.getElementById('account-email-step-1')?.classList.toggle('hidden', step !== 1);
  document.getElementById('account-email-step-2')?.classList.toggle('hidden', step !== 2);
}

export function backToAccountEmailStep1(): void {
  setAccountEmailSheetStep(1);
  clearAccountEmailOtpBoxes();
  stopOtpResendTimer('btn-resend-account-email-otp', 'Resend 6-digit code');
  document.getElementById('account-email-step2-error')?.classList.add('hidden');
}

export function openAccountEmailSheet(): void {
  const user = appState.myData;
  if (!user) return;
  const current = getPublicEmail(user.email);
  const input = document.getElementById('account-email-input') as HTMLInputElement | null;
  const nextBtn = document.getElementById('btn-account-email-next') as HTMLButtonElement | null;
  const removeBtn = document.getElementById('btn-account-email-remove') as HTMLButtonElement | null;
  const banner = document.getElementById('account-email-cooldown-banner');
  const bannerText = document.getElementById('account-email-cooldown-text');

  if (input) input.value = current;
  clearAccountEmailOtpBoxes();
  bindAccountEmailOtpBoxes();
  document.getElementById('account-email-step1-error')?.classList.add('hidden');
  document.getElementById('account-email-step2-error')?.classList.add('hidden');
  stopOtpResendTimer('btn-resend-account-email-otp', 'Resend 6-digit code');

  const lockUntil = getLocalEmailChangeLockMs(user);
  const isLocked = lockUntil > Date.now();
  if (banner && bannerText) {
    banner.classList.toggle('hidden', !isLocked);
    if (isLocked) {
      bannerText.textContent = `Your email is verified and locked for security. You can change or remove it in ${formatEmailCooldownDuration(lockUntil - Date.now())}.`;
    }
  }
  if (input) input.disabled = isLocked;
  if (nextBtn) nextBtn.disabled = isLocked;
  if (removeBtn) {
    removeBtn.classList.toggle('hidden', !current || isLocked);
  }

  pendingAccountEmailInput = current;
  setAccountEmailSheetStep(1);
  openBottomSheet('sheet-account-email-verify');
  if (!isLocked) {
    setTimeout(() => input?.focus(), 60);
  }
}

async function sendAccountEmailOtpRequest(
  email: string,
): Promise<{ ok: boolean; error?: string; code?: string; resetAt?: number; retryAfterSec?: number }> {
  const currentUser = auth?.currentUser;
  if (!currentUser) return { ok: false, error: 'Please sign in again.' };
  const token = await currentUser.getIdToken();
  const res = await fetch('/.netlify/functions/auth-email-otp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action: 'send_verify_otp', email }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    code?: string;
    resetAt?: number;
    retryAfterSec?: number;
  };
  if (!res.ok || !data.ok) {
    return {
      ok: false,
      error: data.error || 'Unable to send verification code.',
      code: data.code,
      resetAt: data.resetAt,
      retryAfterSec: data.retryAfterSec,
    };
  }
  return { ok: true };
}

export async function submitAccountEmailStep1(): Promise<void> {
  const user = appState.myData;
  if (!user || !requireOnline()) return;
  const input = document.getElementById('account-email-input') as HTMLInputElement | null;
  const errEl = document.getElementById('account-email-step1-error');
  const nextBtn = document.getElementById('btn-account-email-next') as HTMLButtonElement | null;
  const email = (input?.value || '').trim().toLowerCase();

  const showErr = (msg: string | null) => {
    if (!errEl) return;
    if (msg) {
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    } else {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
  };
  showErr(null);

  const lockUntil = getLocalEmailChangeLockMs(user);
  if (lockUntil > Date.now() && email !== getPublicEmail(user.email).toLowerCase()) {
    showErr(`Email change is locked. Try again in ${formatEmailCooldownDuration(lockUntil - Date.now())}.`);
    return;
  }

  if (!email || !isValidEmailAddress(email)) {
    showErr('Please enter a valid real email address (e.g. name@gmail.com).');
    return;
  }

  await runLockedAction('account:email-step1', async () => {
    if (nextBtn) nextBtn.disabled = true;
    try {
      pendingAccountEmailInput = email;
      clearAccountEmailOtpBoxes();
      document.getElementById('account-email-step2-error')?.classList.add('hidden');
      setAccountEmailSheetStep(2);
      setAccountEmailStep2View('sending', email);

      const sent = await sendAccountEmailOtpRequest(email);
      if (!sent.ok) {
        setAccountEmailStep2View('error', email, sent.error || 'Unable to send verification code.', {
          code: sent.code,
        });
        return;
      }

      setAccountEmailStep2View('ready', email);
      startOtpResendTimer('btn-resend-account-email-otp', 60, 'Resend 6-digit code');
      showToast('6-digit verification code sent!', 'success');
    } catch (err) {
      showErr(formatFriendlyError(err, 'Unable to update email right now.'));
      setAccountEmailSheetStep(1);
    } finally {
      if (nextBtn) nextBtn.disabled = getLocalEmailChangeLockMs(user) > Date.now();
    }
  });
}

export async function resendAccountEmailOtp(): Promise<void> {
  if (!pendingAccountEmailInput || !requireOnline()) return;
  const err2 = document.getElementById('account-email-step2-error');
  if (err2) {
    err2.textContent = '';
    err2.classList.add('hidden');
  }
  clearAccountEmailOtpBoxes();
  setAccountEmailStep2View('sending', pendingAccountEmailInput);
  const sent = await sendAccountEmailOtpRequest(pendingAccountEmailInput);
  if (!sent.ok) {
    setAccountEmailStep2View('error', pendingAccountEmailInput, sent.error || 'Unable to resend verification code.', {
      code: sent.code,
    });
    return;
  }
  setAccountEmailStep2View('ready', pendingAccountEmailInput);
  startOtpResendTimer('btn-resend-account-email-otp', 60, 'Resend 6-digit code');
  showToast('New verification code sent!', 'success');
}

export async function submitAccountEmailVerifyOtp(): Promise<void> {
  const user = appState.myData;
  const currentUser = auth?.currentUser;
  if (!user || !currentUser || !requireOnline()) return;
  const otpInput = document.getElementById('account-email-otp-input') as HTMLInputElement | null;
  const err2 = document.getElementById('account-email-step2-error');
  const confirmBtn = document.getElementById('btn-account-email-confirm') as HTMLButtonElement | null;
  const code = (otpInput?.value || '').replace(/\D/g, '').trim();

  const showErr = (msg: string | null) => {
    if (!err2) return;
    if (msg) {
      err2.textContent = msg;
      err2.classList.remove('hidden');
    } else {
      err2.textContent = '';
      err2.classList.add('hidden');
    }
  };
  showErr(null);

  if (!/^\d{6}$/.test(code)) {
    showErr('Enter the 6-digit verification code.');
    return;
  }

  await runLockedAction('account:email-verify-otp', async () => {
    if (confirmBtn) confirmBtn.disabled = true;
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch('/.netlify/functions/auth-email-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'confirm_verify_otp',
          email: pendingAccountEmailInput,
          code,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        email?: string;
        emailVerifiedAt?: number;
        emailChangeAllowedAt?: number;
      };
      if (!res.ok || !data.ok) {
        showErr(data.error || 'Incorrect verification code.');
        return;
      }
      const verified = (data.email || pendingAccountEmailInput).trim().toLowerCase();
      user.email = verified;
      user.verifiedEmail = verified;
      user.emailVerified = true;
      user.emailVerifiedAt = Number(data.emailVerifiedAt || Date.now());
      user.emailChangeAllowedAt = Number(data.emailChangeAllowedAt || user.emailVerifiedAt + 72 * 60 * 60 * 1000);
      writeMeCache(user);
      stopOtpResendTimer('btn-resend-account-email-otp', 'Resend 6-digit code');
      loadMyProfile();
      syncTelegramSettingsOverview();
      setAccountEmailStep2View('success', verified);
    } catch (err) {
      showErr(formatFriendlyError(err, 'Unable to verify code right now.'));
    } finally {
      if (confirmBtn) confirmBtn.disabled = false;
    }
  });
}

export function verifyMyAccountEmail(): void {
  const user = appState.myData;
  if (!user || !requireOnline()) return;
  const email = getPublicEmail(user.email);
  if (!email) {
    showToast('Add an email address first.', 'warning');
    return;
  }
  pendingAccountEmailInput = email.trim().toLowerCase();
  clearAccountEmailOtpBoxes();
  bindAccountEmailOtpBoxes();
  document.getElementById('account-email-step1-error')?.classList.add('hidden');
  document.getElementById('account-email-step2-error')?.classList.add('hidden');
  stopOtpResendTimer('btn-resend-account-email-otp', 'Resend 6-digit code');
  setAccountEmailSheetStep(2);
  setAccountEmailStep2View('sending', pendingAccountEmailInput);
  openBottomSheet('sheet-account-email-verify');

  void (async () => {
    const sent = await sendAccountEmailOtpRequest(pendingAccountEmailInput);
    if (!sent.ok) {
      setAccountEmailStep2View('error', pendingAccountEmailInput, sent.error || 'Unable to send verification code.', {
        code: sent.code,
      });
      return;
    }
    setAccountEmailStep2View('ready', pendingAccountEmailInput);
    startOtpResendTimer('btn-resend-account-email-otp', 60, 'Resend 6-digit code');
    showToast('6-digit verification code sent!', 'success');
  })();
}

export async function openMyFollowsModal(mode: 'following' | 'followers', targetUid?: string): Promise<void> {
  const uid = targetUid || appState.myData?.uid;
  const myUid = appState.myData?.uid;
  const titleEl = document.getElementById('my-follows-title');
  const listEl = document.getElementById('my-follows-list');
  if (!uid || !titleEl || !listEl) return;

  const token = ++followsModalToken;
  appState.listeners.unregister('profile:my-follows-modal');
  registerSheetCloseHandler('sheet-my-follows', () => {
    followsModalToken += 1;
    appState.listeners.unregister('profile:my-follows-modal');
    const l = document.getElementById('my-follows-list');
    if (l) l.innerHTML = '';
  });

  titleEl.textContent = mode === 'following' ? 'Following' : 'Followers';
  listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-6">Loading...</p>`;
  openBottomSheet('sheet-my-follows');

  // Followers list is always public; Following list respects owner's followingVisibility
  if (mode === 'following' && uid !== myUid) {
    const ownerProfile =
      appState.viewingProfileUserObj?.uid === uid
        ? appState.viewingProfileUserObj
        : await getCachedUserProfile(uid);
    if (token !== followsModalToken) return;

    const vis: ProfileVisibility = ownerProfile?.followingVisibility || 'public';
    if (vis !== 'public') {
      const isContact = vis === 'contacts' ? await checkIsProfileContact(myUid, uid) : false;
      if (token !== followsModalToken) return;
      const allowed = canViewerAccessVisibility({
        visibility: vis,
        isOwner: false,
        isContact,
      });
      if (!allowed) {
        const msg =
          vis === 'private'
            ? 'This following list is private.'
            : 'Following list is visible to contacts only.';
        listEl.innerHTML = `
          <div class="py-10 px-4 text-center space-y-2 text-[var(--sy-text-muted)]">
            <i class="fas fa-lock text-2xl"></i>
            <p class="text-xs font-bold">${escapeHtml(msg)}</p>
          </div>`;
        return;
      }
    }
  }

  const path = mode === 'following' ? `follows/${uid}` : `followers/${uid}`;
  const unsub = onValue(ref(rtdb, path), async (snap) => {
    if (token !== followsModalToken) return;
    if (!snap.exists()) {
      listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-6">List is empty.</p>`;
      return;
    }
    const uids = Object.keys(snap.val() || {});
    const profiles = await Promise.all(uids.map((id) => getCachedUserProfile(id)));
    if (token !== followsModalToken) return;

    listEl.innerHTML = uids
      .map((id, i) => {
        const u = profiles[i];
        const resolvedName = (u?.name || u?.username || '').trim();
        if (!resolvedName || resolvedName.toLowerCase() === 'syphra user') return '';
        const avatar = sanitizeUrl(u?.pfp, buildAvatarFallback(resolvedName));
        const uname = (u?.username || '').trim();
        return `
          <button type="button" onclick="closeBottomSheet('sheet-my-follows'); viewUserProfile('${escapeHtml(id)}')" class="w-full p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] flex items-center gap-3 text-left">
            <img src="${escapeHtml(avatar)}" alt="" class="w-9 h-9 rounded-full object-cover shrink-0">
            <div class="min-w-0 flex-1">
              <p class="text-xs font-bold flex items-center gap-1 min-w-0"><span class="truncate">${escapeHtml(resolvedName)}</span>${u?.isVerified ? getVerifiedBadgeMarkup(14) : ''}</p>
              ${uname ? `<p class="text-[10px] text-[var(--sy-text-muted)] truncate">@${escapeHtml(uname)}</p>` : ''}
            </div>
          </button>`;
      })
      .filter(Boolean)
      .join('');
  });

  appState.listeners.register('profile:my-follows-modal', unsub);
}

export function openBlueTickRequestModal(): void {
  document.getElementById('chat-dropdown-menu')?.classList.add('hidden');
  const input = document.getElementById('blue-tick-details-input') as HTMLTextAreaElement | null;
  if (input) input.value = '';
  openBottomSheet('sheet-blue-tick-request');
}

export async function submitBlueTickRequest(): Promise<void> {
  const user = appState.myData;
  const details = (document.getElementById('blue-tick-details-input') as HTMLTextAreaElement | null)?.value.trim() ?? '';
  if (!user || details.length < 8) {
    showToast('Please provide details explaining your verification eligibility.', 'warning');
    return;
  }
  if (!requireOnline()) return;

  await set(ref(rtdb, `blue_tick_requests/${user.uid}`), {
    uid: user.uid,
    name: user.name,
    username: user.username,
    details,
    status: 'pending',
    time: Date.now(),
  });
  closeBottomSheet('sheet-blue-tick-request');
  showToast('Verification request submitted!', 'success');
}

interface AvatarCropSessionState {
  mode: 'user' | 'group';
  groupId?: string;
  file: File;
  objectUrl: string;
  image: HTMLImageElement;
  zoom: number;
  panX: number;
  panY: number;
}

let activeAvatarCrop: AvatarCropSessionState | null = null;
let avatarCropStageBound = false;

function getAvatarCropFrameSize(): number {
  const frameEl = document.getElementById('avatar-crop-frame');
  const stageEl = document.getElementById('avatar-crop-stage');
  return Math.max(180, frameEl?.clientWidth || Math.round((stageEl?.clientWidth || 320) * 0.76));
}

function updateAvatarCropPreviewTransform(): void {
  if (!activeAvatarCrop) return;
  const imgEl = document.getElementById('avatar-crop-img') as HTMLImageElement | null;
  if (!imgEl) return;

  const frameSize = getAvatarCropFrameSize();
  const rect = computeInteractiveCoverCropRect({
    natWidth: activeAvatarCrop.image.naturalWidth || activeAvatarCrop.image.width || AVATAR_FIXED_SIZE,
    natHeight: activeAvatarCrop.image.naturalHeight || activeAvatarCrop.image.height || AVATAR_FIXED_SIZE,
    frameWidth: frameSize,
    frameHeight: frameSize,
    zoom: activeAvatarCrop.zoom,
    panX: activeAvatarCrop.panX,
    panY: activeAvatarCrop.panY,
  });

  activeAvatarCrop.panX = rect.clampedPanX;
  activeAvatarCrop.panY = rect.clampedPanY;

  imgEl.style.width = `${rect.dispW}px`;
  imgEl.style.height = `${rect.dispH}px`;
  imgEl.style.left = '50%';
  imgEl.style.top = '50%';
  imgEl.style.transform = `translate3d(calc(-50% + ${rect.clampedPanX}px), calc(-50% + ${rect.clampedPanY}px), 0)`;
}

function bindAvatarCropStageDrag(): void {
  if (avatarCropStageBound) return;
  const stage = document.getElementById('avatar-crop-stage');
  if (!stage) return;
  avatarCropStageBound = true;

  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  stage.addEventListener('pointerdown', (ev) => {
    if (!activeAvatarCrop) return;
    dragging = true;
    lastX = ev.clientX;
    lastY = ev.clientY;
    stage.classList.add('cursor-grabbing');
    try {
      stage.setPointerCapture(ev.pointerId);
    } catch {
      // ignore synthetic events
    }
  });

  stage.addEventListener('pointermove', (ev) => {
    if (!dragging || !activeAvatarCrop) return;
    const dx = ev.clientX - lastX;
    const dy = ev.clientY - lastY;
    lastX = ev.clientX;
    lastY = ev.clientY;
    activeAvatarCrop.panX += dx;
    activeAvatarCrop.panY += dy;
    updateAvatarCropPreviewTransform();
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    stage.classList.remove('cursor-grabbing');
  };

  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
}

export function onAvatarCropZoomChange(value: string): void {
  if (!activeAvatarCrop) return;
  const parsed = Number(value);
  activeAvatarCrop.zoom = Number.isFinite(parsed) ? Math.min(3.5, Math.max(1, parsed)) : 1;
  updateAvatarCropPreviewTransform();
}

export function closeAvatarCropModal(): void {
  document.getElementById('modal-avatar-crop')?.classList.add('hidden');
  if (activeAvatarCrop) {
    URL.revokeObjectURL(activeAvatarCrop.objectUrl);
    activeAvatarCrop = null;
  }
  const imgEl = document.getElementById('avatar-crop-img') as HTMLImageElement | null;
  if (imgEl) imgEl.src = '';
}

export async function openAvatarCropModal(
  file: File,
  opts: { mode: 'user' | 'group'; groupId?: string },
): Promise<void> {
  const modal = document.getElementById('modal-avatar-crop');
  const imgEl = document.getElementById('avatar-crop-img') as HTMLImageElement | null;
  const zoomInput = document.getElementById('avatar-crop-zoom') as HTMLInputElement | null;
  const storyRow = document.getElementById('avatar-crop-story-row');
  const storyCheckbox = document.getElementById('avatar-crop-post-story') as HTMLInputElement | null;
  const titleEl = document.getElementById('avatar-crop-title');
  if (!modal || !imgEl) return;

  if (activeAvatarCrop) {
    URL.revokeObjectURL(activeAvatarCrop.objectUrl);
    activeAvatarCrop = null;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const loadedImg = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image file.'));
      el.src = objectUrl;
    });

    activeAvatarCrop = {
      mode: opts.mode,
      groupId: opts.groupId,
      file,
      objectUrl,
      image: loadedImg,
      zoom: 1,
      panX: 0,
      panY: 0,
    };

    if (titleEl) titleEl.textContent = 'Crop';
    if (zoomInput) zoomInput.value = '1';
    if (storyCheckbox) storyCheckbox.checked = false;
    storyRow?.classList.toggle('hidden', opts.mode !== 'user');
    imgEl.src = objectUrl;
    modal.classList.remove('hidden');
    bindAvatarCropStageDrag();
    requestAnimationFrame(() => updateAvatarCropPreviewTransform());
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    showToast(formatFriendlyError(err, 'Unable to open crop preview.'), 'error');
  }
}

export async function saveCroppedAvatarPhoto(): Promise<void> {
  const session = activeAvatarCrop;
  const user = appState.myData;
  if (!session || !user) return;
  if (!requireOnline()) return;

  const postToStory =
    session.mode === 'user' &&
    Boolean((document.getElementById('avatar-crop-post-story') as HTMLInputElement | null)?.checked);

  await runLockedAction(`avatar:crop:${session.mode}:${session.groupId || user.uid}`, async () => {
    const saveBtn = document.getElementById('btn-avatar-crop-save') as HTMLButtonElement | null;
    const overlay = document.getElementById('upload-progress-overlay');
    if (saveBtn) saveBtn.disabled = true;

    try {
      const frameSize = getAvatarCropFrameSize();
      let croppedBlob: Blob;
      try {
        croppedBlob = await renderCroppedAvatarBlob({
          image: session.image,
          frameSize,
          zoom: session.zoom,
          panX: session.panX,
          panY: session.panY,
          targetSize: AVATAR_FIXED_SIZE,
        });
      } catch {
        croppedBlob = session.file;
      }

      const sampledFramesPromise = extractModerationFrames(croppedBlob, 'image').catch(() => [] as string[]);

      if (session.mode === 'group') {
        const groupId = session.groupId || appState.activeGroupId;
        if (!groupId) throw new Error('Group not selected.');
        if (profileHooks.verifyGroupAdmin) {
          const allowed = await profileHooks.verifyGroupAdmin(groupId);
          if (!allowed) throw new Error('Group admin permissions required.');
        }
        closeAvatarCropModal();
        showToast('Uploading group photo in background...', 'info');
        void (async () => {
          try {
            const uploaded = await uploadMediaFile(croppedBlob, 'image', {
              folder: 'syphra/groups',
              skipImageResize: true,
            });
            await syncGroupAvatarEverywhere(groupId, uploaded.url);
            const sampledFrames = await sampledFramesPromise;
            showToast('Group avatar updated!', 'success');
            void pushAppNotification({
              recipientUid: user.uid,
              type: 'system',
              title: 'Group Photo Updated',
              body: 'Your cropped group photo has been saved.',
              targetId: groupId,
            });
            void scheduleThreePassSafetyCheck({
              kind: 'group',
              uid: user.uid,
              itemId: groupId,
              mediaType: 'image',
              mediaUrl: uploaded.url,
              sampledFrames,
            });
          } catch (err) {
            showToast(formatFriendlyError(err, 'Failed to save group photo.'), 'error');
          }
        })();
      } else {
        // Optimistic instant local preview & close crop sheet — upload runs cleanly in background
        const prevPfp = user.pfp || '';
        const localPreviewUrl = URL.createObjectURL(croppedBlob);
        user.pfp = localPreviewUrl;
        const profImg = document.getElementById('prof-img') as HTMLImageElement | null;
        if (profImg) profImg.src = localPreviewUrl;
        const homeSmall = document.getElementById('home-small-pfp') as HTMLImageElement | null;
        if (homeSmall) homeSmall.src = localPreviewUrl;
        const navImg = document.getElementById('nav-profile-img') as HTMLImageElement | null;
        if (navImg) navImg.src = localPreviewUrl;

        closeAvatarCropModal();
        showToast('Updating profile photo...', 'info');

        void (async () => {
          try {
            const uploaded = await uploadMediaFile(croppedBlob, 'image', {
              folder: 'syphra/avatars',
              skipImageResize: true,
            });
            await update(ref(rtdb, `users/${user.uid}`), { pfp: uploaded.url });
            user.pfp = uploaded.url;
            writeMeCache(user);

            let createdStoryKey = '';
            if (postToStory) {
              const storyRef = push(ref(rtdb, `stories/${user.uid}`));
              createdStoryKey = storyRef.key || '';
              await set(storyRef, {
                url: uploaded.url,
                type: 'image',
                musicUrl: '',
                caption: 'Updated profile photo',
                durationSec: 15,
                time: Date.now(),
              });
            }

            const sampledFrames = await sampledFramesPromise;
            loadMyProfile();
            syncDrawerProfileCard();
            syncTelegramSettingsOverview();
            void syncAuthorIdentityToOwnPosts(user);
            if (homeSmall) homeSmall.src = uploaded.url;
            if (navImg) navImg.src = uploaded.url;
            if (postToStory) {
              void profileHooks.onStoryPosted?.();
            }
            showToast(postToStory ? 'Profile photo updated & shared to Story!' : 'Profile photo updated!', 'success');
            void pushAppNotification({
              recipientUid: user.uid,
              type: 'system',
              title: 'Profile Photo Updated',
              body: postToStory ? 'Your new photo was saved and shared to Story.' : 'Your cropped profile photo has been saved.',
              targetId: user.uid,
            });
            void scheduleThreePassSafetyCheck({
              kind: 'profile',
              uid: user.uid,
              itemId: user.uid,
              mediaType: 'image',
              mediaUrl: uploaded.url,
              sampledFrames,
              onFlagged: async () => {
                if (createdStoryKey) {
                  await remove(ref(rtdb, `stories/${user.uid}/${createdStoryKey}`)).catch(() => undefined);
                  void profileHooks.onStoryPosted?.();
                }
                loadMyProfile();
                syncDrawerProfileCard();
                syncTelegramSettingsOverview();
              },
            });
          } catch (err) {
            user.pfp = prevPfp;
            loadMyProfile();
            syncDrawerProfileCard();
            if (homeSmall && prevPfp) homeSmall.src = prevPfp;
            if (navImg && prevPfp) navImg.src = prevPfp;
            showToast(formatFriendlyError(err, 'Failed to save profile photo.'), 'error');
          } finally {
            URL.revokeObjectURL(localPreviewUrl);
          }
        })();
      }
    } catch (err) {
      showToast(formatFriendlyError(err, 'Failed to prepare cropped photo.'), 'error');
    } finally {
      if (saveBtn) saveBtn.disabled = false;
      overlay?.classList.add('hidden');
    }
  });
}

export function setupPfpUploadHandler(): void {
  const pfpInput = document.getElementById('pfp-file-input') as HTMLInputElement | null;
  pfpInput?.addEventListener('change', (ev) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    pfpInput.value = '';
    if (!file || !appState.myData) return;
    if (!requireOnline()) return;
    void openAvatarCropModal(file, { mode: 'user' });
  });
}

export function applyCoverPhotoLayout(prefix: 'prof' | 'up', safeCover: string): void {
  const wrap = document.getElementById(`${prefix}-cover-wrap`);
  const img = document.getElementById(`${prefix}-cover-img`) as HTMLImageElement | null;
  const blur = document.getElementById(`${prefix}-cover-blur`);
  const grad = document.getElementById(`${prefix}-cover-grad`);
  const inner = document.getElementById(`${prefix}-header-inner`);
  const infoCol = document.getElementById(`${prefix}-info-col`);

  const hasCover = Boolean(safeCover);
  if (img) {
    if (img.getAttribute('src') !== safeCover) {
      img.src = safeCover;
    }
    img.classList.toggle('hidden', !hasCover);
  }
  blur?.classList.toggle('hidden', !hasCover);
  grad?.classList.toggle('hidden', !hasCover);

  if (wrap) {
    wrap.classList.toggle('h-40', hasCover);
    wrap.classList.toggle('sm:h-44', hasCover);
    wrap.classList.toggle('h-14', !hasCover);
  }
  if (inner) {
    inner.classList.toggle('-mt-16', hasCover);
    inner.classList.toggle('mt-0', !hasCover);
  }
  if (infoCol) {
    infoCol.classList.remove('pt-2');
    infoCol.classList.add('pt-1');
  }
}

interface CoverCropSessionState {
  file: File;
  objectUrl: string;
  image: HTMLImageElement;
  zoom: number;
  panX: number;
  panY: number;
}

let activeCoverCrop: CoverCropSessionState | null = null;
let coverCropStageBound = false;

function getCoverCropFrameMetrics(): { frameW: number; frameH: number } {
  const frameEl = document.getElementById('cover-crop-frame');
  const stageEl = document.getElementById('cover-crop-stage');
  const frameW = Math.max(240, frameEl?.clientWidth || stageEl?.clientWidth || 320);
  const frameH = Math.max(72, frameEl?.clientHeight || Math.round(frameW * (COVER_FIXED_HEIGHT / COVER_FIXED_WIDTH)));
  return { frameW, frameH };
}

function updateCoverCropPreviewTransform(): void {
  if (!activeCoverCrop) return;
  const imgEl = document.getElementById('cover-crop-img') as HTMLImageElement | null;
  if (!imgEl) return;

  const { frameW, frameH } = getCoverCropFrameMetrics();
  const rect = computeInteractiveCoverCropRect({
    natWidth: activeCoverCrop.image.naturalWidth || activeCoverCrop.image.width || COVER_FIXED_WIDTH,
    natHeight: activeCoverCrop.image.naturalHeight || activeCoverCrop.image.height || COVER_FIXED_HEIGHT,
    frameWidth: frameW,
    frameHeight: frameH,
    zoom: activeCoverCrop.zoom,
    panX: activeCoverCrop.panX,
    panY: activeCoverCrop.panY,
  });

  activeCoverCrop.panX = rect.clampedPanX;
  activeCoverCrop.panY = rect.clampedPanY;

  imgEl.style.width = `${rect.dispW}px`;
  imgEl.style.height = `${rect.dispH}px`;
  imgEl.style.left = '50%';
  imgEl.style.top = '50%';
  imgEl.style.transform = `translate3d(calc(-50% + ${rect.clampedPanX}px), calc(-50% + ${rect.clampedPanY}px), 0)`;
}

function bindCoverCropStageDrag(): void {
  if (coverCropStageBound) return;
  const stage = document.getElementById('cover-crop-stage');
  if (!stage) return;
  coverCropStageBound = true;

  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  stage.addEventListener('pointerdown', (ev) => {
    if (!activeCoverCrop) return;
    dragging = true;
    lastX = ev.clientX;
    lastY = ev.clientY;
    stage.classList.add('cursor-grabbing');
    try {
      stage.setPointerCapture(ev.pointerId);
    } catch {
      // ignore synthetic events
    }
  });

  stage.addEventListener('pointermove', (ev) => {
    if (!dragging || !activeCoverCrop) return;
    const dx = ev.clientX - lastX;
    const dy = ev.clientY - lastY;
    lastX = ev.clientX;
    lastY = ev.clientY;
    activeCoverCrop.panX += dx;
    activeCoverCrop.panY += dy;
    updateCoverCropPreviewTransform();
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    stage.classList.remove('cursor-grabbing');
  };

  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
}

export function onCoverCropZoomChange(value: string): void {
  if (!activeCoverCrop) return;
  const parsed = Number(value);
  activeCoverCrop.zoom = Number.isFinite(parsed) ? Math.min(3, Math.max(1, parsed)) : 1;
  updateCoverCropPreviewTransform();
}

export function closeCoverCropModal(): void {
  document.getElementById('modal-cover-crop')?.classList.add('hidden');
  if (activeCoverCrop) {
    URL.revokeObjectURL(activeCoverCrop.objectUrl);
    activeCoverCrop = null;
  }
  const imgEl = document.getElementById('cover-crop-img') as HTMLImageElement | null;
  if (imgEl) imgEl.src = '';
}

export async function openCoverCropModal(file: File): Promise<void> {
  const modal = document.getElementById('modal-cover-crop');
  const imgEl = document.getElementById('cover-crop-img') as HTMLImageElement | null;
  const zoomInput = document.getElementById('cover-crop-zoom') as HTMLInputElement | null;
  if (!modal || !imgEl) return;

  if (activeCoverCrop) {
    URL.revokeObjectURL(activeCoverCrop.objectUrl);
    activeCoverCrop = null;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const loadedImg = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid cover image file.'));
      el.src = objectUrl;
    });

    activeCoverCrop = {
      file,
      objectUrl,
      image: loadedImg,
      zoom: 1,
      panX: 0,
      panY: 0,
    };
    if (zoomInput) zoomInput.value = '1';
    imgEl.src = objectUrl;
    modal.classList.remove('hidden');
    bindCoverCropStageDrag();
    requestAnimationFrame(() => updateCoverCropPreviewTransform());
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    showToast(formatFriendlyError(err, 'Unable to open cover preview.'), 'error');
  }
}

export async function saveCroppedCoverPhoto(): Promise<void> {
  const user = appState.myData;
  const session = activeCoverCrop;
  if (!user || !session) return;
  if (!requireOnline()) return;

  await runLockedAction('profile:upload-cover', async () => {
    const saveBtn = document.getElementById('btn-cover-crop-save') as HTMLButtonElement | null;
    const overlay = document.getElementById('upload-progress-overlay');
    if (saveBtn) saveBtn.disabled = true;

    try {
      const { frameW, frameH } = getCoverCropFrameMetrics();
      let fixedCoverBlob: Blob;
      try {
        fixedCoverBlob = await renderCroppedCoverBlob({
          image: session.image,
          frameWidth: frameW,
          frameHeight: frameH,
          zoom: session.zoom,
          panX: session.panX,
          panY: session.panY,
          targetWidth: COVER_FIXED_WIDTH,
          targetHeight: COVER_FIXED_HEIGHT,
        });
      } catch {
        fixedCoverBlob = await prepareFixedCoverImageBlob(session.file);
      }

      const prevCover = user.coverPhoto || '';
      const localCoverUrl = URL.createObjectURL(fixedCoverBlob);
      user.coverPhoto = localCoverUrl;
      applyCoverPhotoLayout('prof', localCoverUrl);
      closeCoverCropModal();
      showToast('Updating cover photo...', 'info');

      const sampledFramesPromise = extractModerationFrames(fixedCoverBlob, 'image').catch(() => [] as string[]);
      void (async () => {
        try {
          const uploaded = await uploadMediaFile(fixedCoverBlob, 'image', {
            folder: 'syphra/covers',
            skipImageResize: true,
          });
          await update(ref(rtdb, `users/${user.uid}`), { coverPhoto: uploaded.url });
          user.coverPhoto = uploaded.url;
          writeMeCache(user);
          const sampledFrames = await sampledFramesPromise;
          loadMyProfile();
          showToast('Cover photo updated!', 'success');
          void scheduleThreePassSafetyCheck({
            kind: 'cover',
            uid: user.uid,
            itemId: user.uid,
            mediaType: 'image',
            mediaUrl: uploaded.url,
            sampledFrames,
            onFlagged: () => {
              if (appState.myData) appState.myData.coverPhoto = '';
              loadMyProfile();
            },
          });
        } catch (err) {
          user.coverPhoto = prevCover;
          applyCoverPhotoLayout('prof', prevCover);
          showToast(formatFriendlyError(err, 'Failed to upload cover photo.'), 'error');
        } finally {
          URL.revokeObjectURL(localCoverUrl);
        }
      })();
    } catch (err) {
      showToast(formatFriendlyError(err, 'Failed to prepare cover photo.'), 'error');
    } finally {
      if (saveBtn) saveBtn.disabled = false;
      overlay?.classList.add('hidden');
    }
  });
}

export function handleProfileAvatarTap(target: 'self' | 'other'): void {
  const prefix = target === 'self' ? 'prof' : 'up';
  const ring = document.getElementById(`${prefix}-img-ring`);
  const img = document.getElementById(`${prefix}-img`) as HTMLImageElement | null;
  const uid = ring?.dataset.storyRingUid || '';
  const state = ring?.dataset.storyRingState || 'none';
  if (uid && state && state !== 'none') {
    void openStoryByTarget(uid);
    return;
  }
  const src = img?.getAttribute('src') || img?.src || '';
  if (src && !src.startsWith('data:image/svg+xml')) {
    openAppMediaModal('image', src, { title: 'Profile Photo' });
  }
}

export function handleProfileCoverTap(target: 'self' | 'other'): void {
  const prefix = target === 'self' ? 'prof' : 'up';
  const img = document.getElementById(`${prefix}-cover-img`) as HTMLImageElement | null;
  if (!img || img.classList.contains('hidden')) return;
  const src = img.getAttribute('src') || img.src || '';
  if (src && !src.startsWith('data:image/svg+xml')) {
    openAppMediaModal('image', src, { title: 'Cover Photo' });
  }
}

export function setupCoverUploadHandler(): void {
  const coverInput = document.getElementById('cover-file-input') as HTMLInputElement | null;
  coverInput?.addEventListener('change', (ev) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    coverInput.value = '';
    if (!file) return;
    if (!requireOnline()) return;
    void openCoverCropModal(file);
  });
}

export { openPostDetail };
