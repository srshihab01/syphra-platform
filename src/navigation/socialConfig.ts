export interface SocialLinkItem {
  id: 'telegram' | 'youtube' | 'tiktok';
  label: string;
  url: string;
  accent: string;
  svg: string;
}

// Placeholder links are intentionally empty — hydrated dynamically from /api/app-config (Netlify env vars)
export const SOCIAL_LINKS: SocialLinkItem[] = [
  {
    id: 'telegram',
    label: 'Telegram',
    url: '',
    accent: '#229ED9',
    svg: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.9 4.6c.2-.9-.6-1.6-1.5-1.3L2.6 10.2c-.9.3-.9 1.6 0 1.9l4.5 1.4 1.7 5.3c.2.7 1.1.9 1.6.4l2.5-2.5 4.8 3.5c.7.5 1.7.1 1.9-.7L21.9 4.6zM9.2 13.7l9.2-5.8-7.4 7.1-.3 2.9-1.5-4.2z"/></svg>`,
  },
  {
    id: 'youtube',
    label: 'YouTube',
    url: '',
    accent: '#FF0000',
    svg: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M22.5 7.2a2.9 2.9 0 0 0-2-2C18.7 4.7 12 4.7 12 4.7s-6.7 0-8.5.5a2.9 2.9 0 0 0-2 2C1 9 1 12 1 12s0 3 .5 4.8a2.9 2.9 0 0 0 2 2c1.8.5 8.5.5 8.5.5s6.7 0 8.5-.5a2.9 2.9 0 0 0 2-2c.5-1.8.5-4.8.5-4.8s0-3-.5-4.8zM9.8 15.1V8.9l5.5 3.1-5.5 3.1z"/></svg>`,
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    url: '',
    accent: '#111827',
    svg: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1v-3.5a6.37 6.37 0 0 0-.79-.05A6.34 6.34 0 0 0 3.15 15a6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.34-6.34V8.81a8.23 8.23 0 0 0 4.76 1.5v-3.4a4.85 4.85 0 0 1-1-.22z"/></svg>`,
  },
];
