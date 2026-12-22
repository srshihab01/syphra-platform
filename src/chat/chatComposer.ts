import { appState } from '../app/state';
import { closeBottomSheet, openBottomSheet } from '../components/bottomSheet';
import { showToast } from '../components/toast';
import { openSafeFilePicker } from '../utils/media';
import { buildAvatarFallback, escapeHtml, sanitizeUrl } from '../utils/sanitize';
import { fetchResolvedShareChats, sendRichChatMessage } from './chat';

const RECENT_EMOJIS_KEY = 'syphra_recent_emojis_v1';

interface EmojiCategory {
  id: string;
  icon: string;
  label: string;
  emojis: string[];
}

const EMOJI_CATEGORIES: ReadonlyArray<EmojiCategory> = [
  {
    id: 'smileys',
    icon: 'far fa-smile',
    label: 'Smileys',
    emojis: [
      '😂', '😘', '❤️', '😍', '😊', '😁', '👍', '☺️',
      '😔', '😄', '😭', '💋', '😒', '😳', '😜', '🙈',
      '😉', '😃', '😢', '😝', '😱', '😡', '😏', '😞',
      '😅', '😚', '🙊', '😌', '😀', '😋', '😆', '👌',
      '😐', '🙁', '🥹', '🤣', '🥰', '😇', '😎', '🤩',
      '🥳', '🥺', '🤔', '🤗', '🤭', '🫡', '😴', '🤯',
    ],
  },
  {
    id: 'animals',
    icon: 'fas fa-cat',
    label: 'Animals',
    emojis: [
      '🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼',
      '🐨', '🐯', '🦁', '🐮', '🐷', '🐸', '🐵', '🙈',
      '🐥', '🦆', '🦉', '🦋', '🐢', '🐬', '🐳', '🐾',
    ],
  },
  {
    id: 'food',
    icon: 'fas fa-apple-alt',
    label: 'Food',
    emojis: [
      '🍕', '🍔', '🍟', '🌭', '🍿', '🍣', '🍜', '🍰',
      '🧁', '🍩', '🍪', '🍫', '☕', '🧋', '🍓', '🥭',
      '🍉', '🥑', '🍌', '🍎', '🍇', '🍒', '🥐', '🍦',
    ],
  },
  {
    id: 'activities',
    icon: 'fas fa-basketball-ball',
    label: 'Activities',
    emojis: [
      '⚽', '🏀', '🏈', '🎾', '🏏', '🎮', '🎲', '🎧',
      '🎸', '🎤', '🎬', '🎨', '🏆', '🎯', '🎉', '🎊',
      '✨', '🔥', '💫', '🚀', '💯', '💖', '🎁', '🎈',
    ],
  },
  {
    id: 'travel',
    icon: 'fas fa-car',
    label: 'Travel',
    emojis: [
      '🚗', '✈️', '🚆', '🚢', '🛵', '🏍️', '🏠', '🌆',
      '🌉', '🌄', '🌅', '🌙', '⭐', '☁️', '🌈', '🌊',
      '🏖️', '⛰️', '🌲', '🗺️', '📍', '🧭', '⏱️', '📸',
    ],
  },
  {
    id: 'objects',
    icon: 'far fa-lightbulb',
    label: 'Objects',
    emojis: [
      '💡', '📱', '💻', '⌚', '🎵', '📚', '📝', '📌',
      '🔑', '❤️‍🔥', '💎', '👑', '🌹', '🌸', '🌻', '🍀',
      '🙏', '👏', '🤝', '💪', '✌️', '🫶', '✅', '⚡',
    ],
  },
];

const CURATED_GIFS: ReadonlyArray<{ id: string; label: string; emoji: string; gradient: string }> = [
  { id: 'gif_love', label: 'Sending Love', emoji: '💖', gradient: 'linear-gradient(135deg, #ec4899, #9333ea)' },
  { id: 'gif_haha', label: 'ROFL', emoji: '🤣', gradient: 'linear-gradient(135deg, #f59e0b, #ea580c)' },
  { id: 'gif_fire', label: 'On Fire', emoji: '🔥', gradient: 'linear-gradient(135deg, #ef4444, #f97316)' },
  { id: 'gif_party', label: 'Celebrate', emoji: '🥳', gradient: 'linear-gradient(135deg, #3b82f6, #8b5cf6)' },
  { id: 'gif_clap', label: 'Bravo', emoji: '👏', gradient: 'linear-gradient(135deg, #10b981, #0d9488)' },
  { id: 'gif_cry', label: 'Emotional', emoji: '🥹', gradient: 'linear-gradient(135deg, #6366f1, #38bdf8)' },
  { id: 'gif_cool', label: 'Too Cool', emoji: '😎', gradient: 'linear-gradient(135deg, #0f172a, #2563eb)' },
  { id: 'gif_shock', label: 'Whoa!', emoji: '🤯', gradient: 'linear-gradient(135deg, #db2777, #f43f5e)' },
  { id: 'gif_wave', label: 'Hey There', emoji: '👋', gradient: 'linear-gradient(135deg, #0ea5e9, #14b8a6)' },
  { id: 'gif_hug', label: 'Big Hug', emoji: '🤗', gradient: 'linear-gradient(135deg, #d946ef, #ec4899)' },
  { id: 'gif_heart_eyes', label: 'Obsessed', emoji: '😍', gradient: 'linear-gradient(135deg, #e11d48, #f59e0b)' },
  { id: 'gif_sleep', label: 'Goodnight', emoji: '😴', gradient: 'linear-gradient(135deg, #312e81, #4f46e5)' },
];

const CURATED_STICKERS: ReadonlyArray<{ emoji: string; label: string }> = [
  { emoji: '😻', label: 'Love Cat' },
  { emoji: '🥰', label: 'Heart Face' },
  { emoji: '🔥', label: 'Fire' },
  { emoji: '🥺', label: 'Please' },
  { emoji: '😂', label: 'Laughing' },
  { emoji: '🫶', label: 'Heart Hands' },
  { emoji: '🎉', label: 'Party' },
  { emoji: '👑', label: 'King' },
  { emoji: '😭', label: 'Crying' },
  { emoji: '🤝', label: 'Deal' },
  { emoji: '🌹', label: 'Rose' },
  { emoji: '☕', label: 'Coffee' },
  { emoji: '💯', label: '100%' },
  { emoji: '😎', label: 'Cool' },
  { emoji: '🚀', label: 'Boost' },
  { emoji: '🤍', label: 'White Heart' },
];

let emojiDrawerOpen = false;
let activeEmojiTab: 'emoji' | 'gifs' | 'stickers' = 'emoji';
let activeEmojiCategory = 'smileys';
let activeAttachTab: 'gallery' | 'file' | 'location' | 'article' | 'contact' = 'gallery';
let galleryExpanded = false;
let sessionGalleryItems: Array<{ url: string; type: 'image' | 'video'; name: string }> = [];

// Article Undo / Redo state
let articleUndoStack: string[] = [];
let articleRedoStack: string[] = [];
let articleBoldMode = false;

function readRecentEmojis(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_EMOJIS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 24) : [];
  } catch {
    return [];
  }
}

function pushRecentEmoji(emoji: string): void {
  const next = [emoji, ...readRecentEmojis().filter((e) => e !== emoji)].slice(0, 24);
  try {
    localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function isEmojiDrawerOpen(): boolean {
  return emojiDrawerOpen;
}

export function closeChatEmojiDrawer(): void {
  emojiDrawerOpen = false;
  document.getElementById('chat-emoji-drawer')?.classList.add('hidden');
  const icon = document.getElementById('chat-emoji-toggle-icon');
  if (icon) {
    icon.className = 'far fa-smile text-[22px]';
  }
}

export function toggleChatEmojiDrawer(): void {
  const drawer = document.getElementById('chat-emoji-drawer');
  if (!drawer) return;
  if (emojiDrawerOpen) {
    closeChatEmojiDrawer();
    (document.getElementById('msg-input') as HTMLTextAreaElement | null)?.focus();
    return;
  }
  emojiDrawerOpen = true;
  drawer.classList.remove('hidden');
  const icon = document.getElementById('chat-emoji-toggle-icon');
  if (icon) {
    icon.className = 'far fa-keyboard text-[20px]';
  }
  renderEmojiDrawerContent();
}

export function switchEmojiDrawerTab(tab: 'emoji' | 'gifs' | 'stickers'): void {
  activeEmojiTab = tab;
  document.querySelectorAll<HTMLButtonElement>('[data-emoji-drawer-tab]').forEach((btn) => {
    const isActive = btn.dataset.emojiDrawerTab === tab;
    btn.classList.toggle('bg-white/15', isActive);
    btn.classList.toggle('text-white', isActive);
    btn.classList.toggle('text-zinc-400', !isActive);
  });
  renderEmojiDrawerContent();
}

export function selectEmojiCategory(catId: string): void {
  activeEmojiCategory = catId;
  activeEmojiTab = 'emoji';
  renderEmojiDrawerContent();
}

export function insertEmojiIntoChatInput(emoji: string): void {
  const input = document.getElementById('msg-input') as HTMLTextAreaElement | null;
  if (!input) return;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  input.value = input.value.slice(0, start) + emoji + input.value.slice(end);
  const pos = start + emoji.length;
  try {
    input.setSelectionRange(pos, pos);
  } catch {
    // ignore selection errors
  }
  pushRecentEmoji(emoji);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

export function backspaceChatInput(): void {
  const input = document.getElementById('msg-input') as HTMLTextAreaElement | null;
  if (!input || !input.value) return;
  const chars = Array.from(input.value);
  chars.pop();
  input.value = chars.join('');
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

export async function sendCuratedGif(gifId: string): Promise<void> {
  const gif = CURATED_GIFS.find((g) => g.id === gifId);
  if (!gif) return;
  closeChatEmojiDrawer();
  await sendRichChatMessage({
    text: gif.label,
    mediaType: 'gif',
    gifId: gif.id,
    gifLabel: gif.label,
    stickerEmoji: gif.emoji,
  });
}

export async function sendCuratedSticker(emoji: string, label: string): Promise<void> {
  closeChatEmojiDrawer();
  await sendRichChatMessage({
    text: label,
    mediaType: 'sticker',
    stickerEmoji: emoji,
    stickerLabel: label,
  });
}

function renderEmojiDrawerContent(): void {
  const body = document.getElementById('chat-emoji-drawer-body');
  const catBar = document.getElementById('chat-emoji-category-bar');
  if (!body) return;

  if (catBar) {
    catBar.classList.toggle('hidden', activeEmojiTab !== 'emoji');
    const recentActive = activeEmojiCategory === 'recent';
    catBar.innerHTML = [
      `<button type="button" onclick="selectEmojiCategory('recent')" aria-label="Recent emojis" class="w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition ${recentActive ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-white'}"><i class="far fa-clock text-sm"></i></button>`,
      ...EMOJI_CATEGORIES.map((c) => {
        const isActive = activeEmojiCategory === c.id;
        return `<button type="button" onclick="selectEmojiCategory('${escapeHtml(c.id)}')" aria-label="${escapeHtml(c.label)}" class="w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition ${isActive ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-white'}"><i class="${c.icon} text-sm"></i></button>`;
      }),
    ].join('');
  }

  if (activeEmojiTab === 'emoji') {
    const recent = readRecentEmojis();
    const list =
      activeEmojiCategory === 'recent'
        ? recent.length > 0
          ? recent
          : EMOJI_CATEGORIES[0].emojis.slice(0, 16)
        : EMOJI_CATEGORIES.find((c) => c.id === activeEmojiCategory)?.emojis || EMOJI_CATEGORIES[0].emojis;

    body.innerHTML = `
      <div class="grid grid-cols-8 gap-1 px-2 py-2">
        ${list
          .map(
            (em) =>
              `<button type="button" onclick="insertEmojiIntoChatInput('${escapeHtml(em)}')" class="h-10 rounded-xl hover:bg-white/10 active:scale-125 transition flex items-center justify-center text-[25px] leading-none">${escapeHtml(em)}</button>`,
          )
          .join('')}
      </div>`;
    return;
  }

  if (activeEmojiTab === 'gifs') {
    body.innerHTML = `
      <div class="grid grid-cols-3 gap-2 p-2.5">
        ${CURATED_GIFS.map(
          (g) => `
            <button type="button" onclick="sendCuratedGif('${escapeHtml(g.id)}')" class="rounded-2xl p-3 flex flex-col items-center justify-center gap-1 text-white shadow-sm active:scale-95 transition min-h-[76px]" style="background:${g.gradient}">
              <span class="text-2xl leading-none sy-gif-bounce">${escapeHtml(g.emoji)}</span>
              <span class="text-[10px] font-extrabold tracking-tight truncate max-w-full">${escapeHtml(g.label)}</span>
            </button>`,
        ).join('')}
      </div>`;
    return;
  }

  body.innerHTML = `
    <div class="grid grid-cols-4 gap-2 p-2.5">
      ${CURATED_STICKERS.map(
        (s) => `
          <button type="button" onclick="sendCuratedSticker('${escapeHtml(s.emoji)}','${escapeHtml(s.label)}')" class="rounded-2xl py-2.5 px-1 bg-white/5 hover:bg-white/10 active:scale-95 transition flex flex-col items-center gap-1">
            <span class="text-[40px] leading-none">${escapeHtml(s.emoji)}</span>
            <span class="text-[9.5px] font-semibold text-zinc-300 truncate max-w-full">${escapeHtml(s.label)}</span>
          </button>`,
      ).join('')}
    </div>`;
}

// --- TELEGRAM ATTACH BOTTOM SHEET (Gallery / File / Location / Article / Contact) ---

export function openChatAttachSheet(tab: 'gallery' | 'file' | 'location' | 'article' | 'contact' = 'gallery'): void {
  closeChatEmojiDrawer();
  activeAttachTab = tab;
  setGalleryExpanded(false);
  openBottomSheet('sheet-chat-attach');
  switchChatAttachTab(tab);
  bindAttachGalleryScrollExpand();
}

export function closeChatAttachSheet(): void {
  setGalleryExpanded(false);
  closeBottomSheet('sheet-chat-attach');
}

export function setGalleryExpanded(expanded: boolean): void {
  galleryExpanded = expanded;
  const sheet = document.getElementById('sheet-chat-attach');
  const panel = document.getElementById('chat-attach-panel');
  const navBar = document.getElementById('chat-attach-bottom-nav');
  const expandedHeader = document.getElementById('chat-gallery-expanded-header');
  const dragHandle = document.getElementById('chat-attach-drag-handle');
  if (!sheet || !panel) return;

  const shouldExpand = expanded && activeAttachTab === 'gallery';
  panel.classList.toggle('is-gallery-expanded', shouldExpand);
  if (navBar) navBar.classList.toggle('hidden', shouldExpand);
  if (expandedHeader) expandedHeader.classList.toggle('hidden', !shouldExpand);
  if (dragHandle) dragHandle.classList.toggle('hidden', shouldExpand);
}

let attachScrollBound = false;
function bindAttachGalleryScrollExpand(): void {
  if (attachScrollBound || typeof document === 'undefined') return;
  const body = document.getElementById('chat-attach-tab-gallery');
  const panel = document.getElementById('chat-attach-panel');
  if (!body || !panel) return;
  attachScrollBound = true;

  let touchStartY = 0;
  body.addEventListener('scroll', () => {
    if (activeAttachTab !== 'gallery') return;
    if (body.scrollTop > 36 && !galleryExpanded) {
      setGalleryExpanded(true);
    } else if (body.scrollTop <= 0 && galleryExpanded) {
      // keep expanded until user pulls down or taps back
    }
  });

  panel.addEventListener(
    'touchstart',
    (ev) => {
      touchStartY = ev.touches[0]?.clientY ?? 0;
    },
    { passive: true },
  );
  panel.addEventListener(
    'touchmove',
    (ev) => {
      if (activeAttachTab !== 'gallery') return;
      const curY = ev.touches[0]?.clientY ?? touchStartY;
      const dy = curY - touchStartY;
      if (dy < -42 && !galleryExpanded) {
        setGalleryExpanded(true);
      } else if (dy > 56 && galleryExpanded && body.scrollTop <= 2) {
        setGalleryExpanded(false);
      }
    },
    { passive: true },
  );
}

export function switchChatAttachTab(tab: 'gallery' | 'file' | 'location' | 'article' | 'contact'): void {
  activeAttachTab = tab;
  if (tab !== 'gallery') setGalleryExpanded(false);

  const tabs: Array<'gallery' | 'file' | 'location' | 'article' | 'contact'> = [
    'gallery',
    'file',
    'location',
    'article',
    'contact',
  ];
  tabs.forEach((t) => {
    document.getElementById(`chat-attach-tab-${t}`)?.classList.toggle('hidden', t !== tab);
    const btn = document.querySelector<HTMLButtonElement>(`[data-attach-nav="${t}"]`);
    if (btn) {
      btn.classList.toggle('bg-blue-500/20', t === tab);
      btn.classList.toggle('text-blue-400', t === tab);
      btn.classList.toggle('text-zinc-300', t !== tab);
    }
  });

  if (tab === 'gallery') renderAttachGalleryGrid();
  else if (tab === 'file') renderAttachFileTab();
  else if (tab === 'contact') void renderAttachContactTab();
}

export function triggerAttachGalleryPicker(accept = 'image/*,video/*', capture?: string): void {
  const input = document.getElementById('chat-file-input') as HTMLInputElement | null;
  if (!input) return;
  input.accept = accept;
  if (capture) input.setAttribute('capture', capture);
  else input.removeAttribute('capture');
  closeChatAttachSheet();
  openSafeFilePicker(input);
}

export function triggerAttachGenericFilePicker(accept = '*/*'): void {
  const input = document.getElementById('chat-generic-file-input') as HTMLInputElement | null;
  if (!input) return;
  input.accept = accept;
  closeChatAttachSheet();
  openSafeFilePicker(input);
}

export function recordSessionGalleryItem(url: string, type: 'image' | 'video', name: string): void {
  if (!url) return;
  sessionGalleryItems = [{ url, type, name }, ...sessionGalleryItems.filter((i) => i.url !== url)].slice(0, 24);
}

function renderAttachGalleryGrid(): void {
  const grid = document.getElementById('chat-attach-gallery-grid');
  if (!grid) return;

  const tiles: string[] = [
    `<button type="button" onclick="triggerAttachGalleryPicker('image/*,video/*','environment')" class="aspect-square relative rounded-lg overflow-hidden bg-zinc-800/90 hover:bg-zinc-700 flex flex-col items-center justify-center gap-1.5 text-white transition active:scale-95">
      <i class="fas fa-camera text-2xl text-white/90"></i>
      <span class="text-[10.5px] font-bold text-white/80">Camera</span>
    </button>`,
    `<button type="button" onclick="triggerAttachGalleryPicker('image/*,video/*')" class="aspect-square relative rounded-lg overflow-hidden bg-gradient-to-br from-blue-600/35 to-indigo-700/40 border border-white/10 hover:opacity-90 flex flex-col items-center justify-center gap-1.5 text-white transition active:scale-95">
      <i class="far fa-images text-2xl text-blue-300"></i>
      <span class="text-[10.5px] font-bold text-blue-100">Pick Media</span>
    </button>`,
  ];

  // Include recent chat media images/videos + session picked media
  const seen = new Set<string>();
  const combined: Array<{ url: string; type: 'image' | 'video' }> = [];
  sessionGalleryItems.forEach((it) => {
    if (!seen.has(it.url)) {
      seen.add(it.url);
      combined.push({ url: it.url, type: it.type });
    }
  });
  const msgImgs = document.querySelectorAll<HTMLImageElement>('#messages-container img[src]');
  msgImgs.forEach((img) => {
    const src = sanitizeUrl(img.src);
    if (src && !seen.has(src)) {
      seen.add(src);
      combined.push({ url: src, type: 'image' });
    }
  });

  combined.slice(0, 16).forEach((item) => {
    const safe = escapeHtml(sanitizeUrl(item.url));
    tiles.push(`
      <button type="button" onclick="sendGalleryQuickItem('${safe}','${item.type}')" class="aspect-square relative rounded-lg overflow-hidden bg-zinc-900 active:scale-95 transition">
        ${
          item.type === 'video'
            ? `<video src="${safe}" muted preload="metadata" class="w-full h-full object-cover pointer-events-none"></video><span class="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-bold"><i class="fas fa-play mr-1"></i>Video</span>`
            : `<img src="${safe}" alt="" loading="lazy" class="w-full h-full object-cover">`
        }
        <span class="absolute top-1.5 right-1.5 w-5 h-5 rounded-full border-2 border-white/90 bg-black/25"></span>
      </button>`);
  });

  grid.innerHTML = tiles.join('');
}

export async function sendGalleryQuickItem(url: string, type: 'image' | 'video'): Promise<void> {
  const safe = sanitizeUrl(url);
  if (!safe) return;
  closeChatAttachSheet();
  await sendRichChatMessage({
    text: type === 'video' ? 'Video' : 'Photo',
    mediaUrl: safe,
    mediaType: type,
  });
}

function getFileBadgeColor(ext: string): string {
  const e = ext.toLowerCase();
  if (['mp4', 'mov', 'webm', 'mkv'].includes(e)) return 'bg-emerald-500';
  if (['pdf'].includes(e)) return 'bg-red-500';
  if (['apk', 'zip', 'rar'].includes(e)) return 'bg-blue-500';
  if (['mp3', 'wav', 'm4a'].includes(e)) return 'bg-violet-500';
  return 'bg-amber-500';
}

function renderAttachFileTab(): void {
  const recentEl = document.getElementById('chat-attach-recent-files');
  if (!recentEl) return;

  const recent = sessionGalleryItems.slice(0, 6);
  if (recent.length === 0) {
    recentEl.innerHTML = `<p class="px-4 py-4 text-xs text-zinc-400 font-semibold text-center">Pick a file above to send it in this chat.</p>`;
    return;
  }

  recentEl.innerHTML = recent
    .map((f) => {
      const ext = (f.name.split('.').pop() || (f.type === 'video' ? 'mp4' : 'jpg')).slice(0, 4);
      const isImg = f.type === 'image';
      return `
        <button type="button" onclick="sendGalleryQuickItem('${escapeHtml(f.url)}','${f.type}')" class="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-white/5 text-left transition">
          ${
            isImg
              ? `<img src="${escapeHtml(f.url)}" alt="" class="w-11 h-11 rounded-lg object-cover shrink-0 bg-zinc-800">`
              : `<span class="w-11 h-11 rounded-lg ${getFileBadgeColor(ext)} text-white text-[11px] font-black flex items-center justify-center uppercase shrink-0">${escapeHtml(ext)}</span>`
          }
          <div class="min-w-0 flex-1">
            <p class="text-[13.5px] font-bold text-white truncate">${escapeHtml(f.name || `media.${ext}`)}</p>
            <p class="text-[11px] text-zinc-400 uppercase">${escapeHtml(ext)}</p>
          </div>
        </button>`;
    })
    .join('');
}

export async function sendCurrentChatLocation(): Promise<void> {
  const btn = document.getElementById('btn-send-current-location') as HTMLButtonElement | null;
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Getting location...';
  }
  const finish = async (lat: number, lng: number, label: string) => {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Send My Current Location';
    }
    closeChatAttachSheet();
    await sendRichChatMessage({
      text: label,
      mediaType: 'location',
      locationLat: lat,
      locationLng: lng,
      locationLabel: label,
    });
  };

  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void finish(pos.coords.latitude, pos.coords.longitude, 'Current Location');
      },
      () => {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Send My Current Location';
        }
        showToast('Location access denied. Pick a place below.', 'warning');
      },
      { timeout: 6000 },
    );
  } else {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Send My Current Location';
    }
    showToast('Location not supported on this device. Pick a place below.', 'warning');
  }
}

export async function sendPresetChatLocation(label: string, lat: number, lng: number): Promise<void> {
  closeChatAttachSheet();
  await sendRichChatMessage({
    text: label,
    mediaType: 'location',
    locationLat: lat,
    locationLng: lng,
    locationLabel: label,
  });
}

// --- ARTICLE COMPOSER (Pic 8 — NO AI button, NO stars, NO locks!) ---

export function trackArticleBodyHistory(): void {
  const body = document.getElementById('chat-article-body') as HTMLTextAreaElement | null;
  if (!body) return;
  const last = articleUndoStack[articleUndoStack.length - 1];
  if (last !== body.value) {
    articleUndoStack.push(body.value);
    if (articleUndoStack.length > 40) articleUndoStack.shift();
    articleRedoStack = [];
  }
}

export function articleUndo(): void {
  const body = document.getElementById('chat-article-body') as HTMLTextAreaElement | null;
  if (!body || articleUndoStack.length <= 1) return;
  const cur = articleUndoStack.pop()!;
  articleRedoStack.push(cur);
  body.value = articleUndoStack[articleUndoStack.length - 1] || '';
}

export function articleRedo(): void {
  const body = document.getElementById('chat-article-body') as HTMLTextAreaElement | null;
  if (!body || articleRedoStack.length === 0) return;
  const next = articleRedoStack.pop()!;
  articleUndoStack.push(next);
  body.value = next;
}

export function applyArticleFormat(fmt: 'bold' | 'list' | 'quote' | 'code' | 'emoji'): void {
  const body = document.getElementById('chat-article-body') as HTMLTextAreaElement | null;
  if (!body) return;
  trackArticleBodyHistory();
  const start = body.selectionStart ?? body.value.length;
  const end = body.selectionEnd ?? body.value.length;
  const sel = body.value.slice(start, end);
  let insert = '';
  if (fmt === 'bold') {
    articleBoldMode = !articleBoldMode;
    insert = sel ? `**${sel}**` : '**text**';
  } else if (fmt === 'list') {
    insert = `\n• ${sel || ''}`;
  } else if (fmt === 'quote') {
    insert = `\n❝ ${sel || ''} ❞`;
  } else if (fmt === 'code') {
    insert = `\n\`\`\`\n${sel || ''}\n\`\`\`\n`;
  } else if (fmt === 'emoji') {
    insert = '✨ ';
  }
  body.value = body.value.slice(0, start) + insert + body.value.slice(end);
  trackArticleBodyHistory();
  body.focus();
}

export async function sendChatArticle(): Promise<void> {
  const titleEl = document.getElementById('chat-article-title') as HTMLInputElement | null;
  const bodyEl = document.getElementById('chat-article-body') as HTMLTextAreaElement | null;
  const title = (titleEl?.value || '').trim();
  const body = (bodyEl?.value || '').trim();
  if (!title && !body) {
    showToast('Write a title or some text first.', 'warning');
    return;
  }
  if (titleEl) titleEl.value = '';
  if (bodyEl) bodyEl.value = '';
  articleUndoStack = [''];
  articleRedoStack = [];
  closeChatAttachSheet();

  await sendRichChatMessage({
    text: title || body.slice(0, 80),
    mediaType: 'article',
    articleTitle: title || 'Article',
    articleBody: body,
  });
}

// --- CONTACT PICKER ---

async function renderAttachContactTab(): Promise<void> {
  const listEl = document.getElementById('chat-attach-contacts-list');
  const myUid = appState.myData?.uid;
  if (!listEl || !myUid) return;
  listEl.innerHTML = `<p class="py-6 text-center text-xs text-zinc-400">Loading contacts...</p>`;

  const chats = await fetchResolvedShareChats(myUid);
  const usersOnly = chats.filter((c) => !c.id.startsWith('-') && c.id !== 'nexgen_broadcast');
  if (usersOnly.length === 0) {
    listEl.innerHTML = `<p class="py-6 text-center text-xs text-zinc-400">No contacts in your chat list yet.</p>`;
    return;
  }

  listEl.innerHTML = usersOnly
    .map(
      (c) => `
        <button type="button" onclick="sendSharedChatContact('${escapeHtml(c.id)}','${escapeHtml(c.name)}','${escapeHtml(c.pfp)}')" class="w-full px-4 py-2.5 flex items-center gap-3 hover:bg-white/5 text-left transition">
          <img src="${escapeHtml(sanitizeUrl(c.pfp, buildAvatarFallback(c.name)))}" alt="" class="w-10 h-10 rounded-full object-cover shrink-0 border border-white/10">
          <div class="min-w-0 flex-1">
            <p class="text-[13.5px] font-bold text-white truncate">${escapeHtml(c.name)}</p>
            <p class="text-[11px] text-zinc-400 truncate">Tap to share contact</p>
          </div>
          <i class="fas fa-paper-plane text-xs text-blue-400 shrink-0"></i>
        </button>`,
    )
    .join('');
}

export async function sendSharedChatContact(uid: string, name: string, pfp: string): Promise<void> {
  closeChatAttachSheet();
  await sendRichChatMessage({
    text: `Contact: ${name}`,
    mediaType: 'contact',
    contactUid: uid,
    contactName: name,
    contactPfp: sanitizeUrl(pfp),
  });
}
