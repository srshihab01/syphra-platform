import { BRAND_FALLBACK_ICON } from '../app/state';
import { buildAvatarFallback, escapeHtml, getRelativeTimeString, getVerifiedBadgeMarkup, sanitizeUrl } from '../utils/sanitize';
import { buildShareUrl, type ParsedShareRoute } from '../utils/shareLinks';
import { showToast } from '../components/toast';

interface PublicPostPayload {
  kind: 'post' | 'reel' | 'video' | 'photo';
  id: string;
  compositeId: string;
  authorUid: string;
  authorName: string;
  authorUsername: string;
  authorPfp: string;
  authorVerified: boolean;
  caption: string;
  mediaUrl: string;
  thumbnailUrl: string;
  mediaType: 'image' | 'video' | 'none';
  time: number;
  likesCount: number;
  commentsCount: number;
}

interface PublicProfilePayload {
  kind: 'profile';
  uid: string;
  name: string;
  username: string;
  bio: string;
  pfp: string;
  cover: string;
  isVerified: boolean;
  followersCount: number;
  followingCount: number;
  postsCount: number;
}

interface PublicGroupPayload {
  kind: 'group';
  id: string;
  name: string;
  description: string;
  pfp: string;
  isVerified: boolean;
  membersCount: number;
  adminsCount: number;
}

type PublicPayload = PublicPostPayload | PublicProfilePayload | PublicGroupPayload;

let activeGuestShareUrl = '';

export function closeGuestPublicViewer(): void {
  const screen = document.getElementById('screen-public-viewer');
  if (!screen) return;
  screen.querySelectorAll('video').forEach((v) => {
    try {
      v.pause();
    } catch {
      // ignore
    }
  });
  screen.classList.add('hidden');
}

export async function copyGuestPublicViewerLink(): Promise<void> {
  const target = activeGuestShareUrl || window.location.href;
  try {
    await navigator.clipboard.writeText(target);
    showToast('Link copied!', 'success');
  } catch {
    showToast('Unable to copy link automatically.', 'info');
  }
}

export function proceedFromGuestViewerToSignIn(): void {
  closeGuestPublicViewer();
  document.getElementById('screen-welcome')?.classList.add('hidden');
  document.getElementById('screen-auth')?.classList.remove('hidden');
}

function renderGuestPostHtml(data: PublicPostPayload): string {
  const safeAvatar = sanitizeUrl(data.authorPfp, buildAvatarFallback(data.authorName));
  const safeMedia = sanitizeUrl(data.mediaUrl, '');
  const safePoster = sanitizeUrl(data.thumbnailUrl, '');
  const kindLabel =
    data.kind === 'reel'
      ? 'Reel'
      : data.kind === 'video'
        ? 'Video'
        : data.kind === 'photo'
          ? 'Photo'
          : 'Post';

  let mediaBlock = '';
  if (data.mediaType === 'video' && safeMedia) {
    mediaBlock = `
      <div class="w-full rounded-2xl overflow-hidden bg-black border border-[var(--sy-border)]">
        <video src="${safeMedia}" ${safePoster ? `poster="${safePoster}"` : ''} controls playsinline preload="metadata" class="w-full max-h-[65vh] object-contain bg-black"></video>
      </div>`;
  } else if (data.mediaType === 'image' && safeMedia) {
    mediaBlock = `
      <div class="w-full rounded-2xl overflow-hidden bg-black border border-[var(--sy-border)]">
        <img src="${safeMedia}" alt="${escapeHtml(data.caption || kindLabel)}" class="w-full max-h-[65vh] object-contain bg-black">
      </div>`;
  }

  return `
    <article class="rounded-3xl border border-[var(--sy-border)] bg-[var(--sy-surface)] overflow-hidden shadow-xl">
      <div class="px-4 py-3.5 flex items-center gap-3 border-b border-[var(--sy-border)]">
        <img src="${safeAvatar}" alt="${escapeHtml(data.authorName)}" class="w-11 h-11 rounded-full object-cover border border-[var(--sy-border)] shrink-0">
        <div class="min-w-0 flex-1">
          <p class="text-sm font-black inline-flex items-center max-w-full">
            <span class="truncate">${escapeHtml(data.authorName)}</span>
            ${data.authorVerified ? getVerifiedBadgeMarkup(15) : ''}
          </p>
          <p class="text-[11px] font-semibold text-[var(--sy-text-muted)] truncate">
            ${data.authorUsername ? `@${escapeHtml(data.authorUsername)} · ` : ''}${data.time ? escapeHtml(getRelativeTimeString(data.time)) : kindLabel}
          </p>
        </div>
        <span class="px-2.5 py-1 rounded-full bg-blue-600/12 text-blue-500 text-[10px] font-extrabold uppercase tracking-wider shrink-0">${kindLabel}</span>
      </div>
      <div class="p-4 space-y-3.5">
        ${data.caption ? `<p class="text-sm leading-relaxed text-[var(--sy-text)] whitespace-pre-wrap break-words">${escapeHtml(data.caption)}</p>` : ''}
        ${mediaBlock}
        <div class="flex items-center justify-between pt-1 text-xs font-bold text-[var(--sy-text-muted)]">
          <div class="flex items-center gap-4">
            <span class="inline-flex items-center gap-1.5"><i class="far fa-heart text-rose-500"></i> ${data.likesCount}</span>
            <span class="inline-flex items-center gap-1.5"><i class="far fa-comment text-blue-500"></i> ${data.commentsCount}</span>
          </div>
          <span class="text-[11px] font-semibold">Public Preview</span>
        </div>
      </div>
    </article>`;
}

function renderGuestProfileHtml(data: PublicProfilePayload): string {
  const safeAvatar = sanitizeUrl(data.pfp, buildAvatarFallback(data.name));
  const safeCover = sanitizeUrl(data.cover, '');

  return `
    <article class="rounded-3xl border border-[var(--sy-border)] bg-[var(--sy-surface)] overflow-hidden shadow-xl">
      <div class="h-28 w-full bg-gradient-to-br from-blue-600/35 via-indigo-600/20 to-[var(--sy-surface-muted)] relative overflow-hidden">
        ${safeCover ? `<img src="${safeCover}" alt="" class="w-full h-full object-cover">` : ''}
      </div>
      <div class="px-5 pb-5 -mt-12 relative">
        <img src="${safeAvatar}" alt="${escapeHtml(data.name)}" class="w-24 h-24 rounded-full object-cover border-4 border-[var(--sy-surface)] bg-[var(--sy-surface-muted)] shadow-lg">
        <div class="mt-3">
          <h2 class="text-xl font-black inline-flex items-center max-w-full">
            <span class="truncate">${escapeHtml(data.name)}</span>
            ${data.isVerified ? getVerifiedBadgeMarkup(18) : ''}
          </h2>
          <p class="text-xs font-bold text-[var(--sy-text-muted)] mt-0.5">@${escapeHtml(data.username)}</p>
          ${data.bio ? `<p class="text-xs leading-relaxed text-[var(--sy-text-secondary)] whitespace-pre-wrap break-words mt-3">${escapeHtml(data.bio)}</p>` : ''}
        </div>
        <div class="grid grid-cols-3 gap-2 mt-4 pt-4 border-t border-[var(--sy-border)] text-center">
          <div>
            <p class="text-base font-black text-[var(--sy-text)] tabular-nums">${data.followersCount}</p>
            <p class="text-[10px] font-semibold text-[var(--sy-text-muted)] uppercase tracking-wider">Followers</p>
          </div>
          <div>
            <p class="text-base font-black text-[var(--sy-text)] tabular-nums">${data.followingCount}</p>
            <p class="text-[10px] font-semibold text-[var(--sy-text-muted)] uppercase tracking-wider">Following</p>
          </div>
          <div>
            <p class="text-base font-black text-[var(--sy-text)] tabular-nums">${data.postsCount}</p>
            <p class="text-[10px] font-semibold text-[var(--sy-text-muted)] uppercase tracking-wider">Posts</p>
          </div>
        </div>
      </div>
    </article>`;
}

function renderGuestGroupHtml(data: PublicGroupPayload): string {
  const safeAvatar = sanitizeUrl(data.pfp, buildAvatarFallback(data.name));

  return `
    <article class="rounded-3xl border border-[var(--sy-border)] bg-[var(--sy-surface)] p-6 shadow-xl text-center space-y-4">
      <img src="${safeAvatar}" alt="${escapeHtml(data.name)}" class="w-24 h-24 rounded-full object-cover mx-auto border-2 border-[var(--sy-border)] bg-[var(--sy-surface-muted)]">
      <div>
        <h2 class="text-xl font-black inline-flex items-center justify-center max-w-full">
          <span class="truncate">${escapeHtml(data.name)}</span>
          ${data.isVerified ? getVerifiedBadgeMarkup(18) : ''}
        </h2>
        <p class="text-[11px] font-extrabold uppercase tracking-wider text-blue-500 mt-1">Community Group</p>
      </div>
      ${data.description ? `<p class="text-xs leading-relaxed text-[var(--sy-text-secondary)] whitespace-pre-wrap break-words">${escapeHtml(data.description)}</p>` : ''}
      <div class="grid grid-cols-2 gap-3 pt-2 border-t border-[var(--sy-border)]">
        <div>
          <p class="text-base font-black text-[var(--sy-text)] tabular-nums">${data.membersCount}</p>
          <p class="text-[10px] font-semibold text-[var(--sy-text-muted)] uppercase tracking-wider">Members</p>
        </div>
        <div>
          <p class="text-base font-black text-[var(--sy-text)] tabular-nums">${data.adminsCount}</p>
          <p class="text-[10px] font-semibold text-[var(--sy-text-muted)] uppercase tracking-wider">Admins</p>
        </div>
      </div>
    </article>`;
}

export async function openGuestPublicViewer(route: ParsedShareRoute): Promise<void> {
  if (route.kind === 'story') return;
  const screen = document.getElementById('screen-public-viewer');
  const bodyEl = document.getElementById('public-viewer-body');
  const titleEl = document.getElementById('public-viewer-title');
  if (!screen || !bodyEl || !titleEl) return;

  activeGuestShareUrl =
    route.kind === 'profile'
      ? buildShareUrl('profile', route.username || route.id)
      : buildShareUrl(route.kind, route.id);

  const labelMap: Record<Exclude<ParsedShareRoute['kind'], 'story'>, string> = {
    post: 'Public Post',
    reel: 'Public Reel',
    video: 'Public Video',
    photo: 'Public Photo',
    profile: 'Syphra Profile',
    group: 'Syphra Group',
  };
  titleEl.textContent = labelMap[route.kind];
  bodyEl.innerHTML = `
    <div class="rounded-3xl border border-[var(--sy-border)] bg-[var(--sy-surface)] p-8 text-center space-y-3">
      <div class="w-10 h-10 mx-auto rounded-full border-2 border-blue-500 border-t-transparent animate-spin"></div>
      <p class="text-xs font-semibold text-[var(--sy-text-muted)]">Loading public preview...</p>
    </div>`;
  screen.classList.remove('hidden');

  try {
    const queryId = route.kind === 'profile' ? (route.username || route.id) : route.id;
    const res = await fetch(
      `/api/public-content?type=${encodeURIComponent(route.kind)}&id=${encodeURIComponent(queryId)}`,
      { method: 'GET', cache: 'no-store' },
    );
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; data?: PublicPayload; error?: string };
    if (!res.ok || !json.ok || !json.data) {
      bodyEl.innerHTML = `
        <div class="rounded-3xl border border-[var(--sy-border)] bg-[var(--sy-surface)] p-7 text-center space-y-3">
          <img src="${BRAND_FALLBACK_ICON}" alt="Syphra" class="w-14 h-14 mx-auto rounded-2xl border border-[var(--sy-border)] object-cover">
          <h2 class="text-base font-black text-[var(--sy-text)]">Content Unavailable</h2>
          <p class="text-xs text-[var(--sy-text-muted)] leading-relaxed">${escapeHtml(json.error || 'This link may be private, removed, or require signing in to view.')}</p>
        </div>`;
      return;
    }

    if (json.data.kind === 'profile') {
      bodyEl.innerHTML = renderGuestProfileHtml(json.data);
    } else if (json.data.kind === 'group') {
      bodyEl.innerHTML = renderGuestGroupHtml(json.data);
    } else {
      bodyEl.innerHTML = renderGuestPostHtml(json.data);
    }
  } catch {
    bodyEl.innerHTML = `
      <div class="rounded-3xl border border-[var(--sy-border)] bg-[var(--sy-surface)] p-7 text-center space-y-3">
        <img src="${BRAND_FALLBACK_ICON}" alt="Syphra" class="w-14 h-14 mx-auto rounded-2xl border border-[var(--sy-border)] object-cover">
        <h2 class="text-base font-black text-[var(--sy-text)]">Unable to Load Preview</h2>
        <p class="text-xs text-[var(--sy-text-muted)] leading-relaxed">Please check your internet connection or sign in to open this link in Syphra.</p>
      </div>`;
  }
}
