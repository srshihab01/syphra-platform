export type StoryRingState = 'none' | 'unseen' | 'seen';
export type StoryRingVariant = 'compact' | 'bubble' | 'feed' | 'profile';

const RING_UNSEEN_CLASSES = ['bg-gradient-to-tr', 'from-blue-600', 'via-sky-400', 'to-indigo-500'];
const RING_SEEN_CLASSES = ['bg-zinc-400/80', 'dark:bg-zinc-600'];
const RING_NONE_CLASSES = ['bg-transparent'];

const PADDING_BY_VARIANT: Record<StoryRingVariant, string> = {
  compact: 'p-[1.5px]',
  bubble: 'p-[2px]',
  feed: 'p-[2px]',
  profile: 'p-[3px]',
};

const ALL_MANAGED_RING_CLASSES = [
  ...RING_UNSEEN_CLASSES,
  ...RING_SEEN_CLASSES,
  ...RING_NONE_CLASSES,
  'p-0',
  'p-[1.5px]',
  'p-[2px]',
  'p-[3px]',
];

const storyRingStateMap = new Map<string, 'unseen' | 'seen'>();

export function getStoryRingState(uid: string | null | undefined): StoryRingState {
  if (!uid) return 'none';
  return storyRingStateMap.get(uid) || 'none';
}

export function setStoryRingStateMap(next: Map<string, 'unseen' | 'seen'>): void {
  storyRingStateMap.clear();
  for (const [uid, state] of next.entries()) {
    if (uid && (state === 'unseen' || state === 'seen')) {
      storyRingStateMap.set(uid, state);
    }
  }
}

export function updateStoryRingState(uid: string, state: StoryRingState): void {
  if (!uid) return;
  if (state === 'none') {
    storyRingStateMap.delete(uid);
  } else {
    storyRingStateMap.set(uid, state);
  }
}

export function clearStoryRingStates(): void {
  storyRingStateMap.clear();
}

export function getStoryRingWrapperClasses(
  state: StoryRingState,
  variant: StoryRingVariant = 'feed',
): string {
  if (state === 'unseen') {
    return `${PADDING_BY_VARIANT[variant]} ${RING_UNSEEN_CLASSES.join(' ')}`;
  }
  if (state === 'seen') {
    return `${PADDING_BY_VARIANT[variant]} ${RING_SEEN_CLASSES.join(' ')}`;
  }
  return 'p-0 bg-transparent';
}

export function applyStoryRingToElement(
  el: HTMLElement | null,
  uid: string | null | undefined,
  variant?: StoryRingVariant,
): void {
  if (!el) return;
  const resolvedVariant =
    variant || ((el.dataset.storyRingVariant as StoryRingVariant) || 'feed');
  const state = getStoryRingState(uid);
  el.dataset.storyRingUid = uid || '';
  el.dataset.storyRingState = state;
  el.classList.remove(...ALL_MANAGED_RING_CLASSES);
  const nextClasses = getStoryRingWrapperClasses(state, resolvedVariant).split(' ');
  el.classList.add(...nextClasses);
  if (resolvedVariant === 'profile') {
    el.classList.toggle('cursor-pointer', state !== 'none');
  }
}

export function syncStoryAvatarRings(root: ParentNode = document): void {
  if (typeof root.querySelectorAll !== 'function') return;
  root.querySelectorAll<HTMLElement>('[data-story-ring-uid]').forEach((el) => {
    const uid = el.dataset.storyRingUid || '';
    const variant = (el.dataset.storyRingVariant as StoryRingVariant) || 'feed';
    applyStoryRingToElement(el, uid, variant);
  });
}
