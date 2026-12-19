import { apiFetch } from '../services/api';
import { isAppOnline, registerManagedXhr } from './network';

export interface MediaSignatureResponse {
  configured: boolean;
  cloudName?: string;
  apiKey?: string;
  timestamp?: number;
  signature?: string;
  folder?: string;
  resourceType?: 'image' | 'video' | 'raw' | 'auto';
}

export interface MediaUploadOptions {
  folder: 'syphra/avatars' | 'syphra/covers' | 'syphra/posts' | 'syphra/reels' | 'syphra/stories' | 'syphra/chat' | 'syphra/groups' | 'syphra/themes';
  resourceType?: 'image' | 'video' | 'auto';
  onProgress?: (percent: number) => void;
  maxFallbackBytes?: number;
  skipImageResize?: boolean;
}

export interface MediaUploadResult {
  url: string;
  provider: 'cloudinary' | 'compressed-inline';
  bytes: number;
}

const MAX_CLIENT_VIDEO_BYTES = 25 * 1024 * 1024;
const MAX_CLIENT_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_SPARK_FALLBACK_BYTES = 380 * 1024;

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

export function validateMediaFile(file: Blob, kind: 'image' | 'video' | 'audio'): void {
  if (kind === 'image' && file.size > MAX_CLIENT_IMAGE_BYTES) {
    throw new Error('Image exceeds 10 MB limit.');
  }
  if (kind === 'video' && file.size > MAX_CLIENT_VIDEO_BYTES) {
    throw new Error('Video exceeds 25 MB limit.');
  }
  if (kind === 'audio' && file.size > 5 * 1024 * 1024) {
    throw new Error('Audio exceeds 5 MB limit.');
  }
}

async function uploadToCloudinary(
  file: Blob,
  sig: Required<Pick<MediaSignatureResponse, 'cloudName' | 'apiKey' | 'timestamp' | 'signature' | 'folder'>>,
  resourceType: 'image' | 'video' | 'auto',
  onProgress?: (percent: number) => void,
): Promise<string> {
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(sig.cloudName)}/${resourceType}/upload`;
  const form = new FormData();
  form.append('file', file);
  form.append('api_key', sig.apiKey);
  form.append('timestamp', String(sig.timestamp));
  form.append('signature', sig.signature);
  form.append('folder', sig.folder);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.timeout = 45_000;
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
  kind: 'image' | 'video' | 'audio',
  options: MediaUploadOptions,
): Promise<MediaUploadResult> {
  if (!isAppOnline()) {
    throw new Error('No Internet — Upload cancelled to prevent queued duplicate requests.');
  }
  validateMediaFile(file, kind);

  const resourceType = options.resourceType ?? (kind === 'image' ? 'image' : 'video');
  options.onProgress?.(8);

  let preparedBlob: Blob = file;
  if (kind === 'image' && !options.skipImageResize && file.size > 220 * 1024) {
    try {
      const compressedDataUrl = await compressImageToDataUrl(file, 1080, 0.8);
      const res = await fetch(compressedDataUrl);
      preparedBlob = await res.blob();
    } catch {
      preparedBlob = file;
    }
  }

  let cloudinaryErrorMessage = '';
  let cloudinaryWasConfigured = false;
  try {
    const sig = await apiFetch<MediaSignatureResponse>('/api/media-sign', {
      method: 'POST',
      body: JSON.stringify({
        folder: options.folder,
        resourceType,
      }),
    });

    if (
      sig.configured &&
      sig.cloudName &&
      sig.apiKey &&
      sig.timestamp &&
      sig.signature &&
      sig.folder
    ) {
      cloudinaryWasConfigured = true;
      const secureUrl = await uploadToCloudinary(
        preparedBlob,
        {
          cloudName: sig.cloudName,
          apiKey: sig.apiKey,
          timestamp: sig.timestamp,
          signature: sig.signature,
          folder: sig.folder,
        },
        resourceType,
        options.onProgress,
      );
      return { url: secureUrl, provider: 'cloudinary', bytes: preparedBlob.size };
    }
  } catch (err) {
    cloudinaryErrorMessage = err instanceof Error ? err.message : String(err || '');
    console.warn('Signed Cloudinary upload unavailable, evaluating Spark-safe fallback:', err);
  }

  // If Cloudinary is already configured and the actual upload failed, surface the real Cloudinary reason immediately
  if (cloudinaryWasConfigured && cloudinaryErrorMessage) {
    throw new Error(cloudinaryErrorMessage);
  }

  const maxBytes = options.maxFallbackBytes ?? MAX_SPARK_FALLBACK_BYTES;
  if (kind === 'image') {
    const compressed = await compressImageToDataUrl(preparedBlob, 800, 0.72);
    if (compressed.length <= maxBytes * 1.4) {
      options.onProgress?.(100);
      return { url: compressed, provider: 'compressed-inline', bytes: compressed.length };
    }
    const smaller = await compressImageToDataUrl(preparedBlob, 560, 0.62);
    if (smaller.length <= maxBytes * 1.4) {
      options.onProgress?.(100);
      return { url: smaller, provider: 'compressed-inline', bytes: smaller.length };
    }
  }

  if (preparedBlob.size <= maxBytes) {
    const dataUrl = await blobToBase64(preparedBlob);
    options.onProgress?.(100);
    return { url: dataUrl, provider: 'compressed-inline', bytes: preparedBlob.size };
  }

  if (cloudinaryErrorMessage) {
    throw new Error(`Upload service error: ${cloudinaryErrorMessage}`);
  }

  throw new Error(
    'Large video/audio uploads require Cloudinary Free-Tier keys in server environment variables to protect your Firebase Spark quota.',
  );
}
