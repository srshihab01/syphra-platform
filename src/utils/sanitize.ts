const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(input: unknown): string {
  if (input === null || input === undefined) return '';
  return String(input).replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

const URL_MATCH_REGEX = /(https?:\/\/[^\s<>"'`]+|www\.[^\s<>"'`]+)/gi;
const HASHTAG_TOKEN_REGEX = /(^|\s)(#[\p{L}\p{N}_]{2,32})/gu;

function trimTrailingUrlPunctuation(raw: string): { url: string; trailing: string } {
  let url = raw;
  let trailing = '';
  while (url.length > 0 && /[.,!?;:)\]]$/.test(url)) {
    const ch = url.slice(-1);
    if (ch === ')' && (url.match(/\(/g)?.length || 0) >= (url.match(/\)/g)?.length || 0)) {
      break;
    }
    trailing = ch + trailing;
    url = url.slice(0, -1);
  }
  return { url, trailing };
}

function formatPlainSegment(
  segment: string,
  highlightHashtags: boolean,
  hashtagClass: string,
): string {
  if (!segment) return '';
  const escaped = escapeHtml(segment);
  if (!highlightHashtags) return escaped;
  return escaped.replace(
    HASHTAG_TOKEN_REGEX,
    `$1<span class="${escapeHtml(hashtagClass)}">$2</span>`,
  );
}

export function linkifyText(
  rawText: unknown,
  options?: {
    linkClass?: string;
    highlightHashtags?: boolean;
    hashtagClass?: string;
  },
): string {
  const input = rawText === null || rawText === undefined ? '' : String(rawText);
  if (!input) return '';

  const linkClass =
    options?.linkClass ??
    'text-blue-500 underline underline-offset-2 hover:text-blue-400 break-all';
  const highlightHashtags = Boolean(options?.highlightHashtags);
  const hashtagClass = options?.hashtagClass ?? 'text-blue-500 font-semibold';

  URL_MATCH_REGEX.lastIndex = 0;
  let out = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = URL_MATCH_REGEX.exec(input)) !== null) {
    const start = match.index;
    const rawMatch = match[0];
    if (start > lastIndex) {
      out += formatPlainSegment(input.slice(lastIndex, start), highlightHashtags, hashtagClass);
    }

    const { url, trailing } = trimTrailingUrlPunctuation(rawMatch);
    const normalizedHref = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    const safeHref = sanitizeUrl(normalizedHref);

    if (safeHref && (safeHref.startsWith('https://') || safeHref.startsWith('http://'))) {
      out += `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" class="${escapeHtml(linkClass)}">${escapeHtml(url)}</a>`;
      if (trailing) {
        out += escapeHtml(trailing);
      }
    } else {
      out += formatPlainSegment(rawMatch, highlightHashtags, hashtagClass);
    }
    lastIndex = start + rawMatch.length;
  }

  if (lastIndex < input.length) {
    out += formatPlainSegment(input.slice(lastIndex), highlightHashtags, hashtagClass);
  }
  return out;
}

export function formatRichPostText(rawText: unknown): string {
  return linkifyText(rawText, {
    highlightHashtags: true,
    hashtagClass: 'text-blue-500 font-semibold',
  });
}

export function sanitizeUrl(url: unknown, fallback = ''): string {
  if (typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (!trimmed) return fallback;

  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('./') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('blob:')
  ) {
    return trimmed;
  }

  if (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('data:audio/') ||
    trimmed.startsWith('data:video/')
  ) {
    return trimmed;
  }

  return fallback;
}

const AVATAR_PALETTE = ['#2563eb', '#4f46e5', '#0284c7', '#0d9488', '#7c3aed', '#e11d48', '#d97706', '#059669'];

function stripLoneSurrogates(value: string): string {
  return Array.from(value)
    .filter((ch) => {
      const cp = ch.codePointAt(0);
      return cp !== undefined && (cp < 0xd800 || cp > 0xdfff);
    })
    .join('');
}

export function buildAvatarFallback(name: unknown): string {
  const genericSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#334155"/><stop offset="100%" stop-color="#1e293b"/></linearGradient></defs><rect width="96" height="96" fill="url(#g)"/><circle cx="48" cy="36" r="16" fill="#cbd5e1"/><path d="M18 82c4-16 16-24 30-24s26 8 30 24" fill="#cbd5e1"/></svg>`;
  const genericDataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(genericSvg)}`;

  const raw = typeof name === 'string' ? stripLoneSurrogates(name).trim() : '';
  const cleaned = raw.replace(/^@+/, '').trim();
  const isGeneric =
    !cleaned ||
    ['syphra user', 'user', 'loading...', 'loading', 'none', 'null', 'undefined'].includes(cleaned.toLowerCase());

  if (isGeneric) {
    return genericDataUri;
  }

  let hash = 0;
  for (let i = 0; i < cleaned.length; i += 1) {
    hash = (hash * 31 + cleaned.charCodeAt(i)) | 0;
  }
  const bg = AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
  const parts = cleaned.split(/\s+/).filter(Boolean);
  const firstCp = (segment: string): string => Array.from(segment)[0] ?? '';
  const initials =
    parts.length >= 2
      ? `${firstCp(parts[0])}${firstCp(parts[parts.length - 1])}`.toUpperCase()
      : Array.from(cleaned).slice(0, 2).join('').toUpperCase();
  const safeInitials = stripLoneSurrogates(initials).replace(/[<>&"']/g, '').trim();
  if (!safeInitials) {
    return genericDataUri;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="${bg}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="Inter,system-ui,sans-serif" font-weight="800" font-size="36">${safeInitials}</text></svg>`;
  try {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  } catch {
    return genericDataUri;
  }
}

export function getVerifiedBadgeMarkup(size = 16): string {
  const safeSize = Math.max(10, Math.min(32, Math.round(size)));
  return `<svg class="inline-block shrink-0 align-middle ml-1 text-blue-500" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Verified" style="width:${safeSize}px;height:${safeSize}px;min-width:${safeSize}px;min-height:${safeSize}px;vertical-align:middle;transform:translateY(-1px);margin-left:4px;"><path d="M23 12L20.56 10.35L20.79 7.42L17.88 6.96L16.49 4.36L13.85 5.61L11.19 4.3L9.4 6.7L6.47 6.4L5.34 9.1L2.5 9.77L3.09 12.68L1.03 14.79L3.09 16.9L2.86 19.83L5.77 20.29L7.16 22.89L9.8 21.64L12.46 22.95L14.25 20.55L17.18 20.85L18.31 18.15L21.15 17.48L20.56 14.57L23 12Z" fill="#00a3ff"/><path d="M9.6 16.5L6.3 13.2L7.7 11.8L9.6 13.7L15.4 7.9L16.8 9.3L9.6 16.5Z" fill="#ffffff"/></svg>`;
}

export function getRelativeTimeString(timestamp: unknown): string {
  try {
    let num: number;
    if (timestamp && typeof timestamp === 'object' && typeof (timestamp as { toMillis?: () => number }).toMillis === 'function') {
      num = (timestamp as { toMillis: () => number }).toMillis();
    } else {
      num = Number(timestamp);
    }
    if (!num || Number.isNaN(num)) return 'just now';
    const diffMs = Date.now() - num;
    const diffSecs = Math.max(0, Math.floor(diffMs / 1000));
    const diffMins = Math.floor(diffSecs / 60);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffSecs < 60) return 'just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return new Date(num).toLocaleDateString();
  } catch {
    return 'just now';
  }
}

export function formatLastSeenString(statusObj: { state?: string; lastChanged?: number } | null | undefined): string {
  if (!statusObj) return 'offline';
  if (statusObj.state === 'online') return 'online';
  if (!statusObj.lastChanged) return 'offline';

  const date = new Date(statusObj.lastChanged);
  const now = new Date();
  const diffMins = Math.floor((now.getTime() - date.getTime()) / 60000);

  if (diffMins < 1) return 'active just now';
  if (diffMins < 60) return `active ${diffMins}m ago`;

  const isToday = date.toDateString() === now.toDateString();
  const yesterday = new Date(now.getTime() - 86400000);
  const isYesterday = yesterday.toDateString() === date.toDateString();
  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  if (isToday) return `last seen today at ${timeStr}`;
  if (isYesterday) return `last seen yesterday at ${timeStr}`;
  return `last seen on ${date.toLocaleDateString()} at ${timeStr}`;
}

export function toUnicodeBoldSans(str: string): string {
  return str
    .split('')
    .map((char) => {
      const code = char.charCodeAt(0);
      if (code >= 65 && code <= 90) return String.fromCodePoint(0x1d5d4 + (code - 65));
      if (code >= 97 && code <= 122) return String.fromCodePoint(0x1d5ee + (code - 97));
      return char;
    })
    .join('');
}

export function debounce<T extends (...args: never[]) => void>(fn: T, delayMs: number): (...args: Parameters<T>) => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return (...args: Parameters<T>) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delayMs);
  };
}
