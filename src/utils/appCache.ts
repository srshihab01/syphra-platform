import type { ChatMessage, ProfileVisibility, UserProfile } from '../types/models';
import { sanitizeUrl } from './sanitize';

export const ME_DISPLAY_CACHE_KEY = 'syphra_me_cache_v1';
export const USERS_SNAPSHOT_STORAGE_KEY = 'syphra_users_cache_v1';
export const CHATS_MESSAGES_CACHE_KEY = 'syphra_chat_msgs_v1';

const USERS_MAX_AGE_MS = 7 * 24 * 60 * 60_000;
const USERS_MAX_ENTRIES = 120;
const CHAT_CACHE_MAX_ROOMS = 15;
const CHAT_CACHE_MAX_MSGS_PER_ROOM = 30;
const MAX_ME_DATA_URI_LEN = 65_000;
const MAX_CACHE_DATA_URI_LEN = 24_000;
const MAX_POST_EMBED_DATA_URI_LEN = 12_000;

export type CachedUserEntry = Pick<
  UserProfile,
  | 'uid'
  | 'name'
  | 'username'
  | 'pfp'
  | 'coverPhoto'
  | 'bio'
  | 'isVerified'
  | 'channelLink'
  | 'joined'
  | 'followingVisibility'
  | 'postsVisibility'
  | 'phoneVisibility'
  | 'emailVisibility'
> & {
  cachedAt?: number;
};

export function isPlaceholderDisplayName(name: string | undefined | null): boolean {
  const clean = (name || '').trim().toLowerCase();
  if (!clean) return true;
  if (
    ['syphra user', 'syphra chat', 'user', 'none', 'null', 'undefined', 'loading', 'loading...'].includes(
      clean,
    )
  ) {
    return true;
  }
  return /^@/.test(clean);
}

/**
 * Preserves ALL real http(s) URLs regardless of length and allows compressed raster data URIs
 * up to maxDataUriLen. Never caches generated SVG fallback initials as a real user photo.
 */
export function sanitizeCacheableImageUrl(
  url: unknown,
  maxDataUriLen = MAX_CACHE_DATA_URI_LEN,
): string {
  if (typeof url === 'string') {
    const raw = url.trim().toLowerCase();
    if (!raw || raw === 'none' || raw === 'null' || raw === 'undefined' || raw === 'about:blank') {
      return '';
    }
  }
  const clean = sanitizeUrl(url);
  if (!clean) return '';
  if (clean.startsWith('data:image/svg+xml')) return '';
  if (clean.startsWith('data:')) {
    return clean.length <= maxDataUriLen ? clean : '';
  }
  return clean;
}

export function sanitizePostEmbeddedAvatar(url: unknown): string {
  return sanitizeCacheableImageUrl(url, MAX_POST_EMBED_DATA_URI_LEN);
}

function safeSetLocalStorage(key: string, value: string): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function readMeCache(uid: string): UserProfile | null {
  try {
    if (typeof localStorage === 'undefined' || !uid) return null;
    const raw = localStorage.getItem(ME_DISPLAY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserProfile>;
    if (!parsed || parsed.uid !== uid || isPlaceholderDisplayName(parsed.name)) return null;
    return {
      uid,
      name: String(parsed.name || '').trim(),
      username: String(parsed.username || '').trim(),
      phone: '',
      email: '',
      bio: typeof parsed.bio === 'string' ? parsed.bio : '',
      pfp: sanitizeCacheableImageUrl(parsed.pfp, MAX_ME_DATA_URI_LEN),
      coverPhoto: sanitizeCacheableImageUrl(parsed.coverPhoto, MAX_ME_DATA_URI_LEN),
      isVerified: Boolean(parsed.isVerified),
      followingVisibility: (parsed.followingVisibility || 'public') as ProfileVisibility,
      postsVisibility: (parsed.postsVisibility || 'public') as ProfileVisibility,
      phoneVisibility: (parsed.phoneVisibility || 'private') as ProfileVisibility,
      emailVisibility: (parsed.emailVisibility || 'private') as ProfileVisibility,
      channelLink: typeof parsed.channelLink === 'string' ? parsed.channelLink : undefined,
      joined: Number(parsed.joined || Date.now()),
    };
  } catch {
    return null;
  }
}

export function writeMeCache(profile: UserProfile): void {
  if (!profile?.uid || isPlaceholderDisplayName(profile.name)) return;
  const existing = readMeCache(profile.uid);
  const nextPfp = sanitizeCacheableImageUrl(profile.pfp, MAX_ME_DATA_URI_LEN) || existing?.pfp || '';
  const nextCover =
    profile.coverPhoto === ''
      ? ''
      : sanitizeCacheableImageUrl(profile.coverPhoto, MAX_ME_DATA_URI_LEN) || existing?.coverPhoto || '';
  const slim = {
    uid: profile.uid,
    name: profile.name.trim(),
    username: (profile.username || '').trim(),
    bio: typeof profile.bio === 'string' ? profile.bio.slice(0, 320) : existing?.bio || '',
    pfp: nextPfp,
    coverPhoto: nextCover,
    isVerified: Boolean(profile.isVerified),
    followingVisibility: profile.followingVisibility || existing?.followingVisibility || 'public',
    postsVisibility: profile.postsVisibility || existing?.postsVisibility || 'public',
    phoneVisibility: profile.phoneVisibility || existing?.phoneVisibility || 'private',
    emailVisibility: profile.emailVisibility || existing?.emailVisibility || 'private',
    channelLink: profile.channelLink || existing?.channelLink || '',
    joined: Number(profile.joined || existing?.joined || Date.now()),
  };
  if (!safeSetLocalStorage(ME_DISPLAY_CACHE_KEY, JSON.stringify(slim))) {
    // Quota fallback: keep URL-based avatars/covers and drop oversized base64 data URIs
    safeSetLocalStorage(
      ME_DISPLAY_CACHE_KEY,
      JSON.stringify({
        ...slim,
        pfp: slim.pfp.startsWith('data:') ? '' : slim.pfp,
        coverPhoto: slim.coverPhoto.startsWith('data:') ? '' : slim.coverPhoto,
      }),
    );
  }
}

export function readUsersCacheStore(): Record<string, CachedUserEntry> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(USERS_SNAPSHOT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { savedAt?: number; users?: Record<string, CachedUserEntry> };
    if (!parsed || typeof parsed !== 'object' || !parsed.users || typeof parsed.users !== 'object') {
      return {};
    }
    const now = Date.now();
    const valid: Record<string, CachedUserEntry> = {};
    Object.entries(parsed.users).forEach(([uid, entry]) => {
      if (!uid || !entry || typeof entry !== 'object') return;
      if (isPlaceholderDisplayName(entry.name)) return;
      const entryTs = Number(entry.cachedAt || parsed.savedAt || 0);
      if (entryTs && now - entryTs > USERS_MAX_AGE_MS) return;
      valid[uid] = {
        ...entry,
        uid,
        pfp: sanitizeCacheableImageUrl(entry.pfp),
        coverPhoto: sanitizeCacheableImageUrl(entry.coverPhoto),
      };
    });
    return valid;
  } catch {
    return {};
  }
}

export function mergeUserCacheEntry(
  existing: CachedUserEntry | undefined,
  incoming: UserProfile,
): CachedUserEntry {
  const incomingPfp = sanitizeCacheableImageUrl(incoming.pfp);
  const incomingCover = sanitizeCacheableImageUrl(incoming.coverPhoto);
  return {
    uid: incoming.uid,
    name: incoming.name.trim(),
    username: (incoming.username || existing?.username || '').trim(),
    pfp: incomingPfp || existing?.pfp || '',
    coverPhoto:
      incoming.coverPhoto === '' ? '' : incomingCover || existing?.coverPhoto || '',
    bio: typeof incoming.bio === 'string' && incoming.bio ? incoming.bio.slice(0, 240) : existing?.bio || '',
    isVerified: incoming.isVerified !== undefined ? Boolean(incoming.isVerified) : Boolean(existing?.isVerified),
    channelLink: incoming.channelLink || existing?.channelLink || '',
    joined: Number(incoming.joined || existing?.joined || 0),
    followingVisibility: incoming.followingVisibility || existing?.followingVisibility,
    postsVisibility: incoming.postsVisibility || existing?.postsVisibility,
    phoneVisibility: incoming.phoneVisibility || existing?.phoneVisibility,
    emailVisibility: incoming.emailVisibility || existing?.emailVisibility,
    cachedAt: Date.now(),
  };
}

export function writeUsersCacheStore(map: Map<string, CachedUserEntry>): void {
  const sorted = Array.from(map.entries())
    .filter(([, p]) => p && p.uid && !isPlaceholderDisplayName(p.name))
    .sort((a, b) => Number(a[1].cachedAt || 0) - Number(b[1].cachedAt || 0))
    .slice(-USERS_MAX_ENTRIES);
  if (sorted.length === 0) return;

  const out: Record<string, CachedUserEntry> = {};
  sorted.forEach(([uid, entry]) => {
    out[uid] = entry;
  });

  if (!safeSetLocalStorage(USERS_SNAPSHOT_STORAGE_KEY, JSON.stringify({ savedAt: Date.now(), users: out }))) {
    // Quota fallback: drop data URI images before giving up on caching names & URL avatars
    const slimOut: Record<string, CachedUserEntry> = {};
    sorted.slice(-60).forEach(([uid, entry]) => {
      slimOut[uid] = {
        ...entry,
        pfp: entry.pfp.startsWith('data:') ? '' : entry.pfp,
        coverPhoto: entry.coverPhoto?.startsWith('data:') ? '' : entry.coverPhoto || '',
      };
    });
    safeSetLocalStorage(USERS_SNAPSHOT_STORAGE_KEY, JSON.stringify({ savedAt: Date.now(), users: slimOut }));
  }
}

type CachedRoomMessages = {
  savedAt: number;
  entries: Array<[string, ChatMessage]>;
};

type AllChatMessagesCache = Record<string, CachedRoomMessages>;

function readAllChatMessagesCache(): AllChatMessagesCache {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(CHATS_MESSAGES_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as AllChatMessagesCache;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function readCachedChatMessages(chatId: string): Array<[string, ChatMessage]> {
  if (!chatId) return [];
  const all = readAllChatMessagesCache();
  const room = all[chatId];
  if (!room || !Array.isArray(room.entries)) return [];
  const now = Date.now();
  return room.entries.filter(([k, m]) => Boolean(k && m && (!m.expiresAt || m.expiresAt > now)));
}

export function writeCachedChatMessages(chatId: string, entries: Array<[string, ChatMessage]>): void {
  if (!chatId) return;
  const all = readAllChatMessagesCache();
  const trimmed: Array<[string, ChatMessage]> = entries
    .slice(-CHAT_CACHE_MAX_MSGS_PER_ROOM)
    .map(([k, msg]) => [
      k,
      {
        ...msg,
        // Never bloat localStorage with giant inline base64 media payloads
        mediaUrl:
          typeof msg.mediaUrl === 'string' && msg.mediaUrl.startsWith('data:') && msg.mediaUrl.length > 8000
            ? null
            : msg.mediaUrl,
      },
    ]);
  all[chatId] = { savedAt: Date.now(), entries: trimmed };

  const ordered = Object.entries(all)
    .sort((a, b) => Number(a[1]?.savedAt || 0) - Number(b[1]?.savedAt || 0))
    .slice(-CHAT_CACHE_MAX_ROOMS);
  const next: AllChatMessagesCache = {};
  ordered.forEach(([id, data]) => {
    next[id] = data;
  });

  if (!safeSetLocalStorage(CHATS_MESSAGES_CACHE_KEY, JSON.stringify(next))) {
    // Keep only the 6 most recent rooms on tight storage quota
    const tiny: AllChatMessagesCache = {};
    ordered.slice(-6).forEach(([id, data]) => {
      tiny[id] = data;
    });
    safeSetLocalStorage(CHATS_MESSAGES_CACHE_KEY, JSON.stringify(tiny));
  }
}

export function removeCachedChatMessages(chatId: string): void {
  if (!chatId) return;
  const all = readAllChatMessagesCache();
  if (!(chatId in all)) return;
  delete all[chatId];
  safeSetLocalStorage(CHATS_MESSAGES_CACHE_KEY, JSON.stringify(all));
}

export function clearAllAppCaches(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    [
      'syphra_home_cache_v2',
      'syphra_home_cache_v1',
      'syphra_reels_cache_v2',
      'syphra_reels_cache_v1',
      'syphra_stories_cache_v2',
      'syphra_stories_cache_v1',
      USERS_SNAPSHOT_STORAGE_KEY,
      CHATS_MESSAGES_CACHE_KEY,
      'syphra_chats_cache_v1',
    ].forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}
