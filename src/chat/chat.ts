import { get, limitToLast, onValue, push, query as rtdbQuery, ref, remove, set, update } from 'firebase/database';
import { appState, BRAND_FALLBACK_ICON } from '../app/state';
import { closeBottomSheet, openBottomSheet, registerSheetCloseHandler } from '../components/bottomSheet';
import { openConfirmSheet } from '../components/confirmModal';
import { showToast } from '../components/toast';
import { clearSyphraVideoContainer, mountSyphraVideoPlayer } from '../components/videoPlayer';
import { auth, rtdb } from '../firebase/client';
import { getCachedUserProfile, pauseAllFeedVideos, seedContactsCache } from '../posts/posts';
import type { ChatMessage, ChatSummary, GroupRecord, MessageReplyPreview } from '../types/models';
import {
  readCachedChatMessages,
  removeCachedChatMessages,
  sanitizeCacheableImageUrl,
  writeCachedChatMessages,
} from '../utils/appCache';
import { openSafeFilePicker, uploadMediaFile } from '../utils/media';
import { triggerHaptic } from '../utils/haptics';
import { requireOnline, runLockedAction } from '../utils/network';
import { isEnterSendsEnabled, isReadReceiptsEnabled } from '../utils/preferences';
import {
  buildAvatarFallback,
  escapeHtml,
  formatFriendlyError,
  formatLastSeenString,
  getRelativeTimeString,
  getVerifiedBadgeMarkup,
  linkifyText,
  sanitizeUrl,
} from '../utils/sanitize';
import { attachAutoGrowTextarea, autoGrowTextarea } from '../utils/textarea';
import { getBubbleThemeCornerSvg, getSavedChatBubbleThemeId } from './bubbleThemes';
import { closeChatAttachSheet, closeChatEmojiDrawer, recordSessionGalleryItem } from './chatComposer';
import { applyChatRoomThemeToContainer, getScopedChatThemeKey, renderChatThemeSheetGrid } from './chatThemes';
import {
  isConversationLocked,
  isConversationLockedAndNeedsUnlock,
  promptUnlockConversation,
  refreshConversationLockStatus,
} from '../security/convLock';

export interface ChatHooks {
  onOpenUserProfile?: (uid: string) => void;
  onOpenGroupProfile?: (groupId: string) => void;
  onOpenBlockedUsers?: () => void;
}

let chatHooks: ChatHooks = {};
let activeChatMessagesLimit = 45;
let lastLoadedChatEntries: Array<[string, ChatMessage]> = [];
let pendingChatMediaFile: File | null = null;
let mediaRecorder: MediaRecorder | null = null;
let voiceActiveStream: MediaStream | null = null;
let voiceChunks: BlobPart[] = [];
let voiceTimerInterval: ReturnType<typeof setInterval> | null = null;
let voiceRecordStartTime = 0;
let voicePressStartedAt = 0;
let voiceCancelled = false;
let voiceHolding = false;
let voicePreparing = false;
let activeVoicePointerId: number | null = null;
let unreadOnlyFilter = false;
let dropdownDismissBound = false;
let activeVoiceAudioEl: HTMLAudioElement | null = null;
let pendingChatViewOnce = false;
let activePreviewDownload: { url: string; name: string; ext?: string } | null = null;

const BINARY_FILE_EXTENSIONS = new Set([
  'zip', 'rar', '7z', 'tar', 'gz', 'pdf', 'apk', 'doc', 'docx', 'xls', 'xlsx',
  'ppt', 'pptx', 'exe', 'bin', 'mp3', 'wav', 'm4a', 'ogg', 'mp4', 'mov', 'webm',
  'mkv', 'avi', 'jpg', 'jpeg', 'png', 'webp', 'gif', 'heic',
]);

function syncViewOnceToggleUi(): void {
  const btn = document.getElementById('btn-toggle-view-once');
  const badge = document.getElementById('view-once-status-badge');
  if (btn) {
    btn.setAttribute('aria-pressed', pendingChatViewOnce ? 'true' : 'false');
    btn.classList.toggle('bg-emerald-500', pendingChatViewOnce);
    btn.classList.toggle('text-white', pendingChatViewOnce);
    btn.classList.toggle('border-emerald-400', pendingChatViewOnce);
    btn.classList.toggle('border-solid', pendingChatViewOnce);
    btn.classList.toggle('shadow-md', pendingChatViewOnce);
    btn.classList.toggle('ring-2', pendingChatViewOnce);
    btn.classList.toggle('ring-emerald-500/30', pendingChatViewOnce);
    btn.classList.toggle('border-dashed', !pendingChatViewOnce);
    btn.classList.toggle('border-[var(--sy-border)]', !pendingChatViewOnce);
    btn.classList.toggle('text-[var(--sy-text-secondary)]', !pendingChatViewOnce);
  }
  badge?.classList.toggle('hidden', !pendingChatViewOnce);
}

export function togglePendingChatViewOnce(): void {
  pendingChatViewOnce = !pendingChatViewOnce;
  syncViewOnceToggleUi();
}

function buildSafeDownloadName(rawName?: string, fallbackExt?: string, fallbackBase = 'syphra-file'): string {
  const cleaned = (rawName || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/^\.+/, '')
    .trim();
  const base = cleaned || fallbackBase;
  const ext = (fallbackExt || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  if (ext && !base.toLowerCase().endsWith(`.${ext}`)) {
    return `${base}.${ext}`;
  }
  return base;
}

function getCloudinaryAttachmentUrl(safeUrl: string, fileName: string): string | null {
  try {
    const u = new URL(safeUrl);
    if (!u.hostname.endsWith('res.cloudinary.com')) return null;
    if (!/\/(image|video)\/upload\//.test(u.pathname)) return null;
    if (u.pathname.includes('/fl_attachment')) return safeUrl;
    const safeAttachBase = fileName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'syphra';
    u.pathname = u.pathname.replace(/(\/(?:image|video)\/upload\/)/, `$1fl_attachment:${safeAttachBase}/`);
    return u.toString();
  } catch {
    return null;
  }
}

function inferExtFromUrlOrName(url: string, name?: string, forceExt?: string): string {
  if (forceExt) return forceExt.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  const fromName = (name || '').split('?')[0].split('.').pop();
  if (name && name.includes('.') && fromName && fromName.length <= 8) {
    return fromName.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  }
  try {
    const pathPart = new URL(url).pathname.split('/').pop() || '';
    if (pathPart.includes('.')) {
      const fromUrl = pathPart.split('.').pop() || '';
      if (fromUrl.length <= 8) return fromUrl.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    }
  } catch {
    // ignore
  }
  return '';
}

function triggerAnchorDownload(href: string, fileName: string): void {
  const a = document.createElement('a');
  a.href = href;
  a.download = fileName;
  a.rel = 'noopener noreferrer';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
  }, 150);
}

export async function downloadChatMedia(url: string, filename?: string, forceExt?: string): Promise<void> {
  const safe = sanitizeUrl(url);
  if (!safe) {
    showToast('Download failed.', 'error');
    return;
  }
  const ext = inferExtFromUrlOrName(safe, filename, forceExt);
  const safeName = buildSafeDownloadName(filename, ext, ext ? `syphra-${ext}.${ext}` : 'syphra-file');
  const isBinary = Boolean(ext && BINARY_FILE_EXTENSIONS.has(ext));

  showToast('Downloading...', 'info');
  try {
    const res = await fetch(safe, { mode: 'cors' });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        showToast('This file cannot be downloaded.', 'error');
        return;
      }
      throw new Error(`HTTP ${res.status}`);
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (isBinary && (contentType.includes('application/json') || contentType.includes('text/html'))) {
      showToast('This file cannot be downloaded.', 'error');
      return;
    }
    const blob = await res.blob();
    if (!blob || blob.size === 0) {
      throw new Error('Empty blob');
    }
    const blobType = (blob.type || '').toLowerCase();
    if (isBinary && (blobType.includes('application/json') || blobType.includes('text/html'))) {
      showToast('This file cannot be downloaded.', 'error');
      return;
    }
    const objUrl = URL.createObjectURL(blob);
    triggerAnchorDownload(objUrl, safeName);
    setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
    showToast('Download started', 'success');
  } catch {
    const attachFallback = getCloudinaryAttachmentUrl(safe, safeName);
    if (attachFallback) {
      triggerAnchorDownload(attachFallback, safeName);
      showToast('Download started', 'success');
      return;
    }
    showToast('Download failed.', 'error');
  }
}

export function downloadActivePreviewMedia(): void {
  if (!activePreviewDownload) return;
  void downloadChatMedia(activePreviewDownload.url, activePreviewDownload.name, activePreviewDownload.ext);
}

function setModalDownloadState(downloadInfo: { url: string; name: string; ext?: string } | null): void {
  activePreviewDownload = downloadInfo;
  const dlBtn = document.getElementById('app-media-modal-download-btn');
  dlBtn?.classList.toggle('hidden', !downloadInfo);
}

export async function openViewOnceChatMedia(msgKey: string, type: 'image' | 'video', url: string): Promise<void> {
  const myUid = appState.myData?.uid;
  const activeId = appState.activeChatId;
  const partnerId = appState.currentChatWithId;
  const safe = sanitizeUrl(url);
  if (!myUid || !activeId || !partnerId || !safe || !msgKey) {
    showToast('Unable to open media.', 'error');
    return;
  }

  const found = lastLoadedChatEntries.find(([k]) => k === msgKey)?.[1];
  if (found && (found.viewOnceOpened || found.viewOnceOpenedBy?.[myUid])) {
    showToast('Already opened', 'info');
    return;
  }
  if (found && found.sender === myUid) {
    showToast('View once', 'info');
    return;
  }

  openAppMediaModal(type, safe, { hideDownload: true, title: '1 • View once' });

  const isGroup = partnerId.startsWith('-');
  const isBroadcast = partnerId === 'nexgen_broadcast';
  if (isBroadcast) return;
  const msgPath = isGroup ? `group_messages/${partnerId}/${msgKey}` : `chats/${activeId}/messages/${msgKey}`;
  try {
    await update(ref(rtdb, msgPath), {
      viewOnceOpened: true,
      [`viewOnceOpenedBy/${myUid}`]: true,
    });
  } catch (err) {
    console.warn('[RTDB denied] openViewOnceChatMedia:', err);
  }
}

function resetVoiceRecordingUi(): void {
  if (voiceTimerInterval) {
    clearInterval(voiceTimerInterval);
    voiceTimerInterval = null;
  }
  const timerEl = document.getElementById('voice-recording-timer');
  if (timerEl) timerEl.textContent = '0:00';
  document.getElementById('voice-recording-overlay')?.classList.add('hidden');
  document.getElementById('voice-trash-visual-target')?.classList.add('hidden');
}

export function cancelActiveVoiceRecording(): void {
  voiceHolding = false;
  voicePreparing = false;
  voiceCancelled = true;
  activeVoicePointerId = null;
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    try {
      mediaRecorder.stop();
    } catch {
      // ignore recorder stop errors
    }
  }
  if (voiceActiveStream) {
    voiceActiveStream.getTracks().forEach((t) => t.stop());
    voiceActiveStream = null;
  }
  voiceChunks = [];
  resetVoiceRecordingUi();
}

function formatVoiceDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function stopAllVoiceNotePlayback(): void {
  if (activeVoiceAudioEl) {
    activeVoiceAudioEl.pause();
    activeVoiceAudioEl = null;
  }
}

export function configureChatHooks(hooks: ChatHooks): void {
  chatHooks = { ...chatHooks, ...hooks };
}

export function getSortedChatRoomId(uid1: string, uid2: string): string {
  return [uid1, uid2].sort().join('_');
}

let chatListRenderToken = 0;
let activeChatSessionToken = 0;
let reactionModalToken = 0;
let forwardModalToken = 0;

export interface ResolvedShareChat {
  id: string;
  name: string;
  pfp: string;
  lastMsg: string;
  time: number;
  isGroup: boolean;
}

function isPlaceholderChatName(name?: string): boolean {
  const trimmed = (name || '').trim().toLowerCase();
  if (!trimmed) return true;
  if (['syphra user', 'syphra chat', 'user', 'none', 'null', 'undefined', 'loading', 'loading...'].includes(trimmed)) {
    return true;
  }
  return /^@/.test(trimmed);
}

export function isActiveChatRecord(partnerId: string, val?: Partial<ChatSummary> & { unread?: boolean } | null): boolean {
  if (!val || typeof val !== 'object') return false;
  if (partnerId === 'nexgen_broadcast') return true;
  const hasMsg = typeof val.lastMsg === 'string' && val.lastMsg.trim().length > 0;
  const hasTime = Number(val.time || 0) > 0;
  return hasMsg || hasTime;
}

export async function resolveChatPartnerMeta(
  partnerId: string,
  info?: Partial<ChatSummary> | null,
): Promise<{ name: string; pfp: string }> {
  const isGroup = partnerId.startsWith('-');
  let name = (info?.name || '').trim();
  let pfp = (info?.pfp || '').trim();

  if (!isGroup && rtdb) {
    try {
      const user = await getCachedUserProfile(partnerId, { forceRefresh: true });
      if (user) {
        if (user.name) name = user.name.trim();
        if (user.pfp) pfp = user.pfp;
      } else if (partnerId !== 'nexgen_broadcast') {
        name = 'Account Not Found';
        pfp = '';
      }
    } catch {
      // ignore transient network failure
    }
  } else if ((isPlaceholderChatName(name) || !pfp) && rtdb && isGroup) {
    try {
      const gSnap = await get(ref(rtdb, `groups/${partnerId}`));
      if (gSnap.exists()) {
        const grp = gSnap.val() as Partial<GroupRecord>;
        if (isPlaceholderChatName(name) && grp.name) name = grp.name.trim();
        if (!pfp && grp.pfp) pfp = grp.pfp;
      }
    } catch {
      // ignore missing group
    }
  }

  return { name, pfp };
}

export async function fetchResolvedShareChats(myUid: string, maxItems = 25): Promise<ResolvedShareChat[]> {
  if (!rtdb || !myUid) return [];
  const snap = await get(ref(rtdb, `user_chats/${myUid}`));
  if (!snap.exists()) return [];

  const raw = snap.val() as Record<string, Partial<ChatSummary> & { unread?: boolean }>;
  const activeEntries = Object.entries(raw)
    .filter(([id, val]) => id !== 'nexgen_broadcast' && isActiveChatRecord(id, val))
    .sort((a, b) => Number(b[1]?.time || 0) - Number(a[1]?.time || 0))
    .slice(0, maxItems);

  const resolved = await Promise.all(
    activeEntries.map(async ([partnerId, info]): Promise<ResolvedShareChat | null> => {
      const meta = await resolveChatPartnerMeta(partnerId, info);
      if (isPlaceholderChatName(meta.name)) return null;
      const finalPfp = sanitizeUrl(meta.pfp, buildAvatarFallback(meta.name));
      return {
        id: partnerId,
        name: meta.name,
        pfp: finalPfp,
        lastMsg: info?.lastMsg || '',
        time: Number(info?.time || 0),
        isGroup: partnerId.startsWith('-'),
      };
    }),
  );

  return resolved.filter((entry): entry is ResolvedShareChat => entry !== null);
}

interface ChatListMetaEntry {
  partnerId: string;
  name: string;
  pfp: string;
  pinned: boolean;
  muted: boolean;
  unread: boolean;
  archived: boolean;
}

const chatListMetaMap = new Map<string, ChatListMetaEntry>();
const myBlockedUidSet = new Set<string>();
let activeBlocksListenerUid = '';
export function getMyBlockedUidSet(): Set<string> {
  return myBlockedUidSet;
}
let activeConvOptionPartnerId: string | null = null;
let suppressNextChatRowClickId: string | null = null;
let suppressClickResetTimer: ReturnType<typeof setTimeout> | null = null;

function bindChatListLongPress(listEl: HTMLElement): void {
  if (listEl.dataset.convLongPressBound === '1') return;
  listEl.dataset.convLongPressBound = '1';

  let pressTimer: ReturnType<typeof setTimeout> | null = null;
  let startX = 0;
  let startY = 0;
  let activePartnerId: string | null = null;

  const cancelTimer = () => {
    if (pressTimer) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
    activePartnerId = null;
  };

  listEl.addEventListener(
    'pointerdown',
    (ev) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      const target = ev.target as HTMLElement | null;
      const row = target?.closest<HTMLElement>('.sy-chat-list-row');
      const partnerId = row?.dataset.chatPartnerId;
      if (!partnerId) return;

      cancelTimer();
      startX = ev.clientX;
      startY = ev.clientY;
      activePartnerId = partnerId;

      pressTimer = setTimeout(() => {
        pressTimer = null;
        const heldId = activePartnerId;
        activePartnerId = null;
        if (!heldId) return;
        suppressNextChatRowClickId = heldId;
        if (suppressClickResetTimer) clearTimeout(suppressClickResetTimer);
        suppressClickResetTimer = setTimeout(() => {
          suppressNextChatRowClickId = null;
        }, 900);
        triggerHaptic('medium');
        openChatConversationOptions(heldId);
      }, 420);
    },
    { passive: true },
  );

  listEl.addEventListener(
    'pointermove',
    (ev) => {
      if (!pressTimer) return;
      if (Math.abs(ev.clientX - startX) > 8 || Math.abs(ev.clientY - startY) > 8) {
        cancelTimer();
      }
    },
    { passive: true },
  );

  listEl.addEventListener('pointerup', cancelTimer, { passive: true });
  listEl.addEventListener('pointercancel', cancelTimer, { passive: true });
  listEl.addEventListener('scroll', cancelTimer, { passive: true });

  listEl.addEventListener('contextmenu', (ev) => {
    const target = ev.target as HTMLElement | null;
    const row = target?.closest<HTMLElement>('.sy-chat-list-row');
    const partnerId = row?.dataset.chatPartnerId;
    if (!partnerId) return;
    ev.preventDefault();
    ev.stopPropagation();
    cancelTimer();
    openChatConversationOptions(partnerId);
  });

  listEl.addEventListener(
    'click',
    (ev) => {
      const target = ev.target as HTMLElement | null;
      const row = target?.closest<HTMLElement>('.sy-chat-list-row');
      const partnerId = row?.dataset.chatPartnerId;
      if (partnerId && suppressNextChatRowClickId === partnerId) {
        ev.preventDefault();
        ev.stopPropagation();
        suppressNextChatRowClickId = null;
      }
    },
    true,
  );
}

const CHATS_DISPLAY_CACHE_KEY = 'syphra_chats_cache_v1';
let chatTokenRetryUid: string | null = null;

type CachedChatEntry = {
  id: string;
  name?: string;
  pfp?: string;
  lastMsg?: string;
  time?: number;
  pinned?: boolean;
  muted?: boolean;
  unread?: boolean;
};

function readChatsDisplayCache(myUid: string): CachedChatEntry[] {
  try {
    const raw = localStorage.getItem(CHATS_DISPLAY_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { uid?: string; items?: CachedChatEntry[] };
    if (!parsed || parsed.uid !== myUid || !Array.isArray(parsed.items)) return [];
    return parsed.items.filter((entry) => entry && typeof entry.id === 'string');
  } catch {
    return [];
  }
}

function writeChatsDisplayCache(
  myUid: string,
  items: Array<[string, Partial<ChatSummary> & { unread?: boolean; pinned?: boolean; muted?: boolean }]>,
): void {
  try {
    const slim: CachedChatEntry[] = items.slice(0, 40).map(([id, val]) => ({
      id,
      name: typeof val.name === 'string' ? val.name : '',
      pfp: sanitizeCacheableImageUrl(val.pfp),
      lastMsg: typeof val.lastMsg === 'string' ? val.lastMsg.slice(0, 120) : '',
      time: Number(val.time || 0),
      pinned: Boolean(val.pinned),
      muted: Boolean(val.muted),
      unread: Boolean(val.unread),
    }));
    localStorage.setItem(CHATS_DISPLAY_CACHE_KEY, JSON.stringify({ uid: myUid, items: slim }));
  } catch {
    // ignore storage quota errors
  }
}

function renderChatListSnapshot(
  listEl: HTMLElement,
  myUid: string,
  raw: Record<string, Partial<ChatSummary> & { unread?: boolean; pinned?: boolean; muted?: boolean; archived?: boolean }>,
  options?: { persistCache?: boolean },
): void {
  const items = Object.entries(raw)
    .filter(([partnerId, val]) => isActiveChatRecord(partnerId, val) && val?.archived !== true)
    .sort((a, b) => {
      if (a[0] === 'nexgen_broadcast') return -1;
      if (b[0] === 'nexgen_broadcast') return 1;
      const pinDiff = Number(Boolean(b[1].pinned)) - Number(Boolean(a[1].pinned));
      if (pinDiff !== 0) return pinDiff;
      return Number(b[1].time || 0) - Number(a[1].time || 0);
    });

  if (options?.persistCache) {
    writeChatsDisplayCache(myUid, items);
  }

  const activeContacts = new Set<string>();
  items.forEach(([partnerId]) => {
    if (partnerId && !partnerId.startsWith('-')) activeContacts.add(partnerId);
  });
  seedContactsCache(myUid, activeContacts);

  chatListMetaMap.clear();

  let unreadCount = 0;
  items.forEach(([, v]) => {
    if (v.unread) unreadCount += 1;
  });
  const badgeEl = document.getElementById('chats-global-badge');
  if (badgeEl) {
    if (unreadCount > 0) {
      badgeEl.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
      badgeEl.classList.remove('hidden');
    } else {
      badgeEl.textContent = '';
      badgeEl.classList.add('hidden');
    }
  }

  if (items.length === 0) {
    listEl.innerHTML = `
      <div class="py-16 px-6 text-center space-y-2">
        <p class="text-sm font-black">No Conversations Yet</p>
        <p class="text-xs text-[var(--sy-text-secondary)]">Tap Search to find people and start messaging.</p>
      </div>`;
    return;
  }

  const token = ++chatListRenderToken;
  const needsMetaResolution: Array<[string, Partial<ChatSummary> & { unread?: boolean; pinned?: boolean; muted?: boolean }]> = [];

  const buildChatRowHtml = (
    partnerId: string,
    item: Partial<ChatSummary> & { unread?: boolean; pinned?: boolean; muted?: boolean; archived?: boolean },
    rawName: string,
    pfp: string,
  ): string => {
    const isBroadcast = partnerId === 'nexgen_broadcast';
    const isPinned = Boolean(item.pinned);
    const isMuted = Boolean(item.muted);
    const isUnread = Boolean(item.unread);
    const isArchived = Boolean(item.archived);
    const isLockedConv = isConversationLocked(partnerId);

    chatListMetaMap.set(partnerId, {
      partnerId,
      name: rawName,
      pfp,
      pinned: isPinned,
      muted: isMuted,
      unread: isUnread,
      archived: isArchived,
    });

    const isPartnerVerified = isBroadcast
      ? Boolean(appState.broadcastConfig.isVerified)
      : Boolean(appState.usersCache.get(partnerId)?.isVerified);
    const badge = isPartnerVerified ? getVerifiedBadgeMarkup(14) : '';
    const lockBadge = isLockedConv
      ? `<i data-conv-lock-badge class="fas fa-lock text-[10px] text-amber-400 shrink-0" aria-label="Locked"></i>`
      : '';
    const pinIcon = isPinned
      ? `<i class="fas fa-thumbtack text-[10px] text-blue-500 rotate-45 shrink-0" aria-label="Pinned"></i>`
      : '';
    const muteIcon = isMuted
      ? `<i class="fas fa-bell-slash text-[10px] text-[var(--sy-text-muted)] shrink-0" aria-label="Muted"></i>`
      : '';
    const unreadDot = isUnread ? `<span class="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0"></span>` : '';
    const timeLabel = Number(item.time || 0) > 0 ? getRelativeTimeString(item.time) : '';

    return `
      <button
        type="button"
        data-chat-partner-id="${escapeHtml(partnerId)}"
        data-chat-row-name="${escapeHtml(rawName.toLowerCase())}"
        data-chat-unread="${isUnread ? '1' : '0'}"
        data-chat-pinned="${isPinned ? '1' : '0'}"
        data-chat-muted="${isMuted ? '1' : '0'}"
        data-chat-archived="${isArchived ? '1' : '0'}"
        data-chat-conv-locked="${isLockedConv ? '1' : '0'}"
        onclick="openChat('${escapeHtml(partnerId)}', '${escapeHtml(rawName)}', '${escapeHtml(pfp)}')"
        class="sy-chat-list-row w-full px-4 py-3 flex items-center gap-3 hover:bg-[var(--sy-surface-muted)] text-left transition"
      >
        <img data-chat-row-img src="${escapeHtml(pfp)}" alt="" class="w-12 h-12 rounded-full object-cover border border-[var(--sy-border)] shrink-0" loading="lazy">
        <div class="flex-1 min-w-0">
          <div class="flex items-center justify-between gap-2">
            <span data-chat-row-title class="text-sm font-black inline-flex items-center min-w-0 max-w-full"><span class="truncate leading-tight">${escapeHtml(rawName)}</span>${badge}</span>
            <span class="flex items-center gap-1.5 text-[10px] text-[var(--sy-text-muted)] shrink-0"><span data-conv-lock-slot class="inline-flex items-center">${lockBadge}</span>${pinIcon}${muteIcon}${escapeHtml(timeLabel)}</span>
          </div>
          <div class="flex items-center justify-between gap-2 mt-0.5">
            <p class="text-xs ${isUnread ? 'font-bold text-[var(--sy-text)]' : 'text-[var(--sy-text-secondary)]'} truncate">${isLockedConv ? 'Locked conversation' : escapeHtml(item.lastMsg || '')}</p>
            ${unreadDot}
          </div>
        </div>
      </button>`;
  };

  const renderedRows: string[] = [];
  for (const [partnerId, item] of items) {
    const isBroadcast = partnerId === 'nexgen_broadcast';
    if (isBroadcast) {
      const rawName = appState.broadcastConfig.name;
      const pfp = sanitizeUrl(appState.broadcastConfig.pfp, BRAND_FALLBACK_ICON);
      renderedRows.push(buildChatRowHtml(partnerId, item, rawName, pfp));
      continue;
    }

    const cachedPartner = !partnerId.startsWith('-') ? appState.usersCache.get(partnerId) : undefined;
    const rawName = !isPlaceholderChatName(item.name)
      ? (item.name || '').trim()
      : cachedPartner && !isPlaceholderChatName(cachedPartner.name)
        ? cachedPartner.name.trim()
        : '';

    if (!rawName) {
      needsMetaResolution.push([partnerId, item]);
      continue;
    }

    const preferredPfp = (item.pfp || cachedPartner?.pfp || '').trim();
    const needsVerifiedLookup = !partnerId.startsWith('-');
    if (!preferredPfp || needsVerifiedLookup) {
      needsMetaResolution.push([partnerId, { ...item, name: rawName }]);
    }
    const pfp = sanitizeUrl(preferredPfp, buildAvatarFallback(rawName));
    renderedRows.push(buildChatRowHtml(partnerId, item, rawName, pfp));
  }

  listEl.innerHTML = renderedRows.join('');
  filterLocalChats();

  if (needsMetaResolution.length > 0) {
    void Promise.all(
      needsMetaResolution.map(async ([partnerId, item]) => {
        const meta = await resolveChatPartnerMeta(partnerId, item);
        if (token !== chatListRenderToken || isPlaceholderChatName(meta.name)) return;
        const isDeleted = meta.name === 'Account Not Found';
        const safePfp = isDeleted
          ? buildAvatarFallback('?')
          : sanitizeUrl(meta.pfp, buildAvatarFallback(meta.name));
        const existingRow = Array.from(listEl.querySelectorAll<HTMLButtonElement>('[data-chat-partner-id]')).find(
          (el) => el.dataset.chatPartnerId === partnerId,
        );
        if (existingRow) {
          existingRow.dataset.chatRowName = meta.name.toLowerCase();
          existingRow.onclick = () => void openChat(partnerId, meta.name, safePfp);
          const cached = chatListMetaMap.get(partnerId);
          if (cached) {
            cached.name = meta.name;
            cached.pfp = safePfp;
          }
          const titleEl = existingRow.querySelector<HTMLElement>('[data-chat-row-title]');
          const imgEl = existingRow.querySelector<HTMLImageElement>('[data-chat-row-img]');
          if (titleEl) {
            const isVerified = !isDeleted && (partnerId === 'nexgen_broadcast'
              ? Boolean(appState.broadcastConfig.isVerified)
              : Boolean(appState.usersCache.get(partnerId)?.isVerified));
            titleEl.innerHTML = `<span class="truncate leading-tight ${isDeleted ? 'text-[var(--sy-text-muted)]' : ''}">${escapeHtml(meta.name)}</span>${isVerified ? getVerifiedBadgeMarkup(14) : ''}`;
          }
          if (imgEl) imgEl.src = safePfp;
        } else {
          const temp = document.createElement('div');
          temp.innerHTML = buildChatRowHtml(partnerId, item, meta.name, safePfp);
          const newRow = temp.firstElementChild;
          if (newRow) {
            listEl.appendChild(newRow);
            filterLocalChats();
          }
        }
      }),
    );
  }
}

export function loadChatList(): void {
  const myUid = appState.myData?.uid;
  const listEl = document.getElementById('chats-list');
  if (!myUid || !listEl) return;

  void refreshConversationLockStatus();
  bindChatListLongPress(listEl);

  const hasVisibleRows = Boolean(listEl.querySelector('.sy-chat-list-row'));
  if (!hasVisibleRows) {
    const cachedItems = readChatsDisplayCache(myUid);
    if (cachedItems.length > 0) {
      const cachedMap: Record<string, Partial<ChatSummary> & { unread?: boolean; pinned?: boolean; muted?: boolean }> =
        {};
      cachedItems.forEach((entry) => {
        cachedMap[entry.id] = entry;
      });
      renderChatListSnapshot(listEl, myUid, cachedMap, { persistCache: false });
    } else {
      listEl.innerHTML = `<div class="py-12 text-center text-xs font-bold text-[var(--sy-text-muted)]"><i class="fas fa-spinner fa-spin mr-1.5"></i> Loading chats...</div>`;
    }
  }

  if (!rtdb) return;

  if (activeBlocksListenerUid !== myUid || !appState.listeners.has('chat:my-blocks')) {
    activeBlocksListenerUid = myUid;
    myBlockedUidSet.clear();
    const unsubBlocks = onValue(
      ref(rtdb, `blocks/${myUid}`),
      (bSnap) => {
        myBlockedUidSet.clear();
        if (bSnap.exists()) {
          Object.keys(bSnap.val() || {}).forEach((uid) => {
            myBlockedUidSet.add(uid);
          });
        }
      },
      () => undefined,
    );
    appState.listeners.register('chat:my-blocks', unsubBlocks);
  }

  let receivedLiveUpdate = false;

  const showChatLoadError = (err: unknown) => {
    console.warn('loadChatList error:', err);
    const rawMsg = err instanceof Error ? err.message : String(err || '');
    const isPerm = /permission/i.test(rawMsg);
    if (isPerm && chatTokenRetryUid !== myUid && auth?.currentUser) {
      chatTokenRetryUid = myUid;
      void auth.currentUser
        .getIdToken(true)
        .then(() => {
          loadChatList();
        })
        .catch(() => {
          if (!receivedLiveUpdate && !listEl.querySelector('.sy-chat-list-row')) {
            listEl.innerHTML = `
              <div class="py-16 px-6 text-center space-y-3">
                <i class="fas fa-exclamation-circle text-2xl text-red-500"></i>
                <p class="text-sm font-black">Unable to load chats</p>
                <p class="text-xs text-[var(--sy-text-secondary)]">Please sign out and sign in again to refresh access.</p>
                <button type="button" onclick="loadChatList()" class="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition active:scale-95">
                  <i class="fas fa-sync-alt mr-1.5"></i> Retry
                </button>
              </div>`;
          }
        });
      return;
    }

    if (!receivedLiveUpdate && !listEl.querySelector('.sy-chat-list-row')) {
      const detail = isPerm
        ? 'Please sign out and sign in again to refresh access.'
        : 'Check your connection and tap Retry.';
      listEl.innerHTML = `
        <div class="py-16 px-6 text-center space-y-3">
          <i class="fas fa-exclamation-circle text-2xl text-red-500"></i>
          <p class="text-sm font-black">Unable to load chats</p>
          <p class="text-xs text-[var(--sy-text-secondary)]">${escapeHtml(detail)}</p>
          <button type="button" onclick="loadChatList()" class="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold transition active:scale-95">
            <i class="fas fa-sync-alt mr-1.5"></i> Retry
          </button>
        </div>`;
    }
  };

  // Parallel safety read so chats paint promptly even if the realtime listener stalls on cold sockets
  void get(ref(rtdb, `user_chats/${myUid}`))
    .then((snap) => {
      if (receivedLiveUpdate) return;
      receivedLiveUpdate = true;
      const raw = (snap.exists() ? snap.val() : {}) as Record<
        string,
        Partial<ChatSummary> & { unread?: boolean; pinned?: boolean; muted?: boolean }
      >;
      renderChatListSnapshot(listEl, myUid, raw, { persistCache: true });
    })
    .catch((err) => {
      if (!receivedLiveUpdate) {
        showChatLoadError(err);
      }
    });

  const unsub = onValue(
    ref(rtdb, `user_chats/${myUid}`),
    (snap) => {
      receivedLiveUpdate = true;
      const raw = (snap.exists() ? snap.val() : {}) as Record<
        string,
        Partial<ChatSummary> & { unread?: boolean; pinned?: boolean; muted?: boolean }
      >;
      renderChatListSnapshot(listEl, myUid, raw, { persistCache: true });
    },
    (err) => {
      showChatLoadError(err);
    },
  );

  appState.listeners.register('chats:list', unsub);
}

export function toggleLocalChatsSearch(event?: Event): void {
  event?.stopPropagation();
  const box = document.getElementById('chats-local-search-container');
  const input = document.getElementById('chats-local-search-input') as HTMLInputElement | null;
  if (!box) return;
  const hidden = box.classList.toggle('hidden');
  if (!hidden) input?.focus();
  else if (input) {
    input.value = '';
    filterLocalChats();
  }
}

export function filterLocalChats(): void {
  const q = (document.getElementById('chats-local-search-input') as HTMLInputElement | null)?.value.trim().toLowerCase() ?? '';
  document.querySelectorAll<HTMLElement>('.sy-chat-list-row').forEach((row) => {
    const name = row.dataset.chatRowName || '';
    const isUnread = row.dataset.chatUnread === '1';
    const matchesSearch = !q || name.includes(q);
    const matchesUnread = !unreadOnlyFilter || isUnread;
    row.classList.toggle('hidden', !(matchesSearch && matchesUnread));
  });
}

export function closeChatsDropdownMenus(): void {
  document.getElementById('chats-tab-dropdown-menu')?.classList.add('hidden');
  document.getElementById('chat-dropdown-menu')?.classList.add('hidden');
}

export function initChatDropdownDismissHandlers(): void {
  if (dropdownDismissBound || typeof document === 'undefined') return;
  dropdownDismissBound = true;

  document.addEventListener('pointerdown', (ev) => {
    const target = ev.target as HTMLElement | null;
    if (!target) return;
    if (!target.closest('#chats-tab-dropdown-menu') && !target.closest('#btn-chats-tab-menu')) {
      document.getElementById('chats-tab-dropdown-menu')?.classList.add('hidden');
    }
    if (!target.closest('#chat-dropdown-menu') && !target.closest('#btn-chat-room-menu')) {
      document.getElementById('chat-dropdown-menu')?.classList.add('hidden');
    }
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      closeChatsDropdownMenus();
    }
  });

  document.getElementById('chats-list')?.addEventListener('scroll', () => {
    document.getElementById('chats-tab-dropdown-menu')?.classList.add('hidden');
  }, { passive: true });

  document.getElementById('messages-container')?.addEventListener('scroll', () => {
    document.getElementById('chat-dropdown-menu')?.classList.add('hidden');
  }, { passive: true });
}

export function toggleChatsDropdownMenu(event?: Event): void {
  event?.stopPropagation();
  document.getElementById('chat-dropdown-menu')?.classList.add('hidden');
  document.getElementById('chats-tab-dropdown-menu')?.classList.toggle('hidden');
}

export function toggleUnreadChatsFilter(event?: Event): void {
  event?.stopPropagation();
  unreadOnlyFilter = !unreadOnlyFilter;
  document.getElementById('chats-unread-filter-dot')?.classList.toggle('hidden', !unreadOnlyFilter);
  document.getElementById('chats-tab-dropdown-menu')?.classList.add('hidden');
  filterLocalChats();
  showToast(unreadOnlyFilter ? 'Showing unread chats only' : 'Showing all chats', 'info');
}

export function openBlockedUsersFromMenu(event?: Event): void {
  event?.stopPropagation();
  closeChatsDropdownMenus();
  chatHooks.onOpenBlockedUsers?.();
}

export async function markAllChatsAsRead(event?: Event): Promise<void> {
  event?.stopPropagation();
  document.getElementById('chats-tab-dropdown-menu')?.classList.add('hidden');
  if (!requireOnline()) return;
  const myUid = appState.myData?.uid;
  if (!myUid) return;

  await runLockedAction('chat:mark-all-read', async () => {
    const snap = await get(ref(rtdb, `user_chats/${myUid}`));
    if (!snap.exists()) return;
    const updates: Record<string, boolean> = {};
    Object.keys(snap.val() || {}).forEach((k) => {
      updates[`user_chats/${myUid}/${k}/unread`] = false;
    });
    if (Object.keys(updates).length > 0) {
      await update(ref(rtdb), updates);
    }
    showToast('All chats marked as read', 'success');
  });
}

export async function clearAllConversations(event?: Event): Promise<void> {
  event?.stopPropagation();
  document.getElementById('chats-tab-dropdown-menu')?.classList.add('hidden');
  const myUid = appState.myData?.uid;
  if (!myUid) return;

  const ok = await openConfirmSheet({
    title: 'Clear All Chats?',
    message: 'This clears your conversation list from your Chats tab.',
    confirmLabel: 'Clear List',
    danger: true,
  });
  if (!ok || !requireOnline()) return;

  try {
    await remove(ref(rtdb, `user_chats/${myUid}`));
    showToast('Chat list cleared', 'info');
  } catch (err) {
    console.warn('[RTDB denied] clearAllConversations:', err);
    showToast('Unable to clear chat list right now.', 'error');
  }
}

export async function openChat(partnerUid: string, partnerName: string, partnerPfp: string): Promise<void> {
  const myUid = appState.myData?.uid;
  if (!myUid) return;

  if (isConversationLockedAndNeedsUnlock(partnerUid)) {
    promptUnlockConversation(partnerUid, partnerName, () => {
      void openChat(partnerUid, partnerName, partnerPfp);
    });
    return;
  }

  pauseAllFeedVideos();
  const sessionToken = ++activeChatSessionToken;
  appState.listeners.unregister('chat:messages');
  appState.listeners.unregister('chat:active-meta');
  appState.listeners.unregister('chat:block-me');
  appState.listeners.unregister('chat:block-them');
  appState.listeners.unregister('chat:typing');
  clearMyTypingStatus();
  setPartnerTypingUi(false);

  activeChatMessagesLimit = 45;
  lastLoadedChatEntries = [];
  appState.currentChatWithId = partnerUid;
  appState.currentChatWithName = partnerName;
  appState.currentChatWithPfp = partnerPfp;
  clearReplyPreview();
  toggleInChatSearch(false);

  const isGroup = partnerUid.startsWith('-');
  const isBroadcast = partnerUid === 'nexgen_broadcast';

  appState.activeChatId = isBroadcast
    ? 'nexgen_broadcast'
    : isGroup
      ? partnerUid
      : getSortedChatRoomId(myUid, partnerUid);

  const imgEl = document.getElementById('chat-with-img') as HTMLImageElement | null;
  const nameEl = document.getElementById('chat-with-name');
  const statusEl = document.getElementById('chat-status');
  const phoneBtn = document.getElementById('chat-phone-btn');
  const videoBtn = document.getElementById('chat-video-btn');
  const blockBtn = document.getElementById('btn-chat-block');
  const blueTickBtn = document.getElementById('chat-blue-tick-btn');
  const themeBtn = document.getElementById('chat-theme-btn');
  const inputRow = document.getElementById('chat-input-row');
  const blockedNotice = document.getElementById('chat-blocked-notice');
  const msgContainer = document.getElementById('messages-container');

  // Paint cached messages in 0ms so opening a chat feels instant; fall back to spinner only on cold rooms
  const cachedEntries = readCachedChatMessages(appState.activeChatId);
  if (msgContainer) {
    if (cachedEntries.length > 0) {
      lastLoadedChatEntries = cachedEntries;
      renderChatMessageEntries(msgContainer, cachedEntries, myUid);
    } else {
      msgContainer.innerHTML = `<p class="text-center text-xs text-[var(--sy-text-muted)] py-12 font-semibold"><i class="fas fa-spinner fa-spin mr-1.5"></i>Loading messages...</p>`;
    }
  }
  if (statusEl) {
    statusEl.textContent = isBroadcast ? 'official announcement channel' : 'connecting...';
  }
  inputRow?.classList.remove('hidden');
  blockedNotice?.classList.add('hidden');
  if (blockBtn) {
    blockBtn.innerHTML = '<i class="fas fa-ban"></i> Block User';
  }

  if (imgEl) {
    imgEl.src = sanitizeUrl(
      isBroadcast ? appState.broadcastConfig.pfp : partnerPfp,
      buildAvatarFallback(partnerName),
    );
  }
  if (nameEl) {
    const resolvedName = isBroadcast ? appState.broadcastConfig.name : partnerName;
    const initialVerified = isBroadcast
      ? Boolean(appState.broadcastConfig.isVerified)
      : !isGroup && Boolean(appState.usersCache.get(partnerUid)?.isVerified);
    nameEl.classList.add('inline-flex', 'items-center', 'min-w-0', 'max-w-full');
    nameEl.innerHTML = `<span class="truncate leading-tight">${escapeHtml(resolvedName)}</span>${initialVerified ? getVerifiedBadgeMarkup(15) : ''}`;
  }

  phoneBtn?.classList.toggle('hidden', isGroup || isBroadcast);
  videoBtn?.classList.toggle('hidden', isGroup || isBroadcast);
  blockBtn?.classList.toggle('hidden', isGroup || isBroadcast);
  blueTickBtn?.classList.toggle('hidden', !isBroadcast);
  themeBtn?.classList.toggle('hidden', isBroadcast);

  document.getElementById('chat-room')?.classList.remove('hidden');
  closeChatsDropdownMenus();

  // Clear unread indicator only if an active chat record already exists and read receipts are enabled
  if (rtdb && isReadReceiptsEnabled()) {
    const chatRef = ref(rtdb, `user_chats/${myUid}/${partnerUid}`);
    void get(chatRef).then((chatSnap) => {
      if (sessionToken !== activeChatSessionToken) return;
      if (chatSnap.exists() && (chatSnap.val() as { unread?: boolean })?.unread) {
        void update(chatRef, { unread: false }).catch(() => undefined);
      }
    }).catch(() => undefined);
  }

  // Apply saved room theme strictly scoped to THIS logged-in account (fixes cross-account theme leak)
  const themeKey = getScopedChatThemeKey(appState.activeChatId, myUid);
  const savedBg = themeKey ? localStorage.getItem(themeKey) : null;
  applyChatRoomThemeToContainer(savedBg);

  if (isBroadcast) {
    if (statusEl) statusEl.textContent = 'official announcement channel';
    const isAdminAccount = myUid === 'nexgen_officials';
    inputRow?.classList.toggle('hidden', !isAdminAccount);
    blockedNotice?.classList.add('hidden');
  } else if (rtdb && isGroup) {
    const unsubGroup = onValue(ref(rtdb, `groups/${partnerUid}`), (gSnap) => {
      if (sessionToken !== activeChatSessionToken) return;
      const grp = gSnap.val() as GroupRecord | null;
      if (!grp) return;
      const memberCount = grp.members ? Object.keys(grp.members).length : 0;
      if (statusEl) statusEl.textContent = `${memberCount} members`;
      if (nameEl) {
        nameEl.classList.add('inline-flex', 'items-center', 'min-w-0', 'max-w-full');
        nameEl.innerHTML = `<span class="truncate leading-tight">${escapeHtml(grp.name)}</span>${grp.isVerified ? getVerifiedBadgeMarkup(15) : ''}`;
      }
      if (grp.pfp) {
        const liveGroupPfp = sanitizeUrl(grp.pfp, buildAvatarFallback(grp.name));
        appState.currentChatWithPfp = liveGroupPfp;
        if (imgEl) imgEl.src = liveGroupPfp;
        document.querySelectorAll<HTMLElement>('[data-chat-partner-id]').forEach((row) => {
          if (row.dataset.chatPartnerId === partnerUid) {
            const rowImg = row.querySelector<HTMLImageElement>('[data-chat-row-img]');
            if (rowImg) rowImg.src = liveGroupPfp;
            const rowTitle = row.querySelector<HTMLElement>('[data-chat-row-title]');
            if (rowTitle && grp.name) {
              rowTitle.innerHTML = `<span class="truncate leading-tight">${escapeHtml(grp.name)}</span>${grp.isVerified ? getVerifiedBadgeMarkup(14) : ''}`;
            }
          }
        });
      }

      const isAdmin = grp.owner === myUid || Boolean(grp.admins?.[myUid]);
      const restriction = grp.restrictions?.[myUid];
      const isRestricted = Boolean(restriction && (restriction.always || restriction.until > Date.now()));
      const lockedBySecure = Boolean(grp.secure && !isAdmin);
      const locked = lockedBySecure || isRestricted;

      inputRow?.classList.toggle('hidden', locked);
      if (blockedNotice) {
        blockedNotice.classList.toggle('hidden', !locked);
        blockedNotice.textContent = lockedBySecure
          ? 'Group Secure Mode is active. Only admins can send messages.'
          : 'You are currently restricted from sending messages in this group.';
      }
    }, () => undefined);
    appState.listeners.register('chat:active-meta', unsubGroup);
  } else if (rtdb) {
    // 1:1 status + bidirectional block check
    const unsubStatus = onValue(
      ref(rtdb, `status/${partnerUid}`),
      (sSnap) => {
        if (sessionToken !== activeChatSessionToken) return;
        if (statusEl) statusEl.textContent = formatLastSeenString(sSnap.val());
      },
      () => undefined,
    );
    appState.listeners.register('chat:active-meta', unsubStatus);

    // Live-hydrate verified badge & name for 1:1 chat header + chat list row (or show Account Not Found if deleted)
    void get(ref(rtdb, `users/${partnerUid}`)).then((uSnap) => {
      if (sessionToken !== activeChatSessionToken) return;
      const uVal = uSnap.exists()
        ? (uSnap.val() as { name?: string; isVerified?: boolean; pfp?: string; deletedAt?: number | null })
        : null;
      const isDeletedAccount = !uVal || Boolean(uVal.deletedAt);
      if (isDeletedAccount) {
        appState.usersCache.invalidate(partnerUid);
        if (nameEl) {
          nameEl.classList.add('inline-flex', 'items-center', 'min-w-0', 'max-w-full');
          nameEl.innerHTML = `<span class="truncate leading-tight">Account Not Found</span>`;
        }
        if (imgEl) imgEl.src = buildAvatarFallback('?');
        if (statusEl) statusEl.textContent = 'deleted account';
        phoneBtn?.classList.add('hidden');
        videoBtn?.classList.add('hidden');
        blockBtn?.classList.add('hidden');
        inputRow?.classList.add('hidden');
        if (blockedNotice) {
          blockedNotice.classList.remove('hidden');
          blockedNotice.innerHTML = '<i class="fas fa-user-slash mr-1"></i> Account Not Found — this user can no longer receive messages.';
        }
        appState.listeners.unregister('chat:active-meta');
        document.querySelectorAll<HTMLElement>('[data-chat-partner-id]').forEach((row) => {
          if (row.dataset.chatPartnerId === partnerUid) {
            row.dataset.chatRowName = 'account not found';
            const rowTitle = row.querySelector<HTMLElement>('[data-chat-row-title]');
            if (rowTitle) {
              rowTitle.innerHTML = `<span class="truncate leading-tight text-[var(--sy-text-muted)]">Account Not Found</span>`;
            }
            const rowImg = row.querySelector<HTMLImageElement>('[data-chat-row-img]');
            if (rowImg) rowImg.src = buildAvatarFallback('?');
          }
        });
        return;
      }

      const liveName = (uVal.name || partnerName || '').trim();
      const liveVerified = Boolean(uVal.isVerified);
      const cached = appState.usersCache.get(partnerUid);
      if (cached) {
        cached.isVerified = liveVerified;
        if (liveName) cached.name = liveName;
      }
      if (nameEl && liveName) {
        nameEl.classList.add('inline-flex', 'items-center', 'min-w-0', 'max-w-full');
        nameEl.innerHTML = `<span class="truncate leading-tight">${escapeHtml(liveName)}</span>${liveVerified ? getVerifiedBadgeMarkup(15) : ''}`;
      }
      document.querySelectorAll<HTMLElement>('[data-chat-partner-id]').forEach((row) => {
        if (row.dataset.chatPartnerId === partnerUid) {
          const rowTitle = row.querySelector<HTMLElement>('[data-chat-row-title]');
          if (rowTitle && liveName) {
            rowTitle.innerHTML = `<span class="truncate leading-tight">${escapeHtml(liveName)}</span>${liveVerified ? getVerifiedBadgeMarkup(14) : ''}`;
          }
        }
      });
    }).catch(() => undefined);

    const refreshBlocks = async () => {
      try {
        const [myBlock, theirBlock] = await Promise.all([
          get(ref(rtdb, `blocks/${myUid}/${partnerUid}`)),
          get(ref(rtdb, `blocks/${partnerUid}/${myUid}`)),
        ]);
        if (sessionToken !== activeChatSessionToken) return;
        const iBlocked = myBlock.exists();
        if (iBlocked) myBlockedUidSet.add(partnerUid);
        else myBlockedUidSet.delete(partnerUid);
        const blocked = iBlocked || theirBlock.exists();
        inputRow?.classList.toggle('hidden', blocked);
        blockedNotice?.classList.toggle('hidden', !blocked);
        if (blockBtn) {
          blockBtn.innerHTML = iBlocked
            ? '<i class="fas fa-unlock w-4 text-center"></i> Unblock'
            : '<i class="fas fa-ban w-4 text-center"></i> Block';
        }
      } catch {
        // ignore transient read errors
      }
    };
    const unsubMyBlock = onValue(ref(rtdb, `blocks/${myUid}/${partnerUid}`), () => void refreshBlocks(), () => undefined);
    const unsubTheirBlock = onValue(ref(rtdb, `blocks/${partnerUid}/${myUid}`), () => void refreshBlocks(), () => undefined);
    appState.listeners.register('chat:block-me', unsubMyBlock);
    appState.listeners.register('chat:block-them', unsubTheirBlock);

    // Live typing indicator listener for 1:1 DM room
    const typingRoomId = appState.activeChatId;
    if (typingRoomId) {
      const unsubTyping = onValue(
        ref(rtdb, `chats/${typingRoomId}/typing/${partnerUid}`),
        (tSnap) => {
          if (sessionToken !== activeChatSessionToken) return;
          setPartnerTypingUi(Boolean(tSnap.val()));
        },
        () => undefined,
      );
      appState.listeners.register('chat:typing', unsubTyping);
    }
  }

  loadMessages(sessionToken);
}

let chatPinSessionId = 0;
let chatPinCleanup: (() => void) | null = null;

function pinChatToBottom(container: HTMLElement, windowMs = 1500): void {
  chatPinCleanup?.();
  const pinId = ++chatPinSessionId;
  const deadline = Date.now() + windowMs;
  let userScrolledUp = false;

  const snap = () => {
    if (pinId !== chatPinSessionId || userScrolledUp) return;
    container.scrollTop = container.scrollHeight;
  };

  const onScroll = () => {
    if (pinId !== chatPinSessionId) return;
    const distFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distFromBottom > 120) {
      userScrolledUp = true;
    }
  };

  container.addEventListener('scroll', onScroll, { passive: true });
  snap();

  const timers: Array<ReturnType<typeof setTimeout>> = [];
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => snap());
  }
  [60, 180, 420, 850, 1300].forEach((ms) => {
    timers.push(setTimeout(snap, ms));
  });

  const mediaListeners: Array<() => void> = [];
  container.querySelectorAll<HTMLImageElement | HTMLVideoElement>('img, video').forEach((el) => {
    const handler = () => {
      if (Date.now() <= deadline) snap();
    };
    const evName = el.tagName === 'VIDEO' ? 'loadedmetadata' : 'load';
    el.addEventListener(evName, handler, { once: true });
    mediaListeners.push(() => el.removeEventListener(evName, handler));
  });

  const stopTimer = setTimeout(() => {
    if (pinId === chatPinSessionId) {
      container.removeEventListener('scroll', onScroll);
      mediaListeners.forEach((fn) => fn());
      chatPinCleanup = null;
    }
  }, windowMs + 100);

  chatPinCleanup = () => {
    clearTimeout(stopTimer);
    timers.forEach((t) => clearTimeout(t));
    container.removeEventListener('scroll', onScroll);
    mediaListeners.forEach((fn) => fn());
  };
}

export function closeChat(): void {
  activeChatSessionToken += 1;
  chatPinCleanup?.();
  chatPinCleanup = null;
  cancelActiveVoiceRecording();
  stopAllVoiceNotePlayback();
  closeChatEmojiDrawer();
  closeChatAttachSheet();
  document.getElementById('chat-room')?.classList.add('hidden');
  closeChatsDropdownMenus();
  toggleInChatSearch(false);
  appState.listeners.unregister('chat:messages');
  appState.listeners.unregister('chat:active-meta');
  appState.listeners.unregister('chat:block-me');
  appState.listeners.unregister('chat:block-them');
  appState.listeners.unregister('chat:typing');
  clearMyTypingStatus();
  setPartnerTypingUi(false);
  appState.activeChatId = null;
  appState.currentChatWithId = null;
  lastLoadedChatEntries = [];
  applyChatRoomThemeToContainer(null);
  const msgContainer = document.getElementById('messages-container');
  if (msgContainer) msgContainer.innerHTML = '';
  clearReplyPreview();
}

interface PendingChatMediaItem {
  key: string;
  chatId: string;
  partnerId: string;
  file: File;
  kind: 'image' | 'video';
  caption: string;
  viewOnce: boolean;
  localUrl: string;
  time: number;
  status: 'sending' | 'failed';
}

const pendingLocalMediaByChat = new Map<string, PendingChatMediaItem[]>();

function getChatDayKey(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatChatDateDivider(ts: number): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yesterdayKey = `${y.getFullYear()}-${y.getMonth()}-${y.getDate()}`;
  const msgKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  if (msgKey === todayKey) return 'Today';
  if (msgKey === yesterdayKey) return 'Yesterday';
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function renderMessageStatusIndicator(
  isMe: boolean,
  status: ChatMessage['status'] | 'sending' | 'failed' | undefined,
): string {
  if (!isMe) return '';
  if (status === 'sending') {
    return `<span class="sy-msg-status" title="Sending" aria-label="Sending"><span class="sy-msg-status-sending"></span></span>`;
  }
  if (status === 'failed') {
    return `<span class="sy-msg-status sy-msg-status-failed" title="Failed to send" aria-label="Failed">!</span>`;
  }
  if (status === 'seen') {
    return `<span class="sy-msg-status" title="Read" aria-label="Read"><span class="sy-msg-status-seen"></span></span>`;
  }
  if (status === 'delivered') {
    return `<span class="sy-msg-status" title="Delivered" aria-label="Delivered"><span class="sy-msg-status-delivered"><i></i><i></i></span></span>`;
  }
  return `<span class="sy-msg-status" title="Sent" aria-label="Sent"><span class="sy-msg-status-sent"></span></span>`;
}

function renderChatMessageEntries(
  container: HTMLElement,
  entries: Array<[string, ChatMessage]>,
  myUid: string,
): void {
  const activeId = appState.activeChatId || '';
  const pendingItems = activeId ? pendingLocalMediaByChat.get(activeId) || [] : [];
  const mergedEntries: Array<[string, ChatMessage, PendingChatMediaItem?]> = entries.map(([k, m]) => [k, m]);
  pendingItems.forEach((p) => {
    mergedEntries.push([
      p.key,
      {
        sender: myUid,
        text: p.caption,
        mediaUrl: p.localUrl,
        mediaType: p.kind,
        time: p.time,
        status: p.status === 'failed' ? 'sent' : 'sent',
        viewOnce: p.viewOnce,
      },
      p,
    ]);
  });

  if (mergedEntries.length === 0) {
    container.innerHTML = `<p class="text-center text-xs text-[var(--sy-text-muted)] py-12 font-semibold">No messages yet. Say hello!</p>`;
    return;
  }

  const loadOlderBtn =
    entries.length >= activeChatMessagesLimit
      ? `<div class="text-center pb-2"><button type="button" onclick="loadOlderChatMessages()" class="px-3 py-1 rounded-full bg-[var(--sy-surface)] border border-[var(--sy-border)] text-[10px] font-bold text-blue-500">Load older messages</button></div>`
      : '';

  let prevDayKey = '';
  const chunks: string[] = [];
  for (const [key, msg, pendingMeta] of mergedEntries) {
    const dayKey = getChatDayKey(msg.time);
    if (dayKey && dayKey !== prevDayKey) {
      prevDayKey = dayKey;
      const label = formatChatDateDivider(msg.time);
      if (label) {
        chunks.push(`<div class="sy-chat-date-divider"><span>${escapeHtml(label)}</span></div>`);
      }
    }
    chunks.push(renderMessageBubble(key, msg, myUid, pendingMeta));
  }

  stopAllVoiceNotePlayback();
  container.innerHTML = loadOlderBtn + chunks.join('');
  bindChatVoicePlayers(container);
  bindChatMessageLongPress(container);
  filterActiveChatMessages();
  pinChatToBottom(container, 1400);
}

async function runPendingChatMediaUpload(item: PendingChatMediaItem): Promise<void> {
  const myData = appState.myData;
  if (!myData || !rtdb) return;

  const rerenderIfActive = () => {
    const container = document.getElementById('messages-container');
    if (container && appState.activeChatId === item.chatId && appState.myData?.uid) {
      renderChatMessageEntries(container, lastLoadedChatEntries, appState.myData.uid);
    }
  };

  try {
    const res = await uploadMediaFile(item.file, item.kind, { folder: 'syphra/chat' });
    recordSessionGalleryItem(res.url, item.kind, item.file.name);

    const isGroup = item.partnerId.startsWith('-');
    const isBroadcast = item.partnerId === 'nexgen_broadcast';
    const msgPath = isBroadcast
      ? 'chats/nexgen_broadcast/messages'
      : isGroup
        ? `group_messages/${item.partnerId}`
        : `chats/${item.chatId}/messages`;

    const selfDestruct = localStorage.getItem('syphra_secure_destruct') === 'true';
    const nowTs = Date.now();
    const payload: ChatMessage = {
      sender: myData.uid,
      text: item.caption,
      mediaUrl: res.url,
      mediaType: item.kind,
      time: nowTs,
      status: 'sent',
      ...(selfDestruct ? { expiresAt: nowTs + 24 * 60 * 60 * 1000 } : {}),
      ...(item.viewOnce ? { viewOnce: true, viewOnceOpened: false } : {}),
    };

    await push(ref(rtdb, msgPath), payload);

    const previewSummary = item.viewOnce
      ? item.kind === 'video'
        ? '1 Video'
        : '1 Photo'
      : item.caption || (item.kind === 'video' ? 'Video' : 'Photo');

    if (!isBroadcast && !isGroup) {
      const pName = appState.currentChatWithId === item.partnerId ? appState.currentChatWithName : '';
      const pPfp = appState.currentChatWithId === item.partnerId ? appState.currentChatWithPfp : '';
      await Promise.all([
        update(ref(rtdb, `user_chats/${myData.uid}/${item.partnerId}`), {
          ...(pName ? { name: pName } : {}),
          ...(pPfp ? { pfp: pPfp } : {}),
          lastMsg: previewSummary,
          time: nowTs,
          unread: false,
        }),
        update(ref(rtdb, `user_chats/${item.partnerId}/${myData.uid}`), {
          name: myData.name,
          pfp: myData.pfp,
          lastMsg: previewSummary,
          time: nowTs,
          unread: true,
        }),
      ]);
    } else if (isGroup) {
      const grpSnap = await get(ref(rtdb, `groups/${item.partnerId}`));
      if (grpSnap.exists()) {
        const grp = grpSnap.val() as GroupRecord;
        const members = Object.keys(grp.members || {});
        const isGroupAdmin = grp.owner === myData.uid || Boolean(grp.admins?.[myData.uid]);
        const updates: Record<string, unknown> = {};
        if (isGroupAdmin) {
          updates[`groups/${item.partnerId}/lastMsg`] = previewSummary;
          updates[`groups/${item.partnerId}/time`] = nowTs;
        }
        members.forEach((mUid) => {
          updates[`user_chats/${mUid}/${item.partnerId}`] = {
            name: grp.name,
            pfp: grp.pfp,
            lastMsg: previewSummary,
            time: nowTs,
            unread: mUid !== myData.uid,
          };
        });
        if (Object.keys(updates).length > 0) {
          await update(ref(rtdb), updates);
        }
      }
    }

    const list = pendingLocalMediaByChat.get(item.chatId) || [];
    const nextList = list.filter((p) => p.key !== item.key);
    if (nextList.length > 0) pendingLocalMediaByChat.set(item.chatId, nextList);
    else pendingLocalMediaByChat.delete(item.chatId);
    URL.revokeObjectURL(item.localUrl);
    rerenderIfActive();
  } catch (err) {
    item.status = 'failed';
    rerenderIfActive();
    showToast(formatFriendlyError(err, 'Media upload failed. Tap bubble to retry.'), 'error');
  }
}

export function retryPendingChatMedia(chatId: string, key: string): void {
  const list = pendingLocalMediaByChat.get(chatId);
  const item = list?.find((p) => p.key === key);
  if (!item || !requireOnline()) return;
  item.status = 'sending';
  const container = document.getElementById('messages-container');
  if (container && appState.activeChatId === chatId && appState.myData?.uid) {
    renderChatMessageEntries(container, lastLoadedChatEntries, appState.myData.uid);
  }
  void runPendingChatMediaUpload(item);
}

export function loadMessages(expectedToken = activeChatSessionToken): void {
  const activeId = appState.activeChatId;
  const myUid = appState.myData?.uid;
  const container = document.getElementById('messages-container');
  if (!activeId || !myUid || !container || !rtdb) return;

  const isGroup = activeId.startsWith('-');
  const msgPath = isGroup ? `group_messages/${activeId}` : `chats/${activeId}/messages`;
  const q = rtdbQuery(ref(rtdb, msgPath), limitToLast(activeChatMessagesLimit));
  let liveResolved = false;

  const applySnapshot = (raw: Record<string, ChatMessage>, fromLive: boolean) => {
    if (expectedToken !== activeChatSessionToken || appState.activeChatId !== activeId) return;
    if (!fromLive && liveResolved) return;
    if (fromLive) liveResolved = true;

    const now = Date.now();
    const entries = Object.entries(raw).filter(([, m]) => {
      if (!m) return false;
      if (m.expiresAt && m.expiresAt < now) return false;
      const deletedForMe = (m as unknown as { deletedFor?: Record<string, boolean> }).deletedFor?.[myUid];
      return !deletedForMe;
    });

    lastLoadedChatEntries = entries;
    writeCachedChatMessages(activeId, entries);
    renderChatMessageEntries(container, entries, myUid);

    // Update 1:1 message delivery/read receipts automatically
    if (!isGroup && activeId !== 'nexgen_broadcast' && rtdb) {
      const readOn = isReadReceiptsEnabled();
      const statusUpdates: Record<string, 'delivered' | 'seen'> = {};
      for (const [key, m] of entries) {
        if (!m || m.sender === myUid) continue;
        if (readOn && m.status !== 'seen') {
          statusUpdates[`chats/${activeId}/messages/${key}/status`] = 'seen';
        } else if (!readOn && m.status === 'sent') {
          statusUpdates[`chats/${activeId}/messages/${key}/status`] = 'delivered';
        }
      }
      if (Object.keys(statusUpdates).length > 0) {
        void update(ref(rtdb), statusUpdates).catch(() => undefined);
      }
    }
  };

  // Fire a parallel one-shot get() for fastest first paint alongside the real-time listener
  void get(q)
    .then((snap) => {
      const raw = (snap.exists() ? snap.val() : {}) as Record<string, ChatMessage>;
      applySnapshot(raw, false);
    })
    .catch(() => undefined);

  const unsub = onValue(
    q,
    (snap) => {
      const raw = (snap.exists() ? snap.val() : {}) as Record<string, ChatMessage>;
      applySnapshot(raw, true);
    },
    (err) => {
      if (expectedToken !== activeChatSessionToken || appState.activeChatId !== activeId) return;
      console.warn('[RTDB denied] loadMessages:', err);
      if (lastLoadedChatEntries.length === 0) {
        container.innerHTML = `<p class="text-center text-xs text-red-500 py-12 font-semibold">Unable to load messages.</p>`;
      }
    },
  );

  appState.listeners.register('chat:messages', unsub);
}

let chatMsgLongPressBound = false;
let suppressNextMsgClickKey: string | null = null;

function bindChatMessageLongPress(container: HTMLElement): void {
  if (chatMsgLongPressBound) return;
  chatMsgLongPressBound = true;

  let timer: ReturnType<typeof setTimeout> | null = null;
  let startX = 0;
  let startY = 0;
  let heldKey = '';

  const cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    heldKey = '';
  };

  container.addEventListener(
    'pointerdown',
    (ev) => {
      if (ev.button === 2) return;
      const target = ev.target as HTMLElement | null;
      if (target?.closest('a, button, [data-sy-voice-player], [data-reply-jump], [data-chat-media-download], [data-chat-msg-action]')) return;
      const bubble = target?.closest<HTMLElement>('[data-chat-msg-bubble]');
      if (!bubble) return;
      const key = bubble.dataset.chatMsgKey || '';
      const sender = bubble.dataset.chatMsgSender || '';
      if (!key) return;
      cancel();
      startX = ev.clientX;
      startY = ev.clientY;
      heldKey = key;
      timer = setTimeout(() => {
        timer = null;
        if (!heldKey) return;
        suppressNextMsgClickKey = heldKey;
        triggerHaptic('medium');
        openMessageReactionPanel(heldKey, sender);
        heldKey = '';
      }, 380);
    },
    { passive: true },
  );

  container.addEventListener(
    'pointermove',
    (ev) => {
      if (!timer) return;
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 10) {
        cancel();
      }
    },
    { passive: true },
  );

  container.addEventListener('pointerup', cancel, { passive: true });
  container.addEventListener('pointercancel', cancel, { passive: true });
  container.addEventListener('scroll', cancel, { passive: true });

  container.addEventListener('contextmenu', (ev) => {
    const target = ev.target as HTMLElement | null;
    if (target?.closest('[data-reply-jump], [data-chat-media-download], [data-chat-msg-action]')) return;
    const bubble = target?.closest<HTMLElement>('[data-chat-msg-bubble]');
    if (!bubble) return;
    const key = bubble.dataset.chatMsgKey || '';
    const sender = bubble.dataset.chatMsgSender || '';
    if (!key) return;
    ev.preventDefault();
    ev.stopPropagation();
    cancel();
    openMessageReactionPanel(key, sender);
  });

  container.addEventListener(
    'click',
    (ev) => {
      const target = ev.target as HTMLElement | null;
      const bubble = target?.closest<HTMLElement>('[data-chat-msg-bubble]');
      const key = bubble?.dataset.chatMsgKey || '';
      if (key && suppressNextMsgClickKey === key) {
        ev.preventDefault();
        ev.stopPropagation();
        suppressNextMsgClickKey = null;
        return;
      }
      // Guarantee tapping reply quote, download button, or inline action never bubbles to open reaction panel
      if (target?.closest('[data-reply-jump]')) {
        const replyEl = target.closest<HTMLElement>('[data-reply-jump]');
        const jumpKey = replyEl?.dataset.replyJumpKey || '';
        ev.preventDefault();
        ev.stopPropagation();
        cancel();
        if (jumpKey) scrollToChatMessage(jumpKey);
      }
    },
    true,
  );
}

export function loadOlderChatMessages(): void {
  activeChatMessagesLimit += 35;
  loadMessages(activeChatSessionToken);
}

export function toggleInChatSearch(force?: boolean): void {
  document.getElementById('chat-dropdown-menu')?.classList.add('hidden');
  const bar = document.getElementById('chat-room-search-bar');
  const input = document.getElementById('chat-room-search-input') as HTMLInputElement | null;
  if (!bar) return;
  const show = typeof force === 'boolean' ? force : bar.classList.contains('hidden');
  bar.classList.toggle('hidden', !show);
  if (show) {
    input?.focus();
  } else if (input) {
    input.value = '';
    filterActiveChatMessages();
  }
}

export function filterActiveChatMessages(): void {
  const q = (document.getElementById('chat-room-search-input') as HTMLInputElement | null)?.value.trim().toLowerCase() ?? '';
  document.querySelectorAll<HTMLElement>('#messages-container [id^="chat-msg-"]').forEach((el) => {
    const text = (el.textContent || '').toLowerCase();
    el.classList.toggle('hidden', Boolean(q && !text.includes(q)));
  });
}

export function openSingleChatClearSheet(): void {
  document.getElementById('chat-dropdown-menu')?.classList.add('hidden');
  if (!appState.activeChatId) return;
  const titleEl = document.getElementById('single-chat-clear-title');
  if (titleEl) {
    titleEl.textContent = appState.currentChatWithName
      ? `Clear Chat • ${appState.currentChatWithName}`
      : 'Clear Chat';
  }
  openBottomSheet('sheet-single-chat-clear');
}

export async function executeSingleChatClear(mode: 'messages' | 'conversation'): Promise<void> {
  closeBottomSheet('sheet-single-chat-clear');
  const activeId = appState.activeChatId;
  const partnerId = appState.currentChatWithId;
  const myUid = appState.myData?.uid;
  if (!activeId || !partnerId || !myUid) return;

  const isDelete = mode === 'conversation';
  const confirmed = await openConfirmSheet({
    title: isDelete ? 'Delete Chat from List?' : 'Clear Messages Only?',
    message: isDelete
      ? 'Clears your messages and removes this chat from your Chats tab.'
      : 'Removes all visible messages for your account while keeping the chat open.',
    confirmLabel: isDelete ? 'Delete Chat' : 'Clear Messages',
    danger: true,
  });
  if (!confirmed || !requireOnline()) return;

  await runLockedAction(`chat:clear-single:${activeId}`, async () => {
    const isGroup = partnerId.startsWith('-');
    const isBroadcast = partnerId === 'nexgen_broadcast';
    const msgPath = isBroadcast
      ? 'chats/nexgen_broadcast/messages'
      : isGroup
        ? `group_messages/${partnerId}`
        : `chats/${activeId}/messages`;

    if (rtdb) {
      try {
        if (!isBroadcast) {
          const snap = await get(ref(rtdb, msgPath));
          if (snap.exists()) {
            const updates: Record<string, boolean> = {};
            Object.keys(snap.val() || {}).forEach((msgKey) => {
              updates[`${msgPath}/${msgKey}/deletedFor/${myUid}`] = true;
            });
            if (Object.keys(updates).length > 0) {
              await update(ref(rtdb), updates);
            }
          }
        }

        if (isDelete && !isBroadcast) {
          await remove(ref(rtdb, `user_chats/${myUid}/${partnerId}`));
        } else if (!isBroadcast) {
          await update(ref(rtdb, `user_chats/${myUid}/${partnerId}`), {
            lastMsg: 'Chat cleared',
            unread: false,
          });
        }
      } catch (err) {
        console.warn('[RTDB denied] executeSingleChatClear:', err);
        showToast('Unable to update this chat right now.', 'error');
        return;
      }
    }

    lastLoadedChatEntries = [];
    removeCachedChatMessages(activeId);
    const container = document.getElementById('messages-container');
    if (container) {
      container.innerHTML = `<p class="text-center text-xs text-[var(--sy-text-muted)] py-12 font-semibold">No messages yet. Say hello!</p>`;
    }
    showToast(isDelete ? 'Chat deleted from list' : 'Messages cleared for you', 'info');
    if (isDelete) {
      closeChat();
    }
  });
}

let myTypingTimeout: ReturnType<typeof setTimeout> | null = null;
let lastTypingState = false;
let lastPartnerStatusText = '';

function setPartnerTypingUi(isTyping: boolean): void {
  const indicator = document.getElementById('chat-typing-indicator');
  const statusEl = document.getElementById('chat-status');
  if (indicator) {
    indicator.classList.toggle('hidden', !isTyping);
  }
  if (statusEl) {
    if (isTyping) {
      if (statusEl.textContent && statusEl.textContent !== 'typing...') {
        lastPartnerStatusText = statusEl.textContent;
      }
      statusEl.textContent = 'typing...';
      statusEl.classList.add('text-blue-500');
    } else {
      statusEl.classList.remove('text-blue-500');
      if (statusEl.textContent === 'typing...' && lastPartnerStatusText) {
        statusEl.textContent = lastPartnerStatusText;
      }
    }
  }
}

function clearMyTypingStatus(): void {
  if (myTypingTimeout) {
    clearTimeout(myTypingTimeout);
    myTypingTimeout = null;
  }
  if (!lastTypingState) return;
  lastTypingState = false;
  const activeId = appState.activeChatId;
  const partnerId = appState.currentChatWithId;
  const myUid = appState.myData?.uid;
  if (!activeId || !partnerId || !myUid || !rtdb) return;
  if (partnerId.startsWith('-') || partnerId === 'nexgen_broadcast') return;
  void set(ref(rtdb, `chats/${activeId}/typing/${myUid}`), null).catch(() => undefined);
}

function emitMyTypingActivity(): void {
  const activeId = appState.activeChatId;
  const partnerId = appState.currentChatWithId;
  const myUid = appState.myData?.uid;
  if (!activeId || !partnerId || !myUid || !rtdb) return;
  if (partnerId.startsWith('-') || partnerId === 'nexgen_broadcast') return;
  const input = document.getElementById('msg-input') as HTMLTextAreaElement | null;
  const hasContent = Boolean(input?.value.trim());
  if (!hasContent) {
    clearMyTypingStatus();
    return;
  }
  if (!lastTypingState) {
    lastTypingState = true;
    void set(ref(rtdb, `chats/${activeId}/typing/${myUid}`), true).catch(() => undefined);
  }
  if (myTypingTimeout) clearTimeout(myTypingTimeout);
  myTypingTimeout = setTimeout(() => {
    clearMyTypingStatus();
  }, 2400);
}

function formatCallLogDuration(sec?: number): string {
  const safe = Math.max(0, Math.floor(sec || 0));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function renderMessageBubble(
  key: string,
  msg: ChatMessage,
  myUid: string,
  pendingMeta?: PendingChatMediaItem,
): string {
  const isMe = msg.sender === myUid;
  const bubbleClass = isMe ? 'chat-bubble-me sy-chat-bubble-out' : 'chat-bubble-them sy-chat-bubble-in';
  const alignClass = isMe ? 'items-end' : 'items-start';
  const safeUrl = pendingMeta?.localUrl || sanitizeUrl(msg.mediaUrl);
  const timeStr = new Date(msg.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const statusIcon = renderMessageStatusIndicator(isMe, pendingMeta ? pendingMeta.status : msg.status);

  // Structured Call Log card (Missed call / Ended call duration + Call Back button)
  if (msg.type === 'call_log' && !msg.isDeleted) {
    const mode = msg.callMode === 'video' ? 'video' : 'audio';
    const isMissed = msg.callStatus === 'missed' || msg.callStatus === 'declined';
    const targetPartner = appState.currentChatWithId || (isMe ? '' : msg.sender);
    const title = isMissed
      ? `Missed ${mode} call`
      : `${mode === 'video' ? 'Video' : 'Audio'} call • ${formatCallLogDuration(msg.callDurationSec)}`;
    const iconCls = mode === 'video' ? 'fa-video' : 'fa-phone-alt';
    const iconTone = isMissed ? 'bg-rose-500/15 text-rose-500' : 'bg-blue-500/15 text-blue-500';
    return `
      <div id="chat-msg-${escapeHtml(key)}" class="flex flex-col ${alignClass} sy-msg-enter">
        <div class="max-w-[82%] min-w-[210px] px-3.5 py-2.5 rounded-2xl bg-[var(--sy-surface)] border border-[var(--sy-border)] text-[var(--sy-text)] shadow-xs flex items-center gap-3">
          <span class="w-9 h-9 rounded-full ${iconTone} flex items-center justify-center shrink-0">
            <i class="fas ${iconCls} text-xs"></i>
          </span>
          <div class="min-w-0 flex-1">
            <p class="text-[12.5px] font-extrabold leading-tight truncate">${escapeHtml(title)}</p>
            <p class="text-[10px] text-[var(--sy-text-muted)] font-semibold mt-0.5">${escapeHtml(timeStr)}</p>
          </div>
          ${
            targetPartner && !targetPartner.startsWith('-') && targetPartner !== 'nexgen_broadcast'
              ? `<button type="button" onclick="event.stopPropagation(); callBackUser('${escapeHtml(targetPartner)}', '${mode}')" class="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[10.5px] font-extrabold shrink-0 active:scale-95 transition">Call Back</button>`
              : ''
          }
        </div>
      </div>`;
  }

  const replyHtml = msg.replyTo
    ? `
      <div
        data-reply-jump="1"
        data-reply-jump-key="${escapeHtml(msg.replyTo.key)}"
        role="button"
        tabindex="0"
        onclick="event.stopPropagation(); scrollToChatMessage('${escapeHtml(msg.replyTo.key)}')"
        ondblclick="event.stopPropagation()"
        onpointerdown="event.stopPropagation()"
        class="mb-1.5 px-2.5 py-1.5 rounded-xl bg-black/25 hover:bg-black/35 border-l-2 border-blue-400 text-[10px] cursor-pointer transition select-none"
      >
        <p class="font-black truncate">${escapeHtml(msg.replyTo.senderName)}</p>
        <p class="opacity-85 truncate">${escapeHtml(msg.replyTo.text || (msg.replyTo.mediaType ? `[${msg.replyTo.mediaType}]` : 'Message'))}</p>
      </div>`
    : '';

  const forwardedHtml = msg.forwarded
    ? `<p class="text-[9px] uppercase tracking-wider opacity-75 font-bold mb-0.5"><i class="fas fa-share mr-1"></i>Forwarded</p>`
    : '';

  // Rich Telegram-style attachments (sticker, gif, file, location, article, contact)
  const formatFileBytes = (bytes?: number | null): string => {
    if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };
  const getExtBadgeBg = (ext: string): string => {
    const e = ext.toLowerCase();
    if (['mp4', 'mov', 'webm', 'mkv'].includes(e)) return 'bg-emerald-500';
    if (e === 'pdf') return 'bg-red-500';
    if (['apk', 'zip', 'rar'].includes(e)) return 'bg-blue-500';
    if (['mp3', 'wav', 'm4a'].includes(e)) return 'bg-violet-500';
    return 'bg-amber-500';
  };

  let richCardHtml = '';
  let hideDefaultText = false;
  let isBorderlessSticker = false;

  if (!msg.isDeleted) {
    if (msg.mediaType === 'sticker' && msg.stickerEmoji) {
      isBorderlessSticker = true;
      hideDefaultText = true;
      richCardHtml = `<div class="text-[68px] leading-none py-1 select-none drop-shadow-md">${escapeHtml(msg.stickerEmoji)}</div>`;
    } else if (msg.mediaType === 'gif') {
      hideDefaultText = true;
      richCardHtml = `
        <div class="w-[180px] h-[112px] rounded-xl bg-gradient-to-br from-fuchsia-600 via-violet-600 to-blue-600 flex flex-col items-center justify-center gap-1.5 text-white shadow-inner mb-1">
          <span class="text-4xl leading-none sy-gif-bounce">${escapeHtml(msg.stickerEmoji || '✨')}</span>
          <span class="text-[11px] font-black tracking-wide uppercase">${escapeHtml(msg.gifLabel || msg.text || 'GIF')}</span>
        </div>`;
    } else if (msg.mediaType === 'file') {
      hideDefaultText = true;
      const ext = (msg.fileExt || (msg.fileName || '').split('.').pop() || 'file').slice(0, 6).toLowerCase();
      const name = msg.fileName || msg.text || 'Document';
      const sizeStr = formatFileBytes(msg.fileSize);
      if (safeUrl) {
        richCardHtml = `
          <button type="button" onclick="event.stopPropagation(); downloadChatMedia('${escapeHtml(safeUrl)}','${escapeHtml(name)}','${escapeHtml(ext)}')" class="w-full text-left flex items-center gap-3 min-w-[205px] max-w-[250px] py-1 active:opacity-80 transition">
            <span class="w-11 h-11 rounded-xl ${getExtBadgeBg(ext)} text-white text-[10.5px] font-black uppercase flex items-center justify-center shrink-0 shadow-sm">${escapeHtml(ext)}</span>
            <div class="min-w-0 flex-1">
              <p class="text-[13px] font-bold truncate">${escapeHtml(name)}</p>
              <p class="text-[10.5px] opacity-75 uppercase">${escapeHtml(ext)}${sizeStr ? ` • ${escapeHtml(sizeStr)}` : ''}</p>
            </div>
            <span class="w-8 h-8 rounded-full bg-black/20 flex items-center justify-center shrink-0" title="Download">
              <i class="fas fa-download text-xs opacity-90"></i>
            </span>
          </button>`;
      } else {
        richCardHtml = `
          <div class="flex items-center gap-3 min-w-[205px] max-w-[250px] py-1">
            <span class="w-11 h-11 rounded-xl ${getExtBadgeBg(ext)} text-white text-[10.5px] font-black uppercase flex items-center justify-center shrink-0 shadow-sm">${escapeHtml(ext)}</span>
            <div class="min-w-0 flex-1">
              <p class="text-[13px] font-bold truncate">${escapeHtml(name)}</p>
              <p class="text-[10.5px] opacity-75 uppercase">${escapeHtml(ext)}${sizeStr ? ` • ${escapeHtml(sizeStr)}` : ''}</p>
            </div>
          </div>`;
      }
    } else if (msg.mediaType === 'location' && typeof msg.locationLat === 'number' && typeof msg.locationLng === 'number') {
      hideDefaultText = true;
      const lat = msg.locationLat.toFixed(5);
      const lng = msg.locationLng.toFixed(5);
      const label = msg.locationLabel || msg.text || 'Location';
      const mapsUrl = `https://www.google.com/maps?q=${encodeURIComponent(`${lat},${lng}`)}`;
      richCardHtml = `
        <a href="${mapsUrl}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" class="block min-w-[205px] max-w-[245px] rounded-xl overflow-hidden bg-black/20 border border-white/10">
          <div class="h-20 bg-gradient-to-br from-emerald-800/70 via-teal-900/70 to-slate-900 flex items-center justify-center relative">
            <span class="w-9 h-9 rounded-full bg-rose-500 text-white flex items-center justify-center shadow-lg"><i class="fas fa-map-marker-alt text-sm"></i></span>
          </div>
          <div class="px-3 py-2">
            <p class="text-[12.5px] font-extrabold truncate">${escapeHtml(label)}</p>
            <p class="text-[10px] opacity-75 tabular-nums">${escapeHtml(lat)}, ${escapeHtml(lng)} • Open Maps</p>
          </div>
        </a>`;
    } else if (msg.mediaType === 'article') {
      hideDefaultText = true;
      const artTitle = msg.articleTitle || msg.text || 'Article';
      const artBody = msg.articleBody || '';
      richCardHtml = `
        <div class="min-w-[215px] max-w-[265px] space-y-1.5 py-0.5">
          <div class="flex items-center gap-1.5 text-[9.5px] uppercase tracking-wider font-extrabold opacity-70">
            <i class="far fa-newspaper"></i><span>Article</span>
          </div>
          <h4 class="font-serif text-[16px] font-bold leading-snug break-words">${escapeHtml(artTitle)}</h4>
          ${artBody ? `<div class="h-[1px] bg-current opacity-15"></div><p class="text-[12.5px] leading-relaxed break-words whitespace-pre-wrap opacity-95">${linkifyText(artBody, { linkClass: isMe ? 'underline text-blue-100 break-all' : 'underline text-blue-400 break-all' })}</p>` : ''}
        </div>`;
    } else if (msg.mediaType === 'contact' && msg.contactUid) {
      hideDefaultText = true;
      const cName = msg.contactName || msg.text || 'Contact';
      const cAvatar = sanitizeUrl(msg.contactPfp, buildAvatarFallback(cName));
      richCardHtml = `
        <div class="flex items-center gap-3 min-w-[205px] max-w-[245px] py-0.5">
          <img src="${escapeHtml(cAvatar)}" alt="" class="w-10 h-10 rounded-full object-cover shrink-0 border border-white/15">
          <div class="min-w-0 flex-1">
            <p class="text-[13px] font-bold truncate">${escapeHtml(cName)}</p>
            <p class="text-[10px] opacity-75">Syphra Contact</p>
          </div>
          <button type="button" onclick="event.stopPropagation(); viewUserProfile('${escapeHtml(msg.contactUid)}')" class="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[10.5px] font-bold shrink-0 transition">View</button>
        </div>`;
    }
  }

  let mediaHtml = '';
  if (!msg.isDeleted && safeUrl && !richCardHtml) {
    if (msg.viewOnce && (msg.mediaType === 'image' || msg.mediaType === 'video')) {
      const isOpened = Boolean(msg.viewOnceOpened || (myUid && msg.viewOnceOpenedBy?.[myUid]));
      const typeLabel = msg.mediaType === 'video' ? '1 Video' : '1 Photo';
      if (isOpened) {
        mediaHtml = `
          <div onclick="event.stopPropagation()" class="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-black/15 opacity-75 min-w-[168px] mb-1 select-none">
            <span class="w-7 h-7 rounded-full border border-current/40 flex items-center justify-center text-[11px] shrink-0"><i class="far fa-eye-slash"></i></span>
            <div class="min-w-0">
              <p class="text-[12.5px] font-bold leading-tight italic">Opened</p>
              <p class="text-[10px] opacity-75 leading-tight">${escapeHtml(typeLabel)}</p>
            </div>
          </div>`;
      } else if (isMe) {
        mediaHtml = `
          <div onclick="event.stopPropagation()" class="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-black/15 min-w-[168px] mb-1 select-none">
            <span class="w-7 h-7 rounded-full border-2 border-dashed border-current/60 flex items-center justify-center text-[11px] font-black shrink-0">1</span>
            <div class="min-w-0">
              <p class="text-[12.5px] font-bold leading-tight">${escapeHtml(typeLabel)}</p>
              <p class="text-[10px] opacity-80 leading-tight">View once</p>
            </div>
          </div>`;
      } else {
        mediaHtml = `
          <button type="button" onclick="event.stopPropagation(); openViewOnceChatMedia('${escapeHtml(key)}','${msg.mediaType}','${escapeHtml(safeUrl)}')" class="w-full text-left flex items-center gap-2.5 px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 min-w-[180px] mb-1 active:scale-[0.98] transition">
            <span class="w-7 h-7 rounded-full bg-emerald-500 text-white flex items-center justify-center text-[12px] font-black shrink-0 shadow-sm">1</span>
            <div class="min-w-0 flex-1">
              <p class="text-[12.5px] font-extrabold leading-tight">${escapeHtml(typeLabel)}</p>
              <p class="text-[10px] opacity-85 leading-tight">Tap to view once</p>
            </div>
            <i class="fas ${msg.mediaType === 'video' ? 'fa-video' : 'fa-image'} text-xs opacity-80 shrink-0"></i>
          </button>`;
      }
    } else if (msg.mediaType === 'image') {
      mediaHtml = `
        <div class="relative block max-w-[248px] overflow-hidden rounded-2xl shadow-md">
          <img src="${escapeHtml(safeUrl)}" alt="" loading="lazy" onclick="event.stopPropagation(); openChatMediaFullview('image','${escapeHtml(safeUrl)}')" ondblclick="event.stopPropagation()" class="rounded-2xl w-full max-w-[248px] max-h-[290px] object-cover block cursor-pointer">
        </div>`;
    } else if (msg.mediaType === 'video') {
      mediaHtml = `
        <div onclick="event.stopPropagation(); openChatMediaFullview('video','${escapeHtml(safeUrl)}')" ondblclick="event.stopPropagation()" class="relative rounded-2xl max-w-[248px] max-h-[290px] overflow-hidden bg-zinc-900/50 shadow-md cursor-pointer">
          <video src="${escapeHtml(safeUrl)}" preload="metadata" muted playsinline class="rounded-2xl w-full max-w-[248px] max-h-[290px] object-cover block pointer-events-none"></video>
          <span class="absolute inset-0 flex items-center justify-center bg-black/25 text-white">
            <span class="w-11 h-11 rounded-full bg-black/65 border border-white/25 flex items-center justify-center text-sm shadow-lg"><i class="fas fa-play pl-0.5"></i></span>
          </span>
        </div>`;
    } else if (msg.mediaType === 'audio') {
      mediaHtml = `
        <div
          data-sy-voice-player="1"
          data-voice-src="${escapeHtml(safeUrl)}"
          onclick="event.stopPropagation()"
          ondblclick="event.stopPropagation()"
          class="flex items-center gap-2.5 py-1 min-w-[196px] max-w-[236px] select-none"
        >
          <button
            type="button"
            data-sy-voice-toggle
            aria-label="Play voice note"
            class="w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition active:scale-90 ${isMe ? 'bg-white/20 text-white hover:bg-white/30' : 'bg-blue-600/15 text-blue-500 hover:bg-blue-600/25'}"
          >
            <i class="fas fa-play text-[11px] pl-0.5"></i>
          </button>
          <div class="flex-1 min-w-0 space-y-1.5">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-1 h-4" data-sy-voice-bars>
                <span class="waveform-bar ${isMe ? 'sy-voice-bar-me' : 'sy-voice-bar-them'}"></span>
                <span class="waveform-bar ${isMe ? 'sy-voice-bar-me' : 'sy-voice-bar-them'}"></span>
                <span class="waveform-bar ${isMe ? 'sy-voice-bar-me' : 'sy-voice-bar-them'}"></span>
                <span class="waveform-bar ${isMe ? 'sy-voice-bar-me' : 'sy-voice-bar-them'}"></span>
                <span class="waveform-bar ${isMe ? 'sy-voice-bar-me' : 'sy-voice-bar-them'}"></span>
                <span class="waveform-bar ${isMe ? 'sy-voice-bar-me' : 'sy-voice-bar-them'}"></span>
              </div>
              <span data-sy-voice-time class="text-[10px] font-bold tabular-nums opacity-85">0:00</span>
            </div>
            <div
              data-sy-voice-track
              role="slider"
              aria-label="Seek voice note"
              class="relative h-1.5 rounded-full overflow-hidden cursor-pointer ${isMe ? 'bg-white/25' : 'bg-slate-400/30'}"
            >
              <div data-sy-voice-fill class="h-full rounded-full transition-[width] duration-100 ${isMe ? 'bg-white' : 'bg-blue-600'}" style="width: 0%"></div>
            </div>
          </div>
          <audio data-sy-voice-audio preload="metadata" src="${escapeHtml(safeUrl)}" class="hidden"></audio>
        </div>`;
    }
  }

  const rawTrimmedText = (msg.text || '').trim();
  const isDefaultMediaPlaceholder =
    (msg.mediaType === 'audio' && rawTrimmedText === 'Voice note') ||
    ((msg.mediaType === 'image' || msg.mediaType === 'video') &&
      /^(photo|video|image|media|1\s*photo|1\s*video)$/i.test(rawTrimmedText));
  const cleanText = hideDefaultText || isDefaultMediaPlaceholder ? '' : msg.text;
  const linkClass = isMe
    ? 'underline underline-offset-2 text-blue-100 hover:text-white break-all'
    : 'text-blue-500 underline underline-offset-2 hover:text-blue-400 break-all';
  const textHtml = msg.isDeleted
    ? `<p class="text-xs italic opacity-75">Message unsent</p>`
    : cleanText
      ? `<p class="text-[13px] leading-snug break-words whitespace-pre-wrap">${linkifyText(cleanText, { linkClass })}</p>`
      : '';

  const reactionsObj = msg.reactions || {};
  const reactionValues = Object.values(reactionsObj);
  const reactionsBadge =
    reactionValues.length > 0
      ? `<button type="button" data-chat-msg-action="1" onclick="event.stopPropagation(); openReactionDetailsModal('${escapeHtml(key)}')" onpointerdown="event.stopPropagation()" class="mt-0.5 px-2 py-0.5 rounded-full bg-[var(--sy-surface)] border border-[var(--sy-border)] text-[10px] font-bold shadow-sm">${escapeHtml(Array.from(new Set(reactionValues)).slice(0, 3).join(' '))} ${reactionValues.length}</button>`
      : '';

  const isCleanMedia =
    !msg.isDeleted &&
    Boolean(safeUrl) &&
    !richCardHtml &&
    !msg.viewOnce &&
    (msg.mediaType === 'image' || msg.mediaType === 'video');

  if (isCleanMedia) {
    const captionBlock = cleanText
      ? `<div class="mt-1 px-3 py-1.5 rounded-xl bg-black/55 text-white text-[12.5px] leading-snug break-words whitespace-pre-wrap max-w-[248px]">${linkifyText(cleanText, { linkClass: 'underline underline-offset-2 text-blue-200 hover:text-white break-all' })}<span class="float-right ml-2 mt-1 text-[9.5px] leading-none font-semibold text-white/85 tabular-nums inline-flex items-center">${escapeHtml(timeStr)}${statusIcon}</span></div>`
      : '';
    const replyBlock = replyHtml
      ? `<div class="max-w-[248px] text-white">${replyHtml}</div>`
      : '';
    const forwardedBlock = forwardedHtml
      ? `<div class="text-white/90 px-1">${forwardedHtml}</div>`
      : '';
    const sendingOverlay = pendingMeta
      ? pendingMeta.status === 'failed'
        ? `<button type="button" onclick="event.stopPropagation(); retryPendingChatMedia('${escapeHtml(pendingMeta.chatId)}','${escapeHtml(pendingMeta.key)}')" class="sy-media-sending-overlay text-white">
             <span class="w-10 h-10 rounded-full bg-rose-600/90 border border-white/25 flex items-center justify-center text-sm shadow-lg"><i class="fas fa-rotate-right"></i></span>
             <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/60">Tap to retry</span>
           </button>`
        : `<div class="sy-media-sending-overlay pointer-events-none">
             <div class="sy-media-sending-ring">
               <span class="sy-media-sending-arc"></span>
             </div>
           </div>`
      : '';
    const overlayTimeBadge = !cleanText
      ? `<span class="absolute bottom-2 right-2 z-10 pointer-events-none text-[10px] leading-none font-semibold text-white/95 bg-black/55 px-1.5 py-0.5 rounded-full tabular-nums inline-flex items-center shadow-sm">${escapeHtml(timeStr)}${statusIcon}</span>`
      : '';
    return `
      <div id="chat-msg-${escapeHtml(key)}" data-bubble-theme-row="1" class="flex flex-col ${alignClass} group sy-msg-enter shrink-0">
        <div
          data-chat-msg-bubble
          data-chat-media-bubble="1"
          data-chat-msg-key="${escapeHtml(key)}"
          data-chat-msg-sender="${escapeHtml(msg.sender)}"
          ${pendingMeta ? '' : `onclick="openMessageReactionPanel('${escapeHtml(key)}', '${escapeHtml(msg.sender)}')" ondblclick="quickHeartMessage('${escapeHtml(key)}')"`}
          class="relative max-w-[248px] flex flex-col ${isMe ? 'items-end' : 'items-start'} cursor-pointer isolate"
        >
          ${forwardedBlock}
          ${replyBlock}
          <div class="relative rounded-2xl overflow-hidden max-w-[248px]">
            ${mediaHtml}
            ${sendingOverlay}
            ${overlayTimeBadge}
          </div>
          ${captionBlock}
        </div>
        ${reactionsBadge}
      </div>`;
  }

  const activeBubbleTheme = getSavedChatBubbleThemeId();
  const mascotSide: 'out' | 'in' = isMe ? 'out' : 'in';
  const mascotSvg = isBorderlessSticker ? '' : getBubbleThemeCornerSvg(activeBubbleTheme, mascotSide);
  const bubbleShellClass = isBorderlessSticker
    ? 'relative max-w-[78%] px-1 py-0.5 cursor-pointer transition active:scale-[0.97] flex flex-col items-end isolate'
    : `relative max-w-[78%] px-3.5 py-2.5 ${bubbleClass} shadow-sm cursor-pointer transition active:scale-[0.99] isolate`;

  return `
    <div id="chat-msg-${escapeHtml(key)}" data-bubble-theme-row="1" class="flex flex-col ${alignClass} group sy-msg-enter shrink-0">
      <div
        data-chat-msg-bubble
        data-chat-msg-key="${escapeHtml(key)}"
        data-chat-msg-sender="${escapeHtml(msg.sender)}"
        onclick="openMessageReactionPanel('${escapeHtml(key)}', '${escapeHtml(msg.sender)}')"
        ondblclick="quickHeartMessage('${escapeHtml(key)}')"
        class="${bubbleShellClass}"
      >
        ${isBorderlessSticker ? '' : `<span data-chat-bubble-mascot-slot="${mascotSide}" class="pointer-events-none">${mascotSvg}</span>`}
        ${forwardedHtml}
        ${replyHtml}
        ${richCardHtml}
        ${mediaHtml}
        ${textHtml}
        <p class="text-[9.5px] leading-none clear-both flex items-center justify-end ${isBorderlessSticker ? 'text-white/90 bg-black/45 px-1.5 py-0.5 rounded-full mt-1 self-end' : 'opacity-75 mt-1.5 text-right'}"><span>${escapeHtml(timeStr)}</span>${statusIcon}</p>
      </div>
      ${reactionsBadge}
    </div>`;
}

export function bindChatVoicePlayers(container: HTMLElement): void {
  container.querySelectorAll<HTMLElement>('[data-sy-voice-player]').forEach((playerEl) => {
    const audio = playerEl.querySelector<HTMLAudioElement>('[data-sy-voice-audio]');
    const toggleBtn = playerEl.querySelector<HTMLButtonElement>('[data-sy-voice-toggle]');
    const timeEl = playerEl.querySelector<HTMLElement>('[data-sy-voice-time]');
    const trackEl = playerEl.querySelector<HTMLElement>('[data-sy-voice-track]');
    const fillEl = playerEl.querySelector<HTMLElement>('[data-sy-voice-fill]');
    const bars = playerEl.querySelectorAll<HTMLElement>('.waveform-bar');
    if (!audio || !toggleBtn) return;

    const setPlayingVisual = (playing: boolean) => {
      bars.forEach((b) => b.classList.toggle('active', playing));
      toggleBtn.innerHTML = playing
        ? '<i class="fas fa-pause text-[11px]"></i>'
        : '<i class="fas fa-play text-[11px] pl-0.5"></i>';
    };

    audio.addEventListener('loadedmetadata', () => {
      if (timeEl && audio.paused) {
        timeEl.textContent = formatVoiceDuration(audio.duration);
      }
    });

    audio.addEventListener('timeupdate', () => {
      const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      const pct = duration > 0 ? Math.min(100, Math.max(0, (audio.currentTime / duration) * 100)) : 0;
      if (fillEl) fillEl.style.width = `${pct}%`;
      if (timeEl) timeEl.textContent = formatVoiceDuration(audio.currentTime);
    });

    audio.addEventListener('play', () => {
      if (activeVoiceAudioEl && activeVoiceAudioEl !== audio) {
        activeVoiceAudioEl.pause();
      }
      activeVoiceAudioEl = audio;
      setPlayingVisual(true);
    });

    audio.addEventListener('pause', () => {
      setPlayingVisual(false);
      if (activeVoiceAudioEl === audio) {
        activeVoiceAudioEl = null;
      }
    });

    audio.addEventListener('ended', () => {
      setPlayingVisual(false);
      if (activeVoiceAudioEl === audio) {
        activeVoiceAudioEl = null;
      }
      if (fillEl) fillEl.style.width = '0%';
      if (timeEl) timeEl.textContent = formatVoiceDuration(audio.duration);
    });

    toggleBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (audio.paused) {
        void audio.play().catch(() => undefined);
      } else {
        audio.pause();
      }
    });

    trackEl?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
      const rect = trackEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width));
      audio.currentTime = ratio * audio.duration;
    });
  });
}

export function scrollToChatMessage(msgKey: string): void {
  const el = document.getElementById(`chat-msg-${msgKey}`);
  if (!el) {
    showToast('Original message is older or unavailable.', 'info');
    return;
  }
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('sy-reply-jump-flash');
  void el.offsetWidth;
  el.classList.add('sy-reply-jump-flash');
  setTimeout(() => el.classList.remove('sy-reply-jump-flash'), 1600);
}

export async function quickHeartMessage(msgKey: string): Promise<void> {
  if (!requireOnline()) return;
  const activeId = appState.activeChatId;
  const myUid = appState.myData?.uid;
  if (!activeId || !myUid || !rtdb) return;
  const isGroup = activeId.startsWith('-');
  const basePath = isGroup ? `group_messages/${activeId}` : `chats/${activeId}/messages`;
  try {
    const rxRef = ref(rtdb, `${basePath}/${msgKey}/reactions/${myUid}`);
    const existing = await get(rxRef);
    if (existing.exists() && existing.val() === '❤️') {
      await remove(rxRef);
    } else {
      await set(rxRef, '❤️');
    }
  } catch (err) {
    console.warn('[RTDB denied] quickHeartMessage:', err);
    showToast('Unable to react to this message right now.', 'error');
  }
}

export function openMessageReactionPanel(msgKey: string, senderUid: string): void {
  appState.selectedMsgKey = msgKey;
  appState.selectedMsgSender = senderUid;
  const delAllBtn = document.getElementById('btn-msg-delete-everyone');
  delAllBtn?.classList.toggle('hidden', senderUid !== appState.myData?.uid);
  openBottomSheet('sheet-msg-actions');
}

export async function submitMessageReaction(emoji: string): Promise<void> {
  if (!requireOnline()) return;
  const activeId = appState.activeChatId;
  const myUid = appState.myData?.uid;
  const msgKey = appState.selectedMsgKey;
  if (!activeId || !myUid || !msgKey || !rtdb) return;

  const isGroup = activeId.startsWith('-');
  const basePath = isGroup ? `group_messages/${activeId}` : `chats/${activeId}/messages`;
  try {
    const rxRef = ref(rtdb, `${basePath}/${msgKey}/reactions/${myUid}`);
    const existing = await get(rxRef);
    if (existing.exists() && existing.val() === emoji) {
      await remove(rxRef);
    } else {
      await set(rxRef, emoji);
    }
    closeBottomSheet('sheet-msg-actions');
  } catch (err) {
    console.warn('[RTDB denied] submitMessageReaction:', err);
    showToast('Unable to react to this message right now.', 'error');
  }
}

export async function replyToSelectedMessage(): Promise<void> {
  const msgKey = appState.selectedMsgKey;
  const found = lastLoadedChatEntries.find(([k]) => k === msgKey);
  if (!found) return;
  const [key, msg] = found;
  const senderProfile = await getCachedUserProfile(msg.sender);
  const preview: MessageReplyPreview = {
    key,
    senderUid: msg.sender,
    senderName: senderProfile?.name || '',
    text: msg.text || '',
    mediaType: msg.mediaType || undefined,
  };
  appState.replyingToMessage = preview;
  const bar = document.getElementById('chat-reply-preview');
  const senderEl = document.getElementById('chat-reply-sender');
  const textEl = document.getElementById('chat-reply-text');
  if (senderEl) senderEl.textContent = preview.senderName ? `Replying to ${preview.senderName}` : 'Replying';
  if (textEl) textEl.textContent = preview.text || (preview.mediaType ? `[${preview.mediaType}]` : 'Message');
  bar?.classList.remove('hidden');
  closeBottomSheet('sheet-msg-actions');
  (document.getElementById('msg-input') as HTMLTextAreaElement | null)?.focus();
}

export function clearReplyPreview(): void {
  appState.replyingToMessage = null;
  document.getElementById('chat-reply-preview')?.classList.add('hidden');
}

export async function openForwardMessageSheet(): Promise<void> {
  closeBottomSheet('sheet-msg-actions');
  const msgKey = appState.selectedMsgKey;
  const found = lastLoadedChatEntries.find(([k]) => k === msgKey);
  const listEl = document.getElementById('forward-chats-list');
  const myUid = appState.myData?.uid;
  if (!found || !listEl || !myUid) return;

  const token = ++forwardModalToken;
  const [, originalMsg] = found;
  listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">Loading recent chats...</p>`;
  openBottomSheet('sheet-forward-msg');

  const entries = await fetchResolvedShareChats(myUid);
  if (token !== forwardModalToken) return;
  if (entries.length === 0) {
    listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">No chats available.</p>`;
    return;
  }

  listEl.innerHTML = entries
    .map(
      (chat) => `
        <div class="p-2.5 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)] flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <img src="${escapeHtml(chat.pfp)}" alt="" class="w-8 h-8 rounded-full object-cover">
            <span class="text-xs font-bold truncate">${escapeHtml(chat.name)}</span>
          </div>
          <button type="button" data-fwd-id="${escapeHtml(chat.id)}" data-fwd-name="${escapeHtml(chat.name)}" data-fwd-pfp="${escapeHtml(chat.pfp)}" class="px-3 py-1 rounded-xl bg-blue-600 text-white text-[11px] font-bold">Send</button>
        </div>`,
    )
    .join('');

  listEl.querySelectorAll<HTMLButtonElement>('[data-fwd-id]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const targetId = btn.dataset.fwdId;
      const targetName = btn.dataset.fwdName || '';
      const targetPfp = btn.dataset.fwdPfp || '';
      if (!targetId || !appState.myData) return;

      await runLockedAction(`chat:fwd:${targetId}`, async () => {
        try {
          const isGroup = targetId.startsWith('-');
          const path = isGroup ? `group_messages/${targetId}` : `chats/${getSortedChatRoomId(myUid, targetId)}/messages`;
          await push(ref(rtdb, path), {
            sender: myUid,
            text: originalMsg.text || '',
            mediaUrl: originalMsg.mediaUrl || null,
            mediaType: originalMsg.mediaType || null,
            time: Date.now(),
            status: 'sent',
            forwarded: true,
          });
          await update(ref(rtdb, `user_chats/${myUid}/${targetId}`), {
            name: targetName,
            pfp: targetPfp,
            lastMsg: originalMsg.text || 'Forwarded message',
            time: Date.now(),
          });
          closeBottomSheet('sheet-forward-msg');
          showToast('Message forwarded!', 'success');
        } catch (err) {
          console.warn('[RTDB denied] forwardMessage:', err);
          showToast('Unable to forward message right now.', 'error');
        }
      });
    });
  });
}

export async function deleteSelectedMessage(mode: 'me' | 'everyone'): Promise<void> {
  const activeId = appState.activeChatId;
  const myUid = appState.myData?.uid;
  const msgKey = appState.selectedMsgKey;
  if (!activeId || !myUid || !msgKey) return;

  const isEveryone = mode === 'everyone';
  const confirmed = await openConfirmSheet({
    title: isEveryone ? 'Unsend Message?' : 'Delete Message?',
    message: isEveryone
      ? 'This message will be unsent for everyone in this chat.'
      : 'Remove this message from your view?',
    confirmLabel: isEveryone ? 'Unsend' : 'Delete',
    danger: true,
  });
  if (!confirmed || !requireOnline()) return;

  const isGroup = activeId.startsWith('-');
  const basePath = isGroup ? `group_messages/${activeId}` : `chats/${activeId}/messages`;

  if (rtdb) {
    try {
      if (isEveryone) {
        await update(ref(rtdb, `${basePath}/${msgKey}`), {
          text: '',
          mediaUrl: null,
          mediaType: null,
          isDeleted: true,
        });
      } else {
        await set(ref(rtdb, `${basePath}/${msgKey}/deletedFor/${myUid}`), true);
      }
    } catch (err) {
      console.warn('[RTDB denied] deleteSelectedMessage:', err);
      showToast('Unable to delete message right now.', 'error');
      return;
    }
  }
  closeBottomSheet('sheet-msg-actions');
  showToast(isEveryone ? 'Message unsent' : 'Deleted for you', 'info');
}

export async function openReactionDetailsModal(msgKey: string): Promise<void> {
  const found = lastLoadedChatEntries.find(([k]) => k === msgKey);
  const listEl = document.getElementById('msg-react-info-list');
  if (!found || !listEl) return;

  const token = ++reactionModalToken;
  const reactions = found[1].reactions || {};
  const entries = Object.entries(reactions);
  listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">Loading reactions...</p>`;
  openBottomSheet('sheet-msg-react-info');

  const resolved = await Promise.all(
    entries.map(async ([uid, emoji]) => {
      const user = await getCachedUserProfile(uid);
      return { uid, emoji, user };
    }),
  );
  if (token !== reactionModalToken) return;

  listEl.innerHTML = resolved
    .map(({ emoji, user }) => {
      const name = (user?.name || '').trim();
      if (isPlaceholderChatName(name)) return '';
      const avatar = sanitizeUrl(user?.pfp, buildAvatarFallback(name));
      return `
        <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-[var(--sy-bg)] border border-[var(--sy-border)]">
          <div class="flex items-center gap-2 min-w-0">
            <img src="${escapeHtml(avatar)}" alt="" class="w-8 h-8 rounded-full object-cover">
            <span class="text-xs font-bold truncate">${escapeHtml(name)}</span>
          </div>
          <span class="text-lg">${escapeHtml(emoji)}</span>
        </div>`;
    })
    .filter(Boolean)
    .join('');
}

export async function sendRichChatMessage(
  extra: Partial<ChatMessage> & { text: string },
): Promise<void> {
  if (!requireOnline()) return;
  const activeId = appState.activeChatId;
  const partnerId = appState.currentChatWithId;
  const myData = appState.myData;
  if (!activeId || !partnerId || !myData) return;

  await runLockedAction(`chat:send:${activeId}`, async () => {
    const isGroup = partnerId.startsWith('-');
    const isBroadcast = partnerId === 'nexgen_broadcast';
    const msgPath = isBroadcast
      ? 'chats/nexgen_broadcast/messages'
      : isGroup
        ? `group_messages/${partnerId}`
        : `chats/${activeId}/messages`;

    const selfDestruct = localStorage.getItem('syphra_secure_destruct') === 'true';
    const payload: ChatMessage = {
      ...extra,
      sender: myData.uid,
      text: extra.text || '',
      mediaUrl: extra.mediaUrl ?? null,
      mediaType: extra.mediaType ?? null,
      time: Date.now(),
      status: 'sent',
      replyTo: appState.replyingToMessage || null,
      ...(selfDestruct ? { expiresAt: Date.now() + 24 * 60 * 60 * 1000 } : {}),
    };

    try {
      await push(ref(rtdb, msgPath), payload);

      const previewSummary =
        extra.mediaType === 'sticker'
          ? `${extra.stickerEmoji || ''} Sticker`.trim()
          : extra.mediaType === 'gif'
            ? `GIF: ${extra.gifLabel || extra.text || 'Animation'}`
            : extra.mediaType === 'file'
              ? `File: ${extra.fileName || extra.text || 'Document'}`
              : extra.mediaType === 'location'
                ? `Location: ${extra.locationLabel || extra.text || 'Pinned'}`
                : extra.mediaType === 'article'
                  ? `Article: ${extra.articleTitle || extra.text || 'Note'}`
                  : extra.mediaType === 'contact'
                    ? `Contact: ${extra.contactName || extra.text || 'User'}`
                    : extra.mediaType === 'video'
                      ? extra.text || 'Video'
                      : extra.mediaType === 'image'
                        ? extra.text || 'Photo'
                        : extra.text || 'Message';

      if (!isBroadcast && !isGroup) {
        await Promise.all([
          update(ref(rtdb, `user_chats/${myData.uid}/${partnerId}`), {
            name: appState.currentChatWithName,
            pfp: appState.currentChatWithPfp,
            lastMsg: previewSummary,
            time: Date.now(),
            unread: false,
          }),
          update(ref(rtdb, `user_chats/${partnerId}/${myData.uid}`), {
            name: myData.name,
            pfp: myData.pfp,
            lastMsg: previewSummary,
            time: Date.now(),
            unread: true,
          }),
        ]);
      } else if (isGroup) {
        const grpSnap = await get(ref(rtdb, `groups/${partnerId}`));
        if (grpSnap.exists()) {
          const grp = grpSnap.val() as GroupRecord;
          const members = Object.keys(grp.members || {});
          const nowTs = Date.now();
          const isGroupAdmin = grp.owner === myData.uid || Boolean(grp.admins?.[myData.uid]);
          const updates: Record<string, unknown> = {};
          if (isGroupAdmin) {
            updates[`groups/${partnerId}/lastMsg`] = previewSummary;
            updates[`groups/${partnerId}/time`] = nowTs;
          }
          members.forEach((mUid) => {
            updates[`user_chats/${mUid}/${partnerId}`] = {
              name: grp.name,
              pfp: grp.pfp,
              lastMsg: previewSummary,
              time: nowTs,
              unread: mUid !== myData.uid,
            };
          });
          if (Object.keys(updates).length > 0) {
            await update(ref(rtdb), updates);
          }
        }
      }
      clearReplyPreview();
    } catch (err) {
      console.warn('[RTDB denied] sendRichChatMessage:', err);
      showToast('Unable to send message right now.', 'error');
    }
  });
}

export async function sendMessage(overrideMedia?: { url: string; type: 'image' | 'video' | 'audio'; caption?: string; viewOnce?: boolean }): Promise<void> {
  if (!requireOnline()) return;
  const activeId = appState.activeChatId;
  const partnerId = appState.currentChatWithId;
  const myData = appState.myData;
  const input = document.getElementById('msg-input') as HTMLTextAreaElement | null;
  if (!activeId || !partnerId || !myData) return;

  const text = overrideMedia ? overrideMedia.caption || '' : input?.value.trim() || '';
  if (!text && !overrideMedia) return;

  triggerHaptic('light');
  await runLockedAction(`chat:send:${activeId}`, async () => {
    const isGroup = partnerId.startsWith('-');
    const isBroadcast = partnerId === 'nexgen_broadcast';
    const msgPath = isBroadcast
      ? 'chats/nexgen_broadcast/messages'
      : isGroup
        ? `group_messages/${partnerId}`
        : `chats/${activeId}/messages`;

    const isViewOnce = Boolean(
      overrideMedia?.viewOnce && (overrideMedia.type === 'image' || overrideMedia.type === 'video'),
    );
    const selfDestruct = localStorage.getItem('syphra_secure_destruct') === 'true';
    const payload: ChatMessage = {
      sender: myData.uid,
      text,
      mediaUrl: overrideMedia?.url || null,
      mediaType: overrideMedia?.type || null,
      time: Date.now(),
      status: 'sent',
      replyTo: appState.replyingToMessage || null,
      ...(selfDestruct ? { expiresAt: Date.now() + 24 * 60 * 60 * 1000 } : {}),
      ...(isViewOnce ? { viewOnce: true, viewOnceOpened: false } : {}),
    };

    try {
      await push(ref(rtdb, msgPath), payload);

      const previewSummary =
        isViewOnce
          ? overrideMedia?.type === 'video'
            ? '1 Video'
            : '1 Photo'
          : text ||
            (overrideMedia?.type === 'image'
              ? 'Photo'
              : overrideMedia?.type === 'video'
                ? 'Video'
                : overrideMedia?.type === 'audio'
                  ? 'Voice note'
                  : 'Message');

      if (!isBroadcast && !isGroup) {
        await Promise.all([
          update(ref(rtdb, `user_chats/${myData.uid}/${partnerId}`), {
            name: appState.currentChatWithName,
            pfp: appState.currentChatWithPfp,
            lastMsg: previewSummary,
            time: Date.now(),
            unread: false,
          }),
          update(ref(rtdb, `user_chats/${partnerId}/${myData.uid}`), {
            name: myData.name,
            pfp: myData.pfp,
            lastMsg: previewSummary,
            time: Date.now(),
            unread: true,
          }),
        ]);
      } else if (isGroup) {
        const grpSnap = await get(ref(rtdb, `groups/${partnerId}`));
        if (grpSnap.exists()) {
          const grp = grpSnap.val() as GroupRecord;
          const members = Object.keys(grp.members || {});
          const nowTs = Date.now();
          const isGroupAdmin = grp.owner === myData.uid || Boolean(grp.admins?.[myData.uid]);
          const updates: Record<string, unknown> = {};
          if (isGroupAdmin) {
            updates[`groups/${partnerId}/lastMsg`] = previewSummary;
            updates[`groups/${partnerId}/time`] = nowTs;
          }
          members.forEach((mUid) => {
            updates[`user_chats/${mUid}/${partnerId}`] = {
              name: grp.name,
              pfp: grp.pfp,
              lastMsg: previewSummary,
              time: nowTs,
              unread: mUid !== myData.uid,
            };
          });
          if (Object.keys(updates).length > 0) {
            await update(ref(rtdb), updates);
          }
        }
      }

      clearMyTypingStatus();
      if (input && !overrideMedia) {
        input.value = '';
        autoGrowTextarea(input, 110);
        updateChatComposerButtons();
      }
      clearReplyPreview();
    } catch (err) {
      console.warn('[RTDB denied] sendMessage:', err);
      showToast('Unable to send message right now.', 'error');
    }
  });
}

export function updateChatComposerButtons(): void {
  const input = document.getElementById('msg-input') as HTMLTextAreaElement | null;
  const sendBtn = document.getElementById('btn-send-message');
  const voiceBtn = document.getElementById('btn-record-voice');
  const hasText = Boolean(input?.value.trim());
  sendBtn?.classList.toggle('hidden', !hasText);
  voiceBtn?.classList.toggle('hidden', hasText);
}

export function toggleChatMenu(event?: Event): void {
  event?.stopPropagation();
  document.getElementById('chats-tab-dropdown-menu')?.classList.add('hidden');
  document.getElementById('chat-dropdown-menu')?.classList.toggle('hidden');
}

export function handleChatHeaderClick(): void {
  document.getElementById('chat-dropdown-menu')?.classList.add('hidden');
  const partnerId = appState.currentChatWithId;
  if (!partnerId) return;
  if (partnerId.startsWith('-')) {
    chatHooks.onOpenGroupProfile?.(partnerId);
  } else {
    chatHooks.onOpenUserProfile?.(partnerId);
  }
}

export async function toggleBlockUser(): Promise<void> {
  if (!requireOnline()) return;
  const myUid = appState.myData?.uid;
  const partnerUid = appState.currentChatWithId;
  if (!myUid || !partnerUid || partnerUid.startsWith('-') || partnerUid === 'nexgen_broadcast') return;

  await runLockedAction(`chat:block:${partnerUid}`, async () => {
    try {
      const snap = await get(ref(rtdb, `blocks/${myUid}/${partnerUid}`));
      if (snap.exists()) {
        await remove(ref(rtdb, `blocks/${myUid}/${partnerUid}`));
        myBlockedUidSet.delete(partnerUid);
        showToast('User unblocked', 'info');
      } else {
        await set(ref(rtdb, `blocks/${myUid}/${partnerUid}`), true);
        myBlockedUidSet.add(partnerUid);
        showToast('User blocked', 'warning');
      }
      document.getElementById('chat-dropdown-menu')?.classList.add('hidden');
    } catch (err) {
      console.warn('[RTDB denied] toggleBlockUser:', err);
      showToast('Unable to update block status right now.', 'error');
    }
  });
}

export function openChatThemeModal(): void {
  document.getElementById('chat-dropdown-menu')?.classList.add('hidden');
  renderChatThemeSheetGrid(appState.activeChatId, appState.myData?.uid);
  openBottomSheet('sheet-chat-theme');
}

export function setChatTheme(colorOrUrl: string): void {
  const myUid = appState.myData?.uid;
  const themeKey = getScopedChatThemeKey(appState.activeChatId, myUid);
  if (!appState.activeChatId || !themeKey) return;
  localStorage.setItem(themeKey, colorOrUrl);
  applyChatRoomThemeToContainer(colorOrUrl);
  renderChatThemeSheetGrid(appState.activeChatId, myUid);
  closeBottomSheet('sheet-chat-theme');
  showToast('Chat theme updated', 'success');
}

export function triggerThemeGallery(): void {
  const input = document.getElementById('theme-gallery-input') as HTMLInputElement | null;
  openSafeFilePicker(input);
}

let mediaModalCleanup: (() => void) | null = null;

function formatPreviewTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function openFullscreenVideoPreview(url: string, poster?: string): void {
  const container = document.getElementById('chat-media-fullview-content');
  const modal = document.getElementById('modal-chat-media-fullview');
  const headerBar = document.getElementById('app-media-modal-header');
  const titleEl = document.getElementById('app-media-modal-title');
  if (!container || !modal) return;

  const safe = sanitizeUrl(url);
  if (!safe) return;
  const safePoster = sanitizeUrl(poster);

  pauseAllFeedVideos();
  mediaModalCleanup?.();
  mediaModalCleanup = null;
  clearSyphraVideoContainer(container);

  const previewOpts =
    arguments.length >= 3 && typeof arguments[2] === 'object' && arguments[2] !== null
      ? (arguments[2] as { hideDownload?: boolean; title?: string; fileName?: string; ext?: string })
      : null;

  if (titleEl) titleEl.textContent = previewOpts?.title || '';
  headerBar?.classList.add('sy-preview-minimal');
  setModalDownloadState(
    previewOpts?.hideDownload
      ? null
      : {
          url: safe,
          name: buildSafeDownloadName(previewOpts?.fileName || `syphra-video-${Date.now()}`, previewOpts?.ext || 'mp4'),
          ext: previewOpts?.ext || 'mp4',
        },
  );

  container.className = 'relative w-full h-full flex items-center justify-center bg-black overflow-hidden';
  container.innerHTML = `
    <div id="fs-video-stage" class="relative w-full h-full flex items-center justify-center select-none bg-black">
      <video id="fs-preview-video" src="${escapeHtml(safe)}" ${safePoster ? `poster="${escapeHtml(safePoster)}"` : ''} class="w-full max-w-full max-h-full object-contain bg-black" playsinline loop autoplay preload="auto"></video>
      <div id="fs-video-tap-flash" class="pointer-events-none opacity-0 transition-opacity duration-200 absolute inset-0 flex items-center justify-center">
        <span class="w-16 h-16 rounded-full bg-black/55 backdrop-blur-md border border-white/20 text-white flex items-center justify-center text-2xl shadow-2xl">
          <i id="fs-video-tap-icon" class="fas fa-pause"></i>
        </span>
      </div>
      <div id="fs-video-controls" class="absolute inset-x-0 bottom-0 px-4 pb-6 pt-10 bg-gradient-to-t from-black/75 via-black/30 to-transparent flex items-center gap-3 z-20">
        <div id="fs-video-seek-track" class="relative flex-1 h-6 flex items-center cursor-pointer touch-none" role="slider" aria-label="Video progress">
          <div class="w-full h-1 rounded-full bg-white/30 overflow-hidden">
            <div id="fs-video-seek-fill" class="h-full bg-blue-500 rounded-full" style="width:0%"></div>
          </div>
          <div id="fs-video-seek-thumb" class="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white shadow pointer-events-none" style="left:0%"></div>
        </div>
        <span id="fs-video-time" class="text-[11px] font-bold text-white/90 tabular-nums shrink-0">0:00</span>
      </div>
    </div>`;

  const video = document.getElementById('fs-preview-video') as HTMLVideoElement | null;
  const stage = document.getElementById('fs-video-stage');
  const flash = document.getElementById('fs-video-tap-flash');
  const flashIcon = document.getElementById('fs-video-tap-icon');
  const track = document.getElementById('fs-video-seek-track');
  const fill = document.getElementById('fs-video-seek-fill');
  const thumb = document.getElementById('fs-video-seek-thumb');
  const timeEl = document.getElementById('fs-video-time');

  let flashTimer: ReturnType<typeof setTimeout> | null = null;
  const triggerFlash = (isPaused: boolean) => {
    if (flashIcon) flashIcon.className = isPaused ? 'fas fa-play pl-1' : 'fas fa-pause';
    if (flash) {
      flash.classList.remove('opacity-0');
      flash.classList.add('opacity-100');
    }
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      flash?.classList.remove('opacity-100');
      flash?.classList.add('opacity-0');
    }, 850);
  };

  if (video) {
    video.muted = false;
    video.controls = false;
    void video.play().catch(() => {
      video.muted = true;
      void video.play().catch(() => undefined);
    });

    const syncProgress = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const cur = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
      if (fill) fill.style.width = `${pct.toFixed(2)}%`;
      if (thumb) thumb.style.left = `${pct.toFixed(2)}%`;
      if (timeEl) timeEl.textContent = dur > 0 ? `${formatPreviewTime(cur)} / ${formatPreviewTime(dur)}` : formatPreviewTime(cur);
    };
    video.addEventListener('loadedmetadata', syncProgress);
    video.addEventListener('timeupdate', syncProgress);

    stage?.addEventListener('click', (ev) => {
      if ((ev.target as HTMLElement)?.closest('#fs-video-controls')) return;
      ev.stopPropagation();
      if (video.paused || video.ended) {
        video.muted = false;
        void video.play().catch(() => undefined);
        triggerFlash(false);
      } else {
        video.pause();
        triggerFlash(true);
      }
    });

    if (track) {
      let scrubbing = false;
      const seekAt = (clientX: number) => {
        const rect = track.getBoundingClientRect();
        const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
        if (dur > 0) video.currentTime = ratio * dur;
        if (fill) fill.style.width = `${(ratio * 100).toFixed(2)}%`;
        if (thumb) thumb.style.left = `${(ratio * 100).toFixed(2)}%`;
      };
      track.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        scrubbing = true;
        try {
          track.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        seekAt(e.clientX);
      });
      track.addEventListener('pointermove', (e) => {
        if (!scrubbing) return;
        e.stopPropagation();
        seekAt(e.clientX);
      });
      const endScrub = (e: Event) => {
        if (!scrubbing) return;
        e.stopPropagation();
        scrubbing = false;
      };
      track.addEventListener('pointerup', endScrub);
      track.addEventListener('pointercancel', endScrub);
    }
  }

  mediaModalCleanup = () => {
    if (flashTimer) clearTimeout(flashTimer);
  };
  modal.classList.remove('hidden');
}

export function openPhotoGalleryPreview(urls: string[], startIndex = 0): void {
  const container = document.getElementById('chat-media-fullview-content');
  const modal = document.getElementById('modal-chat-media-fullview');
  const headerBar = document.getElementById('app-media-modal-header');
  const titleEl = document.getElementById('app-media-modal-title');
  if (!container || !modal) return;

  const safeUrls = urls.map((u) => sanitizeUrl(u)).filter(Boolean);
  if (safeUrls.length === 0) return;

  let activeIdx = Math.max(0, Math.min(safeUrls.length - 1, startIndex));
  let scale = 1;
  let tx = 0;
  let ty = 0;

  mediaModalCleanup?.();
  mediaModalCleanup = null;
  clearSyphraVideoContainer(container);

  const galleryOpts =
    arguments.length >= 3 && typeof arguments[2] === 'object' && arguments[2] !== null
      ? (arguments[2] as { hideDownload?: boolean; title?: string; fileName?: string; ext?: string })
      : null;

  if (titleEl) {
    titleEl.textContent = galleryOpts?.title || (safeUrls.length > 1 ? `${activeIdx + 1} / ${safeUrls.length}` : '');
  }
  headerBar?.classList.add('sy-preview-minimal');
  setModalDownloadState(
    galleryOpts?.hideDownload
      ? null
      : {
          url: safeUrls[activeIdx],
          name: buildSafeDownloadName(galleryOpts?.fileName || `syphra-photo-${Date.now()}`, galleryOpts?.ext || 'jpg'),
          ext: galleryOpts?.ext || 'jpg',
        },
  );

  container.className = 'relative w-full h-full flex items-center justify-center bg-black overflow-hidden touch-none';
  container.innerHTML = `
    <div id="fs-photo-stage" class="relative w-full h-full flex items-center justify-center overflow-hidden bg-black touch-none select-none">
      <img id="fs-photo-img" src="${escapeHtml(safeUrls[activeIdx])}" alt="" class="w-full max-w-full max-h-full object-contain origin-center will-change-transform" draggable="false">
      ${
        safeUrls.length > 1
          ? `<button type="button" id="fs-photo-prev" aria-label="Previous photo" class="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/45 text-white border border-white/15 flex items-center justify-center z-20"><i class="fas fa-chevron-left"></i></button>
             <button type="button" id="fs-photo-next" aria-label="Next photo" class="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/45 text-white border border-white/15 flex items-center justify-center z-20"><i class="fas fa-chevron-right"></i></button>`
          : ''
      }
    </div>`;

  const img = document.getElementById('fs-photo-img') as HTMLImageElement | null;
  const stage = document.getElementById('fs-photo-stage');

  const applyTransform = (animate = false) => {
    if (!img) return;
    img.style.transition = animate ? 'transform 0.2s cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
    img.style.transform = `translate3d(${Math.round(tx)}px, ${Math.round(ty)}px, 0) scale(${scale.toFixed(3)})`;
  };

  const resetZoom = (animate = true) => {
    scale = 1;
    tx = 0;
    ty = 0;
    applyTransform(animate);
  };

  const showAt = (nextIdx: number) => {
    if (safeUrls.length <= 1) return;
    activeIdx = (nextIdx + safeUrls.length) % safeUrls.length;
    if (img) img.src = safeUrls[activeIdx];
    if (titleEl) titleEl.textContent = `${activeIdx + 1} / ${safeUrls.length}`;
    if (!galleryOpts?.hideDownload) {
      setModalDownloadState({
        url: safeUrls[activeIdx],
        name: buildSafeDownloadName(`syphra-photo-${Date.now()}-${activeIdx + 1}`, 'jpg'),
        ext: 'jpg',
      });
    }
    resetZoom(false);
  };

  document.getElementById('fs-photo-prev')?.addEventListener('click', (e) => {
    e.stopPropagation();
    showAt(activeIdx - 1);
  });
  document.getElementById('fs-photo-next')?.addEventListener('click', (e) => {
    e.stopPropagation();
    showAt(activeIdx + 1);
  });

  if (stage) {
    let pinchStartDist = 0;
    let pinchStartScale = 1;
    let panStartX = 0;
    let panStartY = 0;
    let originTx = 0;
    let originTy = 0;
    let swipeStartX = 0;
    let isPanning = false;
    let lastTapAt = 0;

    const getTouchDist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        isPanning = false;
        pinchStartDist = getTouchDist(e.touches);
        pinchStartScale = scale;
      } else if (e.touches.length === 1) {
        const now = Date.now();
        if (now - lastTapAt < 260) {
          lastTapAt = 0;
          if (scale > 1.15) {
            resetZoom(true);
          } else {
            scale = 2.4;
            tx = 0;
            ty = 0;
            applyTransform(true);
          }
          return;
        }
        lastTapAt = now;
        swipeStartX = e.touches[0].clientX;
        if (scale > 1.05) {
          isPanning = true;
          panStartX = e.touches[0].clientX;
          panStartY = e.touches[0].clientY;
          originTx = tx;
          originTy = ty;
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartDist > 0) {
        e.preventDefault();
        const nextScale = Math.min(4, Math.max(1, pinchStartScale * (getTouchDist(e.touches) / pinchStartDist)));
        scale = nextScale;
        if (scale <= 1.02) {
          tx = 0;
          ty = 0;
        }
        applyTransform(false);
      } else if (e.touches.length === 1 && isPanning && scale > 1.05) {
        e.preventDefault();
        const maxOffsetX = Math.max(80, window.innerWidth * 0.45 * (scale - 1));
        const maxOffsetY = Math.max(80, window.innerHeight * 0.4 * (scale - 1));
        tx = Math.min(maxOffsetX, Math.max(-maxOffsetX, originTx + (e.touches[0].clientX - panStartX)));
        ty = Math.min(maxOffsetY, Math.max(-maxOffsetY, originTy + (e.touches[0].clientY - panStartY)));
        applyTransform(false);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinchStartDist = 0;
      if (scale <= 1.05 && safeUrls.length > 1 && e.changedTouches.length === 1 && !isPanning) {
        const dx = e.changedTouches[0].clientX - swipeStartX;
        if (Math.abs(dx) > 65) {
          showAt(dx < 0 ? activeIdx + 1 : activeIdx - 1);
        }
      }
      if (e.touches.length === 0) isPanning = false;
      if (scale < 1) resetZoom(true);
    };

    stage.addEventListener('touchstart', onTouchStart, { passive: true });
    stage.addEventListener('touchmove', onTouchMove, { passive: false });
    stage.addEventListener('touchend', onTouchEnd, { passive: true });
    stage.addEventListener('dblclick', () => {
      if (scale > 1.15) resetZoom(true);
      else {
        scale = 2.4;
        applyTransform(true);
      }
    });

    mediaModalCleanup = () => {
      stage.removeEventListener('touchstart', onTouchStart);
      stage.removeEventListener('touchmove', onTouchMove);
      stage.removeEventListener('touchend', onTouchEnd);
    };
  }

  modal.classList.remove('hidden');
}

export function openAppMediaModal(
  type: 'image' | 'video',
  url: string,
  titleOrOptions?: string | { title?: string; hideDownload?: boolean; fileName?: string; ext?: string },
): void {
  const opts = typeof titleOrOptions === 'object' && titleOrOptions !== null ? titleOrOptions : undefined;
  if (type === 'video') {
    (openFullscreenVideoPreview as unknown as (u: string, p?: string, o?: typeof opts) => void)(url, undefined, opts);
  } else {
    (openPhotoGalleryPreview as unknown as (u: string[], i?: number, o?: typeof opts) => void)([url], 0, opts);
  }
}

export function closeAppMediaModal(): void {
  mediaModalCleanup?.();
  mediaModalCleanup = null;
  setModalDownloadState(null);
  const container = document.getElementById('chat-media-fullview-content');
  clearSyphraVideoContainer(container);
  document.getElementById('modal-chat-media-fullview')?.classList.add('hidden');
  if (appState.currentTab === 'reels') {
    (window as unknown as { resumeActiveReelIfVisible?: () => void }).resumeActiveReelIfVisible?.();
  }
}

export function openChatMediaFullview(type: 'image' | 'video', url: string): void {
  openAppMediaModal(type, url);
}

export function setupChatInputAndMediaHandlers(): void {
  const msgInput = document.getElementById('msg-input') as HTMLTextAreaElement | null;
  attachAutoGrowTextarea('msg-input', 110);
  attachAutoGrowTextarea('captured-preview-caption', 96);
  msgInput?.addEventListener('input', () => {
    updateChatComposerButtons();
    emitMyTypingActivity();
  });
  msgInput?.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.shiftKey || ev.ctrlKey || ev.metaKey || ev.isComposing) return;
    if (!isEnterSendsEnabled()) return;
    ev.preventDefault();
    void sendMessage();
  });
  msgInput?.addEventListener('blur', () => clearMyTypingStatus());

  // Chat photo/video picker (supports selecting multiple photos and/or videos)
  const chatFileInput = document.getElementById('chat-file-input') as HTMLInputElement | null;
  chatFileInput?.addEventListener('change', (ev) => {
    const picked = Array.from((ev.target as HTMLInputElement).files || []).slice(0, 10);
    chatFileInput.value = '';
    if (picked.length === 0) return;

    let selectedFiles: File[] = [...picked];
    pendingChatMediaFile = selectedFiles[0] || null;

    const preview = document.getElementById('captured-preview-media-container');
    const titleEl = document.getElementById('preview-modal-title');
    const musicSec = document.getElementById('story-music-section');
    const capInput = document.getElementById('captured-preview-caption') as HTMLTextAreaElement | null;
    const submitBtn = document.getElementById('btn-submit-captured');

    pendingChatViewOnce = false;
    syncViewOnceToggleUi();
    document.getElementById('btn-toggle-view-once')?.classList.remove('hidden');

    musicSec?.classList.add('hidden');
    document.getElementById('story-duration-badge')?.classList.add('hidden');
    if (capInput) {
      capInput.value = '';
      autoGrowTextarea(capInput, 96);
    }

    let objectUrls: string[] = [];
    const revokeAllPreviewUrls = () => {
      objectUrls.forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      });
      objectUrls = [];
    };

    const renderSelectedPreview = () => {
      pendingChatMediaFile = selectedFiles[0] || null;
      if (titleEl) {
        titleEl.textContent =
          selectedFiles.length > 1 ? `Send ${selectedFiles.length} Media Items` : 'Send Media in Chat';
      }
      if (!preview) return;
      revokeAllPreviewUrls();
      clearSyphraVideoContainer(preview);

      if (selectedFiles.length === 0) {
        closeBottomSheet('sheet-captured-preview');
        return;
      }

      if (selectedFiles.length === 1) {
        const file = selectedFiles[0];
        const objUrl = URL.createObjectURL(file);
        objectUrls.push(objUrl);
        if (file.type.startsWith('video/')) {
          mountSyphraVideoPlayer(preview, {
            src: objUrl,
            videoClass: 'block w-auto max-w-full max-h-[300px] object-contain',
            wrapperClass: 'w-fit max-w-full mx-auto rounded-2xl',
            muted: false,
            preload: 'metadata',
          });
        } else {
          preview.innerHTML = `<img src="${escapeHtml(objUrl)}" alt="" class="block w-auto max-w-full max-h-[300px] object-contain rounded-2xl cursor-pointer">`;
          preview.querySelector('img')?.addEventListener('click', () => {
            openAppMediaModal('image', objUrl, 'Preview');
          });
        }
        return;
      }

      const tiles = selectedFiles
        .map((file, idx) => {
          const objUrl = URL.createObjectURL(file);
          objectUrls.push(objUrl);
          const isVid = file.type.startsWith('video/');
          return `
            <div class="relative aspect-square rounded-xl overflow-hidden bg-zinc-900 border border-[var(--sy-border)]">
              ${
                isVid
                  ? `<video src="${escapeHtml(objUrl)}" muted preload="metadata" playsinline class="w-full h-full object-cover"></video><span class="sy-keep-white absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-bold"><i class="fas fa-play mr-0.5"></i>Video</span>`
                  : `<img src="${escapeHtml(objUrl)}" alt="" class="w-full h-full object-cover">`
              }
              <button type="button" data-remove-chat-media-idx="${idx}" aria-label="Remove item" class="sy-keep-white absolute top-1 right-1 w-6 h-6 rounded-full bg-black/75 text-white text-[10px] flex items-center justify-center hover:bg-rose-600 transition">
                <i class="fas fa-times"></i>
              </button>
            </div>`;
        })
        .join('');
      preview.innerHTML = `<div class="grid grid-cols-3 gap-1.5 w-full max-h-[280px] overflow-y-auto">${tiles}</div>`;
      preview.querySelectorAll<HTMLButtonElement>('[data-remove-chat-media-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.removeChatMediaIdx);
          if (Number.isInteger(idx) && idx >= 0 && idx < selectedFiles.length) {
            selectedFiles.splice(idx, 1);
            renderSelectedPreview();
          }
        });
      });
    };

    renderSelectedPreview();

    registerSheetCloseHandler('sheet-captured-preview', () => {
      pendingChatMediaFile = null;
      selectedFiles = [];
      pendingChatViewOnce = false;
      syncViewOnceToggleUi();
      clearSyphraVideoContainer(preview);
      revokeAllPreviewUrls();
    });

    if (submitBtn) {
      submitBtn.onclick = () => {
        if (selectedFiles.length === 0 || !requireOnline()) return;
        const activeId = appState.activeChatId;
        const partnerId = appState.currentChatWithId;
        const myUid = appState.myData?.uid;
        if (!activeId || !partnerId || !myUid) return;

        const batch = [...selectedFiles];
        const captionText = capInput?.value.trim() || '';
        const viewOnceFlag = pendingChatViewOnce;

        selectedFiles = [];
        pendingChatMediaFile = null;
        pendingChatViewOnce = false;
        syncViewOnceToggleUi();
        closeBottomSheet('sheet-captured-preview');

        const baseTime = Date.now();
        const itemsToUpload: PendingChatMediaItem[] = batch.map((fileToSend, idx) => {
          const kind: 'image' | 'video' = fileToSend.type.startsWith('video/') ? 'video' : 'image';
          const localUrl = URL.createObjectURL(fileToSend);
          return {
            key: `pending_${baseTime}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
            chatId: activeId,
            partnerId,
            file: fileToSend,
            kind,
            // Attach caption only to the final media item in a multi-send batch
            caption: idx === batch.length - 1 ? captionText : '',
            viewOnce: viewOnceFlag,
            localUrl,
            time: baseTime + idx,
            status: 'sending',
          };
        });

        const list = pendingLocalMediaByChat.get(activeId) || [];
        list.push(...itemsToUpload);
        pendingLocalMediaByChat.set(activeId, list);
        const msgContainer = document.getElementById('messages-container');
        if (msgContainer && appState.activeChatId === activeId) {
          renderChatMessageEntries(msgContainer, lastLoadedChatEntries, myUid);
        }

        // Upload sequentially so message order in the chat matches the selection order
        void (async () => {
          for (const pendingItem of itemsToUpload) {
            await runPendingChatMediaUpload(pendingItem);
          }
        })();
      };
    }

    openBottomSheet('sheet-captured-preview');
  });

  // Generic file picker (PDF, APK, ZIP, documents, uncompressed media)
  const genericFileInput = document.getElementById('chat-generic-file-input') as HTMLInputElement | null;
  genericFileInput?.addEventListener('change', async (ev) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    genericFileInput.value = '';
    if (!file || !requireOnline()) return;
    const ext = (file.name.split('.').pop() || 'file').slice(0, 6).toLowerCase();
    const isMedia = file.type.startsWith('image/') || file.type.startsWith('video/');
    const overlay = document.getElementById('upload-progress-overlay');
    overlay?.classList.remove('hidden');
    try {
      const uploadKind = file.type.startsWith('video/')
        ? 'video'
        : file.type.startsWith('audio/')
          ? 'audio'
          : isMedia
            ? 'image'
            : 'file';
      const uploadRes = await uploadMediaFile(file, uploadKind, {
        folder: 'syphra/chat',
        resourceType: uploadKind === 'file' ? 'raw' : undefined,
      });
      const uploadedUrl = uploadRes.url;
      if (isMedia) {
        recordSessionGalleryItem(uploadRes.url, file.type.startsWith('video/') ? 'video' : 'image', file.name);
      }
      await sendRichChatMessage({
        text: file.name,
        mediaUrl: uploadedUrl || null,
        mediaType: 'file',
        fileName: file.name,
        fileSize: file.size,
        fileExt: ext,
      });
      showToast('File sent!', 'success');
    } catch (err) {
      showToast(formatFriendlyError(err, 'File upload failed. Please try again.'), 'error');
    } finally {
      overlay?.classList.add('hidden');
    }
  });

  // Theme gallery picker
  document.getElementById('theme-gallery-input')?.addEventListener('change', async (ev) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file || !requireOnline()) return;
    try {
      const res = await uploadMediaFile(file, 'image', { folder: 'syphra/themes' });
      setChatTheme(res.url);
    } catch {
      showToast('Failed to set wallpaper', 'error');
    }
  });

  // Voice recording button (hold-to-record state machine; prevents tap-stuck & accidental quick-tap sends)
  const voiceBtn = document.getElementById('btn-record-voice');
  if (voiceBtn && voiceBtn.dataset.voiceBound !== '1') {
    voiceBtn.dataset.voiceBound = '1';
    voiceBtn.oncontextmenu = (ev) => ev.preventDefault();
    const MIN_VOICE_HOLD_MS = 450;
    let startX = 0;

    const finishRecording = (cancelled: boolean, showShortHint = false) => {
      voiceHolding = false;
      activeVoicePointerId = null;
      if (cancelled) {
        voiceCancelled = true;
      }
      if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        try {
          mediaRecorder.stop();
        } catch {
          // ignore
        }
      } else if (!voicePreparing) {
        resetVoiceRecordingUi();
      }
      if (showShortHint) {
        showToast('Hold the mic button to record a voice message.', 'info', { durationMs: 1800 });
      }
    };

    const startVoice = async (clientX: number) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        voiceHolding = false;
        activeVoicePointerId = null;
        showToast('Voice recording is not supported in this browser.', 'warning');
        return;
      }
      if (voicePreparing || mediaRecorder?.state === 'recording') return;

      startX = clientX;
      voiceCancelled = false;
      voicePreparing = true;
      voiceChunks = [];
      const capturedChatId = appState.activeChatId;
      const capturedPartnerId = appState.currentChatWithId;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        voicePreparing = false;

        // If user released finger or cancelled while waiting for mic permission/stream, abort cleanly
        if (!voiceHolding || voiceCancelled || appState.activeChatId !== capturedChatId) {
          stream.getTracks().forEach((t) => t.stop());
          resetVoiceRecordingUi();
          return;
        }

        voiceActiveStream = stream;
        const supportedMime =
          typeof MediaRecorder.isTypeSupported === 'function'
            ? ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/aac'].find((mime) =>
                MediaRecorder.isTypeSupported(mime),
              )
            : undefined;
        const recorder = supportedMime
          ? new MediaRecorder(stream, { mimeType: supportedMime })
          : new MediaRecorder(stream);
        mediaRecorder = recorder;

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) voiceChunks.push(e.data);
        };
        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          if (voiceActiveStream === stream) voiceActiveStream = null;
          if (mediaRecorder === recorder) mediaRecorder = null;
          const recordedDuration = Date.now() - voiceRecordStartTime;
          const chunksSnapshot = voiceChunks.slice();
          voiceChunks = [];
          const wasCancelled = voiceCancelled;
          voiceCancelled = false;
          resetVoiceRecordingUi();

          if (wasCancelled || chunksSnapshot.length === 0 || recordedDuration < 320) return;
          if (!capturedChatId || !capturedPartnerId || appState.activeChatId !== capturedChatId) return;

          const recordedMime = recorder.mimeType || supportedMime || 'audio/webm';
          const blob = new Blob(chunksSnapshot, { type: recordedMime });
          if (blob.size < 256) return;

          try {
            const uploaded = await uploadMediaFile(blob, 'audio', {
              folder: 'syphra/chat',
              resourceType: 'video',
            });
            await sendMessage({ url: uploaded.url, type: 'audio', caption: '' });
          } catch (err) {
            showToast(formatFriendlyError(err, 'Failed to upload voice note.'), 'error');
          }
        };

        recorder.start();
        voiceRecordStartTime = Date.now();
        document.getElementById('voice-recording-overlay')?.classList.remove('hidden');
        document.getElementById('voice-trash-visual-target')?.classList.remove('hidden');
        const timerEl = document.getElementById('voice-recording-timer');
        if (timerEl) timerEl.textContent = '0:00';
        if (voiceTimerInterval) clearInterval(voiceTimerInterval);
        voiceTimerInterval = setInterval(() => {
          const secs = Math.floor((Date.now() - voiceRecordStartTime) / 1000);
          if (timerEl) timerEl.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
        }, 250);
      } catch {
        voicePreparing = false;
        voiceHolding = false;
        activeVoicePointerId = null;
        resetVoiceRecordingUi();
        showToast('Microphone permission denied.', 'warning');
      }
    };

    voiceBtn.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (voiceHolding || voicePreparing || mediaRecorder?.state === 'recording') return;
      e.preventDefault();
      activeVoicePointerId = e.pointerId;
      voiceHolding = true;
      voiceCancelled = false;
      voicePressStartedAt = Date.now();
      try {
        voiceBtn.setPointerCapture(e.pointerId);
      } catch {
        // ignore pointer capture unavailability
      }
      void startVoice(e.clientX);
    });

    voiceBtn.addEventListener('pointermove', (e) => {
      if (!voiceHolding || e.pointerId !== activeVoicePointerId) return;
      if (startX - e.clientX > 80) {
        finishRecording(true, false);
      }
    });

    const handleRelease = (e: PointerEvent, isCancel: boolean) => {
      if (!voiceHolding && e.pointerId !== activeVoicePointerId) return;
      if (activeVoicePointerId !== null && e.pointerId !== activeVoicePointerId) return;
      try {
        if (voiceBtn.hasPointerCapture(e.pointerId)) {
          voiceBtn.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      const heldMs = Date.now() - voicePressStartedAt;
      const tooShort = !isCancel && heldMs < MIN_VOICE_HOLD_MS;
      finishRecording(isCancel || tooShort, tooShort);
    };

    voiceBtn.addEventListener('pointerup', (e) => handleRelease(e, false));
    voiceBtn.addEventListener('pointercancel', (e) => handleRelease(e, true));
  }
}

export function openChatConversationOptions(partnerId: string): void {
  const myUid = appState.myData?.uid;
  const rowEl = document.querySelector<HTMLElement>(`.sy-chat-list-row[data-chat-partner-id="${partnerId}"]`);
  const meta = chatListMetaMap.get(partnerId);
  const name =
    meta?.name ||
    rowEl?.querySelector('[data-chat-row-title]')?.textContent?.trim() ||
    (partnerId === 'nexgen_broadcast' ? appState.broadcastConfig.name : 'Conversation');
  const pfp =
    meta?.pfp ||
    rowEl?.querySelector<HTMLImageElement>('[data-chat-row-img]')?.src ||
    BRAND_FALLBACK_ICON;
  const isPinned = meta ? meta.pinned : rowEl?.dataset.chatPinned === '1';
  const isMuted = meta ? meta.muted : rowEl?.dataset.chatMuted === '1';
  const isUnread = meta ? meta.unread : rowEl?.dataset.chatUnread === '1';
  const isGroup = partnerId.startsWith('-');
  const isBroadcast = partnerId === 'nexgen_broadcast';

  activeConvOptionPartnerId = partnerId;

  const pfpEl = document.getElementById('chat-conv-opt-pfp') as HTMLImageElement | null;
  const nameEl = document.getElementById('chat-conv-opt-name');
  const subEl = document.getElementById('chat-conv-opt-sub');
  const listEl = document.getElementById('chat-conv-options-list');
  if (!listEl) return;

  if (pfpEl) pfpEl.src = sanitizeUrl(pfp, BRAND_FALLBACK_ICON);
  if (nameEl) nameEl.textContent = name;
  if (subEl) {
    const kindLabel = isBroadcast ? 'Official Channel' : isGroup ? 'Group Conversation' : 'Direct Chat';
    const flags = [isPinned ? 'Pinned' : '', isMuted ? 'Muted' : ''].filter(Boolean).join(' • ');
    subEl.textContent = flags ? `${kindLabel} • ${flags}` : kindLabel;
  }

  const rowBtn = (
    iconHtml: string,
    label: string,
    desc: string,
    onClickAction: string,
    danger = false,
  ) => `
    <button type="button" onclick="${onClickAction}" class="w-full px-3.5 py-3 rounded-2xl bg-[var(--sy-bg)] border border-[var(--sy-border)] hover:bg-[var(--sy-surface-muted)] flex items-center gap-3 text-left transition">
      <span class="w-9 h-9 rounded-xl ${danger ? 'bg-red-500/15 text-red-500' : 'bg-[var(--sy-surface-muted)]'} flex items-center justify-center shrink-0">${iconHtml}</span>
      <div class="min-w-0 flex-1">
        <p class="text-xs font-extrabold ${danger ? 'text-red-500' : ''}">${escapeHtml(label)}</p>
        <p class="text-[10px] text-[var(--sy-text-muted)] font-medium truncate">${escapeHtml(desc)}</p>
      </div>
    </button>`;

  const rows: string[] = [];

  if (!isBroadcast) {
    const isArchived = Boolean(
      chatListMetaMap.get(partnerId)?.archived ?? rowEl?.dataset.chatArchived === '1',
    );
    rows.push(
      rowBtn(
        `<i class="fas fa-thumbtack ${isPinned ? 'text-slate-400' : 'text-blue-500'} text-sm"></i>`,
        isPinned ? 'Unpin Chat' : 'Pin Chat',
        isPinned ? 'Remove from top of Chats list' : 'Keep this conversation pinned at the top',
        'togglePinChatConversation()',
      ),
    );
    rows.push(
      rowBtn(
        `<i class="fas ${isArchived ? 'fa-box-open text-emerald-500' : 'fa-box-archive text-indigo-500'} text-sm"></i>`,
        isArchived ? 'Unarchive Conversation' : 'Archive Conversation',
        isArchived ? 'Move back to your main Chats list' : 'Move this chat or group to Archive',
        'toggleArchiveChatConversation()',
      ),
    );
  }

  rows.push(
    rowBtn(
      `<i class="fas ${isMuted ? 'fa-bell text-emerald-500' : 'fa-bell-slash text-amber-500'} text-sm"></i>`,
      isMuted ? 'Unmute Notifications' : 'Mute Notifications',
      isMuted ? 'Resume alert notifications for this chat' : 'Silence notifications for this conversation',
      'toggleMuteChatConversation()',
    ),
  );

  rows.push(
    rowBtn(
      `<i class="fas ${isUnread ? 'fa-envelope-open text-sky-500' : 'fa-envelope text-blue-500'} text-sm"></i>`,
      isUnread ? 'Mark as Read' : 'Mark as Unread',
      isUnread ? 'Clear unread badge indicator' : 'Flag conversation to follow up later',
      'toggleUnreadChatConversation()',
    ),
  );

  rows.push(
    rowBtn(
      `<i class="fas ${isGroup ? 'fa-users' : 'fa-user-circle'} text-indigo-500 text-sm"></i>`,
      isGroup ? 'Group Info' : 'View Profile',
      isGroup ? 'Open members, admins, and group media' : 'Open user profile and details',
      'openInfoFromChatConversationOptions()',
    ),
  );

  rows.push(
    rowBtn(
      `<i class="fas fa-eraser text-amber-500 text-sm"></i>`,
      'Clear Messages',
      'Remove visible messages for your account',
      'clearMessagesFromChatConversationOptions()',
    ),
  );

  if (!isBroadcast && myUid) {
    if (isGroup) {
      rows.push(
        rowBtn(
          `<i class="fas fa-sign-out-alt text-orange-500 text-sm"></i>`,
          'Leave Group',
          'Exit this group and remove it from your list',
          'leaveGroupFromChatConversationOptions()',
          true,
        ),
      );
    } else {
      const isBlocked = myBlockedUidSet.has(partnerId) || rowEl?.dataset.chatBlocked === '1';
      rows.push(`
        <button id="chat-conv-opt-block-btn" type="button" onclick="toggleBlockFromChatConversationOptions()" class="w-full px-3.5 py-3 rounded-2xl bg-[var(--sy-bg)] border border-[var(--sy-border)] hover:bg-[var(--sy-surface-muted)] flex items-center gap-3 text-left transition">
          <span data-block-icon-wrap class="w-9 h-9 rounded-xl ${isBlocked ? 'bg-emerald-500/15 text-emerald-500' : 'bg-red-500/15 text-red-500'} flex items-center justify-center shrink-0">
            <i class="fas ${isBlocked ? 'fa-unlock' : 'fa-ban'} text-sm"></i>
          </span>
          <div class="min-w-0 flex-1">
            <p data-block-label class="text-xs font-extrabold ${isBlocked ? 'text-emerald-500' : 'text-red-500'}">${isBlocked ? 'Unblock' : 'Block'}</p>
            <p data-block-desc class="text-[10px] text-[var(--sy-text-muted)] font-medium truncate">${isBlocked ? 'Allow direct messages and calls again' : 'Prevent direct messages and calls'}</p>
          </div>
        </button>`);
    }

    rows.push(
      rowBtn(
        `<i class="fas fa-trash-alt text-red-500 text-sm"></i>`,
        'Delete Chat',
        'Clear history and remove chat from Chats tab',
        'deleteChatFromConversationOptions()',
        true,
      ),
    );
  }

  listEl.innerHTML = rows.join('');
  openBottomSheet('sheet-chat-conv-options');

  if (!isBroadcast && !isGroup && myUid && rtdb) {
    const checkPartnerId = partnerId;
    void get(ref(rtdb, `blocks/${myUid}/${checkPartnerId}`))
      .then((snap) => {
        const blockedNow = snap.exists();
        if (blockedNow) myBlockedUidSet.add(checkPartnerId);
        else myBlockedUidSet.delete(checkPartnerId);
        if (rowEl) rowEl.dataset.chatBlocked = blockedNow ? '1' : '0';
        if (activeConvOptionPartnerId !== checkPartnerId) return;
        const btn = document.getElementById('chat-conv-opt-block-btn');
        if (!btn) return;
        const iconWrap = btn.querySelector<HTMLElement>('[data-block-icon-wrap]');
        const labelEl = btn.querySelector<HTMLElement>('[data-block-label]');
        const descEl = btn.querySelector<HTMLElement>('[data-block-desc]');
        if (iconWrap) {
          iconWrap.className = `w-9 h-9 rounded-xl ${blockedNow ? 'bg-emerald-500/15 text-emerald-500' : 'bg-red-500/15 text-red-500'} flex items-center justify-center shrink-0`;
          iconWrap.innerHTML = `<i class="fas ${blockedNow ? 'fa-unlock' : 'fa-ban'} text-sm"></i>`;
        }
        if (labelEl) {
          labelEl.className = `text-xs font-extrabold ${blockedNow ? 'text-emerald-500' : 'text-red-500'}`;
          labelEl.textContent = blockedNow ? 'Unblock' : 'Block';
        }
        if (descEl) {
          descEl.textContent = blockedNow
            ? 'Allow direct messages and calls again'
            : 'Prevent direct messages and calls';
        }
      })
      .catch(() => undefined);
  }
}

export async function togglePinChatConversation(): Promise<void> {
  const myUid = appState.myData?.uid;
  const partnerId = activeConvOptionPartnerId;
  closeBottomSheet('sheet-chat-conv-options');
  if (!myUid || !partnerId || partnerId === 'nexgen_broadcast' || !requireOnline()) return;

  const currentPinned = Boolean(
    chatListMetaMap.get(partnerId)?.pinned ??
      document.querySelector<HTMLElement>(`.sy-chat-list-row[data-chat-partner-id="${partnerId}"]`)?.dataset
        .chatPinned === '1',
  );
  try {
    await update(ref(rtdb, `user_chats/${myUid}/${partnerId}`), { pinned: !currentPinned });
    showToast(!currentPinned ? 'Chat pinned' : 'Chat unpinned', 'success');
  } catch (err) {
    console.warn('[RTDB denied] togglePinChatConversation:', err);
    showToast('Unable to update chat right now.', 'error');
  }
}

export async function toggleArchiveChatConversation(): Promise<void> {
  const myUid = appState.myData?.uid;
  const partnerId = activeConvOptionPartnerId;
  closeBottomSheet('sheet-chat-conv-options');
  if (!myUid || !partnerId || partnerId === 'nexgen_broadcast' || !requireOnline()) return;

  const currentArchived = Boolean(
    chatListMetaMap.get(partnerId)?.archived ??
      document.querySelector<HTMLElement>(`.sy-chat-list-row[data-chat-partner-id="${partnerId}"]`)?.dataset
        .chatArchived === '1',
  );
  try {
    await update(ref(rtdb, `user_chats/${myUid}/${partnerId}`), {
      archived: currentArchived ? null : true,
      archivedAt: currentArchived ? null : Date.now(),
    });
    showToast(currentArchived ? 'Conversation unarchived' : 'Conversation archived', 'success');
  } catch (err) {
    console.warn('[RTDB denied] toggleArchiveChatConversation:', err);
    showToast('Unable to update archive status right now.', 'error');
  }
}

export async function toggleMuteChatConversation(): Promise<void> {
  const myUid = appState.myData?.uid;
  const partnerId = activeConvOptionPartnerId;
  closeBottomSheet('sheet-chat-conv-options');
  if (!myUid || !partnerId || !requireOnline()) return;

  const currentMuted = Boolean(
    chatListMetaMap.get(partnerId)?.muted ??
      document.querySelector<HTMLElement>(`.sy-chat-list-row[data-chat-partner-id="${partnerId}"]`)?.dataset
        .chatMuted === '1',
  );
  try {
    await update(ref(rtdb, `user_chats/${myUid}/${partnerId}`), { muted: !currentMuted });
    showToast(!currentMuted ? 'Notifications muted' : 'Notifications unmuted', 'info');
  } catch (err) {
    console.warn('[RTDB denied] toggleMuteChatConversation:', err);
    showToast('Unable to update chat right now.', 'error');
  }
}

export async function toggleUnreadChatConversation(): Promise<void> {
  const myUid = appState.myData?.uid;
  const partnerId = activeConvOptionPartnerId;
  closeBottomSheet('sheet-chat-conv-options');
  if (!myUid || !partnerId || !requireOnline()) return;

  const currentUnread = Boolean(
    chatListMetaMap.get(partnerId)?.unread ??
      document.querySelector<HTMLElement>(`.sy-chat-list-row[data-chat-partner-id="${partnerId}"]`)?.dataset
        .chatUnread === '1',
  );
  try {
    await update(ref(rtdb, `user_chats/${myUid}/${partnerId}`), { unread: !currentUnread });
    showToast(!currentUnread ? 'Marked as unread' : 'Marked as read', 'info');
  } catch (err) {
    console.warn('[RTDB denied] toggleUnreadChatConversation:', err);
    showToast('Unable to update chat right now.', 'error');
  }
}

export function openInfoFromChatConversationOptions(): void {
  const partnerId = activeConvOptionPartnerId;
  closeBottomSheet('sheet-chat-conv-options');
  if (!partnerId) return;
  if (partnerId.startsWith('-')) {
    chatHooks.onOpenGroupProfile?.(partnerId);
  } else {
    chatHooks.onOpenUserProfile?.(partnerId);
  }
}

async function clearOrDeleteChatByPartner(partnerId: string, deleteRow: boolean): Promise<void> {
  const myUid = appState.myData?.uid;
  if (!myUid || !partnerId || !requireOnline()) return;

  const isGroup = partnerId.startsWith('-');
  const isBroadcast = partnerId === 'nexgen_broadcast';
  const dmId = [myUid, partnerId].sort().join('_');
  const msgPath = isBroadcast
    ? 'chats/nexgen_broadcast/messages'
    : isGroup
      ? `group_messages/${partnerId}`
      : `chats/${dmId}/messages`;

  await runLockedAction(`chat:conv-opt:${partnerId}:${deleteRow ? 'del' : 'clear'}`, async () => {
    if (rtdb) {
      try {
        if (!isBroadcast) {
          const snap = await get(ref(rtdb, msgPath));
          if (snap.exists()) {
            const updates: Record<string, boolean> = {};
            Object.keys(snap.val() || {}).forEach((msgKey) => {
              updates[`${msgPath}/${msgKey}/deletedFor/${myUid}`] = true;
            });
            if (Object.keys(updates).length > 0) {
              await update(ref(rtdb), updates);
            }
          }
        }

        removeCachedChatMessages(isGroup ? partnerId : dmId);
    if (deleteRow && !isBroadcast) {
          await remove(ref(rtdb, `user_chats/${myUid}/${partnerId}`));
        } else if (!isBroadcast) {
          await update(ref(rtdb, `user_chats/${myUid}/${partnerId}`), {
            lastMsg: 'Chat cleared',
            unread: false,
          });
        }
      } catch (err) {
        console.warn('[RTDB denied] clearOrDeleteChatByPartner:', err);
        showToast('Unable to update this chat right now.', 'error');
        return;
      }
    }

    if (appState.currentChatWithId === partnerId) {
      lastLoadedChatEntries = [];
      const container = document.getElementById('messages-container');
      if (container) {
        container.innerHTML = `<p class="text-center text-xs text-[var(--sy-text-muted)] py-12 font-semibold">No messages yet. Say hello!</p>`;
      }
      if (deleteRow) closeChat();
    }

    showToast(deleteRow ? 'Chat deleted' : 'Messages cleared', 'info');
  });
}

export async function clearMessagesFromChatConversationOptions(): Promise<void> {
  const partnerId = activeConvOptionPartnerId;
  closeBottomSheet('sheet-chat-conv-options');
  if (!partnerId) return;

  const confirmed = await openConfirmSheet({
    title: 'Clear Messages?',
    message: 'Removes all visible messages in this chat for your account.',
    confirmLabel: 'Clear Messages',
    danger: true,
  });
  if (!confirmed) return;
  await clearOrDeleteChatByPartner(partnerId, false);
}

export async function deleteChatFromConversationOptions(): Promise<void> {
  const partnerId = activeConvOptionPartnerId;
  closeBottomSheet('sheet-chat-conv-options');
  if (!partnerId || partnerId === 'nexgen_broadcast') return;

  const confirmed = await openConfirmSheet({
    title: 'Delete Chat?',
    message: 'Clears chat history for your account and removes it from your Chats list.',
    confirmLabel: 'Delete Chat',
    danger: true,
  });
  if (!confirmed) return;
  await clearOrDeleteChatByPartner(partnerId, true);
}

export async function toggleBlockFromChatConversationOptions(): Promise<void> {
  const myUid = appState.myData?.uid;
  const partnerUid = activeConvOptionPartnerId;
  closeBottomSheet('sheet-chat-conv-options');
  if (!myUid || !partnerUid || partnerUid.startsWith('-') || partnerUid === 'nexgen_broadcast' || !requireOnline()) {
    return;
  }

  await runLockedAction(`chat:block:${partnerUid}`, async () => {
    try {
      const snap = await get(ref(rtdb, `blocks/${myUid}/${partnerUid}`));
      const rowEl = document.querySelector<HTMLElement>(`.sy-chat-list-row[data-chat-partner-id="${partnerUid}"]`);
      if (snap.exists()) {
        await remove(ref(rtdb, `blocks/${myUid}/${partnerUid}`));
        myBlockedUidSet.delete(partnerUid);
        if (rowEl) rowEl.dataset.chatBlocked = '0';
        showToast('User unblocked', 'info');
      } else {
        await set(ref(rtdb, `blocks/${myUid}/${partnerUid}`), true);
        myBlockedUidSet.add(partnerUid);
        if (rowEl) rowEl.dataset.chatBlocked = '1';
        showToast('User blocked', 'warning');
      }
    } catch (err) {
      console.warn('[RTDB denied] toggleBlockFromChatConversationOptions:', err);
      showToast('Unable to update block status right now.', 'error');
    }
  });
}

export async function leaveGroupFromChatConversationOptions(): Promise<void> {
  const myUid = appState.myData?.uid;
  const groupId = activeConvOptionPartnerId;
  closeBottomSheet('sheet-chat-conv-options');
  if (!myUid || !groupId || !groupId.startsWith('-') || !requireOnline()) return;

  const confirmed = await openConfirmSheet({
    title: 'Leave Group?',
    message: 'You will stop receiving new messages from this group.',
    confirmLabel: 'Leave Group',
    danger: true,
  });
  if (!confirmed) return;

  await runLockedAction(`chat:leave-group:${groupId}`, async () => {
    const grpSnap = await get(ref(rtdb, `groups/${groupId}`));
    const grp = grpSnap.exists() ? (grpSnap.val() as Partial<GroupRecord>) : null;
    if (grp?.owner === myUid) {
      showToast('Group owners cannot leave directly. Delete or manage via Group Info.', 'warning');
      return;
    }

    const leaveUpdates: Record<string, null> = {
      [`groups/${groupId}/members/${myUid}`]: null,
      [`user_chats/${myUid}/${groupId}`]: null,
    };
    if (grp?.admins?.[myUid]) {
      leaveUpdates[`groups/${groupId}/admins/${myUid}`] = null;
    }
    try {
      await update(ref(rtdb), leaveUpdates);
      if (appState.currentChatWithId === groupId) {
        closeChat();
      }
      showToast('Left group conversation', 'info');
    } catch (err) {
      console.warn('[RTDB denied] leaveGroupFromChatConversationOptions:', err);
      showToast('Unable to leave group right now.', 'error');
    }
  });
}
