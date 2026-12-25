import { isAdminConfigured } from './shared/firebaseAdmin.ts';
import {
  resolvePublicGroupRecord,
  resolvePublicPostRecord,
  resolvePublicProfileRecord,
} from './public-content.ts';

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveOrigin(req: Request): string {
  const protoHeader = (req.headers.get('x-forwarded-proto') || 'https').split(',')[0]?.trim().toLowerCase();
  const hostHeader = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '').split(',')[0]?.trim();
  const safeProto = protoHeader === 'http' ? 'http' : 'https';
  if (hostHeader && /^[a-zA-Z0-9.:-]+$/.test(hostHeader)) {
    return `${safeProto}://${hostHeader}`;
  }
  const envUrl = (process.env.APP_PUBLIC_URL || process.env.URL || process.env.APP_URL || '').trim();
  if (envUrl) {
    try {
      return new URL(envUrl).origin;
    } catch {
      // fallback below
    }
  }
  return 'https://syphra.com';
}

function isLinkCrawler(userAgent: string): boolean {
  return /bot|crawler|spider|facebookexternalhit|whatsapp|telegrambot|twitterbot|discordbot|slackbot|linkedinbot|embedly|pinterest|vkshare|applebot|preview/i.test(
    userAgent,
  );
}

interface PreviewMeta {
  title: string;
  description: string;
  image: string;
  ogType: string;
  video?: string;
}

const RESERVED_ROOT_PATHS = new Set([
  'post',
  'reel',
  'video',
  'photo',
  'group',
  'story',
  'api',
  'assets',
  'about',
  'terms',
  'privacy',
  'disclaimer',
  'contact',
  'support',
  'settings',
  'security',
  'home',
  'chats',
  'reels',
  'profile',
  'notifications',
  'login',
  'signin',
  'signup',
  'auth',
  'admin',
  'static',
  'favicon.ico',
  'robots.txt',
  'sitemap.xml',
  'manifest.webmanifest',
  'sw.js',
  'index.html',
]);

function parseIncomingPath(pathname: string): {
  kind: 'post' | 'reel' | 'video' | 'photo' | 'profile' | 'group';
  id: string;
} | null {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  const legacyProfileMatch = normalized.match(/^\/@([^/]+)$/);
  if (legacyProfileMatch) {
    return { kind: 'profile', id: decodeURIComponent(legacyProfileMatch[1]) };
  }
  const contentMatch = normalized.match(/^\/(post|reel|video|photo|group)\/([^/]+)$/);
  if (contentMatch) {
    return {
      kind: contentMatch[1] as 'post' | 'reel' | 'video' | 'photo' | 'group',
      id: decodeURIComponent(contentMatch[2]),
    };
  }
  const cleanProfileMatch = normalized.match(/^\/([^/]+)$/);
  if (cleanProfileMatch) {
    const rawSeg = decodeURIComponent(cleanProfileMatch[1]).trim();
    if (
      rawSeg &&
      !rawSeg.startsWith('.') &&
      !RESERVED_ROOT_PATHS.has(rawSeg.toLowerCase()) &&
      !/\.(?:js|css|png|jpe?g|webp|svg|ico|json|xml|txt|html|map|woff2?)$/i.test(rawSeg)
    ) {
      return { kind: 'profile', id: rawSeg };
    }
  }
  return null;
}

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const origin = resolveOrigin(req);
  const canonicalPath = url.pathname.replace(/\/+$/, '') || '/';
  const canonicalUrl = `${origin}${canonicalPath}`;
  const defaultImage = `${origin}/assets/brand.png`;
  const userAgent = req.headers.get('user-agent') || '';

  const parsed = parseIncomingPath(canonicalPath);

  let meta: PreviewMeta = {
    title: 'Syphra',
    description: 'Connect, share posts, reels, stories, and communities on Syphra.',
    image: defaultImage,
    ogType: 'website',
  };

  if (parsed && isAdminConfigured()) {
    try {
      if (parsed.kind === 'profile') {
        const profile = await resolvePublicProfileRecord(parsed.id);
        if (profile) {
          const tick = profile.isVerified ? ' ✓' : '';
          meta = {
            title: `${profile.name}${tick} (@${profile.username}) on Syphra`,
            description:
              profile.bio ||
              `${profile.followersCount} followers · ${profile.postsCount} posts on Syphra.`,
            image: profile.pfp || profile.cover || defaultImage,
            ogType: 'profile',
          };
        }
      } else if (parsed.kind === 'group') {
        const group = await resolvePublicGroupRecord(parsed.id);
        if (group) {
          const tick = group.isVerified ? ' ✓' : '';
          meta = {
            title: `${group.name}${tick} — Syphra Group`,
            description:
              group.description || `${group.membersCount} members in this community group on Syphra.`,
            image: group.pfp || defaultImage,
            ogType: 'website',
          };
        }
      } else {
        const post = await resolvePublicPostRecord(parsed.id, parsed.kind);
        if (post) {
          const label =
            post.kind === 'reel'
              ? 'Reel'
              : post.kind === 'video'
                ? 'Video'
                : post.kind === 'photo'
                  ? 'Photo'
                  : 'Post';
          const tick = post.authorVerified ? ' ✓' : '';
          meta = {
            title: `${post.authorName}${tick} — ${label} on Syphra`,
            description:
              post.caption || `View this public ${label.toLowerCase()} by @${post.authorUsername || 'member'} on Syphra.`,
            image:
              post.thumbnailUrl ||
              (post.mediaType === 'image' ? post.mediaUrl : '') ||
              post.authorPfp ||
              defaultImage,
            ogType: post.mediaType === 'video' ? 'video.other' : 'article',
            video: post.mediaType === 'video' ? post.mediaUrl : undefined,
          };
        }
      }
    } catch (err) {
      console.error('[share-preview] metadata load failed:', err);
    }
  }

  const spaHandoffUrl = `${origin}/?__route=${encodeURIComponent(canonicalPath)}`;

  const escTitle = escapeHtmlAttr(meta.title);
  const escDesc = escapeHtmlAttr(meta.description);
  const escImage = escapeHtmlAttr(meta.image);
  const escUrl = escapeHtmlAttr(canonicalUrl);
  const escType = escapeHtmlAttr(meta.ogType);
  const escHandoff = escapeHtmlAttr(spaHandoffUrl);
  const escVideoTag = meta.video
    ? [
        `<meta property="og:video" content="${escapeHtmlAttr(meta.video)}">`,
        `<meta property="og:video:secure_url" content="${escapeHtmlAttr(meta.video)}">`,
        `<meta property="og:video:type" content="video/mp4">`,
        `<meta property="og:video:width" content="720">`,
        `<meta property="og:video:height" content="1280">`,
      ].join('\n  ')
    : '';

  const safeRedirectLiteral = JSON.stringify(spaHandoffUrl).replace(/</g, '\\u003c');
  const autoRedirectScript = isLinkCrawler(userAgent)
    ? ''
    : `<script>window.location.replace(${safeRedirectLiteral});</script>`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escTitle}</title>
  <meta name="description" content="${escDesc}">
  <link rel="canonical" href="${escUrl}">
  <meta property="og:site_name" content="Syphra">
  <meta property="og:type" content="${escType}">
  <meta property="og:title" content="${escTitle}">
  <meta property="og:description" content="${escDesc}">
  <meta property="og:image" content="${escImage}">
  <meta property="og:image:secure_url" content="${escImage}">
  <meta property="og:image:alt" content="${escTitle}">
  <meta property="og:url" content="${escUrl}">
  ${escVideoTag}
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escTitle}">
  <meta name="twitter:description" content="${escDesc}">
  <meta name="twitter:image" content="${escImage}">
  <meta name="twitter:image:alt" content="${escTitle}">
  <meta name="theme-color" content="#0b1220">
  ${autoRedirectScript}
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#05080f;color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;padding:24px;box-sizing:border-box}
    .card{max-width:420px;width:100%;background:#0f172a;border:1px solid #1e293b;border-radius:20px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.5)}
    .thumb{width:100%;max-height:260px;object-fit:cover;display:block;background:#0b1220}
    .body{padding:20px}
    h1{margin:0 0 8px;font-size:18px;line-height:1.3}
    p{margin:0 0 18px;font-size:13px;line-height:1.5;color:#cbd5e1}
    a.btn{display:block;text-align:center;background:#2563eb;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 16px;border-radius:12px}
  </style>
</head>
<body>
  <main class="card">
    <img class="thumb" src="${escImage}" alt="${escTitle}">
    <div class="body">
      <h1>${escTitle}</h1>
      <p>${escDesc}</p>
      <a class="btn" href="${escHandoff}">Open on Syphra</a>
    </div>
  </main>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=60, s-maxage=120',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
