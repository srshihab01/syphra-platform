import { getAdminRtdb, isAdminConfigured } from './shared/firebaseAdmin.ts';

const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=30, s-maxage=60',
  'X-Content-Type-Options': 'nosniff',
};

type PublicContentType = 'post' | 'reel' | 'video' | 'photo' | 'profile' | 'group';

const ALLOWED_TYPES = new Set<PublicContentType>(['post', 'reel', 'video', 'photo', 'profile', 'group']);

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function sanitizeSafeUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function clampText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function isValidRtdbKey(key: string): boolean {
  return Boolean(key) && key.length <= 160 && !/[.#$[\]/]/.test(key);
}

function countObjectKeys(val: unknown): number {
  if (!val || typeof val !== 'object') return 0;
  return Object.keys(val as Record<string, unknown>).length;
}

function deriveCloudinaryVideoThumbnail(videoUrl: string): string {
  if (!videoUrl) return '';
  try {
    const parsed = new URL(videoUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (parsed.hostname.toLowerCase() !== 'res.cloudinary.com') return '';
    const marker = '/video/upload/';
    const idx = parsed.pathname.indexOf(marker);
    if (idx < 0) return '';
    const before = parsed.pathname.slice(0, idx + marker.length);
    const after = parsed.pathname.slice(idx + marker.length);
    const transformed = after.startsWith('so_') || after.startsWith('f_jpg')
      ? after
      : `so_0,f_jpg,q_auto,w_1200/${after}`;
    parsed.pathname = `${before}${transformed}`.replace(/\.(mp4|webm|mov|m4v|mkv)$/i, '.jpg');
    parsed.search = '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export interface SanitizedPublicPost {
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

export interface SanitizedPublicProfile {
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

export interface SanitizedPublicGroup {
  kind: 'group';
  id: string;
  name: string;
  description: string;
  pfp: string;
  isVerified: boolean;
  membersCount: number;
  adminsCount: number;
}

export async function resolvePublicPostRecord(
  rawId: string,
  requestedKind: 'post' | 'reel' | 'video' | 'photo',
): Promise<SanitizedPublicPost | null> {
  const db = getAdminRtdb();
  const cleanId = rawId.trim();
  if (!cleanId || cleanId.length > 260) return null;

  let authorUid = '';
  let postId = '';
  let postVal: Record<string, unknown> | null = null;

  // 1) Try composite format: authorUid_postId
  const sepIdx = cleanId.indexOf('_');
  if (sepIdx > 0 && sepIdx < cleanId.length - 1) {
    const candidateAuthor = cleanId.slice(0, sepIdx);
    const candidatePost = cleanId.slice(sepIdx + 1);
    if (isValidRtdbKey(candidateAuthor) && isValidRtdbKey(candidatePost)) {
      const snap = await db.ref(`posts/${candidateAuthor}/${candidatePost}`).get();
      if (snap.exists() && snap.val() && typeof snap.val() === 'object') {
        authorUid = candidateAuthor;
        postId = candidatePost;
        postVal = snap.val() as Record<string, unknown>;
      }
    }
  }

  // 2) Try share_index/{postId} for clean single-segment IDs
  if (!postVal && isValidRtdbKey(cleanId)) {
    const idxSnap = await db.ref(`share_index/${cleanId}`).get();
    if (idxSnap.exists() && idxSnap.val() && typeof idxSnap.val() === 'object') {
      const idx = idxSnap.val() as { authorUid?: unknown; postId?: unknown };
      const idxAuthor = typeof idx.authorUid === 'string' ? idx.authorUid.trim() : '';
      const idxPost = typeof idx.postId === 'string' ? idx.postId.trim() : cleanId;
      if (isValidRtdbKey(idxAuthor) && isValidRtdbKey(idxPost)) {
        const snap = await db.ref(`posts/${idxAuthor}/${idxPost}`).get();
        if (snap.exists() && snap.val() && typeof snap.val() === 'object') {
          authorUid = idxAuthor;
          postId = idxPost;
          postVal = snap.val() as Record<string, unknown>;
        }
      }
    }
  }

  // 3) Bounded legacy fallback for older posts created before share_index existed
  if (!postVal && isValidRtdbKey(cleanId)) {
    try {
      const legacyScan = await Promise.race([
        db.ref('posts').limitToLast(200).get(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
      ]);
      if (legacyScan && legacyScan.exists() && typeof legacyScan.val() === 'object') {
        const tree = legacyScan.val() as Record<string, Record<string, unknown>>;
        for (const [candidateAuthor, authorPosts] of Object.entries(tree)) {
          if (!authorPosts || typeof authorPosts !== 'object') continue;
          const match = authorPosts[cleanId];
          if (match && typeof match === 'object') {
            authorUid = candidateAuthor;
            postId = cleanId;
            postVal = match as Record<string, unknown>;
            // Lazily backfill share_index so future previews are instant O(1)
            void db.ref(`share_index/${cleanId}`).set({
              authorUid: candidateAuthor,
              postId: cleanId,
              kind: requestedKind,
              updatedAt: Date.now(),
            }).catch(() => {});
            break;
          }
        }
      }
    } catch {
      // ignore timeout or legacy scan error
    }
  }

  if (!postVal || !authorUid || !postId) return null;

  // Enforce visibility privacy — only public posts are exposed to guests
  const visibility = typeof postVal.visibility === 'string' ? postVal.visibility.toLowerCase() : 'public';
  if (visibility === 'private' || visibility === 'contacts' || visibility === 'friends') {
    return null;
  }

  const authorSnap = await db.ref(`users/${authorUid}`).get();
  const authorVal = (authorSnap.exists() && typeof authorSnap.val() === 'object'
    ? authorSnap.val()
    : {}) as Record<string, unknown>;

  if (authorVal.permanentlyDisabled === true || Boolean(authorVal.deletedAt)) return null;
  const authorPostsVis = typeof authorVal.postsVisibility === 'string' ? authorVal.postsVisibility.toLowerCase() : 'public';
  if (authorPostsVis === 'private') return null;

  const rawMediaUrl =
    sanitizeSafeUrl(postVal.mediaUrl) ||
    sanitizeSafeUrl(postVal.video) ||
    sanitizeSafeUrl(postVal.image) ||
    sanitizeSafeUrl(postVal.url);
  const rawThumb =
    sanitizeSafeUrl(postVal.thumbnailUrl) ||
    sanitizeSafeUrl(postVal.thumb) ||
    sanitizeSafeUrl(postVal.thumbnail) ||
    sanitizeSafeUrl(postVal.poster) ||
    sanitizeSafeUrl(postVal.cover);
  const rawMediaType = String(postVal.mediaType || postVal.type || '').toLowerCase();
  const postType = String(postVal.postType || '').toLowerCase();

  let mediaType: 'image' | 'video' | 'none' = 'none';
  if (rawMediaType === 'video' || postType === 'video' || postType === 'reel' || Boolean(postVal.video)) {
    mediaType = 'video';
  } else if (rawMediaType === 'image' || rawMediaType === 'photo' || postType === 'photo' || Boolean(postVal.image)) {
    mediaType = 'image';
  } else if (rawMediaUrl) {
    mediaType = /\.(mp4|webm|mov)(\?|$)/i.test(rawMediaUrl) ? 'video' : 'image';
  }

  let resolvedKind: 'post' | 'reel' | 'video' | 'photo' = requestedKind;
  if (postType === 'reel' || postVal.isReel === true) resolvedKind = 'reel';
  else if (mediaType === 'video' && requestedKind === 'post') resolvedKind = 'video';
  else if (mediaType === 'image' && requestedKind === 'post') resolvedKind = 'photo';

  const compositeId = `${authorUid}_${postId}`;
  const [reactSnap, commentSnap] = await Promise.all([
    db.ref(`post_reactions/${compositeId}`).get().catch(() => null),
    db.ref(`post_comments/${compositeId}`).get().catch(() => null),
  ]);

  const resolvedThumb =
    rawThumb ||
    (mediaType === 'image' ? rawMediaUrl : '') ||
    (mediaType === 'video' ? deriveCloudinaryVideoThumbnail(rawMediaUrl) : '');

  return {
    kind: resolvedKind,
    id: postId,
    compositeId,
    authorUid,
    authorName: clampText(authorVal.name, 80) || 'Syphra Member',
    authorUsername: clampText(authorVal.username, 40).replace(/^@+/, ''),
    authorPfp: sanitizeSafeUrl(authorVal.pfp),
    authorVerified: authorVal.isVerified === true,
    caption: clampText(postVal.caption || postVal.text || postVal.description, 1200),
    mediaUrl: rawMediaUrl,
    thumbnailUrl: resolvedThumb,
    mediaType,
    time: typeof postVal.time === 'number' ? postVal.time : 0,
    likesCount: reactSnap && reactSnap.exists() ? countObjectKeys(reactSnap.val()) : 0,
    commentsCount: commentSnap && commentSnap.exists() ? countObjectKeys(commentSnap.val()) : 0,
  };
}

export async function resolvePublicProfileRecord(rawHandle: string): Promise<SanitizedPublicProfile | null> {
  const db = getAdminRtdb();
  const handle = rawHandle.trim().replace(/^@+/, '').toLowerCase();
  if (!handle || handle.length > 60 || !isValidRtdbKey(handle)) return null;

  let uid = '';
  const idxSnap = await db.ref(`username_index/${handle}`).get();
  if (idxSnap.exists() && typeof idxSnap.val() === 'string') {
    uid = idxSnap.val().trim();
  }

  // Fallback: direct UID check only if handle wasn't found in index
  if (!uid) {
    const directSnap = await db.ref(`users/${handle}`).get();
    if (directSnap.exists()) {
      uid = handle;
    }
  }

  if (!uid || !isValidRtdbKey(uid)) return null;

  const userSnap = await db.ref(`users/${uid}`).get();
  if (!userSnap.exists() || typeof userSnap.val() !== 'object') return null;
  const userVal = userSnap.val() as Record<string, unknown>;
  if (userVal.permanentlyDisabled === true || Boolean(userVal.deletedAt)) return null;

  const [followersSnap, followingSnap, postsSnap] = await Promise.all([
    db.ref(`followers/${uid}`).get().catch(() => null),
    db.ref(`following/${uid}`).get().catch(() => null),
    db.ref(`posts/${uid}`).get().catch(() => null),
  ]);

  let publicPostsCount = 0;
  if (postsSnap && postsSnap.exists() && typeof postsSnap.val() === 'object') {
    const authorPostsVis = typeof userVal.postsVisibility === 'string' ? userVal.postsVisibility.toLowerCase() : 'public';
    if (authorPostsVis !== 'private') {
      Object.values(postsSnap.val() as Record<string, Record<string, unknown>>).forEach((p) => {
        if (!p || typeof p !== 'object') return;
        const vis = typeof p.visibility === 'string' ? p.visibility.toLowerCase() : 'public';
        if (vis !== 'private' && vis !== 'contacts' && vis !== 'friends') publicPostsCount += 1;
      });
    }
  }

  // Strictly public fields ONLY (never email, phone, password, warning, etc.)
  return {
    kind: 'profile',
    uid,
    name: clampText(userVal.name, 80) || 'Syphra Member',
    username: clampText(userVal.username, 40).replace(/^@+/, '') || handle,
    bio: clampText(userVal.bio, 400),
    pfp: sanitizeSafeUrl(userVal.pfp),
    cover: sanitizeSafeUrl(userVal.cover || userVal.coverPhoto),
    isVerified: userVal.isVerified === true,
    followersCount: followersSnap && followersSnap.exists() ? countObjectKeys(followersSnap.val()) : 0,
    followingCount: followingSnap && followingSnap.exists() ? countObjectKeys(followingSnap.val()) : 0,
    postsCount: publicPostsCount,
  };
}

export async function resolvePublicGroupRecord(rawGroupId: string): Promise<SanitizedPublicGroup | null> {
  const db = getAdminRtdb();
  const groupId = rawGroupId.trim();
  if (!isValidRtdbKey(groupId)) return null;

  const snap = await db.ref(`groups/${groupId}`).get();
  if (!snap.exists() || typeof snap.val() !== 'object') return null;
  const g = snap.val() as Record<string, unknown>;

  return {
    kind: 'group',
    id: groupId,
    name: clampText(g.name, 90) || 'Syphra Group',
    description: clampText(g.description || g.desc, 500),
    pfp: sanitizeSafeUrl(g.pfp || g.photo),
    isVerified: g.isVerified === true,
    membersCount: countObjectKeys(g.members),
    adminsCount: countObjectKeys(g.admins),
  };
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }
  if (!isAdminConfigured()) {
    return jsonResponse(503, { error: 'Public content preview is temporarily unavailable.' });
  }

  const url = new URL(req.url);
  const typeParam = (url.searchParams.get('type') || '').trim().toLowerCase() as PublicContentType;
  const idParam = (url.searchParams.get('id') || '').trim();

  if (!ALLOWED_TYPES.has(typeParam) || !idParam || idParam.length > 260) {
    return jsonResponse(400, { error: 'Invalid public content request.' });
  }

  try {
    if (typeParam === 'profile') {
      const data = await resolvePublicProfileRecord(idParam);
      if (!data) return jsonResponse(404, { error: 'Profile not found.' });
      return jsonResponse(200, { ok: true, data });
    }
    if (typeParam === 'group') {
      const data = await resolvePublicGroupRecord(idParam);
      if (!data) return jsonResponse(404, { error: 'Group not found.' });
      return jsonResponse(200, { ok: true, data });
    }
    const data = await resolvePublicPostRecord(idParam, typeParam);
    if (!data) return jsonResponse(404, { error: 'Content not found or private.' });
    return jsonResponse(200, { ok: true, data });
  } catch (err) {
    console.error('[public-content] error:', err);
    return jsonResponse(500, { error: 'Unable to load public content.' });
  }
}
