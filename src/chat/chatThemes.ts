import { escapeHtml } from '../utils/sanitize';

export interface ChatRoomThemePreset {
  id: string;
  name: string;
  isUpload?: boolean;
  isDefault?: boolean;
  /** Wallpaper SVG data URI or CSS gradient fallback */
  bgCss: string;
  bgColor: string;
  outBg: string;
  outText: string;
  inBg: string;
  inText: string;
  accent: string;
  /** Crisp illustrated inline SVG markup rendered inside the 3-column card thumbnail */
  artSvg: string;
}

function wrapSvgDataUri(innerSvg: string): string {
  const full = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 280" preserveAspectRatio="xMidYMid slice">${innerSvg}</svg>`;
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(full)}")`;
}

/**
 * Exactly 27 visual chat themes matching the user's 3 reference screenshots (9 per page, 3 columns).
 * No reaction/effect tabs — clean bottom-sheet 3-column theme picker with custom image upload.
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
    inBg: '#1e293b',
    inText: '#f8fafc',
    accent: '#3b82f6',
    artSvg: `<defs><linearGradient id="syDefBg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f172a"/><stop offset="55%" stop-color="#1e293b"/><stop offset="100%" stop-color="#1d4ed8"/></linearGradient></defs>
      <rect width="180" height="280" fill="url(#syDefBg)"/>
      <circle cx="145" cy="54" r="56" fill="#3b82f6" opacity="0.18"/>
      <circle cx="34" cy="224" r="64" fill="#6366f1" opacity="0.16"/>
      <rect x="22" y="100" width="96" height="30" rx="14" fill="#334155" opacity="0.95"/>
      <rect x="62" y="144" width="96" height="32" rx="14" fill="#2563eb"/>
      <text x="90" y="218" text-anchor="middle" font-family="system-ui,sans-serif" font-size="18" font-weight="800" fill="#dbeafe" opacity="0.88">SYPHRA</text>`,
  },
  // --- Page 1 (9 themes) ---
  {
    id: 'pizza',
    name: 'Pizza',
    bgColor: '#0e0a07',
    bgCss: 'linear-gradient(180deg, #120c08 0%, #090604 100%)',
    outBg: '#ea580c',
    outText: '#fff7ed',
    inBg: '#231813',
    inText: '#fed7aa',
    accent: '#fb923c',
    artSvg: `<rect width="180" height="280" fill="#0d0907"/>
      <g transform="translate(90 142) rotate(-18)" fill="none" stroke="#ff7a18" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">
        <path d="M-46 -44 Q0 -62 46 -44 L40 -26 Q0 -42 -40 -26 Z" stroke="#ff9a3c"/>
        <path d="M-38 -25 L0 64 L38 -25" stroke="#ff6b1a"/>
        <path d="M-24 -12 Q-14 -4 -8 -16 Q2 -2 10 -15 Q20 -6 26 -14" stroke="#ffb347" stroke-width="3"/>
        <circle cx="-12" cy="8" r="6" stroke="#ff7a18" stroke-width="2.5"/>
        <circle cx="10" cy="18" r="5" stroke="#ff7a18" stroke-width="2.5"/>
        <circle cx="0" cy="40" r="4" stroke="#ffb347" stroke-width="2.5"/>
        <circle cx="-9" cy="-4" r="2.2" fill="#ffb347" stroke="none"/>
        <circle cx="6" cy="-4" r="2.2" fill="#ffb347" stroke="none"/>
        <path d="M-7 2 Q-1 7 5 2" stroke="#ffb347" stroke-width="2.5"/>
      </g>
      <circle cx="90" cy="142" r="78" fill="#ff6b00" opacity="0.1"/>`,
  },
  {
    id: 'avocado',
    name: 'Avocado',
    bgColor: '#304046',
    bgCss: 'linear-gradient(180deg, #35474e 0%, #27353a 100%)',
    outBg: '#6d9b7f',
    outText: '#f0fdf4',
    inBg: '#223035',
    inText: '#d1fae5',
    accent: '#86efac',
    artSvg: `<rect width="180" height="280" fill="#32444a"/>
      <g transform="translate(36 168) rotate(-8)">
        <path d="M0 -34 C22 -34 32 -4 32 16 C32 38 18 50 0 50 C-18 50 -32 38 -32 16 C-32 -4 -22 -34 0 -34 Z" fill="#6b917d"/>
        <path d="M0 -28 C17 -28 25 -2 25 16 C25 33 14 43 0 43 C-14 43 -25 33 -25 16 C-25 -2 -17 -28 0 -28 Z" fill="#b4cfb0"/>
        <ellipse cx="0" cy="24" rx="12" ry="13" fill="#7c5335"/>
        <circle cx="-7" cy="-4" r="2" fill="#2c3e3a"/><circle cx="7" cy="-4" r="2" fill="#2c3e3a"/>
      </g>
      <g transform="translate(106 106) rotate(-14)">
        <path d="M0 -34 C22 -34 32 -4 32 16 C32 38 18 50 0 50 C-18 50 -32 38 -32 16 C-32 -4 -22 -34 0 -34 Z" fill="#6b917d"/>
        <path d="M0 -28 C17 -28 25 -2 25 16 C25 33 14 43 0 43 C-14 43 -25 33 -25 16 C-25 -2 -17 -28 0 -28 Z" fill="#b4cfb0"/>
        <ellipse cx="0" cy="24" rx="12" ry="13" fill="#7c5335"/>
        <circle cx="-7" cy="-4" r="2" fill="#2c3e3a"/><circle cx="7" cy="-4" r="2" fill="#2c3e3a"/>
      </g>
      <g transform="translate(160 60) rotate(12)">
        <path d="M0 -28 C18 -28 26 -4 26 14 C26 32 14 42 0 42 C-14 42 -26 32 -26 14 C-26 -4 -18 -28 0 -28 Z" fill="#6b917d"/>
        <path d="M0 -22 C14 -22 20 -2 20 14 C20 27 11 35 0 35 C-11 35 -20 27 -20 14 C-20 -2 -14 -22 0 -22 Z" fill="#b4cfb0"/>
        <ellipse cx="0" cy="20" rx="10" ry="11" fill="#7c5335"/>
      </g>`,
  },
  {
    id: 'lollipop',
    name: 'Lollipop',
    bgColor: '#232852',
    bgCss: 'linear-gradient(180deg, #272d5e 0%, #1a1f42 100%)',
    outBg: '#7c3aed',
    outText: '#f5f3ff',
    inBg: '#272c58',
    inText: '#e0e7ff',
    accent: '#a855f7',
    artSvg: `<defs><linearGradient id="lp1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#c026d3"/><stop offset="100%" stop-color="#2563eb"/></linearGradient></defs>
      <rect width="180" height="280" fill="#242956"/>
      <g transform="translate(50 74) rotate(-35)"><rect x="-3" y="18" width="6" height="58" rx="3" fill="#93c5fd" opacity="0.7"/><circle r="22" fill="url(#lp1)"/><ellipse cx="-7" cy="-7" rx="8" ry="5" fill="#fff" opacity="0.28"/></g>
      <g transform="translate(132 58) rotate(38)"><rect x="-3" y="18" width="6" height="54" rx="3" fill="#a78bfa" opacity="0.7"/><circle r="20" fill="#2563eb"/><circle r="13" fill="#9333ea" opacity="0.6"/><ellipse cx="-6" cy="-7" rx="7" ry="4" fill="#fff" opacity="0.25"/></g>
      <g transform="translate(110 154) rotate(-28)"><rect x="-3" y="20" width="6" height="62" rx="3" fill="#c4b5fd" opacity="0.75"/><circle r="24" fill="url(#lp1)"/><ellipse cx="-8" cy="-8" rx="8" ry="5" fill="#fff" opacity="0.3"/></g>
      <g transform="translate(42 204) rotate(24)"><rect x="-3" y="18" width="6" height="56" rx="3" fill="#60a5fa" opacity="0.7"/><circle r="21" fill="#1d4ed8"/><circle r="12" fill="#d946ef" opacity="0.55"/></g>
      <g transform="translate(148 228) rotate(-52)"><rect x="-3" y="16" width="6" height="50" rx="3" fill="#f0abfc" opacity="0.6"/><circle r="19" fill="#9333ea"/></g>`,
  },
  {
    id: 'music',
    name: 'Music',
    bgColor: '#050507',
    bgCss: 'radial-gradient(circle at 50% 45%, #3b0764 0%, #09060d 62%, #000000 100%)',
    outBg: '#9333ea',
    outText: '#faf5ff',
    inBg: '#181120',
    inText: '#f3e8ff',
    accent: '#e879f9',
    artSvg: `<rect width="180" height="280" fill="#060508"/>
      <g fill="none" stroke-width="2.4" opacity="0.9">
        <ellipse cx="90" cy="142" rx="18" ry="9" stroke="#38bdf8"/>
        <ellipse cx="90" cy="145" rx="34" ry="17" stroke="#c026d3"/>
        <ellipse cx="90" cy="148" rx="52" ry="26" stroke="#a855f7"/>
        <ellipse cx="90" cy="152" rx="70" ry="34" stroke="#ec4899"/>
        <ellipse cx="90" cy="156" rx="90" ry="44" stroke="#7c3aed"/>
        <ellipse cx="90" cy="160" rx="112" ry="56" stroke="#db2777" opacity="0.7"/>
      </g>
      <circle cx="90" cy="142" r="9" fill="#7dd3fc" opacity="0.45"/>`,
  },
  {
    id: 'sky',
    name: 'Sky',
    bgColor: '#0b0a33',
    bgCss: 'linear-gradient(180deg, #0b082e 0%, #10164e 55%, #080d2d 100%)',
    outBg: '#0ea5e9',
    outText: '#f0f9ff',
    inBg: '#111942',
    inText: '#cffafe',
    accent: '#2dd4bf',
    artSvg: `<defs><linearGradient id="sk1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#c084fc" stop-opacity="0.75"/><stop offset="45%" stop-color="#2dd4bf" stop-opacity="0.9"/><stop offset="100%" stop-color="#0ea5e9" stop-opacity="0.6"/></linearGradient></defs>
      <rect width="180" height="280" fill="#0b0933"/>
      <path d="M-10 92 Q58 46 98 110 T190 78 L190 158 Q112 200 66 132 T-10 176 Z" fill="url(#sk1)" opacity="0.48"/>
      <path d="M-10 120 Q50 86 104 148 T190 108 L190 198 Q118 228 60 170 T-10 210 Z" fill="#22d3ee" opacity="0.32"/>
      <circle cx="28" cy="40" r="1.4" fill="#fff"/><circle cx="72" cy="24" r="1.2" fill="#fff"/><circle cx="142" cy="46" r="1.5" fill="#fff"/>
      <circle cx="154" cy="196" r="1.1" fill="#fff"/><circle cx="38" cy="230" r="1.4" fill="#fff"/><circle cx="102" cy="244" r="1" fill="#fff"/>`,
  },
  {
    id: 'celebration',
    name: 'Celebration',
    bgColor: '#040a2a',
    bgCss: 'linear-gradient(180deg, #060f3d 0%, #03071d 100%)',
    outBg: '#2563eb',
    outText: '#eff6ff',
    inBg: '#0c1847',
    inText: '#dbeafe',
    accent: '#f43f5e',
    artSvg: `<rect width="180" height="280" fill="#050b2e"/>
      <g opacity="0.9">
        <path d="M24 38 Q40 24 44 50" stroke="#38bdf8" stroke-width="6" stroke-linecap="round" fill="none"/>
        <path d="M128 24 Q146 42 122 58" stroke="#ec4899" stroke-width="6" stroke-linecap="round" fill="none"/>
        <path d="M68 112 Q94 96 90 132" stroke="#22d3ee" stroke-width="7" stroke-linecap="round" fill="none"/>
        <path d="M140 166 Q162 184 134 206" stroke="#3b82f6" stroke-width="7" stroke-linecap="round" fill="none"/>
        <path d="M28 190 Q52 212 36 238" stroke="#8b5cf6" stroke-width="6" stroke-linecap="round" fill="none"/>
        <circle cx="96" cy="48" r="5" fill="#facc15"/><circle cx="42" cy="128" r="6" fill="#f43f5e"/><circle cx="144" cy="96" r="5" fill="#38bdf8"/>
        <circle cx="94" cy="184" r="7" fill="#60a5fa"/><circle cx="118" cy="240" r="6" fill="#f472b6"/><circle cx="62" cy="248" r="5" fill="#34d399"/>
      </g>`,
  },
  {
    id: 'aurora',
    name: 'Aurora',
    bgColor: '#0f2848',
    bgCss: 'linear-gradient(180deg, #0d3a55 0%, #102a52 55%, #16224e 100%)',
    outBg: '#0d9488',
    outText: '#f0fdfa',
    inBg: '#122c4a',
    inText: '#ccfbf1',
    accent: '#2dd4bf',
    artSvg: `<defs><radialGradient id="au1" cx="50%" cy="32%" r="65%"><stop offset="0%" stop-color="#5eead4" stop-opacity="0.9"/><stop offset="40%" stop-color="#0d9488" stop-opacity="0.55"/><stop offset="100%" stop-color="#172554" stop-opacity="0"/></radialGradient></defs>
      <rect width="180" height="280" fill="#15244d"/>
      <ellipse cx="90" cy="112" rx="110" ry="118" fill="url(#au1)"/>
      <path d="M12 210 Q90 48 168 210" fill="none" stroke="#99f6e4" stroke-width="18" opacity="0.16"/>
      <path d="M36 226 Q90 88 144 226" fill="none" stroke="#5eead4" stroke-width="14" opacity="0.18"/>`,
  },
  {
    id: 'constellations',
    name: 'Constellations',
    bgColor: '#1d1c3d',
    bgCss: 'radial-gradient(circle at 50% 48%, #34306e 0%, #181735 72%, #111026 100%)',
    outBg: '#4f46e5',
    outText: '#eef2ff',
    inBg: '#25234b',
    inText: '#e0e7ff',
    accent: '#818cf8',
    artSvg: `<rect width="180" height="280" fill="#1e1c3f"/>
      <g stroke="#a5b4fc" stroke-width="0.9" opacity="0.6">
        <polyline points="24,42 56,58 72,34 102,48"/><polyline points="122,38 148,66 164,40"/>
        <polyline points="22,190 54,174 78,214 114,200"/><polyline points="132,188 158,224 128,248"/>
      </g>
      <circle cx="90" cy="136" r="24" fill="#fb923c" opacity="0.85"/>
      <circle cx="98" cy="128" r="22" fill="#312e81" opacity="0.72"/>
      <circle cx="144" cy="84" r="11" fill="#6366f1"/><circle cx="38" cy="108" r="9" fill="#818cf8" opacity="0.8"/>
      <circle cx="24" cy="42" r="2.2" fill="#fff"/><circle cx="56" cy="58" r="2" fill="#fff"/><circle cx="72" cy="34" r="2.5" fill="#fff"/>
      <circle cx="102" cy="48" r="2" fill="#fff"/><circle cx="148" cy="66" r="2" fill="#fff"/><circle cx="54" cy="174" r="2.2" fill="#fff"/>
      <circle cx="78" cy="214" r="2" fill="#fff"/><circle cx="158" cy="224" r="2.2" fill="#fff"/>`,
  },
  {
    id: 'cottage',
    name: 'Cottage',
    bgColor: '#1d2d2a',
    bgCss: 'linear-gradient(180deg, #21303a 0%, #1d332a 60%, #111c19 100%)',
    outBg: '#2f6d4f',
    outText: '#ecfdf5',
    inBg: '#1d2b27',
    inText: '#d1fae5',
    accent: '#fbbf24',
    artSvg: `<rect width="180" height="280" fill="#213138"/>
      <circle cx="52" cy="54" r="16" fill="#fef08a" opacity="0.85"/><circle cx="59" cy="48" r="14" fill="#213138"/>
      <ellipse cx="90" cy="220" rx="135" ry="96" fill="#213d2e"/>
      <polygon points="10,168 30,110 50,168" fill="#172c22"/><polygon points="130,168 152,102 174,168" fill="#172c22"/>
      <rect x="64" y="138" width="52" height="36" rx="2" fill="#4f3728"/>
      <polygon points="56,142 90,112 124,142" fill="#2f221b"/>
      <rect x="74" y="150" width="12" height="12" fill="#fbbf24"/><rect x="96" y="150" width="10" height="24" fill="#3a281d"/>
      <path d="M98 174 Q74 206 112 240 T94 282" stroke="#5d4838" stroke-width="18" fill="none" stroke-linecap="round"/>
      <circle cx="46" cy="196" r="3" fill="#fde047"/><circle cx="134" cy="190" r="2.6" fill="#fde047"/><circle cx="122" cy="228" r="2.8" fill="#fde047"/>`,
  },

  // --- Page 2 (9 themes) ---
  {
    id: 'lofi',
    name: 'Lo-Fi',
    bgColor: '#2d2786',
    bgCss: 'linear-gradient(180deg, #3b1e8c 0%, #5b5fe6 52%, #7dd3fc 100%)',
    outBg: '#5b46f6',
    outText: '#eef2ff',
    inBg: '#272066',
    inText: '#e0e7ff',
    accent: '#c4b5fd',
    artSvg: `<defs><linearGradient id="lf1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3c1b8a"/><stop offset="56%" stop-color="#6e6ae8"/><stop offset="100%" stop-color="#a5f3fc"/></linearGradient></defs>
      <rect width="180" height="280" fill="url(#lf1)"/>
      <circle cx="96" cy="96" r="14" fill="#fde68a"/><circle cx="101" cy="92" r="12" fill="#4f3ab0"/>
      <rect x="0" y="152" width="44" height="128" fill="#312e81"/>
      <rect x="44" y="176" width="52" height="104" fill="#38bdf8" opacity="0.55"/>
      <rect x="96" y="142" width="48" height="138" fill="#2e2a7a"/>
      <rect x="144" y="164" width="36" height="116" fill="#4338ca"/>
      <g fill="#fef9c3" opacity="0.85"><rect x="12" y="166" width="8" height="8"/><rect x="26" y="182" width="8" height="8"/><rect x="110" y="158" width="9" height="9"/><rect x="124" y="176" width="9" height="9"/></g>
      <path d="M0 242 L180 242 L180 280 L0 280 Z" fill="#1e1b4b"/>
      <circle cx="88" cy="214" r="10" fill="#e0e7ff"/><ellipse cx="88" cy="232" rx="11" ry="13" fill="#e0e7ff"/>
      <polygon points="80,208 82,196 89,205" fill="#e0e7ff"/><polygon points="90,205 96,196 97,208" fill="#e0e7ff"/>`,
  },
  {
    id: 'bubble_tea',
    name: 'Bubble tea',
    bgColor: '#7a523e',
    bgCss: 'linear-gradient(180deg, #865a44 0%, #6b4634 100%)',
    outBg: '#9a6443',
    outText: '#fff7ed',
    inBg: '#523526',
    inText: '#ffedd5',
    accent: '#fbbf24',
    artSvg: `<rect width="180" height="280" fill="#7c5440"/>
      <g fill="#5b3928" opacity="0.55">
        <path d="M52 46 c0-5 8-5 8 0 c0 5-8 10-8 10 s-8-5-8-10 c0-5 8-5 8 0z"/>
        <path d="M138 122 c0-5 8-5 8 0 c0 5-8 10-8 10 s-8-5-8-10 c0-5 8-5 8 0z"/>
        <path d="M44 218 c0-5 8-5 8 0 c0 5-8 10-8 10 s-8-5-8-10 c0-5 8-5 8 0z"/>
      </g>
      <g transform="translate(50 100)"><rect x="-14" y="-20" width="28" height="38" rx="6" fill="#d9a16c" stroke="#f5deb3" stroke-width="2"/><rect x="-3" y="-34" width="6" height="16" rx="2" fill="#f5deb3"/><circle cx="-6" cy="8" r="3" fill="#432818"/><circle cx="0" cy="11" r="3" fill="#432818"/><circle cx="6" cy="8" r="3" fill="#432818"/></g>
      <g transform="translate(124 70) rotate(10)"><rect x="-14" y="-20" width="28" height="38" rx="6" fill="#d9a16c" stroke="#f5deb3" stroke-width="2"/><rect x="-3" y="-34" width="6" height="16" rx="2" fill="#f5deb3"/><circle cx="-6" cy="8" r="3" fill="#432818"/><circle cx="6" cy="8" r="3" fill="#432818"/></g>
      <g transform="translate(114 190) rotate(-8)"><rect x="-15" y="-22" width="30" height="42" rx="6" fill="#d9a16c" stroke="#f5deb3" stroke-width="2"/><rect x="-3" y="-36" width="6" height="16" rx="2" fill="#f5deb3"/><circle cx="-6" cy="9" r="3.2" fill="#432818"/><circle cx="0" cy="12" r="3.2" fill="#432818"/><circle cx="6" cy="9" r="3.2" fill="#432818"/></g>`,
  },
  {
    id: 'foliage',
    name: 'Foliage',
    bgColor: '#052b2e',
    bgCss: 'linear-gradient(180deg, #07383b 0%, #032022 100%)',
    outBg: '#0f766e',
    outText: '#f0fdfa',
    inBg: '#0a2b2e',
    inText: '#ccfbf1',
    accent: '#14b8a6',
    artSvg: `<rect width="180" height="280" fill="#052d30"/>
      <g fill="#0e5456" stroke="#14b8a6" stroke-width="1" opacity="0.85">
        <path d="M90 220 C36 168 24 88 94 34 C146 88 144 168 90 220 Z"/>
        <path d="M88 232 C18 190 0 118 22 68 C52 106 72 152 88 232 Z" fill="#093f42"/>
        <path d="M96 232 C152 192 178 134 162 84 C132 118 112 162 96 232 Z" fill="#0b4a4c"/>
      </g>
      <path d="M90 220 L94 42" stroke="#2dd4bf" stroke-width="1.8" opacity="0.55"/>`,
  },
  {
    id: 'googly_eyes',
    name: 'Googly eyes',
    bgColor: '#2d3f42',
    bgCss: 'linear-gradient(180deg, #34494c 0%, #243336 100%)',
    outBg: '#475569',
    outText: '#f8fafc',
    inBg: '#1e2c2e',
    inText: '#e2e8f0',
    accent: '#cbd5e1',
    artSvg: `<rect width="180" height="280" fill="#314447"/>
      <g>
        <circle cx="58" cy="138" r="28" fill="#e5e7eb" stroke="#9ca3af" stroke-width="2"/>
        <circle cx="54" cy="144" r="14" fill="#111827"/><circle cx="49" cy="139" r="3" fill="#fff" opacity="0.6"/>
        <circle cx="122" cy="138" r="28" fill="#e5e7eb" stroke="#9ca3af" stroke-width="2"/>
        <circle cx="118" cy="144" r="14" fill="#111827"/><circle cx="113" cy="139" r="3" fill="#fff" opacity="0.6"/>
      </g>`,
  },
  {
    id: 'love',
    name: 'Love',
    bgColor: '#3f054d',
    bgCss: 'linear-gradient(180deg, #5d056e 0%, #2a043d 100%)',
    outBg: '#c026d3',
    outText: '#fdf4ff',
    inBg: '#390b4f',
    inText: '#f5d0fe',
    accent: '#f472b6',
    artSvg: `<defs><linearGradient id="lv1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#6b0a7a"/><stop offset="100%" stop-color="#2c043e"/></linearGradient></defs>
      <rect width="180" height="280" fill="url(#lv1)"/>
      <g fill="#d946ef" opacity="0.55">
        <path d="M52 78 C52 62 78 62 78 78 C78 96 52 114 52 114 C52 114 26 96 26 78 C26 62 52 62 52 78 Z"/>
        <path d="M126 52 C126 40 144 40 144 52 C144 64 126 76 126 76 C126 76 108 64 108 52 C108 40 126 40 126 52 Z" opacity="0.6"/>
        <path d="M84 198 C84 176 118 176 118 198 C118 222 84 246 84 246 C84 246 50 222 50 198 C50 176 84 176 84 198 Z" fill="#a21caf" opacity="0.8"/>
        <path d="M138 142 C138 128 158 128 158 142 C158 156 138 170 138 170 C138 170 118 156 118 142 C118 128 138 128 138 142 Z" opacity="0.45"/>
      </g>`,
  },
  {
    id: 'lucky_pink',
    name: 'Lucky pink',
    bgColor: '#2d1c28',
    bgCss: 'linear-gradient(180deg, #35212f 0%, #241620 100%)',
    outBg: '#be185d',
    outText: '#fdf2f8',
    inBg: '#3a2232',
    inText: '#fce7f3',
    accent: '#f472b6',
    artSvg: `<rect width="180" height="280" fill="#2e1d29"/>
      <g fill="#a46f8a" opacity="0.72" font-family="sans-serif" font-weight="900">
        <circle cx="38" cy="48" r="14"/><text x="31" y="53" font-size="14" fill="#2e1d29">8</text>
        <path d="M98 38 C98 28 112 28 112 38 C112 50 98 58 98 58 C98 58 84 50 84 38 C84 28 98 28 98 38 Z"/>
        <text x="132" y="64" font-size="24">7</text>
        <circle cx="52" cy="116" r="12"/><polygon points="108,100 116,122 138,122 120,135 127,156 108,142 89,156 96,135 78,122 100,122"/>
        <path d="M40 198 C40 186 58 186 58 198 C58 212 40 222 40 222 C40 222 22 212 22 198 C22 186 40 186 40 198 Z"/>
        <rect x="92" y="186" width="26" height="26" rx="5"/><circle cx="105" cy="199" r="3" fill="#2e1d29"/>
        <text x="136" y="232" font-size="24">7</text>
      </g>`,
  },
  {
    id: 'loops',
    name: 'Loops',
    bgColor: '#050505',
    bgCss: 'linear-gradient(180deg, #141414 0%, #030303 100%)',
    outBg: '#3f3f46',
    outText: '#fafafa',
    inBg: '#18181b',
    inText: '#e4e4e7',
    accent: '#a1a1aa',
    artSvg: `<rect width="180" height="280" fill="#060606"/>
      <g fill="none" stroke-linecap="round">
        <path d="M-20 110 C40 70 120 160 200 118" stroke="#e4e4e7" stroke-width="14" opacity="0.24"/>
        <path d="M-20 132 C50 96 128 184 200 142" stroke="#a1a1aa" stroke-width="18" opacity="0.18"/>
        <path d="M-20 160 C60 118 140 208 200 168" stroke="#f4f4f5" stroke-width="10" opacity="0.28"/>
        <path d="M-20 194 C55 154 135 232 200 198" stroke="#71717a" stroke-width="22" opacity="0.2"/>
      </g>`,
  },
  {
    id: 'goth_charms',
    name: 'Goth charms',
    bgColor: '#252626',
    bgCss: 'linear-gradient(180deg, #2a2b2b 0%, #1c1d1d 100%)',
    outBg: '#52525b',
    outText: '#f4f4f5',
    inBg: '#1f2023',
    inText: '#d4d4d8',
    accent: '#9ca3af',
    artSvg: `<rect width="180" height="280" fill="#262727"/>
      <g fill="none" stroke="#9ca3af" stroke-width="3" opacity="0.65">
        <circle cx="90" cy="112" r="24"/><path d="M90 136 L90 218"/><path d="M90 192 L106 192"/><path d="M90 208 L102 208"/>
        <circle cx="62" cy="148" r="14"/><circle cx="118" cy="148" r="14"/>
        <path d="M62 162 L62 186"/><path d="M118 162 L118 190"/>
      </g>`,
  },
  {
    id: 'coffee',
    name: 'Coffee',
    bgColor: '#240f08',
    bgCss: 'linear-gradient(180deg, #2b1209 0%, #1b0b05 100%)',
    outBg: '#9a3412',
    outText: '#fff7ed',
    inBg: '#2e160d',
    inText: '#fed7aa',
    accent: '#d97706',
    artSvg: `<rect width="180" height="280" fill="#230e07"/>
      <g fill="none" stroke="#b45309" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" opacity="0.72">
        <path d="M52 128 L128 128 L118 194 L62 194 Z"/>
        <path d="M126 140 C144 140 144 176 121 176"/>
        <path d="M44 202 L136 202"/>
        <path d="M74 114 Q68 96 76 80"/><path d="M92 112 Q86 92 94 74"/><path d="M108 116 Q102 98 110 84"/>
      </g>`,
  },

  // --- Page 3 (9 themes — first tile is Upload an image) ---
  {
    id: 'upload_image',
    name: 'Upload an image',
    isUpload: true,
    bgColor: '#1f2937',
    bgCss: 'linear-gradient(135deg, #2c2f3f 0%, #2b3f3d 100%)',
    outBg: '#2563eb',
    outText: '#ffffff',
    inBg: '#1e293b',
    inText: '#f1f5f9',
    accent: '#60a5fa',
    artSvg: '',
  },
  {
    id: 'glow_pup',
    name: 'Glow Pup',
    bgColor: '#1106a3',
    bgCss: 'linear-gradient(180deg, #1206a8 0%, #09035a 100%)',
    outBg: '#ec4899',
    outText: '#fdf2f8',
    inBg: '#171066',
    inText: '#fce7f3',
    accent: '#f43f5e',
    artSvg: `<defs><linearGradient id="gp1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#facc15"/><stop offset="50%" stop-color="#ec4899"/><stop offset="100%" stop-color="#a855f7"/></linearGradient></defs>
      <rect width="180" height="280" fill="#10069e"/>
      <g fill="url(#gp1)">
        <circle cx="88" cy="108" r="26"/><circle cx="118" cy="104" r="14"/><circle cx="62" cy="116" r="13"/>
        <ellipse cx="92" cy="158" rx="34" ry="26"/>
        <rect x="64" y="170" width="16" height="44" rx="8"/><rect x="102" y="170" width="16" height="44" rx="8"/>
        <circle cx="128" cy="126" r="15"/>
      </g>
      <circle cx="80" cy="106" r="2.8" fill="#111827"/><circle cx="96" cy="106" r="2.8" fill="#111827"/>`,
  },
  {
    id: 'the_odyssey',
    name: 'The Odyssey',
    bgColor: '#102c3d',
    bgCss: 'linear-gradient(180deg, #2b6482 0%, #0e2432 58%, #07121a 100%)',
    outBg: '#b45309',
    outText: '#fef3c7',
    inBg: '#122430',
    inText: '#e0f2fe',
    accent: '#f59e0b',
    artSvg: `<defs><linearGradient id="od1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#3a7b9d"/><stop offset="60%" stop-color="#132c3b"/><stop offset="100%" stop-color="#050b10"/></linearGradient></defs>
      <rect width="180" height="280" fill="url(#od1)"/>
      <path d="M52 246 C52 178 68 148 92 148 C116 148 132 178 132 246 Z" fill="#0d171f"/>
      <ellipse cx="92" cy="112" rx="28" ry="34" fill="#111d26"/>
      <path d="M90 66 C116 58 118 106 96 138" stroke="#d97706" stroke-width="10" fill="none" stroke-linecap="round"/>
      <path d="M90 76 L94 128" stroke="#facc15" stroke-width="4"/>`,
  },
  {
    id: 'supergirl',
    name: 'Supergirl',
    bgColor: '#0e0e10',
    bgCss: 'linear-gradient(180deg, #161618 0%, #08080a 100%)',
    outBg: '#dc2626',
    outText: '#fef2f2',
    inBg: '#1e1b1d',
    inText: '#fde68a',
    accent: '#facc15',
    artSvg: `<rect width="180" height="280" fill="#101012"/>
      <polygon points="48,108 132,108 152,130 90,194 28,130" fill="#facc15" stroke="#b91c1c" stroke-width="6" stroke-linejoin="round"/>
      <path d="M56 122 L124 122 M64 138 L116 146 M72 162 L108 162" stroke="#dc2626" stroke-width="10" stroke-linecap="round"/>`,
  },
  {
    id: 'airbender',
    name: 'Avatar: The Last...',
    bgColor: '#0b2d30',
    bgCss: 'linear-gradient(180deg, #062b30 0%, #2a5552 46%, #887f5a 78%, #0a1f22 100%)',
    outBg: '#0d9488',
    outText: '#f0fdfa',
    inBg: '#12292b',
    inText: '#fef3c7',
    accent: '#fbbf24',
    artSvg: `<defs><linearGradient id="av1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#052a2e"/><stop offset="55%" stop-color="#3a6b62"/><stop offset="82%" stop-color="#8b7f55"/><stop offset="100%" stop-color="#09191b"/></linearGradient></defs>
      <rect width="180" height="280" fill="url(#av1)"/>
      <ellipse cx="90" cy="84" rx="22" ry="9" fill="#1e293b" opacity="0.72"/>
      <path d="M0 198 Q90 176 180 198 L180 280 L0 280 Z" fill="#122120"/>
      <g fill="#0c1718">
        <circle cx="52" cy="148" r="7"/><rect x="46" y="155" width="12" height="34" rx="4"/>
        <circle cx="78" cy="144" r="7"/><rect x="72" y="151" width="12" height="38" rx="4"/>
        <circle cx="104" cy="148" r="7"/><rect x="98" y="155" width="12" height="34" rx="4"/>
        <circle cx="128" cy="150" r="6"/><rect x="123" y="156" width="10" height="32" rx="4"/>
      </g>`,
  },
  {
    id: 'heart_tree',
    name: 'Heart Tree',
    bgColor: '#4e2f4b',
    bgCss: 'linear-gradient(180deg, #4b2d47 0%, #c08aa8 62%, #4e6942 100%)',
    outBg: '#be185d',
    outText: '#fdf2f8',
    inBg: '#3e263b',
    inText: '#fce7f3',
    accent: '#f9a8d4',
    artSvg: `<defs><linearGradient id="ht1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#4e2e49"/><stop offset="68%" stop-color="#c995b3"/><stop offset="100%" stop-color="#4e6a40"/></linearGradient></defs>
      <rect width="180" height="280" fill="url(#ht1)"/>
      <path d="M68 232 L72 132 L108 132 L114 232 Z" fill="#6b4433"/>
      <path d="M90 156 C90 148 102 148 102 156 C102 165 90 172 90 172 C90 172 78 165 78 156 C78 148 90 148 90 156 Z" fill="#c08497"/>
      <ellipse cx="90" cy="86" rx="76" ry="52" fill="#4f3548"/>
      <rect x="0" y="218" width="180" height="62" fill="#4f6c3e"/>
      <circle cx="34" cy="238" r="4" fill="#f472b6"/><circle cx="144" cy="242" r="4" fill="#93c5fd"/>`,
  },
  {
    id: 'enchanted_portal',
    name: 'Enchanted Portal',
    bgColor: '#0e172c',
    bgCss: 'linear-gradient(180deg, #10243d 0%, #081224 100%)',
    outBg: '#9333ea',
    outText: '#faf5ff',
    inBg: '#121d33',
    inText: '#e9d5ff',
    accent: '#c084fc',
    artSvg: `<rect width="180" height="280" fill="#0d1e33"/>
      <rect x="46" y="76" width="88" height="148" rx="44" fill="#1e1b4b" stroke="#6366f1" stroke-width="5"/>
      <circle cx="90" cy="136" r="24" fill="#c084fc" opacity="0.85"/><circle cx="98" cy="130" r="21" fill="#1e1b4b"/>
      <circle cx="58" cy="196" r="10" fill="#d946ef" opacity="0.8"/><circle cx="122" cy="192" r="12" fill="#a855f7" opacity="0.8"/>
      <circle cx="90" cy="202" r="8" fill="#38bdf8" opacity="0.7"/>`,
  },
  {
    id: 'dancing_cat',
    name: 'Dancing Cat',
    bgColor: '#2c2224',
    bgCss: 'linear-gradient(180deg, #35292b 0%, #241b1d 100%)',
    outBg: '#78716c',
    outText: '#fafaf9',
    inBg: '#271e20',
    inText: '#e7e5e4',
    accent: '#d6d3d1',
    artSvg: `<rect width="180" height="280" fill="#2f2527"/>
      <g fill="#9ca3af">
        <circle cx="102" cy="108" r="18"/><polygon points="88,98 92,82 100,92"/><polygon points="104,92 114,82 116,98"/>
        <ellipse cx="94" cy="150" rx="22" ry="30" transform="rotate(-12 94 150)"/>
        <path d="M78 134 L54 114" stroke="#9ca3af" stroke-width="11" stroke-linecap="round"/>
        <path d="M110 132 L134 112" stroke="#9ca3af" stroke-width="11" stroke-linecap="round"/>
        <path d="M84 174 L68 208" stroke="#9ca3af" stroke-width="12" stroke-linecap="round"/>
        <path d="M104 176 L118 204" stroke="#9ca3af" stroke-width="12" stroke-linecap="round"/>
        <path d="M78 164 Q52 178 46 196" fill="none" stroke="#78716c" stroke-width="8" stroke-linecap="round"/>
      </g>`,
  },
  {
    id: 'french_bulldog',
    name: 'French Bulldog',
    bgColor: '#202122',
    bgCss: 'linear-gradient(180deg, #272829 0%, #191a1b 100%)',
    outBg: '#57534e',
    outText: '#fafaf9',
    inBg: '#1c1d1e',
    inText: '#d6d3d1',
    accent: '#a8a29e',
    artSvg: `<rect width="180" height="280" fill="#222324"/>
      <g fill="#44403c" stroke="#292524" stroke-width="2">
        <ellipse cx="66" cy="96" rx="14" ry="24" transform="rotate(-14 66 96)"/>
        <ellipse cx="114" cy="96" rx="14" ry="24" transform="rotate(14 114 96)"/>
        <circle cx="90" cy="126" r="28"/>
        <ellipse cx="90" cy="176" rx="26" ry="30"/>
        <rect x="68" y="188" width="14" height="34" rx="7"/><rect x="98" y="188" width="14" height="34" rx="7"/>
      </g>
      <circle cx="79" cy="122" r="4" fill="#09090b"/><circle cx="101" cy="122" r="4" fill="#09090b"/>
      <ellipse cx="90" cy="134" rx="6" ry="4" fill="#1c1917"/>`,
  },
];

export function getChatRoomThemeById(id: string): ChatRoomThemePreset | undefined {
  return CHAT_ROOM_THEMES.find((t) => t.id === id);
}

export function getChatRoomThemeWallpaperUrl(theme: ChatRoomThemePreset): string {
  if (!theme.artSvg) return '';
  return wrapSvgDataUri(theme.artSvg);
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
    if (chatRoom) {
      chatRoom.removeAttribute('data-room-theme');
      chatRoom.style.removeProperty('--chat-out-bg');
      chatRoom.style.removeProperty('--chat-out-text');
      chatRoom.style.removeProperty('--chat-in-bg');
      chatRoom.style.removeProperty('--chat-in-text');
    }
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
      if (chatRoom) {
        chatRoom.setAttribute('data-room-theme', preset.id);
        chatRoom.style.setProperty('--chat-out-bg', preset.outBg);
        chatRoom.style.setProperty('--chat-out-text', preset.outText);
        chatRoom.style.setProperty('--chat-in-bg', preset.inBg);
        chatRoom.style.setProperty('--chat-in-text', preset.inText);
      }
      return;
    }
  }

  if (val.startsWith('data:') || val.startsWith('http')) {
    msgContainer.style.backgroundImage = `url('${val}')`;
    msgContainer.style.backgroundSize = 'cover';
    msgContainer.style.backgroundPosition = 'center';
    msgContainer.style.backgroundColor = '';
  } else {
    msgContainer.style.backgroundImage = '';
    msgContainer.style.backgroundColor = val;
  }
}

export function renderChatThemeSheetGrid(activeChatId: string | null): void {
  const grid = document.getElementById('chat-theme-sheet-grid');
  if (!grid) return;
  const saved = activeChatId ? localStorage.getItem(`syphra_chat_theme_${activeChatId}`) || '' : '';
  const selectedId = !saved ? 'default' : saved.startsWith('theme:') ? saved.slice(6) : '';

  grid.innerHTML = CHAT_ROOM_THEMES.map((t) => {
    const isSelected = !t.isUpload && selectedId === t.id;
    const action = t.isUpload
      ? `onclick="triggerThemeGallery()"`
      : t.isDefault
        ? `onclick="setChatTheme('theme:default')"`
        : `onclick="setChatTheme('theme:${escapeHtml(t.id)}')"`;
    const thumbInner = t.isUpload
      ? `<div class="w-full h-full flex items-center justify-center" style="background:${t.bgCss}">
           <span class="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center text-white">
             <i class="far fa-image text-xl"></i>
           </span>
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
