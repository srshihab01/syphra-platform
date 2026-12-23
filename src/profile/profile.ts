import { get, onValue, push, ref, remove, set, update } from 'firebase/database';
import { appState, BRAND_FALLBACK_ICON } from '../app/state';
import { closeBottomSheet, openBottomSheet, registerSheetCloseHandler } from '../components/bottomSheet';
import { showToast } from '../components/toast';
import { rtdb } from '../firebase/client';
import { extractModerationFrames, scheduleThreePassSafetyCheck } from '../moderation/safetyGuard';
import { syncDrawerProfileCard, switchTab } from '../navigation/navigation';
import { syncGroupAvatarEverywhere } from '../groups/groups';
import { pushAppNotification } from '../notifications/notifications';
import { openReportPage } from '../pages/subpages';
import { openFullscreenVideoPreview, openPhotoGalleryPreview } from '../chat/chat';
import {
  appendFeedCards,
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
import { openVerifyEmailOtpSheet, removeVerifiedAccountEmail } from '../security/security';
import { syncTelegramSettingsOverview } from '../settings/settings';
import { hydrateProfileStoryRing } from '../stories/stories';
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
    emailEl.textContent = !user.email
      ? 'Not set'
      : emailVis === 'private'
        ? 'Hidden'
        : `${user.email}${emailVis === 'contacts' ? ' (Contacts)' : ''}`;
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
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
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

    const visibleEntries = entries.filter(([, p]) =>
      isOwner
        ? true
        : canViewerAccessPostVisibility(
            { authorUid: uid, visibility: p.visibility },
            myUid || '',
            contactSet,
          ),
    );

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

export function closeUserProfileModal(): void {
  profileViewToken += 1;
  document.getElementById('modal-user-profile')?.classList.add('hidden');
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

  if (!userObj) {
    showToast('User profile not found.', 'error');
    closeUserProfileModal();
    return;
  }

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
  const publicEmail = getPublicEmail(user.email);
  (document.getElementById('edit-email-input') as HTMLInputElement).value = publicEmail;
  document.getElementById('btn-remove-verified-email')?.classList.toggle('hidden', !publicEmail);
  document.getElementById('edit-username-error')?.classList.add('hidden');
  document.getElementById('edit-phone-error')?.classList.add('hidden');
  document.getElementById('edit-email-error')?.classList.add('hidden');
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
  const email = (document.getElementById('edit-email-input') as HTMLInputElement).value.trim().toLowerCase();

  const uErr = document.getElementById('edit-username-error');
  const pErr = document.getElementById('edit-phone-error');
  const eErr = document.getElementById('edit-email-error');
  uErr?.classList.add('hidden');
  pErr?.classList.add('hidden');
  eErr?.classList.add('hidden');

  if (!name || !username || !/^[a-z0-9_]{3,24}$/.test(username)) {
    if (uErr) {
      uErr.textContent = 'Username must be 3-24 characters (letters, numbers, underscores).';
      uErr.classList.remove('hidden');
    }
    return;
  }

  if (email && !isValidEmailAddress(email)) {
    if (eErr) {
      eErr.textContent = 'Please enter a valid real email address (e.g. name@gmail.com).';
      eErr.classList.remove('hidden');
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

  const publicCurrentEmail = getPublicEmail(user.email);
  const emailChangedToNew = Boolean(email && email !== publicCurrentEmail);
  const emailCleared = Boolean(!email && publicCurrentEmail);

  if (emailCleared && !(nextPhone || '').replace(/\D/g, '')) {
    if (eErr) {
      eErr.textContent = 'Please link a phone number before removing your login email.';
      eErr.classList.remove('hidden');
    }
    return;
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

  if (emailCleared) {
    const removed = await removeVerifiedAccountEmail();
    if (!removed) {
      if (eErr) {
        eErr.textContent = 'Profile saved, but could not remove email right now.';
        eErr.classList.remove('hidden');
      }
      return;
    }
    syncDrawerProfileCard();
    loadMyProfile();
    syncTelegramSettingsOverview();
    void syncAuthorIdentityToOwnPosts(user);
    closeBottomSheet('sheet-edit-info');
    return;
  }

  syncDrawerProfileCard();
  loadMyProfile();
  syncTelegramSettingsOverview();
  void syncAuthorIdentityToOwnPosts(user);
  closeBottomSheet('sheet-edit-info');

  if (emailChangedToNew) {
    showToast('Profile saved. Verify your new email with the 6-digit code.', 'info');
    void openVerifyEmailOtpSheet(email, (verifiedEmail) => {
      user.email = verifiedEmail;
      writeMeCache(user);
      loadMyProfile();
      syncTelegramSettingsOverview();
    });
    return;
  }

  showToast('Profile info updated!', 'success');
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
            <img src="${escapeHtml(avatar)}" alt="" class="w-9 h-9 rounded-full object-cover">
            <div class="min-w-0">
              <p class="text-xs font-bold truncate">${escapeHtml(resolvedName)}</p>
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
    overlay?.classList.remove('hidden');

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
        const uploaded = await uploadMediaFile(croppedBlob, 'image', {
          folder: 'syphra/groups',
          skipImageResize: true,
        });
        await syncGroupAvatarEverywhere(groupId, uploaded.url);
        const sampledFrames = await sampledFramesPromise;
        closeAvatarCropModal();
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
      } else {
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
        closeAvatarCropModal();
        loadMyProfile();
        syncDrawerProfileCard();
        syncTelegramSettingsOverview();
        void syncAuthorIdentityToOwnPosts(user);
        const homeSmall = document.getElementById('home-small-pfp') as HTMLImageElement | null;
        if (homeSmall) homeSmall.src = uploaded.url;
        const navImg = document.getElementById('nav-profile-img') as HTMLImageElement | null;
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
      }
    } catch (err) {
      showToast(formatFriendlyError(err, 'Failed to save cropped photo.'), 'error');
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
    overlay?.classList.remove('hidden');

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

      const sampledFramesPromise = extractModerationFrames(fixedCoverBlob, 'image').catch(() => [] as string[]);
      const uploaded = await uploadMediaFile(fixedCoverBlob, 'image', {
        folder: 'syphra/covers',
        skipImageResize: true,
      });
      await update(ref(rtdb, `users/${user.uid}`), { coverPhoto: uploaded.url });
      user.coverPhoto = uploaded.url;
      writeMeCache(user);
      const sampledFrames = await sampledFramesPromise;
      closeCoverCropModal();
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
      showToast(formatFriendlyError(err, 'Failed to upload cover photo.'), 'error');
    } finally {
      if (saveBtn) saveBtn.disabled = false;
      overlay?.classList.add('hidden');
    }
  });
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
