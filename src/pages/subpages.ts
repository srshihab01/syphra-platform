import { addDoc, collection, getDocs, limit, orderBy, query, serverTimestamp, where } from 'firebase/firestore';
import { appState } from '../app/state';
import { firestore } from '../firebase/client';
import { syncAllCustomSelectLabels } from '../components/customSelect';
import { showToast } from '../components/toast';
import { apiFetch } from '../services/api';
import { SOCIAL_LINKS } from '../navigation/socialConfig';
import type { SubPage } from '../types/models';
import { requireOnline, runLockedAction } from '../utils/network';
import { escapeHtml, getRelativeTimeString } from '../utils/sanitize';

type InfoPageKey = Exclude<SubPage, 'notifications' | 'support' | 'report'>;

const INFO_PAGES: Record<InfoPageKey, { title: string; subtitle: string; sections: Array<{ heading: string; body: string }> }> = {
  about: {
    title: 'About Syphra',
    subtitle: 'Private Messenger & Social Platform',
    sections: [
      {
        heading: 'Our Mission',
        body: 'Syphra combines fast private messaging, voice notes, audio/video calling, stories, reels, and community spaces in a lightweight mobile-first web application.',
      },
      {
        heading: 'Architecture & Reliability',
        body: 'Built with TypeScript, real-time Firebase presence/chat synchronization, structured Cloud Firestore storage, and server-verified security endpoints.',
      },
    ],
  },
  contact: {
    title: 'Contact Us',
    subtitle: 'Reach the Syphra Team',
    sections: [
      {
        heading: 'Official Support Channel',
        body: 'For account assistance, verification questions, or abuse escalations, submit a request from the Support or Report screen inside the navigation drawer.',
      },
      {
        heading: 'Community Links',
        body: `Telegram: ${SOCIAL_LINKS.find((s) => s.id === 'telegram')?.url || 'https://t.me/sr_mods_OFC'}`,
      },
    ],
  },
  disclaimer: {
    title: 'Disclaimer',
    subtitle: 'Platform Usage & Liability Notice',
    sections: [
      {
        heading: 'User-Generated Content',
        body: 'Posts, stories, reels, group discussions, and direct messages are created by individual users. Syphra enforces community guidelines via moderation strikes and account enforcement.',
      },
      {
        heading: 'Service Availability',
        body: 'WebRTC calls and media delivery depend on network connectivity, browser media permissions, and third-party network conditions.',
      },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    subtitle: 'How Syphra Handles Your Data',
    sections: [
      {
        heading: 'Account & Profile Data',
        body: 'Your display name, username, avatar, and public posts are visible to other users. Private settings, active session logs, and security credentials are isolated and protected.',
      },
      {
        heading: 'Password & Security Protection',
        body: 'Chat Lock passwords and two-factor credentials are never stored in plaintext or localStorage; they are hashed and verified on the server.',
      },
    ],
  },
  terms: {
    title: 'Terms & Conditions',
    subtitle: 'Community Rules & Acceptable Use',
    sections: [
      {
        heading: 'Community Standards',
        body: 'Harassment, impersonation, spam, unauthorized scraping, and abusive messaging are strictly prohibited and may trigger automated warnings, temporary suspensions, or permanent bans.',
      },
      {
        heading: 'Account Integrity',
        body: 'Users are responsible for safeguarding their login passwords, 2FA passcodes, and Chat Lock passwords.',
      },
    ],
  },
};

export function openInfoPage(page: InfoPageKey): void {
  const screen = document.getElementById('screen-info-page');
  const titleEl = document.getElementById('info-page-title');
  const subtitleEl = document.getElementById('info-page-subtitle');
  const bodyEl = document.getElementById('info-page-body');

  const meta = INFO_PAGES[page];
  if (!screen || !titleEl || !subtitleEl || !bodyEl || !meta) return;

  titleEl.textContent = meta.title;
  subtitleEl.textContent = meta.subtitle;
  bodyEl.innerHTML = meta.sections
    .map(
      (s) => `
      <div class="p-4 rounded-2xl border border-[var(--sy-border)] bg-[var(--sy-surface)] space-y-1.5">
        <h3 class="text-xs font-extrabold uppercase tracking-wider text-blue-500">${escapeHtml(s.heading)}</h3>
        <p class="text-xs leading-relaxed text-[var(--sy-text-secondary)]">${escapeHtml(s.body)}</p>
      </div>`,
    )
    .join('');

  screen.classList.remove('hidden');
}

export function openSupportPage(): void {
  syncAllCustomSelectLabels();
  document.getElementById('screen-support')?.classList.remove('hidden');
  void loadMySupportTickets();
}

export async function loadMySupportTickets(): Promise<void> {
  const uid = appState.myData?.uid;
  const listEl = document.getElementById('support-tickets-list');
  if (!uid || !listEl) return;

  listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">Loading tickets...</p>`;
  try {
    const q = query(
      collection(firestore, 'support_tickets'),
      where('uid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(15),
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">No support requests submitted yet.</p>`;
      return;
    }
    listEl.innerHTML = snap.docs
      .map((d) => {
        const data = d.data() as { subject: string; category: string; message: string; status: string; createdAt: unknown };
        return `
          <div class="p-3.5 rounded-2xl border border-[var(--sy-border)] bg-[var(--sy-surface)] space-y-1">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold text-[var(--sy-text)] truncate">${escapeHtml(data.subject)}</span>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-600/15 text-blue-500 uppercase">${escapeHtml(data.status)}</span>
            </div>
            <p class="text-[11px] text-[var(--sy-text-secondary)] break-words">${escapeHtml(data.message)}</p>
            <p class="text-[10px] text-[var(--sy-text-muted)]">${escapeHtml(data.category)} • ${escapeHtml(getRelativeTimeString(data.createdAt))}</p>
          </div>`;
      })
      .join('');
  } catch (err) {
    console.warn('Support ticket fetch error:', err);
    listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center py-4">Unable to load previous tickets right now.</p>`;
  }
}

export async function submitSupportTicket(): Promise<void> {
  if (!requireOnline()) return;
  const uid = appState.myData?.uid;
  if (!uid) return;

  const subjectInput = document.getElementById('support-subject-input') as HTMLInputElement | null;
  const categorySelect = document.getElementById('support-category-select') as HTMLInputElement | null;
  const msgInput = document.getElementById('support-message-input') as HTMLTextAreaElement | null;
  const submitBtn = document.getElementById('btn-submit-support') as HTMLButtonElement | null;

  const subject = subjectInput?.value.trim() ?? '';
  const category = categorySelect?.value ?? 'general';
  const message = msgInput?.value.trim() ?? '';

  if (subject.length < 3 || message.length < 8) {
    showToast('Please enter a subject and detailed message.', 'warning');
    return;
  }

  await runLockedAction('subpage:support', async () => {
    if (submitBtn) submitBtn.disabled = true;
    try {
      await addDoc(collection(firestore, 'support_tickets'), {
        uid,
        subject: subject.slice(0, 120),
        category,
        message: message.slice(0, 1500),
        status: 'open',
        createdAt: serverTimestamp(),
      });
      if (subjectInput) subjectInput.value = '';
      if (msgInput) msgInput.value = '';
      showToast('Support request submitted!', 'success');
      await loadMySupportTickets();
    } catch (err) {
      console.error('Support submit failed:', err);
      showToast('Failed to submit support ticket.', 'error');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

export function openReportPage(prefillType?: string, prefillTargetId?: string): void {
  const screen = document.getElementById('screen-report');
  const typeSelect = document.getElementById('report-target-type') as HTMLInputElement | null;
  const targetInput = document.getElementById('report-target-id') as HTMLInputElement | null;
  if (typeSelect && prefillType) typeSelect.value = prefillType;
  if (targetInput && prefillTargetId) targetInput.value = prefillTargetId;
  syncAllCustomSelectLabels();
  screen?.classList.remove('hidden');
}

export async function submitUserReport(): Promise<void> {
  if (!requireOnline()) return;
  const uid = appState.myData?.uid;
  if (!uid) return;

  const typeEl = document.getElementById('report-target-type') as HTMLInputElement | null;
  const targetEl = document.getElementById('report-target-id') as HTMLInputElement | null;
  const reasonEl = document.getElementById('report-reason-select') as HTMLInputElement | null;
  const detailsEl = document.getElementById('report-details-input') as HTMLTextAreaElement | null;
  const btn = document.getElementById('btn-submit-report') as HTMLButtonElement | null;

  const targetType = (typeEl?.value ?? 'user') as 'user' | 'post' | 'message' | 'group' | 'bug';
  const targetId = targetEl?.value.trim() ?? '';
  const reason = reasonEl?.value ?? 'harassment';
  const details = detailsEl?.value.trim() ?? '';

  if (!targetId || details.length < 6) {
    showToast('Please enter target ID/username and details.', 'warning');
    return;
  }

  await runLockedAction('subpage:report', async () => {
    if (btn) btn.disabled = true;
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          targetType,
          targetId,
          reason,
          details,
        }),
      });
      if (targetEl) targetEl.value = '';
      if (detailsEl) detailsEl.value = '';
      showToast('Report submitted for moderation review.', 'success');
      document.getElementById('screen-report')?.classList.add('hidden');
      appState.activeSubPage = null;
    } catch {
      // Fallback direct Firestore create if backend is offline/unconfigured
      try {
        await addDoc(collection(firestore, 'reports'), {
          reporterUid: uid,
          targetType,
          targetId: targetId.slice(0, 128),
          reason,
          details: details.slice(0, 1500),
          status: 'open',
          createdAt: serverTimestamp(),
        });
        if (targetEl) targetEl.value = '';
        if (detailsEl) detailsEl.value = '';
        showToast('Report submitted successfully.', 'success');
        document.getElementById('screen-report')?.classList.add('hidden');
        appState.activeSubPage = null;
      } catch (err) {
        console.error('Report submission failed:', err);
        showToast('Failed to submit report.', 'error');
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}
