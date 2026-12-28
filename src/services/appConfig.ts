import { getActiveOrigin, normalizeOriginUrl } from '../utils/shareLinks';
import { escapeHtml, sanitizeUrl } from '../utils/sanitize';

export interface PublicAppConfig {
  appName: string;
  appVersion: string;
  publicUrl: string;
  telegramSupportUrl: string;
  telegramHelpCenterUrl: string;
  telegramCommunityUrl: string;
  supportEmail: string;
  whatsappUrl: string;
  instagramUrl: string;
  youtubeUrl: string;
  tiktokUrl: string;
  websiteUrl: string;
}

export const DEFAULT_TELEGRAM_URL = 'https://t.me/synva_bot';

const DEFAULT_APP_CONFIG: PublicAppConfig = {
  appName: 'Syphra',
  appVersion: '1.0.0',
  publicUrl: getActiveOrigin(),
  telegramSupportUrl: DEFAULT_TELEGRAM_URL,
  telegramHelpCenterUrl: DEFAULT_TELEGRAM_URL,
  telegramCommunityUrl: DEFAULT_TELEGRAM_URL,
  supportEmail: '',
  whatsappUrl: '',
  instagramUrl: '',
  youtubeUrl: '',
  tiktokUrl: '',
  websiteUrl: getActiveOrigin(),
};

let cachedConfig: PublicAppConfig = { ...DEFAULT_APP_CONFIG };
let loadPromise: Promise<PublicAppConfig> | null = null;

function cleanHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const safe = sanitizeUrl(raw.trim(), '');
  if (!safe) return '';
  if (!safe.startsWith('https://') && !safe.startsWith('http://')) return '';
  return safe;
}

export function getAppConfig(): PublicAppConfig {
  return cachedConfig;
}

export async function loadAppConfig(): Promise<PublicAppConfig> {
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      const res = await fetch('/api/app-config', { method: 'GET', cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as Partial<PublicAppConfig>;
      cachedConfig = {
        appName: typeof json.appName === 'string' && json.appName.trim() ? json.appName.trim() : 'Syphra',
        appVersion: typeof json.appVersion === 'string' && json.appVersion.trim() ? json.appVersion.trim() : '1.0.0',
        publicUrl: normalizeOriginUrl(json.publicUrl) || getActiveOrigin(),
        telegramSupportUrl: cleanHttpUrl(json.telegramSupportUrl) || DEFAULT_TELEGRAM_URL,
        telegramHelpCenterUrl: cleanHttpUrl(json.telegramHelpCenterUrl) || DEFAULT_TELEGRAM_URL,
        telegramCommunityUrl: cleanHttpUrl(json.telegramCommunityUrl) || DEFAULT_TELEGRAM_URL,
        supportEmail: typeof json.supportEmail === 'string' ? json.supportEmail.trim() : '',
        whatsappUrl: cleanHttpUrl(json.whatsappUrl),
        instagramUrl: cleanHttpUrl(json.instagramUrl),
        youtubeUrl: cleanHttpUrl(json.youtubeUrl),
        tiktokUrl: cleanHttpUrl(json.tiktokUrl),
        websiteUrl: cleanHttpUrl(json.websiteUrl) || getActiveOrigin(),
      };
    } catch {
      cachedConfig = {
        ...DEFAULT_APP_CONFIG,
        publicUrl: getActiveOrigin(),
        websiteUrl: getActiveOrigin(),
      };
    }
    hydrateDynamicSocialLinks();
    return cachedConfig;
  })();

  return loadPromise;
}

export function hydrateDynamicSocialLinks(): void {
  if (typeof document === 'undefined') return;
  const cfg = cachedConfig;

  const versionEls = document.querySelectorAll<HTMLElement>('[data-syphra-version]');
  versionEls.forEach((el) => {
    el.textContent = `v${cfg.appVersion}`;
  });

  // 1. Official Telegram section (3 distinct app logo links: Support, Help Center, Community)
  const tgGrid = document.getElementById('drawer-telegram-channels-grid');
  const tgSection = document.getElementById('drawer-telegram-section');
  const telegramItems: Array<{ label: string; url: string; color: string; iconHtml: string }> = [
    {
      label: 'Support',
      url: cfg.telegramSupportUrl || DEFAULT_TELEGRAM_URL,
      color: '#229ED9',
      iconHtml: `<i class="fab fa-telegram-plane text-[15px]"></i>`,
    },
    {
      label: 'Help Center',
      url: cfg.telegramHelpCenterUrl || DEFAULT_TELEGRAM_URL,
      color: '#2563eb',
      iconHtml: `<i class="fas fa-headset text-[14px]"></i>`,
    },
    {
      label: 'Community',
      url: cfg.telegramCommunityUrl || DEFAULT_TELEGRAM_URL,
      color: '#10b981',
      iconHtml: `<i class="fas fa-users text-[13px]"></i>`,
    },
  ];
  if (tgGrid) {
    tgSection?.classList.remove('hidden');
    tgGrid.innerHTML = telegramItems
      .map(
        (item) => `
          <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" aria-label="Telegram ${escapeHtml(item.label)}" title="Telegram ${escapeHtml(item.label)}"
             class="sy-social-btn flex items-center justify-center h-9 rounded-xl border border-[var(--sy-border)] bg-[var(--sy-surface-muted)] hover:scale-[1.03] active:scale-95 transition"
             style="color:${item.color}">
            ${item.iconHtml}
          </a>`,
      )
      .join('');
  }

  // 2. Follow Us section (WhatsApp, TikTok, Instagram loaded strictly from ENV)
  const followGrid = document.getElementById('drawer-social-links-grid');
  const followSection = document.getElementById('drawer-social-section');
  if (followGrid) {
    const entries: Array<{ id: string; label: string; url: string; color: string; svg: string }> = [];
    if (cfg.whatsappUrl) {
      entries.push({
        id: 'whatsapp',
        label: 'WhatsApp',
        url: cfg.whatsappUrl,
        color: '#25D366',
        svg: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2zm0 18.14c-1.48 0-2.93-.4-4.2-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.37c0-4.54 3.7-8.24 8.25-8.24 2.2 0 4.27.86 5.82 2.42a8.18 8.18 0 0 1 2.41 5.83c0 4.54-3.7 8.22-8.23 8.22zm4.52-6.17c-.25-.12-1.47-.72-1.7-.8-.22-.09-.39-.13-.55.12-.17.25-.64.81-.78.97-.14.17-.29.19-.54.06-.25-.12-1.05-.39-2-1.23-.74-.66-1.24-1.47-1.38-1.72-.15-.25-.02-.38.11-.5.11-.11.25-.29.37-.43.13-.15.17-.25.25-.41.08-.17.04-.31-.02-.44-.06-.12-.55-1.34-.76-1.84-.2-.48-.4-.41-.55-.42h-.47c-.16 0-.43.06-.66.31-.22.25-.86.84-.86 2.06 0 1.21.88 2.38 1 2.55.13.16 1.74 2.66 4.22 3.73.59.25 1.05.41 1.4.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.08.15-1.18-.06-.11-.23-.17-.48-.29z"/></svg>`,
      });
    }
    if (cfg.tiktokUrl) {
      entries.push({
        id: 'tiktok',
        label: 'TikTok',
        url: cfg.tiktokUrl,
        color: 'var(--sy-text)',
        svg: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1v-3.5a6.37 6.37 0 0 0-.79-.05A6.34 6.34 0 0 0 3.15 15a6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.34-6.34V8.81a8.23 8.23 0 0 0 4.76 1.5v-3.4a4.85 4.85 0 0 1-1-.22z"/></svg>`,
      });
    }
    if (cfg.instagramUrl) {
      entries.push({
        id: 'instagram',
        label: 'Instagram',
        url: cfg.instagramUrl,
        color: '#E1306C',
        svg: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg>`,
      });
    }

    if (entries.length === 0) {
      followSection?.classList.add('hidden');
      followGrid.innerHTML = '';
    } else {
      followSection?.classList.remove('hidden');
      followGrid.className = `px-2 grid gap-2 ${entries.length === 1 ? 'grid-cols-1' : entries.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`;
      followGrid.innerHTML = entries
        .map(
          (item) => `
            <a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(item.label)}" title="${escapeHtml(item.label)}"
               class="sy-social-btn flex items-center justify-center gap-1.5 h-9 rounded-xl border border-[var(--sy-border)] bg-[var(--sy-surface-muted)] hover:scale-[1.03] active:scale-95 transition text-xs font-bold"
               style="color:${item.color}">
              ${item.svg}
              ${entries.length === 1 ? `<span class="text-[var(--sy-text)]">${escapeHtml(item.label)}</span>` : ''}
            </a>`,
        )
        .join('');
    }
  }

  const telegramHref = cfg.telegramCommunityUrl || cfg.telegramSupportUrl || cfg.telegramHelpCenterUrl;
  const upChannelBtn = document.getElementById('up-channel-btn') as HTMLAnchorElement | null;
  if (upChannelBtn) {
    if (telegramHref) {
      upChannelBtn.href = telegramHref;
    } else {
      upChannelBtn.classList.add('hidden');
    }
  }
}
