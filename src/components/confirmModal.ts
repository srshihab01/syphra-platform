import { t } from '../i18n/i18n';
import { openBottomSheet, closeBottomSheet, registerSheetCloseHandler } from './bottomSheet';

export interface ConfirmSheetOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  danger?: boolean;
}

export function openConfirmSheet(options: ConfirmSheetOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const titleEl = document.getElementById('confirm-sheet-title');
    const msgEl = document.getElementById('confirm-sheet-message');
    const confirmBtn = document.getElementById('confirm-sheet-confirm-btn') as HTMLButtonElement | null;
    const cancelBtn = document.getElementById('confirm-sheet-cancel-btn') as HTMLButtonElement | null;
    const sheetEl = document.getElementById('sheet-confirm-dialog');

    if (!titleEl || !msgEl || !confirmBtn || !cancelBtn || !sheetEl) {
      resolve(false);
      return;
    }

    titleEl.textContent = t(options.title);
    msgEl.textContent = t(options.message);
    confirmBtn.textContent = t(options.confirmLabel ?? 'Confirm');
    cancelBtn.textContent = t(options.cancelLabel ?? 'Cancel');
    const isDanger = Boolean(options.danger ?? options.destructive);
    confirmBtn.className = isDanger
      ? 'flex-1 py-3 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white transition'
      : 'flex-1 py-3 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition';

    let settled = false;
    const finish = (value: boolean, fromCloseHandler = false) => {
      if (settled) return;
      settled = true;
      if (!fromCloseHandler) {
        closeBottomSheet('sheet-confirm-dialog');
      }
      resolve(value);
    };

    registerSheetCloseHandler('sheet-confirm-dialog', () => {
      finish(false, true);
    });

    confirmBtn.onclick = () => finish(true);
    cancelBtn.onclick = () => finish(false);

    openBottomSheet('sheet-confirm-dialog');
  });
}
