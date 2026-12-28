const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=60, s-maxage=120',
  'X-Content-Type-Options': 'nosniff',
};

function sanitizePublicHttpsUrl(raw: string | undefined): string {
  const value = (raw || '').trim();
  if (!value) return '';
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function sanitizeEmail(raw: string | undefined): string {
  const value = (raw || '').trim();
  if (!value || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return '';
  return value.slice(0, 120);
}

function resolvePublicOrigin(req: Request): string {
  const envPublic =
    sanitizePublicHttpsUrl(process.env.APP_PUBLIC_URL) ||
    sanitizePublicHttpsUrl(process.env.URL) ||
    sanitizePublicHttpsUrl(process.env.APP_URL);
  if (envPublic) {
    try {
      return new URL(envPublic).origin;
    } catch {
      // fall through to request headers
    }
  }

  const protoHeader = (req.headers.get('x-forwarded-proto') || 'https').split(',')[0]?.trim().toLowerCase();
  const hostHeader = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '').split(',')[0]?.trim();
  const safeProto = protoHeader === 'http' ? 'http' : 'https';
  if (hostHeader && /^[a-zA-Z0-9.:-]+$/.test(hostHeader)) {
    return `${safeProto}://${hostHeader}`;
  }
  return 'https://syphra.com';
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: JSON_HEADERS,
    });
  }

  const DEFAULT_TELEGRAM_URL = 'https://t.me/synva_bot';
  const payload = {
    appName: 'Syphra',
    appVersion: '1.0.0',
    publicUrl: resolvePublicOrigin(req),
    telegramSupportUrl: sanitizePublicHttpsUrl(process.env.TELEGRAM_SUPPORT_URL) || DEFAULT_TELEGRAM_URL,
    telegramHelpCenterUrl: sanitizePublicHttpsUrl(process.env.TELEGRAM_HELP_CENTER_URL) || DEFAULT_TELEGRAM_URL,
    telegramCommunityUrl: sanitizePublicHttpsUrl(process.env.TELEGRAM_COMMUNITY_URL) || DEFAULT_TELEGRAM_URL,
    supportEmail: sanitizeEmail(process.env.SUPPORT_EMAIL),
    whatsappUrl: sanitizePublicHttpsUrl(process.env.WHATSAPP_URL),
    instagramUrl: sanitizePublicHttpsUrl(process.env.INSTAGRAM_URL),
    youtubeUrl: sanitizePublicHttpsUrl(process.env.YOUTUBE_URL),
    tiktokUrl: sanitizePublicHttpsUrl(process.env.TIKTOK_URL),
    websiteUrl: sanitizePublicHttpsUrl(process.env.WEBSITE_URL) || resolvePublicOrigin(req),
  };

  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: JSON_HEADERS,
  });
}
