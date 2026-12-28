import { applyTranslationsToDom } from '../i18n/i18n';
import { triggerHaptic } from '../utils/haptics';

const sheetStack: string[] = [];
const closeCallbacks = new Map<string, () => void>();
const closeTimers = new Map<string, ReturnType<typeof setTimeout>>();
let lastFocusedEl: HTMLElement | null = null;

export function registerSheetCloseHandler(id: string, cb: () => void): void {
  closeCallbacks.set(id, cb);
}

export function isAnyBottomSheetOpen(): boolean {
  return sheetStack.length > 0;
}

export function getTopBottomSheetId(): string | null {
  return sheetStack.length ? sheetStack[sheetStack.length - 1] : null;
}

export function openBottomSheet(id: string): void {
  const modal = document.getElementById(id);
  if (!modal) return;

  const pendingTimer = closeTimers.get(id);
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    closeTimers.delete(id);
  }

  if (!lastFocusedEl && document.activeElement instanceof HTMLElement) {
    lastFocusedEl = document.activeElement;
  }

  modal.classList.remove('hidden');
  modal.setAttribute('aria-hidden', 'false');
  applyTranslationsToDom(modal);
  triggerHaptic('light');

  // Immediately pause feed/reel videos when any bottom sheet covers the screen
  document.querySelectorAll<HTMLVideoElement>('video').forEach((vid) => {
    if (vid.id === 'local-video' || vid.id === 'remote-video' || vid.closest('#modal-call-screen')) return;
    try {
      vid.pause();
    } catch {
      // ignore
    }
  });

  const panel = modal.querySelector<HTMLElement>('.sy-sheet-panel');
  if (panel) {
    requestAnimationFrame(() => {
      panel.classList.add('is-open');
    });
  }

  if (!sheetStack.includes(id)) {
    sheetStack.push(id);
  }
  document.body.classList.add('overflow-hidden');
}

export function closeBottomSheet(id: string): void {
  const modal = document.getElementById(id);
  if (!modal) return;

  const existingTimer = closeTimers.get(id);
  if (existingTimer) {
    clearTimeout(existingTimer);
    closeTimers.delete(id);
  }

  const panel = modal.querySelector<HTMLElement>('.sy-sheet-panel');
  if (panel) {
    panel.classList.remove('is-open');
    const timer = setTimeout(() => {
      closeTimers.delete(id);
      modal.classList.add('hidden');
      modal.setAttribute('aria-hidden', 'true');
    }, 220);
    closeTimers.set(id, timer);
  } else {
    modal.classList.add('hidden');
    modal.setAttribute('aria-hidden', 'true');
  }

  const idx = sheetStack.indexOf(id);
  if (idx !== -1) {
    sheetStack.splice(idx, 1);
  }

  const cb = closeCallbacks.get(id);
  cb?.();

  if (sheetStack.length === 0) {
    document.body.classList.remove('overflow-hidden');
    if (lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
      lastFocusedEl.focus();
    }
    lastFocusedEl = null;
    setTimeout(() => {
      if (sheetStack.length === 0) {
        (window as unknown as { resumeActiveReelIfVisible?: () => void }).resumeActiveReelIfVisible?.();
      }
    }, 240);
  }
}

export function initBottomSheets(): void {
  document.querySelectorAll<HTMLElement>('[data-bottom-sheet]').forEach((backdrop) => {
    const id = backdrop.id;
    if (!id || backdrop.dataset.sheetBound === 'true') return;
    backdrop.dataset.sheetBound = 'true';

    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop && backdrop.dataset.dismissible !== 'false') {
        closeBottomSheet(id);
      }
    });

    const handle = backdrop.querySelector<HTMLElement>('[data-sheet-handle]');
    const panel = backdrop.querySelector<HTMLElement>('.sy-sheet-panel');
    if (handle && panel) {
      let startY = 0;
      let deltaY = 0;
      handle.addEventListener(
        'touchstart',
        (e) => {
          startY = e.touches[0].clientY;
          deltaY = 0;
          panel.style.transition = 'none';
        },
        { passive: true },
      );
      handle.addEventListener(
        'touchmove',
        (e) => {
          deltaY = Math.max(0, e.touches[0].clientY - startY);
          panel.style.transform = `translateY(${deltaY}px)`;
        },
        { passive: true },
      );
      handle.addEventListener('touchend', () => {
        panel.style.transition = '';
        panel.style.transform = '';
        if (deltaY > 90 && backdrop.dataset.dismissible !== 'false') {
          closeBottomSheet(id);
        }
      });
    }
  });
}
