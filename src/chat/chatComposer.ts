import { closeBottomSheet, openBottomSheet } from '../components/bottomSheet';
import { openSafeFilePicker } from '../utils/media';
import { escapeHtml, sanitizeUrl } from '../utils/sanitize';
import { sendRichChatMessage } from './chat';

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
let galleryExpanded = false;
let sessionGalleryItems: Array<{ url: string; type: 'image' | 'video'; name: string }> = [];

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

// --- SIMPLIFIED ATTACH BOTTOM SHEET (Camera | Gallery | File only) ---

export function openChatAttachSheet(): void {
  closeChatEmojiDrawer();
  setGalleryExpanded(false);
  openBottomSheet('sheet-chat-attach');
  renderAttachGalleryGrid();
  bindAttachGalleryScrollExpand();
}

export function closeChatAttachSheet(): void {
  setGalleryExpanded(false);
  closeBottomSheet('sheet-chat-attach');
}

export function setGalleryExpanded(expanded: boolean): void {
  galleryExpanded = expanded;
  const panel = document.getElementById('chat-attach-panel');
  const expandedHeader = document.getElementById('chat-gallery-expanded-header');
  const dragHandle = document.getElementById('chat-attach-drag-handle');
  const quickActions = document.getElementById('chat-attach-quick-actions');
  if (!panel) return;

  panel.classList.toggle('is-gallery-expanded', expanded);
  if (expandedHeader) expandedHeader.classList.toggle('hidden', !expanded);
  if (dragHandle) dragHandle.classList.toggle('hidden', expanded);
  if (quickActions) quickActions.classList.toggle('hidden', expanded);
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
    if (body.scrollTop > 36 && !galleryExpanded && body.children.length > 0) {
      setGalleryExpanded(true);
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
      const curY = ev.touches[0]?.clientY ?? touchStartY;
      const dy = curY - touchStartY;
      const hasTiles = (document.getElementById('chat-attach-gallery-grid')?.children.length || 0) > 0;
      if (dy < -42 && !galleryExpanded && hasTiles) {
        setGalleryExpanded(true);
      } else if (dy > 56 && galleryExpanded && body.scrollTop <= 2) {
        setGalleryExpanded(false);
      }
    },
    { passive: true },
  );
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
  const tab = document.getElementById('chat-attach-tab-gallery');
  if (!grid) return;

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

  if (combined.length === 0) {
    grid.innerHTML = '';
    tab?.classList.add('hidden');
    return;
  }

  tab?.classList.remove('hidden');
  grid.innerHTML = combined
    .slice(0, 18)
    .map((item) => {
      const safe = escapeHtml(sanitizeUrl(item.url));
      return `
        <button type="button" onclick="sendGalleryQuickItem('${safe}','${item.type}')" class="aspect-square relative rounded-lg overflow-hidden bg-zinc-900 active:scale-95 transition">
          ${
            item.type === 'video'
              ? `<video src="${safe}" muted preload="metadata" class="w-full h-full object-cover pointer-events-none"></video><span class="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] font-bold"><i class="fas fa-play mr-1"></i>Video</span>`
              : `<img src="${safe}" alt="" loading="lazy" class="w-full h-full object-cover">`
          }
        </button>`;
    })
    .join('');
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
