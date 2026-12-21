import { closeBottomSheet, openBottomSheet } from './bottomSheet';
import { escapeHtml } from '../utils/sanitize';

export interface CustomSelectOption {
  value: string;
  label: string;
  description?: string;
}

export interface CustomSelectConfig {
  inputId: string;
  title: string;
  options: CustomSelectOption[];
  onSelect?: (value: string) => void | Promise<void>;
}

const CUSTOM_SELECT_CONFIGS: Record<string, CustomSelectConfig> = {
  'support-category-select': {
    inputId: 'support-category-select',
    title: 'Support Category',
    options: [
      { value: 'general', label: 'General Assistance' },
      { value: 'account', label: 'Account & Login' },
      { value: 'security', label: 'Security Concern' },
      { value: 'verification', label: 'Blue Tick Inquiry' },
    ],
  },
  'report-target-type': {
    inputId: 'report-target-type',
    title: 'Target Type',
    options: [
      { value: 'user', label: 'User Profile' },
      { value: 'post', label: 'Post or Reel' },
      { value: 'message', label: 'Chat Message' },
      { value: 'group', label: 'Group' },
      { value: 'bug', label: 'Technical Bug' },
    ],
  },
  'report-reason-select': {
    inputId: 'report-reason-select',
    title: 'Report Reason',
    options: [
      { value: 'harassment', label: 'Harassment or Bullying' },
      { value: 'spam', label: 'Spam or Scam' },
      { value: 'impersonation', label: 'Impersonation' },
      { value: 'unsafe_content', label: 'Unsafe Content' },
      { value: 'bug', label: 'App Issue / Bug' },
    ],
  },
  'privacy-following-visibility': {
    inputId: 'privacy-following-visibility',
    title: 'Following List Visibility',
    options: [
      { value: 'public', label: 'Public', description: 'Everyone can view who you follow' },
      { value: 'contacts', label: 'Contacts', description: 'Only your chats & followers can see' },
      { value: 'private', label: 'Private', description: 'Only you can view your following list' },
    ],
  },
  'privacy-posts-visibility': {
    inputId: 'privacy-posts-visibility',
    title: 'Profile Posts Visibility',
    options: [
      { value: 'public', label: 'Public', description: 'Anyone can view your photos & videos' },
      { value: 'contacts', label: 'Contacts', description: 'Only contacts can view profile posts' },
      { value: 'private', label: 'Private', description: 'Only you can view profile posts' },
    ],
  },
  'privacy-phone-visibility': {
    inputId: 'privacy-phone-visibility',
    title: 'Mobile Number Visibility',
    options: [
      { value: 'private', label: 'Hidden', description: 'Your mobile number is hidden from others' },
      { value: 'contacts', label: 'Contacts', description: 'Only your chats & followers can see it' },
      { value: 'public', label: 'Public', description: 'Everyone can view your mobile number' },
    ],
  },
  'privacy-email-visibility': {
    inputId: 'privacy-email-visibility',
    title: 'Email Visibility',
    options: [
      { value: 'private', label: 'Hidden', description: 'Your email address is hidden from others' },
      { value: 'contacts', label: 'Contacts', description: 'Only your chats & followers can see it' },
      { value: 'public', label: 'Public', description: 'Everyone can view your email address' },
    ],
  },
  'post-visibility-select': {
    inputId: 'post-visibility-select',
    title: 'Post Audience',
    options: [
      { value: 'public', label: 'Public', description: 'Everyone on Syphra can see this post' },
      { value: 'contacts', label: 'Contacts', description: 'Only users in your chat list can see' },
      { value: 'private', label: 'Only Me', description: 'Only you can see this post' },
    ],
  },
};

let activeSelectInputId: string | null = null;
const selectChangeHooks = new Map<string, (value: string) => void | Promise<void>>();

export function registerCustomSelectHandler(inputId: string, handler: (value: string) => void | Promise<void>): void {
  selectChangeHooks.set(inputId, handler);
}

export function setCustomSelectValue(inputId: string, value: string): void {
  const config = CUSTOM_SELECT_CONFIGS[inputId];
  const input = document.getElementById(inputId) as HTMLInputElement | null;
  const labelEl = document.getElementById(`${inputId}-label`);
  if (input) input.value = value;
  const match = config?.options.find((o) => o.value === value) || config?.options[0];
  if (labelEl && match) {
    labelEl.textContent = match.label;
  }
}

export function syncAllCustomSelectLabels(): void {
  Object.keys(CUSTOM_SELECT_CONFIGS).forEach((inputId) => {
    const input = document.getElementById(inputId) as HTMLInputElement | null;
    if (input) {
      setCustomSelectValue(inputId, input.value);
    }
  });
}

export function openCustomSelectSheet(inputId: string): void {
  const config = CUSTOM_SELECT_CONFIGS[inputId];
  const titleEl = document.getElementById('custom-select-sheet-title');
  const listEl = document.getElementById('custom-select-sheet-options');
  const inputEl = document.getElementById(inputId) as HTMLInputElement | null;
  if (!config || !titleEl || !listEl) return;

  activeSelectInputId = inputId;
  const currentVal = inputEl?.value || config.options[0]?.value || '';
  titleEl.textContent = config.title;

  listEl.innerHTML = config.options
    .map((opt) => {
      const selected = opt.value === currentVal;
      return `
        <button
          type="button"
          onclick="selectCustomOption('${escapeHtml(opt.value)}')"
          data-select-option="${escapeHtml(opt.value)}"
          class="w-full px-4 py-3.5 rounded-2xl flex items-center justify-between gap-3 text-left transition ${
            selected ? 'bg-blue-600/12 border border-blue-500/40' : 'hover:bg-[var(--sy-surface-muted)] border border-transparent'
          }"
        >
          <div class="min-w-0">
            <p class="text-sm font-bold ${selected ? 'text-blue-500' : 'text-[var(--sy-text)]'}">${escapeHtml(opt.label)}</p>
            ${opt.description ? `<p class="text-[11px] text-[var(--sy-text-muted)] mt-0.5">${escapeHtml(opt.description)}</p>` : ''}
          </div>
          <span class="w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
            selected ? 'border-blue-500 bg-blue-500/15' : 'border-[var(--sy-text-muted)]'
          }">
            ${selected ? '<span class="w-2.5 h-2.5 rounded-full bg-blue-500"></span>' : ''}
          </span>
        </button>`;
    })
    .join('');

  openBottomSheet('sheet-custom-select');
}

export function selectCustomOption(value: string): void {
  const inputId = activeSelectInputId;
  if (!inputId) return;
  setCustomSelectValue(inputId, value);
  closeBottomSheet('sheet-custom-select');

  const hook = selectChangeHooks.get(inputId) || CUSTOM_SELECT_CONFIGS[inputId]?.onSelect;
  if (hook) {
    void hook(value);
  }
  activeSelectInputId = null;
}
