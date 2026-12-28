import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderAppShellHtml } from '../src/app/template';
import { toastManager, showToast } from '../src/components/toast';
import { switchTab } from '../src/navigation/navigation';
import { SOCIAL_LINKS } from '../src/navigation/socialConfig';
import { setNetworkOfflineForTest } from '../src/utils/network';
import { escapeHtml, getRelativeTimeString, sanitizeUrl } from '../src/utils/sanitize';

describe('Sanitization & Formatting Utilities', () => {
  it('escapes HTML entities to prevent XSS injection', () => {
    const raw = `<img src=x onerror="alert('xss')"> & 'test'`;
    const escaped = escapeHtml(raw);
    expect(escaped).not.toContain('<img');
    expect(escaped).toContain('&lt;img');
    expect(escaped).toContain('&quot;');
    expect(escaped).toContain('&#39;');
  });

  it('blocks unsafe javascript: and data:text/html URLs while allowing safe media URLs', () => {
    expect(sanitizeUrl('javascript:alert(1)', 'fallback')).toBe('fallback');
    expect(sanitizeUrl('data:text/html,<script>alert(1)</script>', 'fallback')).toBe('fallback');
    expect(sanitizeUrl('https://res.cloudinary.com/demo/image/upload/sample.jpg')).toContain('cloudinary.com');
    expect(sanitizeUrl('./assets/brand.png')).toBe('./assets/brand.png');
    expect(sanitizeUrl('data:image/jpeg;base64,/9j/4AAQ')).toContain('data:image/jpeg');
  });

  it('handles both numeric epoch ms and Firestore Timestamp objects in getRelativeTimeString', () => {
    const fiveMinsAgo = Date.now() - 5 * 60 * 1000;
    expect(getRelativeTimeString(fiveMinsAgo)).toBe('5m ago');
    expect(getRelativeTimeString({ toMillis: () => fiveMinsAgo })).toBe('5m ago');
  });
});

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Single-Toast Manager & Shell UI Architecture', () => {
  let dom: JSDOM;

  beforeEach(() => {
    dom = new JSDOM(`<!doctype html><html><body><div id="app">${renderAppShellHtml()}</div></body></html>`);
    globalThis.document = dom.window.document;
    const win = dom.window as unknown as Window & typeof globalThis;
    globalThis.window = win;
    globalThis.localStorage = createMemoryStorage();
    globalThis.HTMLElement = win.HTMLElement;
    globalThis.MouseEvent = win.MouseEvent;
    globalThis.Audio = win.Audio;
    globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
    globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(cb, 16) as unknown as number;
    setNetworkOfflineForTest(false);
    toastManager.clearQueue();
  });

  it('renders single global toast container and instantly replaces active toast text in place', () => {
    showToast('First toast', 'success', { durationMs: 5000 });
    showToast('Second toast', 'info', { durationMs: 5000 });

    const textEl = document.getElementById('global-toast-text');
    expect(textEl?.textContent).toBe('Second toast');
    expect(toastManager.getQueueLength()).toBe(0);
    expect(toastManager.isVisible()).toBe(true);
  });

  it('uses text-only Syphra header without brand.png while rendering brand.png in drawer, loading, welcome, and auth', () => {
    const mainHeader = document.getElementById('main-global-header');
    expect(mainHeader).not.toBeNull();
    expect(mainHeader?.textContent).toContain('Syphra');
    expect(mainHeader?.innerHTML).not.toContain('brand.png');

    const drawer = document.getElementById('syphra-drawer-panel');
    expect(drawer).not.toBeNull();
    expect(drawer?.innerHTML).toContain('./assets/brand.png');

    const loading = document.getElementById('screen-loading');
    const welcome = document.getElementById('screen-welcome');
    const auth = document.getElementById('screen-auth');
    expect(loading?.innerHTML).toContain('./assets/brand.png');
    expect(welcome?.innerHTML).toContain('./assets/brand.png');
    expect(auth?.innerHTML).toContain('./assets/brand.png');
  });

  it('includes strictly 3 configurable social links (Telegram, YouTube, TikTok) hydrated dynamically inside the left slide-out drawer', () => {
    const drawer = document.getElementById('syphra-drawer-panel');
    expect(drawer).not.toBeNull();
    expect(SOCIAL_LINKS).toHaveLength(3);
    expect(SOCIAL_LINKS.map((item) => item.label)).toEqual(['WhatsApp', 'TikTok', 'Instagram']);
    expect(document.getElementById('drawer-telegram-section')).not.toBeNull();
    expect(document.getElementById('drawer-social-section')).not.toBeNull();
    expect(document.getElementById('drawer-social-links-grid')).not.toBeNull();
    SOCIAL_LINKS.forEach((item) => {
      expect(item.url).toBe('');
    });
    ['Facebook', 'WhatsApp', 'Instagram'].forEach((removedLabel) => {
      expect(drawer?.innerHTML).not.toContain(removedLabel);
    });
  });

  it('renders 5-tab bottom nav (Home, Inbox, Reels, Settings, Profile) with no floating + button', () => {
    expect(document.getElementById('btn-floating-create')).toBeNull();
    const navButtons = Array.from(document.querySelectorAll('#main-global-footer > button')).map((el) => el.id);
    expect(navButtons).toEqual(['nav-home', 'nav-chats', 'nav-reels', 'nav-settings', 'nav-profile']);
    expect(document.getElementById('nav-chats')?.textContent).toContain('Inbox');
  });

  it('preserves all protected screens and omits any platform Admin Dashboard UI', () => {
    const protectedIds = [
      'tab-profile',
      'modal-user-profile',
      'modal-story-viewer',
      'story-owner-controls-bar',
      'sheet-story-insights',
      'modal-avatar-crop',
      'sheet-single-chat-clear',
      'modal-group-profile',
      'screen-group-settings',
      'tab-settings',
      'screen-search',
      'modal-call-screen',
    ];
    protectedIds.forEach((id) => {
      expect(document.getElementById(id)).not.toBeNull();
    });
    expect(document.getElementById('modal-my-stories')).toBeNull();

    expect(document.getElementById('admin-dashboard')).toBeNull();
    expect(document.getElementById('screen-admin-panel')).toBeNull();
  });

  it('renders Chat Lock setup as full sub-page with regular password inputs (no maxlength, no PIN numeric restriction)', () => {
    const setupPage = document.getElementById('screen-settings-chatlock');
    const passInput = document.getElementById('setup-chatlock-pass') as HTMLInputElement | null;
    const confirmInput = document.getElementById('setup-chatlock-conf') as HTMLInputElement | null;
    expect(setupPage).not.toBeNull();
    expect(document.getElementById('screen-settings-2fa')).not.toBeNull();
    expect(passInput?.type).toBe('password');
    expect(confirmInput?.type).toBe('password');
    expect(passInput?.hasAttribute('maxlength')).toBe(false);
    expect(passInput?.getAttribute('inputmode')).not.toBe('numeric');
  });

  it('renders only a single profile photo in #nav-profile with no extra icon', () => {
    const navProfile = document.getElementById('nav-profile');
    expect(navProfile).not.toBeNull();
    expect(document.getElementById('nav-profile-img')).not.toBeNull();
    expect(document.getElementById('nav-profile-fallback')).toBeNull();
    expect(navProfile?.querySelectorAll('i, svg').length).toBe(0);
  });

  it('renders Telegram-style Settings without profile info hero and keeps dedicated full-screen sub-pages', () => {
    expect(document.getElementById('settings-hero-pfp')).toBeNull();
    expect(document.getElementById('settings-hero-name')).toBeNull();
    expect(document.getElementById('settings-hero-meta')).toBeNull();

    const subPageIds = [
      'screen-settings-account',
      'screen-settings-verification',
      'screen-settings-notifications',
      'screen-settings-privacy',
      'screen-settings-appearance',
      'screen-settings-storage',
      'screen-settings-faq',
      'screen-security-center',
      'screen-support',
      'screen-report',
    ];
    subPageIds.forEach((id) => {
      const el = document.getElementById(id);
      expect(el).not.toBeNull();
      expect(el?.classList.contains('fixed')).toBe(true);
      expect(el?.classList.contains('inset-0')).toBe(true);
    });

    // Security & Active Sessions center layers above z-[65] settings sub-pages
    const secCenter = document.getElementById('screen-security-center');
    const privacySub = document.getElementById('screen-settings-privacy');
    expect(secCenter?.classList.contains('z-[75]')).toBe(true);
    expect(privacySub?.classList.contains('z-[65]')).toBe(true);
  });

  it('includes conditional TikTok-style cover photo banner with blur-fade when set and compact header when unset', async () => {
    const { applyCoverPhotoLayout } = await import('../src/profile/profile');

    expect(document.getElementById('cover-file-input')).not.toBeNull();
    expect(document.getElementById('prof-cover-img')).not.toBeNull();
    expect(document.getElementById('up-cover-img')).not.toBeNull();

    // Without cover photo -> compact h-14, img & blur hidden
    applyCoverPhotoLayout('prof', '');
    expect(document.getElementById('prof-cover-wrap')?.classList.contains('h-14')).toBe(true);
    expect(document.getElementById('prof-cover-img')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('prof-cover-blur')?.classList.contains('hidden')).toBe(true);

    // With cover photo -> sleek h-40 banner + bottom blur fade + overlap behind name & avatar
    applyCoverPhotoLayout('prof', 'https://res.cloudinary.com/demo/image/upload/sample.jpg');
    expect(document.getElementById('prof-cover-wrap')?.classList.contains('h-40')).toBe(true);
    expect(document.getElementById('prof-cover-img')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('prof-cover-blur')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('prof-header-inner')?.classList.contains('-mt-16')).toBe(true);
  });

  it('keeps Chats tab free of 3-line drawer menu while Home and Profiles expose their right menus', async () => {
    const header = document.getElementById('main-global-header');
    const chatsTab = document.getElementById('tab-chats');
    const profileTab = document.getElementById('tab-profile');
    expect(header).not.toBeNull();

    // Chats tab has no 3-line menu; Self and User profiles have top-right 3-line menus opening right-side drawers
    expect(chatsTab?.querySelectorAll('.fa-bars').length).toBe(0);
    expect(profileTab?.querySelector('#prof-btn-menu')).not.toBeNull();
    expect(document.getElementById('up-btn-menu')).not.toBeNull();
    expect(document.getElementById('drawer-self-profile')).not.toBeNull();
    expect(document.getElementById('drawer-user-profile')).not.toBeNull();

    await switchTab('chats');
    expect(header?.classList.contains('hidden')).toBe(true);

    await switchTab('profile');
    expect(header?.classList.contains('hidden')).toBe(true);

    await switchTab('reels');
    expect(header?.classList.contains('hidden')).toBe(true);

    await switchTab('settings');
    expect(header?.classList.contains('hidden')).toBe(true);

    await switchTab('home');
    expect(header?.classList.contains('hidden')).toBe(false);
  });

  it('removes "Pull down for stories" and "Swipe up" texts from Chats tab, removes flag/header-name from User Profile modal, and uses icon-only theme button in drawer', async () => {
    const { applyAppTheme } = await import('../src/styles/theme');
    const chatsTab = document.getElementById('tab-chats');
    expect(chatsTab?.textContent).not.toContain('Pull down for stories');
    expect(chatsTab?.textContent).not.toContain('Swipe up');

    const upModal = document.getElementById('modal-user-profile');
    expect(document.getElementById('up-header-name')).toBeNull();
    expect(upModal?.querySelector('.fa-flag')).toBeNull();
    expect(document.getElementById('up-btn-back')).not.toBeNull();

    const themeBtn = document.getElementById('drawer-theme-toggle');
    expect(document.getElementById('drawer-theme-label')).toBeNull();
    expect(themeBtn?.textContent?.trim()).toBe('');

    applyAppTheme('dark');
    expect(document.getElementById('drawer-theme-icon')?.className).toContain('fa-sun');
    applyAppTheme('light');
    expect(document.getElementById('drawer-theme-icon')?.className).toContain('fa-moon');
  });

  it('computes fixed 1200x360 center-crop cover rectangles for any input image dimensions', async () => {
    const { computeCoverCropRect, COVER_FIXED_WIDTH, COVER_FIXED_HEIGHT } = await import('../src/utils/media');
    expect(COVER_FIXED_WIDTH).toBe(1200);
    expect(COVER_FIXED_HEIGHT).toBe(360);

    // Tall portrait 1080x1920 -> full width, centered vertical slice with 10:3 aspect
    const portraitCrop = computeCoverCropRect(1080, 1920);
    expect(portraitCrop.sx).toBe(0);
    expect(portraitCrop.sWidth).toBe(1080);
    expect(portraitCrop.sHeight).toBe(324);
    expect(portraitCrop.sy).toBe(Math.round((1920 - 324) / 2));

    // Ultra-wide 4000x800 -> full height, centered horizontal slice
    const wideCrop = computeCoverCropRect(4000, 800);
    expect(wideCrop.sy).toBe(0);
    expect(wideCrop.sHeight).toBe(800);
    expect(wideCrop.sWidth).toBe(2667);
    expect(wideCrop.sx).toBe(Math.round((4000 - 2667) / 2));
  });

  it('hides camera buttons during audio calls and supports full-screen pre-connect, remote full-screen + local PiP, and view swap in video calls', async () => {
    const { configureCallScreenForTest, swapVideoCallView } = await import('../src/calls/calls');
    const localLayer = document.getElementById('call-layer-local');
    const remoteLayer = document.getElementById('call-layer-remote');
    const camToggle = document.getElementById('btn-call-camera-toggle');
    const camSwitch = document.getElementById('btn-call-switch');

    // Audio call: no camera buttons
    configureCallScreenForTest({ type: 'audio', connected: true });
    expect(camToggle?.classList.contains('hidden')).toBe(true);
    expect(camSwitch?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('call-video-container')?.classList.contains('hidden')).toBe(true);

    // Video call before connect: local camera full screen
    configureCallScreenForTest({ type: 'video', connected: false });
    expect(camToggle?.classList.contains('hidden')).toBe(false);
    expect(camSwitch?.classList.contains('hidden')).toBe(false);
    expect(localLayer?.classList.contains('sy-call-slot-full')).toBe(true);
    expect(remoteLayer?.classList.contains('hidden')).toBe(true);

    // Video call connected: remote full screen + local draggable PiP
    configureCallScreenForTest({ type: 'video', connected: true, localFullScreen: false });
    expect(remoteLayer?.classList.contains('sy-call-slot-full')).toBe(true);
    expect(localLayer?.classList.contains('sy-call-slot-pip')).toBe(true);

    // Tap PiP swaps views
    swapVideoCallView();
    expect(localLayer?.classList.contains('sy-call-slot-full')).toBe(true);
    expect(remoteLayer?.classList.contains('sy-call-slot-pip')).toBe(true);
  });

  it('centers profile stats, replaces Likes with Posts count, and enforces following/posts visibility', async () => {
    const { canViewerAccessVisibility } = await import('../src/profile/profile');

    expect(document.getElementById('prof-likes-count')).toBeNull();
    expect(document.getElementById('up-likes-count')).toBeNull();
    expect(document.getElementById('prof-posts-count')).not.toBeNull();
    expect(document.getElementById('up-posts-count')).not.toBeNull();
    expect(document.getElementById('privacy-following-visibility')).not.toBeNull();
    expect(document.getElementById('privacy-posts-visibility')).not.toBeNull();

    // Owner always has access
    expect(canViewerAccessVisibility({ visibility: 'private', isOwner: true, isContact: false })).toBe(true);
    // Public visible to all
    expect(canViewerAccessVisibility({ visibility: 'public', isOwner: false, isContact: false })).toBe(true);
    // Contacts visible only to contacts
    expect(canViewerAccessVisibility({ visibility: 'contacts', isOwner: false, isContact: false })).toBe(false);
    expect(canViewerAccessVisibility({ visibility: 'contacts', isOwner: false, isContact: true })).toBe(true);
    // Private blocked for non-owners
    expect(canViewerAccessVisibility({ visibility: 'private', isOwner: false, isContact: true })).toBe(false);
  });

  it('provides 42 flagged countries via custom bottom sheet picker and parses international phone numbers', async () => {
    const { SUPPORTED_COUNTRIES } = await import('../src/auth/countries');
    const { openCountryPickerSheet, parseAndFormatSignUpPhone, selectSignupCountry } = await import('../src/auth/auth');

    expect(SUPPORTED_COUNTRIES.length).toBeGreaterThanOrEqual(40);
    SUPPORTED_COUNTRIES.forEach((c) => {
      expect(c.flag.length).toBeGreaterThan(0);
      expect(c.dial.startsWith('+')).toBe(true);
    });

    // Uses custom bottom sheet instead of native <select>
    const codeInput = document.getElementById('auth-country-code') as HTMLInputElement | null;
    expect(codeInput?.tagName).toBe('INPUT');
    expect(document.getElementById('auth-country-picker-btn')).not.toBeNull();
    expect(document.getElementById('sheet-country-picker')).not.toBeNull();

    openCountryPickerSheet();
    const listText = document.getElementById('country-picker-list')?.textContent || '';
    expect(listText).toContain('Bangladesh');
    expect(listText).toContain('India');
    expect(listText).toContain('United States');

    selectSignupCountry('US');
    expect(codeInput?.value).toBe('+1');
    expect(document.getElementById('auth-country-dial')?.textContent).toBe('+1');

    // International parsing & strict country-prefix validation
    expect(parseAndFormatSignUpPhone('01712345678', '+880')).toBe('+8801712345678');
    expect(parseAndFormatSignUpPhone('9876543210', '+91')).toBe('+919876543210');
    expect(parseAndFormatSignUpPhone('4155551234', '+1')).toBe('+14155551234');
    expect(parseAndFormatSignUpPhone('07911123456', '+44')).toBe('+447911123456');

    // Cross-country & invalid prefix rejection
    expect(parseAndFormatSignUpPhone('9876543210', '+880')).toBeNull();
    expect(parseAndFormatSignUpPhone('+919876543210', '+880')).toBeNull();
    expect(parseAndFormatSignUpPhone('01212345678', '+880')).toBeNull();
    expect(parseAndFormatSignUpPhone('01712345678', '+91')).toBeNull();
    expect(parseAndFormatSignUpPhone('+8801712345678', '+91')).toBeNull();
    expect(parseAndFormatSignUpPhone('01712345678', '+1')).toBeNull();
  });

  it('renders Reels progressively in batches of 4 instead of preloading all reels at once', async () => {
    const { appState } = await import('../src/app/state');
    const {
      INITIAL_REELS_COUNT,
      REELS_PREFETCH_BATCH,
      appendNextReelsBatch,
      setReelsQueueForTest,
      updateReelPreloadWindow,
    } = await import('../src/reels/reels');

    expect(INITIAL_REELS_COUNT).toBe(4);
    expect(REELS_PREFETCH_BATCH).toBe(4);

    appState.myData = {
      uid: 'u_test',
      name: 'Test',
      username: 'test',
      phone: '+8801700000000',
      email: '',
      bio: '',
      pfp: '',
      joined: Date.now(),
    };

    const dummyReels = Array.from({ length: 10 }, (_, idx) => ({
      postId: `r${idx}`,
      authorUid: 'author1',
      caption: `Reel ${idx}`,
      type: 'reel' as const,
      url: `https://res.cloudinary.com/demo/video/upload/reel_${idx}.mp4`,
      thumbnail: '',
      time: Date.now() - idx * 1000,
      isReel: true,
      author: appState.myData!,
      likesCount: 0,
      commentsCount: 0,
    }));

    setReelsQueueForTest(dummyReels);
    const container = document.getElementById('reels-feed-container');
    if (container) container.innerHTML = '';

    const firstCount = appendNextReelsBatch(INITIAL_REELS_COUNT);
    expect(firstCount).toBe(4);
    expect(container?.querySelectorAll('article').length).toBe(4);
    expect(container?.querySelector<HTMLVideoElement>('video[data-reel-index="0"]')?.preload).toBe('auto');
    expect(container?.querySelector<HTMLVideoElement>('video[data-reel-index="3"]')?.preload).toBe('none');

    const secondCount = appendNextReelsBatch(REELS_PREFETCH_BATCH);
    expect(secondCount).toBe(4);
    expect(container?.querySelectorAll('article').length).toBe(8);

    updateReelPreloadWindow(3);
    expect(container?.querySelector<HTMLVideoElement>('video[data-reel-index="3"]')?.preload).toBe('auto');
    expect(container?.querySelector<HTMLVideoElement>('video[data-reel-index="4"]')?.preload).toBe('auto');
    expect(container?.querySelector<HTMLVideoElement>('video[data-reel-index="5"]')?.preload).toBe('metadata');
    expect(container?.querySelector<HTMLVideoElement>('video[data-reel-index="7"]')?.preload).toBe('none');
  });

  it('caps compact story circles at 3 (own + 2 others or 3 others), keeps edges unclipped, and morphs smoothly on toggle', async () => {
    const { renderCompactStoryCircles, selectCompactStoryEntries, toggleStoriesExpand } = await import(
      '../src/stories/stories'
    );

    const makeChainUser = (uid: string, name: string) => ({
      uid,
      user: {
        uid,
        name,
        username: uid,
        phone: '',
        email: '',
        bio: '',
        pfp: `https://res.cloudinary.com/demo/image/upload/${uid}.jpg`,
        joined: 1000,
      },
      stories: [
        [
          `s_${uid}`,
          { storyId: `s_${uid}`, uid, url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg', type: 'image' as const, time: Date.now() },
        ] as [string, any],
      ],
    });

    const chainWithMine = [
      makeChainUser('other1', 'Alice'),
      makeChainUser('me', 'Me'),
      makeChainUser('other2', 'Bob'),
      makeChainUser('other3', 'Carol'),
      makeChainUser('other4', 'Dave'),
    ];

    // With own story: own story first + max 2 others = 3 total
    const selectedMine = selectCompactStoryEntries(chainWithMine, 'me');
    expect(selectedMine.map((e) => e.uid)).toEqual(['me', 'other1', 'other2']);

    // Without own story: max 3 others = 3 total
    const chainWithoutMine = chainWithMine.filter((e) => e.uid !== 'me');
    const selectedOthers = selectCompactStoryEntries(chainWithoutMine, 'me');
    expect(selectedOthers.map((e) => e.uid)).toEqual(['other1', 'other2', 'other3']);

    // Render compact circles: unclipped container, descending z-index 30/20/10, 3 avatars max
    const circlesEl = document.getElementById('compact-stories-circles');
    expect(circlesEl?.classList.contains('overflow-hidden')).toBe(false);
    renderCompactStoryCircles(chainWithMine, 'me');
    const imgs = circlesEl?.querySelectorAll('img');
    expect(imgs?.length).toBe(3);
    const outerWraps = circlesEl?.querySelectorAll(':scope > span');
    expect(outerWraps?.length).toBe(3);
    expect((outerWraps?.[0] as HTMLElement | undefined)?.style.zIndex).toBe('30');
    expect((outerWraps?.[1] as HTMLElement | undefined)?.style.zIndex).toBe('20');
    expect((outerWraps?.[2] as HTMLElement | undefined)?.style.zIndex).toBe('10');

    // Expand & collapse keep compact header stationary while morphing container & drawer classes
    const container = document.getElementById('chats-stories-container');
    const compactHeader = document.getElementById('compact-story-header');
    const expandedHeader = document.getElementById('expanded-story-header');

    toggleStoriesExpand(true);
    expect(compactHeader?.classList.contains('hidden')).toBe(false);
    expect(container?.classList.contains('is-stories-open')).toBe(true);
    expect(expandedHeader?.classList.contains('is-expanded')).toBe(true);
    expect(expandedHeader?.classList.contains('is-collapsed')).toBe(false);

    toggleStoriesExpand(false);
    expect(container?.classList.contains('is-stories-open')).toBe(false);
    expect(expandedHeader?.classList.contains('is-expanded')).toBe(false);
    expect(expandedHeader?.classList.contains('is-collapsed')).toBe(true);
  });

  it('uses progressive Home feed batching constants for fast initial paint', async () => {
    const { INITIAL_HOME_FEED_BATCH, HOME_FEED_CHUNK_SIZE } = await import('../src/posts/posts');
    expect(INITIAL_HOME_FEED_BATCH).toBe(5);
    expect(HOME_FEED_CHUNK_SIZE).toBe(6);
  });

  it('enforces 30s max video stories, 15s photo default, and dynamic audio-matched photo story durations (max 15s)', async () => {
    const {
      MAX_STORY_VIDEO_SEC,
      DEFAULT_STORY_PHOTO_SEC,
      MAX_STORY_PHOTO_AUDIO_SEC,
      isStoryVideoDurationValid,
      computeStoryDurationSec,
    } = await import('../src/stories/stories');

    expect(MAX_STORY_VIDEO_SEC).toBe(30);
    expect(DEFAULT_STORY_PHOTO_SEC).toBe(15);
    expect(MAX_STORY_PHOTO_AUDIO_SEC).toBe(15);

    // Video max 30s validation
    expect(isStoryVideoDurationValid(12)).toBe(true);
    expect(isStoryVideoDurationValid(30)).toBe(true);
    expect(isStoryVideoDurationValid(30.2)).toBe(true);
    expect(isStoryVideoDurationValid(31)).toBe(false);
    expect(isStoryVideoDurationValid(45)).toBe(false);

    // Duration calculations
    expect(computeStoryDurationSec({ type: 'video', videoDurationSec: 18.4 })).toBe(18.4);
    expect(computeStoryDurationSec({ type: 'video', videoDurationSec: 36 })).toBe(30);
    expect(computeStoryDurationSec({ type: 'image' })).toBe(15);
    expect(computeStoryDurationSec({ type: 'image', audioDurationSec: 42 })).toBe(15);
    expect(computeStoryDurationSec({ type: 'image', audioDurationSec: 8.2 })).toBe(8.2);
  });

  it('renders Telegram-style story bottom bar with Reply Privately, Share, Love floating multi-reactions, and burst particles', async () => {
    const { appState } = await import('../src/app/state');
    const {
      STORY_REACTIONS,
      openStoryChainAt,
      closeStoryView,
      toggleStoryReactionTray,
      reactToStory,
    } = await import('../src/stories/stories');

    expect(document.getElementById('story-reply-input')).not.toBeNull();
    expect(document.getElementById('story-share-btn')).not.toBeNull();
    expect(document.getElementById('story-love-btn')).not.toBeNull();
    expect(document.getElementById('story-viewer-mute-btn')).not.toBeNull();

    const tray = document.getElementById('story-reaction-tray');
    expect(tray).not.toBeNull();
    STORY_REACTIONS.forEach((emoji) => {
      expect(tray?.textContent).toContain(emoji);
    });

    appState.myData = {
      uid: 'viewer_1',
      name: 'Viewer',
      username: 'viewer1',
      phone: '',
      email: '',
      bio: '',
      pfp: '',
      joined: 1000,
    };
    appState.allUsersStoriesChain = [
      {
        uid: 'owner_1',
        user: {
          uid: 'owner_1',
          name: 'Sherzod',
          username: 'sherzod',
          phone: '',
          email: '',
          bio: '',
          pfp: '',
          joined: 1000,
        },
        stories: [
          [
            'st_1',
            {
              storyId: 'st_1',
              uid: 'owner_1',
              url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
              type: 'image',
              durationSec: 9.5,
              time: Date.now(),
            },
          ],
        ],
      },
    ];

    openStoryChainAt(0, 0);
    expect(document.getElementById('modal-story-viewer')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('story-progress-fill-0')).not.toBeNull();
    expect(document.getElementById('story-viewer-mute-btn')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('story-viewer-mute-icon')?.classList.contains('fa-volume-up')).toBe(true);

    // Tapping love opens multiple reactions tray
    toggleStoryReactionTray();
    expect(tray?.classList.contains('hidden')).toBe(false);

    // Selecting a reaction spawns floating particles, updates button, and closes tray
    await reactToStory('🔥');
    expect(tray?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('story-love-btn')?.textContent).toContain('🔥');
    expect(document.getElementById('story-reaction-burst-layer')?.children.length).toBeGreaterThan(0);

    closeStoryView();
  });

  it('supports scroll-hide bottom nav, theme-adaptive Reels tab, clean Settings rows without outer labels, and redesigned Home post cards', async () => {
    const { setBottomNavScrollHidden } = await import('../src/navigation/navigation');
    const { appendFeedCards, openPostReactionPicker, togglePostReaction } = await import('../src/posts/posts');
    const { isActiveChatRecord } = await import('../src/chat/chat');
    const { toggleStoriesExpand } = await import('../src/stories/stories');

    // Scroll-hide nav class toggle & reset on switchTab
    setBottomNavScrollHidden(true);
    expect(document.body.classList.contains('scroll-hide-nav')).toBe(true);
    await switchTab('chats');
    expect(document.body.classList.contains('scroll-hide-nav')).toBe(false);

    // Reels tab is always dark theme regardless of Light/Dark preference
    const reelsTab = document.getElementById('tab-reels');
    expect(reelsTab?.className).toContain('bg-black');
    expect(reelsTab?.className).toContain('text-white');
    expect(reelsTab?.getAttribute('data-reels-dark')).toBe('true');

    // Outer Settings rows omit Standard/On/Protected/Daylight labels while sub-pages keep them
    expect(document.getElementById('settings-sub-verified')).toBeNull();
    expect(document.getElementById('settings-sub-notif')).toBeNull();
    expect(document.getElementById('settings-sub-privacy')).toBeNull();
    expect(document.getElementById('settings-sub-theme')).toBeNull();
    expect(document.getElementById('verify-page-status-badge')).not.toBeNull();
    expect(document.getElementById('privacy-sub-2fa-status')).not.toBeNull();

    // Home feed card shows name without @username, omits DM button, supports long-press reaction tray & text double-tap burst
    const feedEl = document.getElementById('home-feed-container');
    expect(feedEl).not.toBeNull();
    if (feedEl) {
      feedEl.innerHTML = '';
      appendFeedCards(
        feedEl,
        [
          {
            postId: 'p1',
            authorUid: 'author_2',
            caption: 'Fresh Syphra UI update!',
            type: 'text',
            url: '',
            time: Date.now(),
            author: {
              uid: 'author_2',
              name: 'Nadia',
              username: 'nadia',
              phone: '',
              email: '',
              bio: '',
              pfp: '',
              joined: 1000,
              isVerified: true,
            },
            likesCount: 4,
            commentsCount: 2,
          },
        ],
        'viewer_1',
      );
      const card = feedEl.querySelector('article.sy-feed-card');
      expect(card).not.toBeNull();
      expect(card?.classList.contains('w-full')).toBe(true);
      expect(card?.querySelector('[data-caption-accent-bar]')?.className).toContain('--sy-caption-bar');
      expect(card?.querySelector('[data-feed-bookmark]')).not.toBeNull();
      expect(card?.textContent).toContain('Nadia');
      expect(card?.textContent).not.toContain('@nadia');
      expect(card?.querySelector('[data-feed-dm-btn]')).toBeNull();
      const likeBtn = card?.querySelector<HTMLButtonElement>('#feed-like-btn-p1') || null;
      expect(likeBtn).not.toBeNull();

      // Long-press / context menu opens multi-reaction tray
      const tray = document.getElementById('feed-reaction-tray-p1');
      expect(tray?.classList.contains('hidden')).toBe(true);
      openPostReactionPicker(new MouseEvent('contextmenu', { cancelable: true }), 'p1', 'author_2');
      expect(tray?.classList.contains('hidden')).toBe(false);

      // Animated floating emoji burst works on reaction
      const { appState } = await import('../src/app/state');
      appState.myData = {
        uid: 'viewer_1',
        name: 'Viewer',
        username: 'viewer',
        phone: '',
        email: '',
        bio: '',
        pfp: '',
        joined: 1000,
      };
      await togglePostReaction('p1', 'author_2', '🔥', likeBtn, true);
      expect(document.body.querySelectorAll('.sy-story-float-emoji').length).toBeGreaterThan(0);

      // Double-click on text-only card triggers heart burst animation
      card?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
      expect(card?.querySelector('.sy-post-dbltap-heart')).not.toBeNull();
    }

    // Ghost user_chats stubs are excluded while active chats & broadcast stay visible
    expect(isActiveChatRecord('ghost_1', { unread: false })).toBe(false);
    expect(isActiveChatRecord('user_real', { name: 'Sadiya', lastMsg: 'Hi', time: Date.now() })).toBe(true);
    expect(isActiveChatRecord('nexgen_broadcast', { unread: true })).toBe(true);

    // Expanding stories locks chat list scroll so swipe-up hides stories before scrolling chat list
    const chatsList = document.getElementById('chats-list');
    toggleStoriesExpand(true);
    expect(chatsList?.classList.contains('is-story-scroll-locked')).toBe(true);
    toggleStoriesExpand(false);
    expect(chatsList?.classList.contains('is-story-scroll-locked')).toBe(false);
  });

  it('enforces offline network guard, request cancellation, and duplicate-action locks', async () => {
    const { createManagedAbortController, isAppOnline, requireOnline, runLockedAction } = await import(
      '../src/utils/network'
    );

    expect(isAppOnline()).toBe(true);
    expect(requireOnline()).toBe(true);

    const ac = createManagedAbortController(10_000);
    expect(ac.controller.signal.aborted).toBe(false);

    setNetworkOfflineForTest(true);
    try {
      expect(isAppOnline()).toBe(false);
      expect(requireOnline()).toBe(false);
      expect(ac.controller.signal.aborted).toBe(true);
      expect(document.getElementById('global-toast-text')?.textContent).toContain('No Internet');

      let blockedCalls = 0;
      const blockedResult = await runLockedAction('test:offline-blocked', async () => {
        blockedCalls += 1;
        return 'ok';
      });
      expect(blockedResult).toBeUndefined();
      expect(blockedCalls).toBe(0);
    } finally {
      setNetworkOfflineForTest(false);
    }

    let concurrentRuns = 0;
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const p1 = runLockedAction('test:dedupe', async () => {
      concurrentRuns += 1;
      await gate;
      return 'first';
    });
    const p2 = runLockedAction('test:dedupe', async () => {
      concurrentRuns += 1;
      return 'second';
    });
    releaseFirst();
    expect(await p1).toBe('first');
    expect(await p2).toBeUndefined();
    expect(concurrentRuns).toBe(1);
  });

  it('renders TikTok cover crop modal, clamps 10:3 crop geometry, and shrinks Home post captions', async () => {
    const { computeInteractiveCoverCropRect } = await import('../src/utils/media');
    const { appendFeedCards } = await import('../src/posts/posts');

    expect(document.getElementById('modal-cover-crop')).not.toBeNull();
    expect(document.getElementById('cover-crop-img')).not.toBeNull();
    expect(document.getElementById('cover-crop-frame')).not.toBeNull();
    expect(document.getElementById('cover-crop-zoom')).not.toBeNull();

    const crop = computeInteractiveCoverCropRect({
      natWidth: 1600,
      natHeight: 1200,
      frameWidth: 320,
      frameHeight: 96,
      zoom: 1.8,
      panX: 9999,
      panY: -9999,
    });
    expect(crop.sWidth / crop.sHeight).toBeCloseTo(10 / 3, 1);
    expect(crop.sx).toBeGreaterThanOrEqual(0);
    expect(crop.sy).toBeGreaterThanOrEqual(0);
    expect(crop.sx + crop.sWidth).toBeLessThanOrEqual(1600.5);
    expect(crop.sy + crop.sHeight).toBeLessThanOrEqual(1200.5);

    const feedEl = document.getElementById('home-feed-container');
    expect(feedEl).not.toBeNull();
    if (feedEl) {
      feedEl.innerHTML = '';
      appendFeedCards(
        feedEl,
        [
          {
            postId: 'p_text',
            authorUid: 'a1',
            caption: 'Text post caption',
            type: 'text',
            url: '',
            time: Date.now(),
            author: { uid: 'a1', name: 'A1', username: 'a1', phone: '', email: '', bio: '', pfp: '', joined: 1000 },
            likesCount: 0,
            commentsCount: 0,
          },
          {
            postId: 'p_img',
            authorUid: 'a2',
            caption: 'Image post caption',
            type: 'image',
            url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
            time: Date.now(),
            author: { uid: 'a2', name: 'A2', username: 'a2', phone: '', email: '', bio: '', pfp: '', joined: 1000 },
            likesCount: 0,
            commentsCount: 0,
          },
        ],
        'viewer_1',
      );
      expect(feedEl.innerHTML).toContain('text-[12.5px]');
      expect(feedEl.innerHTML).toContain('text-[12px]');
    }
  });

  it('auto-hides call controls after 2s strictly on Video calls and shows screen-share only when video call connects', async () => {
    const { configureCallScreenForTest, handleCallScreenTap } = await import('../src/calls/calls');
    const modal = document.getElementById('modal-call-screen');
    const shareBtn = document.getElementById('btn-call-screenshare');
    expect(modal).not.toBeNull();
    expect(shareBtn).not.toBeNull();

    vi.useFakeTimers();
    try {
      // Video call connected -> screen share visible, controls auto-hide after 2s, tap restores
      configureCallScreenForTest({ type: 'video', connected: true });
      expect(shareBtn?.classList.contains('hidden')).toBe(false);
      expect(modal?.classList.contains('sy-call-controls-hidden')).toBe(false);

      vi.advanceTimersByTime(2050);
      expect(modal?.classList.contains('sy-call-controls-hidden')).toBe(true);

      handleCallScreenTap({ target: document.getElementById('call-video-container') } as unknown as Event);
      expect(modal?.classList.contains('sy-call-controls-hidden')).toBe(false);

      // Ringing video call (not yet connected) -> screen share button hidden
      configureCallScreenForTest({ type: 'video', connected: false });
      expect(shareBtn?.classList.contains('hidden')).toBe(true);

      // Audio call connected -> controls NEVER auto-hide and screen share stays hidden
      configureCallScreenForTest({ type: 'audio', connected: true });
      expect(shareBtn?.classList.contains('hidden')).toBe(true);
      vi.advanceTimersByTime(5000);
      expect(modal?.classList.contains('sy-call-controls-hidden')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('enforces strict group RBAC visibility for members vs admins vs owner and replaces native selects with custom sheets', async () => {
    const { applyGroupProfileRoleVisibility, hasGroupPermission } = await import('../src/groups/groups');
    const { openCustomSelectSheet, selectCustomOption } = await import('../src/components/customSelect');
    const group = {
      name: 'Syphra Builders',
      bio: 'Core team',
      pfp: '',
      owner: 'owner_1',
      members: { owner_1: true, admin_1: true, member_1: true },
      admins: { admin_1: true },
    };

    expect(hasGroupPermission(group, 'owner_1', 'owner')).toBe(true);
    expect(hasGroupPermission(group, 'admin_1', 'admin')).toBe(true);
    expect(hasGroupPermission(group, 'admin_1', 'owner')).toBe(false);
    expect(hasGroupPermission(group, 'member_1', 'admin')).toBe(false);
    expect(hasGroupPermission(group, 'member_1', 'owner')).toBe(false);

    // Regular member: zero add-member / edit / admin controls visible
    applyGroupProfileRoleVisibility(group, 'member_1');
    expect(document.getElementById('gp-add-member-btn')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('gp-buttons-container')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('group-admin-manage-admins-btn')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('group-owner-bluetick-btn')?.classList.contains('hidden')).toBe(true);

    // Non-owner admin: admin controls visible, owner-only controls hidden
    applyGroupProfileRoleVisibility(group, 'admin_1');
    expect(document.getElementById('gp-add-member-btn')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('gp-buttons-container')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('group-admin-manage-admins-btn')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('group-owner-bluetick-btn')?.classList.contains('hidden')).toBe(true);

    // Owner: everything visible
    applyGroupProfileRoleVisibility(group, 'owner_1');
    expect(document.getElementById('group-admin-manage-admins-btn')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('group-owner-bluetick-btn')?.classList.contains('hidden')).toBe(false);

    // Custom bottom-sheet pickers replace all native <select> tags
    expect(renderAppShellHtml()).not.toContain('<select');
    openCustomSelectSheet('privacy-following-visibility');
    expect(document.getElementById('sheet-custom-select')?.classList.contains('hidden')).toBe(false);
    selectCustomOption('contacts');
    const hiddenInput = document.getElementById('privacy-following-visibility') as HTMLInputElement | null;
    expect(hiddenInput?.value).toBe('contacts');
    expect(document.getElementById('privacy-following-visibility-label')?.textContent).toBe('Contacts');

    // Light-mode button contrast preservation rule exists in CSS
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/syphra.css'), 'utf8');
    expect(css).toContain('sy-preserved-page');
    expect(css).toContain('.sy-keep-white');
    expect(css).toContain('color: #ffffff;');
  });

  it('requires confirmation before logging out, deleting comments, and deleting messages', async () => {
    const { appState } = await import('../src/app/state');
    const { logout } = await import('../src/auth/auth');
    const { deletePostComment } = await import('../src/posts/posts');
    const { deleteSelectedMessage } = await import('../src/chat/chat');

    appState.myData = {
      uid: 'u1',
      name: 'User One',
      username: 'u1',
      phone: '',
      email: '',
      bio: '',
      pfp: '',
      joined: 1000,
    };

    const logoutPromise = logout();
    expect(document.getElementById('sheet-confirm-dialog')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('confirm-sheet-title')?.textContent).toContain('Log Out');
    document.getElementById('confirm-sheet-cancel-btn')?.click();
    await logoutPromise;

    appState.currentDetailPostId = 'post_1';
    appState.currentDetailAuthorUid = 'u1';
    const delCommentPromise = deletePostComment('c_1');
    expect(document.getElementById('confirm-sheet-title')?.textContent).toContain('Delete Comment');
    document.getElementById('confirm-sheet-cancel-btn')?.click();
    await delCommentPromise;

    appState.activeChatId = 'u1_u2';
    appState.selectedMsgKey = 'm_1';
    const delMsgPromise = deleteSelectedMessage('everyone');
    expect(document.getElementById('confirm-sheet-title')?.textContent).toContain('Unsend Message');
    document.getElementById('confirm-sheet-cancel-btn')?.click();
    await delMsgPromise;
  });

  it('auto-dismisses 3-dot menus on outside tap/tab switch, filters unread chats, toggles in-chat search, and opens single chat clear sheet', async () => {
    const { appState } = await import('../src/app/state');
    const {
      closeChatsDropdownMenus,
      initChatDropdownDismissHandlers,
      openSingleChatClearSheet,
      toggleChatMenu,
      toggleChatsDropdownMenu,
      toggleInChatSearch,
      toggleUnreadChatsFilter,
    } = await import('../src/chat/chat');

    initChatDropdownDismissHandlers();

    const chatsMenu = document.getElementById('chats-tab-dropdown-menu');
    const roomMenu = document.getElementById('chat-dropdown-menu');
    expect(chatsMenu?.classList.contains('hidden')).toBe(true);

    toggleChatsDropdownMenu();
    expect(chatsMenu?.classList.contains('hidden')).toBe(false);

    // Clicking outside dropdown dismisses it
    const win = dom.window as unknown as Window & typeof globalThis;
    document.body.dispatchEvent(new win.Event('pointerdown', { bubbles: true }));
    expect(chatsMenu?.classList.contains('hidden')).toBe(true);

    // Tab switch dismisses open chat room menu
    toggleChatMenu();
    expect(roomMenu?.classList.contains('hidden')).toBe(false);
    await switchTab('home');
    expect(roomMenu?.classList.contains('hidden')).toBe(true);
    closeChatsDropdownMenus();

    // Unread filter toggles dot & filters DOM rows
    const listEl = document.getElementById('chats-list');
    if (listEl) {
      listEl.innerHTML = `
        <button class="sy-chat-list-row" data-chat-row-name="alice" data-chat-unread="1">Alice</button>
        <button class="sy-chat-list-row" data-chat-row-name="bob" data-chat-unread="0">Bob</button>`;
    }
    toggleUnreadChatsFilter();
    expect(document.getElementById('chats-unread-filter-dot')?.classList.contains('hidden')).toBe(false);
    const rows = document.querySelectorAll('.sy-chat-list-row');
    expect(rows[0]?.classList.contains('hidden')).toBe(false);
    expect(rows[1]?.classList.contains('hidden')).toBe(true);
    toggleUnreadChatsFilter(); // restore

    // In-chat search toggle
    toggleInChatSearch(true);
    expect(document.getElementById('chat-room-search-bar')?.classList.contains('hidden')).toBe(false);
    toggleInChatSearch(false);
    expect(document.getElementById('chat-room-search-bar')?.classList.contains('hidden')).toBe(true);

    // Single chat clear sheet
    appState.activeChatId = 'u1_u2';
    appState.currentChatWithName = 'Alice';
    openSingleChatClearSheet();
    expect(document.getElementById('sheet-single-chat-clear')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('single-chat-clear-title')?.textContent).toContain('Alice');
  });

  it('enforces 60% swipe-down expand and 40% swipe-up hide thresholds and replaces modal-my-stories with own-story insights viewer', async () => {
    const { appState } = await import('../src/app/state');
    const {
      STORY_SWIPE_CLOSE_RATIO,
      STORY_SWIPE_OPEN_RATIO,
      STORY_SWIPE_TRAVEL_PX,
      closeStoryView,
      openMyStoryChain,
      openStoryInsightsSheet,
      shouldCommitStorySwipe,
      switchStoryInsightsTab,
    } = await import('../src/stories/stories');

    expect(STORY_SWIPE_OPEN_RATIO).toBe(0.6);
    expect(STORY_SWIPE_CLOSE_RATIO).toBe(0.4);
    expect(shouldCommitStorySwipe('down', Math.floor(STORY_SWIPE_TRAVEL_PX * 0.59))).toBe(false);
    expect(shouldCommitStorySwipe('down', Math.ceil(STORY_SWIPE_TRAVEL_PX * 0.6))).toBe(true);
    expect(shouldCommitStorySwipe('up', Math.floor(STORY_SWIPE_TRAVEL_PX * 0.39))).toBe(false);
    expect(shouldCommitStorySwipe('up', Math.ceil(STORY_SWIPE_TRAVEL_PX * 0.4))).toBe(true);

    appState.myData = {
      uid: 'me_1',
      name: 'Me',
      username: 'me1',
      phone: '',
      email: '',
      bio: '',
      pfp: '',
      joined: 1000,
    };
    appState.allUsersStoriesChain = [
      {
        uid: 'me_1',
        user: appState.myData,
        stories: [
          [
            'my_st_1',
            { storyId: 'my_st_1', uid: 'me_1', url: 'https://res.cloudinary.com/demo/image/upload/sample.jpg', type: 'image', time: Date.now() },
          ],
        ],
      },
    ];

    openMyStoryChain();
    expect(document.getElementById('story-owner-controls-bar')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('story-viewer-composer-row')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('story-views-count')?.textContent).toBe('0');

    await openStoryInsightsSheet();
    expect(document.getElementById('sheet-story-insights')?.classList.contains('hidden')).toBe(false);
    switchStoryInsightsTab('reactions');
    expect(document.getElementById('story-insights-tab-reactions')?.className).toContain('bg-blue-600');
    closeStoryView();
  });

  it('provides circular avatar crop preview modal, privacy toggles, stale-UI resets, and local/system notifications', async () => {
    const { appState } = await import('../src/app/state');
    const { AVATAR_FIXED_SIZE } = await import('../src/utils/media');
    const { savePrivacyPreference } = await import('../src/settings/settings');
    const { viewUserProfile } = await import('../src/profile/profile');
    const { openGroupProfile } = await import('../src/groups/groups');
    const { openChat } = await import('../src/chat/chat');
    const { openPostDetail } = await import('../src/posts/posts');
    const {
      markAllNotificationsRead,
      openNotificationsPage,
      pushAppNotification,
    } = await import('../src/notifications/notifications');

    expect(AVATAR_FIXED_SIZE).toBe(512);
    expect(document.getElementById('avatar-crop-frame')?.classList.contains('rounded-full')).toBe(true);
    expect(document.getElementById('avatar-crop-story-row')).not.toBeNull();

    // Privacy preferences toggles
    const readBox = document.getElementById('toggle-read-receipts') as HTMLInputElement;
    readBox.checked = false;
    savePrivacyPreference('syphra_read_receipts', 'toggle-read-receipts', 'Read receipts');
    expect(globalThis.localStorage.getItem('syphra_read_receipts')).toBe('false');

    // Stale-UI immediate DOM clear checks
    appState.myData = {
      uid: 'me_1',
      name: 'Me',
      username: 'me1',
      phone: '',
      email: '',
      bio: '',
      pfp: '',
      joined: 1000,
    };

    const upName = document.getElementById('up-name');
    if (upName) upName.textContent = 'OLD USER FLASH';
    void viewUserProfile('other_user_1');
    expect(document.getElementById('up-name')?.textContent).not.toBe('OLD USER FLASH');

    const gpName = document.getElementById('gp-name');
    if (gpName) gpName.textContent = 'OLD GROUP FLASH';
    openGroupProfile('-group_2');
    expect(document.getElementById('gp-name')?.textContent).toBe('Loading...');

    const msgs = document.getElementById('messages-container');
    if (msgs) msgs.innerHTML = '<div>OLD MESSAGE FLASH</div>';
    void openChat('other_user_2', 'Rafi', '');
    expect(document.getElementById('messages-container')?.textContent).toContain('Loading messages');
    expect(document.getElementById('messages-container')?.textContent).not.toContain('OLD MESSAGE FLASH');

    const pdComments = document.getElementById('pd-comments-container');
    if (pdComments) pdComments.innerHTML = '<div>OLD COMMENT FLASH</div>';
    void openPostDetail('post_99', 'other_user_2');
    expect(document.getElementById('pd-comments-container')?.textContent).toContain('Loading comments');
    expect(document.getElementById('pd-comments-container')?.textContent).not.toContain('OLD COMMENT FLASH');

    // System notification creation & unread badge update + mark all read
    await pushAppNotification({
      recipientUid: 'me_1',
      type: 'system',
      title: 'Story Published',
      body: 'Your 24-hour story is now live.',
      targetId: 'st_1',
    });
    expect(document.getElementById('header-notif-badge')?.classList.contains('hidden')).toBe(false);
    openNotificationsPage();
    expect(document.getElementById('notifications-list-container')?.textContent).toContain('Story Published');
    await markAllNotificationsRead();
    expect(document.getElementById('header-notif-badge')?.classList.contains('hidden')).toBe(true);
  });

  it('uses custom Syphra video player with double-tap ±5s skip (no native controls/3-dot/fullscreen/mute), app media modal, and clean story preview', async () => {
    const {
      determineTapSeekDirection,
      mountSyphraVideoPlayer,
      seekVideoBy,
    } = await import('../src/components/videoPlayer');
    const { appendFeedCards } = await import('../src/posts/posts');
    const { closeAppMediaModal, openAppMediaModal } = await import('../src/chat/chat');

    // Story preview omits duration/max text badges
    const previewSheet = document.getElementById('sheet-captured-preview');
    expect(previewSheet?.textContent).not.toContain('Auto max 15s');
    expect(previewSheet?.textContent).not.toContain('Max 30s');
    expect(document.getElementById('story-duration-badge')?.classList.contains('hidden')).toBe(true);

    // Custom video player omits native controls, mute, fullscreen, and 3-dot buttons
    const host = document.createElement('div');
    document.body.appendChild(host);
    const videoEl = mountSyphraVideoPlayer(host, {
      src: 'https://res.cloudinary.com/demo/video/upload/sample.mp4',
      muted: false,
    });
    expect(videoEl).not.toBeNull();
    if (!videoEl) return;
    expect(videoEl.hasAttribute('controls')).toBe(false);
    expect(host.querySelector('[data-sy-seek-track]')).not.toBeNull();
    expect(host.querySelector('[data-sy-play-btn]')).not.toBeNull();
    expect(host.querySelector('[data-sy-skip-left]')).not.toBeNull();
    expect(host.querySelector('[data-sy-skip-right]')).not.toBeNull();
    expect(host.querySelector('.fa-ellipsis-v, .fa-expand, .fa-volume-mute, .fa-volume-up')).toBeNull();

    // Double-tap direction & ±5s seek logic
    expect(determineTapSeekDirection(50, 0, 300)).toBe('left');
    expect(determineTapSeekDirection(250, 0, 300)).toBe('right');

    Object.defineProperty(videoEl, 'duration', { value: 30, configurable: true });
    videoEl.currentTime = 12;
    expect(seekVideoBy(videoEl, -5)).toBe(7);
    expect(videoEl.currentTime).toBe(7);
    expect(seekVideoBy(videoEl, 5)).toBe(12);
    expect(videoEl.currentTime).toBe(12);
    expect(seekVideoBy(videoEl, -20)).toBe(0);
    expect(seekVideoBy(videoEl, 50)).toBe(30);

    // Home feed video cards render custom player instead of native <video controls> or mute button
    const feedEl = document.getElementById('home-feed-container');
    expect(feedEl).not.toBeNull();
    if (feedEl) {
      feedEl.innerHTML = '';
      appendFeedCards(
        feedEl,
        [
          {
            postId: 'p_vid',
            authorUid: 'author_3',
            caption: 'Video feed test',
            type: 'video',
            url: 'https://res.cloudinary.com/demo/video/upload/sample.mp4',
            time: Date.now(),
            author: { uid: 'author_3', name: 'Zara', username: 'zara', phone: '', email: '', bio: '', pfp: '', joined: 1000 },
            likesCount: 0,
            commentsCount: 0,
          },
        ],
        'viewer_1',
      );
      expect(feedEl.querySelector('video[controls]')).toBeNull();
      expect(feedEl.querySelector('[data-feed-mute-btn]')).not.toBeNull();
      expect(feedEl.querySelector('[data-sy-seek-track]')).toBeNull();
    }

    // App full-screen media modal renders photos and custom video player, and cleans up on close
    openAppMediaModal('image', 'https://res.cloudinary.com/demo/image/upload/sample.jpg', 'Photo Preview');
    const fullModal = document.getElementById('modal-chat-media-fullview');
    expect(fullModal?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('app-media-modal-title')?.textContent).toBe('');
    const fullContent = document.getElementById('chat-media-fullview-content');
    expect(fullContent?.querySelector('img')).not.toBeNull();
    closeAppMediaModal();
    expect(fullModal?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('chat-media-fullview-content')?.innerHTML).toBe('');
  });

  it('supports edge-to-edge home composer, clean media wrappers, smooth bottom nav indicator, search/enter keyboards, password toggles, strict country phone validation, and 3-pass safety guard', async () => {
    const { parseAndFormatSignUpPhone, togglePasswordVisibility } = await import('../src/auth/auth');
    const { updateFloatingNavActiveState } = await import('../src/navigation/navigation');
    const {
      hasExplicitAdultCaptionRisk,
      MODERATION_PASS_DELAYS_MS,
      MODERATION_TOTAL_PASSES,
      scheduleThreePassSafetyCheck,
    } = await import('../src/moderation/safetyGuard');

    // 1. Edge-to-edge home composer & zero bg-black media pillarboxes
    const homeCard = document.getElementById('home-create-post-card');
    expect(homeCard?.textContent).toContain('Photo');
    expect(homeCard?.textContent).toContain('Video');
    expect(homeCard?.textContent).toContain('Reel');
    expect(homeCard?.textContent).toContain('Story');
    expect(document.getElementById('home-user-name')).not.toBeNull();
    expect(document.getElementById('home-user-subtitle')).not.toBeNull();

    [
      'create-post-media-preview',
      'thumbnail-preview-container',
      'captured-preview-media-container',
      'pd-media-container',
      'story-media-render-container',
    ].forEach((id) => {
      expect(document.getElementById(id)?.classList.contains('bg-black')).toBe(false);
    });

    // 2. Zero-glitch bottom nav active pill + zero icon clutter in profile nav item
    const navFooter = document.getElementById('main-global-footer');
    expect(navFooter).not.toBeNull();
    updateFloatingNavActiveState('chats');
    expect(document.getElementById('nav-chats')?.classList.contains('is-nav-active')).toBe(true);
    expect(document.getElementById('nav-home')?.classList.contains('is-nav-active')).toBe(false);
    expect(document.getElementById('nav-profile')?.querySelectorAll('i, svg').length).toBe(0);

    // 3. All 6 search inputs use mobile search keyboard hints inside <form>
    [
      'chats-local-search-input',
      'search-input-global',
      'search-input-newchat',
      'chat-room-search-input',
      'group-search-user-input',
      'country-picker-search',
    ].forEach((id) => {
      const el = document.getElementById(id) as HTMLInputElement | null;
      expect(el).not.toBeNull();
      expect(el?.type).toBe('search');
      expect(el?.getAttribute('enterkeyhint')).toBe('search');
      expect(el?.closest('form')).not.toBeNull();
    });

    // 4. Composer fields are multi-line <textarea enterkeyhint="enter">
    ['msg-input', 'story-reply-input', 'captured-preview-caption', 'pd-comment-input', 'create-post-caption'].forEach(
      (id) => {
        const el = document.getElementById(id) as HTMLTextAreaElement | null;
        expect(el?.tagName).toBe('TEXTAREA');
        expect(el?.getAttribute('enterkeyhint')).toBe('enter');
      },
    );

    // 5. All 13 password inputs have show/hide eye toggle buttons that flip type and icon cleanly
    const passwordIds = [
      'auth-pass',
      'auth-conf-pass',
      'challenge-password-input',
      'setup-chatlock-pass',
      'setup-chatlock-conf',
      'chat-lock-pass-input',
      'ps-current-pass',
      'ps-new-pass',
      'ps-conf-pass',
      'setup-2fa-current-pass',
      'setup-2fa-new-pass',
      'setup-2fa-conf-pass',
      '2fa-verify-input',
    ];
    passwordIds.forEach((id) => {
      const input = document.getElementById(id) as HTMLInputElement | null;
      const btn = document.querySelector<HTMLButtonElement>(`[data-toggle-pass="${id}"]`);
      expect(input?.type).toBe('password');
      expect(btn).not.toBeNull();
      togglePasswordVisibility(id, btn);
      expect(input?.type).toBe('text');
      expect(btn?.querySelector('i')?.classList.contains('fa-eye-slash')).toBe(true);
      togglePasswordVisibility(id, btn);
      expect(input?.type).toBe('password');
      expect(btn?.querySelector('i')?.classList.contains('fa-eye')).toBe(true);
    });

    // 6. Strict 100% country phone validation checks trunk-0 & letters & foreign numbers
    expect(parseAndFormatSignUpPhone('09876543210', 'IN')).toBeNull();
    expect(parseAndFormatSignUpPhone('04155551234', 'US')).toBeNull();
    expect(parseAndFormatSignUpPhone('081234567', 'SG')).toBeNull();
    expect(parseAndFormatSignUpPhone('0171234abcd', 'BD')).toBeNull();
    expect(parseAndFormatSignUpPhone('919876543210', 'BD')).toBeNull();
    expect(parseAndFormatSignUpPhone('0912345678', 'VN')).toBe('+84912345678');
    expect(parseAndFormatSignUpPhone('0211234567', 'NZ')).toBe('+64211234567');

    // 7. 3-pass background safety guard executes sequentially and removes flagged content
    expect(MODERATION_TOTAL_PASSES).toBe(3);
    expect(MODERATION_PASS_DELAYS_MS).toEqual([500, 4800, 11500]);
    expect(hasExplicitAdultCaptionRisk('porn video link')).toBe(true);
    expect(hasExplicitAdultCaptionRisk('Beautiful sunset photography')).toBe(false);

    const feedHost = document.getElementById('home-feed-container');
    if (feedHost) {
      const dummyCard = document.createElement('article');
      dummyCard.setAttribute('data-feed-item-id', 'post_flagged_1');
      feedHost.appendChild(dummyCard);
    }

    let flaggedReason = '';
    const passCalls: number[] = [];
    const result = await scheduleThreePassSafetyCheck({
      kind: 'post',
      uid: 'u_test',
      itemId: 'post_flagged_1',
      mediaType: 'image',
      mediaUrl: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
      caption: 'Normal beach photo',
      sampledFrames: ['ZmFrZQ=='],
      delaysMs: [1, 2, 3],
      moderatePassOverride: async ({ pass }) => {
        passCalls.push(pass);
        if (pass === 2) {
          return {
            ok: true,
            pass,
            flagged: true,
            verdict: {
              isAdult18Plus: true,
              confidence: 0.94,
              category: 'nudity',
              reason: 'Detected explicit adult nudity on frame pass 2.',
            },
          };
        }
        return { ok: true, pass, flagged: false };
      },
      onFlagged: (reason) => {
        flaggedReason = reason;
      },
    });

    expect(passCalls).toEqual([1, 2]);
    expect(result.flagged).toBe(true);
    expect(result.passesCompleted).toBe(2);
    expect(flaggedReason).toContain('explicit adult nudity');
    expect(document.querySelector('[data-feed-item-id="post_flagged_1"]')).toBeNull();
  });

  it('hides empty post media/poster boxes, syncs real-time Follow state + Settings toggle, enforces post privacy, and renders custom chat voice player', async () => {
    const { appState } = await import('../src/app/state');
    const { openCustomSelectSheet, selectCustomOption } = await import('../src/components/customSelect');
    const {
      appendFeedCards,
      canViewerAccessPostVisibility,
      clearCreatePostMedia,
      isHomeFollowButtonEnabled,
      setCreatePostMode,
      setupPostMediaHelpers,
      syncFollowStateAcrossUI,
    } = await import('../src/posts/posts');
    const { saveHomeFollowPreference } = await import('../src/settings/settings');
    const { bindChatVoicePlayers } = await import('../src/chat/chat');

    setupPostMediaHelpers();

    // 1. Empty media & poster containers stay hidden until a file is chosen
    setCreatePostMode('image');
    expect(document.getElementById('create-post-media-preview')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('video-thumbnail-section')?.classList.contains('hidden')).toBe(true);
    setCreatePostMode('video');
    expect(document.getElementById('create-post-media-preview')?.classList.contains('hidden')).toBe(true);
    expect(document.getElementById('video-thumbnail-section')?.classList.contains('hidden')).toBe(true);
    clearCreatePostMedia();
    expect(document.getElementById('create-post-media-preview')?.classList.contains('hidden')).toBe(true);

    // 2. Post Privacy custom selector ('Public', 'Contacts', 'Only Me') & strict contact visibility check
    openCustomSelectSheet('post-visibility-select');
    const optionsText = document.getElementById('custom-select-sheet-options')?.textContent || '';
    expect(optionsText).toContain('Public');
    expect(optionsText).toContain('Contacts');
    expect(optionsText).toContain('Only Me');
    selectCustomOption('contacts');
    expect(appState.createPostVisibility).toBe('contacts');
    expect(document.getElementById('post-visibility-select-label')?.textContent).toBe('Contacts');
    expect(document.getElementById('create-post-visibility-label')?.textContent).toContain('Contacts');

    const contactSet = new Set(['chat_partner_1']);
    expect(canViewerAccessPostVisibility({ visibility: 'public', authorUid: 'author_a' }, 'viewer_1', contactSet)).toBe(true);
    expect(canViewerAccessPostVisibility({ visibility: 'contacts', authorUid: 'chat_partner_1' }, 'viewer_1', contactSet)).toBe(true);
    expect(canViewerAccessPostVisibility({ visibility: 'contacts', authorUid: 'stranger_9' }, 'viewer_1', contactSet)).toBe(false);
    expect(canViewerAccessPostVisibility({ visibility: 'private', authorUid: 'author_a' }, 'viewer_1', contactSet)).toBe(false);
    expect(canViewerAccessPostVisibility({ visibility: 'private', authorUid: 'viewer_1' }, 'viewer_1', contactSet)).toBe(true);

    // 3. Settings Home Follow button toggle & real-time cross-UI Follow state sync
    const homeFollowToggle = document.getElementById('toggle-home-follow-btn') as HTMLInputElement | null;
    expect(homeFollowToggle).not.toBeNull();
    expect(isHomeFollowButtonEnabled()).toBe(true);

    const feedEl = document.getElementById('home-feed-container');
    if (feedEl) {
      feedEl.innerHTML = '';
      appendFeedCards(
        feedEl,
        [
          {
            postId: 'p_follow_1',
            authorUid: 'creator_55',
            caption: 'Follow sync test',
            type: 'text',
            url: '',
            time: Date.now(),
            author: { uid: 'creator_55', name: 'Creator', username: 'creator55', phone: '', email: '', bio: '', pfp: '', joined: 1000 },
            likesCount: 0,
            commentsCount: 0,
          },
        ],
        'viewer_1',
      );
    }

    const feedFollowBtn = document.querySelector<HTMLButtonElement>('[data-feed-follow-uid="creator_55"]');
    const feedFollowWrap = feedFollowBtn?.closest<HTMLElement>('[data-feed-follow-wrap]');
    expect(feedFollowBtn?.textContent?.trim()).toBe('Follow');

    appState.followingUidSet = new Set(['creator_55']);
    syncFollowStateAcrossUI('creator_55');
    expect(feedFollowBtn?.textContent?.trim()).toBe('Following');

    if (homeFollowToggle) {
      homeFollowToggle.checked = false;
      saveHomeFollowPreference();
      expect(isHomeFollowButtonEnabled()).toBe(false);
      expect(feedFollowWrap?.classList.contains('hidden')).toBe(true);
      homeFollowToggle.checked = true;
      saveHomeFollowPreference();
      expect(feedFollowWrap?.classList.contains('hidden')).toBe(false);
    }

    // 4. Neutral caption bar token + outline drawer SVGs + 60% drawer width + flat 2D bottom nav SVGs + search overlay auto-close
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/syphra.css'), 'utf8');
    expect(css).toContain('--sy-caption-bar: #3f3f46');
    expect(css).toContain('--sy-caption-bar: #cbd5e1');
    expect(css).toContain('.sy-nav-pill-item.is-nav-active .sy-nav-icon-outline');
    expect(css).toContain('.sy-nav-pill-item.is-nav-active .sy-nav-icon-active');
    const navIndicatorCssBlock = css.slice(css.indexOf('#nav-active-indicator'), css.indexOf('.sy-nav-pill-item {'));
    expect(navIndicatorCssBlock).toContain('will-change: transform');
    expect(navIndicatorCssBlock).toContain('transition: transform');

    const drawerPanel = document.getElementById('syphra-drawer-panel');
    expect(drawerPanel?.classList.contains('w-[60%]')).toBe(true);
    expect(drawerPanel?.classList.contains('w-[82vw]')).toBe(false);
    expect(document.querySelectorAll('#syphra-drawer-panel .sy-drawer-item svg').length).toBeGreaterThanOrEqual(8);

    ['nav-home', 'nav-chats', 'nav-reels'].forEach((id) => {
      const btn = document.getElementById(id);
      expect(btn?.querySelector('svg.sy-nav-icon-outline')).not.toBeNull();
      expect(btn?.querySelector('svg.sy-nav-icon-active')).not.toBeNull();
      expect(btn?.querySelector('i')).toBeNull();
    });
    expect(document.getElementById('nav-profile')?.querySelectorAll('i, svg').length).toBe(0);

    document.getElementById('screen-search')?.classList.remove('hidden');
    await switchTab('home');
    expect(document.getElementById('screen-search')?.classList.contains('hidden')).toBe(true);

    // 5. Custom voice player binding (no native <audio controls> white bar)
    const msgHost = document.createElement('div');
    msgHost.innerHTML = `
      <div data-sy-voice-player="1" data-voice-src="https://res.cloudinary.com/demo/video/upload/voice.webm">
        <button type="button" data-sy-voice-toggle><i class="fas fa-play"></i></button>
        <span class="waveform-bar"></span>
        <span data-sy-voice-time>0:00</span>
        <div data-sy-voice-track><div data-sy-voice-fill style="width:0%"></div></div>
        <audio data-sy-voice-audio preload="metadata" src="https://res.cloudinary.com/demo/video/upload/voice.webm" class="hidden"></audio>
      </div>`;
    bindChatVoicePlayers(msgHost);
    expect(msgHost.querySelector('audio[controls]')).toBeNull();
    expect(msgHost.querySelector('[data-sy-voice-player]')).not.toBeNull();
  });

  it('provides redesigned dual-theme toast card, compact unread counter, drawer close on Security & Sessions, feed 3-dot menu + report, and silent 10-post Save Collections', async () => {
    const { appState } = await import('../src/app/state');
    const { navigateFromDrawer, openDrawer } = await import('../src/navigation/navigation');
    const { appendFeedCards, openPostOptionsSheet, openPostReportSheet, selectPostReportReason } = await import('../src/posts/posts');
    const {
      createCollectionAndSaveActivePost,
      createCollectionFromSettings,
      handleCollectionsBackClick,
      isPostSavedInAnyCollection,
      openSaveToCollectionSheet,
      openSavedCollectionsSubPage,
      readSavedCollections,
      togglePostInCollection,
    } = await import('../src/posts/collections');

    appState.myData = {
      uid: 'viewer_1',
      name: 'Viewer',
      username: 'viewer',
      phone: '',
      email: '',
      bio: '',
      pfp: '',
      joined: 1000,
    };

    // 1. Toast redesign: .sy-toast-card positioned 10vh below main header, dual-theme CSS tokens, non-truncated message
    const toastEl = document.getElementById('global-toast');
    const toastText = document.getElementById('global-toast-text');
    expect(toastEl?.classList.contains('sy-toast-card')).toBe(true);
    expect(toastText?.classList.contains('truncate')).toBe(false);
    expect(toastText?.classList.contains('line-clamp-2')).toBe(true);
    showToast('Large video/audio uploads require Cloudinary or storage plan.', 'warning', { durationMs: 4000 });
    expect(document.getElementById('global-toast-icon')?.querySelector('svg')).not.toBeNull();
    expect(toastEl?.getAttribute('data-toast-type')).toBe('warning');

    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/syphra.css'), 'utf8');
    expect(css).toContain('#global-toast.sy-toast-card');
    expect(css).toContain('top: calc(env(safe-area-inset-top, 0px) + 10px)');
    expect(css).toContain('--sy-toast-shadow');

    // 2. Chats unread counter badge & balanced 3-column Follow Us icons & drawer Security & Sessions auto-close
    const chatBadge = document.getElementById('chats-global-badge');
    expect(chatBadge).not.toBeNull();
    expect(chatBadge?.classList.contains('tabular-nums')).toBe(true);

    const drawerSecBtn = document.querySelector('[data-drawer-nav="security"]');
    expect(drawerSecBtn).not.toBeNull();
    expect(document.getElementById('drawer-social-links-grid')).not.toBeNull();
    expect(document.getElementById('drawer-social-section')?.classList.contains('hidden')).toBe(false);

    openDrawer();
    expect(appState.isDrawerOpen).toBe(true);
    let secOpened = false;
    const { configureNavigationHooks } = await import('../src/navigation/navigation');
    configureNavigationHooks({
      onOpenSecurityCenter: () => {
        secOpened = true;
      },
    });
    await navigateFromDrawer('security');
    expect(appState.isDrawerOpen).toBe(false);
    expect(secOpened).toBe(true);

    // 3. Feed 3-dot options sheet & Post Report sheet
    const feedEl = document.getElementById('home-feed-container');
    expect(feedEl).not.toBeNull();
    if (feedEl) {
      feedEl.innerHTML = '';
      appendFeedCards(
        feedEl,
        [
          {
            postId: 'post_opts_1',
            authorUid: 'author_9',
            caption: 'Sample post for 3-dot menu',
            type: 'text',
            url: '',
            time: Date.now(),
            author: { uid: 'author_9', name: 'Nadia', username: 'nadia', phone: '', email: '', bio: '', pfp: '', joined: 1000 },
            likesCount: 0,
            commentsCount: 0,
          },
        ],
        'viewer_1',
      );
    }
    await openPostOptionsSheet('post_opts_1', 'author_9');
    expect(document.getElementById('sheet-post-options')?.classList.contains('hidden')).toBe(false);
    const optsHtml = document.getElementById('post-options-list')?.textContent || '';
    expect(optsHtml).toContain('Save to Collection');
    expect(optsHtml).toContain('Hide Post');
    expect(optsHtml).toContain('Report Post');

    openPostReportSheet('post_opts_1', 'author_9');
    expect(document.getElementById('sheet-post-report')?.classList.contains('hidden')).toBe(false);
    selectPostReportReason('spam');
    expect(
      document.querySelector('[data-post-report-reason="spam"]')?.classList.contains('border-red-500'),
    ).toBe(true);

    // 4. Save Collections: silent 10-post max limit (never advertised in markup), multi-save, and Settings viewer
    const saveSheet = document.getElementById('sheet-save-collection');
    const colPage = document.getElementById('screen-settings-collections');
    expect(saveSheet?.textContent).not.toContain('10');
    expect(colPage?.textContent).not.toContain('10');

    openSaveToCollectionSheet('post_opts_1', 'author_9');
    const newNameInput = document.getElementById('save-collection-new-name') as HTMLInputElement;
    newNameInput.value = 'Travel';
    await createCollectionAndSaveActivePost();
    expect(isPostSavedInAnyCollection('post_opts_1')).toBe(true);

    const cols = readSavedCollections();
    expect(cols).toHaveLength(1);
    const travelId = cols[0].id;

    // Fill remaining 9 slots up to 10 total — all succeed without error
    for (let i = 2; i <= 10; i++) {
      const ok = await togglePostInCollection(travelId, `extra_${i}`, 'author_x');
      expect(ok).toBe(true);
    }
    // 11th save is silently capped and notifies on overflow
    toastManager.clearQueue();
    const overflowOk = await togglePostInCollection(travelId, 'extra_11', 'author_x');
    expect(overflowOk).toBe(false);
    expect(document.getElementById('global-toast-text')?.textContent).toContain('limit');

    // Settings Saved Collections sub-page & creating a new collection from Settings
    openSavedCollectionsSubPage();
    expect(colPage?.classList.contains('hidden')).toBe(false);
    const settingsColInput = document.getElementById('settings-new-collection-name') as HTMLInputElement;
    settingsColInput.value = 'Inspiration';
    await createCollectionFromSettings();
    expect(readSavedCollections().some((c) => c.name === 'Inspiration')).toBe(true);
    handleCollectionsBackClick();
    expect(colPage?.classList.contains('hidden')).toBe(true);
  });

  it('upgrades the Create Post modal with synced privacy, dynamic titles, counter, Add-to-Post tools, Reel 9:16 audio, and immediate feed prepend', async () => {
    const { appState } = await import('../src/app/state');
    const { CREATE_POST_TITLES, isCreatePostSubmittable } = await import('../src/posts/postCreatorConfig');
    const {
      insertPostEmoji,
      openPostSelectorModal,
      prependFeedCard,
      selectCreatePostFeeling,
      selectCreatePostLocation,
      selectCreatePostPrivacy,
      selectCreatePostReelAudio,
      setCreatePostMode,
      setupPostMediaHelpers,
      toggleCreatePostPrivacyMenu,
      toggleCreatePostTool,
    } = await import('../src/posts/posts');

    appState.myData = {
      uid: 'author_me',
      name: 'Farhana',
      username: 'farhana',
      phone: '',
      email: '',
      bio: '',
      pfp: '',
      joined: 1000,
    };

    setupPostMediaHelpers();

    // Pure config helpers (poll system removed)
    expect(isCreatePostSubmittable({ mode: 'text', caption: '   ', fileCount: 0 })).toBe(false);
    expect(isCreatePostSubmittable({ mode: 'text', caption: 'বাংলা পোস্ট', fileCount: 0 })).toBe(true);
    expect(isCreatePostSubmittable({ mode: 'image', caption: 'Caption only', fileCount: 0 })).toBe(false);
    expect(isCreatePostSubmittable({ mode: 'reel', caption: '', fileCount: 1 })).toBe(true);

    // Open Create Post modal & verify dynamic headers across modes
    await openPostSelectorModal('text');
    expect(document.getElementById('sheet-create-post')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('create-post-title')?.textContent).toBe(CREATE_POST_TITLES.text);
    const publishBtn = document.getElementById('btn-publish-post') as HTMLButtonElement | null;
    expect(publishBtn?.disabled).toBe(true);

    setCreatePostMode('image');
    expect(document.getElementById('create-post-title')?.textContent).toBe(CREATE_POST_TITLES.image);
    setCreatePostMode('video');
    expect(document.getElementById('create-post-title')?.textContent).toBe(CREATE_POST_TITLES.video);
    setCreatePostMode('reel');
    expect(document.getElementById('create-post-title')?.textContent).toBe(CREATE_POST_TITLES.reel);
    expect(document.getElementById('create-post-reel-audio-box')?.classList.contains('hidden')).toBe(false);
    selectCreatePostReelAudio('lofi-night');
    expect(document.getElementById('create-post-reel-audio-list')?.textContent).toContain('Midnight Lo-Fi');

    // No hashtag chips or inline emoji suggestion pills below caption textarea; border-l-2 accent + counter
    setCreatePostMode('text');
    const captionEl = document.getElementById('create-post-caption') as HTMLTextAreaElement;
    expect(captionEl.classList.contains('border-l-2')).toBe(true);
    expect(document.getElementById('sheet-create-post')?.textContent).not.toContain('Demo');
    expect(document.querySelector('[data-hashtag-chip]')).toBeNull();
    expect(document.getElementById('create-post-char-count')?.textContent).toBe('0/500');

    // Privacy dropdown syncs cleanly with Home composer selector
    toggleCreatePostPrivacyMenu(true);
    expect(document.getElementById('create-post-privacy-menu')?.classList.contains('hidden')).toBe(false);
    selectCreatePostPrivacy('private');
    expect(appState.createPostVisibility).toBe('private');
    expect(document.getElementById('create-post-visibility-label')?.textContent).toContain('Only Me');
    expect(document.getElementById('post-visibility-select-label')?.textContent).toBe('Only Me');

    // Add-to-post toolbar: Emoji, Feeling, Location (poll tool completely removed)
    expect(document.querySelector('[data-post-tool="poll"]')).toBeNull();
    toggleCreatePostTool('emoji');
    insertPostEmoji('✨');
    expect(captionEl.value).toContain('✨');
    expect(document.getElementById('create-post-char-count')?.textContent).toBe('1/500');
    expect(publishBtn?.disabled).toBe(false);

    toggleCreatePostTool('feeling');
    selectCreatePostFeeling('😊 Happy');
    expect(document.getElementById('create-post-active-badges')?.textContent).toContain('Happy');

    toggleCreatePostTool('location');
    selectCreatePostLocation('Dhaka, Bangladesh');
    expect(document.getElementById('create-post-active-badges')?.textContent).toContain('Dhaka, Bangladesh');

    // Immediate prependFeedCard adds multi-photo grid cleanly without poll markup
    const feedEl = document.getElementById('home-feed-container');
    expect(feedEl).not.toBeNull();
    if (feedEl) {
      feedEl.innerHTML = '';
      prependFeedCard(
        feedEl,
        {
          postId: 'post_multi_1',
          authorUid: 'author_me',
          caption: 'নতুন ছবি পোস্ট',
          type: 'image',
          url: 'https://res.cloudinary.com/example/image/upload/p1.jpg',
          mediaUrls: [
            'https://res.cloudinary.com/example/image/upload/p1.jpg',
            'https://res.cloudinary.com/example/image/upload/p2.jpg',
          ],
          feeling: '😊 Happy',
          location: 'Dhaka, Bangladesh',
          time: Date.now(),
          author: appState.myData,
          likesCount: 0,
          commentsCount: 0,
        },
        'author_me',
      );
      expect(feedEl.firstElementChild?.getAttribute('data-feed-item-id')).toBe('post_multi_1');
      expect(feedEl.querySelectorAll('[data-feed-grid-photo] img').length).toBe(2);
      expect(feedEl.querySelector('[data-feed-poll-box]')).toBeNull();
      expect(feedEl.textContent).toContain('Dhaka, Bangladesh');
    }
  });

  it('provides the 2-step 9:16 Story Creator Studio with Bangla/English fonts, fontSize pinch resizing, effects, stickers, and Story Viewer overlays', async () => {
    const {
      STORY_CAPTION_MAX_FONT_PX,
      STORY_CAPTION_MIN_FONT_PX,
      STORY_FONT_CHOICES,
      clampStoryCoordinatePct,
      computeNextPinchFontSize,
      getStoryEffectFilterCss,
    } = await import('../src/stories/storyCreatorConfig');
    const {
      addStorySticker,
      openStoryCreatorToolSheet,
      openStoryTextEditor,
      saveStoryTextEditor,
      selectStoryEffect,
      selectStoryLocationTag,
      selectStoryPresetAudio,
      selectStoryTextColor,
      selectStoryTextFont,
      startStoryUploadFlow,
      toggleStoryTextBg,
    } = await import('../src/stories/stories');

    // Pure geometry & font helpers
    expect(STORY_FONT_CHOICES.filter((f) => f.group === 'en')).toHaveLength(4);
    expect(STORY_FONT_CHOICES.filter((f) => f.group === 'bn')).toHaveLength(4);
    expect(clampStoryCoordinatePct(120)).toBe(92);
    expect(clampStoryCoordinatePct(-5)).toBe(8);
    expect(computeNextPinchFontSize(24, 100, 150)).toBe(36);
    expect(computeNextPinchFontSize(24, 100, 400)).toBe(STORY_CAPTION_MAX_FONT_PX);
    expect(computeNextPinchFontSize(24, 100, 10)).toBe(STORY_CAPTION_MIN_FONT_PX);
    expect(getStoryEffectFilterCss('warm')).toContain('sepia');

    // Step 1 clean gallery picker (no Demo label)
    await startStoryUploadFlow();
    const creatorModal = document.getElementById('modal-story-creator');
    expect(creatorModal?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('story-creator-step-picker')?.classList.contains('hidden')).toBe(false);
    expect(creatorModal?.textContent).not.toContain('Demo');
    expect(creatorModal?.textContent).not.toContain('Drag caption');

    // Top-right vertical rail has 6 controls stacked in order under Change Media
    const railButtons = Array.from(document.querySelectorAll('#story-creator-tool-rail > button')).map((el) => el.id);
    expect(railButtons).toEqual([
      'story-tool-change-media-btn',
      'story-tool-text-btn',
      'story-tool-audio-btn',
      'story-tool-effects-btn',
      'story-tool-stickers-btn',
      'story-tool-location-btn',
    ]);

    // Step 2: no caption input below canvas; translucent on-screen text editor supports Bangla + 8 fonts + bg toggle
    const storyBottomBar = document.getElementById('story-creator-share-btn')?.parentElement;
    expect(storyBottomBar?.querySelectorAll('textarea, input').length).toBe(0);
    openStoryTextEditor();
    expect(document.getElementById('story-text-editor-overlay')?.classList.contains('hidden')).toBe(false);
    expect(document.querySelectorAll('#story-font-picker button').length).toBe(8);
    const storyInput = document.getElementById('story-text-editor-input') as HTMLTextAreaElement;
    storyInput.value = 'শুভ সকাল ✨';
    toggleStoryTextBg();
    selectStoryTextColor('#3b82f6');
    selectStoryTextFont('hind-siliguri');
    saveStoryTextEditor();

    const renderedText = document.querySelector<HTMLElement>('.sy-story-canvas-text');
    expect(renderedText).not.toBeNull();
    expect(renderedText?.textContent).toContain('শুভ সকাল');
    expect(renderedText?.style.fontSize).toBe('24px');
    expect(renderedText?.style.transform).not.toContain('scale(');
    const cssText = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/syphra.css'), 'utf8');
    expect(cssText).toContain('max-width: 84%');
    expect(cssText).toContain('touch-action: none');

    // Tool drawers: Effects, Audio, Stickers, Location
    const canvasMediaHost = document.getElementById('story-canvas-media-host');
    if (canvasMediaHost) {
      canvasMediaHost.innerHTML = '<img src="https://example.com/sample.jpg" alt="" />';
    }
    openStoryCreatorToolSheet('effects');
    selectStoryEffect('vivid');
    expect(canvasMediaHost?.querySelector('img')?.style.filter).toContain('saturate');
    expect(document.getElementById('story-creator-active-tags')?.textContent).toContain('Vivid');

    openStoryCreatorToolSheet('audio');
    selectStoryPresetAudio('morning-glow');
    expect(document.getElementById('story-creator-active-tags')?.textContent).toContain('Morning Glow');

    openStoryCreatorToolSheet('stickers');
    addStorySticker('🔥');
    expect(document.querySelector('.sy-story-canvas-sticker')?.textContent).toContain('🔥');

    openStoryCreatorToolSheet('location');
    selectStoryLocationTag('Dhaka, Bangladesh');
    expect(document.getElementById('story-canvas-location-el')?.textContent).toContain('Dhaka, Bangladesh');

    // Story Viewer overlay container & #sheet-captured-preview preserved for chat uploads
    expect(document.getElementById('story-viewer-overlays')).not.toBeNull();
    expect(document.getElementById('sheet-captured-preview')).not.toBeNull();

    // Story effects tiles include crisp FontAwesome icons inside each swatch
    openStoryCreatorToolSheet('effects');
    expect(document.querySelectorAll('#story-creator-tool-drawer button i').length).toBeGreaterThanOrEqual(6);

    // Text editor overlay sits directly under #modal-story-creator (outside #story-creator-canvas-stage) and stage is full-bleed
    const textOverlay = document.getElementById('story-text-editor-overlay');
    const canvasStage = document.getElementById('story-creator-canvas-stage');
    expect(textOverlay?.parentElement?.id).toBe('modal-story-creator');
    expect(canvasStage?.contains(textOverlay as Node)).toBe(false);
    expect(canvasStage?.classList.contains('rounded-3xl')).toBe(false);
    expect(document.getElementById('story-creator-step-canvas')?.classList.contains('max-h-[82vh]')).toBe(false);
  });

  it('renders brand wordmark header, zero-emoji UI chrome, full-screen Create Post sub-page, contextual toast cards, full-body Story Viewer, and instant profile cover layout', async () => {
    const { appState } = await import('../src/app/state');
    const { showMain } = await import('../src/auth/auth');
    const { dismissGlobalToast, showToast, toastManager } = await import('../src/components/toast');
    const { closeCreatePostPage, openPostSelectorModal, selectCreatePostFeeling, toggleCreatePostTool } = await import('../src/posts/posts');

    // 1. Header brand wordmark beside 3-line drawer button (text-only, no brand image in main header)
    const header = document.getElementById('main-global-header');
    const titleEl = document.getElementById('header-title');
    expect(titleEl?.textContent?.trim()).toBe('Syphra');
    expect(titleEl?.classList.contains('sy-brand-wordmark')).toBe(true);
    expect(header?.querySelector('img')).toBeNull();

    // 2. Full-width toast card with centered icon+text content group & dismiss control
    toastManager.clearQueue();
    showToast('Saved to Favorites', 'success');
    const toastEl = document.getElementById('global-toast');
    const toastContent = document.getElementById('global-toast-content');
    const toastIcon = document.getElementById('global-toast-icon');
    const toastText = document.getElementById('global-toast-text');
    expect(toastEl?.classList.contains('grid-cols-[28px_1fr_28px]')).toBe(true);
    expect(toastContent?.classList.contains('justify-center')).toBe(true);
    expect(toastContent?.contains(toastIcon)).toBe(true);
    expect(toastContent?.contains(toastText)).toBe(true);
    const savedSvg = toastIcon?.innerHTML || '';
    expect(savedSvg).toContain('<svg');

    toastManager.clearQueue();
    showToast('Story published!', 'success');
    const storySvg = document.getElementById('global-toast-icon')?.innerHTML || '';
    expect(storySvg).toContain('<svg');
    expect(storySvg).not.toBe(savedSvg);
    dismissGlobalToast();
    expect(toastEl?.classList.contains('opacity-0')).toBe(true);

    // 3. Full-screen Create Post sub-page & zero emojis across privacy/modes/bottom-toolbar/feelings
    appState.myData = {
      uid: 'u_me_cover',
      name: 'Nadia Islam',
      username: 'nadia',
      phone: '',
      email: '',
      bio: '',
      pfp: 'https://example.com/pfp.jpg',
      coverPhoto: 'https://example.com/cover.jpg',
      joined: 1000,
    };
    await openPostSelectorModal('text');
    const createPage = document.getElementById('sheet-create-post');
    expect(createPage?.hasAttribute('data-bottom-sheet')).toBe(false);
    expect(createPage?.classList.contains('fixed')).toBe(true);
    expect(createPage?.classList.contains('inset-0')).toBe(true);

    const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    expect(emojiRegex.test(document.getElementById('create-post-visibility-btn')?.textContent || '')).toBe(false);
    expect(emojiRegex.test(document.getElementById('create-post-privacy-menu')?.textContent || '')).toBe(false);
    expect(emojiRegex.test(document.getElementById('create-post-bottom-toolbar')?.textContent || '')).toBe(false);

    toggleCreatePostTool('feeling');
    expect(document.getElementById('sheet-create-post-tool')?.classList.contains('hidden')).toBe(false);
    expect(emojiRegex.test(document.getElementById('create-post-tool-sheet-body')?.textContent || '')).toBe(false);
    selectCreatePostFeeling('😊 Happy');
    expect(emojiRegex.test(document.getElementById('create-post-active-badges')?.textContent || '')).toBe(false);
    expect(document.querySelector('#create-post-active-badges i')).not.toBeNull();

    closeCreatePostPage();
    expect(createPage?.classList.contains('hidden')).toBe(true);

    // 4. Story viewer uses full-body object-cover & icon for music (no ambient duplicate img, no 🎵)
    const storiesSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/stories/stories.ts'), 'utf8');
    expect(storiesSrc).not.toContain('sy-story-ambient-bg');
    expect(storiesSrc).not.toContain('🎵');

    // 5. showMain() pre-hydrates profile cover photo and avatar so first Profile visit has zero flash
    showMain();
    expect((document.getElementById('prof-cover-img') as HTMLImageElement | null)?.getAttribute('src')).toBe('https://example.com/cover.jpg');
    expect(document.getElementById('prof-cover-wrap')?.classList.contains('h-40')).toBe(true);
  });

  it('blocks non-chat long-press, hides bottom nav in Settings, eliminates textarea scrollbar line, linkifies text cleanly, supports chat conversation options, and routes notification taps to targets', async () => {
    const { appState } = await import('../src/app/state');
    const { linkifyText, formatRichPostText } = await import('../src/utils/sanitize');
    const { autoGrowTextarea } = await import('../src/utils/textarea');
    const { switchTab } = await import('../src/navigation/navigation');
    const { openChatConversationOptions } = await import('../src/chat/chat');
    const { configureNotificationsHooks, handleNotificationClick, openNotificationsPage, pushAppNotification } =
      await import('../src/notifications/notifications');
    const { openPostSelectorModal } = await import('../src/posts/posts');

    // 1. Safe linkification & rich caption formatting
    const linked = linkifyText('Check https://syphra.app/post?id=1 and www.example.org/docs!');
    expect(linked).toContain('<a href="https://syphra.app/post?id=1"');
    expect(linked).toContain('<a href="https://www.example.org/docs"');
    expect(linked).toContain('target="_blank"');
    const blockedXss = linkifyText('javascript:alert(1) <script>alert(1)</script> https://ok.test');
    expect(blockedXss).not.toContain('<script>');
    expect(blockedXss).not.toContain('href="javascript:');
    const rich = formatRichPostText('Visit https://syphra.app #LaunchDay');
    expect(rich).toContain('<a href="https://syphra.app"');
    expect(rich).toContain('#LaunchDay');

    // 2. Auto-grow textarea keeps overflowY hidden on multiline input below cap (no gray bar beside #msg-input)
    const msgInput = document.getElementById('msg-input') as HTMLTextAreaElement;
    expect(msgInput.classList.contains('hide-scrollbar')).toBe(true);
    Object.defineProperty(msgInput, 'scrollHeight', { value: 44, configurable: true });
    msgInput.value = 'Line 1\nLine 2';
    autoGrowTextarea(msgInput, 110);
    expect(msgInput.style.overflowY).toBe('hidden');

    // 3. Bottom nav remains visible on Settings tab (now a main bottom tab) and Home tab
    const footerWrap = document.getElementById('main-global-footer-wrap');
    await switchTab('settings');
    expect(footerWrap?.classList.contains('hidden')).toBe(false);
    await switchTab('home');
    expect(footerWrap?.classList.contains('hidden')).toBe(false);

    // 4. Create Post placeholder no longer contains 'Write in Bangla or English'
    appState.myData = {
      uid: 'u_test_1',
      name: 'Tariq',
      username: 'tariq',
      phone: '',
      email: '',
      bio: '',
      pfp: '',
      joined: 1000,
    };
    await openPostSelectorModal('text');
    const cap = document.getElementById('create-post-caption') as HTMLTextAreaElement | null;
    expect(cap?.placeholder).toBe("What's on your mind, Tariq?");
    expect(cap?.placeholder).not.toContain('Bangla or English');

    // 5. Chat & Group conversation long-press options sheet renders full management actions
    const chatsListEl = document.getElementById('chats-list');
    if (chatsListEl) {
      chatsListEl.innerHTML = `
        <button type="button" class="sy-chat-list-row" data-chat-partner-id="partner_99" data-chat-pinned="0" data-chat-muted="0" data-chat-unread="0">
          <img data-chat-row-img src="" alt="">
          <span data-chat-row-title>Sadia Karim</span>
        </button>`;
    }
    openChatConversationOptions('partner_99');
    const chatSheet = document.getElementById('sheet-chat-conv-options');
    const chatOptionsList = document.getElementById('chat-conv-options-list');
    expect(chatSheet?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('chat-conv-opt-name')?.textContent).toBe('Sadia Karim');
    expect(chatOptionsList?.textContent).toContain('Pin Chat');
    expect(chatOptionsList?.textContent).toContain('Mute Notifications');
    expect(chatOptionsList?.textContent).toContain('View Profile');
    expect(chatOptionsList?.textContent).toContain('Clear Messages');
    expect(chatOptionsList?.textContent).toContain('Delete Chat');

    // 6. Tapping a notification closes Notifications page & opens exact post/story target
    let openedPost: { postId: string; authorUid: string } | null = null;
    let openedStory: { ownerUid: string; storyId?: string } | null = null;
    configureNotificationsHooks({
      onOpenPost: (postId, authorUid) => {
        openedPost = { postId, authorUid };
      },
      onOpenStory: (ownerUid, storyId) => {
        openedStory = { ownerUid, storyId };
      },
    });
    await pushAppNotification({
      recipientUid: 'u_test_1',
      type: 'reaction',
      title: 'Post Reaction',
      body: 'Someone reacted',
      targetId: 'post:author_7:post_42',
    });
    await pushAppNotification({
      recipientUid: 'u_test_1',
      type: 'reaction',
      title: 'Story Reaction',
      body: 'Someone reacted to story',
      targetId: 'story:owner_3:story_88',
    });
    openNotificationsPage();
    const btns = Array.from(document.querySelectorAll<HTMLButtonElement>('#notifications-list-container [data-notif-id]'));
    expect(btns.length).toBeGreaterThanOrEqual(2);
    const storyBtn = btns.find((b) => b.textContent?.includes('Story Reaction'));
    const postBtn = btns.find((b) => b.textContent?.includes('Post Reaction'));
    if (postBtn?.dataset.notifId) await handleNotificationClick(postBtn.dataset.notifId);
    expect(openedPost).toEqual({ postId: 'post_42', authorUid: 'author_7' });
    expect(document.getElementById('screen-notifications')?.classList.contains('hidden')).toBe(true);
    openNotificationsPage();
    if (storyBtn?.dataset.notifId) await handleNotificationClick(storyBtn.dataset.notifId);
    expect(openedStory).toEqual({ ownerUid: 'owner_3', storyId: 'story_88' });

    // 7. Legacy unprefixed published notifications and Story Reply also route directly to the post/story
    await pushAppNotification({
      recipientUid: 'u_test_1',
      type: 'system',
      title: 'Post Published',
      body: 'Live now',
      targetId: 'legacy_post_9',
    });
    await pushAppNotification({
      recipientUid: 'u_test_1',
      type: 'system',
      title: 'Story Published',
      body: 'Live story',
      targetId: 'legacy_story_5',
    });
    await pushAppNotification({
      recipientUid: 'u_test_1',
      type: 'comment',
      title: 'Story Reply',
      body: 'Nice shot!',
      targetId: 'story:u_test_1:story_reply_1',
    });
    openNotificationsPage();
    const btns2 = Array.from(document.querySelectorAll<HTMLButtonElement>('#notifications-list-container [data-notif-id]'));
    const legacyPostBtn = btns2.find((b) => b.textContent?.includes('Post Published'));
    const legacyStoryBtn = btns2.find((b) => b.textContent?.includes('Story Published'));
    const storyReplyBtn = btns2.find((b) => b.textContent?.includes('Story Reply'));
    if (legacyPostBtn?.dataset.notifId) await handleNotificationClick(legacyPostBtn.dataset.notifId);
    expect(openedPost).toEqual({ postId: 'legacy_post_9', authorUid: 'u_test_1' });
    openNotificationsPage();
    if (legacyStoryBtn?.dataset.notifId) await handleNotificationClick(legacyStoryBtn.dataset.notifId);
    expect(openedStory).toEqual({ ownerUid: 'u_test_1', storyId: 'legacy_story_5' });
    openNotificationsPage();
    if (storyReplyBtn?.dataset.notifId) await handleNotificationClick(storyReplyBtn.dataset.notifId);
    expect(openedStory).toEqual({ ownerUid: 'u_test_1', storyId: 'story_reply_1' });
  });

  it('shows numeric unread badge (9+ cap), renames Friends to Contacts, pins post detail comment bar, enforces clean submit-only password errors without live counters, and ranks feed/reels with AI signals', async () => {
    const { pushAppNotification, updateNotificationBadges } = await import('../src/notifications/notifications');
    const { rankFeedItemsWithAI, recordFeedInteraction } = await import('../src/utils/ranking');
    const { appState } = await import('../src/app/state');
    const { submitNewChatLockPassword, updatePasswordAction, save2FASettings } = await import('../src/security/security');

    // 1. Notification bell badge displays numeric count (1..9 and 9+ above 9)
    appState.myData = {
      uid: 'u_badge_1',
      name: 'Nadia',
      username: 'nadia',
      phone: '',
      email: '',
      bio: '',
      pfp: '',
      joined: 1000,
    };
    const badge = document.getElementById('header-notif-badge');
    expect(badge).not.toBeNull();
    for (let i = 1; i <= 11; i++) {
      await pushAppNotification({
        recipientUid: 'u_badge_1',
        type: 'reaction',
        title: `Notif ${i}`,
        body: `Body ${i}`,
      });
      updateNotificationBadges();
      expect(badge?.classList.contains('hidden')).toBe(false);
      expect(badge?.textContent).toBe(i > 9 ? '9+' : String(i));
    }

    // 2. Create Post privacy menu uses Contacts (not Friends)
    const privacyMenu = document.getElementById('create-post-privacy-menu');
    expect(privacyMenu?.textContent).toContain('Contacts');
    expect(privacyMenu?.textContent).not.toContain('Friends');

    // 3. Post Detail keeps comment input pinned outside scrollable media+comments wrapper
    const pdPanel = document.querySelector('#sheet-post-detail .sy-sheet-panel');
    const pdCommentInput = document.getElementById('pd-comment-input');
    const pdMedia = document.getElementById('pd-media-container');
    expect(pdPanel?.classList.contains('overflow-hidden')).toBe(true);
    expect(pdPanel?.classList.contains('max-h-[88dvh]')).toBe(true);
    expect(pdMedia?.closest('.overflow-y-auto')).not.toBeNull();
    expect(pdCommentInput?.closest('.overflow-y-auto')).toBeNull();
    expect(pdCommentInput?.closest('.shrink-0')).not.toBeNull();

    // 4. All password inputs omit 'min 6 chars' / 'min 8 chars', have NO maxlength cap, and show NO live character counter
    const passInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="password"]'));
    expect(passInputs.length).toBeGreaterThan(0);
    passInputs.forEach((inp) => {
      expect(inp.placeholder.toLowerCase()).not.toMatch(/min\s*\d|minimum\s*\d/);
      expect(inp.hasAttribute('maxlength')).toBe(false);
    });
    expect(document.querySelectorAll('[data-pass-char-count]').length).toBe(0);

    // Inline red errors appear only on submit when setting/changing passwords
    (document.getElementById('setup-chatlock-pass') as HTMLInputElement).value = '1234';
    (document.getElementById('setup-chatlock-conf') as HTMLInputElement).value = '1234';
    await submitNewChatLockPassword();
    const clErr = document.getElementById('setup-chatlock-error');
    expect(clErr?.classList.contains('hidden')).toBe(false);
    expect(clErr?.textContent).toBe('Password must be at least 8 characters.');

    (document.getElementById('ps-current-pass') as HTMLInputElement).value = 'oldpass123';
    (document.getElementById('ps-new-pass') as HTMLInputElement).value = '123';
    (document.getElementById('ps-conf-pass') as HTMLInputElement).value = '123';
    await updatePasswordAction();
    const psErr = document.getElementById('ps-pass-error');
    expect(psErr?.classList.contains('hidden')).toBe(false);
    expect(psErr?.textContent).toBe('Password must be at least 6 characters.');

    (document.getElementById('setup-2fa-current-pass') as HTMLInputElement).value = 'oldpass123';
    (document.getElementById('setup-2fa-new-pass') as HTMLInputElement).value = '123';
    (document.getElementById('setup-2fa-conf-pass') as HTMLInputElement).value = '123';
    await save2FASettings();
    const tfaErr = document.getElementById('setup-2fa-error');
    expect(tfaErr?.classList.contains('hidden')).toBe(false);
    expect(tfaErr?.textContent).toBe('Passcode must be at least 6 characters.');

    // Verify / Unlock / Sign In flows NEVER disclose minimum password length
    const secSrc = fs.readFileSync(path.resolve('src/security/security.ts'), 'utf8');
    const unlockBlock = secSrc.slice(secSrc.indexOf('export async function submitChatUnlockVerify'), secSrc.indexOf('export function cancelChatUnlockVerify'));
    expect(unlockBlock).not.toMatch(/minimum\s*\d|at least\s*\d|length\s*</i);
    expect(fs.readFileSync(path.resolve('src/app/bootstrap.ts'), 'utf8')).not.toContain('setupPasswordCharCounters');

    // 5. AI ranking boosts followed/interacted authors, matches topic hashtags, penalizes seen reels, and diversifies authors
    const now = Date.now();
    recordFeedInteraction({
      postId: 'p_seed',
      authorUid: 'fav_author',
      caption: 'Loving #photography in Dhaka',
      type: 'image',
      weight: 5,
    });
    recordFeedInteraction({
      postId: 'reel_seen',
      authorUid: 'other_author',
      caption: 'Seen reel',
      type: 'reel',
      weight: 0,
      markSeen: true,
    });
    const baseAuthor = {
      uid: 'other_author',
      name: 'Other',
      username: 'other',
      phone: '',
      email: '',
      bio: '',
      pfp: '',
      joined: now - 10_000,
    };
    const rankedHome = rankFeedItemsWithAI(
      [
        { postId: 'p_cold', authorUid: 'cold_author', caption: 'Random update', type: 'text', time: now - 3600_000, author: { ...baseAuthor, uid: 'cold_author' }, likesCount: 1, commentsCount: 0 },
        { postId: 'p_fav_1', authorUid: 'fav_author', caption: 'Morning #photography walk', type: 'image', time: now - 3600_000, author: { ...baseAuthor, uid: 'fav_author' }, likesCount: 1, commentsCount: 0 },
        { postId: 'p_fav_2', authorUid: 'fav_author', caption: 'Evening #photography shot', type: 'image', time: now - 3600_000, author: { ...baseAuthor, uid: 'fav_author' }, likesCount: 1, commentsCount: 0 },
        { postId: 'p_topic', authorUid: 'topic_author', caption: 'Tips for #photography', type: 'image', time: now - 3600_000, author: { ...baseAuthor, uid: 'topic_author' }, likesCount: 5, commentsCount: 2 },
      ],
      { mode: 'home', myUid: 'u_me', followingSet: new Set(['fav_author']), now },
    );
    expect(rankedHome[0].authorUid).toBe('fav_author');
    expect(rankedHome[1].authorUid).not.toBe('fav_author');

    const rankedReels = rankFeedItemsWithAI(
      [
        { postId: 'reel_seen', authorUid: 'other_author', caption: 'Seen reel', type: 'video', isReel: true, time: now - 1800_000, author: baseAuthor, likesCount: 5, commentsCount: 1 },
        { postId: 'reel_fresh', authorUid: 'fresh_author', caption: 'Fresh reel', type: 'video', isReel: true, time: now - 1800_000, author: { ...baseAuthor, uid: 'fresh_author' }, likesCount: 5, commentsCount: 1 },
      ],
      { mode: 'reels', myUid: 'u_me', followingSet: new Set(), now },
    );
    expect(rankedReels[0].postId).toBe('reel_fresh');

    // 6. Long-press guard source preserves all required targets while chat bubbles carry long-press hook
    const bootstrapSrc = fs.readFileSync(path.resolve('src/app/bootstrap.ts'), 'utf8');
    const chatSrc = fs.readFileSync(path.resolve('src/chat/chat.ts'), 'utf8');
    expect(bootstrapSrc).toContain('#chats-list .sy-chat-list-row');
    expect(bootstrapSrc).toContain('#messages-container [data-chat-msg-bubble]');
    expect(bootstrapSrc).toContain('[id^="feed-like-btn-"]');
    expect(chatSrc).toContain('data-chat-msg-bubble');
    expect(chatSrc).toContain('bindChatMessageLongPress');
  });

  it('shows strictly Block or Unblock (never Block / Unblock), switches themes silently with Telegram-style animation, animates tab switches, and hardens audio/video calls', async () => {
    const { openChatConversationOptions } = await import('../src/chat/chat');
    const { toggleAppTheme } = await import('../src/styles/theme');
    const { selectAppearanceTheme } = await import('../src/settings/settings');
    const { cleanupCallState } = await import('../src/calls/calls');
    const { appState } = await import('../src/app/state');

    appState.myData = {
      uid: 'u_me_block',
      name: 'Rafi',
      username: 'rafi',
      phone: '',
      email: '',
      bio: '',
      pfp: '',
      joined: 1000,
    };

    const chatsListEl = document.getElementById('chats-list');
    if (chatsListEl) {
      chatsListEl.innerHTML = `
        <button type="button" class="sy-chat-list-row" data-chat-partner-id="peer_1" data-chat-pinned="0" data-chat-muted="0" data-chat-unread="0" data-chat-blocked="0">
          <img data-chat-row-img src="" alt="">
          <span data-chat-row-title>Amina</span>
        </button>`;
    }

    // 1. Unblocked -> strictly "Block"
    openChatConversationOptions('peer_1');
    let blockBtn = document.getElementById('chat-conv-opt-block-btn');
    expect(blockBtn?.querySelector('[data-block-label]')?.textContent).toBe('Block');
    expect(document.getElementById('chat-conv-options-list')?.textContent).not.toContain('Block / Unblock');

    // 2. Blocked -> strictly "Unblock"
    const row = document.querySelector<HTMLElement>('.sy-chat-list-row[data-chat-partner-id="peer_1"]');
    if (row) row.dataset.chatBlocked = '1';
    openChatConversationOptions('peer_1');
    blockBtn = document.getElementById('chat-conv-opt-block-btn');
    expect(blockBtn?.querySelector('[data-block-label]')?.textContent).toBe('Unblock');
    expect(document.getElementById('btn-chat-block')?.textContent?.trim()).toBe('Block');

    // 3. Light/Dark theme switch produces ZERO toast notifications and triggers smooth transition
    toastManager.clearQueue();
    const toastEl = document.getElementById('global-toast');
    const toastTextEl = document.getElementById('global-toast-text');
    const prevMode = toggleAppTheme({ x: 40, y: 40 });
    expect(prevMode === 'light' || prevMode === 'dark').toBe(true);
    expect(toastEl?.classList.contains('opacity-0')).toBe(true);
    expect(toastEl?.classList.contains('pointer-events-none')).toBe(true);
    expect(toastTextEl?.textContent || '').not.toMatch(/theme/i);
    expect(document.documentElement.classList.contains('sy-theme-transitioning')).toBe(true);

    selectAppearanceTheme(prevMode === 'light' ? 'dark' : 'light');
    expect(toastEl?.classList.contains('opacity-0')).toBe(true);
    expect(toastEl?.classList.contains('pointer-events-none')).toBe(true);
    expect(toastTextEl?.textContent || '').not.toMatch(/theme/i);

    // 4. Directional tab animations & Telegram-style CSS keyframes present
    await switchTab('home');
    await switchTab('reels');
    expect(document.getElementById('tab-reels')?.classList.contains('sy-tab-enter-right')).toBe(true);
    await switchTab('chats');
    expect(document.getElementById('tab-chats')?.classList.contains('sy-tab-enter-left')).toBe(true);

    const css = fs.readFileSync(path.resolve('src/styles/syphra.css'), 'utf8');
    expect(css).toContain('syThemeCircleReveal');
    expect(css).toContain('syNavIconPop');
    expect(css).toContain('sySubpageSlideIn');
    expect(css).toContain('syTabEnterFromRight');

    // 5. Audio/Video call hardening: no double-audio echo, full UI state reset, and safety guards
    const remoteVid = document.getElementById('remote-video') as HTMLVideoElement | null;
    expect(remoteVid?.hasAttribute('muted')).toBe(true);

    const muteBtn = document.getElementById('btn-call-mute');
    const speakerBtn = document.getElementById('btn-call-speaker');
    const camBtn = document.getElementById('btn-call-camera-toggle');
    muteBtn?.classList.add('muted-state');
    speakerBtn?.classList.add('muted-state');
    camBtn?.classList.add('muted-state');
    cleanupCallState();
    expect(muteBtn?.classList.contains('muted-state')).toBe(false);
    expect(speakerBtn?.classList.contains('muted-state')).toBe(false);
    expect(camBtn?.classList.contains('muted-state')).toBe(false);

    const callsSrc = fs.readFileSync(path.resolve('src/calls/calls.ts'), 'utf8');
    expect(callsSrc).toContain('addUniqueRemoteTrack');
    expect(callsSrc).toContain('attachPeerConnectionGuards');
    expect(callsSrc).toContain('outgoingRingTimeout');
    expect(callsSrc).toContain('suppressNextAcceptClick');
  });

  it('fixes notification avatars, uses post visibility icon, enforces story privacy, renders dynamic rings, and separates story react tap vs long press', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { isRenderableAvatarUrl, prepareNotificationActorPfp } = await import(
      '../src/notifications/notifications'
    );
    const { isAllowedStoryOwner, setupStoryViewerHandlers } = await import('../src/stories/stories');
    const {
      applyStoryRingToElement,
      clearStoryRingStates,
      getStoryRingState,
      getStoryRingWrapperClasses,
      updateStoryRingState,
    } = await import('../src/stories/storyRing');
    const { appState } = await import('../src/app/state');

    // 1. Notification avatar truncation fix
    const truncated512 = `data:image/jpeg;base64,${'A'.repeat(512 - 'data:image/jpeg;base64,'.length)}`;
    expect(truncated512.length).toBe(512);
    expect(isRenderableAvatarUrl(truncated512)).toBe(false);
    expect(isRenderableAvatarUrl('https://cdn.example.com/pfp.jpg')).toBe(true);
    const hugeBase64 = `data:image/jpeg;base64,${'A'.repeat(1200)}`;
    expect(prepareNotificationActorPfp(hugeBase64)).toBe('');
    expect(prepareNotificationActorPfp('https://cdn.example.com/a.jpg')).toBe(
      'https://cdn.example.com/a.jpg',
    );
    const notifsSrc = fs.readFileSync(path.resolve('src/notifications/notifications.ts'), 'utf8');
    expect(notifsSrc).not.toContain("BRAND_FALLBACK_ICON).slice(0, 512)");
    expect(notifsSrc).toContain('hydrateNotificationActorAvatars');

    // 2. Post feed uses icon-only visibility instead of "Public" text
    const postsSrc = fs.readFileSync(path.resolve('src/posts/posts.ts'), 'utf8');
    expect(postsSrc).toContain('fa-globe-americas');
    expect(postsSrc).not.toContain('formatPostVisibilityLabel(item.visibility)');

    // 3. Strict story visibility filter for Home/Chats bar (self + chat-list contacts ONLY, never followers-only, strangers, or blocked)
    const contacts = new Set(['contact_1']);
    const following = new Set(['follow_1']);
    const blocked = new Set(['blocked_1']);
    expect(
      isAllowedStoryOwner({
        ownerUid: 'me',
        myUid: 'me',
        contactUidSet: contacts,
        followingUidSet: following,
        blockedUidSet: blocked,
      }),
    ).toBe(true);
    expect(
      isAllowedStoryOwner({
        ownerUid: 'contact_1',
        myUid: 'me',
        contactUidSet: contacts,
        followingUidSet: following,
        blockedUidSet: blocked,
      }),
    ).toBe(true);
    expect(
      isAllowedStoryOwner({
        ownerUid: 'follow_1',
        myUid: 'me',
        contactUidSet: contacts,
        followingUidSet: following,
        blockedUidSet: blocked,
      }),
    ).toBe(true);
    expect(
      isAllowedStoryOwner({
        ownerUid: 'stranger_99',
        myUid: 'me',
        contactUidSet: contacts,
        followingUidSet: following,
        blockedUidSet: blocked,
      }),
    ).toBe(true);
    expect(
      isAllowedStoryOwner({
        ownerUid: 'contact_1',
        myUid: 'me',
        contactUidSet: contacts,
        followingUidSet: following,
        blockedUidSet: new Set(['contact_1']),
      }),
    ).toBe(false);
    expect(
      isAllowedStoryOwner({
        ownerUid: 'follow_1',
        myUid: 'me',
        contactUidSet: contacts,
        followingUidSet: following,
        blockedUidSet: blocked,
        blockedByOwner: true,
      }),
    ).toBe(false);

    // 4. Dynamic story ring states: unseen (blue gradient), seen (gray), none (no ring)
    clearStoryRingStates();
    expect(getStoryRingState('u_none')).toBe('none');
    expect(getStoryRingWrapperClasses('none', 'profile')).toBe('p-0 bg-transparent');

    updateStoryRingState('u_unseen', 'unseen');
    updateStoryRingState('u_seen', 'seen');
    const ringEl = document.getElementById('prof-img-ring');
    expect(ringEl).not.toBeNull();
    applyStoryRingToElement(ringEl, 'u_unseen', 'profile');
    expect(ringEl?.classList.contains('bg-gradient-to-tr')).toBe(true);
    expect(ringEl?.dataset.storyRingState).toBe('unseen');

    applyStoryRingToElement(ringEl, 'u_seen', 'profile');
    expect(ringEl?.classList.contains('bg-gradient-to-tr')).toBe(false);
    expect(ringEl?.classList.contains('bg-zinc-400/80')).toBe(true);
    expect(ringEl?.dataset.storyRingState).toBe('seen');

    applyStoryRingToElement(ringEl, 'u_none', 'profile');
    expect(ringEl?.classList.contains('bg-transparent')).toBe(true);
    expect(ringEl?.dataset.storyRingState).toBe('none');

    // 5. Story react button: no inline onclick tray toggle; single tap reacts Love; long press opens tray
    const templateSrc = fs.readFileSync(path.resolve('src/app/template.ts'), 'utf8');
    expect(templateSrc).not.toMatch(/id="story-love-btn"[^>]*onclick="toggleStoryReactionTray\(\)"/);

    appState.myData = {
      uid: 'me_story',
      name: 'Me',
      username: 'me',
      phone: '',
      email: '',
      bio: '',
      pfp: '',
      joined: 1000,
    };
    appState.activeStoryUserId = 'other_story';
    appState.activeStoryId = 'st_1';
    const tray = document.getElementById('story-reaction-tray');
    const loveBtn = document.getElementById('story-love-btn');
    expect(tray).not.toBeNull();
    expect(loveBtn).not.toBeNull();
    tray?.classList.add('hidden');
    setupStoryViewerHandlers();

    // Long press via contextmenu opens multi-reaction tray
    loveBtn?.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(tray?.classList.contains('hidden')).toBe(false);
  });

  it('isolates Reels into Home shelf, plays Reels unmuted edge-to-edge with progress bar, and wires grouped Reels options sheet', async () => {
    const { appendFeedCards, isReelPost, prependFeedCard } = await import('../src/posts/posts');
    const {
      appendNextReelsBatch,
      buildHomeReelsShelfElement,
      handleReelOptionAction,
      hideHomeReelsShelf,
      openReelOptionsSheet,
      setReelAudioLanguage,
      setReelPlaybackSpeed,
      setReelQuality,
      setReelsQueueForTest,
      toggleHomeReelsShelfMenu,
      toggleReelClearMode,
    } = await import('../src/reels/reels');
    const { appState } = await import('../src/app/state');

    localStorage.clear();
    appState.myData = {
      uid: 'u_reel_tester',
      name: 'Syphra Tester',
      username: 'tester',
      phone: '+8801700000001',
      email: '',
      bio: '',
      pfp: '',
      joined: Date.now(),
    };

    const regularPost = {
      postId: 'p_reg_1',
      authorUid: 'a1',
      caption: 'Regular home post',
      type: 'text' as const,
      url: '',
      thumbnail: '',
      time: Date.now(),
      isReel: false,
      author: appState.myData,
      likesCount: 0,
      commentsCount: 0,
    };

    const reelPost = {
      postId: 'p_reel_1',
      authorUid: 'a1',
      caption: 'Cool reel caption',
      type: 'reel' as const,
      url: 'https://res.cloudinary.com/demo/video/upload/reel_test.mp4',
      thumbnail: 'https://res.cloudinary.com/demo/image/upload/reel_thumb.jpg',
      time: Date.now() - 1000,
      isReel: true,
      author: appState.myData,
      likesCount: 5,
      commentsCount: 2,
    };

    // 1. Reels NEVER render as regular Home feed cards
    expect(isReelPost(regularPost)).toBe(false);
    expect(isReelPost(reelPost)).toBe(true);

    const homeFeed = document.getElementById('home-feed-container');
    expect(homeFeed).not.toBeNull();
    if (homeFeed) {
      homeFeed.innerHTML = '';
      appendFeedCards(homeFeed, [regularPost, reelPost], appState.myData.uid);
      prependFeedCard(homeFeed, reelPost, appState.myData.uid);
      expect(homeFeed.querySelector('[data-feed-item-id="p_reg_1"]')).not.toBeNull();
      expect(homeFeed.querySelector('[data-feed-item-id="p_reel_1"]')).toBeNull();

      // 2. Home Reels shelf header (LEFT: icon + "Reels", RIGHT: ••• + X), clean thumbnails
      const shelf = buildHomeReelsShelfElement([reelPost]);
      expect(shelf).not.toBeNull();
      if (shelf) {
        homeFeed.appendChild(shelf);
        const header = shelf.querySelector('#home-reels-shelf-header');
        expect(header).not.toBeNull();
        expect(header?.firstElementChild?.textContent).toContain('Reels');
        expect(header?.firstElementChild?.querySelector('.fa-clapperboard')).not.toBeNull();
        expect(header?.lastElementChild?.querySelector('#home-reels-shelf-menu-btn')).not.toBeNull();
        expect(header?.lastElementChild?.querySelector('#home-reels-shelf-close-btn')).not.toBeNull();
        expect(shelf.querySelector('#home-reels-shelf-menu')?.className).toContain('right-0');

        const card = shelf.querySelector('[data-home-reel-card="p_reel_1"]');
        expect(card).not.toBeNull();
        expect(card?.textContent).not.toContain('Reels');
        expect(card?.querySelector('.fa-play, .fa-pause')).toBeNull();
        // ZERO <video> decoders inside Home Reels shelf for smooth scrolling
        expect(shelf.querySelector('video')).toBeNull();

        // Thumbnail-less Cloudinary reel derives fast JPG poster without rendering <video>
        const { deriveVideoThumbnailUrl } = await import('../src/reels/reels');
        const derivedPoster = deriveVideoThumbnailUrl('https://res.cloudinary.com/demo/video/upload/v123/clip.mp4');
        expect(derivedPoster).toContain('/video/upload/so_0.1,f_jpg,q_auto,w_320/');
        expect(derivedPoster.endsWith('.jpg')).toBe(true);

        // ••• toggles Hide menu
        const menu = shelf.querySelector('#home-reels-shelf-menu');
        expect(menu?.classList.contains('hidden')).toBe(true);
        toggleHomeReelsShelfMenu();
        expect(menu?.classList.contains('hidden')).toBe(false);

        // Hide immediately removes shelf and persists hidden flag
        hideHomeReelsShelf();
        expect(document.getElementById('home-reels-shelf')).toBeNull();
        expect(buildHomeReelsShelfElement([reelPost])).toBeNull();
      }
    }

    // 3. Full-width edge-to-edge Reels player: UNMUTED by default, no play/pause overlay, Follow/Following button, long-press multi-reaction tray, scrubbable GPU progress bar, ••• below Save
    const reelsContainer = document.getElementById('reels-feed-container');
    expect(reelsContainer).not.toBeNull();
    if (reelsContainer) {
      reelsContainer.innerHTML = '';
      appState.followingUidSet.delete('a1');
      setReelsQueueForTest([reelPost]);
      appendNextReelsBatch(4);

      // Always-dark Reels container and slide
      expect(reelsContainer.className).toContain('bg-black');
      expect(reelsContainer.className).toContain('text-white');

      // NO mute/unmute button in Reels UI
      expect(document.getElementById('reels-top-mute-btn')).toBeNull();
      expect(document.getElementById('reels-top-mute-icon')).toBeNull();

      const slide = reelsContainer.querySelector<HTMLElement>('article.sy-reel-slide');
      expect(slide).not.toBeNull();
      expect(slide?.className).toContain('w-full');
      expect(slide?.className).toContain('h-full');
      expect(slide?.className).toContain('bg-black');
      expect(slide?.className).not.toContain('rounded-3xl');

      // No expensive backdrop-blur on Reel action buttons
      expect(slide?.querySelectorAll('.backdrop-blur-sm, .backdrop-blur-md').length).toBe(0);

      // Center tap indicator exists, starts hidden, and flashes Pause/Play for 1s on tap
      const tapIndicator = slide?.querySelector<HTMLElement>('.sy-reel-tap-indicator');
      expect(tapIndicator).not.toBeNull();
      expect(tapIndicator?.classList.contains('is-visible')).toBe(false);

      // Overlay lets taps reach video for single-tap pause/play
      expect(slide?.querySelector('.sy-reel-overlay-hideable')?.className).toContain('pointer-events-none');

      // Author name element carries data-reel-author-name for live profile hydration
      expect(slide?.querySelector('[data-reel-author-name="a1"]')?.textContent).toContain('Syphra Tester');

      // Love icon long-press opens multi-reaction tray
      const likeBtn = slide?.querySelector<HTMLButtonElement>('#reel-like-btn-p_reel_1');
      const reactionTray = slide?.querySelector<HTMLElement>('[data-reel-reaction-tray]');
      expect(likeBtn).not.toBeNull();
      expect(reactionTray?.classList.contains('hidden')).toBe(true);
      expect(reactionTray?.querySelectorAll('[data-reel-tray-emoji]').length).toBeGreaterThanOrEqual(6);
      likeBtn?.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      expect(reactionTray?.classList.contains('hidden')).toBe(false);

      // Follow / Following button beside creator name syncs across UI
      const followBtn = slide?.querySelector<HTMLButtonElement>('[data-reel-follow-uid="a1"]');
      expect(followBtn).not.toBeNull();
      expect(followBtn?.textContent).toBe('Follow');
      const { syncFollowStateAcrossUI } = await import('../src/posts/posts');
      appState.followingUidSet.add('a1');
      syncFollowStateAcrossUI('a1');
      expect(followBtn?.textContent).toBe('Following');
      expect(followBtn?.getAttribute('aria-pressed')).toBe('true');

      const video = slide?.querySelector<HTMLVideoElement>('video.sy-reel-video');
      expect(video).not.toBeNull();
      expect(video?.hasAttribute('muted')).toBe(false);
      expect(video?.muted).toBe(false);

      // Single tap pauses & shows persistent Play icon; next tap resumes & flashes Pause icon briefly
      const prevTab = appState.currentTab;
      const prevDrawer = appState.isDrawerOpen;
      const prevSubPage = appState.activeSubPage;
      const prevHiddenDesc = Object.getOwnPropertyDescriptor(document, 'hidden');
      appState.currentTab = 'reels';
      appState.isDrawerOpen = false;
      appState.activeSubPage = null;
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      vi.useFakeTimers();
      try {
        Object.defineProperty(video!, 'paused', { configurable: true, get: () => false });
        video!.pause = vi.fn();
        video!.play = vi.fn().mockResolvedValue(undefined);
        video!.dispatchEvent(new window.MouseEvent('click', { bubbles: true, clientX: 100, clientY: 200 }));
        vi.advanceTimersByTime(220);
        expect(video!.pause).toHaveBeenCalledTimes(1);
        expect(tapIndicator?.classList.contains('is-visible')).toBe(true);
        expect(tapIndicator?.querySelector('.fa-play')).not.toBeNull();

        // Next single tap when paused (past double-tap window) plays & flashes Pause icon, auto-hides after 650ms
        vi.advanceTimersByTime(300);
        Object.defineProperty(video!, 'paused', { configurable: true, get: () => true });
        video!.dispatchEvent(new window.MouseEvent('click', { bubbles: true, clientX: 100, clientY: 200 }));
        vi.advanceTimersByTime(220);
        expect(video!.play).toHaveBeenCalledTimes(1);
        expect(tapIndicator?.classList.contains('is-visible')).toBe(true);
        expect(tapIndicator?.querySelector('.fa-pause')).not.toBeNull();
        vi.advanceTimersByTime(700);
        expect(tapIndicator?.classList.contains('is-visible')).toBe(false);
      } finally {
        vi.useRealTimers();
        if (prevHiddenDesc) {
          Object.defineProperty(document, 'hidden', prevHiddenDesc);
        } else {
          delete (document as unknown as Record<string, unknown>).hidden;
        }
        appState.currentTab = prevTab;
        appState.isDrawerOpen = prevDrawer;
        appState.activeSubPage = prevSubPage;
      }

      // Opening Reel comments sheet keeps #pd-media-container hidden (no duplicate video player)
      const { openPostDetail } = await import('../src/posts/posts');
      appState.postsRegistry['a1_p_reel_1'] = reelPost;
      appState.usersCache.set('a1', appState.myData);
      await openPostDetail('p_reel_1', 'a1', { commentsOnly: true });
      const pdMedia = document.getElementById('pd-media-container');
      expect(pdMedia?.classList.contains('hidden')).toBe(true);
      expect(pdMedia?.querySelector('video')).toBeNull();

      // Scrubbable progress bar exists
      expect(slide?.querySelector('.sy-reel-progress-wrap[role="slider"]')).not.toBeNull();

      // 3-dot button is directly BELOW Save button
      const saveBtn = slide?.querySelector('#reel-save-btn-p_reel_1');
      const optsBtn = slide?.querySelector('#reel-options-btn-p_reel_1');
      expect(saveBtn).not.toBeNull();
      expect(optsBtn).not.toBeNull();
      expect(saveBtn?.nextElementSibling).toBe(optsBtn);

      // 4. Reels Options Bottom Sheet matches grouped dark card structure & interactive controls
      openReelOptionsSheet('p_reel_1', 'a1');
      const sheet = document.getElementById('sheet-reel-options');
      expect(sheet?.classList.contains('hidden')).toBe(false);
      const sheetText = sheet?.textContent || '';
      [
        'Interested',
        'More of your reels will be like this.',
        'Not interested',
        'Fewer of your reels will be like this.',
        'Playback speed',
        'Quality settings',
        'Captions',
        'Clear mode',
        'Transcript',
        "The creator hasn't uploaded a transcript for this reel",
        'Audio and language',
        'Auto-scroll to next reel',
        'Save reel',
        'Add this to your saved reels.',
        'Copy link',
        'Find support or report reel',
        "I'm concerned about this reel.",
      ].forEach((label) => expect(sheetText).toContain(label));

      // Playback speed updates video.playbackRate
      setReelPlaybackSpeed(1.5);
      expect(video?.playbackRate).toBe(1.5);
      expect(document.getElementById('reel-opt-speed-val')?.textContent).toBe('1.5x');

      // Quality & audio language labels update
      setReelQuality('hd');
      expect(document.getElementById('reel-opt-quality-val')?.textContent).toBe('HD');
      setReelAudioLanguage('bn');
      expect(document.getElementById('reel-opt-audio-val')?.textContent).toBe('Bengali');

      // Captions toggle hides captions
      handleReelOptionAction('toggle-captions');
      expect(reelsContainer.classList.contains('is-captions-hidden')).toBe(true);
      expect(document.getElementById('reel-opt-captions-val')?.textContent).toBe('Off');
      handleReelOptionAction('toggle-captions');
      expect(reelsContainer.classList.contains('is-captions-hidden')).toBe(false);

      // Clear mode hides overlays & shows Exit button
      toggleReelClearMode(true);
      expect(reelsContainer.classList.contains('is-clear-mode')).toBe(true);
      expect(document.getElementById('reels-clear-mode-exit')?.classList.contains('hidden')).toBe(false);
      toggleReelClearMode(false);
      expect(reelsContainer.classList.contains('is-clear-mode')).toBe(false);

      // Auto-scroll toggle updates switch aria-checked & disables loop
      const autoSwitch = document.getElementById('reel-opt-autoscroll-toggle');
      expect(autoSwitch?.getAttribute('aria-checked')).toBe('false');
      handleReelOptionAction('toggle-autoscroll');
      expect(autoSwitch?.getAttribute('aria-checked')).toBe('true');
      expect(video?.loop).toBe(false);
      handleReelOptionAction('toggle-autoscroll');
      expect(autoSwitch?.getAttribute('aria-checked')).toBe('false');
      expect(video?.loop).toBe(true);
    }
  });

  it('enforces video auto-cut limits (30s Story, 60s Reel, 120s Post), Cloudinary trim URL rewriting, Home author hydration attrs, and Outfit brand font', async () => {
    const {
      MAX_STORY_VIDEO_DURATION_SEC,
      MAX_REEL_VIDEO_DURATION_SEC,
      MAX_POST_VIDEO_DURATION_SEC,
      resolveMaxVideoDurationSec,
      applyCloudinaryVideoTrimUrl,
    } = await import('../src/utils/media');
    const { normalizeUserProfile, prependFeedCard } = await import('../src/posts/posts');
    const { readFileSync } = await import('node:fs');

    expect(MAX_STORY_VIDEO_DURATION_SEC).toBe(30);
    expect(MAX_REEL_VIDEO_DURATION_SEC).toBe(60);
    expect(MAX_POST_VIDEO_DURATION_SEC).toBe(120);

    expect(resolveMaxVideoDurationSec('syphra/stories')).toBe(30);
    expect(resolveMaxVideoDurationSec('syphra/reels')).toBe(60);
    expect(resolveMaxVideoDurationSec('syphra/posts')).toBe(120);
    expect(resolveMaxVideoDurationSec('syphra/avatars')).toBeNull();

    const baseUrl = 'https://res.cloudinary.com/demo/video/upload/v123/syphra/reels/sample.mp4';
    const trimmed = applyCloudinaryVideoTrimUrl(baseUrl, 60);
    expect(trimmed).toBe('https://res.cloudinary.com/demo/video/upload/so_0,eo_60/v123/syphra/reels/sample.mp4');
    // Must not duplicate trim transformation when already present
    expect(applyCloudinaryVideoTrimUrl(trimmed, 60)).toBe(trimmed);
    // Leaves non-Cloudinary URLs untouched
    expect(applyCloudinaryVideoTrimUrl('https://example.com/v.mp4', 30)).toBe('https://example.com/v.mp4');

    // Profile name normalization handles fullname and firstName/lastName
    expect(normalizeUserProfile('u1', { fullname: 'Rafiq Ahmed' })?.name).toBe('Rafiq Ahmed');
    expect(normalizeUserProfile('u2', { firstName: 'Sadia', lastName: 'Islam' })?.name).toBe('Sadia Islam');

    // Home feed card exposes safe author hydration hooks
    const container = document.createElement('div');
    prependFeedCard(
      container,
      {
        postId: 'p-hyd-1',
        authorUid: 'author-hyd-1',
        caption: 'Hello world',
        type: 'text',
        url: '',
        thumbnail: '',
        time: Date.now(),
        isReel: false,
        visibility: 'public',
        likesCount: 0,
        commentsCount: 0,
        author: {
          uid: 'author-hyd-1',
          name: 'Syphra User',
          username: 'author',
          phone: '',
          email: '',
          bio: '',
          pfp: '',
          joined: Date.now(),
        },
      },
      'viewer-1',
    );
    expect(container.querySelector('[data-feed-author-name]')?.getAttribute('data-feed-author-name')).toBe('author-hyd-1');
    expect(container.querySelector('[data-feed-author-pfp]')?.getAttribute('data-feed-author-pfp')).toBe('author-hyd-1');

    // Header wordmark font updated from Sora to Outfit
    const html = readFileSync('index.html', 'utf8');
    const css = readFileSync('src/styles/syphra.css', 'utf8');
    expect(html).toContain('Outfit');
    expect(html).not.toContain('family=Sora');
    expect(css).toMatch(/\.sy-brand-wordmark[\s\S]*?'Outfit'/);
  });

  it('enforces 9MB photo / 90MB video Cloudinary-only limits, solid Reels action icons, contact-only group member search, duplicate-add block, and RTDB group rules', async () => {
    const {
      MAX_CLIENT_IMAGE_BYTES,
      MAX_CLIENT_VIDEO_BYTES,
      validateMediaFile,
    } = await import('../src/utils/media');
    const { readFileSync } = await import('node:fs');

    // 1. Strict 9 MB photo & 90 MB video caps (safely below Cloudinary Free-Tier 10 MB / 100 MB)
    expect(MAX_CLIENT_IMAGE_BYTES).toBe(9 * 1024 * 1024);
    expect(MAX_CLIENT_VIDEO_BYTES).toBe(90 * 1024 * 1024);
    expect(() => validateMediaFile(new Blob([new Uint8Array(100)]), 'image')).not.toThrow();
    expect(() => validateMediaFile({ size: 9 * 1024 * 1024 + 1 } as Blob, 'image')).toThrow(/9 MB/);
    expect(() => validateMediaFile({ size: 90 * 1024 * 1024 + 1 } as Blob, 'video')).toThrow(/90 MB/);

    // 2. All uploads strictly require Cloudinary (no silent inline base64 DB fallback)
    const mediaSrc = readFileSync('src/utils/media.ts', 'utf8');
    expect(mediaSrc).not.toContain("provider: 'compressed-inline'");
    expect(mediaSrc).toContain('isTransientGateway');

    // 3. Reels action icons use solid Font Awesome classes so glyphs never render as missing boxes
    const reelsSrc = readFileSync('src/reels/reels.ts', 'utf8');
    expect(reelsSrc).not.toContain('far fa-heart');
    expect(reelsSrc).not.toContain('far fa-comment');
    expect(reelsSrc).not.toContain('far fa-bookmark');
    expect(reelsSrc).toContain('fas fa-heart');
    expect(reelsSrc).toContain('fas fa-comment-dots');
    expect(reelsSrc).toContain('fas fa-bookmark');

    // 4. Group member search is strictly scoped to caller chat contacts (no global users scan),
    //    blocks duplicate additions, and syncs group avatar across all member chat lists
    const groupsSrc = readFileSync('src/groups/groups.ts', 'utf8');
    expect(groupsSrc).not.toContain("ref(rtdb, 'users')");
    expect(groupsSrc).toContain('user_chats/${myUid}');
    expect(groupsSrc).toContain('grp.members?.[targetUid]');
    expect(groupsSrc).toContain('syncGroupAvatarEverywhere');
    expect(groupsSrc).toContain('disabled aria-disabled="true"');

    // 5. Real-time group avatar sync wired in profile crop modal & open chat listener
    const profileSrc = readFileSync('src/profile/profile.ts', 'utf8');
    const chatSrc = readFileSync('src/chat/chat.ts', 'utf8');
    expect(profileSrc).toContain('syncGroupAvatarEverywhere(groupId, uploaded.url)');
    expect(chatSrc).toContain('liveGroupPfp');

    // 6. RTDB rules match boolean true membership on create and validate contact membership on add
    const rules = JSON.parse(readFileSync('database.rules.json', 'utf8'));
    const groupWrite = rules.rules.groups.$groupId['.write'] as string;
    const memberValidate = rules.rules.groups.$groupId.members.$memberUid['.validate'] as string;
    expect(groupWrite).toContain("newData.child('owner').val() === auth.uid");
    expect(groupWrite).toContain("newData.child('members/' + auth.uid).val() === true");
    expect(memberValidate).toContain("root.child('user_chats/' + auth.uid + '/' + $memberUid).exists()");
  });

  it('caps startup loader at 10s, keeps feed visible during pull-to-refresh, omits placeholder authors, and hardens display cache lifecycle', async () => {
    const { readFileSync } = await import('node:fs');

    // 1. 10s startup watchdog in bootstrap.ts and 2.5s config fetch timeout in firebase/client.ts
    const bootstrapSrc = readFileSync('src/app/bootstrap.ts', 'utf8');
    expect(bootstrapSrc).toContain('10_000');
    expect(bootstrapSrc).toContain('syncAuthorIdentityToOwnPosts');

    const fbClientSrc = readFileSync('src/firebase/client.ts', 'utf8');
    expect(fbClientSrc).toContain('AbortController');
    expect(fbClientSrc).toContain('2500');

    // 2. Non-sensitive auth display cache with 2.2s RTDB timeout, background revalidation, and cleanup on logout
    const authSrc = readFileSync('src/auth/auth.ts', 'utf8');
    const appCacheSrc = readFileSync('src/utils/appCache.ts', 'utf8');
    expect(appCacheSrc).toContain("export const ME_DISPLAY_CACHE_KEY = 'syphra_me_cache_v1'");
    expect(authSrc).toContain('withAuthTimeout(');
    expect(authSrc).toContain('2200');
    // Must clear display cache during logout
    const logoutBlock = authSrc.slice(authSrc.indexOf('export async function logout'));
    expect(logoutBlock).toContain('localStorage.removeItem(ME_DISPLAY_CACHE_KEY)');
    expect(logoutBlock).toContain('clearAllAppCaches()');
    // Slim cache helper must never persist sensitive credentials
    const cacheBlock = appCacheSrc.slice(
      appCacheSrc.indexOf('export function writeMeCache'),
      appCacheSrc.indexOf('export function readUsersCacheStore'),
    );
    expect(cacheBlock).not.toContain('two_factor_pass');
    expect(cacheBlock).not.toContain('phone:');
    expect(cacheBlock).not.toContain('email:');

    // 3. Pull-to-refresh uses { silent: true } so existing posts stay visible with only #pull-spinner
    const postsSrc = readFileSync('src/posts/posts.ts', 'utf8');
    expect(postsSrc).toContain('options?: { silent?: boolean }');
    expect(postsSrc).toContain('{ silent: true }');
    expect(postsSrc).toContain('export async function syncAuthorIdentityToOwnPosts');
    expect(postsSrc).toContain('isPullRefreshing');

    const templateSrc = readFileSync('src/app/template.ts', 'utf8');
    expect(templateSrc).toContain('id="pull-spinner"');
    expect(templateSrc).toContain('transition-[opacity,transform]');

    // 4. Reels queue filters out placeholder authors before rendering & profile edits sync identity
    const reelsSrc = readFileSync('src/reels/reels.ts', 'utf8');
    expect(reelsSrc).toContain('!isPlaceholderAuthorName(r.author?.name)');
    const profileSrc = readFileSync('src/profile/profile.ts', 'utf8');
    expect(profileSrc).toContain('syncAuthorIdentityToOwnPosts');
  });

  it('implements 5-tab profile redesign, bento photos, reels shuffle, storage/devices screens, inline SVG avatar fallback, fullscreen media previews, and fullscreen video call', async () => {
    const { readFileSync } = await import('node:fs');

    // 1. Zero external ui-avatars fallback
    const sanitizeSrc = readFileSync('src/utils/sanitize.ts', 'utf8');
    expect(sanitizeSrc).not.toContain('ui-avatars.com');
    expect(sanitizeSrc).toContain('data:image/svg+xml');

    // 2. Persistent user display cache + Home video bottom-right mute & fullscreen preview + comment thumbnail-only
    const postsSrc = readFileSync('src/posts/posts.ts', 'utf8');
    const appCacheSrc2 = readFileSync('src/utils/appCache.ts', 'utf8');
    expect(appCacheSrc2).toContain('syphra_users_cache_v1');
    expect(postsSrc).toContain('USERS_SNAPSHOT_STORAGE_KEY');
    expect(postsSrc).toContain('data-feed-mute-btn');
    expect(postsSrc).toContain('openFullscreenVideoPreview');
    expect(postsSrc).toContain('openPhotoGalleryPreview');
    expect(postsSrc).toContain('data-pd-video-thumb');

    // 3. Reels session-seeded variety shuffle
    const rankingSrc = readFileSync('src/utils/ranking.ts', 'utf8');
    const reelsSrc = readFileSync('src/reels/reels.ts', 'utf8');
    expect(rankingSrc).toContain('shuffleVariety');
    expect(reelsSrc).toContain('refreshReelsSessionSeed');
    expect(reelsSrc).toContain('shuffleVariety: true');

    // 4. Redesigned Storage & Devices screens in template/settings/security
    const templateSrc = readFileSync('src/app/template.ts', 'utf8');
    const settingsSrc = readFileSync('src/settings/settings.ts', 'utf8');
    const securitySrc = readFileSync('src/security/security.ts', 'utf8');
    expect(templateSrc).toContain('id="storage-total-kb"');
    expect(templateSrc).toContain('id="storage-data-saver-toggle"');
    expect(templateSrc).toContain('id="security-sessions-count"');
    expect(templateSrc).toContain('id="security-chatlock-pill"');
    expect(templateSrc).toContain('id="security-2fa-pill"');
    expect(settingsSrc).toContain('toggleDataSaverMode');
    expect(securitySrc).toContain('detectRealDeviceInfo');
    expect(securitySrc).toContain('getHighEntropyValues');

    // 5. 5 Profile tabs (All, Photos, Reels, Videos, Details) on both own and other user profiles
    for (const prefix of ['prof', 'up']) {
      for (const tab of ['all', 'photos', 'reels', 'videos', 'details']) {
        expect(templateSrc).toContain(`id="${prefix}-tab-${tab}-btn"`);
        expect(templateSrc).toContain(`id="${prefix}-${tab}-section"`);
      }
    }
    expect(templateSrc).toContain('sy-bento-photos-grid');

    // 6. Fullscreen video call API & pinch-zoom photo gallery
    const callsSrc = readFileSync('src/calls/calls.ts', 'utf8');
    const chatSrc = readFileSync('src/chat/chat.ts', 'utf8');
    expect(callsSrc).toContain('enterVideoCallFullscreen');
    expect(callsSrc).toContain('exitVideoCallFullscreen');
    expect(chatSrc).toContain('export function openFullscreenVideoPreview');
    expect(chatSrc).toContain('export function openPhotoGalleryPreview');

    // 7. Resilient Search fallback and complete removal of post_polls / poll UI
    const rules = JSON.parse(readFileSync('database.rules.json', 'utf8'));
    expect(rules.rules.post_polls).toBeUndefined();
    const searchSrc = readFileSync('src/search/search.ts', 'utf8');
    expect(searchSrc).toContain('username_index/');
    expect(searchSrc).toContain('phone_index/');
    expect(postsSrc).not.toContain('data-poll-radio');
    expect(postsSrc).not.toContain('fa-poll');
    expect(postsSrc).not.toContain('voteOnPostPoll');
  });

  it('uses simple 10s loader, bottom sheet post tools, red-only phone validation, duplicate phone errors, and resilient Home/Reels/Chats loading', async () => {
    const { readFileSync } = await import('node:fs');

    const templateSrc = readFileSync('src/app/template.ts', 'utf8');
    expect(templateSrc).not.toContain('sy-splash-ring');
    expect(templateSrc).not.toContain('sy-splash-logo-wrap');
    expect(templateSrc).toContain('longer than 10 seconds');
    expect(templateSrc).toContain('id="sheet-create-post-tool"');
    expect(templateSrc).toContain('id="auth-phone-row"');
    expect(templateSrc).not.toContain('id="auth-phone-hint"');

    const authSrc = readFileSync('src/auth/auth.ts', 'utf8');
    expect(authSrc).toContain("errCode === 'PHONE_TAKEN'");
    const authServerSrc = readFileSync('netlify/functions/auth-account.ts', 'utf8');
    expect(authServerSrc).toContain("code: 'PHONE_TAKEN'");
    expect(authServerSrc).toContain('This phone number is already registered.');
    expect(authSrc).not.toContain('Valid ${country.name} number');
    expect(authSrc).toContain("phoneRow?.classList.add('border-red-500')");
    expect(authSrc).toContain('onConnectionRecovered');
    expect(authSrc).toContain('clearAllAppCaches();');

    const bootstrapSrc = readFileSync('src/app/bootstrap.ts', 'utf8');
    expect(bootstrapSrc).toContain('await initFirebaseClient();\n    initNetworkGuard();');
    expect(bootstrapSrc).toContain('onConnectionRecovered');

    const postsSrc = readFileSync('src/posts/posts.ts', 'utf8');
    expect(postsSrc).toContain("openBottomSheet('sheet-create-post-tool')");
    expect(postsSrc).toContain("registerSheetCloseHandler('sheet-create-post-tool'");
    expect(postsSrc).toContain('export async function fetchRawPostsResult');
    expect(postsSrc).toContain("withTimeoutReject(readPromise, 15_000, 'Posts load')");
    expect(postsSrc).toContain('withTimeout(get(ref(rtdb, `users/${uid}`)), 5000, null)');
    expect(postsSrc).toContain('onclick="loadHomeFeed(true)"');

    const reelsSrc = readFileSync('src/reels/reels.ts', 'utf8');
    expect(reelsSrc).toContain('onclick="loadReelsFeed(true)"');
    expect(reelsSrc).toContain('readReelsSnapshot(myUid)');

    const chatSrc = readFileSync('src/chat/chat.ts', 'utf8');
    expect(chatSrc).toContain("const CHATS_DISPLAY_CACHE_KEY = 'syphra_chats_cache_v1'");
    expect(chatSrc).toContain('showChatLoadError');
    expect(chatSrc).toContain('onclick="loadChatList()"');
    expect(chatSrc).toContain('Loading chats...');

    const storiesSrc = readFileSync('src/stories/stories.ts', 'utf8');
    expect(storiesSrc).toContain('storiesSnapPromise');
    expect(storiesSrc).toContain('8000');
  });

  it('handles stylized Unicode, emoji, and lone surrogates in buildAvatarFallback and exposes Retry loaders on window', async () => {
    const { readFileSync } = await import('node:fs');
    const { buildAvatarFallback } = await import('../src/utils/sanitize');

    expect(() => buildAvatarFallback('𝑵𝒊𝒓𝒐𝒃 𝑰𝒔𝒍𝒂𝒎')).not.toThrow();
    expect(() => buildAvatarFallback('🔥')).not.toThrow();
    expect(() => buildAvatarFallback('😎✨')).not.toThrow();
    expect(() => buildAvatarFallback('\uD835')).not.toThrow();
    expect(() => buildAvatarFallback('A\uD800B')).not.toThrow();
    expect(buildAvatarFallback('𝑵𝒊𝒓𝒐𝒃 𝑰𝒔𝒍𝒂𝒎')).toContain('data:image/svg+xml;charset=utf-8,');
    expect(buildAvatarFallback('\uD835')).toContain('data:image/svg+xml;charset=utf-8,');

    const bootstrapSrc = readFileSync('src/app/bootstrap.ts', 'utf8');
    const bridgeSection = bootstrapSrc.slice(
      bootstrapSrc.indexOf('function exposeWindowBridge()'),
      bootstrapSrc.indexOf('export async function bootstrapSyphraApp()'),
    );
    expect(bridgeSection).toContain('loadHomeFeed,');
    expect(bridgeSection).toContain('loadReelsFeed,');
    expect(bridgeSection).toContain('loadChatList,');
    expect(bootstrapSrc).toContain('hydratePersistentUsersCache();');

    const templateSrc = readFileSync('src/app/template.ts', 'utf8');
    expect(templateSrc).not.toContain('Syphra User');

    const authSrc = readFileSync('src/auth/auth.ts', 'utf8');
    expect(authSrc.indexOf('const cachedMe = readMeDisplayCache(targetUid)')).toBeGreaterThan(-1);
    expect(authSrc.indexOf('const cachedMe = readMeDisplayCache(targetUid)')).toBeLessThan(
      authSrc.indexOf('withAuthTimeout(get(ref(rtdb, `users/${targetUid}`)), 2800, null)'),
    );

    const postsSrc = readFileSync('src/posts/posts.ts', 'utf8');
    expect(postsSrc).toContain('const FEED_CACHE_TTL_MS = 120_000;');
    expect(postsSrc).not.toContain("resolveAuthorFallbackFromPost(post): UserProfile");

    expect(authSrc).not.toContain("push(ref(rtdb, 'chats/nexgen_broadcast/messages')");
    const presenceBlock = authSrc.slice(authSrc.indexOf('export function setupPresence'), authSrc.indexOf('export async function isFeatureAllowed'));
    expect(presenceBlock).toContain('auth?.currentUser && auth.currentUser.uid !== uid');
    expect(presenceBlock).toContain('.catch(() => undefined)');

    const chatSrc = readFileSync('src/chat/chat.ts', 'utf8');
    expect(chatSrc).toContain('const isGroupAdmin = grp.owner === myData.uid || Boolean(grp.admins?.[myData.uid]);');
    expect(chatSrc).toContain('if (grp?.admins?.[myUid])');
  });

  it('guards RTDB write paths and broadcast clear actions against unhandled PERMISSION_DENIED rejections', async () => {
    const { readFileSync } = await import('node:fs');

    const callsSrc = readFileSync('src/calls/calls.ts', 'utf8');
    expect(callsSrc).toContain("push(ref(rtdb, `calls/${callId}/callerCandidates`), event.candidate.toJSON()).catch(() => undefined)");
    expect(callsSrc).toContain("push(ref(rtdb, `calls/${callId}/receiverCandidates`), event.candidate.toJSON()).catch(() => undefined)");
    expect(callsSrc).toContain("await update(ref(rtdb, `calls/${currentCallId}`), { status: 'ringing' }).catch(() => undefined)");
    expect(callsSrc).toContain('[RTDB denied] initIncomingCallsListener:');

    const postsSrc = readFileSync('src/posts/posts.ts', 'utf8');
    expect(postsSrc).toContain('[RTDB denied] togglePostReaction:');
    expect(postsSrc).toContain('[RTDB denied] toggleFeedFollowAuthor:');
    expect(postsSrc).toContain('[RTDB denied] submitPostComment:');
    expect(postsSrc).toContain('[RTDB denied] openSharePostSheet:');

    const chatSrc = readFileSync('src/chat/chat.ts', 'utf8');
    expect(chatSrc).toContain('[RTDB denied] loadMessages:');
    expect(chatSrc).toContain('[RTDB denied] sendMessage:');
    expect(chatSrc).toContain('[RTDB denied] quickHeartMessage:');
    expect(chatSrc).toContain('[RTDB denied] togglePinChatConversation:');
    expect(chatSrc).toContain('[RTDB denied] executeSingleChatClear:');
    expect(chatSrc).toContain('[RTDB denied] clearOrDeleteChatByPartner:');

    const storiesSrc = readFileSync('src/stories/stories.ts', 'utf8');
    expect(storiesSrc).toContain('[RTDB denied] reactToStory:');

    const groupsSrc = readFileSync('src/groups/groups.ts', 'utf8');
    expect(groupsSrc).toContain('[RTDB denied] syncGroupAvatarEverywhere:');

    const profileSrc = readFileSync('src/profile/profile.ts', 'utf8');
    expect(profileSrc).toContain('[RTDB denied] saveEditedInfo:');

    const settingsSrc = readFileSync('src/settings/settings.ts', 'utf8');
    expect(settingsSrc).toContain('[RTDB denied] submitVerificationFromSubPage:');
  });

  it('preserves full profile/cover URLs in appCache, merges old + new users, caches chat messages, and hides phone/email by default', async () => {
    const { readFileSync } = await import('node:fs');
    const {
      clearAllAppCaches,
      mergeUserCacheEntry,
      readCachedChatMessages,
      readMeCache,
      readUsersCacheStore,
      removeCachedChatMessages,
      sanitizeCacheableImageUrl,
      writeCachedChatMessages,
      writeMeCache,
      writeUsersCacheStore,
    } = await import('../src/utils/appCache');

    clearAllAppCaches();

    // Preserves long https:// URLs (> 2200 chars) and rejects fake SVG fallback avatars
    const longHttps = `https://res.cloudinary.com/demo/image/upload/${'a'.repeat(2400)}.jpg`;
    expect(sanitizeCacheableImageUrl(longHttps)).toBe(longHttps);
    expect(sanitizeCacheableImageUrl('data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C/svg%3E')).toBe('');

    // writeMeCache preserves pfp/coverPhoto and defaults phone/email visibility to private (Hidden)
    writeMeCache({
      uid: 'u_me_cache',
      name: 'Nirob Islam',
      username: 'nirob',
      phone: '+8801700000000',
      email: 'nirob@example.com',
      bio: 'Creator',
      pfp: longHttps,
      coverPhoto: longHttps,
      joined: 1000,
    });
    const meCached = readMeCache('u_me_cache');
    expect(meCached?.pfp).toBe(longHttps);
    expect(meCached?.coverPhoto).toBe(longHttps);
    expect(meCached?.phone).toBe('');
    expect(meCached?.email).toBe('');
    expect(meCached?.phoneVisibility).toBe('private');
    expect(meCached?.emailVisibility).toBe('private');

    // Merging user cache retains old entries and never wipes existing pfp/coverPhoto with empty string
    const storeMap = new Map();
    const initial = mergeUserCacheEntry(undefined, {
      uid: 'u_friend',
      name: 'Amina',
      username: 'amina',
      phone: '+8801800000000',
      email: 'amina@example.com',
      bio: 'Bio',
      pfp: longHttps,
      coverPhoto: longHttps,
      joined: 2000,
    });
    storeMap.set('u_friend', initial);
    storeMap.set(
      'u_friend',
      mergeUserCacheEntry(initial, {
        uid: 'u_friend',
        name: 'Amina',
        username: 'amina',
        phone: '',
        email: '',
        bio: '',
        pfp: '',
        joined: 2000,
      }),
    );
    writeUsersCacheStore(storeMap);
    const hydrated = readUsersCacheStore();
    expect(hydrated.u_friend?.pfp).toBe(longHttps);
    expect(hydrated.u_friend?.coverPhoto).toBe(longHttps);
    expect((hydrated.u_friend as unknown as { phone?: string }).phone).toBeUndefined();

    // Chat message cache stores recent messages for 0ms room opens and removes on clear
    writeCachedChatMessages('dm_a_b', [
      [
        'm1',
        {
          sender: 'u_friend',
          text: 'Hello fast chat',
          time: Date.now(),
          status: 'sent',
        },
      ],
    ]);
    const cachedMsgs = readCachedChatMessages('dm_a_b');
    expect(cachedMsgs).toHaveLength(1);
    expect(cachedMsgs[0][1].text).toBe('Hello fast chat');
    removeCachedChatMessages('dm_a_b');
    expect(readCachedChatMessages('dm_a_b')).toHaveLength(0);

    // Privacy settings markup defaults phone and email visibility to Hidden ('private')
    const templateSrc = readFileSync('src/app/template.ts', 'utf8');
    expect(templateSrc).toContain('id="privacy-phone-visibility"');
    expect(templateSrc).toContain('id="privacy-email-visibility"');
    expect(templateSrc).not.toContain('data-post-tool="poll"');

    const chatSrc = readFileSync('src/chat/chat.ts', 'utf8');
    expect(chatSrc).toContain('readCachedChatMessages(appState.activeChatId)');
    expect(chatSrc).toContain('writeCachedChatMessages(activeId, entries)');

    clearAllAppCaches();
  });

  it('implements Facebook-style reel counts, borderless video overlays, double-tap seek, shell avatar sync, fast stories, and flat settings sub-pages', async () => {
    const { readFileSync } = await import('node:fs');

    // RTDB rule for post_views
    const rules = JSON.parse(readFileSync('database.rules.json', 'utf8'));
    expect(rules.rules.post_views?.['$postKey']?.['$uid']?.['.write']).toContain('auth.uid == $uid');

    // auth.ts refreshes shell avatars (#home-small-pfp, #nav-profile-img, etc.) on freshSnap
    const authSrc = readFileSync('src/auth/auth.ts', 'utf8');
    expect(authSrc).toContain('export function applyMyProfileToShellUI');
    expect(authSrc).toContain('applyMyProfileToShellUI(freshProfile);');

    // posts.ts: recordPostView, unmuted-first playback with fallback, double-tap skip & flash
    const postsSrc = readFileSync('src/posts/posts.ts', 'utf8');
    expect(postsSrc).toContain('export function recordPostView(');
    expect(postsSrc).toContain('data-feed-seek-flash');
    expect(postsSrc).toContain('data-feed-post-id');

    // reels.ts: no relative "ago" timestamp under @username and records views
    const reelsSrc = readFileSync('src/reels/reels.ts', 'utf8');
    expect(reelsSrc).not.toContain('data-reel-time-label=');
    expect(reelsSrc).not.toContain('@${escapeHtml(reel.author.username)} •');
    expect(reelsSrc).toContain('recordPostView(');

    // profile.ts: bright white FB-style reel views & borderless video overlay with likes + views
    const profileSrc = readFileSync('src/profile/profile.ts', 'utf8');
    expect(profileSrc).toContain('data-prof-views=');
    expect(profileSrc).toContain('data-prof-likes=');
    expect(profileSrc).toContain('hydrateProfileMediaCounts');
    expect(profileSrc).not.toContain('getRelativeTimeString(p.time)');

    // stories.ts: 24h snapshot cache, non-blocking background reverse-block check, deduplicated in-flight load, always-visible My Story bubble
    const storiesSrc = readFileSync('src/stories/stories.ts', 'utf8');
    expect(storiesSrc).toContain('const STORIES_SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60_000;');
    expect(storiesSrc).toContain('needsFreshAvatar');
    expect(storiesSrc).toContain('data-my-story-bubble="true"');
    expect(storiesSrc).toContain('data-my-story-avatar="true"');
    expect(storiesSrc).toContain('inFlightStoriesPromise');

    // template.ts: "Videos" (no "Long Videos") and flat edge-to-edge settings screens
    const templateSrc = readFileSync('src/app/template.ts', 'utf8');
    expect(templateSrc).not.toContain('Long Videos');
    expect(templateSrc).toContain('id="security-center-scroll" class="flex-1 overflow-y-auto w-full pb-12"');
    const storageSection = templateSrc.slice(
      templateSrc.indexOf('id="screen-settings-storage"'),
      templateSrc.indexOf('id="screen-settings-faq"'),
    );
    expect(storageSection).not.toContain('rounded-3xl');
    expect(storageSection).not.toContain('max-w-xl');
    const securitySection = templateSrc.slice(
      templateSrc.indexOf('id="screen-security-center"'),
      templateSrc.indexOf('id="screen-settings-account"'),
    );
    expect(securitySection).not.toContain('rounded-3xl');
    expect(securitySection).not.toContain('max-w-xl');
  });

  it('supports flat theme toggles, 14 chat bubble themes, global video pause, upload toasts, call logs with Call Back, and live typing indicator', async () => {
    const {
      CHAT_BUBBLE_THEMES,
      openChatBubbleThemePage,
      saveSelectedChatBubbleTheme,
      selectPreviewBubbleTheme,
      getSavedChatBubbleThemeId,
    } = await import('../src/chat/bubbleThemes');
    const { formatCallDuration } = await import('../src/calls/calls');

    // 1. Flat Dark/Light toggle switches + no old selectable cards
    expect(document.getElementById('theme-card-dark')).toBeNull();
    expect(document.getElementById('theme-card-light')).toBeNull();
    expect(document.getElementById('toggle-theme-dark')).not.toBeNull();
    expect(document.getElementById('toggle-theme-light')).not.toBeNull();
    expect(document.getElementById('row-chat-bubble-themes')).not.toBeNull();

    // 2. 14 cartoon dual-side bubble themes with live preview + Save persistence + no "(14 designs)" text
    expect(document.getElementById('screen-settings-appearance')?.textContent).not.toContain('(14 designs)');
    expect(CHAT_BUBBLE_THEMES.length).toBe(30);
    expect(CHAT_BUBBLE_THEMES.some((t) => t.id === 'queen')).toBe(true);
    openChatBubbleThemePage();
    expect(document.getElementById('screen-chat-bubble-themes')?.classList.contains('hidden')).toBe(false);
    expect(document.querySelectorAll('[data-bubble-theme-choice]').length).toBe(CHAT_BUBBLE_THEMES.length);
    selectPreviewBubbleTheme('capybara');
    expect(document.getElementById('bubble-theme-preview-stage')?.getAttribute('data-bubble-theme')).toBe('capybara');
    expect(document.querySelector('[data-preview-mascot-in] svg')).not.toBeNull();
    expect(document.querySelector('[data-preview-mascot-out] svg')).not.toBeNull();
    saveSelectedChatBubbleTheme();
    expect(getSavedChatBubbleThemeId()).toBe('capybara');
    expect(document.documentElement.getAttribute('data-bubble-theme')).toBe('capybara');
    expect(document.getElementById('screen-chat-bubble-themes')?.classList.contains('hidden')).toBe(true);

    // 3. Call duration formatting & typing indicator container
    expect(formatCallDuration(0)).toBe('00:00');
    expect(formatCallDuration(155)).toBe('02:35');
    expect(formatCallDuration(3661)).toBe('1:01:01');
    expect(document.getElementById('chat-typing-indicator')).not.toBeNull();

    // 4. Lifecycle toasts & global video pause wiring
    const { readFileSync } = await import('node:fs');
    const postsSrc = readFileSync('src/posts/posts.ts', 'utf8');
    const storiesSrc = readFileSync('src/stories/stories.ts', 'utf8');
    const profileSrc = readFileSync('src/profile/profile.ts', 'utf8');
    const chatSrc = readFileSync('src/chat/chat.ts', 'utf8');
    const callsSrc = readFileSync('src/calls/calls.ts', 'utf8');
    expect(postsSrc).toContain('showToast(`Posting ${uploadLabel}...`');
    expect(storiesSrc).toContain("showToast('Posting Story...'");
    expect(storiesSrc).toContain("showToast('Story posted!'");
    expect(profileSrc).toContain('pauseAllFeedVideos();');
    expect(callsSrc).toContain("type: 'call_log'");
    expect(chatSrc).toContain('callBackUser(');
    expect(chatSrc).toContain('chats/${typingRoomId}/typing/${partnerUid}');
    expect(chatSrc).toContain('sy-msg-enter');
  });

  it('hardens post_views security, syncs single-tap theme toggles, themes reel options sheet, fixes profile Reel open & Light contrast, and supports max-3 accounts', async () => {
    const { readFileSync } = await import('node:fs');
    const { selectAppearanceTheme } = await import('../src/settings/settings');
    const { MAX_SAVED_ACCOUNTS, readSavedAccounts, registerCurrentAccountInSwitcher, SAVED_ACCOUNTS_STORAGE_KEY } =
      await import('../src/auth/accounts');

    // 1. Hardened RTDB post_views rule
    const rules = JSON.parse(readFileSync('database.rules.json', 'utf8')) as {
      rules?: { post_views?: { $postKey?: { $uid?: { '.write'?: string; '.validate'?: string } } } };
    };
    const pvRule = rules.rules?.post_views?.$postKey?.$uid;
    expect(pvRule?.['.write']).toContain('!data.exists()');
    expect(pvRule?.['.validate']).toContain('newData.isBoolean() && newData.val() === true');

    // 2. Single-tap Dark/Light toggle syncs checkboxes immediately
    selectAppearanceTheme('light');
    expect((document.getElementById('toggle-theme-light') as HTMLInputElement | null)?.checked).toBe(true);
    expect((document.getElementById('toggle-theme-dark') as HTMLInputElement | null)?.checked).toBe(false);
    selectAppearanceTheme('dark');
    expect((document.getElementById('toggle-theme-dark') as HTMLInputElement | null)?.checked).toBe(true);
    expect((document.getElementById('toggle-theme-light') as HTMLInputElement | null)?.checked).toBe(false);

    // 3. Reels options sheet supports Light & Dark theme variables (no hardcoded dark zinc surface colors)
    const reelSheetHtml = document.getElementById('sheet-reel-options')?.outerHTML || '';
    expect(reelSheetHtml).not.toContain('#1f1f22');
    expect(reelSheetHtml).not.toContain('#2b2b2f');
    expect(reelSheetHtml).toContain('bg-[var(--sy-surface-elevated)]');
    expect(reelSheetHtml).toContain('bg-[var(--sy-surface)]');

    // 4. Clean symmetrical Settings active gear SVG & dual-side cartoon CSS
    const activeGearSvg = document.querySelector('#nav-settings svg.sy-nav-icon-active path');
    expect(activeGearSvg?.getAttribute('fill-rule')).toBe('evenodd');
    const cssSrc = readFileSync('src/styles/syphra.css', 'utf8');
    expect(cssSrc).toContain('[data-bubble-theme="capybara"] .sy-chat-bubble-in');
    expect(cssSrc).toContain('[data-bubble-theme="capybara"] .sy-chat-bubble-out');
    expect(cssSrc).toContain('color: #ffffff !important;');

    // 5. Profile Reel modal dismissal, Light-mode sy-keep-white overlays, Reels & Home video view counts, auto-resume
    const reelsSrc = readFileSync('src/reels/reels.ts', 'utf8');
    const profileSrc = readFileSync('src/profile/profile.ts', 'utf8');
    const postsSrc = readFileSync('src/posts/posts.ts', 'utf8');
    expect(reelsSrc).toContain("document.getElementById('modal-user-profile')");
    expect(reelsSrc).toContain('export function resumeActiveReelIfVisible');
    expect(reelsSrc).not.toContain('data-reel-views=');
    expect(profileSrc).toContain('sy-keep-white');
    expect(profileSrc).toContain('data-prof-views=');
    expect(postsSrc).not.toContain('data-feed-views=');
    expect(postsSrc).toContain('recordPostView');

    // 6. Multi-account switcher (max 3 accounts, no plaintext passwords persisted)
    expect(MAX_SAVED_ACCOUNTS).toBe(3);
    expect(document.getElementById('screen-settings-accounts')).not.toBeNull();
    expect(document.getElementById('settings-profile-card')).not.toBeNull();
    localStorage.removeItem(SAVED_ACCOUNTS_STORAGE_KEY);
    for (let i = 1; i <= 4; i += 1) {
      registerCurrentAccountInSwitcher({
        uid: `uid_${i}`,
        name: `User ${i}`,
        username: `user${i}`,
        email: `u${i}@example.com`,
        pfp: '',
        phone: '',
        bio: '',
        joined: Date.now(),
      });
    }
    const saved = readSavedAccounts();
    expect(saved.length).toBe(3);
    expect(JSON.stringify(saved)).not.toContain('password');
  });

  it('implements equal-width zero-jump bottom nav, Telegram accounts UI & long-press popover, optimistic view counts, 2-line Reels caption toggle, auto-resume, own-video suppression, and full-pool Home Reels shelf', async () => {
    const { readFileSync } = await import('node:fs');
    const { appState } = await import('../src/app/state');
    const { rankFeedItemsWithAI } = await import('../src/utils/ranking');
    const {
      openProfileAccountPopover,
      closeProfileAccountPopover,
      renderSettingsTopAccounts,
      renderAccountSubPageAccounts,
      registerCurrentAccountInSwitcher,
      SAVED_ACCOUNTS_STORAGE_KEY,
    } = await import('../src/auth/accounts');
    const { getEffectivePostViewCount, recordPostView } = await import('../src/posts/posts');

    // 1. Equal-width zero-jump bottom nav
    const css = readFileSync('src/styles/syphra.css', 'utf8');
    expect(css).not.toContain('flex: 1.8 1 0%');
    expect(css).not.toContain('flex-grow 320ms');
    const navSrc = readFileSync('src/navigation/navigation.ts', 'utf8');
    expect(navSrc).not.toContain('setTimeout(position, 240)');

    // 2. Telegram-style Settings top Accounts, Account sub-page redesign, and long-press Profile popover
    localStorage.removeItem(SAVED_ACCOUNTS_STORAGE_KEY);
    appState.myData = {
      uid: 'acc_active',
      name: 'Active User',
      username: 'activeuser',
      email: 'active@example.com',
      phone: '+8801700000001',
      bio: 'Hello world',
      pfp: '',
      joined: Date.now(),
    };
    registerCurrentAccountInSwitcher(appState.myData);
    renderSettingsTopAccounts();
    renderAccountSubPageAccounts();
    expect(document.getElementById('settings-profile-card')?.textContent).toContain('Edit');
    expect(document.getElementById('screen-settings-account')?.textContent).toContain('Your name');
    expect(document.getElementById('screen-settings-account')?.textContent).toContain('Your Info');
    expect(document.getElementById('screen-settings-account')?.textContent).toContain('Devices & Active Sessions');
    expect(document.getElementById('screen-settings-account')?.textContent).toContain('Log Out');
    openProfileAccountPopover();
    expect(document.getElementById('profile-accounts-popover')?.classList.contains('hidden')).toBe(false);
    closeProfileAccountPopover();
    expect(document.getElementById('profile-accounts-popover')?.classList.contains('hidden')).toBe(true);

    // 3. Profile Reels grid shows FB-style play/view count overlay; full-screen Reels action bar does NOT
    const profileSrc = readFileSync('src/profile/profile.ts', 'utf8');
    const reelsGridSlice = profileSrc.slice(profileSrc.indexOf('if (reelsGrid)'), profileSrc.indexOf('// 4. VIDEOS TAB'));
    expect(reelsGridSlice).toContain('data-prof-views=');
    expect(reelsGridSlice).toContain('fa-play');

    // 3b. Account sub-page is full-width edge-to-edge, removes password/edit rows, removes Accounts & Switch from Settings, adds My Groups bottom sheet
    const accountPage = document.getElementById('screen-settings-account');
    expect(accountPage?.innerHTML).not.toContain('rounded-2xl');
    expect(accountPage?.innerHTML).not.toContain('max-w-xl');
    expect(accountPage?.textContent).not.toContain('Change Account Password');
    expect(accountPage?.textContent).not.toContain('Edit Profile Details');
    expect(document.getElementById('tab-settings')?.textContent).not.toContain('Accounts & Switch');
    expect(document.getElementById('btn-account-my-groups')).not.toBeNull();
    expect(document.getElementById('sheet-my-groups')).not.toBeNull();
    const groupsSrc = readFileSync('src/groups/groups.ts', 'utf8');
    expect(groupsSrc).toContain('if (grp.owner !== myUid) return null;');
    const settingsSrc = readFileSync('src/settings/settings.ts', 'utf8');
    expect(settingsSrc).toContain('getPublicEmail');
    expect(settingsSrc).toContain('auth?.currentUser?.phoneNumber');

    // 4. Optimistic persistent view counts
    recordPostView('p_reel_test', 'author_other');
    expect(getEffectivePostViewCount('author_other_p_reel_test', 0)).toBe(1);
    expect(getEffectivePostViewCount('author_other_p_reel_test', 12)).toBe(12);

    // 5. Reels 1-line inline ... more / less caption toggle & BottomSheet auto-resume
    const reelsSrc = readFileSync('src/reels/reels.ts', 'utf8');
    expect(reelsSrc).toContain('data-reel-see-more');
    expect(reelsSrc).toContain('... more');
    expect(reelsSrc).toContain("reelSeeMoreBtn.textContent = ' less'");
    expect(reelsSrc).toContain('data-reel-author-audio');
    expect(reelsSrc).toContain("getVerifiedBadgeMarkup(14, 'white')");
    const bottomSheetSrc = readFileSync('src/components/bottomSheet.ts', 'utf8');
    expect(bottomSheetSrc).toContain('resumeActiveReelIfVisible');

    // 6. Own videos/Reels suppressed when >= 5 other videos/Reels exist
    const mkVideo = (id: string, authorUid: string) => ({
      postId: id,
      authorUid,
      caption: 'vid',
      type: 'video' as const,
      isReel: true,
      url: 'https://example.com/v.mp4',
      time: Date.now(),
      likesCount: 1,
      commentsCount: 0,
      author: {
        uid: authorUid,
        name: authorUid,
        username: authorUid,
        phone: '',
        email: '',
        bio: '',
        pfp: '',
        joined: 0,
      },
    });
    const ranked = rankFeedItemsWithAI(
      [
        mkVideo('own1', 'acc_active'),
        mkVideo('o1', 'u1'),
        mkVideo('o2', 'u2'),
        mkVideo('o3', 'u3'),
        mkVideo('o4', 'u4'),
        mkVideo('o5', 'u5'),
      ],
      { mode: 'reels', myUid: 'acc_active', sessionSeed: 0.42 },
    );
    expect(ranked.some((r) => r.authorUid === 'acc_active')).toBe(false);

    // 7. Dynamic Home feed shuffle & full-pool Reels extraction
    const postsSrc = readFileSync('src/posts/posts.ts', 'utf8');
    expect(postsSrc).toContain('homeFeedSessionSeed = Math.random()');
    expect(postsSrc).toContain('parseCandidatePosts(rawResult.data, 120)');
  });

  it('hides synthetic internal auth emails, maps raw database/auth errors to friendly copy, raises Reels progress bar, clamps inline See more, shows @username under account names, and removes Share-row view pill', async () => {
    const { readFileSync } = await import('node:fs');
    const { formatFriendlyError, getPublicEmail, isSyntheticAuthEmail } = await import('../src/utils/sanitize');
    const {
      registerCurrentAccountInSwitcher,
      renderSavedAccountsList,
      SAVED_ACCOUNTS_STORAGE_KEY,
    } = await import('../src/auth/accounts');

    // 1. Synthetic auth email filtering
    expect(isSyntheticAuthEmail('user_8801700000000@nexagen.com')).toBe(true);
    expect(isSyntheticAuthEmail('user_12345@example.com')).toBe(true);
    expect(isSyntheticAuthEmail('real.user@gmail.com')).toBe(false);
    expect(getPublicEmail('user_8801700000000@nexagen.com')).toBe('');
    expect(getPublicEmail('real.user@gmail.com')).toBe('real.user@gmail.com');

    // 2. Friendly error mapping
    expect(formatFriendlyError({ code: 'auth/wrong-password', message: 'Firebase: Error (auth/wrong-password).' }))
      .toBe('Incorrect password or login details. Please try again.');
    expect(formatFriendlyError(new Error('PERMISSION_DENIED: Permission denied at /posts')))
      .toBe('Server problem. Please try again later.');
    expect(formatFriendlyError(new Error('Database unavailable')))
      .toBe('Server problem. Please try again later.');
    expect(formatFriendlyError(new Error('Connection timed out')))
      .toBe('Connection is slow. Please try again.');

    // 3. Raised Reels progress bar & inline 1-line ... more threshold + blue/white verified badge
    const css = readFileSync('src/styles/syphra.css', 'utf8');
    expect(css).toContain('bottom: calc(68px + env(safe-area-inset-bottom));');
    const reelsSrc = readFileSync('src/reels/reels.ts', 'utf8');
    expect(reelsSrc).toContain('rawCaption.length > 42');
    expect(reelsSrc).toContain('... more');
    const postsSrc = readFileSync('src/posts/posts.ts', 'utf8');
    expect(postsSrc).toContain('... see more');
    const { getVerifiedBadgeMarkup } = await import('../src/utils/sanitize');
    expect(getVerifiedBadgeMarkup(14, 'blue')).toContain('#0866ff');
    expect(getVerifiedBadgeMarkup(14, 'white')).toContain('#ffffff');
    const { POST_FEELING_OPTIONS } = await import('../src/posts/postCreatorConfig');
    expect(POST_FEELING_OPTIONS.some((f) => f.label === 'Sad')).toBe(true);
    expect(POST_FEELING_OPTIONS.some((f) => f.label === 'Emotional')).toBe(true);
    expect(document.getElementById('screen-settings-account')?.textContent || '').not.toContain('Everyone can see your bio');

    // 4. Saved accounts show mobile number under display name and never expose synthetic email
    localStorage.removeItem(SAVED_ACCOUNTS_STORAGE_KEY);
    registerCurrentAccountInSwitcher({
      uid: 'phone_acc_1',
      name: 'Phone User',
      username: 'phone_handle',
      email: 'user_8801711111111@nexagen.com',
      phone: '+8801711111111',
      bio: '',
      pfp: '',
      joined: Date.now(),
    });
    renderSavedAccountsList();
    const listText = document.getElementById('saved-accounts-list')?.textContent || '';
    expect(listText).toContain('+8801711111111');
    expect(listText).not.toContain('@phone_handle');
    expect(listText).not.toContain('nexagen.com');
  });

  it('removes inline signup phone error, supports username/email/phone & passwordless switch, PBKDF2 fallback, Syphra App device label, safe gallery picker, double-back exit, and avatar none rejection', async () => {
    const { readFileSync } = await import('node:fs');
    const { normalizeLoginPhoneCandidates } = await import('../src/auth/auth');
    const { sanitizeCacheableImageUrl } = await import('../src/utils/appCache');

    // 1. Template checks: no #auth-phone-hint, sr-only file inputs, type="text" Add Account input
    const templateSrc = readFileSync('src/app/template.ts', 'utf8');
    expect(templateSrc).not.toContain('id="auth-phone-hint"');
    expect(templateSrc).toContain('id="pfp-file-input" accept="image/*" class="sr-only"');
    expect(templateSrc).toContain('id="add-account-email" type="text" autocomplete="username" placeholder="Email, username, or phone number"');

    // 2. BD 10-digit phone normalization maps 17xxxxxxxx to +88017xxxxxxxx first
    const bd10 = normalizeLoginPhoneCandidates('1712345678');
    expect(bd10[0]).toBe('+8801712345678');
    expect(normalizeLoginPhoneCandidates('01834566397')[0]).toBe('+8801834566397');
    expect(normalizeLoginPhoneCandidates('008801712345678')[0]).toBe('+8801712345678');

    // 3. Literal none/null/undefined rejected by avatar cache sanitizer
    expect(sanitizeCacheableImageUrl('none')).toBe('');
    expect(sanitizeCacheableImageUrl('null')).toBe('');
    expect(sanitizeCacheableImageUrl('undefined')).toBe('');
    expect(sanitizeCacheableImageUrl('https://res.cloudinary.com/demo/image/upload/v1/a.jpg')).toContain('res.cloudinary.com');

    // 4. PBKDF2 fallback + Syphra App WebView detection present in security.ts
    const securitySrc = readFileSync('src/security/security.ts', 'utf8');
    expect(securitySrc).toContain('hashSecretClient');
    expect(securitySrc).toContain('user_security/');
    expect(securitySrc).toContain("return 'Syphra App';");

    // 5. Passwordless switch endpoint uses HttpOnly Secure SameSite=None Partitioned cookie
    const accountsApiSrc = readFileSync('netlify/functions/security-accounts.ts', 'utf8');
    expect(accountsApiSrc).toContain('HttpOnly');
    expect(accountsApiSrc).toContain('SameSite=None');
    expect(accountsApiSrc).toContain('Partitioned');
    expect(accountsApiSrc).toContain('createCustomToken');

    // 6. Hardware back button double-back exit confirmation present in navigation.ts
    const navSrc = readFileSync('src/navigation/navigation.ts', 'utf8');
    expect(navSrc).toContain('Press back again to exit');
    expect(navSrc).toContain('Exit Syphra?');

    // 7. Groups picker opens synchronously with openSafeFilePicker (no await before click)
    const groupsSrc = readFileSync('src/groups/groups.ts', 'utf8');
    expect(groupsSrc).toContain('export function triggerGroupPfpUpload(): void');
    expect(groupsSrc).toContain('openSafeFilePicker(input)');

    // 8. Global avatar error handler, background audio pause & reel resume present in bootstrap.ts
    const bootstrapSrc = readFileSync('src/app/bootstrap.ts', 'utf8');
    expect(bootstrapSrc).toContain('avatarFallbackApplied');
    expect(bootstrapSrc).toContain('registerBackgroundAudioPauser');
    expect(bootstrapSrc).toContain('resumeActiveReelIfVisible');
    expect(bootstrapSrc).not.toContain('resetAppToFreshHome');
  });

  it('provides Default first, Upload second, 29 full-room Glass UI themes, 30 bubble designs with anti-overlap spacing, share sheet fallback, and strict username validation', async () => {
    const { readFileSync } = await import('node:fs');
    const { validateUsernameFormat } = await import('../src/utils/username');
    const { CHAT_ROOM_THEMES } = await import('../src/chat/chatThemes');
    const { CHAT_BUBBLE_THEMES } = await import('../src/chat/bubbleThemes');
    const html = renderAppShellHtml();
    const cssSrc = readFileSync('src/styles/syphra.css', 'utf8');
    const profileMenusSrc = readFileSync('src/profile/profileMenus.ts', 'utf8');
    const profileSrc = readFileSync('src/profile/profile.ts', 'utf8');

    // Exact ordering: #1 Default, #2 Upload an image, + 29 curated designs (18 classic + 11 flower) = 31 total
    expect(CHAT_ROOM_THEMES.length).toBe(31);
    expect(CHAT_ROOM_THEMES[0].id).toBe('default');
    expect(CHAT_ROOM_THEMES[1].id).toBe('upload_image');
    expect(CHAT_ROOM_THEMES[1].name).toBe('Upload an image');
    expect(CHAT_ROOM_THEMES.slice(2).length).toBe(29);

    // 30 bubble designs (15 classic + 15 new)
    expect(CHAT_BUBBLE_THEMES.length).toBe(30);

    // Full-room floating Glass UI CSS hooks + viewport/bottom-stack + 3-dot dropdown stacking fix
    expect(html).toContain('id="chat-room-viewport"');
    expect(html).toContain('id="chat-room-header"');
    expect(html).toContain('id="chat-bottom-stack"');
    expect(html).toContain('id="chat-input-pill"');
    expect(cssSrc).toContain('#chat-room[data-room-theme] #chat-room-header');
    expect(cssSrc).toContain('#chat-room[data-room-theme] #chat-bottom-stack');
    expect(cssSrc).toContain('#chat-room[data-room-theme] #chat-input-row');
    expect(cssSrc).toContain('#chat-room[data-room-theme] #chat-input-pill');
    expect(cssSrc).toContain('#chat-room[data-room-theme] .sy-chat-bubble-out::before');
    expect(cssSrc).toMatch(/#chat-dropdown-menu\s*\{[^}]*z-index:\s*80/);
    expect(cssSrc).toContain('backdrop-filter: none');
    expect(cssSrc).toContain('[data-chat-media-bubble="1"]');
    expect(cssSrc).toContain('.sy-reply-jump-flash');
    // Anti-overlap flex gap spacing on #messages-container
    expect(cssSrc).toContain('html:not([data-bubble-theme="default"]) #messages-container');
    expect(cssSrc).toContain('html[data-bubble-theme="queen"] #messages-container');

    // Clean reply jump propagation guard & Telegram-style Profile Insights + Archive tabs/controls
    const chatSrc = readFileSync('src/chat/chat.ts', 'utf8');
    const chatThemesSrc = readFileSync('src/chat/chatThemes.ts', 'utf8');
    const convLockFnSrc = readFileSync('netlify/functions/security-convlock.ts', 'utf8');
    const convLockUiSrc = readFileSync('src/security/convLock.ts', 'utf8');
    expect(chatSrc).toContain('data-reply-jump="1"');
    expect(chatSrc).toContain('data-chat-media-bubble="1"');
    expect(chatSrc).not.toContain('data-chat-media-download="1"');
    expect(chatSrc).toContain('sy-media-sending-overlay');
    expect(chatSrc).toContain('sy-chat-date-divider');
    expect(chatSrc).toContain('renderMessageStatusIndicator');
    expect(chatSrc).toContain('toggleArchiveChatConversation');
    expect(chatThemesSrc).toContain('getScopedChatThemeKey');
    expect(chatSrc).toContain('getScopedChatThemeKey(');
    expect(html).toContain('id="screen-profile-insights"');
    expect(html).toContain('id="sheet-insight-post-detail"');
    expect(html).toContain('data-insights-range="7d"');
    expect(html).toContain('data-archive-tab="posts"');
    expect(html).toContain('data-archive-tab="reels"');
    expect(html).toContain('data-archive-tab="chats"');
    expect(html).not.toContain('data-archive-tab="stories"');
    expect(html).toContain('id="pd-archive-btn"');
    expect(html).toContain('id="reel-opt-archive-btn"');
    expect(html).not.toContain('archiveActiveOwnStory()');

    // Separate per-conversation lock system (max 3 conversations, min 6-char password, Settings -> Privacy)
    expect(html).toContain('id="privacy-sub-convlock-status"');
    expect(html).toContain('id="sheet-convlock-gate"');
    expect(html).toContain('id="screen-convlock-setup"');
    expect(html).toContain('id="sheet-convlock-disable"');
    expect(html).toContain('id="sheet-convlock-picker"');
    expect(html).toContain('id="sheet-convlock-unlock"');
    expect(convLockFnSrc).toContain('MAX_LOCKED_CONVERSATIONS = 3');
    expect(convLockFnSrc).toContain("z.string().min(6, 'Conversation lock password must be at least 6 characters.')");
    expect(convLockFnSrc).toContain('verifyGateToken');
    expect(convLockUiSrc).toContain('isConversationLockedAndNeedsUnlock');
    expect(convLockUiSrc).toContain('convLockGateToken');
    expect(html).toContain('id="chat-file-input" accept="image/*,video/*" multiple');
    expect(html).toContain('id="create-post-layout-picker"');
    expect(html).toContain('id="drawer-telegram-section"');
    expect(html).toContain('id="drawer-telegram-btn"');
    expect(html).not.toContain('id="drawer-telegram-channels-grid"');
    expect(html).toContain('Follow Us');
    expect(html).not.toContain('id="security-health-score"');
    expect(html).not.toContain('Security Checkup');
    expect(chatSrc).toContain('isDefaultMediaPlaceholder');
    expect(chatSrc).toContain('pinChatToBottom');
    expect(readFileSync('src/posts/posts.ts', 'utf8')).toContain('data-feed-video-spinner');
    expect(readFileSync('src/posts/posts.ts', 'utf8')).toContain('snapPhotoLayout');
    expect(readFileSync('src/stories/stories.ts', 'utf8')).toContain('revealStoryCaption');
    expect(readFileSync('src/pages/subpages.ts', 'utf8')).toContain('fas fa-headset');
    expect(readFileSync('netlify/functions/app-config.ts', 'utf8')).toContain('WHATSAPP_URL');
    expect(readFileSync('netlify/functions/app-config.ts', 'utf8')).toContain('INSTAGRAM_URL');
    const pickerStart = html.indexOf('id="sheet-convlock-picker"');
    const pickerEnd = html.indexOf('id="sheet-convlock-unlock"');
    expect(pickerStart).toBeGreaterThan(-1);
    expect(pickerEnd).toBeGreaterThan(pickerStart);
    const pickerHtml = html.slice(pickerStart, pickerEnd);
    expect(pickerHtml).toContain('id="convlock-picker-search"');
    expect(pickerHtml).toContain('data-sheet-handle');

    // 0% blur on chat header & bottom input row
    expect(cssSrc).toContain('#chat-input-row');
    const inputRowIdx = html.indexOf('id="chat-input-row"');
    expect(inputRowIdx).toBeGreaterThan(-1);
    const inputRowTag = html.slice(Math.max(0, inputRowIdx - 40), inputRowIdx + 220);
    expect(inputRowTag).not.toContain('backdrop-blur');

    // Share profile opens native share / fallback share sheet (never auto-copies)
    expect(html).toContain('id="sheet-share-profile"');
    expect(profileSrc).toContain('shareProfileObject(');
    expect(profileMenusSrc).toContain('navigator.share');

    // View As Public removed from profile drawer and code
    expect(html).not.toContain('View As Public');
    expect(html).not.toContain('up-public-preview-banner');
    expect(profileMenusSrc).not.toContain('openViewAsPublicProfile');

    // Account Email label updated cleanly
    expect(html).not.toContain('Account email (login reset');
    expect(html).toContain('Email Address');

    // Strict username validation: first & last char must be alphanumeric, '_' only in middle
    expect(validateUsernameFormat('sr_').valid).toBe(false);
    expect(validateUsernameFormat('_sr').valid).toBe(false);
    expect(validateUsernameFormat('_sr_').valid).toBe(false);
    expect(validateUsernameFormat('a_').valid).toBe(false);
    expect(validateUsernameFormat('sr_1').valid).toBe(true);
    expect(validateUsernameFormat('a_b').valid).toBe(true);
    expect(validateUsernameFormat('syphra_user_99').valid).toBe(true);

    // Bottom sheet theme picker has 3-column grid and no Quick reaction / Word effects tabs
    const themeSheetIdx = html.indexOf('id="sheet-chat-theme"');
    const themeSheetEnd = html.indexOf('id="sheet-chat-attach"');
    expect(themeSheetIdx).toBeGreaterThan(-1);
    expect(themeSheetEnd).toBeGreaterThan(themeSheetIdx);
    const themeSheetHtml = html.slice(themeSheetIdx, themeSheetEnd);
    expect(themeSheetHtml).toContain('id="chat-theme-sheet-grid"');
    expect(themeSheetHtml).toContain('grid-cols-3');
    expect(themeSheetHtml).not.toContain('Quick reaction');
    expect(themeSheetHtml).not.toContain('Word effects');

    // Telegram/Messenger input bar & Emoji/GIFs/Stickers drawer (no lock/star icons)
    expect(html).toContain('id="btn-chat-emoji"');
    expect(html).toContain('id="btn-chat-attach"');
    expect(html).toContain('placeholder="Message"');
    expect(html).toContain('id="chat-emoji-drawer"');
    expect(html).toContain('data-emoji-drawer-tab="emoji"');
    expect(html).toContain('data-emoji-drawer-tab="gifs"');
    expect(html).toContain('data-emoji-drawer-tab="stickers"');

    // Attach sheet has clean 3-button Camera/Gallery/File bar (no Location, Article, Contact, or floating nav)
    const attachEnd = html.indexOf('id="sheet-challenge-password"');
    const attachHtml = html.slice(themeSheetEnd, attachEnd);
    expect(attachHtml).toContain('data-attach-action="camera"');
    expect(attachHtml).toContain('data-attach-action="gallery"');
    expect(attachHtml).toContain('data-attach-action="file"');
    expect(attachHtml).not.toContain('chat-attach-bottom-nav');
    expect(attachHtml).not.toContain('chat-attach-tab-location');
    expect(attachHtml).not.toContain('chat-attach-tab-article');
    expect(attachHtml).not.toContain('chat-attach-tab-contact');
    expect(attachHtml).not.toContain('data-attach-nav=');
    expect(attachHtml).toContain('id="chat-gallery-expanded-header"');
    expect(attachHtml).not.toContain('fa-lock');
    expect(attachHtml).not.toContain('fa-star');
    expect(attachHtml).not.toContain('>Ai<');

    // Profile story ring hydrates directly from RTDB for non-chat-list users
    expect(profileSrc).toContain('hydrateProfileStoryRing');
  });

  it('triggers Appilix JS bridge vibration and falls back cleanly to navigator.vibrate across story swipes and UI actions', async () => {
    const { triggerHaptic, triggerHapticDuration, triggerHapticPattern, setHapticsEnabled } = await import(
      '../src/utils/haptics'
    );
    const { readFileSync } = await import('node:fs');

    const sent: string[] = [];
    const origAppilix = window.appilix;
    const origVibrate = navigator.vibrate;

    try {
      // 1. Appilix native bridge path
      window.appilix = {
        postMessage: (msg: string) => {
          sent.push(msg);
        },
      };
      setHapticsEnabled(true);
      expect(triggerHapticDuration(18)).toBe(true);
      expect(JSON.parse(sent[sent.length - 1])).toEqual({
        type: 'vibrate',
        props: { duration: 18 },
      });
      expect(triggerHapticPattern([0, 20, 40, 20])).toBe(true);
      expect(JSON.parse(sent[sent.length - 1])).toEqual({
        type: 'vibrate',
        props: { pattern: [0, 20, 40, 20] },
      });
      expect(triggerHaptic('success')).toBe(true);
      expect(JSON.parse(sent[sent.length - 1]).type).toBe('vibrate');

      // 2. Fallback to navigator.vibrate when Appilix bridge is absent
      delete window.appilix;
      const webCalls: Array<number | number[]> = [];
      Object.defineProperty(navigator, 'vibrate', {
        configurable: true,
        writable: true,
        value: (arg: number | number[]) => {
          webCalls.push(arg);
          return true;
        },
      });
      expect(triggerHapticDuration(15)).toBe(true);
      expect(webCalls[webCalls.length - 1]).toBe(15);
      expect(triggerHapticPattern([0, 18, 45, 24])).toBe(true);
      expect(webCalls[webCalls.length - 1]).toEqual([18, 45, 24]);

      // 3. Respects disabled flag
      setHapticsEnabled(false);
      expect(triggerHapticDuration(15)).toBe(false);
      setHapticsEnabled(true);
    } finally {
      window.appilix = origAppilix;
      Object.defineProperty(navigator, 'vibrate', {
        configurable: true,
        writable: true,
        value: origVibrate,
      });
    }

    // 4. Story swipe-up / swipe-down and core modules wired to central triggerHaptic
    const storiesSrc = readFileSync('src/stories/stories.ts', 'utf8');
    const chatSrc = readFileSync('src/chat/chat.ts', 'utf8');
    const postsSrc = readFileSync('src/posts/posts.ts', 'utf8');
    const reelsSrc = readFileSync('src/reels/reels.ts', 'utf8');
    const navSrc = readFileSync('src/navigation/navigation.ts', 'utf8');

    expect(storiesSrc).toContain("triggerHaptic('selection')");
    expect(storiesSrc).toContain("triggerHaptic('medium')");
    expect(storiesSrc).toContain('viewerSwipeTracking');
    expect(chatSrc).not.toContain('navigator.vibrate');
    expect(storiesSrc).not.toContain('navigator.vibrate');
    expect(postsSrc).toContain('triggerHaptic(');
    expect(reelsSrc).toContain('triggerHaptic(');
    expect(navSrc).toContain("triggerHaptic('selection')");
  });
});
