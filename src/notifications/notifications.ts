import { get, limitToLast, onValue, push, query as rtdbQuery, ref, set, update } from 'firebase/database';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import { appState, BRAND_FALLBACK_ICON } from '../app/state';
import { showToast } from '../components/toast';
import { isNotifAlertsEnabled, isNotifSoundsEnabled } from '../utils/preferences';
import { firestore, rtdb } from '../firebase/client';
import { t } from '../i18n/i18n';
import { apiFetch } from '../services/api';
import type { NotificationRecord } from '../types/models';
import { isQuotaExceededError } from '../utils/quota';
import { buildAvatarFallback, escapeHtml, getRelativeTimeString, getVerifiedBadgeMarkup, sanitizeUrl } from '../utils/sanitize';

export interface NotificationHooks {
  onOpenPost?: (postId: string, authorUid: string) => void;
  onOpenStory?: (ownerUid: string, storyId?: string) => void;
  onOpenProfile?: (uid: string) => void;
}

let remoteNotifications: NotificationRecord[] = [];
let rtdbNotifications: NotificationRecord[] = [];
let localNotifications: NotificationRecord[] = [];
let notifHooks: NotificationHooks = {};

const actorPfpCache = new Map<string, string>();
const inFlightAvatarLookups = new Set<string>();

const LOCAL_NOTIF_PREFIX = 'syphra_local_notifs_';
const MAX_LOCAL_NOTIFS = 30;
const RTDB_NOTIF_PREFIX = 'rtdb_';
const INITIAL_VISIBLE_NOTIFS = 6;
let showAllNotifications = false;

function getNotificationDateBucket(tsMs: number): 'Today' | 'Yesterday' | 'This Week' | 'Earlier' {
  if (!tsMs || !Number.isFinite(tsMs)) return 'Earlier';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const startOfWeek = startOfToday - 6 * 24 * 60 * 60 * 1000;
  if (tsMs >= startOfToday) return 'Today';
  if (tsMs >= startOfYesterday) return 'Yesterday';
  if (tsMs >= startOfWeek) return 'This Week';
  return 'Earlier';
}

export function isRenderableAvatarUrl(url: unknown): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;

  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('blob:')
  ) {
    return true;
  }

  if (trimmed.startsWith('data:image/')) {
    const commaIdx = trimmed.indexOf(',');
    if (commaIdx < 0) return false;
    const header = trimmed.slice(0, commaIdx);
    const payload = trimmed.slice(commaIdx + 1);
    if (!payload) return false;
    // Legacy bug sliced base64 avatars to exactly 512 characters, corrupting the image.
    if (trimmed.length === 512) return false;
    if (header.includes(';base64')) {
      if (payload.length < 64 || payload.length % 4 !== 0) return false;
      return /^[A-Za-z0-9+/]+={0,2}$/.test(payload);
    }
    return true;
  }

  return false;
}

export function prepareNotificationActorPfp(rawPfp: unknown): string {
  if (typeof rawPfp !== 'string') return '';
  const trimmed = rawPfp.trim();
  if (!trimmed) return '';

  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('/')
  ) {
    return trimmed.length <= 512 ? trimmed : '';
  }

  // Never slice base64 data URLs; omit oversized ones so clients hydrate live users/${actorUid}/pfp
  if (trimmed.startsWith('data:image/')) {
    return trimmed.length <= 450 && isRenderableAvatarUrl(trimmed) ? trimmed : '';
  }

  return '';
}

function getCachedActorPfp(actorUid?: string): string {
  if (!actorUid) return '';
  if (appState.myData?.uid === actorUid && isRenderableAvatarUrl(appState.myData.pfp)) {
    return sanitizeUrl(appState.myData.pfp);
  }
  const mem = actorPfpCache.get(actorUid);
  if (mem && isRenderableAvatarUrl(mem)) return sanitizeUrl(mem);
  const userCache = appState.usersCache.get(actorUid);
  if (userCache && isRenderableAvatarUrl(userCache.pfp)) {
    actorPfpCache.set(actorUid, userCache.pfp);
    return sanitizeUrl(userCache.pfp);
  }
  return '';
}

function applyResolvedActorAvatar(actorUid: string, pfpUrl: string): void {
  const safe = sanitizeUrl(pfpUrl);
  if (!safe || !isRenderableAvatarUrl(safe)) return;
  const container = document.getElementById('notifications-list-container');
  if (!container) return;
  container.querySelectorAll<HTMLImageElement>('img[data-notif-actor-uid]').forEach((img) => {
    if (img.dataset.notifActorUid !== actorUid) return;
    if (img.src !== safe) {
      img.dataset.fallbackApplied = '';
      img.src = safe;
    }
  });
}

const actorVerifiedCache = new Map<string, boolean>();

function applyResolvedActorVerified(actorUid: string, isVerified: boolean): void {
  if (!isVerified) return;
  const container = document.getElementById('notifications-list-container');
  if (!container) return;
  container.querySelectorAll<HTMLElement>('[data-notif-title-uid]').forEach((titleEl) => {
    if (titleEl.dataset.notifTitleUid !== actorUid) return;
    if (titleEl.querySelector('.sy-verified-badge')) return;
    titleEl.insertAdjacentHTML('beforeend', getVerifiedBadgeMarkup(12));
  });
}

async function hydrateNotificationActorAvatars(uids: string[]): Promise<void> {
  if (!rtdb || uids.length === 0) return;
  const pending = uids.filter((uid) => uid && !inFlightAvatarLookups.has(uid));
  if (pending.length === 0) return;
  pending.forEach((uid) => inFlightAvatarLookups.add(uid));

  await Promise.allSettled(
    pending.map(async (uid) => {
      try {
        const [pfpSnap, verifiedSnap] = await Promise.all([
          get(ref(rtdb, `users/${uid}/pfp`)),
          get(ref(rtdb, `users/${uid}/isVerified`)).catch(() => null),
        ]);
        if (pfpSnap.exists()) {
          const val = String(pfpSnap.val() || '');
          if (isRenderableAvatarUrl(val)) {
            actorPfpCache.set(uid, val);
            applyResolvedActorAvatar(uid, val);
          }
        }
        if (verifiedSnap && verifiedSnap.exists()) {
          const isVerified = Boolean(verifiedSnap.val());
          actorVerifiedCache.set(uid, isVerified);
          const cached = appState.usersCache.get(uid);
          if (cached) cached.isVerified = isVerified;
          if (isVerified) applyResolvedActorVerified(uid, true);
        }
      } catch {
        // ignore transient network/rule error; generated avatar fallback stays visible
      } finally {
        inFlightAvatarLookups.delete(uid);
      }
    }),
  );
}

export function configureNotificationsHooks(hooks: NotificationHooks): void {
  notifHooks = { ...notifHooks, ...hooks };
}

function toEpochMs(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object') {
    const rec = value as { toMillis?: () => number; seconds?: number; nanoseconds?: number };
    if (typeof rec.toMillis === 'function') {
      const ms = rec.toMillis();
      if (Number.isFinite(ms)) return ms;
    }
    if (typeof rec.seconds === 'number' && Number.isFinite(rec.seconds)) {
      return rec.seconds * 1000 + Math.floor((rec.nanoseconds || 0) / 1_000_000);
    }
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function readLocalNotifications(uid: string): NotificationRecord[] {
  try {
    const raw = localStorage.getItem(`${LOCAL_NOTIF_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as NotificationRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalNotifications(uid: string, items: NotificationRecord[]): void {
  try {
    localStorage.setItem(`${LOCAL_NOTIF_PREFIX}${uid}`, JSON.stringify(items.slice(0, MAX_LOCAL_NOTIFS)));
  } catch {
    // ignore storage quota
  }
}

function getMergedNotifications(): NotificationRecord[] {
  const seenIds = new Set<string>();
  const seenReactionKeys = new Set<string>();
  const combined: NotificationRecord[] = [];
  const raw = [...remoteNotifications, ...rtdbNotifications, ...localNotifications].sort(
    (a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt),
  );
  for (const item of raw) {
    if (!item?.id || seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    if (item.type === 'reaction' && item.targetId && item.actorUid) {
      const rKey = `${item.type}|${item.actorUid}|${item.targetId}`;
      if (seenReactionKeys.has(rKey)) continue;
      seenReactionKeys.add(rKey);
    }
    combined.push({
      ...item,
      createdAt: toEpochMs(item.createdAt),
    });
  }
  return combined;
}

function syncNotificationsUI(): void {
  updateNotificationBadges();
  if (!document.getElementById('screen-notifications')?.classList.contains('hidden')) {
    renderNotificationsList();
  }
}

function getTypeBadgeStyle(type: NotificationRecord['type']): { icon: string; badgeClass: string } {
  switch (type) {
    case 'reaction':
      return { icon: 'fas fa-heart', badgeClass: 'bg-rose-500 text-white' };
    case 'comment':
      return { icon: 'fas fa-comment', badgeClass: 'bg-blue-500 text-white' };
    case 'follow':
      return { icon: 'fas fa-user-plus', badgeClass: 'bg-emerald-500 text-white' };
    case 'verification':
      return { icon: 'fas fa-certificate', badgeClass: 'bg-sky-500 text-white' };
    case 'security':
      return { icon: 'fas fa-shield-alt', badgeClass: 'bg-amber-500 text-white' };
    case 'system':
    default:
      return { icon: 'fas fa-bell', badgeClass: 'bg-indigo-600 text-white' };
  }
}

export function initNotificationsListener(uid: string): void {
  localNotifications = readLocalNotifications(uid);
  remoteNotifications = [];
  rtdbNotifications = [];
  rtdbNotificationsLoaded = false;
  syncNotificationsUI();

  // 1. Firestore listener ordered by newest first (falls back cleanly if composite index is not created yet)
  if (firestore) {
    const mapDocs = (snap: { docs: Array<{ id: string; data: () => unknown }> }) => {
      remoteNotifications = snap.docs.map((d) => {
        const data = d.data() as Omit<NotificationRecord, 'id'>;
        return {
          id: d.id,
          ...data,
          createdAt: toEpochMs(data.createdAt),
        };
      });
      syncNotificationsUI();
    };

    const startFallbackListener = () => {
      if (!firestore) return;
      const fallbackQ = query(collection(firestore, 'notifications'), where('recipientUid', '==', uid), limit(60));
      const unsubFallback = onSnapshot(
        fallbackQ,
        mapDocs,
        (err) => {
          if (isQuotaExceededError(err)) {
            showToast('Notification sync paused due to free-tier quota limit.', 'warning');
            return;
          }
          console.warn('Notifications snapshot error:', err);
        },
      );
      appState.listeners.register('notifications:list', unsubFallback);
    };

    try {
      const orderedQ = query(
        collection(firestore, 'notifications'),
        where('recipientUid', '==', uid),
        orderBy('createdAt', 'desc'),
        limit(60),
      );
      const unsubFs = onSnapshot(
        orderedQ,
        mapDocs,
        (err) => {
          if (isQuotaExceededError(err)) {
            showToast('Notification sync paused due to free-tier quota limit.', 'warning');
            return;
          }
          // Missing composite index -> seamlessly attach unordered listener so feed never stalls
          console.warn('Ordered notifications listener unavailable, falling back:', err);
          startFallbackListener();
        },
      );
      appState.listeners.register('notifications:list', unsubFs);
    } catch {
      startFallbackListener();
    }
  }

  // 2. Realtime Database listener for instant cross-user notifications even without server Admin SDK
  if (rtdb) {
    try {
      const notifRef = rtdbQuery(ref(rtdb, `user_notifications/${uid}`), limitToLast(60));
      const unsubRtdb = onValue(
        notifRef,
        (snap) => {
          if (!snap.exists()) {
            rtdbNotifications = [];
            syncNotificationsUI();
            return;
          }
          const prevUnreadIds = new Set(rtdbNotifications.filter((n) => !n.read).map((n) => n.id));
          const hadInitialSnapshot = rtdbNotificationsLoaded;
          const raw = snap.val() as Record<string, Partial<NotificationRecord>>;
          rtdbNotifications = Object.entries(raw)
            .filter(([, val]) => Boolean(val && typeof val === 'object'))
            .map(([key, val]) => ({
              id: `${RTDB_NOTIF_PREFIX}${key}`,
              recipientUid: val.recipientUid || uid,
              type: (val.type || 'system') as NotificationRecord['type'],
              title: String(val.title || 'Notification'),
              body: String(val.body || ''),
              actorUid: val.actorUid,
              actorName: val.actorName,
              actorPfp: val.actorPfp,
              targetId: val.targetId,
              read: Boolean(val.read),
              createdAt: toEpochMs(val.createdAt),
            }));
          rtdbNotificationsLoaded = true;
          if (hadInitialSnapshot) {
            const newest = rtdbNotifications
              .filter((n) => !n.read && !prevUnreadIds.has(n.id) && n.actorUid !== uid)
              .sort((a, b) => toEpochMs(b.createdAt) - toEpochMs(a.createdAt))[0];
            if (newest) {
              if (isNotifAlertsEnabled()) {
                showToast(`${newest.title}: ${newest.body}`.slice(0, 96), 'info', { durationMs: 3200 });
              }
              if (isNotifSoundsEnabled()) {
                playSoftNotificationChime();
              }
            }
          }
          syncNotificationsUI();
        },
        (err) => {
          console.warn('RTDB notifications listener warning:', err);
        },
      );
      appState.listeners.register('notifications:rtdb', unsubRtdb);
    } catch {
      // ignore if RTDB unavailable
    }
  }
}

let rtdbNotificationsLoaded = false;

function playSoftNotificationChime(): void {
  try {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 660;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.14);
    setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 250);
  } catch {
    // ignore autoplay restriction
  }
}

export async function pushAppNotification(params: {
  recipientUid: string;
  type: NotificationRecord['type'];
  title: string;
  body: string;
  targetId?: string;
  actorName?: string;
  actorPfp?: string;
}): Promise<void> {
  const myUid = appState.myData?.uid;
  if (!params.recipientUid) return;

  const title = params.title.slice(0, 120);
  const body = params.body.slice(0, 400);
  const targetId = params.targetId ? params.targetId.slice(0, 128) : undefined;
  const actorName = (params.actorName || appState.myData?.name || 'Syphra').slice(0, 120);
  const rawActorPfp = params.actorPfp || appState.myData?.pfp || '';
  const actorPfp = prepareNotificationActorPfp(rawActorPfp || BRAND_FALLBACK_ICON);
  const createdAt = Date.now();

  let persistedRemote = false;

  // Path 1: Always mirror live RTDB notifications immediately for instant updates without Firestore index/quota lag
  const canDirectRtdb =
    Boolean(rtdb && myUid) &&
    (params.recipientUid === myUid ||
      params.type === 'reaction' ||
      params.type === 'comment' ||
      params.type === 'follow');
  if (canDirectRtdb && rtdb && myUid) {
    try {
      const safeTargetKey =
        params.type === 'reaction' && targetId
          ? `rx_${myUid}_${targetId}`.replace(/[.#$[\]/:\s]+/g, '_').slice(0, 140)
          : '';
      const targetRef = safeTargetKey
        ? ref(rtdb, `user_notifications/${params.recipientUid}/${safeTargetKey}`)
        : push(ref(rtdb, `user_notifications/${params.recipientUid}`));
      await set(targetRef, {
        recipientUid: params.recipientUid,
        type: params.type,
        title,
        body,
        actorUid: myUid,
        actorName,
        actorPfp,
        ...(targetId ? { targetId } : {}),
        read: false,
        createdAt,
      });
      persistedRemote = true;
    } catch {
      // fall through to server API
    }
  }

  // Path 2: Server-side Firestore via /api/notifications (for system/verification/security or when RTDB write denied)
  if (!persistedRemote) {
    try {
      await apiFetch('/api/notifications', {
        method: 'POST',
        body: JSON.stringify({
          recipientUid: params.recipientUid,
          type: params.type,
          title,
          body,
          ...(targetId ? { targetId } : {}),
        }),
      });
      persistedRemote = true;
    } catch {
      persistedRemote = false;
    }
  }

  // Path 3: Immediate local fallback for self-notifications when both server API and RTDB are unavailable
  if (!persistedRemote && myUid && params.recipientUid === myUid) {
    const entry: NotificationRecord = {
      id: `local_${createdAt}_${Math.random().toString(36).slice(2, 7)}`,
      recipientUid: myUid,
      type: params.type,
      title,
      body,
      actorUid: myUid,
      actorName,
      actorPfp,
      targetId,
      read: false,
      createdAt,
    };
    localNotifications = [entry, ...localNotifications].slice(0, MAX_LOCAL_NOTIFS);
    writeLocalNotifications(myUid, localNotifications);
    syncNotificationsUI();
  }
}

export function updateNotificationBadges(): void {
  const unreadCount = getMergedNotifications().filter((n) => !n.read).length;
  const headerDot = document.getElementById('header-notif-badge');
  const drawerDot = document.getElementById('drawer-notif-badge');

  if (headerDot) {
    headerDot.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
    headerDot.classList.toggle('hidden', unreadCount === 0);
  }
  if (drawerDot) {
    drawerDot.textContent = unreadCount > 99 ? '99+' : String(unreadCount);
    drawerDot.classList.toggle('hidden', unreadCount === 0);
  }
}

export function openNotificationsPage(): void {
  const myUid = appState.myData?.uid;
  if (myUid && localNotifications.length === 0) {
    localNotifications = readLocalNotifications(myUid);
  }
  showAllNotifications = false;
  document.getElementById('screen-notifications')?.classList.remove('hidden');
  appState.activeSubPage = 'notifications';
  renderNotificationsList();
  // Always pull fresh RTDB notifications snapshot on open so feed never feels stale
  if (myUid && rtdb) {
    void get(rtdbQuery(ref(rtdb, `user_notifications/${myUid}`), limitToLast(60)))
      .then((snap) => {
        if (!snap.exists()) return;
        const raw = snap.val() as Record<string, Partial<NotificationRecord>>;
        rtdbNotifications = Object.entries(raw)
          .filter(([, val]) => Boolean(val && typeof val === 'object'))
          .map(([key, val]) => ({
            id: `${RTDB_NOTIF_PREFIX}${key}`,
            recipientUid: val.recipientUid || myUid,
            type: (val.type || 'system') as NotificationRecord['type'],
            title: String(val.title || 'Notification'),
            body: String(val.body || ''),
            actorUid: val.actorUid,
            actorName: val.actorName,
            actorPfp: val.actorPfp,
            targetId: val.targetId,
            read: Boolean(val.read),
            createdAt: toEpochMs(val.createdAt),
          }));
        syncNotificationsUI();
      })
      .catch(() => undefined);
  }
}

export function closeNotificationsPage(): void {
  document.getElementById('screen-notifications')?.classList.add('hidden');
  if (appState.activeSubPage === 'notifications') {
    appState.activeSubPage = null;
  }
}

export function renderNotificationsList(): void {
  const container = document.getElementById('notifications-list-container');
  if (!container) return;

  const items = getMergedNotifications();
  if (items.length === 0) {
    container.innerHTML = `
      <div class="text-center py-16 px-6 space-y-2">
        <div class="w-14 h-14 mx-auto rounded-full bg-blue-600/10 text-blue-500 flex items-center justify-center text-xl">
          <i class="far fa-bell"></i>
        </div>
        <p class="text-sm font-bold text-[var(--sy-text)]">No notifications yet</p>
        <p class="text-xs text-[var(--sy-text-secondary)]">Uploads, reactions, comments, replies, shares, followers, and security alerts appear here.</p>
      </div>`;
    return;
  }

  const uidsToHydrate = new Set<string>();
  const hasMore = items.length > INITIAL_VISIBLE_NOTIFS;
  const visibleItems = showAllNotifications ? items : items.slice(0, INITIAL_VISIBLE_NOTIFS);

  const grouped: Record<'Today' | 'Yesterday' | 'This Week' | 'Earlier', NotificationRecord[]> = {
    Today: [],
    Yesterday: [],
    'This Week': [],
    Earlier: [],
  };
  for (const item of visibleItems) {
    grouped[getNotificationDateBucket(toEpochMs(item.createdAt))].push(item);
  }

  const renderRow = (n: NotificationRecord): string => {
    const actorName = n.actorName || 'Syphra';
    const cachedLive = getCachedActorPfp(n.actorUid);
    const validStored = isRenderableAvatarUrl(n.actorPfp) ? sanitizeUrl(n.actorPfp) : '';
    const avatar = cachedLive || validStored || buildAvatarFallback(actorName);
    if (
      n.actorUid &&
      ((!cachedLive && (!validStored || validStored === BRAND_FALLBACK_ICON)) ||
        !actorVerifiedCache.has(n.actorUid))
    ) {
      uidsToHydrate.add(n.actorUid);
    }
    const isActorVerified = Boolean(
      n.actorUid && (actorVerifiedCache.get(n.actorUid) || appState.usersCache.get(n.actorUid)?.isVerified),
    );
    const unreadClass = n.read ? 'opacity-80' : 'bg-blue-600/10 border-blue-500/35';
    const badge = getTypeBadgeStyle(n.type);
    return `
      <button data-notif-id="${escapeHtml(n.id)}" class="w-full text-left p-3.5 rounded-2xl border border-[var(--sy-border)] bg-[var(--sy-surface)] ${unreadClass} flex items-start gap-3 transition active:scale-[0.99]">
        <div class="relative shrink-0">
          <img src="${escapeHtml(avatar)}" data-notif-actor-uid="${escapeHtml(n.actorUid || '')}" data-notif-actor-name="${escapeHtml(actorName)}" alt="" class="w-10 h-10 rounded-full object-cover border border-[var(--sy-border)] bg-[var(--sy-surface-muted)]" loading="lazy">
          <span class="absolute -bottom-0.5 -right-0.5 w-4.5 h-4.5 rounded-full ${badge.badgeClass} border-2 border-[var(--sy-surface)] flex items-center justify-center text-[8px]">
            <i class="${badge.icon}"></i>
          </span>
        </div>
        <div class="flex-1 min-w-0">
          <div class="flex items-center justify-between gap-2">
            <p data-notif-title-uid="${escapeHtml(n.actorUid || '')}" class="text-xs font-bold text-[var(--sy-text)] inline-flex items-center min-w-0 max-w-full"><span class="truncate leading-tight">${escapeHtml(t(n.title))}</span>${isActorVerified ? getVerifiedBadgeMarkup(12) : ''}</p>
            <span class="text-[10px] text-[var(--sy-text-muted)] shrink-0">${escapeHtml(getRelativeTimeString(n.createdAt))}</span>
          </div>
          <p class="text-xs text-[var(--sy-text-secondary)] mt-0.5 break-words">${escapeHtml(t(n.body))}</p>
        </div>
        ${n.read ? '' : '<span class="w-2 h-2 rounded-full bg-blue-500 shrink-0 mt-1.5"></span>'}
      </button>`;
  };

  const bucketOrder: Array<'Today' | 'Yesterday' | 'This Week' | 'Earlier'> = [
    'Today',
    'Yesterday',
    'This Week',
    'Earlier',
  ];

  const sectionsHtml = bucketOrder
    .filter((label) => grouped[label].length > 0)
    .map(
      (label) => `
      <div class="space-y-2">
        <p class="px-1 pt-1 text-xs font-black tracking-wide text-[var(--sy-text-muted)]">${label}</p>
        ${grouped[label].map(renderRow).join('')}
      </div>`,
    )
    .join('');

  const remainingCount = Math.max(0, items.length - INITIAL_VISIBLE_NOTIFS);
  const toggleBtnHtml = hasMore
    ? showAllNotifications
      ? `<button type="button" id="btn-notifs-toggle-all" class="w-full py-3 rounded-2xl bg-[var(--sy-surface-muted)] hover:opacity-90 border border-[var(--sy-border)] text-xs font-extrabold text-[var(--sy-text)] transition mt-1">Show less</button>`
      : `<button type="button" id="btn-notifs-toggle-all" class="w-full py-3 rounded-2xl bg-[var(--sy-surface-muted)] hover:opacity-90 border border-[var(--sy-border)] text-xs font-extrabold text-[var(--sy-text)] transition mt-1">See all notifications (${remainingCount} more)</button>`
    : '';

  container.innerHTML = sectionsHtml + toggleBtnHtml;

  const toggleBtn = document.getElementById('btn-notifs-toggle-all');
  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      showAllNotifications = !showAllNotifications;
      renderNotificationsList();
    });
  }

  container.querySelectorAll<HTMLImageElement>('img[data-notif-actor-uid]').forEach((img) => {
    img.addEventListener('error', () => {
      const uid = img.dataset.notifActorUid || '';
      const name = img.dataset.notifActorName || 'Syphra';
      if (uid && !img.dataset.liveRetried) {
        img.dataset.liveRetried = '1';
        const cached = getCachedActorPfp(uid);
        if (cached && cached !== img.src) {
          img.src = cached;
          return;
        }
        void hydrateNotificationActorAvatars([uid]);
      }
      if (img.dataset.fallbackApplied === '1') return;
      img.dataset.fallbackApplied = '1';
      img.src = buildAvatarFallback(name);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-notif-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.notifId;
      if (id) void handleNotificationClick(id);
    });
  });

  if (uidsToHydrate.size > 0) {
    void hydrateNotificationActorAvatars(Array.from(uidsToHydrate));
  }
}

export async function handleNotificationClick(notifId: string): Promise<void> {
  const item = getMergedNotifications().find((n) => n.id === notifId);
  if (!item) return;

  // Never block or abort target navigation if marking as read fails on network/rules
  void markNotificationRead(notifId).catch(() => undefined);

  const target = (item.targetId || '').trim();
  if (!target && !item.actorUid) return;

  closeNotificationsPage();

  if (target.startsWith('post:')) {
    const [, authorUid, ...rest] = target.split(':');
    const postId = rest.join(':');
    if (authorUid && postId) {
      notifHooks.onOpenPost?.(postId, authorUid);
      return;
    }
  }

  if (target.startsWith('story:')) {
    const [, ownerUid, ...rest] = target.split(':');
    const storyId = rest.join(':');
    if (ownerUid) {
      notifHooks.onOpenStory?.(ownerUid, storyId || undefined);
      return;
    }
  }

  if (target.startsWith('follow:') || item.type === 'follow') {
    const profileUid = target.startsWith('follow:') ? target.slice(7) : target || item.actorUid || '';
    if (profileUid) {
      notifHooks.onOpenProfile?.(profileUid);
      return;
    }
  }

  // Fallback for legacy notifications saved without post:/story: prefixes
  const titleLower = (item.title || '').toLowerCase();
  const myUid = appState.myData?.uid || '';
  if (target) {
    if (titleLower.includes('story')) {
      const ownerUid = item.recipientUid || myUid || item.actorUid || '';
      if (ownerUid) {
        notifHooks.onOpenStory?.(ownerUid, target);
        return;
      }
    }

    const matchedKey = Object.keys(appState.postsRegistry).find((k) => k.endsWith(`_${target}`));
    if (matchedKey && appState.postsRegistry[matchedKey]) {
      const matched = appState.postsRegistry[matchedKey];
      notifHooks.onOpenPost?.(matched.postId, matched.authorUid);
      return;
    }

    if (
      item.type === 'reaction' ||
      item.type === 'comment' ||
      titleLower.includes('post') ||
      titleLower.includes('reel')
    ) {
      const authorUid = item.recipientUid || myUid;
      if (authorUid) {
        notifHooks.onOpenPost?.(target, authorUid);
        return;
      }
    }
  }

  if (item.actorUid) {
    notifHooks.onOpenProfile?.(item.actorUid);
  }
}

export async function markNotificationRead(notifId: string): Promise<void> {
  const uid = appState.myData?.uid;
  if (!uid) return;

  if (notifId.startsWith('local_')) {
    localNotifications = localNotifications.map((n) => (n.id === notifId ? { ...n, read: true } : n));
    writeLocalNotifications(uid, localNotifications);
    syncNotificationsUI();
    return;
  }

  if (notifId.startsWith(RTDB_NOTIF_PREFIX)) {
    const realKey = notifId.slice(RTDB_NOTIF_PREFIX.length);
    rtdbNotifications = rtdbNotifications.map((n) => (n.id === notifId ? { ...n, read: true } : n));
    syncNotificationsUI();
    if (rtdb && realKey) {
      try {
        await update(ref(rtdb, `user_notifications/${uid}/${realKey}`), { read: true });
      } catch (err) {
        console.warn('Unable to mark RTDB notification read:', err);
      }
    }
    return;
  }

  remoteNotifications = remoteNotifications.map((n) => (n.id === notifId ? { ...n, read: true } : n));
  syncNotificationsUI();
  try {
    if (firestore) {
      await updateDoc(doc(firestore, 'notifications', notifId), { read: true });
    }
  } catch (err) {
    console.warn('Unable to mark Firestore notification read:', err);
  }
}

export async function markAllNotificationsRead(): Promise<void> {
  const uid = appState.myData?.uid;
  if (!uid) return;

  const hasUnreadLocal = localNotifications.some((n) => !n.read);
  const hasUnreadRtdb = rtdbNotifications.some((n) => !n.read);
  const hasUnreadRemote = remoteNotifications.some((n) => !n.read);

  if (!hasUnreadLocal && !hasUnreadRtdb && !hasUnreadRemote) {
    showToast('All notifications are already read', 'info');
    return;
  }

  if (hasUnreadLocal) {
    localNotifications = localNotifications.map((n) => ({ ...n, read: true }));
    writeLocalNotifications(uid, localNotifications);
    syncNotificationsUI();
  }

  if (hasUnreadRtdb && rtdb) {
    const updates: Record<string, boolean> = {};
    rtdbNotifications.forEach((n) => {
      if (!n.read && n.id.startsWith(RTDB_NOTIF_PREFIX)) {
        const key = n.id.slice(RTDB_NOTIF_PREFIX.length);
        updates[`user_notifications/${uid}/${key}/read`] = true;
      }
    });
    rtdbNotifications = rtdbNotifications.map((n) => ({ ...n, read: true }));
    syncNotificationsUI();
    if (Object.keys(updates).length > 0) {
      try {
        await update(ref(rtdb), updates);
      } catch (err) {
        console.warn('Unable to mark all RTDB notifications read:', err);
      }
    }
  }

  if (hasUnreadRemote && firestore) {
    const unreadRemoteIds = remoteNotifications
      .filter((n) => !n.read && n.id && !n.id.startsWith('local_') && !n.id.startsWith(RTDB_NOTIF_PREFIX))
      .map((n) => n.id);
    remoteNotifications = remoteNotifications.map((n) => ({ ...n, read: true }));
    syncNotificationsUI();

    if (unreadRemoteIds.length > 0) {
      const results = await Promise.allSettled(
        unreadRemoteIds.map((notifId) => updateDoc(doc(firestore, 'notifications', notifId), { read: true })),
      );
      const anyRejected = results.some((r) => r.status === 'rejected');
      if (anyRejected) {
        try {
          const fallbackQ = query(
            collection(firestore, 'notifications'),
            where('recipientUid', '==', uid),
            where('read', '==', false),
            limit(40),
          );
          const snap = await getDocs(fallbackQ);
          await Promise.allSettled(snap.docs.map((d) => updateDoc(d.ref, { read: true })));
        } catch (err) {
          console.warn('Unable to sync some Firestore notification reads:', err);
        }
      }
    }
  }

  showToast('All notifications marked as read', 'success');
}
