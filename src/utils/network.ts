import { onValue, ref } from 'firebase/database';
import { showToast } from '../components/toast';
import { rtdb } from '../firebase/client';

const inFlightActions = new Set<string>();
const activeControllers = new Set<AbortController>();
const activeXhrs = new Set<XMLHttpRequest>();
const offlineCallbacks = new Set<() => void>();

let hasRtdbEverConnected = false;
let rtdbConnected = true;
let guardInitialized = false;
let rtdbGuardBound = false;
let testOfflineOverride: boolean | null = null;

export function abortAllPendingNetworkRequests(): void {
  activeControllers.forEach((ctrl) => {
    try {
      ctrl.abort(new DOMException('Network went offline', 'AbortError'));
    } catch {
      // ignore
    }
  });
  activeControllers.clear();

  activeXhrs.forEach((xhr) => {
    try {
      xhr.abort();
    } catch {
      // ignore
    }
  });
  activeXhrs.clear();
}

function handleWentOffline(): void {
  abortAllPendingNetworkRequests();
  offlineCallbacks.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

export function initNetworkGuard(): void {
  if (!guardInitialized) {
    guardInitialized = true;

    if (typeof window !== 'undefined') {
      window.addEventListener('offline', () => {
        handleWentOffline();
      });
      window.addEventListener('online', () => {
        if (hasRtdbEverConnected) {
          // RTDB .info/connected listener updates rtdbConnected automatically once socket reconnects
        }
      });
    }
  }

  if (rtdb && !rtdbGuardBound) {
    rtdbGuardBound = true;
    onValue(
      ref(rtdb, '.info/connected'),
      (snap) => {
        const connected = snap.val() === true;
        if (connected) {
          hasRtdbEverConnected = true;
          rtdbConnected = true;
        } else if (hasRtdbEverConnected) {
          rtdbConnected = false;
          handleWentOffline();
        }
      },
      () => undefined,
    );
  }
}

export function isAppOnline(): boolean {
  if (testOfflineOverride !== null) return !testOfflineOverride;
  const navOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  if (!navOnline) return false;
  if (hasRtdbEverConnected && !rtdbConnected) return false;
  return true;
}

export function requireOnline(message = 'No Internet — Please check your connection'): boolean {
  if (isAppOnline()) return true;
  showToast(message, 'warning');
  return false;
}

export async function runLockedAction<T>(
  lockKey: string,
  task: () => Promise<T>,
  options: { requireNetwork?: boolean; offlineMessage?: string } = {},
): Promise<T | undefined> {
  if (inFlightActions.has(lockKey)) {
    return undefined;
  }
  if (options.requireNetwork !== false && !requireOnline(options.offlineMessage)) {
    return undefined;
  }

  inFlightActions.add(lockKey);
  try {
    return await task();
  } finally {
    inFlightActions.delete(lockKey);
  }
}

export function isActionLocked(lockKey: string): boolean {
  return inFlightActions.has(lockKey);
}

export function onNetworkOffline(cb: () => void): () => void {
  offlineCallbacks.add(cb);
  return () => {
    offlineCallbacks.delete(cb);
  };
}

export function createManagedAbortController(timeoutMs = 15_000): {
  controller: AbortController;
  cleanup: () => void;
  didTimeout: () => boolean;
} {
  const controller = new AbortController();
  activeControllers.add(controller);
  let timedOut = false;

  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          try {
            controller.abort(new DOMException('Request timed out', 'TimeoutError'));
          } catch {
            // ignore
          }
        }, timeoutMs)
      : null;

  const cleanup = () => {
    if (timer) clearTimeout(timer);
    activeControllers.delete(controller);
  };

  return {
    controller,
    cleanup,
    didTimeout: () => timedOut,
  };
}

export function registerManagedXhr(xhr: XMLHttpRequest): () => void {
  activeXhrs.add(xhr);
  return () => {
    activeXhrs.delete(xhr);
  };
}

export function setNetworkOfflineForTest(offline: boolean | null): void {
  testOfflineOverride = offline;
  if (offline === true) {
    handleWentOffline();
  }
}
