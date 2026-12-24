import { getActiveOrigin, normalizeOriginUrl } from '../utils/shareLinks';
import { sanitizeUrl } from '../utils/sanitize';

export interface PublicAppConfig {
  appName: string;
  appVersion: string;
  publicUrl: string;
  telegramSupportUrl: string;
  telegramHelpCenterUrl: string;
  telegramCommunityUrl: string;
  supportEmail: string;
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

  const socialGrid = document.getElementById('drawer-social-links-grid');
  const socialSection = document.getElementById('drawer-social-section');
  if (!socialGrid) return;

  const telegramHref = cfg.telegramCommunityUrl || cfg.telegramSupportUrl || cfg.telegramHelpCenterUrl;
  const entries: Array<{ id: string; label: string; url: string; color: string; svg: string }> = [];

  if (telegramHref) {
    entries.push({
      id: 'telegram',
      label: 'Telegram',
      url: telegramHref,
      color: '#229ED9',
      svg: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.9 4.6c.2-.9-.6-1.6-1.5-1.3L2.6 10.2c-.9.3-.9 1.6 0 1.9l4.5 1.4 1.7 5.3c.2.7 1.1.9 1.6.4l2.5-2.5 4.8 3.5c.7.5 1.7.1 1.9-.7L21.9 4.6zM9.2 13.7l9.2-5.8-7.4 7.1-.3 2.9-1.5-4.2z"/></svg>`,
    });
  }
  if (cfg.youtubeUrl) {
    entries.push({
      id: 'youtube',
      label: 'YouTube',
      url: cfg.youtubeUrl,
      color: '#FF0000',
      svg: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M22.5 7.2a2.9 2.9 0 0 0-2-2C18.7 4.7 12 4.7 12 4.7s-6.7 0-8.5.5a2.9 2.9 0 0 0-2 2C1 9 1 12 1 12s0 3 .5 4.8a2.9 2.9 0 0 0 2 2c1.8.5 8.5.5 8.5.5s6.7 0 8.5-.5a2.9 2.9 0 0 0 2-2c.5-1.8.5-4.8.5-4.8s0-3-.5-4.8zM9.8 15.1V8.9l5.5 3.1-5.5 3.1z"/></svg>`,
    });
  }
  if (cfg.tiktokUrl) {
    entries.push({
      id: 'tiktok',
      label: 'TikTok',
      url: cfg.tiktokUrl,
      color: '#111827',
      svg: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1v-3.5a6.37 6.37 0 0 0-.79-.05A6.34 6.34 0 0 0 3.15 15a6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.34-6.34V8.81a8.23 8.23 0 0 0 4.76 1.5v-3.4a4.85 4.85 0 0 1-1-.22z"/></svg>`,
    });
  }

  if (entries.length === 0) {
    socialSection?.classList.add('hidden');
    socialGrid.innerHTML = '';
    return;
  }

  socialSection?.classList.remove('hidden');
  socialGrid.className = `px-2 grid gap-2 ${entries.length === 1 ? 'grid-cols-1' : entries.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`;
  socialGrid.innerHTML = entries
    .map(
      (item) => `
        <a href="${item.url}" target="_blank" rel="noopener noreferrer" aria-label="${item.label}"
           class="sy-social-btn flex items-center justify-center gap-1.5 h-10 rounded-xl border border-[var(--sy-border)] bg-[var(--sy-surface-muted)] hover:scale-[1.03] active:scale-95 transition text-xs font-bold"
           style="color:${item.color}">
          ${item.svg}
          ${entries.length === 1 ? `<span class="text-[var(--sy-text)]">${item.label}</span>` : ''}
        </a>`,
    )
    .join('');

  const upChannelBtn = document.getElementById('up-channel-btn') as HTMLAnchorElement | null;
  if (upChannelBtn) {
    if (telegramHref) {
      upChannelBtn.href = telegramHref;
    } else {
      upChannelBtn.classList.add('hidden');
    }
  }
}
