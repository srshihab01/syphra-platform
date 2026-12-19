import type { PostPollOption, PostReelAudio } from '../types/models';

export const CREATE_POST_MAX_CAPTION = 500;
export const CREATE_POST_MAX_PHOTOS = 8;

export const CREATE_POST_TITLES: Record<'text' | 'image' | 'video' | 'reel', string> = {
  text: 'Create Text Post',
  image: 'Create Photo Post',
  video: 'Create Video Post',
  reel: 'Create Short Reel',
};

export const POST_EMOJI_CHOICES: readonly string[] = [
  '😀', '😂', '🥰', '😍', '🤩', '😎', '🥳', '😭',
  '🔥', '❤️', '✨', '🙌', '👏', '💯', '🎉', '🙏',
  '☕', '🌿', '🌙', '☀️', '🎵', '📸', '🚀', '💬',
];

export interface PostFeelingOption {
  label: string;
  icon: string;
}

export const POST_FEELING_OPTIONS: ReadonlyArray<PostFeelingOption> = [
  { label: 'Happy', icon: 'fas fa-smile text-amber-500' },
  { label: 'Excited', icon: 'fas fa-bolt text-yellow-500' },
  { label: 'Loved', icon: 'fas fa-heart text-rose-500' },
  { label: 'Blessed', icon: 'fas fa-hand-holding-heart text-emerald-500' },
  { label: 'Relaxed', icon: 'fas fa-coffee text-amber-600' },
  { label: 'Focused', icon: 'fas fa-laptop-code text-blue-500' },
  { label: 'Grateful', icon: 'fas fa-sun text-orange-400' },
  { label: 'Celebrating', icon: 'fas fa-champagne-glasses text-pink-500' },
  { label: 'Creative', icon: 'fas fa-palette text-violet-500' },
  { label: 'Traveling', icon: 'fas fa-plane text-sky-500' },
  { label: 'Listening', icon: 'fas fa-headphones text-indigo-500' },
  { label: 'Tired', icon: 'fas fa-moon text-slate-400' },
];

export function stripFeelingEmoji(raw: string): string {
  return raw
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getPostFeelingMeta(raw: string): PostFeelingOption {
  const cleanLabel = stripFeelingEmoji(raw) || raw.trim();
  const match = POST_FEELING_OPTIONS.find((f) => f.label.toLowerCase() === cleanLabel.toLowerCase());
  return {
    label: match?.label || cleanLabel,
    icon: match?.icon || 'fas fa-smile text-amber-500',
  };
}

export const POPULAR_LOCATIONS: readonly string[] = [
  'Dhaka, Bangladesh',
  'Chattogram, Bangladesh',
  'Sylhet, Bangladesh',
  "Cox's Bazar, Bangladesh",
  'Kolkata, India',
  'London, UK',
  'New York, USA',
  'Tokyo, Japan',
  'Dubai, UAE',
  'Singapore',
];

export const REEL_AUDIO_PRESETS: ReadonlyArray<PostReelAudio & { bpmHint: string }> = [
  { id: 'original', title: 'Original Audio', artist: 'Video Sound', bpmHint: 'Native' },
  { id: 'lofi-night', title: 'Midnight Lo-Fi', artist: 'Syphra Studio', bpmHint: '84 BPM' },
  { id: 'urban-pulse', title: 'Urban Pulse', artist: 'Beatlab', bpmHint: '112 BPM' },
  { id: 'sunset-chill', title: 'Sunset Chill', artist: 'Ambient Drift', bpmHint: '92 BPM' },
  { id: 'acoustic-breeze', title: 'Acoustic Breeze', artist: 'Warm Strings', bpmHint: '98 BPM' },
  { id: 'cinematic-rise', title: 'Cinematic Rise', artist: 'Horizon Keys', bpmHint: '120 BPM' },
];

export function isCreatePostSubmittable(params: {
  mode: 'text' | 'image' | 'video' | 'reel';
  caption: string;
  fileCount: number;
  pollQuestion: string;
  pollOptions: string[];
}): boolean {
  const hasCaption = params.caption.trim().length > 0;
  const cleanOptions = params.pollOptions.map((o) => o.trim()).filter(Boolean);
  const hasValidPoll = params.pollQuestion.trim().length > 0 && cleanOptions.length >= 2;

  if (params.mode === 'text') {
    return hasCaption || hasValidPoll;
  }
  return params.fileCount > 0;
}

export function buildValidatedPollPayload(
  question: string,
  options: string[],
): { question: string; options: PostPollOption[] } | null {
  const cleanQuestion = question.trim().slice(0, 140);
  const cleanOpts = options
    .map((o) => o.trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, 4);
  if (!cleanQuestion || cleanOpts.length < 2) return null;
  return {
    question: cleanQuestion,
    options: cleanOpts.map((text, idx) => ({
      id: `opt_${idx + 1}`,
      text,
      votes: {},
    })),
  };
}
