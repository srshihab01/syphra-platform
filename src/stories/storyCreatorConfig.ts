import type { StoryEffectId } from '../types/models';

export const STORY_CAPTION_MIN_FONT_PX = 10;
export const STORY_CAPTION_MAX_FONT_PX = 46;
export const STORY_CAPTION_DEFAULT_FONT_PX = 24;
export const STORY_STICKER_MIN_SIZE_PX = 26;
export const STORY_STICKER_MAX_SIZE_PX = 88;
export const STORY_STICKER_DEFAULT_SIZE_PX = 48;

export interface StoryFontChoice {
  id: string;
  label: string;
  group: 'en' | 'bn';
  fontFamily: string;
}

export const STORY_FONT_CHOICES: readonly StoryFontChoice[] = [
  { id: 'inter', label: 'Modern', group: 'en', fontFamily: "'Inter', sans-serif" },
  { id: 'playfair', label: 'Serif', group: 'en', fontFamily: "'Playfair Display', serif" },
  { id: 'pacifico', label: 'Script', group: 'en', fontFamily: "'Pacifico', cursive" },
  { id: 'space-mono', label: 'Mono', group: 'en', fontFamily: "'Space Mono', monospace" },
  { id: 'hind-siliguri', label: 'হিন্দ শিলিগুড়ি', group: 'bn', fontFamily: "'Hind Siliguri', sans-serif" },
  { id: 'noto-serif-bn', label: 'নোটো সেরিফ', group: 'bn', fontFamily: "'Noto Serif Bengali', serif" },
  { id: 'galada', label: 'গলাদা', group: 'bn', fontFamily: "'Galada', cursive" },
  { id: 'tiro-bangla', label: 'তিরো বাংলা', group: 'bn', fontFamily: "'Tiro Bangla', serif" },
];

export const STORY_TEXT_COLORS: readonly string[] = [
  '#ffffff',
  '#09090b',
  '#3b82f6',
  '#ef4444',
  '#f59e0b',
  '#10b981',
  '#ec4899',
  '#8b5cf6',
];

export interface StoryEffectOption {
  id: StoryEffectId;
  label: string;
  cssFilter: string;
  swatchBg: string;
  icon: string;
}

export const STORY_EFFECT_OPTIONS: readonly StoryEffectOption[] = [
  {
    id: 'normal',
    label: 'Normal',
    cssFilter: 'none',
    swatchBg: 'linear-gradient(135deg,#3f3f46,#18181b)',
    icon: 'fas fa-circle-dot',
  },
  {
    id: 'warm',
    label: 'Warm',
    cssFilter: 'sepia(0.28) saturate(1.26) brightness(1.04)',
    swatchBg: 'linear-gradient(135deg,#f59e0b,#b45309)',
    icon: 'fas fa-sun',
  },
  {
    id: 'vivid',
    label: 'Vivid',
    cssFilter: 'saturate(1.48) contrast(1.12)',
    swatchBg: 'linear-gradient(135deg,#ec4899,#3b82f6)',
    icon: 'fas fa-wand-magic-sparkles',
  },
  {
    id: 'vintage',
    label: 'Vintage',
    cssFilter: 'sepia(0.48) contrast(0.94) brightness(0.94)',
    swatchBg: 'linear-gradient(135deg,#d6d3d1,#78716c)',
    icon: 'fas fa-camera-retro',
  },
  {
    id: 'bw',
    label: 'B&W',
    cssFilter: 'grayscale(1) contrast(1.15)',
    swatchBg: 'linear-gradient(135deg,#f4f4f5,#18181b)',
    icon: 'fas fa-circle-half-stroke',
  },
  {
    id: 'cool',
    label: 'Cool',
    cssFilter: 'brightness(0.98) contrast(1.06) saturate(1.12) hue-rotate(-18deg)',
    swatchBg: 'linear-gradient(135deg,#38bdf8,#1d4ed8)',
    icon: 'fas fa-snowflake',
  },
];

export function getStoryEffectFilterCss(effect?: StoryEffectId | string): string {
  const match = STORY_EFFECT_OPTIONS.find((e) => e.id === effect);
  return match?.cssFilter ?? 'none';
}

export const STORY_STICKER_CHOICES: readonly string[] = [
  '❤️', '🔥', '✨', '😍', '🎉', '🥳', '💯', '🦋',
  '🌸', '☀️', '🌙', '☕', '🎧', '📸', '🫶', '😂',
  '👏', '🌈', '💫', '📍',
];

export interface StoryAudioPreset {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
}

export const STORY_AUDIO_PRESETS: readonly StoryAudioPreset[] = [
  { id: 'morning-glow', title: 'Morning Glow', artist: 'Acoustic Dawn', durationSec: 15 },
  { id: 'dhaka-nights', title: 'City Rain', artist: 'Lo-Fi Ensemble', durationSec: 15 },
  { id: 'golden-hour', title: 'Golden Hour', artist: 'Soft Keys', durationSec: 15 },
  { id: 'neon-drift', title: 'Starlight Drift', artist: 'Synth Wave', durationSec: 15 },
];

export function clampStoryCoordinatePct(pct: number, min = 8, max = 92): number {
  if (!Number.isFinite(pct)) return 50;
  return Math.round(Math.min(max, Math.max(min, pct)) * 100) / 100;
}

export function computeNextPinchFontSize(
  startFontSize: number,
  startDistance: number,
  currentDistance: number,
  min = STORY_CAPTION_MIN_FONT_PX,
  max = STORY_CAPTION_MAX_FONT_PX,
): number {
  if (!Number.isFinite(startDistance) || startDistance <= 4 || !Number.isFinite(currentDistance)) {
    return Math.min(max, Math.max(min, Math.round(startFontSize)));
  }
  const ratio = currentDistance / startDistance;
  const next = Math.round(startFontSize * ratio);
  return Math.min(max, Math.max(min, next));
}
