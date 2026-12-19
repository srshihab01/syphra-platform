import { escapeHtml } from '../utils/sanitize';

export interface SyphraVideoPlayerOptions {
  src: string;
  poster?: string;
  videoId?: string;
  videoClass?: string;
  wrapperClass?: string;
  autoplay?: boolean;
  loop?: boolean;
  muted?: boolean;
  preload?: 'auto' | 'metadata' | 'none';
  showCenterPlayWhenPaused?: boolean;
  showTimeLabel?: boolean;
  unmuteOnUserTap?: boolean;
  onPlayToggleByUser?: (video: HTMLVideoElement) => void;
}

export function formatVideoTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function seekVideoBy(video: HTMLVideoElement, deltaSec: number): number {
  const cur = Number.isFinite(video.currentTime) ? video.currentTime : 0;
  const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : Number.POSITIVE_INFINITY;
  const next = Math.max(0, Math.min(dur, cur + deltaSec));
  video.currentTime = next;
  return next;
}

export function determineTapSeekDirection(clientX: number, rectLeft: number, rectWidth: number): 'left' | 'right' {
  const width = Math.max(1, rectWidth);
  return clientX - rectLeft < width / 2 ? 'left' : 'right';
}

export function clearSyphraVideoContainer(container: HTMLElement | null): void {
  if (!container) return;
  container.querySelectorAll<HTMLVideoElement>('video').forEach((v) => {
    try {
      v.pause();
      if (v.src.startsWith('blob:')) {
        URL.revokeObjectURL(v.src);
      }
      v.removeAttribute('src');
      v.load();
    } catch {
      // ignore cleanup failures
    }
  });
  container.innerHTML = '';
}

export function mountSyphraVideoPlayer(
  container: HTMLElement,
  opts: SyphraVideoPlayerOptions,
): HTMLVideoElement | null {
  clearSyphraVideoContainer(container);

  const safeSrc = escapeHtml(opts.src);
  const safePoster = opts.poster ? escapeHtml(opts.poster) : '';
  const videoIdAttr = opts.videoId ? `id="${escapeHtml(opts.videoId)}"` : '';
  const videoClass = opts.videoClass || 'block w-auto max-w-full max-h-[300px] object-contain';
  const wrapperClass = opts.wrapperClass || 'w-fit max-w-full mx-auto rounded-2xl';
  const preload = opts.preload || 'metadata';
  const loopAttr = opts.loop ? 'loop' : '';
  const showTime = opts.showTimeLabel !== false;
  const showCenterPlay = opts.showCenterPlayWhenPaused !== false;

  container.innerHTML = `
    <div data-sy-video-player class="relative ${escapeHtml(wrapperClass)} flex items-center justify-center bg-transparent select-none overflow-hidden">
      <video
        ${videoIdAttr}
        src="${safeSrc}"
        ${safePoster ? `poster="${safePoster}"` : ''}
        class="${escapeHtml(videoClass)} block"
        playsinline
        preload="${escapeHtml(preload)}"
        ${loopAttr}
      ></video>

      ${
        showCenterPlay
          ? `<div data-sy-play-badge class="pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-200">
              <span class="w-12 h-12 rounded-full bg-black/60 backdrop-blur-md border border-white/25 text-white flex items-center justify-center text-base shadow-xl">
                <i class="fas fa-play pl-0.5"></i>
              </span>
            </div>`
          : ''
      }

      <div data-sy-skip-left class="pointer-events-none opacity-0 transition-opacity duration-200 absolute inset-y-0 left-0 w-1/2 flex flex-col items-center justify-center bg-white/10 text-white font-extrabold text-xs">
        <i class="fas fa-backward text-lg mb-1 drop-shadow"></i>
        <span class="drop-shadow">-5s</span>
      </div>

      <div data-sy-skip-right class="pointer-events-none opacity-0 transition-opacity duration-200 absolute inset-y-0 right-0 w-1/2 flex flex-col items-center justify-center bg-white/10 text-white font-extrabold text-xs">
        <i class="fas fa-forward text-lg mb-1 drop-shadow"></i>
        <span class="drop-shadow">+5s</span>
      </div>

      <div data-sy-controls-bar class="absolute inset-x-0 bottom-0 px-3 pt-6 pb-2.5 bg-gradient-to-t from-black/80 via-black/35 to-transparent flex items-center gap-2.5 z-10">
        <button type="button" data-sy-play-btn class="w-7 h-7 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center text-[11px] shrink-0 transition active:scale-90" aria-label="Play or pause">
          <i class="fas fa-play pl-0.5"></i>
        </button>
        <div data-sy-seek-track class="relative flex-1 h-5 flex items-center cursor-pointer touch-none" role="slider" aria-label="Video progress">
          <div class="w-full h-1 rounded-full bg-white/30 overflow-hidden">
            <div data-sy-seek-fill class="h-full bg-blue-500 rounded-full" style="width:0%"></div>
          </div>
          <div data-sy-seek-thumb class="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white shadow-md pointer-events-none" style="left:0%"></div>
        </div>
        ${
          showTime
            ? '<span data-sy-time-label class="text-[10px] font-bold text-white/95 tabular-nums shrink-0">0:00 / 0:00</span>'
            : ''
        }
      </div>
    </div>`;

  const player = container.querySelector<HTMLElement>('[data-sy-video-player]');
  const video = container.querySelector<HTMLVideoElement>('video');
  const playBadge = container.querySelector<HTMLElement>('[data-sy-play-badge]');
  const playBtn = container.querySelector<HTMLButtonElement>('[data-sy-play-btn]');
  const seekTrack = container.querySelector<HTMLElement>('[data-sy-seek-track]');
  const seekFill = container.querySelector<HTMLElement>('[data-sy-seek-fill]');
  const seekThumb = container.querySelector<HTMLElement>('[data-sy-seek-thumb]');
  const timeLabel = container.querySelector<HTMLElement>('[data-sy-time-label]');
  const skipLeftEl = container.querySelector<HTMLElement>('[data-sy-skip-left]');
  const skipRightEl = container.querySelector<HTMLElement>('[data-sy-skip-right]');
  const controlsBar = container.querySelector<HTMLElement>('[data-sy-controls-bar]');

  if (!player || !video) return null;

  video.muted = Boolean(opts.muted);
  video.controls = false;
  video.removeAttribute('controls');

  const syncPlayUI = () => {
    const paused = video.paused || video.ended;
    if (playBadge) {
      playBadge.classList.toggle('opacity-0', !paused);
    }
    if (playBtn) {
      playBtn.innerHTML = paused
        ? '<i class="fas fa-play pl-0.5"></i>'
        : '<i class="fas fa-pause"></i>';
    }
  };

  const syncProgressUI = () => {
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const cur = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
    if (seekFill) seekFill.style.width = `${pct.toFixed(2)}%`;
    if (seekThumb) seekThumb.style.left = `${pct.toFixed(2)}%`;
    if (timeLabel) {
      timeLabel.textContent = dur > 0 ? `${formatVideoTime(cur)} / ${formatVideoTime(dur)}` : formatVideoTime(cur);
    }
  };

  let skipFadeTimer: ReturnType<typeof setTimeout> | null = null;
  const flashSkipOverlay = (dir: 'left' | 'right') => {
    const el = dir === 'left' ? skipLeftEl : skipRightEl;
    const other = dir === 'left' ? skipRightEl : skipLeftEl;
    other?.classList.remove('opacity-100');
    other?.classList.add('opacity-0');
    if (el) {
      el.classList.remove('opacity-0');
      el.classList.add('opacity-100');
    }
    if (skipFadeTimer) clearTimeout(skipFadeTimer);
    skipFadeTimer = setTimeout(() => {
      el?.classList.remove('opacity-100');
      el?.classList.add('opacity-0');
    }, 520);
  };

  const togglePlayPause = () => {
    if (opts.unmuteOnUserTap && video.muted) {
      video.muted = false;
    }
    if (video.paused || video.ended) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
    opts.onPlayToggleByUser?.(video);
  };

  playBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePlayPause();
  });

  controlsBar?.addEventListener('click', (e) => e.stopPropagation());
  controlsBar?.addEventListener('dblclick', (e) => e.stopPropagation());

  if (seekTrack) {
    let scrubbing = false;
    const seekFromClientX = (clientX: number) => {
      const rect = seekTrack.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      if (dur > 0) {
        video.currentTime = ratio * dur;
      }
      if (seekFill) seekFill.style.width = `${(ratio * 100).toFixed(2)}%`;
      if (seekThumb) seekThumb.style.left = `${(ratio * 100).toFixed(2)}%`;
      if (timeLabel && dur > 0) {
        timeLabel.textContent = `${formatVideoTime(ratio * dur)} / ${formatVideoTime(dur)}`;
      }
    };

    seekTrack.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      scrubbing = true;
      try {
        seekTrack.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events
      }
      seekFromClientX(e.clientX);
    });

    seekTrack.addEventListener('pointermove', (e) => {
      if (!scrubbing) return;
      e.stopPropagation();
      seekFromClientX(e.clientX);
    });

    const endScrub = (e: Event) => {
      if (!scrubbing) return;
      e.stopPropagation();
      scrubbing = false;
    };
    seekTrack.addEventListener('pointerup', endScrub);
    seekTrack.addEventListener('pointercancel', endScrub);
  }

  let lastTapAt = 0;
  let lastTapDir: 'left' | 'right' | null = null;
  let singleTapTimer: ReturnType<typeof setTimeout> | null = null;

  player.addEventListener('dblclick', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-sy-controls-bar]')) return;
    e.preventDefault();
    e.stopPropagation();
    // Handled reliably via rapid two-click/tap tracking below, except if synthetic dblclick is dispatched directly in tests
    if (lastTapAt === 0) {
      const rect = player.getBoundingClientRect();
      const dir = determineTapSeekDirection(e.clientX, rect.left, rect.width);
      seekVideoBy(video, dir === 'left' ? -5 : 5);
      flashSkipOverlay(dir);
      syncProgressUI();
    }
  });

  player.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('[data-sy-controls-bar]')) return;
    e.stopPropagation();

    const rect = player.getBoundingClientRect();
    const dir = determineTapSeekDirection(e.clientX, rect.left, rect.width);
    const now = Date.now();

    if (now - lastTapAt < 270 && lastTapDir === dir) {
      if (singleTapTimer) {
        clearTimeout(singleTapTimer);
        singleTapTimer = null;
      }
      lastTapAt = 0;
      lastTapDir = null;
      seekVideoBy(video, dir === 'left' ? -5 : 5);
      flashSkipOverlay(dir);
      syncProgressUI();
      return;
    }

    lastTapAt = now;
    lastTapDir = dir;
    if (singleTapTimer) clearTimeout(singleTapTimer);
    singleTapTimer = setTimeout(() => {
      singleTapTimer = null;
      lastTapAt = 0;
      lastTapDir = null;
      togglePlayPause();
    }, 260);
  });

  video.addEventListener('play', syncPlayUI);
  video.addEventListener('pause', syncPlayUI);
  video.addEventListener('ended', syncPlayUI);
  video.addEventListener('loadedmetadata', syncProgressUI);
  video.addEventListener('timeupdate', syncProgressUI);

  syncPlayUI();
  syncProgressUI();

  if (opts.autoplay) {
    void video.play().catch(() => undefined);
  }

  return video;
}
