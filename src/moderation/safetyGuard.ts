import { ref, remove, update } from 'firebase/database';
import { appState } from '../app/state';
import { showToast } from '../components/toast';
import { rtdb } from '../firebase/client';
import { pushAppNotification } from '../notifications/notifications';
import { apiFetch } from '../services/api';
import { isAppOnline } from '../utils/network';
import { buildAvatarFallback } from '../utils/sanitize';

export const MODERATION_TOTAL_PASSES = 3;
export const MODERATION_PASS_DELAYS_MS: readonly [number, number, number] = [500, 4800, 11_500];

const EXPLICIT_CAPTION_PATTERNS: readonly RegExp[] = [
  /\b(porn|xxx|pornhub|xvideos|xnxx|redtube|brazzers|onlyfans\s+nude|hardcore\s+sex)\b/i,
  /\b(nude\s+pics?|nudes?\s+for\s+sale|explicit\s+sex|blowjob|handjob|fuck\s+video|adult\s+18\+\s+video)\b/i,
  /(পর্ন|চোদাচুদি|নগ্ন\s*ভিডিও|সেক্স\s*ভিডিও)/i,
];

export type SafetyCheckKind = 'post' | 'reel' | 'story' | 'profile' | 'cover' | 'group';

export interface ModeratePassResponse {
  ok?: boolean;
  pass: number;
  flagged: boolean;
  verdict?: {
    isAdult18Plus: boolean;
    confidence: number;
    category: string;
    reason: string;
  };
}

export interface ThreePassSafetyOptions {
  kind: SafetyCheckKind;
  uid: string;
  itemId: string;
  mediaType: 'image' | 'video' | 'text';
  mediaUrl: string;
  caption?: string;
  sampledFrames?: string[];
  delaysMs?: readonly [number, number, number];
  onFlagged?: (reason: string, pass: number) => Promise<void> | void;
  moderatePassOverride?: (payload: {
    kind: SafetyCheckKind;
    pass: number;
    itemId: string;
    mediaType: 'image' | 'video' | 'text';
    caption: string;
    frameBase64: string;
    mediaUrl: string;
  }) => Promise<ModeratePassResponse>;
}

const activeModerationJobs = new Map<string, { cancelled: boolean }>();

export function hasExplicitAdultCaptionRisk(caption: string): boolean {
  const clean = caption.trim();
  if (!clean) return false;
  return EXPLICIT_CAPTION_PATTERNS.some((re) => re.test(clean));
}

function encodeCanvasFrame(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  crop?: { sx: number; sy: number; sw: number; sh: number },
): string {
  if (typeof document === 'undefined' || !srcWidth || !srcHeight) return '';
  const maxDim = 512;
  const sx = crop ? crop.sx : 0;
  const sy = crop ? crop.sy : 0;
  const sw = crop ? crop.sw : srcWidth;
  const sh = crop ? crop.sh : srcHeight;
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const outW = Math.max(1, Math.round(sw * scale));
  const outH = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, outW, outH);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
  return dataUrl.includes(',') ? dataUrl.split(',')[1] || '' : '';
}

export async function extractModerationFrames(
  file: Blob,
  mediaType: 'image' | 'video',
): Promise<string[]> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return [];
  }

  if (mediaType === 'image') {
    return new Promise<string[]>((resolve) => {
      const objUrl = URL.createObjectURL(file);
      const img = new Image();
      const timeout = setTimeout(() => {
        URL.revokeObjectURL(objUrl);
        resolve([]);
      }, 3000);

      img.onload = () => {
        clearTimeout(timeout);
        try {
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          if (!w || !h) {
            resolve([]);
            return;
          }
          const full = encodeCanvasFrame(img, w, h);
          const centerCrop = encodeCanvasFrame(img, w, h, {
            sx: Math.round(w * 0.12),
            sy: Math.round(h * 0.12),
            sw: Math.max(1, Math.round(w * 0.76)),
            sh: Math.max(1, Math.round(h * 0.76)),
          });
          const upperCrop = encodeCanvasFrame(img, w, h, {
            sx: Math.round(w * 0.08),
            sy: 0,
            sw: Math.max(1, Math.round(w * 0.84)),
            sh: Math.max(1, Math.round(h * 0.72)),
          });
          resolve([full, centerCrop || full, upperCrop || full].filter(Boolean));
        } catch {
          resolve([]);
        } finally {
          URL.revokeObjectURL(objUrl);
        }
      };
      img.onerror = () => {
        clearTimeout(timeout);
        URL.revokeObjectURL(objUrl);
        resolve([]);
      };
      img.src = objUrl;
    });
  }

  // Video: extract 3 distinct decoded keyframes at 15%, 50%, 85%
  return new Promise<string[]>((resolve) => {
    const objUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;

    const frames: string[] = [];
    const offsets = [0.15, 0.5, 0.85];
    let stepIdx = 0;
    let startedCapture = false;

    const finish = () => {
      clearTimeout(guardTimer);
      try {
        video.removeAttribute('src');
        video.load();
      } catch {
        // ignore
      }
      URL.revokeObjectURL(objUrl);
      resolve(frames);
    };

    const guardTimer = setTimeout(finish, 7000);

    const captureNext = () => {
      if (stepIdx >= offsets.length) {
        finish();
        return;
      }
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 2;
      const targetTime = Math.min(Math.max(0.05, dur * offsets[stepIdx]), Math.max(0.05, dur - 0.1));
      try {
        video.currentTime = targetTime;
      } catch {
        finish();
      }
    };

    const startIfReady = () => {
      if (startedCapture) return;
      startedCapture = true;
      captureNext();
    };

    video.onloadeddata = startIfReady;
    video.oncanplay = startIfReady;
    video.onloadedmetadata = () => {
      setTimeout(startIfReady, 180);
    };
    video.onseeked = () => {
      try {
        const w = video.videoWidth || 480;
        const h = video.videoHeight || 360;
        const frame = encodeCanvasFrame(video, w, h);
        if (frame) frames.push(frame);
      } catch {
        // skip tainted frame
      }
      stepIdx += 1;
      captureNext();
    };
    video.onerror = () => finish();
    video.src = objUrl;
  });
}

async function handleFlaggedContent(
  opts: ThreePassSafetyOptions,
  reason: string,
  pass: number,
): Promise<void> {
  const { kind, uid, itemId, onFlagged } = opts;

  if (rtdb && uid && itemId) {
    try {
      if (kind === 'story') {
        await remove(ref(rtdb, `stories/${uid}/${itemId}`));
      } else if (kind === 'profile') {
        const fallback = buildAvatarFallback(appState.myData?.name || 'Syphra User');
        await update(ref(rtdb, `users/${uid}`), { pfp: fallback });
        if (appState.myData && appState.myData.uid === uid) {
          appState.myData.pfp = fallback;
        }
        if (typeof document !== 'undefined') {
          ['prof-img', 'nav-profile-img', 'home-small-pfp', 'drawer-profile-img'].forEach((elId) => {
            const img = document.getElementById(elId) as HTMLImageElement | null;
            if (img) img.src = fallback;
          });
        }
      } else if (kind === 'cover') {
        await update(ref(rtdb, `users/${uid}`), { coverPhoto: '' });
        if (appState.myData && appState.myData.uid === uid) {
          appState.myData.coverPhoto = '';
        }
      } else if (kind === 'group') {
        const fallback = buildAvatarFallback('Group');
        await update(ref(rtdb, `groups/${itemId}`), { pfp: fallback });
        if (typeof document !== 'undefined') {
          const gpImg = document.getElementById('gp-img') as HTMLImageElement | null;
          if (gpImg && appState.activeGroupId === itemId) gpImg.src = fallback;
        }
      } else {
        await Promise.all([
          remove(ref(rtdb, `posts/${uid}/${itemId}`)),
          remove(ref(rtdb, `post_reactions/${uid}_${itemId}`)),
          remove(ref(rtdb, `post_comments/${uid}_${itemId}`)),
        ]);
      }
    } catch {
      // Best-effort client cleanup (server-side handler also removes when Admin SDK is active)
    }
  }

  if (typeof document !== 'undefined' && itemId && (kind === 'post' || kind === 'reel')) {
    document
      .querySelectorAll<HTMLElement>(`[data-feed-item-id="${itemId}"], [data-reel-item-id="${itemId}"]`)
      .forEach((el) => el.remove());
  }

  showToast('18+ adult content is prohibited and was automatically removed.', 'error');
  void pushAppNotification({
    recipientUid: uid,
    type: 'system',
    title: 'Safety Guard Removed Content',
    body: reason || `Detected 18+ adult content during background safety check (${pass}/${MODERATION_TOTAL_PASSES}).`,
    targetId: itemId,
  });

  await onFlagged?.(reason, pass);
}

export function cancelSafetyCheckJob(itemId: string): void {
  const job = activeModerationJobs.get(itemId);
  if (job) {
    job.cancelled = true;
    activeModerationJobs.delete(itemId);
  }
}

export function scheduleThreePassSafetyCheck(
  opts: ThreePassSafetyOptions,
): Promise<{ passesCompleted: number; flagged: boolean }> {
  const delays = opts.delaysMs ?? MODERATION_PASS_DELAYS_MS;
  const caption = (opts.caption || '').trim();
  const jobKey = `${opts.kind}:${opts.itemId}`;
  cancelSafetyCheckJob(jobKey);
  const job = { cancelled: false };
  activeModerationJobs.set(jobKey, job);

  const runPassCall =
    opts.moderatePassOverride ??
    ((payload) =>
      apiFetch<ModeratePassResponse>('/api/moderate-media', {
        method: 'POST',
        body: JSON.stringify(payload),
      }));

  return (async () => {
    let passesCompleted = 0;

    // Instant local caption explicit pre-check
    if (hasExplicitAdultCaptionRisk(caption)) {
      await handleFlaggedContent(opts, 'Explicit 18+ adult text detected.', 1);
      activeModerationJobs.delete(jobKey);
      return { passesCompleted: 1, flagged: true };
    }

    const frames = opts.sampledFrames || [];

    for (let i = 0; i < MODERATION_TOTAL_PASSES; i += 1) {
      const passNum = i + 1;
      const waitMs = i === 0 ? delays[0] : Math.max(0, delays[i] - delays[i - 1]);
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }

      if (job.cancelled) break;
      if (!isAppOnline()) continue;

      const frameBase64 = frames[i] || frames[0] || '';
      if (!frameBase64 && opts.mediaType !== 'image' && !caption) {
        passesCompleted += 1;
        continue;
      }

      try {
        const res = await runPassCall({
          kind: opts.kind,
          pass: passNum,
          itemId: opts.itemId,
          mediaType: opts.mediaType,
          caption,
          frameBase64,
          mediaUrl: opts.mediaUrl,
        });
        passesCompleted += 1;

        if (res.flagged || res.verdict?.isAdult18Plus) {
          const reason = res.verdict?.reason || '18+ adult content detected by Syphra Safety Guard.';
          await handleFlaggedContent(opts, reason, passNum);
          activeModerationJobs.delete(jobKey);
          return { passesCompleted, flagged: true };
        }
      } catch (err) {
        console.warn(`Safety guard pass #${passNum} warning:`, err);
        passesCompleted += 1;
      }
    }

    activeModerationJobs.delete(jobKey);
    return { passesCompleted, flagged: false };
  })();
}
