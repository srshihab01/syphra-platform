import type { PostRecord, UserProfile } from '../types/models';

export interface RankablePost extends PostRecord {
  author: UserProfile;
  likesCount: number;
  commentsCount: number;
}

interface InterestProfile {
  authorScores: Record<string, number>;
  tagScores: Record<string, number>;
  typeScores: Record<string, number>;
  recentSeen: string[];
}

const STORAGE_KEY = 'syphra_ai_ranking_v1';
const MAX_TRACKED_KEYS = 80;
const MAX_SEEN_IDS = 120;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'from', 'have', 'just', 'your', 'about', 'what', 'when',
  'are', 'was', 'were', 'been', 'will', 'you', 'our', 'not', 'but', 'all', 'can', 'has', 'had', 'out',
]);

function readProfile(): InterestProfile {
  try {
    if (typeof localStorage === 'undefined') {
      return { authorScores: {}, tagScores: {}, typeScores: {}, recentSeen: [] };
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { authorScores: {}, tagScores: {}, typeScores: {}, recentSeen: [] };
    const parsed = JSON.parse(raw) as Partial<InterestProfile>;
    return {
      authorScores: parsed.authorScores && typeof parsed.authorScores === 'object' ? parsed.authorScores : {},
      tagScores: parsed.tagScores && typeof parsed.tagScores === 'object' ? parsed.tagScores : {},
      typeScores: parsed.typeScores && typeof parsed.typeScores === 'object' ? parsed.typeScores : {},
      recentSeen: Array.isArray(parsed.recentSeen) ? parsed.recentSeen.slice(-MAX_SEEN_IDS) : [],
    };
  } catch {
    return { authorScores: {}, tagScores: {}, typeScores: {}, recentSeen: [] };
  }
}

function pruneMap(map: Record<string, number>): Record<string, number> {
  const entries = Object.entries(map)
    .filter(([, v]) => Number.isFinite(v) && v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_TRACKED_KEYS);
  return Object.fromEntries(entries);
}

function writeProfile(profile: InterestProfile): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        authorScores: pruneMap(profile.authorScores),
        tagScores: pruneMap(profile.tagScores),
        typeScores: profile.typeScores,
        recentSeen: profile.recentSeen.slice(-MAX_SEEN_IDS),
      }),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function extractContentTokens(text?: string): string[] {
  if (!text) return [];
  const lower = text.toLowerCase();
  const hashtags = lower.match(/#[a-z0-9_\u0980-\u09ff]{2,}/g) || [];
  const words = (lower.match(/[a-z\u0980-\u09ff]{3,}/g) || []).filter((w) => !STOP_WORDS.has(w));
  return Array.from(new Set([...hashtags.slice(0, 8), ...words.slice(0, 12)]));
}

export function recordFeedInteraction(params: {
  postId: string;
  authorUid: string;
  caption?: string;
  type?: string;
  weight?: number;
  markSeen?: boolean;
}): void {
  const profile = readProfile();
  const weight = Number.isFinite(params.weight) ? Number(params.weight) : 1;

  if (params.authorUid && weight > 0) {
    profile.authorScores[params.authorUid] = Math.min(50, (profile.authorScores[params.authorUid] || 0) + weight);
  }
  if (params.type && weight > 0) {
    profile.typeScores[params.type] = Math.min(60, (profile.typeScores[params.type] || 0) + weight * 0.6);
  }
  if (weight > 0) {
    extractContentTokens(params.caption).forEach((token) => {
      profile.tagScores[token] = Math.min(35, (profile.tagScores[token] || 0) + weight * 0.5);
    });
  }
  if (params.markSeen && params.postId) {
    profile.recentSeen = [...profile.recentSeen.filter((id) => id !== params.postId), params.postId].slice(
      -MAX_SEEN_IDS,
    );
  }

  writeProfile(profile);
}

export function computeItemAIScore(
  item: RankablePost,
  options: {
    mode?: 'home' | 'reels';
    myUid?: string;
    followingSet?: Set<string>;
    now?: number;
    profile?: InterestProfile;
  } = {},
): number {
  const mode = options.mode || 'home';
  const now = options.now ?? Date.now();
  const profile = options.profile || readProfile();
  const ageHours = Math.max(0.25, (now - Number(item.time || 0)) / 3_600_000);

  // 1. Engagement velocity
  const engagement =
    item.likesCount * 2.2 +
    item.commentsCount * 3.5 +
    (item.author.isVerified ? 4 : 0) +
    (item.poll ? 3 : 0) +
    (item.type === 'video' || item.isReel ? (mode === 'reels' ? 5 : 2.5) : 0) +
    (item.type === 'image' ? 1.5 : 0);

  // 2. Social affinity (follows + past interactions with author)
  const isFollowing = Boolean(options.followingSet?.has(item.authorUid));
  const isOwnRecent = Boolean(options.myUid && item.authorUid === options.myUid && ageHours < 2);
  const authorAffinity = (profile.authorScores[item.authorUid] || 0) * 1.4;
  const affinityBoost = (isFollowing ? 14 : 0) + (isOwnRecent ? 18 : 0) + Math.min(28, authorAffinity);

  // 3. Topic/hashtag interest match
  const tokens = extractContentTokens(item.caption);
  let topicBoost = 0;
  for (const tok of tokens) {
    topicBoost += Math.min(6, (profile.tagScores[tok] || 0) * 0.8);
  }
  topicBoost = Math.min(20, topicBoost);

  // 4. Format preference match
  const formatKey = item.isReel ? 'reel' : item.type || 'text';
  const formatBoost = Math.min(10, (profile.typeScores[formatKey] || 0) * 0.25);

  // 5. Seen penalty for Reels discovery (keeps fresh reels at the top)
  const seenPenalty = mode === 'reels' && profile.recentSeen.includes(item.postId) ? 0.52 : 1;

  // 6. Smooth freshness gravity decay
  const decayPower = mode === 'reels' ? 1.15 : 1.35;
  const rawScore = (engagement + affinityBoost + topicBoost + formatBoost + 10) / Math.pow(ageHours + 2, decayPower);

  return rawScore * seenPenalty;
}

/**
 * Ranks posts or reels using personalized affinity, engagement velocity, topic similarity,
 * freshness decay, and anti-fatigue author diversity.
 */
export function rankFeedItemsWithAI<T extends RankablePost>(
  items: T[],
  options: {
    mode?: 'home' | 'reels';
    myUid?: string;
    followingSet?: Set<string>;
    now?: number;
  } = {},
): T[] {
  if (items.length <= 1) return [...items];
  const profile = readProfile();
  const now = options.now ?? Date.now();

  const scored = items
    .map((item) => ({
      item,
      score: computeItemAIScore(item, { ...options, now, profile }),
    }))
    .sort((a, b) => b.score - a.score);

  // Anti-fatigue diversity pass: avoid showing the same creator consecutively when alternatives exist
  const ordered: T[] = [];
  const pool = [...scored];

  while (pool.length > 0) {
    const prevAuthor = ordered.length > 0 ? ordered[ordered.length - 1].authorUid : '';
    const pickIdx =
      prevAuthor && pool.length > 1 && pool[0].item.authorUid === prevAuthor
        ? pool.findIndex((entry, idx) => idx > 0 && entry.item.authorUid !== prevAuthor && entry.score >= pool[0].score * 0.6)
        : 0;
    const resolvedIdx = pickIdx >= 0 ? pickIdx : 0;
    ordered.push(pool.splice(resolvedIdx, 1)[0].item);
  }

  return ordered;
}
