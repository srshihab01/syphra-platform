export function autoGrowTextarea(el: HTMLTextAreaElement | null, maxHeightPx = 120): void {
  if (!el) return;
  el.style.overflowY = 'hidden';
  el.style.height = 'auto';
  const nextHeight = el.scrollHeight > 0 ? Math.min(maxHeightPx, el.scrollHeight) : 0;
  if (nextHeight > 0) {
    el.style.height = `${nextHeight}px`;
  }
  el.style.overflowY = el.scrollHeight > maxHeightPx ? 'auto' : 'hidden';
}

export function attachAutoGrowTextarea(id: string, maxHeightPx = 120): void {
  const el = document.getElementById(id) as HTMLTextAreaElement | null;
  if (!el) return;
  el.addEventListener('input', () => autoGrowTextarea(el, maxHeightPx));
  autoGrowTextarea(el, maxHeightPx);
}
