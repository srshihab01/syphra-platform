import { apiFetch } from '../services/api';
import { isAppOnline, registerManagedXhr } from './network';
import { getUploadCompressionSettings } from './preferences';

let lastFilePickerOpenedAt = 0;
let filePickerBusy = false;
let filePickerUnlockTimer: ReturnType<typeof setTimeout> | null = null;

function releaseFilePickerLock(): void {
  filePickerBusy = false;
  if (filePickerUnlockTimer) {
    clearTimeout(filePickerUnlockTimer);
    filePickerUnlockTimer = null;
  }
}

export function wasFilePickerRecentlyOpened(windowMs = 60_000): boolean {
  return lastFilePickerOpenedAt > 0 && Date.now() - lastFilePickerOpenedAt < windowMs;
}

/**
 * Opens a hidden/sr-only <input type="file"> directly without dropping user activation
 * and avoids WebView hangs by stripping capture attributes and auto-unlocking on focus/timeout.
 */
export function openSafeFilePicker(input: HTMLInputElement | null | undefined): boolean {
  if (!input) return false;
  if (filePickerBusy && Date.now() - lastFilePickerOpenedAt < 1200) {
    return false;
  }
  filePickerBusy = true;
  lastFilePickerOpenedAt = Date.now();
  try {
    input.removeAttribute('capture');
    input.value = '';
    if (typeof window !== 'undefined') {
      const onFocus = () => {
        setTimeout(releaseFilePickerLock, 120);
        window.removeEventListener('focus', onFocus);
      };
      window.addEventListener('focus', onFocus, { once: true });
    }
    if (filePickerUnlockTimer) clearTimeout(filePickerUnlockTimer);
    filePickerUnlockTimer = setTimeout(releaseFilePickerLock, 1200);
    input.click();
    return true;
  } catch {
    releaseFilePickerLock();
    return false;
  }
}

export interface MediaSignatureResponse {
  configured: boolean;
  cloudName?: string;
  apiKey?: string;
  timestamp?: number;
  signature?: string;
  folder?: string;
  resourceType?: 'image' | 'video' | 'raw' | 'auto';
  transformation?: string;
}

export interface MediaUploadOptions {
  folder: 'syphra/avatars' | 'syphra/covers' | 'syphra/posts' | 'syphra/reels' | 'syphra/stories' | 'syphra/chat' | 'syphra/groups' | 'syphra/themes';
  resourceType?: 'image' | 'video' | 'raw' | 'auto';
  onProgress?: (percent: number) => void;
  maxFallbackBytes?: number;
  skipImageResize?: boolean;
  maxDurationSec?: number;
}

export interface MediaUploadResult {
  url: string;
  provider: 'cloudinary' | 'compressed-inline';
  bytes: number;
  trimmedToSec?: number;
}

export const MAX_STORY_VIDEO_DURATION_SEC = 30;
export const MAX_REEL_VIDEO_DURATION_SEC = 60;
export const MAX_POST_VIDEO_DURATION_SEC = 120;

export const MAX_CLIENT_IMAGE_BYTES = 9 * 1024 * 1024;
export const MAX_CLIENT_VIDEO_BYTES = 90 * 1024 * 1024;
export const MAX_CLIENT_AUDIO_BYTES = 9 * 1024 * 1024;
export const MAX_CLIENT_FILE_BYTES = 20 * 1024 * 1024;

export function resolveMaxVideoDurationSec(folder: MediaUploadOptions['folder']): number | null {
  if (folder === 'syphra/stories') return MAX_STORY_VIDEO_DURATION_SEC;
  if (folder === 'syphra/reels') return MAX_REEL_VIDEO_DURATION_SEC;
  if (folder === 'syphra/posts') return MAX_POST_VIDEO_DURATION_SEC;
  return null;
}

export function applyCloudinaryVideoTrimUrl(url: string, maxDurationSec: number): string {
  if (!url || !Number.isFinite(maxDurationSec) || maxDurationSec <= 0) return url;
  const cap = Math.floor(maxDurationSec);
  if (!url.includes('res.cloudinary.com') || !url.includes('/video/upload/')) return url;
  if (/\/video\/upload\/[^/]*\beo_\d+/.test(url)) return url;
  return url.replace('/video/upload/', `/video/upload/so_0,eo_${cap}/`);
}

function resolveUploadFilename(file: Blob, kind: 'image' | 'video' | 'audio' | 'file'): string {
  const existingName = (file as File).name;
  if (typeof existingName === 'string' && existingName.trim() && existingName.includes('.')) {
    return existingName.trim().slice(0, 120);
  }
  const mime = (file.type || '').toLowerCase();
  if (kind === 'image') {
    if (mime.includes('webp')) return 'upload.webp';
    if (mime.includes('png')) return 'upload.png';
    if (mime.includes('gif')) return 'upload.gif';
    return 'upload.jpg';
  }
  if (kind === 'audio') {
    if (mime.includes('mp3') || mime.includes('mpeg')) return 'audio.mp3';
    if (mime.includes('mp4') || mime.includes('m4a')) return 'audio.m4a';
    if (mime.includes('ogg')) return 'audio.ogg';
    return 'audio.webm';
  }
  if (kind === 'file') {
    return typeof existingName === 'string' && existingName.trim() ? existingName.trim().slice(0, 120) : 'document.bin';
  }
  if (mime.includes('webm')) return 'video.webm';
  if (mime.includes('quicktime') || mime.includes('mov')) return 'video.mov';
  return 'video.mp4';
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read media file.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('File read error.'));
    reader.readAsDataURL(blob);
  });
}

export const COVER_FIXED_WIDTH = 1200;
export const COVER_FIXED_HEIGHT = 360;

export function computeCoverCropRect(
  srcWidth: number,
  srcHeight: number,
  targetWidth = COVER_FIXED_WIDTH,
  targetHeight = COVER_FIXED_HEIGHT,
): { sx: number; sy: number; sWidth: number; sHeight: number } {
  const safeW = Math.max(1, srcWidth);
  const safeH = Math.max(1, srcHeight);
  const srcAspect = safeW / safeH;
  const targetAspect = targetWidth / targetHeight;

  if (srcAspect > targetAspect) {
    const sHeight = safeH;
    const sWidth = Math.round(safeH * targetAspect);
    const sx = Math.max(0, Math.round((safeW - sWidth) / 2));
    return { sx, sy: 0, sWidth, sHeight };
  }

  const sWidth = safeW;
  const sHeight = Math.round(safeW / targetAspect);
  const sy = Math.max(0, Math.round((safeH - sHeight) / 2));
  return { sx: 0, sy, sWidth, sHeight };
}

export function computeInteractiveCoverCropRect(params: {
  natWidth: number;
  natHeight: number;
  frameWidth: number;
  frameHeight: number;
  zoom: number;
  panX: number;
  panY: number;
}): {
  sx: number;
  sy: number;
  sWidth: number;
  sHeight: number;
  dispW: number;
  dispH: number;
  clampedPanX: number;
  clampedPanY: number;
} {
  const natW = Math.max(1, params.natWidth);
  const natH = Math.max(1, params.natHeight);
  const frameW = Math.max(1, params.frameWidth);
  const frameH = Math.max(1, params.frameHeight);
  const zoom = Math.min(4, Math.max(1, Number.isFinite(params.zoom) ? params.zoom : 1));

  const baseScale = Math.max(frameW / natW, frameH / natH);
  const effectiveScale = baseScale * zoom;
  const dispW = natW * effectiveScale;
  const dispH = natH * effectiveScale;

  const maxPanX = Math.max(0, (dispW - frameW) / 2);
  const maxPanY = Math.max(0, (dispH - frameH) / 2);
  const clampedPanX = Math.min(maxPanX, Math.max(-maxPanX, params.panX));
  const clampedPanY = Math.min(maxPanY, Math.max(-maxPanY, params.panY));

  const imgLeft = (frameW - dispW) / 2 + clampedPanX;
  const imgTop = (frameH - dispH) / 2 + clampedPanY;

  const rawSWidth = frameW / effectiveScale;
  const rawSHeight = frameH / effectiveScale;
  const sWidth = Math.min(natW, Math.max(1, Math.round(rawSWidth)));
  const sHeight = Math.min(natH, Math.max(1, Math.round(rawSHeight)));
  const sx = Math.min(Math.max(0, natW - sWidth), Math.max(0, Math.round(-imgLeft / effectiveScale)));
  const sy = Math.min(Math.max(0, natH - sHeight), Math.max(0, Math.round(-imgTop / effectiveScale)));

  return {
    sx,
    sy,
    sWidth,
    sHeight,
    dispW,
    dispH,
    clampedPanX,
    clampedPanY,
  };
}

export async function renderCroppedCoverBlob(params: {
  image: HTMLImageElement;
  frameWidth: number;
  frameHeight: number;
  zoom: number;
  panX: number;
  panY: number;
  targetWidth?: number;
  targetHeight?: number;
  quality?: number;
}): Promise<Blob> {
  const targetWidth = params.targetWidth ?? COVER_FIXED_WIDTH;
  const targetHeight = params.targetHeight ?? COVER_FIXED_HEIGHT;
  const quality = params.quality ?? 0.88;

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');

  const crop = computeInteractiveCoverCropRect({
    natWidth: params.image.naturalWidth || params.image.width || targetWidth,
    natHeight: params.image.naturalHeight || params.image.height || targetHeight,
    frameWidth: params.frameWidth,
    frameHeight: params.frameHeight,
    zoom: params.zoom,
    panX: params.panX,
    panY: params.panY,
  });

  ctx.drawImage(params.image, crop.sx, crop.sy, crop.sWidth, crop.sHeight, 0, 0, targetWidth, targetHeight);

  const blob = await new Promise<Blob | null>((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((b) => resolve(b), 'image/webp', quality);
    } else {
      resolve(null);
    }
  });
  if (blob && blob.size > 0) return blob;

  let dataUrl = canvas.toDataURL('image/webp', quality);
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  const res = await fetch(dataUrl);
  return await res.blob();
}

export const AVATAR_FIXED_SIZE = 512;

export async function renderCroppedAvatarBlob(params: {
  image: HTMLImageElement;
  frameSize: number;
  zoom: number;
  panX: number;
  panY: number;
  targetSize?: number;
  quality?: number;
}): Promise<Blob> {
  const targetSize = params.targetSize ?? AVATAR_FIXED_SIZE;
  return await renderCroppedCoverBlob({
    image: params.image,
    frameWidth: params.frameSize,
    frameHeight: params.frameSize,
    zoom: params.zoom,
    panX: params.panX,
    panY: params.panY,
    targetWidth: targetSize,
    targetHeight: targetSize,
    quality: params.quality ?? 0.9,
  });
}

export async function prepareFixedCoverImageBlob(
  file: Blob,
  targetWidth = COVER_FIXED_WIDTH,
  targetHeight = COVER_FIXED_HEIGHT,
  quality = 0.86,
): Promise<Blob> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid cover image file.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    const { sx, sy, sWidth, sHeight } = computeCoverCropRect(
      img.naturalWidth || img.width || targetWidth,
      img.naturalHeight || img.height || targetHeight,
      targetWidth,
      targetHeight,
    );
    ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise<Blob | null>((resolve) => {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob((b) => resolve(b), 'image/webp', quality);
      } else {
        resolve(null);
      }
    });
    if (blob && blob.size > 0) return blob;

    let dataUrl = canvas.toDataURL('image/webp', quality);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }
    const res = await fetch(dataUrl);
    return await res.blob();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function compressImageToDataUrl(file: Blob, maxWidth = 1080, quality = 0.78): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image file.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxWidth / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round((img.width || maxWidth) * scale));
    const height = Math.max(1, Math.round((img.height || maxWidth) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return await blobToBase64(file);
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/webp', quality);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function captureVideoThumbnail(videoEl: HTMLVideoElement): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = videoEl.videoWidth || 640;
  canvas.height = videoEl.videoHeight || 360;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}

export async function readMediaDurationSec(file: Blob, kind: 'video' | 'audio'): Promise<number | null> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  const objectUrl = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const el = document.createElement(kind);
    el.preload = 'metadata';
    let settled = false;
    const finish = (val: number | null) => {
      if (settled) return;
      settled = true;
      el.onloadedmetadata = null;
      el.onerror = null;
      clearTimeout(timer);
      URL.revokeObjectURL(objectUrl);
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), 4500);
    el.onloadedmetadata = () => {
      const dur = Number(el.duration);
      finish(Number.isFinite(dur) && dur > 0 ? dur : null);
    };
    el.onerror = () => finish(null);
    el.src = objectUrl;
  });
}

export function validateMediaFile(file: Blob, kind: 'image' | 'video' | 'audio' | 'file'): void {
  if (kind === 'image' && file.size > MAX_CLIENT_IMAGE_BYTES) {
    throw new Error('Photo exceeds the 9 MB maximum limit.');
  }
  if (kind === 'video' && file.size > MAX_CLIENT_VIDEO_BYTES) {
    throw new Error('Video exceeds the 90 MB maximum limit.');
  }
  if (kind === 'audio' && file.size > MAX_CLIENT_AUDIO_BYTES) {
    throw new Error('Audio exceeds the 9 MB maximum limit.');
  }
  if (kind === 'file' && file.size > MAX_CLIENT_FILE_BYTES) {
    throw new Error('File exceeds the 20 MB maximum limit.');
  }
}

async function uploadToCloudinary(
  file: Blob,
  kind: 'image' | 'video' | 'audio' | 'file',
  sig: Required<Pick<MediaSignatureResponse, 'cloudName' | 'apiKey' | 'timestamp' | 'signature' | 'folder'>> & {
    transformation?: string;
  },
  resourceType: 'image' | 'video' | 'raw' | 'auto',
  onProgress?: (percent: number) => void,
): Promise<string> {
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(sig.cloudName)}/${resourceType}/upload`;
  const form = new FormData();
  form.append('file', file, resolveUploadFilename(file, kind));
  form.append('api_key', sig.apiKey);
  form.append('timestamp', String(sig.timestamp));
  form.append('signature', sig.signature);
  form.append('folder', sig.folder);
  if (sig.transformation) {
    form.append('transformation', sig.transformation);
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.timeout = kind === 'video' ? 120_000 : 45_000;
    const unregister = registerManagedXhr(xhr);
    xhr.open('POST', endpoint, true);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      unregister();
      try {
        const parsed = JSON.parse(xhr.responseText) as { secure_url?: string; error?: { message?: string } };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.secure_url) {
          onProgress?.(100);
          resolve(parsed.secure_url);
        } else {
          reject(new Error(parsed.error?.message || `Cloudinary upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error('Invalid media upload server response.'));
      }
    };

    xhr.onerror = () => {
      unregister();
      reject(new Error('Network error during media upload.'));
    };
    xhr.onabort = () => {
      unregister();
      reject(new Error('Upload cancelled — internet connection interrupted.'));
    };
    xhr.ontimeout = () => {
      unregister();
      reject(new Error('Upload timed out. Please retry when connection is stable.'));
    };
    xhr.send(form);
  });
}

export async function uploadMediaFile(
  file: Blob,
  kind: 'image' | 'video' | 'audio' | 'file',
  options: MediaUploadOptions,
): Promise<MediaUploadResult> {
  if (!isAppOnline()) {
    throw new Error('No Internet — Upload cancelled to prevent queued duplicate requests.');
  }
  validateMediaFile(file, kind);

  const resourceType = options.resourceType ?? (kind === 'image' ? 'image' : kind === 'file' ? 'raw' : 'video');
  options.onProgress?.(8);

  let preparedBlob: Blob = file;
  if (kind === 'image' && !options.skipImageResize && file.size > 140 * 1024) {
    try {
      const { maxWidth, quality } = getUploadCompressionSettings();
      const compressedDataUrl = await compressImageToDataUrl(file, maxWidth, quality);
      const res = await fetch(compressedDataUrl);
      preparedBlob = await res.blob();
    } catch {
      preparedBlob = file;
    }
  }

  // Strictly enforce max video duration per destination (Story 30s, Reel 60s, Video Post 120s)
  const effectiveMaxDurationSec =
    kind === 'video' ? (options.maxDurationSec ?? resolveMaxVideoDurationSec(options.folder)) : null;
  let measuredDurationSec: number | null = null;
  let needsAutoTrim = false;
  if (kind === 'video' && effectiveMaxDurationSec) {
    measuredDurationSec = await readMediaDurationSec(file, 'video');
    if (measuredDurationSec !== null && measuredDurationSec > effectiveMaxDurationSec + 0.25) {
      needsAutoTrim = true;
    }
  }

  const requestSign = async (withTrim: boolean): Promise<MediaSignatureResponse> => {
    let lastSignError = '';
    let sigResult: MediaSignatureResponse | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        sigResult = await apiFetch<MediaSignatureResponse>('/api/media-sign', {
          method: 'POST',
          body: JSON.stringify({
            folder: options.folder,
            resourceType,
            ...(withTrim && effectiveMaxDurationSec ? { trimToDurationSec: effectiveMaxDurationSec } : {}),
          }),
        });
        lastSignError = '';
        break;
      } catch (err) {
        const status = (err as { status?: number })?.status;
        lastSignError = err instanceof Error ? err.message : String(err || '');
        const isTransientGateway = status === 502 || status === 503 || status === 504 || status === 408;
        if (attempt === 0 && isTransientGateway) {
          await new Promise((r) => setTimeout(r, 650));
          continue;
        }
        break;
      }
    }

    if (lastSignError) {
      throw new Error(`Cloudinary sign error: ${lastSignError}`);
    }
    if (
      !sigResult ||
      !sigResult.configured ||
      !sigResult.cloudName ||
      !sigResult.apiKey ||
      !sigResult.timestamp ||
      !sigResult.signature ||
      !sigResult.folder
    ) {
      throw new Error(
        'Cloudinary is not configured on the server. All photos, stories, videos, and reels require Cloudinary.',
      );
    }
    return sigResult;
  };

  let sig = await requestSign(needsAutoTrim);
  let rawSecureUrl: string;
  try {
    rawSecureUrl = await uploadToCloudinary(
      preparedBlob,
      kind,
      {
        cloudName: sig.cloudName!,
        apiKey: sig.apiKey!,
        timestamp: sig.timestamp!,
        signature: sig.signature!,
        folder: sig.folder!,
        transformation: sig.transformation,
      },
      resourceType,
      options.onProgress,
    );
  } catch (err) {
    // If Cloudinary rejects the incoming transformation (e.g. mobile codec), retry cleanly and enforce trim via delivery URL
    if (sig.transformation) {
      sig = await requestSign(false);
      rawSecureUrl = await uploadToCloudinary(
        preparedBlob,
        kind,
        {
          cloudName: sig.cloudName!,
          apiKey: sig.apiKey!,
          timestamp: sig.timestamp!,
          signature: sig.signature!,
          folder: sig.folder!,
        },
        resourceType,
        options.onProgress,
      );
    } else {
      throw err;
    }
  }

  const shouldTrimUrl = Boolean(effectiveMaxDurationSec && (needsAutoTrim || measuredDurationSec === null));
  const finalUrl =
    shouldTrimUrl && effectiveMaxDurationSec
      ? applyCloudinaryVideoTrimUrl(rawSecureUrl, effectiveMaxDurationSec)
      : rawSecureUrl;
  return {
    url: finalUrl,
    provider: 'cloudinary',
    bytes: preparedBlob.size,
    ...(shouldTrimUrl && effectiveMaxDurationSec ? { trimmedToSec: effectiveMaxDurationSec } : {}),
  };
}
