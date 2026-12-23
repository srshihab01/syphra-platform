import { escapeHtml } from '../utils/sanitize';
import { getLanguageMeta, SUPPORTED_LANGUAGES } from './languages';
import { getDictionaryForLanguage } from './translations';

const LANG_STORAGE_KEY = 'syphra_lang_v1';
const AUTO_CACHE_PREFIX = 'syphra_i18n_auto_v1_';
let currentLang = 'en';
let observer: MutationObserver | null = null;
let isApplyingDom = false;
let hasAppliedNonEnglish = false;

const originalTextMap = new WeakMap<Node, string>();
const lastWrittenTextMap = new WeakMap<Node, string>();
const originalAttrMap = new WeakMap<Element, Map<string, string>>();
const lastWrittenAttrMap = new WeakMap<Element, Map<string, string>>();

const autoCache = new Map<string, Map<string, string>>();
const pendingQueue = new Set<string>();
const failedLookupSet = new Set<string>();
let autoFlushTimer: ReturnType<typeof setTimeout> | null = null;

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE', 'TEXTAREA']);
const SKIP_CONTAINER_SELECTORS = '[data-i18n-skip], .sy-msg-body, .sy-post-caption, .sy-user-content';

function getAutoCache(lang: string): Map<string, string> {
  let map = autoCache.get(lang);
  if (!map) {
    map = new Map();
    try {
      const raw = localStorage.getItem(`${AUTO_CACHE_PREFIX}${lang}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, string>;
        Object.entries(parsed).forEach(([k, v]) => {
          if (typeof v === 'string' && v.trim()) map!.set(k, v);
        });
      }
    } catch {
      // ignore storage errors
    }
    autoCache.set(lang, map);
  }
  return map;
}

function saveAutoCache(lang: string): void {
  const map = autoCache.get(lang);
  if (!map) return;
  try {
    const obj: Record<string, string> = {};
    let count = 0;
    map.forEach((v, k) => {
      if (count < 2500) {
        obj[k] = v;
        count++;
      }
    });
    localStorage.setItem(`${AUTO_CACHE_PREFIX}${lang}`, JSON.stringify(obj));
  } catch {
    // ignore storage quota
  }
}

function shouldQueueForAutoTranslate(text: string): boolean {
  if (!text || text.length < 2 || text.length > 160) return false;
  if (currentLang === 'en' || currentLang === 'bn-BD' || currentLang === 'bn-IN') return false;
  if (!/[A-Za-z]{2,}/.test(text)) return false;
  if (text.includes('@') || /^https?:\/\//i.test(text) || /^Syphra$/i.test(text)) return false;
  const cache = getAutoCache(currentLang);
  if (cache.has(text)) return false;
  const failKey = `${currentLang}|${text}`;
  if (failedLookupSet.has(failKey)) return false;
  return true;
}

function scheduleAutoFlush(): void {
  if (autoFlushTimer || pendingQueue.size === 0 || currentLang === 'en') return;
  if (typeof fetch === 'undefined') return;
  autoFlushTimer = setTimeout(() => {
    autoFlushTimer = null;
    void flushAutoTranslateQueue();
  }, 180);
}

async function flushAutoTranslateQueue(): Promise<void> {
  const lang = currentLang;
  if (lang === 'en' || lang === 'bn-BD' || lang === 'bn-IN') {
    pendingQueue.clear();
    return;
  }
  const batch = Array.from(pendingQueue).slice(0, 35);
  if (batch.length === 0) return;
  batch.forEach((item) => pendingQueue.delete(item));

  const targetCode = lang.startsWith('zh-') ? lang : lang.split('-')[0];
  const separator = '\n|||\n';
  const joined = batch.join(separator);

  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${encodeURIComponent(targetCode)}&dt=t&q=${encodeURIComponent(joined)}`;
    const res = await fetch(url);
    if (!res.ok) {
      batch.forEach((item) => failedLookupSet.add(`${lang}|${item}`));
      return;
    }
    const payload = (await res.json()) as unknown[];
    const segments = Array.isArray(payload?.[0]) ? (payload[0] as unknown[][]) : [];
    const translatedFull = segments.map((s) => (typeof s?.[0] === 'string' ? s[0] : '')).join('');
    const parts = translatedFull.split(/\s*\|\|\|\s*/);
    const cache = getAutoCache(lang);
    let updated = 0;
    if (parts.length === batch.length) {
      for (let i = 0; i < batch.length; i++) {
        const out = (parts[i] || '').trim();
        if (out) {
          cache.set(batch[i], out);
          updated++;
        }
      }
    }
    if (updated > 0) {
      saveAutoCache(lang);
      if (currentLang === lang && typeof document !== 'undefined') {
        applyTranslationsToDom(document.body);
      }
    }
  } catch {
    batch.forEach((item) => failedLookupSet.add(`${lang}|${item}`));
  }

  if (pendingQueue.size > 0 && currentLang === lang) {
    scheduleAutoFlush();
  }
}

export function getCurrentLanguage(): string {
  return currentLang;
}

const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toLocaleDigits(numStr: string, lang: string): string {
  if (lang.startsWith('bn')) {
    return numStr.replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] || d);
  }
  return numStr;
}

function translateDynamicPattern(clean: string, lang: string): string | null {
  const isBn = lang.startsWith('bn');
  if (isBn) {
    let m: RegExpMatchArray | null;
    if ((m = clean.match(/^(\d+)\s*d\s+ago$/i))) return `${toLocaleDigits(m[1], lang)} দিন আগে`;
    if ((m = clean.match(/^(\d+)\s*h\s+ago$/i))) return `${toLocaleDigits(m[1], lang)} ঘণ্টা আগে`;
    if ((m = clean.match(/^(\d+)\s*m\s+ago$/i))) return `${toLocaleDigits(m[1], lang)} মিনিট আগে`;
    if ((m = clean.match(/^(\d+)\s*s\s+ago$/i))) return `${toLocaleDigits(m[1], lang)} সেকেন্ড আগে`;
    if ((m = clean.match(/^(\d+)\s+days?\s+ago$/i))) return `${toLocaleDigits(m[1], lang)} দিন আগে`;
    if ((m = clean.match(/^(\d+)\s+hours?\s+ago$/i))) return `${toLocaleDigits(m[1], lang)} ঘণ্টা আগে`;
    if ((m = clean.match(/^(\d+)\s+minutes?\s+ago$/i))) return `${toLocaleDigits(m[1], lang)} মিনিট আগে`;
    if ((m = clean.match(/^Views\s*\((\d+)\)$/i))) return `ভিউ (${toLocaleDigits(m[1], lang)})`;
    if ((m = clean.match(/^Reactions\s*\((\d+)\)$/i))) return `রিঅ্যাকশন (${toLocaleDigits(m[1], lang)})`;
    if ((m = clean.match(/^Photos\s*\((\d+)\)$/i))) return `ছবি (${toLocaleDigits(m[1], lang)})`;
    if ((m = clean.match(/^Chat Media\s*\((\d+)\)$/i))) return `চ্যাট মিডিয়া (${toLocaleDigits(m[1], lang)})`;
    if ((m = clean.match(/^(\d+)\s+devices?\s+logged in$/i))) return `${toLocaleDigits(m[1], lang)}টি ডিভাইস লগ ইন আছে`;
    if ((m = clean.match(/^(\d+)\s+of\s+(\d+)\s+accounts\s+saved$/i))) {
      return `${toLocaleDigits(m[2], lang)}টির মধ্যে ${toLocaleDigits(m[1], lang)}টি অ্যাকাউন্ট সংরক্ষিত`;
    }
    if ((m = clean.match(/^(\d+)\s+reels?$/i))) return `${toLocaleDigits(m[1], lang)}টি রিলস`;
    if ((m = clean.match(/^(\d+)\s+videos?$/i))) return `${toLocaleDigits(m[1], lang)}টি ভিডিও`;
    if ((m = clean.match(/^(\d+)\s+posts?$/i))) return `${toLocaleDigits(m[1], lang)}টি পোস্ট`;
    if ((m = clean.match(/^Bubble style set to\s+(.+)$/i))) {
      const styleName = m[1].trim();
      const mapName = styleName === 'Queen' ? 'কুইন' : styleName === 'Default' ? 'ডিফল্ট' : styleName;
      return `বাবল স্টাইল ${mapName} সেট করা হয়েছে`;
    }
    if ((m = clean.match(/^(.+?)\s+reacted\s+(.+?)\s+to your story\.?$/i))) {
      return `${m[1]} আপনার স্টোরিতে ${m[2]} রিঅ্যাক্ট করেছেন।`;
    }
    if ((m = clean.match(/^(.+?)\s+liked your post\.?$/i))) return `${m[1]} আপনার পোস্টে লাইক দিয়েছেন।`;
    if ((m = clean.match(/^(.+?)\s+commented on your post\.?$/i))) return `${m[1]} আপনার পোস্টে কমেন্ট করেছেন।`;
    if ((m = clean.match(/^(.+?)\s+started following you\.?$/i))) return `${m[1]} আপনাকে ফলো করেছেন।`;
    if ((m = clean.match(/^Owner:\s*(.+)$/i))) return `মালিক: ${m[1]}`;
    if (clean === 'Just now') return 'এইমাত্র';
  }
  // Generalized Intl.RelativeTimeFormat support for the other 38 languages
  if (!isBn && lang !== 'en' && typeof Intl !== 'undefined' && typeof Intl.RelativeTimeFormat === 'function') {
    const m = clean.match(/^(\d+)\s*(s|m|h|d|w)\s+ago$/i) || clean.match(/^(\d+)\s+(seconds?|minutes?|hours?|days?|weeks?)\s+ago$/i);
    if (m) {
      const value = -Number(m[1]);
      const unitRaw = m[2].toLowerCase();
      const unit: Intl.RelativeTimeFormatUnit = unitRaw.startsWith('s')
        ? 'second'
        : unitRaw.startsWith('m')
          ? 'minute'
          : unitRaw.startsWith('h')
            ? 'hour'
            : unitRaw.startsWith('w')
              ? 'week'
              : 'day';
      try {
        const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
        return rtf.format(value, unit);
      } catch {
        // ignore unsupported locale code
      }
    }
  }
  return null;
}

export function t(input: string, allowAutoQueue = false): string {
  const raw = String(input ?? '');
  if (!raw || currentLang === 'en') return raw;
  const dict = getDictionaryForLanguage(currentLang);

  // 1. Exact direct hit
  const direct = dict.get(raw);
  if (direct) return direct;

  // 2. Normalized whitespace hit (fixes multi-line HTML nodes!)
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (!normalized) return raw;
  const normHit = dict.get(normalized);
  if (normHit) {
    const lead = raw.match(/^\s*/)?.[0] ?? '';
    const trail = raw.match(/\s*$/)?.[0] ?? '';
    return `${lead}${normHit}${trail}`;
  }

  // 3. Dynamic patterns (times, counters, notifications, bubble toasts)
  const dyn = translateDynamicPattern(normalized, currentLang);
  if (dyn) {
    const lead = raw.match(/^\s*/)?.[0] ?? '';
    const trail = raw.match(/\s*$/)?.[0] ?? '';
    return `${lead}${dyn}${trail}`;
  }

  // 4. Case-insensitive normalized lookup
  const lowerHit = dict.get(`__lc__:${normalized.toLowerCase()}`);
  if (lowerHit) {
    const lead = raw.match(/^\s*/)?.[0] ?? '';
    const trail = raw.match(/\s*$/)?.[0] ?? '';
    return `${lead}${lowerHit}${trail}`;
  }

  // 5. Trailing punctuation preserved lookup (e.g. "Username:" -> "ইউজারনেম:")
  const punctMatch = normalized.match(/^(.+?)([:.!?,…]+)$/);
  if (punctMatch) {
    const stem = punctMatch[1].trim();
    const punct = punctMatch[2];
    const stemHit = dict.get(stem) || dict.get(`__lc__:${stem.toLowerCase()}`);
    if (stemHit) {
      const lead = raw.match(/^\s*/)?.[0] ?? '';
      const trail = raw.match(/\s*$/)?.[0] ?? '';
      return `${lead}${stemHit}${punct}${trail}`;
    }
  }

  // 6. Auto-translated cache for the 38 additional world languages (never touches user content)
  const autoHit = getAutoCache(currentLang).get(normalized);
  if (autoHit) {
    const lead = raw.match(/^\s*/)?.[0] ?? '';
    const trail = raw.match(/\s*$/)?.[0] ?? '';
    return `${lead}${autoHit}${trail}`;
  }
  if (allowAutoQueue && shouldQueueForAutoTranslate(normalized)) {
    pendingQueue.add(normalized);
    scheduleAutoFlush();
  }

  return raw;
}

const USER_CONTENT_SELECTORS = '#messages-container, #feed-posts, #reels-container, .sy-post-body, .sy-comment-text, .sy-profile-bio, .sy-chat-preview';

function isSystemStatusText(text: string): boolean {
  const n = text.replace(/\s+/g, ' ').trim();
  return /^(Loading|No |Unable to |Failed to )/i.test(n) && n.length <= 90;
}

function shouldSkipElement(el: Element | null): boolean {
  if (!el) return true;
  if (SKIP_TAGS.has(el.tagName)) return true;
  if (el.closest(SKIP_CONTAINER_SELECTORS)) return true;
  return false;
}

function translateTextNode(node: Node): void {
  const parent = node.parentElement;
  if (shouldSkipElement(parent)) return;

  const curVal = node.nodeValue ?? '';
  if (!curVal.trim()) return;

  // If external JS dynamically updated this text node (e.g. counters / status), refresh its original base!
  const lastWritten = lastWrittenTextMap.get(node);
  let base = originalTextMap.get(node);
  if (base === undefined || (lastWritten !== undefined && curVal !== lastWritten)) {
    base = curVal;
    originalTextMap.set(node, base);
  }

  const isUserContent = Boolean(parent?.closest(USER_CONTENT_SELECTORS)) && !isSystemStatusText(base);
  const next = currentLang === 'en' ? base : t(base, !isUserContent);
  if (curVal !== next) {
    node.nodeValue = next;
  }
  lastWrittenTextMap.set(node, node.nodeValue ?? next);
}

function translateElementAttrs(el: Element): void {
  if (shouldSkipElement(el)) return;
  const isUserContent = Boolean(el.closest(USER_CONTENT_SELECTORS));
  const attrs = ['placeholder', 'aria-label', 'title'];
  for (const attr of attrs) {
    const current = el.getAttribute(attr);
    if (current === null) continue;
    let store = originalAttrMap.get(el);
    if (!store) {
      store = new Map();
      originalAttrMap.set(el, store);
    }
    let lastStore = lastWrittenAttrMap.get(el);
    if (!lastStore) {
      lastStore = new Map();
      lastWrittenAttrMap.set(el, lastStore);
    }
    const lastVal = lastStore.get(attr);
    if (!store.has(attr) || (lastVal !== undefined && current !== lastVal)) {
      store.set(attr, current);
    }
    const base = store.get(attr) || '';
    const next = currentLang === 'en' ? base : t(base, !isUserContent);
    if (current !== next) {
      el.setAttribute(attr, next);
    }
    lastStore.set(attr, next);
  }
}

export function applyTranslationsToDom(root: ParentNode = document.body): void {
  if (typeof document === 'undefined' || !root || isApplyingDom) return;
  if (currentLang === 'en' && !hasAppliedNonEnglish) return;
  if (typeof document.createTreeWalker !== 'function') return;
  if (currentLang !== 'en') hasAppliedNonEnglish = true;
  isApplyingDom = true;
  try {
    const showText = typeof NodeFilter !== 'undefined' ? NodeFilter.SHOW_TEXT : 4;
    const walker = document.createTreeWalker(root, showText);
    let node: Node | null = walker.nextNode();
    while (node) {
      translateTextNode(node);
      node = walker.nextNode();
    }
    if (typeof Element !== 'undefined' && root instanceof Element) {
      translateElementAttrs(root);
    }
    const attrEls = root.querySelectorAll?.('[placeholder], [aria-label], [title]');
    attrEls?.forEach((el) => translateElementAttrs(el));
  } finally {
    isApplyingDom = false;
  }
}

function syncLanguageSummaryLabel(): void {
  const meta = getLanguageMeta(currentLang);
  const label = document.getElementById('settings-language-label');
  if (label) {
    label.textContent = `${meta.flag} ${meta.nativeName}`;
  }
}

export function setAppLanguage(code: string): void {
  const meta = getLanguageMeta(code);
  currentLang = meta.code;
  try {
    localStorage.setItem(LANG_STORAGE_KEY, meta.code);
  } catch {
    // ignore storage quota errors
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = meta.code;
    document.documentElement.dir = meta.rtl ? 'rtl' : 'ltr';
    applyTranslationsToDom(document.body);
  }
  syncLanguageSummaryLabel();
  renderLanguageSettingsList();
}

export function initI18n(): void {
  if (typeof document === 'undefined') return;
  let saved = 'en';
  try {
    saved = localStorage.getItem(LANG_STORAGE_KEY) || 'en';
  } catch {
    saved = 'en';
  }
  const meta = getLanguageMeta(saved);
  currentLang = meta.code;
  document.documentElement.lang = meta.code;
  document.documentElement.dir = meta.rtl ? 'rtl' : 'ltr';
  syncLanguageSummaryLabel();
  if (currentLang !== 'en') {
    applyTranslationsToDom(document.body);
  }

  if (!observer && typeof MutationObserver !== 'undefined') {
    let pendingTimer: ReturnType<typeof setTimeout> | null = null;
    observer = new MutationObserver(() => {
      if (isApplyingDom || currentLang === 'en') return;
      if (pendingTimer) return;
      pendingTimer = setTimeout(() => {
        pendingTimer = null;
        applyTranslationsToDom(document.body);
      }, 24);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['placeholder', 'aria-label', 'title'],
    });
  }
}

export function renderLanguageSettingsList(query = ''): void {
  const listEl = document.getElementById('settings-language-list');
  if (!listEl) return;
  const q = (query || '').trim().toLowerCase();
  const filtered = SUPPORTED_LANGUAGES.filter((l) => {
    if (!q) return true;
    return (
      l.nativeName.toLowerCase().includes(q) ||
      l.englishName.toLowerCase().includes(q) ||
      l.country.toLowerCase().includes(q) ||
      l.code.toLowerCase().includes(q)
    );
  });

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="py-10 text-center text-xs font-semibold text-[var(--sy-text-muted)]">${escapeHtml(t('No matching language found'))}</div>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((l) => {
      const selected = l.code === currentLang;
      return `
        <button type="button" onclick="selectAppLanguage('${escapeHtml(l.code)}')" data-i18n-skip class="w-full min-h-[58px] px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--sy-surface-muted)] transition">
          <div class="flex items-center gap-3 min-w-0">
            <span class="text-xl shrink-0 leading-none">${l.flag}</span>
            <div class="min-w-0">
              <p class="text-sm font-bold text-[var(--sy-text)] truncate">${escapeHtml(l.nativeName)}</p>
              <p class="text-[11px] text-[var(--sy-text-muted)] truncate">${escapeHtml(l.englishName)} &bull; ${escapeHtml(l.country)}</p>
            </div>
          </div>
          ${selected ? '<span class="w-6 h-6 rounded-full bg-blue-600 text-white text-[10px] flex items-center justify-center shrink-0"><i class="fas fa-check"></i></span>' : ''}
        </button>`;
    })
    .join('');
}

export function filterLanguageSettingsList(value: string): void {
  renderLanguageSettingsList(value);
}

export function openLanguageSettingsPage(): void {
  const input = document.getElementById('settings-language-search') as HTMLInputElement | null;
  if (input) input.value = '';
  renderLanguageSettingsList('');
  document.getElementById('screen-settings-language')?.classList.remove('hidden');
}

export function closeLanguageSettingsPage(): void {
  document.getElementById('screen-settings-language')?.classList.add('hidden');
}
