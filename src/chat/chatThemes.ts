import { escapeHtml } from '../utils/sanitize';

export interface ChatRoomThemePreset {
  id: string;
  name: string;
  isUpload?: boolean;
  isDefault?: boolean;
  bgCss: string;
  bgColor: string;
  outBg: string;
  outText: string;
  outBorder?: string;
  inBg: string;
  inText: string;
  inBorder?: string;
  /** Translucent Glass UI floating header tokens */
  headerBg: string;
  headerBorder: string;
  headerText: string;
  headerSub: string;
  headerIcon: string;
  /** Translucent Glass UI floating bottom composer tokens */
  inputBarBg: string;
  inputBarBorder: string;
  inputPillBg: string;
  inputPillBorder: string;
  inputText: string;
  inputPlaceholder: string;
  inputIcon: string;
  accent: string;
  accentBg: string;
  accentText: string;
  /** Inline SVG artwork for 3-col theme picker thumbnail & room wallpaper */
  artSvg: string;
}

interface ThemeSeed {
  id: string;
  name: string;
  bgColor: string;
  bgCss: string;
  outBg: string;
  outText: string;
  inBg: string;
  inText: string;
  accent: string;
  glassRgb: string;
  artSvg: string;
}

function makeTheme(seed: ThemeSeed): ChatRoomThemePreset {
  const rgb = seed.glassRgb;
  return {
    id: seed.id,
    name: seed.name,
    bgColor: seed.bgColor,
    bgCss: seed.bgCss,
    outBg: seed.outBg,
    outText: seed.outText,
    outBorder: 'rgba(255,255,255,0.20)',
    inBg: seed.inBg,
    inText: seed.inText,
    inBorder: 'rgba(255,255,255,0.14)',
    // True translucent frosted glass surfaces so scrolled messages shine cleanly beneath!
    headerBg: `rgba(${rgb}, 0.42)`,
    headerBorder: 'rgba(255, 255, 255, 0.18)',
    headerText: '#f8fafc',
    headerSub: 'rgba(241, 245, 249, 0.80)',
    headerIcon: seed.accent,
    inputBarBg: `rgba(${rgb}, 0.40)`,
    inputBarBorder: 'rgba(255, 255, 255, 0.18)',
    inputPillBg: 'rgba(255, 255, 255, 0.13)',
    inputPillBorder: 'rgba(255, 255, 255, 0.22)',
    inputText: '#f8fafc',
    inputPlaceholder: 'rgba(241, 245, 249, 0.66)',
    inputIcon: 'rgba(248, 250, 252, 0.88)',
    accent: seed.accent,
    accentBg: `linear-gradient(135deg, ${seed.accent} 0%, ${seed.outBg} 100%)`,
    accentText: '#ffffff',
    artSvg: seed.artSvg,
  };
}

function wrapSvgDataUri(innerSvg: string): string {
  const full = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 280" preserveAspectRatio="xMidYMid slice">${innerSvg}</svg>`;
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(full)}")`;
}

const ROOM_THEME_CSS_VARS = [
  '--chat-out-bg',
  '--chat-out-text',
  '--chat-out-border',
  '--chat-in-bg',
  '--chat-in-text',
  '--chat-in-border',
  '--chat-header-bg',
  '--chat-header-border',
  '--chat-header-text',
  '--chat-header-sub',
  '--chat-header-icon',
  '--chat-input-bar-bg',
  '--chat-input-bar-border',
  '--chat-input-pill-bg',
  '--chat-input-pill-border',
  '--chat-input-text',
  '--chat-input-placeholder',
  '--chat-input-icon',
  '--chat-accent',
  '--chat-accent-bg',
  '--chat-accent-text',
] as const;

/**
 * Exact ordering requested:
 * #1 Default
 * #2 Upload an image
 * #3–#20: 18 Classic Designs
 * #21–#31: 11 New Flower Designs
 * = 29 curated designs (+ Default + Upload = 31 tiles total)
 */
export const CHAT_ROOM_THEMES: ReadonlyArray<ChatRoomThemePreset> = [
  {
    id: 'default',
    name: 'Default',
    isDefault: true,
    bgColor: '#0f172a',
    bgCss: 'linear-gradient(160deg, #0f172a 0%, #1e293b 55%, #172554 100%)',
    outBg: '#2563eb',
    outText: '#ffffff',
    outBorder: 'transparent',
    inBg: '#1e293b',
    inText: '#f8fafc',
    inBorder: 'rgba(148,163,184,0.22)',
    headerBg: 'var(--sy-surface)',
    headerBorder: 'var(--sy-border)',
    headerText: 'var(--sy-text)',
    headerSub: 'var(--sy-text-muted)',
    headerIcon: '#3b82f6',
    inputBarBg: 'var(--sy-surface)',
    inputBarBorder: 'var(--sy-border)',
    inputPillBg: 'var(--sy-bg)',
    inputPillBorder: 'var(--sy-border)',
    inputText: 'var(--sy-text)',
    inputPlaceholder: 'var(--sy-text-muted)',
    inputIcon: 'var(--sy-text-muted)',
    accent: '#3b82f6',
    accentBg: '#2563eb',
    accentText: '#ffffff',
    artSvg: `<defs><linearGradient id="syDefBg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f172a"/><stop offset="55%" stop-color="#1e293b"/><stop offset="100%" stop-color="#1d4ed8"/></linearGradient></defs>
      <rect width="180" height="280" fill="url(#syDefBg)"/>
      <circle cx="145" cy="54" r="56" fill="#3b82f6" opacity="0.18"/>
      <circle cx="34" cy="224" r="64" fill="#6366f1" opacity="0.16"/>
      <rect x="22" y="100" width="96" height="28" rx="14" fill="#334155" opacity="0.95"/>
      <rect x="62" y="146" width="96" height="30" rx="14" fill="#2563eb"/>
      <text x="90" y="218" text-anchor="middle" font-family="system-ui,sans-serif" font-size="16" font-weight="800" letter-spacing="2" fill="#dbeafe" opacity="0.9">DEFAULT</text>`,
  },
  {
    id: 'upload_image',
    name: 'Upload an image',
    isUpload: true,
    bgColor: '#1f2937',
    bgCss: 'linear-gradient(135deg, #1f2937 0%, #334155 50%, #0f172a 100%)',
    outBg: '#2563eb',
    outText: '#ffffff',
    outBorder: 'rgba(255,255,255,0.20)',
    inBg: 'rgba(15, 23, 42, 0.72)',
    inText: '#f8fafc',
    inBorder: 'rgba(255,255,255,0.16)',
    headerBg: 'rgba(15, 23, 42, 0.42)',
    headerBorder: 'rgba(255, 255, 255, 0.18)',
    headerText: '#f8fafc',
    headerSub: 'rgba(241, 245, 249, 0.80)',
    headerIcon: '#93c5fd',
    inputBarBg: 'rgba(15, 23, 42, 0.40)',
    inputBarBorder: 'rgba(255, 255, 255, 0.18)',
    inputPillBg: 'rgba(255, 255, 255, 0.14)',
    inputPillBorder: 'rgba(255, 255, 255, 0.22)',
    inputText: '#ffffff',
    inputPlaceholder: 'rgba(241, 245, 249, 0.68)',
    inputIcon: 'rgba(248, 250, 252, 0.88)',
    accent: '#60a5fa',
    accentBg: 'linear-gradient(135deg, #3b82f6 0%, #2563eb 100%)',
    accentText: '#ffffff',
    artSvg: '',
  },

  // ===== 18 Classic Designs =====
  makeTheme({
    id: 'pizza', name: 'Pizza', bgColor: '#0e0a07', glassRgb: '18, 12, 8',
    bgCss: 'linear-gradient(180deg, #120c08 0%, #090604 100%)',
    outBg: '#ea580c', outText: '#fff7ed', inBg: 'rgba(35, 24, 19, 0.88)', inText: '#fed7aa', accent: '#fb923c',
    artSvg: `<rect width="180" height="280" fill="#0d0907"/>
      <g transform="translate(90 142) rotate(-18)" fill="none" stroke="#ff7a18" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
        <path d="M-46 -44 Q0 -62 46 -44 L40 -26 Q0 -42 -40 -26 Z" stroke="#ff9a3c"/>
        <path d="M-38 -25 L0 64 L38 -25" stroke="#ff6b1a"/>
        <path d="M-24 -12 Q-14 -4 -8 -16 Q2 -2 10 -15 Q20 -6 26 -14" stroke="#ffb347" stroke-width="3"/>
        <circle cx="-12" cy="8" r="6" stroke="#ff7a18" stroke-width="2.5"/>
        <circle cx="10" cy="18" r="5" stroke="#ff7a18" stroke-width="2.5"/>
        <circle cx="0" cy="40" r="4" stroke="#ffb347" stroke-width="2.5"/>
      </g><circle cx="90" cy="142" r="78" fill="#ff6b00" opacity="0.1"/>`,
  }),
  makeTheme({
    id: 'avocado', name: 'Avocado', bgColor: '#304046', glassRgb: '34, 48, 53',
    bgCss: 'linear-gradient(180deg, #35474e 0%, #27353a 100%)',
    outBg: '#5f8f72', outText: '#f0fdf4', inBg: 'rgba(34, 48, 53, 0.86)', inText: '#d1fae5', accent: '#86efac',
    artSvg: `<rect width="180" height="280" fill="#32444a"/>
      <g transform="translate(36 168) rotate(-8)"><path d="M0 -34 C22 -34 32 -4 32 16 C32 38 18 50 0 50 C-18 50 -32 38 -32 16 C-32 -4 -22 -34 0 -34 Z" fill="#6b917d"/><path d="M0 -28 C17 -28 25 -2 25 16 C25 33 14 43 0 43 C-14 43 -25 33 -25 16 C-25 -2 -17 -28 0 -28 Z" fill="#b4cfb0"/><ellipse cx="0" cy="24" rx="12" ry="13" fill="#7c5335"/></g>
      <g transform="translate(106 106) rotate(-14)"><path d="M0 -34 C22 -34 32 -4 32 16 C32 38 18 50 0 50 C-18 50 -32 38 -32 16 C-32 -4 -22 -34 0 -34 Z" fill="#6b917d"/><path d="M0 -28 C17 -28 25 -2 25 16 C25 33 14 43 0 43 C-14 43 -25 33 -25 16 C-25 -2 -17 -28 0 -28 Z" fill="#b4cfb0"/><ellipse cx="0" cy="24" rx="12" ry="13" fill="#7c5335"/></g>`,
  }),
  makeTheme({
    id: 'lollipop', name: 'Lollipop', bgColor: '#232852', glassRgb: '28, 32, 68',
    bgCss: 'linear-gradient(180deg, #272d5e 0%, #1a1f42 100%)',
    outBg: '#7c3aed', outText: '#f5f3ff', inBg: 'rgba(39, 44, 88, 0.88)', inText: '#e0e7ff', accent: '#c084fc',
    artSvg: `<defs><linearGradient id="lp1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#c026d3"/><stop offset="100%" stop-color="#2563eb"/></linearGradient></defs>
      <rect width="180" height="280" fill="#242956"/>
      <g transform="translate(50 74) rotate(-35)"><rect x="-3" y="18" width="6" height="58" rx="3" fill="#93c5fd" opacity="0.7"/><circle r="22" fill="url(#lp1)"/><ellipse cx="-7" cy="-7" rx="8" ry="5" fill="#fff" opacity="0.28"/></g>
      <g transform="translate(132 58) rotate(38)"><rect x="-3" y="18" width="6" height="54" rx="3" fill="#a78bfa" opacity="0.7"/><circle r="20" fill="#2563eb"/><circle r="13" fill="#9333ea" opacity="0.6"/></g>
      <g transform="translate(110 154) rotate(-28)"><rect x="-3" y="20" width="6" height="62" rx="3" fill="#c4b5fd" opacity="0.75"/><circle r="24" fill="url(#lp1)"/></g>
      <g transform="translate(42 204) rotate(24)"><rect x="-3" y="18" width="6" height="56" rx="3" fill="#60a5fa" opacity="0.7"/><circle r="21" fill="#1d4ed8"/><circle r="12" fill="#d946ef" opacity="0.55"/></g>`,
  }),
  makeTheme({
    id: 'music', name: 'Music', bgColor: '#050507', glassRgb: '18, 8, 28',
    bgCss: 'radial-gradient(circle at 50% 45%, #3b0764 0%, #09060d 62%, #000000 100%)',
    outBg: '#9333ea', outText: '#faf5ff', inBg: 'rgba(24, 17, 32, 0.88)', inText: '#f3e8ff', accent: '#e879f9',
    artSvg: `<rect width="180" height="280" fill="#060508"/>
      <g fill="none" stroke-width="2.4" opacity="0.9">
        <ellipse cx="90" cy="142" rx="18" ry="9" stroke="#38bdf8"/>
        <ellipse cx="90" cy="145" rx="34" ry="17" stroke="#c026d3"/>
        <ellipse cx="90" cy="148" rx="52" ry="26" stroke="#a855f7"/>
        <ellipse cx="90" cy="152" rx="70" ry="34" stroke="#ec4899"/>
        <ellipse cx="90" cy="156" rx="90" ry="44" stroke="#7c3aed"/>
        <ellipse cx="90" cy="160" rx="112" ry="56" stroke="#db2777" opacity="0.7"/>
      </g><circle cx="90" cy="142" r="9" fill="#7dd3fc" opacity="0.45"/>`,
  }),
  makeTheme({
    id: 'sky', name: 'Sky', bgColor: '#0b0a33', glassRgb: '12, 16, 56',
    bgCss: 'linear-gradient(180deg, #0b082e 0%, #10164e 55%, #080d2d 100%)',
    outBg: '#0ea5e9', outText: '#f0f9ff', inBg: 'rgba(17, 25, 66, 0.86)', inText: '#cffafe', accent: '#2dd4bf',
    artSvg: `<defs><linearGradient id="sk1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#c084fc" stop-opacity="0.75"/><stop offset="45%" stop-color="#2dd4bf" stop-opacity="0.9"/><stop offset="100%" stop-color="#0ea5e9" stop-opacity="0.6"/></linearGradient></defs>
      <rect width="180" height="280" fill="#0b0933"/>
      <path d="M-10 92 Q58 46 98 110 T190 78 L190 158 Q112 200 66 132 T-10 176 Z" fill="url(#sk1)" opacity="0.48"/>
      <path d="M-10 120 Q50 86 104 148 T190 108 L190 198 Q118 228 60 170 T-10 210 Z" fill="#22d3ee" opacity="0.32"/>
      <circle cx="28" cy="40" r="1.4" fill="#fff"/><circle cx="72" cy="24" r="1.2" fill="#fff"/><circle cx="142" cy="46" r="1.5" fill="#fff"/>`,
  }),
  makeTheme({
    id: 'celebration', name: 'Celebration', bgColor: '#040a2a', glassRgb: '8, 16, 56',
    bgCss: 'linear-gradient(180deg, #060f3d 0%, #03071d 100%)',
    outBg: '#2563eb', outText: '#eff6ff', inBg: 'rgba(12, 24, 71, 0.86)', inText: '#dbeafe', accent: '#f43f5e',
    artSvg: `<rect width="180" height="280" fill="#050b2e"/>
      <g opacity="0.9">
        <path d="M24 38 Q40 24 44 50" stroke="#38bdf8" stroke-width="6" stroke-linecap="round" fill="none"/>
        <path d="M128 24 Q146 42 122 58" stroke="#ec4899" stroke-width="6" stroke-linecap="round" fill="none"/>
        <path d="M68 112 Q94 96 90 132" stroke="#22d3ee" stroke-width="7" stroke-linecap="round" fill="none"/>
        <path d="M140 166 Q162 184 134 206" stroke="#3b82f6" stroke-width="7" stroke-linecap="round" fill="none"/>
        <circle cx="96" cy="48" r="5" fill="#facc15"/><circle cx="42" cy="128" r="6" fill="#f43f5e"/><circle cx="144" cy="96" r="5" fill="#38bdf8"/>
        <circle cx="94" cy="184" r="7" fill="#60a5fa"/><circle cx="118" cy="240" r="6" fill="#f472b6"/>
      </g>`,
  }),
  makeTheme({
    id: 'aurora', name: 'Aurora', bgColor: '#0f2848', glassRgb: '8, 34, 58',
    bgCss: 'linear-gradient(180deg, #0d3a55 0%, #102a52 55%, #16224e 100%)',
    outBg: '#0d9488', outText: '#f0fdfa', inBg: 'rgba(18, 44, 74, 0.86)', inText: '#ccfbf1', accent: '#2dd4bf',
    artSvg: `<defs><radialGradient id="au1" cx="50%" cy="32%" r="65%"><stop offset="0%" stop-color="#5eead4" stop-opacity="0.9"/><stop offset="40%" stop-color="#0d9488" stop-opacity="0.55"/><stop offset="100%" stop-color="#172554" stop-opacity="0"/></radialGradient></defs>
      <rect width="180" height="280" fill="#15244d"/><ellipse cx="90" cy="112" rx="110" ry="118" fill="url(#au1)"/>
      <path d="M12 210 Q90 48 168 210" fill="none" stroke="#99f6e4" stroke-width="18" opacity="0.16"/>`,
  }),
  makeTheme({
    id: 'constellations', name: 'Constellations', bgColor: '#1d1c3d', glassRgb: '26, 24, 58',
    bgCss: 'radial-gradient(circle at 50% 48%, #34306e 0%, #181735 72%, #111026 100%)',
    outBg: '#4f46e5', outText: '#eef2ff', inBg: 'rgba(37, 35, 75, 0.86)', inText: '#e0e7ff', accent: '#818cf8',
    artSvg: `<rect width="180" height="280" fill="#1e1c3f"/>
      <g stroke="#a5b4fc" stroke-width="0.9" opacity="0.6">
        <polyline points="24,42 56,58 72,34 102,48"/><polyline points="122,38 148,66 164,40"/>
        <polyline points="22,190 54,174 78,214 114,200"/>
      </g>
      <circle cx="90" cy="136" r="24" fill="#fb923c" opacity="0.85"/><circle cx="98" cy="128" r="22" fill="#312e81" opacity="0.72"/>
      <circle cx="24" cy="42" r="2.2" fill="#fff"/><circle cx="72" cy="34" r="2.5" fill="#fff"/><circle cx="148" cy="66" r="2" fill="#fff"/>`,
  }),
  makeTheme({
    id: 'cottage', name: 'Cottage', bgColor: '#1d2d2a', glassRgb: '22, 38, 34',
    bgCss: 'linear-gradient(180deg, #21303a 0%, #1d332a 60%, #111c19 100%)',
    outBg: '#2f6d4f', outText: '#ecfdf5', inBg: 'rgba(29, 43, 39, 0.88)', inText: '#d1fae5', accent: '#fbbf24',
    artSvg: `<rect width="180" height="280" fill="#213138"/>
      <circle cx="52" cy="54" r="16" fill="#fef08a" opacity="0.85"/><circle cx="59" cy="48" r="14" fill="#213138"/>
      <ellipse cx="90" cy="220" rx="135" ry="96" fill="#213d2e"/>
      <rect x="64" y="138" width="52" height="36" rx="2" fill="#4f3728"/><polygon points="56,142 90,112 124,142" fill="#2f221b"/>
      <rect x="74" y="150" width="12" height="12" fill="#fbbf24"/><circle cx="46" cy="196" r="3" fill="#fde047"/>`,
  }),
  makeTheme({
    id: 'lofi', name: 'Lo-Fi', bgColor: '#2d2786', glassRgb: '34, 26, 86',
    bgCss: 'linear-gradient(180deg, #3b1e8c 0%, #5b5fe6 52%, #7dd3fc 100%)',
    outBg: '#5b46f6', outText: '#eef2ff', inBg: 'rgba(39, 32, 102, 0.86)', inText: '#e0e7ff', accent: '#c4b5fd',
    artSvg: `<defs><linearGradient id="lf1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3c1b8a"/><stop offset="56%" stop-color="#6e6ae8"/><stop offset="100%" stop-color="#a5f3fc"/></linearGradient></defs>
      <rect width="180" height="280" fill="url(#lf1)"/>
      <circle cx="96" cy="96" r="14" fill="#fde68a"/><circle cx="101" cy="92" r="12" fill="#4f3ab0"/>
      <rect x="0" y="152" width="44" height="128" fill="#312e81"/><rect x="44" y="176" width="52" height="104" fill="#38bdf8" opacity="0.55"/>
      <rect x="96" y="142" width="48" height="138" fill="#2e2a7a"/><rect x="144" y="164" width="36" height="116" fill="#4338ca"/>`,
  }),
  makeTheme({
    id: 'bubble_tea', name: 'Bubble tea', bgColor: '#7a523e', glassRgb: '82, 52, 38',
    bgCss: 'linear-gradient(180deg, #865a44 0%, #6b4634 100%)',
    outBg: '#9a6443', outText: '#fff7ed', inBg: 'rgba(82, 53, 38, 0.86)', inText: '#ffedd5', accent: '#fbbf24',
    artSvg: `<rect width="180" height="280" fill="#7c5440"/>
      <g transform="translate(56 104)"><rect x="-14" y="-20" width="28" height="38" rx="6" fill="#d9a16c" stroke="#f5deb3" stroke-width="2"/><rect x="-3" y="-34" width="6" height="16" rx="2" fill="#f5deb3"/><circle cx="-6" cy="8" r="3" fill="#432818"/><circle cx="6" cy="8" r="3" fill="#432818"/></g>
      <g transform="translate(118 184) rotate(-8)"><rect x="-15" y="-22" width="30" height="42" rx="6" fill="#d9a16c" stroke="#f5deb3" stroke-width="2"/><rect x="-3" y="-36" width="6" height="16" rx="2" fill="#f5deb3"/><circle cx="-6" cy="9" r="3.2" fill="#432818"/><circle cx="6" cy="9" r="3.2" fill="#432818"/></g>`,
  }),
  makeTheme({
    id: 'foliage', name: 'Foliage', bgColor: '#052b2e', glassRgb: '6, 40, 42',
    bgCss: 'linear-gradient(180deg, #07383b 0%, #032022 100%)',
    outBg: '#0f766e', outText: '#f0fdfa', inBg: 'rgba(10, 43, 46, 0.88)', inText: '#ccfbf1', accent: '#2dd4bf',
    artSvg: `<rect width="180" height="280" fill="#052d30"/>
      <g fill="#0e5456" stroke="#14b8a6" stroke-width="1" opacity="0.85">
        <path d="M90 220 C36 168 24 88 94 34 C146 88 144 168 90 220 Z"/>
        <path d="M88 232 C18 190 0 118 22 68 C52 106 72 152 88 232 Z" fill="#093f42"/>
        <path d="M96 232 C152 192 178 134 162 84 C132 118 112 162 96 232 Z" fill="#0b4a4c"/>
      </g><path d="M90 220 L94 42" stroke="#2dd4bf" stroke-width="1.8" opacity="0.55"/>`,
  }),
  makeTheme({
    id: 'googly_eyes', name: 'Googly eyes', bgColor: '#2d3f42', glassRgb: '32, 46, 49',
    bgCss: 'linear-gradient(180deg, #34494c 0%, #243336 100%)',
    outBg: '#475569', outText: '#f8fafc', inBg: 'rgba(30, 44, 46, 0.88)', inText: '#e2e8f0', accent: '#cbd5e1',
    artSvg: `<rect width="180" height="280" fill="#314447"/>
      <circle cx="58" cy="138" r="28" fill="#e5e7eb" stroke="#9ca3af" stroke-width="2"/><circle cx="54" cy="144" r="14" fill="#111827"/><circle cx="49" cy="139" r="3" fill="#fff" opacity="0.6"/>
      <circle cx="122" cy="138" r="28" fill="#e5e7eb" stroke="#9ca3af" stroke-width="2"/><circle cx="118" cy="144" r="14" fill="#111827"/><circle cx="113" cy="139" r="3" fill="#fff" opacity="0.6"/>`,
  }),
  makeTheme({
    id: 'love', name: 'Love', bgColor: '#3f054d', glassRgb: '52, 8, 64',
    bgCss: 'linear-gradient(180deg, #5d056e 0%, #2a043d 100%)',
    outBg: '#c026d3', outText: '#fdf4ff', inBg: 'rgba(57, 11, 79, 0.88)', inText: '#f5d0fe', accent: '#f472b6',
    artSvg: `<defs><linearGradient id="lv1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#6b0a7a"/><stop offset="100%" stop-color="#2c043e"/></linearGradient></defs>
      <rect width="180" height="280" fill="url(#lv1)"/>
      <g fill="#d946ef" opacity="0.55">
        <path d="M52 78 C52 62 78 62 78 78 C78 96 52 114 52 114 C52 114 26 96 26 78 C26 62 52 62 52 78 Z"/>
        <path d="M84 198 C84 176 118 176 118 198 C118 222 84 246 84 246 C84 246 50 222 50 198 C50 176 84 176 84 198 Z" fill="#a21caf" opacity="0.8"/>
      </g>`,
  }),
  makeTheme({
    id: 'lucky_pink', name: 'Lucky pink', bgColor: '#2d1c28', glassRgb: '44, 24, 38',
    bgCss: 'linear-gradient(180deg, #35212f 0%, #241620 100%)',
    outBg: '#be185d', outText: '#fdf2f8', inBg: 'rgba(58, 34, 50, 0.88)', inText: '#fce7f3', accent: '#f472b6',
    artSvg: `<rect width="180" height="280" fill="#2e1d29"/>
      <g fill="#a46f8a" opacity="0.72" font-family="sans-serif" font-weight="900">
        <circle cx="38" cy="48" r="14"/><text x="31" y="53" font-size="14" fill="#2e1d29">8</text>
        <text x="132" y="64" font-size="24">7</text>
        <polygon points="108,100 116,122 138,122 120,135 127,156 108,142 89,156 96,135 78,122 100,122"/>
        <text x="136" y="232" font-size="24">7</text>
      </g>`,
  }),
  makeTheme({
    id: 'loops', name: 'Loops', bgColor: '#050505', glassRgb: '18, 18, 22',
    bgCss: 'linear-gradient(180deg, #141414 0%, #030303 100%)',
    outBg: '#3f3f46', outText: '#fafafa', inBg: 'rgba(24, 24, 27, 0.88)', inText: '#e4e4e7', accent: '#a1a1aa',
    artSvg: `<rect width="180" height="280" fill="#060606"/>
      <g fill="none" stroke-linecap="round">
        <path d="M-20 110 C40 70 120 160 200 118" stroke="#e4e4e7" stroke-width="14" opacity="0.24"/>
        <path d="M-20 132 C50 96 128 184 200 142" stroke="#a1a1aa" stroke-width="18" opacity="0.18"/>
        <path d="M-20 160 C60 118 140 208 200 168" stroke="#f4f4f5" stroke-width="10" opacity="0.28"/>
      </g>`,
  }),
  makeTheme({
    id: 'goth_charms', name: 'Goth charms', bgColor: '#252626', glassRgb: '28, 30, 32',
    bgCss: 'linear-gradient(180deg, #2a2b2b 0%, #1c1d1d 100%)',
    outBg: '#52525b', outText: '#f4f4f5', inBg: 'rgba(31, 32, 35, 0.88)', inText: '#d4d4d8', accent: '#9ca3af',
    artSvg: `<rect width="180" height="280" fill="#262727"/>
      <g fill="none" stroke="#9ca3af" stroke-width="3" opacity="0.65">
        <circle cx="90" cy="112" r="24"/><path d="M90 136 L90 218"/><path d="M90 192 L106 192"/>
        <circle cx="62" cy="148" r="14"/><circle cx="118" cy="148" r="14"/>
      </g>`,
  }),
  makeTheme({
    id: 'coffee', name: 'Coffee', bgColor: '#240f08', glassRgb: '34, 16, 10',
    bgCss: 'linear-gradient(180deg, #2b1209 0%, #1b0b05 100%)',
    outBg: '#9a3412', outText: '#fff7ed', inBg: 'rgba(46, 22, 13, 0.88)', inText: '#fed7aa', accent: '#f59e0b',
    artSvg: `<rect width="180" height="280" fill="#230e07"/>
      <g fill="none" stroke="#b45309" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" opacity="0.72">
        <path d="M52 128 L128 128 L118 194 L62 194 Z"/><path d="M126 140 C144 140 144 176 121 176"/>
        <path d="M44 202 L136 202"/><path d="M74 114 Q68 96 76 80"/><path d="M92 112 Q86 92 94 74"/>
      </g>`,
  }),

  // ===== 11 New Flower Designs (total = 18 + 11 = 29 designs) =====
  makeTheme({
    id: 'cherry_blossom', name: 'Cherry Blossom', bgColor: '#2c1626', glassRgb: '48, 22, 42',
    bgCss: 'linear-gradient(180deg, #3c1e34 0%, #6d3a58 58%, #281423 100%)',
    outBg: '#db2777', outText: '#fdf2f8', inBg: 'rgba(64, 30, 54, 0.86)', inText: '#fce7f3', accent: '#f9a8d4',
    artSvg: `<defs><linearGradient id="cbSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3c1e34"/><stop offset="60%" stop-color="#7c4262"/><stop offset="100%" stop-color="#2a1524"/></linearGradient></defs>
      <rect width="180" height="280" fill="url(#cbSky)"/>
      <path d="M-10 68 Q56 96 112 60 T190 86" fill="none" stroke="#4a2338" stroke-width="5"/>
      <g fill="#fbcfe8" opacity="0.82">
        <circle cx="38" cy="74" r="10"/><circle cx="54" cy="68" r="8"/><circle cx="88" cy="72" r="9"/><circle cx="134" cy="68" r="11"/><circle cx="152" cy="82" r="8"/>
      </g>
      <g fill="#f472b6" opacity="0.58">
        <ellipse cx="40" cy="146" rx="7" ry="3.4" transform="rotate(-24 40 146)"/>
        <ellipse cx="128" cy="168" rx="8" ry="3.8" transform="rotate(26 128 168)"/>
        <ellipse cx="76" cy="222" rx="6.5" ry="3.2" transform="rotate(-18 76 222)"/>
      </g>`,
  }),
  makeTheme({
    id: 'rose_garden', name: 'Rose Garden', bgColor: '#260812', glassRgb: '44, 10, 22',
    bgCss: 'linear-gradient(180deg, #3a0c1c 0%, #1c050e 65%, #110308 100%)',
    outBg: '#be123c', outText: '#fff1f2', inBg: 'rgba(58, 16, 30, 0.88)', inText: '#ffe4e6', accent: '#fb7185',
    artSvg: `<rect width="180" height="280" fill="#230711"/>
      <circle cx="90" cy="138" r="78" fill="#e11d48" opacity="0.14"/>
      <g transform="translate(90 132)">
        <circle r="30" fill="#9f1239"/><circle r="22" fill="#be123c"/><circle r="14" fill="#e11d48"/><circle r="7" fill="#fb7185"/>
        <path d="M-24 22 Q-42 36 -28 52 Q-10 42 -6 24 Z" fill="#14532d" opacity="0.85"/>
        <path d="M24 22 Q42 36 28 52 Q10 42 6 24 Z" fill="#166534" opacity="0.85"/>
      </g>
      <ellipse cx="38" cy="68" rx="11" ry="6" transform="rotate(-32 38 68)" fill="#fb7185" opacity="0.28"/>
      <ellipse cx="144" cy="212" rx="12" ry="6" transform="rotate(28 144 212)" fill="#f43f5e" opacity="0.25"/>`,
  }),
  makeTheme({
    id: 'sunflower', name: 'Sunflower', bgColor: '#241b06', glassRgb: '42, 32, 10',
    bgCss: 'linear-gradient(180deg, #3b2c0a 0%, #241b06 60%, #140f03 100%)',
    outBg: '#ca8a04', outText: '#fefce8', inBg: 'rgba(54, 42, 12, 0.88)', inText: '#fef08a', accent: '#facc15',
    artSvg: `<rect width="180" height="280" fill="#231a06"/>
      <circle cx="90" cy="138" r="82" fill="#facc15" opacity="0.12"/>
      <g transform="translate(90 138)">
        <g fill="#facc15" opacity="0.82">
          <ellipse cy="-36" rx="8" ry="18"/><ellipse cy="36" rx="8" ry="18"/><ellipse cx="-36" rx="18" ry="8"/><ellipse cx="36" rx="18" ry="8"/>
          <ellipse transform="rotate(45)" cy="-36" rx="8" ry="18"/><ellipse transform="rotate(45)" cy="36" rx="8" ry="18"/>
          <ellipse transform="rotate(-45)" cy="-36" rx="8" ry="18"/><ellipse transform="rotate(-45)" cy="36" rx="8" ry="18"/>
        </g>
        <circle r="20" fill="#451a03" stroke="#b45309" stroke-width="2"/>
      </g>`,
  }),
  makeTheme({
    id: 'lavender_fields', name: 'Lavender', bgColor: '#1f1238', glassRgb: '36, 22, 62',
    bgCss: 'linear-gradient(180deg, #311c59 0%, #20133b 60%, #130b24 100%)',
    outBg: '#7c3aed', outText: '#f5f3ff', inBg: 'rgba(46, 28, 82, 0.88)', inText: '#ede9fe', accent: '#c4b5fd',
    artSvg: `<rect width="180" height="280" fill="#1e1236"/>
      <g stroke="#4c1d95" stroke-width="2.5">
        <line x1="56" y1="240" x2="62" y2="96"/><line x1="90" y1="248" x2="90" y2="76"/><line x1="124" y1="240" x2="118" y2="104"/>
      </g>
      <g fill="#c4b5fd" opacity="0.8">
        <ellipse cx="62" cy="100" rx="6" ry="9"/><ellipse cx="56" cy="118" rx="6" ry="8"/><ellipse cx="66" cy="134" rx="5.5" ry="8"/>
        <ellipse cx="90" cy="82" rx="7" ry="10"/><ellipse cx="83" cy="102" rx="6" ry="9"/><ellipse cx="97" cy="118" rx="6" ry="9"/><ellipse cx="88" cy="136" rx="6" ry="8"/>
        <ellipse cx="118" cy="108" rx="6" ry="9"/><ellipse cx="124" cy="126" rx="6" ry="8"/>
      </g>`,
  }),
  makeTheme({
    id: 'lotus_mist', name: 'Lotus Mist', bgColor: '#111b33', glassRgb: '18, 28, 52',
    bgCss: 'linear-gradient(180deg, #1b2a4f 0%, #13203d 58%, #0b1224 100%)',
    outBg: '#db2777', outText: '#fdf2f8', inBg: 'rgba(26, 39, 72, 0.88)', inText: '#fce7f3', accent: '#f472b6',
    artSvg: `<rect width="180" height="280" fill="#121d38"/>
      <ellipse cx="90" cy="182" rx="68" ry="14" fill="#0d9488" opacity="0.28"/>
      <g transform="translate(90 162)">
        <path d="M0 -42 C18 -20 18 4 0 18 C-18 4 -18 -20 0 -42 Z" fill="#f9a8d4"/>
        <path d="M0 16 C-26 6 -40 -14 -38 -28 C-18 -22 -6 -4 0 16 Z" fill="#f472b6" opacity="0.88"/>
        <path d="M0 16 C26 6 40 -14 38 -28 C18 -22 6 -4 0 16 Z" fill="#f472b6" opacity="0.88"/>
        <path d="M0 18 C-38 14 -56 -2 -52 -12 C-30 -8 -14 4 0 18 Z" fill="#ec4899" opacity="0.72"/>
        <path d="M0 18 C38 14 56 -2 52 -12 C30 -8 14 4 0 18 Z" fill="#ec4899" opacity="0.72"/>
      </g>`,
  }),
  makeTheme({
    id: 'orchid_dusk', name: 'Orchid Dusk', bgColor: '#250f36', glassRgb: '42, 16, 62',
    bgCss: 'linear-gradient(180deg, #3b1757 0%, #210d30 62%, #14071e 100%)',
    outBg: '#9333ea', outText: '#faf5ff', inBg: 'rgba(54, 22, 78, 0.88)', inText: '#f3e8ff', accent: '#e879f9',
    artSvg: `<rect width="180" height="280" fill="#220e32"/>
      <circle cx="90" cy="136" r="72" fill="#c026d3" opacity="0.16"/>
      <g transform="translate(90 138)">
        <ellipse cx="0" cy="-26" rx="14" ry="24" fill="#d8b4fe"/>
        <ellipse cx="-26" cy="-4" rx="22" ry="13" transform="rotate(-14 -26 -4)" fill="#c084fc"/>
        <ellipse cx="26" cy="-4" rx="22" ry="13" transform="rotate(14 26 -4)" fill="#c084fc"/>
        <ellipse cx="-16" cy="24" rx="15" ry="20" transform="rotate(24 -16 24)" fill="#a855f7"/>
        <ellipse cx="16" cy="24" rx="15" ry="20" transform="rotate(-24 16 24)" fill="#a855f7"/>
        <circle r="9" fill="#facc15"/>
      </g>`,
  }),
  makeTheme({
    id: 'hibiscus_glow', name: 'Hibiscus', bgColor: '#2e0e18', glassRgb: '52, 18, 28',
    bgCss: 'linear-gradient(180deg, #4a1425 0%, #2b0c16 62%, #17060c 100%)',
    outBg: '#e11d48', outText: '#fff1f2', inBg: 'rgba(66, 20, 34, 0.88)', inText: '#ffe4e6', accent: '#fb7185',
    artSvg: `<rect width="180" height="280" fill="#2b0d17"/>
      <g transform="translate(90 138)">
        <circle cx="0" cy="-24" r="20" fill="#fb7185" opacity="0.88"/>
        <circle cx="23" cy="-7" r="20" fill="#f43f5e" opacity="0.88"/>
        <circle cx="14" cy="20" r="20" fill="#e11d48" opacity="0.88"/>
        <circle cx="-14" cy="20" r="20" fill="#f43f5e" opacity="0.88"/>
        <circle cx="-23" cy="-7" r="20" fill="#fb7185" opacity="0.88"/>
        <line x1="0" y1="0" x2="22" y2="-22" stroke="#fde047" stroke-width="3" stroke-linecap="round"/>
        <circle cx="22" cy="-22" r="4" fill="#fef08a"/><circle r="6" fill="#881337"/>
      </g>`,
  }),
  makeTheme({
    id: 'camellia_night', name: 'Camellia', bgColor: '#121218', glassRgb: '22, 20, 30',
    bgCss: 'linear-gradient(180deg, #1d1a26 0%, #100f16 65%, #09080d 100%)',
    outBg: '#ec4899', outText: '#fdf2f8', inBg: 'rgba(32, 28, 42, 0.90)', inText: '#fce7f3', accent: '#f9a8d4',
    artSvg: `<rect width="180" height="280" fill="#121118"/>
      <g transform="translate(90 140)">
        <circle cx="0" cy="-18" r="18" fill="#f9a8d4" opacity="0.86"/>
        <circle cx="17" cy="-6" r="18" fill="#f472b6" opacity="0.86"/>
        <circle cx="11" cy="14" r="18" fill="#fbcfe8" opacity="0.86"/>
        <circle cx="-11" cy="14" r="18" fill="#f472b6" opacity="0.86"/>
        <circle cx="-17" cy="-6" r="18" fill="#f9a8d4" opacity="0.86"/>
        <circle r="10" fill="#fde047" opacity="0.92"/>
      </g>`,
  }),
  makeTheme({
    id: 'daisy_breeze', name: 'Daisy Breeze', bgColor: '#0c2429', glassRgb: '14, 38, 44',
    bgCss: 'linear-gradient(180deg, #133b42 0%, #0d272c 60%, #07161a 100%)',
    outBg: '#0d9488', outText: '#f0fdfa', inBg: 'rgba(18, 48, 54, 0.88)', inText: '#ccfbf1', accent: '#5eead4',
    artSvg: `<rect width="180" height="280" fill="#0c252b"/>
      <g transform="translate(58 102)"><g fill="#f8fafc" opacity="0.9"><ellipse cy="-14" rx="5" ry="11"/><ellipse cy="14" rx="5" ry="11"/><ellipse cx="-14" rx="11" ry="5"/><ellipse cx="14" rx="11" ry="5"/><ellipse transform="rotate(45)" cy="-14" rx="5" ry="11"/><ellipse transform="rotate(45)" cy="14" rx="5" ry="11"/></g><circle r="7" fill="#facc15"/></g>
      <g transform="translate(124 182) scale(1.18)"><g fill="#f8fafc" opacity="0.88"><ellipse cy="-14" rx="5" ry="11"/><ellipse cy="14" rx="5" ry="11"/><ellipse cx="-14" rx="11" ry="5"/><ellipse cx="14" rx="11" ry="5"/><ellipse transform="rotate(45)" cy="-14" rx="5" ry="11"/><ellipse transform="rotate(45)" cy="14" rx="5" ry="11"/></g><circle r="7" fill="#fbbf24"/></g>`,
  }),
  makeTheme({
    id: 'peony_silk', name: 'Peony Silk', bgColor: '#2e1b28', glassRgb: '52, 30, 44',
    bgCss: 'linear-gradient(180deg, #4a2a3e 0%, #2d1926 62%, #1a0f16 100%)',
    outBg: '#be185d', outText: '#fdf2f8', inBg: 'rgba(66, 38, 56, 0.88)', inText: '#fce7f3', accent: '#f9a8d4',
    artSvg: `<rect width="180" height="280" fill="#2c1926"/>
      <circle cx="90" cy="140" r="80" fill="#f9a8d4" opacity="0.12"/>
      <g transform="translate(90 140)" fill-opacity="0.72">
        <circle r="40" fill="#be185d"/><circle r="31" fill="#ec4899"/><circle r="22" fill="#f9a8d4"/><circle r="13" fill="#fbcfe8"/><circle r="6" fill="#fef08a"/>
      </g>`,
  }),
  makeTheme({
    id: 'jasmine_moon', name: 'Jasmine Moon', bgColor: '#0c152e', glassRgb: '14, 24, 52',
    bgCss: 'linear-gradient(180deg, #132247 0%, #0b142c 62%, #060b18 100%)',
    outBg: '#2563eb', outText: '#eff6ff', inBg: 'rgba(20, 34, 68, 0.88)', inText: '#e0f2fe', accent: '#93c5fd',
    artSvg: `<rect width="180" height="280" fill="#0b142b"/>
      <circle cx="122" cy="70" r="24" fill="#fef9c3" opacity="0.9"/><circle cx="130" cy="64" r="21" fill="#0e1b3a"/>
      <g transform="translate(64 164)"><g fill="#f8fafc" opacity="0.92"><ellipse cy="-16" rx="6" ry="13"/><ellipse transform="rotate(72)" cy="-16" rx="6" ry="13"/><ellipse transform="rotate(144)" cy="-16" rx="6" ry="13"/><ellipse transform="rotate(216)" cy="-16" rx="6" ry="13"/><ellipse transform="rotate(288)" cy="-16" rx="6" ry="13"/></g><circle r="5" fill="#fde047"/></g>
      <g transform="translate(122 204) scale(0.75)"><g fill="#e0f2fe" opacity="0.86"><ellipse cy="-16" rx="6" ry="13"/><ellipse transform="rotate(72)" cy="-16" rx="6" ry="13"/><ellipse transform="rotate(144)" cy="-16" rx="6" ry="13"/><ellipse transform="rotate(216)" cy="-16" rx="6" ry="13"/><ellipse transform="rotate(288)" cy="-16" rx="6" ry="13"/></g><circle r="5" fill="#fde047"/></g>`,
  }),
];

export function getChatRoomThemeById(id: string): ChatRoomThemePreset | undefined {
  return CHAT_ROOM_THEMES.find((t) => t.id === id);
}

export function getChatRoomThemeWallpaperUrl(theme: ChatRoomThemePreset): string {
  if (!theme.artSvg) return '';
  return wrapSvgDataUri(theme.artSvg);
}

function clearRoomThemeVars(chatRoom: HTMLElement | null): void {
  if (!chatRoom) return;
  chatRoom.removeAttribute('data-room-theme');
  for (const name of ROOM_THEME_CSS_VARS) {
    chatRoom.style.removeProperty(name);
  }
}

function applyRoomThemeVars(chatRoom: HTMLElement | null, theme: ChatRoomThemePreset, attrId: string): void {
  if (!chatRoom) return;
  chatRoom.setAttribute('data-room-theme', attrId);
  chatRoom.style.setProperty('--chat-out-bg', theme.outBg);
  chatRoom.style.setProperty('--chat-out-text', theme.outText);
  chatRoom.style.setProperty('--chat-out-border', theme.outBorder || 'rgba(255,255,255,0.20)');
  chatRoom.style.setProperty('--chat-in-bg', theme.inBg);
  chatRoom.style.setProperty('--chat-in-text', theme.inText);
  chatRoom.style.setProperty('--chat-in-border', theme.inBorder || 'rgba(255,255,255,0.14)');
  chatRoom.style.setProperty('--chat-header-bg', theme.headerBg);
  chatRoom.style.setProperty('--chat-header-border', theme.headerBorder);
  chatRoom.style.setProperty('--chat-header-text', theme.headerText);
  chatRoom.style.setProperty('--chat-header-sub', theme.headerSub);
  chatRoom.style.setProperty('--chat-header-icon', theme.headerIcon);
  chatRoom.style.setProperty('--chat-input-bar-bg', theme.inputBarBg);
  chatRoom.style.setProperty('--chat-input-bar-border', theme.inputBarBorder);
  chatRoom.style.setProperty('--chat-input-pill-bg', theme.inputPillBg);
  chatRoom.style.setProperty('--chat-input-pill-border', theme.inputPillBorder);
  chatRoom.style.setProperty('--chat-input-text', theme.inputText);
  chatRoom.style.setProperty('--chat-input-placeholder', theme.inputPlaceholder);
  chatRoom.style.setProperty('--chat-input-icon', theme.inputIcon);
  chatRoom.style.setProperty('--chat-accent', theme.accent);
  chatRoom.style.setProperty('--chat-accent-bg', theme.accentBg);
  chatRoom.style.setProperty('--chat-accent-text', theme.accentText);
}

export function applyChatRoomThemeToContainer(savedValue: string | null | undefined): void {
  const msgContainer = document.getElementById('messages-container');
  const chatRoom = document.getElementById('chat-room');
  if (!msgContainer) return;

  const val = (savedValue || '').trim();
  if (!val || val === 'theme:default') {
    msgContainer.style.backgroundImage = '';
    msgContainer.style.backgroundColor = '';
    msgContainer.style.backgroundSize = '';
    msgContainer.style.backgroundPosition = '';
    clearRoomThemeVars(chatRoom);
    return;
  }

  if (val.startsWith('theme:')) {
    const presetId = val.slice(6);
    const preset = getChatRoomThemeById(presetId);
    if (preset && !preset.isUpload && !preset.isDefault) {
      const artUrl = getChatRoomThemeWallpaperUrl(preset);
      msgContainer.style.backgroundColor = preset.bgColor;
      msgContainer.style.backgroundImage = artUrl ? `${artUrl}, ${preset.bgCss}` : preset.bgCss;
      msgContainer.style.backgroundSize = 'cover';
      msgContainer.style.backgroundPosition = 'center';
      applyRoomThemeVars(chatRoom, preset, preset.id);
      return;
    }
    clearRoomThemeVars(chatRoom);
    return;
  }

  if (val.startsWith('data:') || val.startsWith('http')) {
    const uploadPreset = getChatRoomThemeById('upload_image');
    msgContainer.style.backgroundImage = `linear-gradient(180deg, rgba(15,23,42,0.18), rgba(15,23,42,0.28)), url('${val}')`;
    msgContainer.style.backgroundSize = 'cover';
    msgContainer.style.backgroundPosition = 'center';
    msgContainer.style.backgroundColor = '#0f172a';
    if (uploadPreset) {
      applyRoomThemeVars(chatRoom, uploadPreset, 'custom');
    }
  } else {
    msgContainer.style.backgroundImage = '';
    msgContainer.style.backgroundColor = val;
    clearRoomThemeVars(chatRoom);
  }
}

export function getScopedChatThemeKey(activeChatId: string | null | undefined, uid?: string | null): string {
  const safeChatId = (activeChatId || '').trim();
  const safeUid = (uid || '').trim();
  if (!safeChatId || !safeUid) return '';
  return `syphra_chat_theme_${safeUid}_${safeChatId}`;
}

export function renderChatThemeSheetGrid(activeChatId: string | null, myUid?: string | null): void {
  const grid = document.getElementById('chat-theme-sheet-grid');
  if (!grid) return;
  const storageKey = getScopedChatThemeKey(activeChatId, myUid);
  const saved = storageKey ? localStorage.getItem(storageKey) || '' : '';
  const selectedId = !saved ? 'default' : saved.startsWith('theme:') ? saved.slice(6) : 'upload_image';

  grid.innerHTML = CHAT_ROOM_THEMES.map((t) => {
    const isSelected = t.isUpload ? selectedId === 'upload_image' : selectedId === t.id;
    const action = t.isUpload
      ? `onclick="triggerThemeGallery()"`
      : t.isDefault
        ? `onclick="setChatTheme('theme:default')"`
        : `onclick="setChatTheme('theme:${escapeHtml(t.id)}')"`;
    const thumbInner = t.isUpload
      ? `<div class="w-full h-full flex flex-col items-center justify-center gap-2 p-2" style="background:${t.bgCss}">
           <span class="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center text-white shadow-sm">
             <i class="far fa-image text-xl"></i>
           </span>
           <span class="text-[9.5px] font-bold text-white/80 text-center leading-tight">Gallery</span>
         </div>`
      : `<svg class="w-full h-full block" viewBox="0 0 180 280" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${t.artSvg}</svg>`;

    return `
      <button type="button" ${action} data-chat-theme-card="${escapeHtml(t.id)}" class="group flex flex-col items-start gap-1.5 text-left active:scale-[0.97] transition focus:outline-none">
        <div class="relative w-full aspect-[9/14] rounded-2xl overflow-hidden border-2 ${isSelected ? 'border-blue-500 ring-2 ring-blue-500/40' : 'border-white/10'} bg-zinc-900 shadow-sm">
          ${thumbInner}
          ${isSelected ? `<span class="absolute top-2 right-2 w-6 h-6 rounded-full bg-blue-600 text-white text-[10px] flex items-center justify-center shadow-lg"><i class="fas fa-check"></i></span>` : ''}
        </div>
        <span class="text-[11.5px] font-semibold text-[var(--sy-text)] truncate w-full px-0.5">${escapeHtml(t.name)}</span>
      </button>`;
  }).join('');
}
