import { get, limitToLast, onValue, push, query as rtdbQuery, ref, remove, set, update } from 'firebase/database';
import { appState, BRAND_FALLBACK_ICON } from '../app/state';
import { closeBottomSheet, openBottomSheet, registerSheetCloseHandler } from '../components/bottomSheet';
import { openConfirmSheet } from '../components/confirmModal';
import { showToast } from '../components/toast';
import { clearSyphraVideoContainer, mountSyphraVideoPlayer } from '../components/videoPlayer';
import { rtdb } from '../firebase/client';
import { getCachedUserProfile, seedContactsCache } from '../posts/posts';
import type { ChatMessage, ChatSummary, GroupRecord, MessageReplyPreview } from '../types/models';
import { uploadMediaFile } from '../utils/media';
import { requireOnline, runLockedAction } from '../utils/network';
import {
  buildAvatarFallback,
  escapeHtml,
  formatLastSeenString,
  getRelativeTimeString,
  getVerifiedBadgeMarkup,
  linkifyText,
  sanitizeUrl,
} from '../utils/sanitize';
import { attachAutoGrowTextarea, autoGrowTextarea } from '../utils/textarea';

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
  const trimmed = (name || '').trim();
  return !trimmed || trimmed === 'Syphra User' || trimmed === 'Syphra Chat';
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

  if ((isPlaceholderChatName(name) || !pfp) && rtdb) {
    if (isGroup) {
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
    } else {
      try {
        const user = await getCachedUserProfile(partnerId);
        if (user) {
          if (isPlaceholderChatName(name) && user.name) name = user.name.trim();
          if (!pfp && user.pfp) pfp = user.pfp;
        }
      } catch {
        // ignore missing user
      }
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
}

const chatListMetaMap = new Map<string, ChatListMetaEntry>();
const myBlockedUidSet = new Set<string>();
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
        try {
          navigator.vibrate?.(12);
        } catch {
          // ignore vibrate unsupported
        }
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

export function loadChatList(): void {
  const myUid = appState.myData?.uid;
  const listEl = document.getElementById('chats-list');
  if (!myUid || !listEl) return;

  bindChatListLongPress(listEl);

  if (rtdb) {
    const unsubBlocks = onValue(ref(rtdb, `blocks/${myUid}`), (bSnap) => {
      myBlockedUidSet.clear();
      if (bSnap.exists()) {
        Object.keys(bSnap.val() || {}).forEach((uid) => {
          myBlockedUidSet.add(uid);
        });
      }
    });
    appState.listeners.register('chat:my-blocks', unsubBlocks);
  }

  const unsub = onValue(ref(rtdb, `user_chats/${myUid}`), (snap) => {
    const raw = (snap.exists() ? snap.val() : {}) as Record<
      string,
      Partial<ChatSummary> & { unread?: boolean; pinned?: boolean; muted?: boolean }
    >;
    const items = Object.entries(raw)
      .filter(([partnerId, val]) => isActiveChatRecord(partnerId, val))
      .sort((a, b) => {
        if (a[0] === 'nexgen_broadcast') return -1;
        if (b[0] === 'nexgen_broadcast') return 1;
        const pinDiff = Number(Boolean(b[1].pinned)) - Number(Boolean(a[1].pinned));
        if (pinDiff !== 0) return pinDiff;
        return Number(b[1].time || 0) - Number(a[1].time || 0);
      });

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
    const needsMetaResolution: Array<[string, Partial<ChatSummary> & { unread?: boolean }]> = [];

    listEl.innerHTML = items
      .map(([partnerId, item]) => {
        const isBroadcast = partnerId === 'nexgen_broadcast';
        const rawName = isBroadcast ? appState.broadcastConfig.name : item.name || 'Syphra User';
        if (!isBroadcast && (isPlaceholderChatName(item.name) || !item.pfp)) {
          needsMetaResolution.push([partnerId, item]);
        }
        const pfp = isBroadcast
          ? sanitizeUrl(appState.broadcastConfig.pfp, BRAND_FALLBACK_ICON)
          : sanitizeUrl(item.pfp, buildAvatarFallback(rawName));

        const isPinned = Boolean(item.pinned);
        const isMuted = Boolean(item.muted);
        const isUnread = Boolean(item.unread);

        chatListMetaMap.set(partnerId, {
          partnerId,
          name: rawName,
          pfp,
          pinned: isPinned,
          muted: isMuted,
          unread: isUnread,
        });

        const badge = isBroadcast && appState.broadcastConfig.isVerified ? getVerifiedBadgeMarkup(14) : '';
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
            onclick="openChat('${escapeHtml(partnerId)}', '${escapeHtml(rawName)}', '${escapeHtml(pfp)}')"
            class="sy-chat-list-row w-full px-4 py-3 flex items-center gap-3 hover:bg-[var(--sy-surface-muted)] text-left transition"
          >
            <img data-chat-row-img src="${escapeHtml(pfp)}" alt="" class="w-12 h-12 rounded-full object-cover border border-[var(--sy-border)] shrink-0" loading="lazy">
            <div class="flex-1 min-w-0">
              <div class="flex items-center justify-between gap-2">
                <span data-chat-row-title class="text-sm font-black truncate flex items-center gap-1">${escapeHtml(rawName)}${badge}</span>
                <span class="flex items-center gap-1.5 text-[10px] text-[var(--sy-text-muted)] shrink-0">${pinIcon}${muteIcon}${escapeHtml(timeLabel)}</span>
              </div>
              <div class="flex items-center justify-between gap-2 mt-0.5">
                <p class="text-xs ${isUnread ? 'font-bold text-[var(--sy-text)]' : 'text-[var(--sy-text-secondary)]'} truncate">${escapeHtml(item.lastMsg || '')}</p>
                ${unreadDot}
              </div>
            </div>
          </button>`;
      })
      .join('');

    filterLocalChats();

    if (needsMetaResolution.length > 0) {
      void Promise.all(
        needsMetaResolution.map(async ([partnerId, item]) => {
          const meta = await resolveChatPartnerMeta(partnerId, item);
          if (token !== chatListRenderToken || isPlaceholderChatName(meta.name)) return;
          const row = Array.from(listEl.querySelectorAll<HTMLButtonElement>('[data-chat-partner-id]')).find(
            (el) => el.dataset.chatPartnerId === partnerId,
          );
          if (!row) return;
          const safePfp = sanitizeUrl(meta.pfp, buildAvatarFallback(meta.name));
          row.dataset.chatRowName = meta.name.toLowerCase();
          row.onclick = () => void openChat(partnerId, meta.name, safePfp);
          const cached = chatListMetaMap.get(partnerId);
          if (cached) {
            cached.name = meta.name;
            cached.pfp = safePfp;
          }
          const titleEl = row.querySelector<HTMLElement>('[data-chat-row-title]');
          const imgEl = row.querySelector<HTMLImageElement>('[data-chat-row-img]');
          if (titleEl) titleEl.textContent = meta.name;
          if (imgEl) imgEl.src = safePfp;
        }),
      );
    }
  });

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
    await update(ref(rtdb), updates);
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

  await remove(ref(rtdb, `user_chats/${myUid}`));
  showToast('Chat list cleared', 'info');
}

export async function openChat(partnerUid: string, partnerName: string, partnerPfp: string): Promise<void> {
  const myUid = appState.myData?.uid;
  if (!myUid) return;

  const sessionToken = ++activeChatSessionToken;
  appState.listeners.unregister('chat:messages');
  appState.listeners.unregister('chat:active-meta');
  appState.listeners.unregister('chat:block-me');
  appState.listeners.unregister('chat:block-them');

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

  // Clear previous conversation DOM immediately so stale messages never flash
  if (msgContainer) {
    msgContainer.innerHTML = `<p class="text-center text-xs text-[var(--sy-text-muted)] py-12 font-semibold"><i class="fas fa-spinner fa-spin mr-1.5"></i>Loading messages...</p>`;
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
    nameEl.innerHTML = `${escapeHtml(resolvedName)}${isBroadcast && appState.broadcastConfig.isVerified ? getVerifiedBadgeMarkup(15) : ''}`;
  }

  phoneBtn?.classList.toggle('hidden', isGroup || isBroadcast);
  videoBtn?.classList.toggle('hidden', isGroup || isBroadcast);
  blockBtn?.classList.toggle('hidden', isGroup || isBroadcast);
  blueTickBtn?.classList.toggle('hidden', !isBroadcast);
  themeBtn?.classList.toggle('hidden', isBroadcast);

  document.getElementById('chat-room')?.classList.remove('hidden');
  closeChatsDropdownMenus();

  // Clear unread indicator only if an active chat record already exists
  if (rtdb) {
    const chatRef = ref(rtdb, `user_chats/${myUid}/${partnerUid}`);
    void get(chatRef).then((chatSnap) => {
      if (sessionToken !== activeChatSessionToken) return;
      if (chatSnap.exists() && (chatSnap.val() as { unread?: boolean })?.unread) {
        void update(chatRef, { unread: false });
      }
    }).catch(() => undefined);
  }

  // Apply saved theme backdrop
  const savedBg = localStorage.getItem(`syphra_chat_theme_${appState.activeChatId}`);
  if (msgContainer) {
    if ((savedBg && savedBg.startsWith('data:')) || savedBg?.startsWith('http')) {
      msgContainer.style.backgroundImage = `url('${savedBg}')`;
      msgContainer.style.backgroundSize = 'cover';
      msgContainer.style.backgroundColor = '';
    } else if (savedBg) {
      msgContainer.style.backgroundImage = '';
      msgContainer.style.backgroundColor = savedBg;
    } else {
      msgContainer.style.backgroundImage = '';
      msgContainer.style.backgroundColor = '';
    }
  }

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
        nameEl.innerHTML = `${escapeHtml(grp.name)}${grp.isVerified ? getVerifiedBadgeMarkup(15) : ''}`;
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
            if (rowTitle && grp.name) rowTitle.textContent = grp.name;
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
    });
    appState.listeners.register('chat:active-meta', unsubGroup);
  } else if (rtdb) {
    // 1:1 status + bidirectional block check
    const unsubStatus = onValue(ref(rtdb, `status/${partnerUid}`), (sSnap) => {
      if (sessionToken !== activeChatSessionToken) return;
      if (statusEl) statusEl.textContent = formatLastSeenString(sSnap.val());
    });
    appState.listeners.register('chat:active-meta', unsubStatus);

    const refreshBlocks = async () => {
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
    };
    const unsubMyBlock = onValue(ref(rtdb, `blocks/${myUid}/${partnerUid}`), () => void refreshBlocks());
    const unsubTheirBlock = onValue(ref(rtdb, `blocks/${partnerUid}/${myUid}`), () => void refreshBlocks());
    appState.listeners.register('chat:block-me', unsubMyBlock);
    appState.listeners.register('chat:block-them', unsubTheirBlock);
  }

  loadMessages(sessionToken);
}

export function closeChat(): void {
  activeChatSessionToken += 1;
  cancelActiveVoiceRecording();
  stopAllVoiceNotePlayback();
  document.getElementById('chat-room')?.classList.add('hidden');
  closeChatsDropdownMenus();
  toggleInChatSearch(false);
  appState.listeners.unregister('chat:messages');
  appState.listeners.unregister('chat:active-meta');
  appState.listeners.unregister('chat:block-me');
  appState.listeners.unregister('chat:block-them');
  appState.activeChatId = null;
  appState.currentChatWithId = null;
  lastLoadedChatEntries = [];
  const msgContainer = document.getElementById('messages-container');
  if (msgContainer) msgContainer.innerHTML = '';
  clearReplyPreview();
}

export function loadMessages(expectedToken = activeChatSessionToken): void {
  const activeId = appState.activeChatId;
  const myUid = appState.myData?.uid;
  const container = document.getElementById('messages-container');
  if (!activeId || !myUid || !container || !rtdb) return;

  const isGroup = activeId.startsWith('-');
  const msgPath = isGroup ? `group_messages/${activeId}` : `chats/${activeId}/messages`;
  const q = rtdbQuery(ref(rtdb, msgPath), limitToLast(activeChatMessagesLimit));

  const unsub = onValue(q, (snap) => {
    if (expectedToken !== activeChatSessionToken || appState.activeChatId !== activeId) return;
    const raw = (snap.exists() ? snap.val() : {}) as Record<string, ChatMessage>;
    const now = Date.now();
    const entries = Object.entries(raw).filter(([, m]) => {
      if (!m) return false;
      if (m.expiresAt && m.expiresAt < now) return false;
      const deletedForMe = (m as unknown as { deletedFor?: Record<string, boolean> }).deletedFor?.[myUid];
      return !deletedForMe;
    });

    lastLoadedChatEntries = entries;

    if (entries.length === 0) {
      container.innerHTML = `<p class="text-center text-xs text-[var(--sy-text-muted)] py-12 font-semibold">No messages yet. Say hello!</p>`;
      return;
    }

    const loadOlderBtn =
      entries.length >= activeChatMessagesLimit
        ? `<div class="text-center pb-2"><button type="button" onclick="loadOlderChatMessages()" class="px-3 py-1 rounded-full bg-[var(--sy-surface)] border border-[var(--sy-border)] text-[10px] font-bold text-blue-500">Load older messages</button></div>`
        : '';

    stopAllVoiceNotePlayback();
    container.innerHTML = loadOlderBtn + entries.map(([key, msg]) => renderMessageBubble(key, msg, myUid)).join('');
    bindChatVoicePlayers(container);
    bindChatMessageLongPress(container);
    filterActiveChatMessages();
    container.scrollTop = container.scrollHeight;
  });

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
      if (target?.closest('a, button, [data-sy-voice-player]')) return;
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
        try {
          navigator.vibrate?.(18);
        } catch {
          // ignore
        }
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

      if (isDelete) {
        await remove(ref(rtdb, `user_chats/${myUid}/${partnerId}`));
      } else if (!isBroadcast) {
        await update(ref(rtdb, `user_chats/${myUid}/${partnerId}`), {
          lastMsg: 'Chat cleared',
          unread: false,
        });
      }
    }

    lastLoadedChatEntries = [];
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

function renderMessageBubble(key: string, msg: ChatMessage, myUid: string): string {
  const isMe = msg.sender === myUid;
  const bubbleClass = isMe ? 'chat-bubble-me' : 'chat-bubble-them';
  const alignClass = isMe ? 'items-end' : 'items-start';
  const safeUrl = sanitizeUrl(msg.mediaUrl);

  const replyHtml = msg.replyTo
    ? `
      <div onclick="scrollToChatMessage('${escapeHtml(msg.replyTo.key)}')" class="mb-1.5 px-2.5 py-1.5 rounded-xl bg-black/20 border-l-2 border-blue-300 text-[10px] cursor-pointer">
        <p class="font-black truncate">${escapeHtml(msg.replyTo.senderName)}</p>
        <p class="opacity-85 truncate">${escapeHtml(msg.replyTo.text || (msg.replyTo.mediaType ? `[${msg.replyTo.mediaType}]` : 'Message'))}</p>
      </div>`
    : '';

  const forwardedHtml = msg.forwarded
    ? `<p class="text-[9px] uppercase tracking-wider opacity-75 font-bold mb-0.5"><i class="fas fa-share mr-1"></i>Forwarded</p>`
    : '';

  let mediaHtml = '';
  if (!msg.isDeleted && safeUrl) {
    if (msg.mediaType === 'image') {
      mediaHtml = `<img src="${escapeHtml(safeUrl)}" alt="" loading="lazy" onclick="event.stopPropagation(); openChatMediaFullview('image','${escapeHtml(safeUrl)}')" class="rounded-xl max-w-[230px] max-h-[240px] object-cover mb-1 cursor-pointer">`;
    } else if (msg.mediaType === 'video') {
      mediaHtml = `
        <div onclick="event.stopPropagation(); openChatMediaFullview('video','${escapeHtml(safeUrl)}')" class="relative rounded-xl max-w-[230px] max-h-[240px] overflow-hidden bg-zinc-900/40 mb-1 cursor-pointer">
          <video src="${escapeHtml(safeUrl)}" preload="metadata" muted playsinline class="rounded-xl max-w-[230px] max-h-[240px] object-cover block pointer-events-none"></video>
          <span class="absolute inset-0 flex items-center justify-center bg-black/25 text-white">
            <span class="w-10 h-10 rounded-full bg-black/65 border border-white/25 flex items-center justify-center text-sm shadow-lg"><i class="fas fa-play pl-0.5"></i></span>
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

  const cleanText = msg.mediaType === 'audio' && msg.text?.trim() === 'Voice note' ? '' : msg.text;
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
      ? `<button type="button" onclick="openReactionDetailsModal('${escapeHtml(key)}')" class="mt-0.5 px-2 py-0.5 rounded-full bg-[var(--sy-surface)] border border-[var(--sy-border)] text-[10px] font-bold shadow-sm">${escapeHtml(Array.from(new Set(reactionValues)).slice(0, 3).join(' '))} ${reactionValues.length}</button>`
      : '';

  const timeStr = new Date(msg.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return `
    <div id="chat-msg-${escapeHtml(key)}" class="flex flex-col ${alignClass} group">
      <div
        data-chat-msg-bubble
        data-chat-msg-key="${escapeHtml(key)}"
        data-chat-msg-sender="${escapeHtml(msg.sender)}"
        onclick="openMessageReactionPanel('${escapeHtml(key)}', '${escapeHtml(msg.sender)}')"
        ondblclick="quickHeartMessage('${escapeHtml(key)}')"
        class="max-w-[78%] px-3.5 py-2 ${bubbleClass} shadow-sm cursor-pointer transition active:scale-[0.99]"
      >
        ${forwardedHtml}
        ${replyHtml}
        ${mediaHtml}
        ${textHtml}
        <p class="text-[9px] opacity-70 mt-1 text-right">${escapeHtml(timeStr)}</p>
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
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add('ring-2', 'ring-blue-500', 'rounded-2xl');
  setTimeout(() => el.classList.remove('ring-2', 'ring-blue-500', 'rounded-2xl'), 1400);
}

export async function quickHeartMessage(msgKey: string): Promise<void> {
  if (!requireOnline()) return;
  const activeId = appState.activeChatId;
  const myUid = appState.myData?.uid;
  if (!activeId || !myUid || !rtdb) return;
  const isGroup = activeId.startsWith('-');
  const basePath = isGroup ? `group_messages/${activeId}` : `chats/${activeId}/messages`;
  await set(ref(rtdb, `${basePath}/${msgKey}/reactions/${myUid}`), '❤️');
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
  await set(ref(rtdb, `${basePath}/${msgKey}/reactions/${myUid}`), emoji);
  closeBottomSheet('sheet-msg-actions');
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
    senderName: senderProfile?.name || 'Syphra User',
    text: msg.text || '',
    mediaType: msg.mediaType || undefined,
  };
  appState.replyingToMessage = preview;
  const bar = document.getElementById('chat-reply-preview');
  const senderEl = document.getElementById('chat-reply-sender');
  const textEl = document.getElementById('chat-reply-text');
  if (senderEl) senderEl.textContent = `Replying to ${preview.senderName}`;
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
      const targetName = btn.dataset.fwdName || 'Syphra User';
      const targetPfp = btn.dataset.fwdPfp || '';
      if (!targetId || !appState.myData) return;

      await runLockedAction(`chat:fwd:${targetId}`, async () => {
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
      const name = user?.name || 'Syphra User';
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
    .join('');
}

export async function sendMessage(overrideMedia?: { url: string; type: 'image' | 'video' | 'audio'; caption?: string }): Promise<void> {
  if (!requireOnline()) return;
  const activeId = appState.activeChatId;
  const partnerId = appState.currentChatWithId;
  const myData = appState.myData;
  const input = document.getElementById('msg-input') as HTMLTextAreaElement | null;
  if (!activeId || !partnerId || !myData) return;

  const text = overrideMedia ? overrideMedia.caption || '' : input?.value.trim() || '';
  if (!text && !overrideMedia) return;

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
      sender: myData.uid,
      text,
      mediaUrl: overrideMedia?.url || null,
      mediaType: overrideMedia?.type || null,
      time: Date.now(),
      status: 'sent',
      replyTo: appState.replyingToMessage || null,
      ...(selfDestruct ? { expiresAt: Date.now() + 24 * 60 * 60 * 1000 } : {}),
    };

    await push(ref(rtdb, msgPath), payload);

    const previewSummary =
      text ||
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
        const updates: Record<string, unknown> = {
          [`groups/${partnerId}/lastMsg`]: previewSummary,
          [`groups/${partnerId}/time`]: Date.now(),
        };
        members.forEach((mUid) => {
          updates[`user_chats/${mUid}/${partnerId}`] = {
            name: grp.name,
            pfp: grp.pfp,
            lastMsg: previewSummary,
            time: Date.now(),
            unread: mUid !== myData.uid,
          };
        });
        await update(ref(rtdb), updates);
      }
    }

    if (input && !overrideMedia) {
      input.value = '';
      autoGrowTextarea(input, 110);
      updateChatComposerButtons();
    }
    clearReplyPreview();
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
  });
}

export function openChatThemeModal(): void {
  document.getElementById('chat-dropdown-menu')?.classList.add('hidden');
  openBottomSheet('sheet-chat-theme');
}

export function setChatTheme(colorOrUrl: string): void {
  if (!appState.activeChatId) return;
  localStorage.setItem(`syphra_chat_theme_${appState.activeChatId}`, colorOrUrl);
  const msgContainer = document.getElementById('messages-container');
  if (msgContainer) {
    if (colorOrUrl.startsWith('#')) {
      msgContainer.style.backgroundImage = '';
      msgContainer.style.backgroundColor = colorOrUrl;
    } else {
      msgContainer.style.backgroundImage = `url('${colorOrUrl}')`;
      msgContainer.style.backgroundSize = 'cover';
    }
  }
  closeBottomSheet('sheet-chat-theme');
  showToast('Chat theme updated', 'success');
}

export function triggerThemeGallery(): void {
  const input = document.getElementById('theme-gallery-input') as HTMLInputElement | null;
  if (input) {
    input.value = '';
    input.click();
  }
}

export function openAppMediaModal(type: 'image' | 'video', url: string, title?: string): void {
  const container = document.getElementById('chat-media-fullview-content');
  const modal = document.getElementById('modal-chat-media-fullview');
  const titleEl = document.getElementById('app-media-modal-title');
  if (!container || !modal) return;

  const safe = sanitizeUrl(url);
  if (!safe) return;
  if (titleEl) titleEl.textContent = title || (type === 'video' ? 'Video' : 'Photo');
  clearSyphraVideoContainer(container);

  if (type === 'video') {
    mountSyphraVideoPlayer(container, {
      src: safe,
      videoClass: 'block w-auto max-w-full max-h-[80vh] rounded-2xl object-contain',
      wrapperClass: 'w-fit max-w-full mx-auto rounded-2xl',
      autoplay: true,
      muted: false,
      preload: 'auto',
    });
  } else {
    container.innerHTML = `<img src="${escapeHtml(safe)}" alt="" class="block w-auto max-w-full max-h-[82vh] rounded-2xl object-contain mx-auto">`;
  }
  modal.classList.remove('hidden');
}

export function closeAppMediaModal(): void {
  const container = document.getElementById('chat-media-fullview-content');
  clearSyphraVideoContainer(container);
  document.getElementById('modal-chat-media-fullview')?.classList.add('hidden');
}

export function openChatMediaFullview(type: 'image' | 'video', url: string): void {
  openAppMediaModal(type, url);
}

export function setupChatInputAndMediaHandlers(): void {
  const msgInput = document.getElementById('msg-input') as HTMLTextAreaElement | null;
  attachAutoGrowTextarea('msg-input', 110);
  attachAutoGrowTextarea('captured-preview-caption', 96);
  msgInput?.addEventListener('input', updateChatComposerButtons);

  // Chat photo/video picker
  const chatFileInput = document.getElementById('chat-file-input') as HTMLInputElement | null;
  chatFileInput?.addEventListener('change', (ev) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    chatFileInput.value = '';
    if (!file) return;
    pendingChatMediaFile = file;

    const preview = document.getElementById('captured-preview-media-container');
    const titleEl = document.getElementById('preview-modal-title');
    const musicSec = document.getElementById('story-music-section');
    const capInput = document.getElementById('captured-preview-caption') as HTMLTextAreaElement | null;
    const submitBtn = document.getElementById('btn-submit-captured');

    if (titleEl) titleEl.textContent = 'Send Media in Chat';
    musicSec?.classList.add('hidden');
    document.getElementById('story-duration-badge')?.classList.add('hidden');
    if (capInput) {
      capInput.value = '';
      autoGrowTextarea(capInput, 96);
    }

    let currentObjUrl = '';
    if (preview) {
      currentObjUrl = URL.createObjectURL(file);
      clearSyphraVideoContainer(preview);
      if (file.type.startsWith('video/')) {
        mountSyphraVideoPlayer(preview, {
          src: currentObjUrl,
          videoClass: 'block w-auto max-w-full max-h-[300px] object-contain',
          wrapperClass: 'w-fit max-w-full mx-auto rounded-2xl',
          muted: false,
          preload: 'metadata',
        });
      } else {
        preview.innerHTML = `<img src="${escapeHtml(currentObjUrl)}" alt="" class="block w-auto max-w-full max-h-[300px] object-contain rounded-2xl cursor-pointer">`;
        preview.querySelector('img')?.addEventListener('click', () => {
          openAppMediaModal('image', currentObjUrl, 'Preview');
        });
      }
    }

    registerSheetCloseHandler('sheet-captured-preview', () => {
      pendingChatMediaFile = null;
      clearSyphraVideoContainer(preview);
      if (currentObjUrl) {
        URL.revokeObjectURL(currentObjUrl);
        currentObjUrl = '';
      }
    });

    if (submitBtn) {
      submitBtn.onclick = async () => {
        if (!pendingChatMediaFile || !requireOnline()) return;
        await runLockedAction('chat:upload-media', async () => {
          if (!pendingChatMediaFile) return;
          const overlay = document.getElementById('upload-progress-overlay');
          overlay?.classList.remove('hidden');
          try {
            const kind = pendingChatMediaFile.type.startsWith('video/') ? 'video' : 'image';
            const res = await uploadMediaFile(pendingChatMediaFile, kind, { folder: 'syphra/chat' });
            await sendMessage({ url: res.url, type: kind, caption: capInput?.value.trim() || '' });
            pendingChatMediaFile = null;
            closeBottomSheet('sheet-captured-preview');
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Media upload failed.', 'error');
          } finally {
            overlay?.classList.add('hidden');
          }
        });
      };
    }

    openBottomSheet('sheet-captured-preview');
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
            showToast(err instanceof Error ? err.message : 'Failed to upload voice note.', 'error');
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
    rows.push(
      rowBtn(
        `<i class="fas fa-thumbtack ${isPinned ? 'text-slate-400' : 'text-blue-500'} text-sm"></i>`,
        isPinned ? 'Unpin Chat' : 'Pin Chat',
        isPinned ? 'Remove from top of Chats list' : 'Keep this conversation pinned at the top',
        'togglePinChatConversation()',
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
  await update(ref(rtdb, `user_chats/${myUid}/${partnerId}`), { pinned: !currentPinned });
  showToast(!currentPinned ? 'Chat pinned' : 'Chat unpinned', 'success');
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
  await update(ref(rtdb, `user_chats/${myUid}/${partnerId}`), { muted: !currentMuted });
  showToast(!currentMuted ? 'Notifications muted' : 'Notifications unmuted', 'info');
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
  await update(ref(rtdb, `user_chats/${myUid}/${partnerId}`), { unread: !currentUnread });
  showToast(!currentUnread ? 'Marked as unread' : 'Marked as read', 'info');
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

      if (deleteRow && !isBroadcast) {
        await remove(ref(rtdb, `user_chats/${myUid}/${partnerId}`));
      } else if (!isBroadcast) {
        await update(ref(rtdb, `user_chats/${myUid}/${partnerId}`), {
          lastMsg: 'Chat cleared',
          unread: false,
        });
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

    await update(ref(rtdb), {
      [`groups/${groupId}/members/${myUid}`]: null,
      [`groups/${groupId}/admins/${myUid}`]: null,
      [`user_chats/${myUid}/${groupId}`]: null,
    });
    if (appState.currentChatWithId === groupId) {
      closeChat();
    }
    showToast('Left group conversation', 'info');
  });
}
