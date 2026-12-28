import { t } from '../i18n/i18n';
import type { ToastType } from '../types/models';
import { triggerHaptic } from '../utils/haptics';

export interface ToastOptions {
  type?: ToastType;
  durationMs?: number;
  dedupe?: boolean;
}

interface QueuedToast {
  message: string;
  rawMessage: string;
  type: ToastType;
  durationMs: number;
}

const DEFAULT_DURATION_MS = 2800;

function badge(bgTextClasses: string, svgInner: string, spin = false): string {
  return `<span class="w-7 h-7 rounded-xl ${bgTextClasses} flex items-center justify-center shrink-0 shadow-xs"><svg class="w-3.5 h-3.5 ${spin ? 'animate-spin' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">${svgInner}</svg></span>`;
}

function resolveToastIconMarkup(message: string, type: ToastType): string {
  const lower = message.toLowerCase();

  if (type === 'loading') {
    return badge('bg-blue-500/15 text-blue-500', '<path d="M21 12a9 9 0 1 1-6.219-8.56"/>', true);
  }

  if (type === 'error') {
    if (/delete|removed|clear|trash/.test(lower)) {
      return badge(
        'bg-rose-500/15 text-rose-500',
        '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/>',
      );
    }
    if (/internet|network|offline|connection|failed to load/.test(lower)) {
      return badge(
        'bg-rose-500/15 text-rose-500',
        '<path d="M2 8.82a15 15 0 0 1 4.17-2.65"/><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76"/><path d="M16.85 11.25a10 10 0 0 1 2.22 1.68"/><path d="M5 12.859a10 10 0 0 1 5.17-2.69"/><path d="M12 20h.01"/><path d="m2 2 20 20"/>',
      );
    }
    return badge(
      'bg-rose-500/15 text-rose-500',
      '<circle cx="12" cy="12" r="9.5"/><path d="m14.8 9.2-5.6 5.6M9.2 9.2l5.6 5.6"/>',
    );
  }

  if (type === 'warning') {
    if (/lock|passcode|password|security|2fa|blocked|disabled/.test(lower)) {
      return badge(
        'bg-amber-500/15 text-amber-500',
        '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
      );
    }
    return badge(
      'bg-amber-500/15 text-amber-500',
      '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4M12 17h.01"/>',
    );
  }

  if (/save|saved|bookmark|collection/.test(lower)) {
    return badge(
      'bg-amber-500/15 text-amber-500',
      '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
    );
  }

  if (/story|reel|video|photo|image|cover|avatar|profile photo/.test(lower)) {
    return badge(
      'bg-violet-500/15 text-violet-500',
      '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.5"/><path d="m21 16-5-5-4 4-2-2-7 7"/>',
    );
  }

  if (/follow|unfollow|member|admin|user|profile|group/.test(lower)) {
    return badge(
      'bg-indigo-500/15 text-indigo-500',
      '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
    );
  }

  if (/copy|copied|link|share|forward/.test(lower)) {
    return badge(
      'bg-sky-500/15 text-sky-500',
      '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    );
  }

  if (/audio|music|voice|sound|mute|call|mic/.test(lower)) {
    return badge(
      'bg-pink-500/15 text-pink-500',
      '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    );
  }

  if (/security|session|password|lock|verified|2fa|privacy/.test(lower)) {
    return badge(
      'bg-teal-500/15 text-teal-500',
      '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    );
  }

  if (/theme|light|dark|bubble/.test(lower)) {
    return badge(
      'bg-cyan-500/15 text-cyan-500',
      '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
    );
  }

  if (/delete|removed|clear|cache/.test(lower)) {
    return badge(
      'bg-orange-500/15 text-orange-500',
      '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/>',
    );
  }

  if (type === 'success') {
    return badge('bg-emerald-500/15 text-emerald-500', '<path d="M20 6 9 17l-5-5"/>');
  }

  return badge('bg-blue-500/15 text-blue-500', '<circle cx="12" cy="12" r="9.5"/><path d="M12 16v-4M12 8h.01"/>');
}

class ToastManager {
  private queue: QueuedToast[] = [];
  private activeToast: QueuedToast | null = null;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private transitionTimer: ReturnType<typeof setTimeout> | null = null;
  private popTimer: ReturnType<typeof setTimeout> | null = null;

  show(message: string, type: ToastType = 'info', options: ToastOptions = {}): void {
    const rawClean = message.trim();
    if (!rawClean) return;
    const clean = t(rawClean);

    const resolvedType = options.type ?? type;
    const durationMs = options.durationMs ?? (resolvedType === 'loading' ? 12000 : DEFAULT_DURATION_MS);
    const dedupe = options.dedupe ?? true;

    if (dedupe && this.activeToast && this.activeToast.message === clean && this.activeToast.type === resolvedType) {
      if (this.hideTimer) clearTimeout(this.hideTimer);
      this.hideTimer = setTimeout(() => {
        this.dismissCurrent();
      }, durationMs);
      return;
    }

    // Replace active toast immediately — never wait for the old toast to hide
    this.queue = [];
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (this.transitionTimer) {
      clearTimeout(this.transitionTimer);
      this.transitionTimer = null;
    }

    const next: QueuedToast = { message: clean, rawMessage: rawClean, type: resolvedType, durationMs };
    const wasVisible = this.activeToast !== null;
    this.activeToast = next;
    this.renderToast(next, wasVisible);
  }

  dismissCurrent(): void {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (this.popTimer) {
      clearTimeout(this.popTimer);
      this.popTimer = null;
    }
    const toastEl = document.getElementById('global-toast');
    if (toastEl) {
      toastEl.classList.add('opacity-0', '-translate-y-2.5', 'scale-[0.97]', 'pointer-events-none');
      toastEl.classList.remove('opacity-100', 'translate-y-0', 'scale-100', 'scale-[1.03]', 'pointer-events-auto');
    }
    if (this.transitionTimer) clearTimeout(this.transitionTimer);
    this.transitionTimer = setTimeout(() => {
      this.activeToast = null;
      this.displayNext();
    }, 160);
  }

  clearQueue(): void {
    this.queue = [];
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (this.transitionTimer) {
      clearTimeout(this.transitionTimer);
      this.transitionTimer = null;
    }
    if (this.popTimer) {
      clearTimeout(this.popTimer);
      this.popTimer = null;
    }
    this.activeToast = null;
    const toastEl = document.getElementById('global-toast');
    if (toastEl) {
      toastEl.classList.add('opacity-0', '-translate-y-2.5', 'scale-[0.97]', 'pointer-events-none');
      toastEl.classList.remove('opacity-100', 'translate-y-0', 'scale-100', 'scale-[1.03]', 'pointer-events-auto');
    }
  }

  getQueueLength(): number {
    return this.queue.length;
  }

  isVisible(): boolean {
    return this.activeToast !== null;
  }

  private renderToast(next: QueuedToast, isInstantReplace: boolean): void {
    const toastEl = document.getElementById('global-toast');
    const textEl = document.getElementById('global-toast-text');
    const iconEl = document.getElementById('global-toast-icon');

    if (!toastEl || !textEl) {
      this.activeToast = null;
      return;
    }

    textEl.textContent = next.message;
    if (iconEl) {
      iconEl.innerHTML = resolveToastIconMarkup(next.rawMessage || next.message, next.type);
    }

    toastEl.setAttribute('data-toast-type', next.type);
    toastEl.classList.remove('opacity-0', '-translate-y-2.5', 'scale-[0.97]', 'pointer-events-none');
    toastEl.classList.add('opacity-100', 'translate-y-0', 'pointer-events-auto');

    if (this.popTimer) {
      clearTimeout(this.popTimer);
      this.popTimer = null;
    }
    if (isInstantReplace) {
      toastEl.classList.remove('scale-100');
      toastEl.classList.add('scale-[1.03]');
      this.popTimer = setTimeout(() => {
        toastEl.classList.remove('scale-[1.03]');
        toastEl.classList.add('scale-100');
        this.popTimer = null;
      }, 120);
    } else {
      toastEl.classList.remove('scale-[1.03]');
      toastEl.classList.add('scale-100');
    }

    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => {
      this.dismissCurrent();
    }, next.durationMs);
  }

  private displayNext(): void {
    if (this.activeToast || this.queue.length === 0) return;

    const next = this.queue.shift()!;
    this.activeToast = next;
    this.renderToast(next, false);
  }
}

export const toastManager = new ToastManager();

export function showToast(message: string, type: ToastType = 'info', options?: ToastOptions): void {
  if (type === 'error' || type === 'warning' || type === 'success') {
    triggerHaptic(type);
  }
  toastManager.show(message, type, options);
}

export function dismissGlobalToast(): void {
  toastManager.dismissCurrent();
}
