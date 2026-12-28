export type HapticKind =
  | 'selection'
  | 'light'
  | 'medium'
  | 'heavy'
  | 'success'
  | 'warning'
  | 'error';

interface AppilixBridge {
  postMessage?: (message: string) => void;
}

declare global {
  interface Window {
    appilix?: AppilixBridge;
  }
}

const HAPTIC_STORAGE_KEY = 'sy_haptics_enabled';
const RAPID_COOLDOWN_MS = 35;

let lastHapticAt = 0;

const HAPTIC_DURATIONS_MS: Record<Exclude<HapticKind, 'success' | 'warning' | 'error'>, number> = {
  selection: 10,
  light: 14,
  medium: 22,
  heavy: 35,
};

// Appilix / Web vibrate pattern format: [wait, vibrate, wait, vibrate, ...]
const HAPTIC_PATTERNS: Record<'success' | 'warning' | 'error', number[]> = {
  success: [0, 18, 45, 24],
  warning: [0, 28, 55, 28],
  error: [0, 35, 50, 35, 50, 45],
};

function getAppilixBridge(): AppilixBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.appilix;
  if (bridge && typeof bridge.postMessage === 'function') return bridge;
  return null;
}

export function isAppilixBridgeAvailable(): boolean {
  return getAppilixBridge() !== null;
}

export function areHapticsEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    return localStorage.getItem(HAPTIC_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setHapticsEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(HAPTIC_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export function triggerHapticDuration(durationMs = 15): boolean {
  if (!areHapticsEnabled()) return false;
  const ms = Math.max(5, Math.min(1000, Math.round(durationMs)));

  const bridge = getAppilixBridge();
  if (bridge?.postMessage) {
    try {
      bridge.postMessage(JSON.stringify({ type: 'vibrate', props: { duration: ms } }));
      return true;
    } catch {
      // fall through to navigator.vibrate
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      return Boolean(navigator.vibrate(ms));
    } catch {
      return false;
    }
  }
  return false;
}

export function triggerHapticPattern(pattern: number[]): boolean {
  if (!areHapticsEnabled()) return false;
  if (!Array.isArray(pattern) || pattern.length === 0) return false;
  const clean = pattern.map((n) => Math.max(0, Math.min(1000, Math.round(Number(n) || 0))));

  const bridge = getAppilixBridge();
  if (bridge?.postMessage) {
    try {
      bridge.postMessage(JSON.stringify({ type: 'vibrate', props: { pattern: clean } }));
      return true;
    } catch {
      // fall through to navigator.vibrate
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      // navigator.vibrate starts immediately with vibrate duration, so strip leading 0 wait
      const webPattern = clean[0] === 0 && clean.length > 1 ? clean.slice(1) : clean;
      return Boolean(navigator.vibrate(webPattern));
    } catch {
      return false;
    }
  }
  return false;
}

export function triggerHaptic(kind: HapticKind = 'light'): boolean {
  if (!areHapticsEnabled()) return false;
  const now = Date.now();
  if ((kind === 'selection' || kind === 'light') && now - lastHapticAt < RAPID_COOLDOWN_MS) {
    return false;
  }
  lastHapticAt = now;

  if (kind === 'success' || kind === 'warning' || kind === 'error') {
    return triggerHapticPattern(HAPTIC_PATTERNS[kind]);
  }
  return triggerHapticDuration(HAPTIC_DURATIONS_MS[kind]);
}
