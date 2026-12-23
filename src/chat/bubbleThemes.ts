import { showToast } from '../components/toast';
import { escapeHtml } from '../utils/sanitize';

export interface ChatBubbleThemeOption {
  id: string;
  name: string;
  /** Outgoing bubble preview background */
  outBg: string;
  /** Outgoing bubble preview text color */
  outText: string;
  /** Outgoing bubble preview border color */
  outBorder: string;
  /** Incoming (partner) bubble preview background */
  inBg: string;
  /** Incoming (partner) bubble preview text color */
  inText: string;
  /** Incoming (partner) bubble preview border color */
  inBorder: string;
  /** Swatch chip background for Settings row */
  previewBg: string;
  /** Accent hex used in SVG ears/decorations */
  accent: string;
}

export const CHAT_BUBBLE_THEME_STORAGE_KEY = 'syphra_chat_bubble_theme';

export const CHAT_BUBBLE_THEMES: ChatBubbleThemeOption[] = [
  {
    id: 'default',
    name: 'Default',
    outBg: '#2563eb',
    outText: '#ffffff',
    outBorder: 'transparent',
    inBg: 'var(--sy-surface)',
    inText: 'var(--sy-text)',
    inBorder: 'var(--sy-border)',
    previewBg: '#2563eb',
    accent: '#2563eb',
  },
  {
    id: 'capybara',
    name: 'Capybara',
    outBg: '#d9a066',
    outText: '#3b210e',
    outBorder: '#8c5327',
    inBg: '#f6e4cc',
    inText: '#3b210e',
    inBorder: '#b07b48',
    previewBg: 'linear-gradient(135deg, #d9a066 0%, #c07f42 100%)',
    accent: '#8c5327',
  },
  {
    id: 'frog',
    name: 'Frog',
    outBg: '#16a34a',
    outText: '#f0fdf4',
    outBorder: '#14532d',
    inBg: '#dcfce7',
    inText: '#14532d',
    inBorder: '#22c55e',
    previewBg: 'linear-gradient(135deg, #22c55e 0%, #15803d 100%)',
    accent: '#15803d',
  },
  {
    id: 'catdog',
    name: 'Cat & Dog',
    outBg: '#fef3c7',
    outText: '#451a03',
    outBorder: '#d97706',
    inBg: '#dbeafe',
    inText: '#1e3a8a',
    inBorder: '#60a5fa',
    previewBg: 'linear-gradient(135deg, #fbbf24 0%, #60a5fa 100%)',
    accent: '#f59e0b',
  },
  {
    id: 'bear',
    name: 'Bear',
    outBg: '#9c6644',
    outText: '#fff8f0',
    outBorder: '#582f0e',
    inBg: '#ede0d4',
    inText: '#432818',
    inBorder: '#b08968',
    previewBg: 'linear-gradient(135deg, #9c6644 0%, #7f5539 100%)',
    accent: '#7f5539',
  },
  {
    id: 'bunny',
    name: 'Bunny',
    outBg: '#f9a8d4',
    outText: '#500724',
    outBorder: '#ec4899',
    inBg: '#fce7f3',
    inText: '#831843',
    inBorder: '#f472b6',
    previewBg: 'linear-gradient(135deg, #f9a8d4 0%, #f472b6 100%)',
    accent: '#ec4899',
  },
  {
    id: 'shiba',
    name: 'Shiba',
    outBg: '#fb923c',
    outText: '#431407',
    outBorder: '#c2410c',
    inBg: '#ffedd5',
    inText: '#431407',
    inBorder: '#fb923c',
    previewBg: 'linear-gradient(135deg, #fdba74 0%, #f97316 100%)',
    accent: '#ea580c',
  },
  {
    id: 'panda',
    name: 'Panda',
    outBg: '#1e293b',
    outText: '#f8fafc',
    outBorder: '#475569',
    inBg: '#f8fafc',
    inText: '#0f172a',
    inBorder: '#334155',
    previewBg: 'linear-gradient(135deg, #334155 0%, #0f172a 100%)',
    accent: '#1e293b',
  },
  {
    id: 'kitty',
    name: 'Kitty',
    outBg: '#c084fc',
    outText: '#2e1065',
    outBorder: '#7e22ce',
    inBg: '#f3e8ff',
    inText: '#3b0764',
    inBorder: '#a855f7',
    previewBg: 'linear-gradient(135deg, #d8b4fe 0%, #a855f7 100%)',
    accent: '#9333ea',
  },
  {
    id: 'duck',
    name: 'Duck',
    outBg: '#facc15',
    outText: '#422006',
    outBorder: '#ca8a04',
    inBg: '#fef9c3',
    inText: '#422006',
    inBorder: '#eab308',
    previewBg: 'linear-gradient(135deg, #fde047 0%, #eab308 100%)',
    accent: '#ea580c',
  },
  {
    id: 'penguin',
    name: 'Penguin',
    outBg: '#0284c7',
    outText: '#f0f9ff',
    outBorder: '#075985',
    inBg: '#e0f2fe',
    inText: '#0c4a6e',
    inBorder: '#38bdf8',
    previewBg: 'linear-gradient(135deg, #38bdf8 0%, #0284c7 100%)',
    accent: '#0369a1',
  },
  {
    id: 'dino',
    name: 'Dino',
    outBg: '#65a30d',
    outText: '#f7fee7',
    outBorder: '#365314',
    inBg: '#ecfccb',
    inText: '#365314',
    inBorder: '#84cc16',
    previewBg: 'linear-gradient(135deg, #a3e635 0%, #65a30d 100%)',
    accent: '#4d7c0f',
  },
  {
    id: 'cloudpup',
    name: 'Cloud Pup',
    outBg: '#7dd3fc',
    outText: '#082f49',
    outBorder: '#0284c7',
    inBg: '#f0f9ff',
    inText: '#0c4a6e',
    inBorder: '#7dd3fc',
    previewBg: 'linear-gradient(135deg, #bae6fd 0%, #38bdf8 100%)',
    accent: '#0ea5e9',
  },
  {
    id: 'axolotl',
    name: 'Axolotl',
    outBg: '#fb7185',
    outText: '#4c0519',
    outBorder: '#be123c',
    inBg: '#ffe4e6',
    inText: '#881337',
    inBorder: '#fb7185',
    previewBg: 'linear-gradient(135deg, #fda4af 0%, #f43f5e 100%)',
    accent: '#e11d48',
  },
  {
    id: 'queen',
    name: 'Queen',
    outBg: 'linear-gradient(135deg, #ec4899 0%, #c026d3 55%, #db2777 100%)',
    outText: '#fff5fb',
    outBorder: '#facc15',
    inBg: 'linear-gradient(135deg, #fff1f2 0%, #fce7f3 55%, #fae8ff 100%)',
    inText: '#701a75',
    inBorder: '#f472b6',
    previewBg: 'linear-gradient(135deg, #facc15 0%, #ec4899 52%, #a855f7 100%)',
    accent: '#f43f5e',
  },
];

let pendingBubbleThemeId: string | null = null;

/**
 * Returns crisp, lightweight inline SVG cartoon ears / peeking mascot art
 * placed gently on top of chat bubbles when a cartoon theme is active.
 */
export function getBubbleThemeCornerSvg(themeId: string, side: 'out' | 'in'): string {
  const id = getChatBubbleThemeById(themeId).id;
  if (id === 'default') return '';

  const flip = side === 'in' ? ' style="transform:scaleX(-1)"' : '';

  switch (id) {
    case 'capybara':
      return side === 'out'
        ? `<svg class="sy-bubble-mascot sy-bubble-mascot-out" viewBox="0 0 46 20" width="42" height="18" aria-hidden="true">
            <ellipse cx="12" cy="14" rx="5" ry="4" fill="#c08048" stroke="#7c471f" stroke-width="1.4"/>
            <ellipse cx="29" cy="14" rx="5" ry="4" fill="#c08048" stroke="#7c471f" stroke-width="1.4"/>
            <ellipse cx="20.5" cy="13.5" rx="11" ry="8" fill="#d9a066" stroke="#7c471f" stroke-width="1.4"/>
            <circle cx="16.5" cy="12" r="1.4" fill="#3b210e"/>
            <circle cx="24.5" cy="12" r="1.4" fill="#3b210e"/>
            <ellipse cx="20.5" cy="15.2" rx="3.4" ry="2.2" fill="#9c6644"/>
            <circle cx="20.5" cy="4.8" r="3.1" fill="#f97316" stroke="#9a3412" stroke-width="1.1"/>
            <path d="M20.5 2 L22.5 0.6" stroke="#16a34a" stroke-width="1.4" stroke-linecap="round"/>
          </svg>`
        : `<svg class="sy-bubble-mascot sy-bubble-mascot-in" viewBox="0 0 36 18" width="32" height="16" aria-hidden="true">
            <ellipse cx="10" cy="12" rx="4.5" ry="4" fill="#b07b48" stroke="#7c471f" stroke-width="1.3"/>
            <ellipse cx="26" cy="12" rx="4.5" ry="4" fill="#b07b48" stroke="#7c471f" stroke-width="1.3"/>
            <circle cx="18" cy="12" r="8" fill="#e6c39c" stroke="#7c471f" stroke-width="1.3"/>
            <circle cx="15" cy="11.5" r="1.2" fill="#3b210e"/>
            <circle cx="21" cy="11.5" r="1.2" fill="#3b210e"/>
          </svg>`;

    case 'frog':
      return `<svg class="sy-bubble-mascot ${side === 'out' ? 'sy-bubble-mascot-out' : 'sy-bubble-mascot-in'}" viewBox="0 0 54 18" width="46" height="16" aria-hidden="true">
        <circle cx="11" cy="10" r="7" fill="${side === 'out' ? '#16a34a' : '#22c55e'}" stroke="#14532d" stroke-width="1.5"/>
        <circle cx="11" cy="9.5" r="3.6" fill="#ffffff"/>
        <circle cx="11.6" cy="9.5" r="1.9" fill="#0f172a"/>
        <circle cx="43" cy="10" r="7" fill="${side === 'out' ? '#16a34a' : '#22c55e'}" stroke="#14532d" stroke-width="1.5"/>
        <circle cx="43" cy="9.5" r="3.6" fill="#ffffff"/>
        <circle cx="42.4" cy="9.5" r="1.9" fill="#0f172a"/>
      </svg>`;

    case 'catdog':
      return side === 'out'
        ? `<svg class="sy-bubble-mascot sy-bubble-mascot-out" viewBox="0 0 42 20" width="38" height="18" aria-hidden="true">
            <path d="M8 17 L10 5 L18 11 L26 11 L32 5 L34 17 Z" fill="#fb923c" stroke="#9a3412" stroke-width="1.4" stroke-linejoin="round"/>
            <circle cx="16.5" cy="14" r="1.4" fill="#451a03"/>
            <circle cx="25.5" cy="14" r="1.4" fill="#451a03"/>
            <circle cx="21" cy="16" r="1.1" fill="#ec4899"/>
          </svg>`
        : `<svg class="sy-bubble-mascot sy-bubble-mascot-in" viewBox="0 0 44 20" width="40" height="18" aria-hidden="true">
            <ellipse cx="9" cy="13" rx="5.5" ry="6.5" transform="rotate(-18 9 13)" fill="#60a5fa" stroke="#1e3a8a" stroke-width="1.3"/>
            <ellipse cx="35" cy="13" rx="5.5" ry="6.5" transform="rotate(18 35 13)" fill="#60a5fa" stroke="#1e3a8a" stroke-width="1.3"/>
            <ellipse cx="22" cy="13" rx="11" ry="8" fill="#93c5fd" stroke="#1e3a8a" stroke-width="1.3"/>
            <circle cx="18" cy="12" r="1.4" fill="#1e3a8a"/>
            <circle cx="26" cy="12" r="1.4" fill="#1e3a8a"/>
            <ellipse cx="22" cy="15.2" rx="2.4" ry="1.6" fill="#1e3a8a"/>
          </svg>`;

    case 'bear':
      return `<svg class="sy-bubble-mascot ${side === 'out' ? 'sy-bubble-mascot-out' : 'sy-bubble-mascot-in'}" viewBox="0 0 48 18" width="42" height="16" aria-hidden="true">
        <circle cx="11" cy="10" r="6.5" fill="${side === 'out' ? '#9c6644' : '#b08968'}" stroke="#582f0e" stroke-width="1.4"/>
        <circle cx="11" cy="10" r="3.1" fill="#ddb892"/>
        <circle cx="37" cy="10" r="6.5" fill="${side === 'out' ? '#9c6644' : '#b08968'}" stroke="#582f0e" stroke-width="1.4"/>
        <circle cx="37" cy="10" r="3.1" fill="#ddb892"/>
      </svg>`;

    case 'bunny':
      return `<svg class="sy-bubble-mascot ${side === 'out' ? 'sy-bubble-mascot-out' : 'sy-bubble-mascot-in'}" viewBox="0 0 44 22" width="38" height="19" aria-hidden="true"${flip}>
        <ellipse cx="14" cy="11" rx="5" ry="9.5" transform="rotate(-12 14 11)" fill="${side === 'out' ? '#f9a8d4' : '#fce7f3'}" stroke="#db2777" stroke-width="1.4"/>
        <ellipse cx="14" cy="11.5" rx="2.4" ry="6" transform="rotate(-12 14 11.5)" fill="#fbcfe8"/>
        <ellipse cx="30" cy="11" rx="5" ry="9.5" transform="rotate(12 30 11)" fill="${side === 'out' ? '#f9a8d4' : '#fce7f3'}" stroke="#db2777" stroke-width="1.4"/>
        <ellipse cx="30" cy="11.5" rx="2.4" ry="6" transform="rotate(12 30 11.5)" fill="#fbcfe8"/>
      </svg>`;

    case 'shiba':
      return `<svg class="sy-bubble-mascot ${side === 'out' ? 'sy-bubble-mascot-out' : 'sy-bubble-mascot-in'}" viewBox="0 0 46 18" width="40" height="16" aria-hidden="true">
        <path d="M5 17 L11 3 L20 14 Z" fill="${side === 'out' ? '#fb923c' : '#fdba74'}" stroke="#9a3412" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M9 15 L11.5 7 L16 14 Z" fill="#fef3c7"/>
        <path d="M41 17 L35 3 L26 14 Z" fill="${side === 'out' ? '#fb923c' : '#fdba74'}" stroke="#9a3412" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M37 15 L34.5 7 L30 14 Z" fill="#fef3c7"/>
      </svg>`;

    case 'panda':
      return `<svg class="sy-bubble-mascot ${side === 'out' ? 'sy-bubble-mascot-out' : 'sy-bubble-mascot-in'}" viewBox="0 0 48 18" width="42" height="16" aria-hidden="true">
        <circle cx="11" cy="10" r="6.5" fill="#0f172a" stroke="#334155" stroke-width="1.3"/>
        <circle cx="37" cy="10" r="6.5" fill="#0f172a" stroke="#334155" stroke-width="1.3"/>
        <circle cx="24" cy="11" r="2.2" fill="#16a34a"/>
      </svg>`;

    case 'kitty':
      return `<svg class="sy-bubble-mascot ${side === 'out' ? 'sy-bubble-mascot-out' : 'sy-bubble-mascot-in'}" viewBox="0 0 48 18" width="42" height="16" aria-hidden="true">
        <path d="M6 17 L10 3 L20 13 Z" fill="${side === 'out' ? '#c084fc' : '#f3e8ff'}" stroke="#7e22ce" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M42 17 L38 3 L28 13 Z" fill="${side === 'out' ? '#c084fc' : '#f3e8ff'}" stroke="#7e22ce" stroke-width="1.4" stroke-linejoin="round"/>
        <circle cx="37" cy="12" r="3" fill="#f472b6" stroke="#9d174d" stroke-width="1"/>
      </svg>`;

    case 'duck':
      return `<svg class="sy-bubble-mascot ${side === 'out' ? 'sy-bubble-mascot-out' : 'sy-bubble-mascot-in'}" viewBox="0 0 40 18" width="34" height="16" aria-hidden="true">
        <path d="M16 14 Q14 4 20 7 Q23 2 25 9 Q28 5 27 14 Z" fill="${side === 'out' ? '#facc15' : '#fde047'}" stroke="#ca8a04" stroke-width="1.3" stroke-linejoin="round"/>
        <ellipse cx="20" cy="15" rx="5.5" ry="2.6" fill="#f97316" stroke="#9a3412" stroke-width="1"/>
      </svg>`;

    case 'penguin':
      return `<svg class="sy-bubble-mascot ${side === 'out' ? 'sy-bubble-mascot-out' : 'sy-bubble-mascot-in'}" viewBox="0 0 42 18" width="38" height="16" aria-hidden="true">
        <ellipse cx="21" cy="13" rx="12" ry="7.5" fill="${side === 'out' ? '#075985' : '#0284c7'}" stroke="#0c4a6e" stroke-width="1.3"/>
        <ellipse cx="17" cy="13" rx="4" ry="4" fill="#ffffff"/>
        <ellipse cx="25" cy="13" rx="4" ry="4" fill="#ffffff"/>
        <circle cx="17.5" cy="12.5" r="1.4" fill="#0f172a"/>
        <circle cx="24.5" cy="12.5" r="1.4" fill="#0f172a"/>
        <path d="M18.5 15 L23.5 15 L21 17.6 Z" fill="#f59e0b"/>
      </svg>`;

    case 'dino':
      return `<svg class="sy-bubble-mascot ${side === 'out' ? 'sy-bubble-mascot-out' : 'sy-bubble-mascot-in'}" viewBox="0 0 56 16" width="48" height="14" aria-hidden="true">
        <path d="M6 15 L12 5 L18 15 Z" fill="#4d7c0f" stroke="#365314" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M22 15 L28 3 L34 15 Z" fill="#84cc16" stroke="#365314" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M38 15 L44 5 L50 15 Z" fill="#4d7c0f" stroke="#365314" stroke-width="1.2" stroke-linejoin="round"/>
      </svg>`;

    case 'cloudpup':
      return `<svg class="sy-bubble-mascot ${side === 'out' ? 'sy-bubble-mascot-out' : 'sy-bubble-mascot-in'}" viewBox="0 0 48 18" width="42" height="16" aria-hidden="true">
        <circle cx="14" cy="12" r="5.5" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.3"/>
        <circle cx="24" cy="9" r="7" fill="#ffffff" stroke="#0284c7" stroke-width="1.3"/>
        <circle cx="34" cy="12" r="5.5" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.3"/>
        <circle cx="21.5" cy="10" r="1.2" fill="#0c4a6e"/>
        <circle cx="26.5" cy="10" r="1.2" fill="#0c4a6e"/>
      </svg>`;

    case 'axolotl':
      return `<svg class="sy-bubble-mascot ${side === 'out' ? 'sy-bubble-mascot-out' : 'sy-bubble-mascot-in'}" viewBox="0 0 56 18" width="48" height="16" aria-hidden="true">
        <path d="M12 14 L3 7 M12 12 L2 12 M12 10 L5 16" stroke="#e11d48" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M44 14 L53 7 M44 12 L54 12 M44 10 L51 16" stroke="#e11d48" stroke-width="2.4" stroke-linecap="round"/>
        <ellipse cx="28" cy="13" rx="14" ry="7" fill="${side === 'out' ? '#fda4af' : '#ffe4e6'}" stroke="#be123c" stroke-width="1.2"/>
        <circle cx="23" cy="12.5" r="1.4" fill="#4c0519"/>
        <circle cx="33" cy="12.5" r="1.4" fill="#4c0519"/>
      </svg>`;

    case 'queen':
      return `<svg class="sy-bubble-mascot sy-bubble-mascot-queen ${side === 'out' ? 'sy-bubble-mascot-out' : 'sy-bubble-mascot-in'}" viewBox="0 0 74 24" width="66" height="22" aria-hidden="true">
        <path d="M8 10 L10 5 L12 10 L16 11 L12 13 L10 17 L8 13 L4 11 Z" fill="#fde047" stroke="#ca8a04" stroke-width="0.9"/>
        <path d="M23 19 L21 8 L29 14 L37 4 L45 14 L53 8 L51 19 Z" fill="url(#syQueenGold)" stroke="#92400e" stroke-width="1.3" stroke-linejoin="round"/>
        <defs><linearGradient id="syQueenGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fef08a"/><stop offset="50%" stop-color="#facc15"/><stop offset="100%" stop-color="#f59e0b"/></linearGradient></defs>
        <circle cx="21" cy="7.5" r="2.2" fill="#f472b6" stroke="#9d174d" stroke-width="0.9"/>
        <circle cx="37" cy="3.8" r="2.6" fill="#ec4899" stroke="#831843" stroke-width="0.9"/>
        <circle cx="53" cy="7.5" r="2.2" fill="#f472b6" stroke="#9d174d" stroke-width="0.9"/>
        <circle cx="37" cy="15" r="1.9" fill="#f43f5e"/>
        <circle cx="29" cy="16" r="1.3" fill="#fff"/>
        <circle cx="45" cy="16" r="1.3" fill="#fff"/>
        <path d="M62 12 C62 9.5 58 9.5 58 12.2 C58 14.5 62 17 62 17 C62 17 66 14.5 66 12.2 C66 9.5 62 9.5 62 12 Z" fill="#fb7185" stroke="#be123c" stroke-width="0.9"/>
        <circle cx="15" cy="17.5" r="2.1" fill="#f9a8d4" stroke="#db2777" stroke-width="0.8"/>
        <circle cx="69" cy="7" r="1.6" fill="#fde047"/>
      </svg>`;

    default:
      return '';
  }
}

export function getChatBubbleThemeById(id?: string | null): ChatBubbleThemeOption {
  const clean = (id || '').trim();
  return CHAT_BUBBLE_THEMES.find((t) => t.id === clean) || CHAT_BUBBLE_THEMES[0];
}

export function getSavedChatBubbleThemeId(): string {
  try {
    const saved = localStorage.getItem(CHAT_BUBBLE_THEME_STORAGE_KEY);
    return getChatBubbleThemeById(saved).id;
  } catch {
    return 'default';
  }
}

export function saveChatBubbleThemeId(id: string): string {
  const resolved = getChatBubbleThemeById(id).id;
  try {
    localStorage.setItem(CHAT_BUBBLE_THEME_STORAGE_KEY, resolved);
  } catch {
    // ignore storage quota errors
  }
  applyChatBubbleThemeToDocument(resolved);
  return resolved;
}

export function applyChatBubbleThemeToDocument(id?: string | null): void {
  const resolved = getChatBubbleThemeById(id ?? getSavedChatBubbleThemeId()).id;
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.setAttribute('data-bubble-theme', resolved);
  }
  syncBubbleThemeSettingsLabel(resolved);
}

export function syncBubbleThemeSettingsLabel(id?: string | null): void {
  const theme = getChatBubbleThemeById(id ?? getSavedChatBubbleThemeId());
  const labelEl = document.getElementById('settings-bubble-theme-label');
  if (labelEl) labelEl.textContent = theme.name;
  const dotEl = document.getElementById('settings-bubble-theme-swatch');
  if (dotEl) dotEl.style.background = theme.previewBg;
}

function updateBubbleThemePreviewDom(themeId: string): void {
  const theme = getChatBubbleThemeById(themeId);
  const previewRoot = document.getElementById('bubble-theme-preview-stage');
  if (previewRoot) {
    previewRoot.setAttribute('data-bubble-theme', theme.id);
    const inSlot = previewRoot.querySelector<HTMLElement>('[data-preview-mascot-in]');
    const outSlot = previewRoot.querySelector<HTMLElement>('[data-preview-mascot-out]');
    if (inSlot) inSlot.innerHTML = getBubbleThemeCornerSvg(theme.id, 'in');
    if (outSlot) outSlot.innerHTML = getBubbleThemeCornerSvg(theme.id, 'out');
  }
  const activeNameEl = document.getElementById('bubble-theme-preview-name');
  if (activeNameEl) activeNameEl.textContent = theme.name;

  document.querySelectorAll<HTMLElement>('[data-bubble-theme-choice]').forEach((card) => {
    const isSelected = card.dataset.bubbleThemeChoice === theme.id;
    card.classList.toggle('is-selected', isSelected);
    card.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
    const checkEl = card.querySelector<HTMLElement>('[data-bubble-theme-check]');
    if (checkEl) checkEl.classList.toggle('hidden', !isSelected);
  });

  const saveBtn = document.getElementById('btn-save-bubble-theme') as HTMLButtonElement | null;
  if (saveBtn) {
    const hasChanged = theme.id !== getSavedChatBubbleThemeId();
    saveBtn.disabled = false;
    saveBtn.classList.toggle('text-blue-500', hasChanged);
    saveBtn.classList.toggle('text-[var(--sy-text-muted)]', !hasChanged);
  }
}

export function renderBubbleThemeGrid(): void {
  const grid = document.getElementById('bubble-theme-grid');
  if (!grid) return;
  const currentId = pendingBubbleThemeId || getSavedChatBubbleThemeId();

  grid.innerHTML = CHAT_BUBBLE_THEMES.map((t) => {
    const selected = t.id === currentId;
    const miniMascot = getBubbleThemeCornerSvg(t.id, 'out');
    return `
      <button
        type="button"
        data-bubble-theme-choice="${escapeHtml(t.id)}"
        aria-pressed="${selected ? 'true' : 'false'}"
        onclick="selectPreviewBubbleTheme('${escapeHtml(t.id)}')"
        class="sy-bubble-choice-card ${selected ? 'is-selected' : ''} flex flex-col items-center gap-2 pt-4 pb-2.5 px-2 rounded-2xl transition active:scale-95"
      >
        <div class="relative w-full flex flex-col gap-1 items-stretch">
          <div class="self-start w-[66%] h-4 rounded-full" style="background:${t.inBg}; border:1.5px solid ${t.inBorder}"></div>
          <div class="relative self-end w-[82%] h-7 rounded-2xl flex items-center justify-center" style="background:${t.outBg}; border:1.5px solid ${t.outBorder}; color:${t.outText}">
            <span class="text-[9.5px] font-extrabold tracking-tight truncate">Hi!</span>
            ${miniMascot ? `<span class="pointer-events-none absolute -top-3.5 right-0.5 scale-[0.72] origin-bottom-right">${miniMascot}</span>` : ''}
            <span data-bubble-theme-check class="${selected ? '' : 'hidden'} absolute -bottom-1.5 -right-1 w-4 h-4 rounded-full bg-blue-600 text-white text-[8px] flex items-center justify-center shadow ring-2 ring-[var(--sy-bg)]">
              <i class="fas fa-check"></i>
            </span>
          </div>
        </div>
        <span class="text-[11px] font-bold text-[var(--sy-text)] truncate w-full text-center mt-0.5">${escapeHtml(t.name)}</span>
      </button>`;
  }).join('');

  updateBubbleThemePreviewDom(currentId);
}

export function openChatBubbleThemePage(): void {
  pendingBubbleThemeId = getSavedChatBubbleThemeId();
  renderBubbleThemeGrid();
  document.getElementById('screen-chat-bubble-themes')?.classList.remove('hidden');
}

export function closeChatBubbleThemePage(): void {
  pendingBubbleThemeId = null;
  document.getElementById('screen-chat-bubble-themes')?.classList.add('hidden');
}

export function selectPreviewBubbleTheme(themeId: string): void {
  const resolved = getChatBubbleThemeById(themeId).id;
  pendingBubbleThemeId = resolved;
  updateBubbleThemePreviewDom(resolved);

  const stage = document.getElementById('bubble-theme-preview-stage');
  if (stage) {
    stage.querySelectorAll<HTMLElement>('.sy-preview-out-bubble, .sy-preview-in-bubble').forEach((el) => {
      el.classList.remove('sy-msg-enter');
      void el.offsetWidth;
      el.classList.add('sy-msg-enter');
    });
  }
}

export function saveSelectedChatBubbleTheme(): void {
  const chosen = pendingBubbleThemeId || getSavedChatBubbleThemeId();
  const saved = saveChatBubbleThemeId(chosen);
  const meta = getChatBubbleThemeById(saved);
  pendingBubbleThemeId = null;
  document.getElementById('screen-chat-bubble-themes')?.classList.add('hidden');

  // Re-apply cartoon mascots inside currently open chat room so existing messages update immediately
  document.querySelectorAll<HTMLElement>('[data-chat-bubble-mascot-slot]').forEach((slot) => {
    const side = slot.dataset.chatBubbleMascotSlot === 'in' ? 'in' : 'out';
    slot.innerHTML = getBubbleThemeCornerSvg(saved, side);
  });

  showToast(`Bubble style set to ${meta.name}`, 'success');
}
