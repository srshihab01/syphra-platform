export type ShareLinkKind = 'post' | 'reel' | 'video' | 'photo' | 'profile' | 'group';

export interface ParsedShareRoute {
  kind: ShareLinkKind | 'story';
  id: string;
  authorUid?: string;
  postId?: string;
  username?: string;
  storyId?: string;
}

const DEFAULT_FALLBACK_ORIGIN = 'https://syphra.com';

export function normalizeOriginUrl(raw?: string | null): string {
  const value = (raw || '').trim();
  if (!value) return '';
  try {
    const parsed = new URL(value.startsWith('http://') || value.startsWith('https://') ? value : `https://${value}`);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function getActiveOrigin(overridePublicUrl?: string | null): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    const currentOrigin = normalizeOriginUrl(window.location.origin);
    if (currentOrigin) return currentOrigin;
  }
  const override = normalizeOriginUrl(overridePublicUrl);
  if (override) return override;
  return DEFAULT_FALLBACK_ORIGIN;
}

export function resolvePostShareKind(post?: {
  postType?: string;
  mediaType?: string;
  type?: string;
  isReel?: boolean;
  mediaUrl?: string;
  image?: string;
  video?: string;
} | null): 'reel' | 'video' | 'photo' | 'post' {
  if (!post) return 'post';
  const postType = String(post.postType || post.type || '').toLowerCase();
  const mediaType = String(post.mediaType || '').toLowerCase();
  if (post.isReel || postType === 'reel') return 'reel';
  if (postType === 'video' || mediaType === 'video' || Boolean(post.video)) return 'video';
  if (postType === 'photo' || postType === 'image' || mediaType === 'image' || Boolean(post.image)) return 'photo';
  if (mediaType.startsWith('video')) return 'video';
  if (mediaType.startsWith('image')) return 'photo';
  return 'post';
}

export function buildCompositePostId(authorUid?: string | null, postId?: string | null): string {
  const a = String(authorUid || '').trim();
  const p = String(postId || '').trim();
  if (a && p) return `${a}_${p}`;
  return p || a;
}

export function sanitizeUsernameSlug(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '');
}

export const RESERVED_ROOT_PATHS = new Set([
  'post',
  'reel',
  'video',
  'photo',
  'group',
  'story',
  'api',
  'assets',
  'about',
  'terms',
  'privacy',
  'disclaimer',
  'contact',
  'support',
  'settings',
  'security',
  'home',
  'chats',
  'reels',
  'profile',
  'notifications',
  'login',
  'signin',
  'signup',
  'auth',
  'admin',
  'static',
  'favicon.ico',
  'robots.txt',
  'sitemap.xml',
  'manifest.webmanifest',
  'sw.js',
  'index.html',
]);

export function buildSharePath(kind: ShareLinkKind, id: string): string {
  const cleanId = String(id || '').trim();
  if (kind === 'profile') {
    const handle = sanitizeUsernameSlug(cleanId);
    return handle ? `/${encodeURIComponent(handle)}` : '/';
  }
  if (!cleanId) return '/';
  return `/${kind}/${encodeURIComponent(cleanId)}`;
}

export function buildShareUrl(
  kind: ShareLinkKind,
  id: string,
  overrideOrigin?: string | null,
): string {
  const origin = getActiveOrigin(overrideOrigin);
  return `${origin}${buildSharePath(kind, id)}`;
}

export function buildPostShareUrl(
  post: {
    id?: string;
    authorUid?: string;
    postType?: string;
    mediaType?: string;
    type?: string;
    isReel?: boolean;
    mediaUrl?: string;
    image?: string;
    video?: string;
  } | null,
  authorUidFallback?: string,
  postIdFallback?: string,
  overrideOrigin?: string | null,
): string {
  const kind = resolvePostShareKind(post);
  const postId = String(post?.id || postIdFallback || '').trim();
  const fallbackId = postId || String(post?.authorUid || authorUidFallback || '').trim();
  return buildShareUrl(kind, fallbackId, overrideOrigin);
}

function splitCompositeKey(rawId: string): { authorUid?: string; postId: string } {
  const decoded = rawId.trim();
  const sepIdx = decoded.indexOf('_');
  if (sepIdx > 0 && sepIdx < decoded.length - 1) {
    return {
      authorUid: decoded.slice(0, sepIdx),
      postId: decoded.slice(sepIdx + 1),
    };
  }
  return { postId: decoded };
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function parseShareRoute(pathname: string, search = ''): ParsedShareRoute | null {
  const params = new URLSearchParams(search || '');

  // Optional internal handoff from Netlify share-preview function
  const routeOverride = params.get('__route');
  const rawPath = (routeOverride || pathname || '/').trim();
  const normalizedPath = rawPath.replace(/\/+$/, '') || '/';

  // Legacy /@username support
  const legacyProfileMatch = normalizedPath.match(/^\/@([^/]+)$/);
  if (legacyProfileMatch) {
    const username = sanitizeUsernameSlug(safeDecode(legacyProfileMatch[1]));
    if (username) {
      return { kind: 'profile', id: username, username };
    }
  }

  // /post/:id, /reel/:id, /video/:id, /photo/:id, /group/:id
  const match = normalizedPath.match(/^\/(post|reel|video|photo|group)\/([^/]+)$/);
  if (match) {
    const kind = match[1] as Exclude<ShareLinkKind, 'profile'>;
    const rawId = safeDecode(match[2]).trim();
    if (!rawId) return null;
    if (kind === 'group') {
      return { kind: 'group', id: rawId };
    }
    const { authorUid, postId } = splitCompositeKey(rawId);
    return {
      kind,
      id: rawId,
      authorUid,
      postId,
    };
  }

  // Clean /username profile link (no @)
  const cleanProfileMatch = normalizedPath.match(/^\/([^/]+)$/);
  if (cleanProfileMatch) {
    const rawSeg = safeDecode(cleanProfileMatch[1]).trim();
    const lowerSeg = rawSeg.toLowerCase();
    if (
      rawSeg &&
      !rawSeg.startsWith('.') &&
      !RESERVED_ROOT_PATHS.has(lowerSeg) &&
      !/\.(?:js|css|png|jpe?g|webp|svg|ico|json|xml|txt|html|map|woff2?)$/i.test(rawSeg)
    ) {
      const username = sanitizeUsernameSlug(rawSeg);
      if (username) {
        return { kind: 'profile', id: username, username };
      }
    }
  }

  // Legacy query-string support (?post=uid_postId, ?story=uid_storyId)
  const postParam = params.get('post');
  if (postParam) {
    const rawId = postParam.trim();
    const { authorUid, postId } = splitCompositeKey(rawId);
    return {
      kind: 'post',
      id: rawId,
      authorUid,
      postId,
    };
  }

  const storyParam = params.get('story');
  if (storyParam) {
    const rawId = storyParam.trim();
    const sepIdx = rawId.indexOf('_');
    const authorUid = sepIdx > 0 ? rawId.slice(0, sepIdx) : rawId;
    const storyId = sepIdx > 0 ? rawId.slice(sepIdx + 1) : undefined;
    if (authorUid) {
      return {
        kind: 'story',
        id: rawId,
        authorUid,
        storyId,
      };
    }
  }

  return null;
}
