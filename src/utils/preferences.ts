export type AutoDownloadRule = 'Wi-Fi Only' | 'Always' | 'Never';
export type UploadQualityMode = 'HD Quality' | 'Standard' | 'Data Saver';
export type AppFontSize = 'small' | 'medium' | 'large';

export const APP_VERSION = '1.0.0';

function readStorage(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, value);
  } catch {
    // ignore storage quota errors
  }
}

export function isNotifAlertsEnabled(): boolean {
  return readStorage('syphra_notif_alerts') !== 'false';
}

export function isNotifSoundsEnabled(): boolean {
  return readStorage('syphra_notif_sounds') !== 'false';
}

export function isReadReceiptsEnabled(): boolean {
  return readStorage('syphra_read_receipts') !== 'false';
}

export function isEnterSendsEnabled(): boolean {
  return readStorage('syphra_enter_sends') !== 'false';
}

export function isDataSaverEnabled(): boolean {
  return readStorage('syphra_data_saver') === 'true';
}

export function getAutoDownloadRule(): AutoDownloadRule {
  const val = readStorage('syphra_auto_download_rule');
  if (val === 'Always' || val === 'Never' || val === 'Wi-Fi Only') return val;
  return 'Wi-Fi Only';
}

export function shouldAutoPreloadMedia(): boolean {
  if (isDataSaverEnabled()) return false;
  const rule = getAutoDownloadRule();
  if (rule === 'Never') return false;
  if (rule === 'Always') return true;
  // Wi-Fi Only check using Network Information API when available
  if (typeof navigator !== 'undefined') {
    const conn = (navigator as unknown as {
      connection?: { type?: string; effectiveType?: string; saveData?: boolean };
    }).connection;
    if (conn?.saveData) return false;
    if (conn?.type && conn.type !== 'wifi' && conn.type !== 'ethernet' && conn.type !== 'unknown') {
      return false;
    }
    if (conn?.effectiveType === '2g' || conn?.effectiveType === 'slow-2g') {
      return false;
    }
  }
  return true;
}

export function getUploadQualityMode(): UploadQualityMode {
  const val = readStorage('syphra_upload_quality');
  if (val === 'HD Quality' || val === 'Standard' || val === 'Data Saver') return val;
  return 'HD Quality';
}

export function getUploadCompressionSettings(): { maxWidth: number; quality: number } {
  if (isDataSaverEnabled()) {
    return { maxWidth: 720, quality: 0.64 };
  }
  const mode = getUploadQualityMode();
  if (mode === 'Data Saver') return { maxWidth: 720, quality: 0.65 };
  if (mode === 'Standard') return { maxWidth: 960, quality: 0.76 };
  return { maxWidth: 1280, quality: 0.86 };
}

export function getAppFontSize(): AppFontSize {
  const val = readStorage('syphra_font_size');
  if (val === 'small' || val === 'large' || val === 'medium') return val;
  return 'medium';
}

export function applyAppFontSize(size?: AppFontSize): AppFontSize {
  const resolved = size ?? getAppFontSize();
  writeStorage('syphra_font_size', resolved);
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.classList.remove('sy-font-sm', 'sy-font-md', 'sy-font-lg');
    document.documentElement.classList.add(
      resolved === 'small' ? 'sy-font-sm' : resolved === 'large' ? 'sy-font-lg' : 'sy-font-md',
    );
  }
  return resolved;
}
