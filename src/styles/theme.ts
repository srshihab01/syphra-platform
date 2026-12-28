import type { ThemeMode } from '../types/models';
import { triggerHaptic } from '../utils/haptics';

const THEME_STORAGE_KEY = 'syphra_theme';

export interface ThemeTransitionOrigin {
  x: number;
  y: number;
}

export interface ApplyThemeOptions {
  animate?: boolean;
  origin?: ThemeTransitionOrigin;
}

let themeFallbackTimer: ReturnType<typeof setTimeout> | null = null;

export function getSavedTheme(): ThemeMode {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // ignore storage restriction
  }
  return 'dark';
}

export function getElementCenter(el: Element | null | undefined): ThemeTransitionOrigin | undefined {
  if (!el || typeof el.getBoundingClientRect !== 'function') return undefined;
  const rect = el.getBoundingClientRect();
  if (!rect.width && !rect.height) return undefined;
  return {
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  };
}

function writeThemeToDom(mode: ThemeMode): void {
  const root = document.documentElement;
  const body = document.body;

  if (mode === 'light') {
    root.classList.remove('dark');
    root.classList.add('light');
    body.classList.add('light-theme');
  } else {
    root.classList.remove('light');
    root.classList.add('dark');
    body.classList.remove('light-theme');
  }

  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // ignore
  }

  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', mode === 'light' ? '#f8fafc' : '#000000');
  }

  const drawerIcon = document.getElementById('drawer-theme-icon');
  if (drawerIcon) {
    drawerIcon.className = mode === 'dark' ? 'fas fa-sun text-amber-400 text-sm' : 'fas fa-moon text-blue-600 text-sm';
  }

  const toggleDark = document.getElementById('toggle-theme-dark') as HTMLInputElement | null;
  const toggleLight = document.getElementById('toggle-theme-light') as HTMLInputElement | null;
  if (toggleDark) toggleDark.checked = mode === 'dark';
  if (toggleLight) toggleLight.checked = mode === 'light';
}

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

export function applyAppTheme(mode: ThemeMode = getSavedTheme(), options: ApplyThemeOptions = {}): ThemeMode {
  const prev = getSavedTheme();
  const shouldAnimate = Boolean(options.animate) && prev !== mode && !prefersReducedMotion();

  if (!shouldAnimate || typeof document === 'undefined') {
    writeThemeToDom(mode);
    return mode;
  }

  // Persist chosen mode & sync switch checkboxes immediately so single-tap never snaps back
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // ignore
  }
  const toggleDark = document.getElementById('toggle-theme-dark') as HTMLInputElement | null;
  const toggleLight = document.getElementById('toggle-theme-light') as HTMLInputElement | null;
  if (toggleDark) toggleDark.checked = mode === 'dark';
  if (toggleLight) toggleLight.checked = mode === 'light';

  const root = document.documentElement;
  const vw = typeof window !== 'undefined' ? window.innerWidth || 390 : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight || 844 : 844;
  const originX = options.origin?.x ?? vw / 2;
  const originY = options.origin?.y ?? 48;
  const maxRadius = Math.hypot(Math.max(originX, vw - originX), Math.max(originY, vh - originY));

  const docWithVT = document as Document & {
    startViewTransition?: (cb: () => void) => { finished?: Promise<void> };
  };

  if (typeof docWithVT.startViewTransition === 'function') {
    root.style.setProperty('--sy-theme-x', `${Math.round(originX)}px`);
    root.style.setProperty('--sy-theme-y', `${Math.round(originY)}px`);
    root.style.setProperty('--sy-theme-r', `${Math.ceil(maxRadius)}px`);
    root.classList.add('sy-theme-vt-active');

    try {
      const vt = docWithVT.startViewTransition(() => {
        writeThemeToDom(mode);
      });
      void vt.finished?.finally(() => {
        root.classList.remove('sy-theme-vt-active');
      });
      return mode;
    } catch {
      root.classList.remove('sy-theme-vt-active');
    }
  }

  // Smooth cross-fade fallback for WebViews/browsers without View Transitions API
  root.classList.add('sy-theme-transitioning');
  writeThemeToDom(mode);
  if (themeFallbackTimer) clearTimeout(themeFallbackTimer);
  themeFallbackTimer = setTimeout(() => {
    root.classList.remove('sy-theme-transitioning');
    themeFallbackTimer = null;
  }, 340);

  return mode;
}

export function toggleAppTheme(origin?: ThemeTransitionOrigin): ThemeMode {
  triggerHaptic('selection');
  const next: ThemeMode = getSavedTheme() === 'dark' ? 'light' : 'dark';
  return applyAppTheme(next, { animate: true, origin });
}
