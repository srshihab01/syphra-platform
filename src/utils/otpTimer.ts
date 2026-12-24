// Live countdown timer helper for OTP resend buttons

interface TimerState {
  intervalId: ReturnType<typeof setInterval>;
  remaining: number;
  idleLabel: string;
}

const activeTimers = new Map<string, TimerState>();

function formatTimerLabel(seconds: number): string {
  return `Resend code in ${seconds}s`;
}

export function startOtpResendTimer(
  buttonId: string,
  seconds = 60,
  idleLabel = 'Resend 6-digit code',
): void {
  if (typeof document === 'undefined') return;
  stopOtpResendTimer(buttonId, idleLabel);

  const btn = document.getElementById(buttonId) as HTMLButtonElement | null;
  if (!btn) return;

  let remaining = Math.max(1, Math.floor(seconds));
  btn.disabled = true;
  btn.classList.add('opacity-50', 'pointer-events-none');
  btn.textContent = formatTimerLabel(remaining);

  const intervalId = setInterval(() => {
    const liveBtn = document.getElementById(buttonId) as HTMLButtonElement | null;
    remaining -= 1;
    if (!liveBtn || remaining <= 0) {
      clearInterval(intervalId);
      activeTimers.delete(buttonId);
      if (liveBtn) {
        liveBtn.disabled = false;
        liveBtn.classList.remove('opacity-50', 'pointer-events-none');
        liveBtn.textContent = idleLabel;
      }
      return;
    }
    liveBtn.textContent = formatTimerLabel(remaining);
  }, 1000);

  activeTimers.set(buttonId, { intervalId, remaining, idleLabel });
}

export function stopOtpResendTimer(buttonId: string, idleLabel = 'Resend 6-digit code'): void {
  const existing = activeTimers.get(buttonId);
  if (existing) {
    clearInterval(existing.intervalId);
    activeTimers.delete(buttonId);
  }
  if (typeof document === 'undefined') return;
  const btn = document.getElementById(buttonId) as HTMLButtonElement | null;
  if (btn) {
    btn.disabled = false;
    btn.classList.remove('opacity-50', 'pointer-events-none');
    btn.textContent = idleLabel;
  }
}

export function isOtpResendTimerActive(buttonId: string): boolean {
  return activeTimers.has(buttonId);
}
