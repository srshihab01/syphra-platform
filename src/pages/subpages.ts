import { addDoc, collection, getDocs, limit, orderBy, query, serverTimestamp, where } from 'firebase/firestore';
import { appState } from '../app/state';
import { firestore } from '../firebase/client';
import { syncAllCustomSelectLabels } from '../components/customSelect';
import { showToast } from '../components/toast';
import { apiFetch } from '../services/api';
import { DEFAULT_TELEGRAM_URL, getAppConfig, loadAppConfig } from '../services/appConfig';
import type { SubPage } from '../types/models';
import { requireOnline, runLockedAction } from '../utils/network';
import { escapeHtml, getRelativeTimeString, sanitizeUrl } from '../utils/sanitize';

type InfoPageKey = Exclude<SubPage, 'notifications' | 'support' | 'report'>;

interface PolicySection {
  number: string;
  heading: string;
  intro?: string;
  numbered?: string[];
  bullets?: string[];
  paragraphs?: string[];
}

interface PolicyPageMeta {
  headerTitle: string;
  headerSubtitle: string;
  docTitle: string;
  docTag: string;
  lastUpdated: string;
  introParagraphs: string[];
  sections: PolicySection[];
}

const INFO_PAGES: Record<InfoPageKey, PolicyPageMeta> = {
  about: {
    headerTitle: 'About',
    headerSubtitle: 'Platform overview & core capabilities',
    docTitle: 'ABOUT SYPHRA',
    docTag: 'Syphra • Official Platform Overview',
    lastUpdated: 'December 24, 2026',
    introParagraphs: [
      'Welcome to Syphra. Syphra is a modern social and communication platform designed for fast, clean, and reliable connection across devices.',
      'It brings direct messaging, View-Once photo and video sharing, voice notes, audio and video calls, stories, reels, public posts, and community groups together inside one streamlined experience.',
    ],
    sections: [
      {
        number: '01',
        heading: 'PLATFORM MISSION',
        numbered: [
          'Provide fast, lightweight, mobile-first communication without unnecessary clutter.',
          'Give creators and everyday users clean tools for sharing text posts, photos, videos, reels, and stories.',
          'Support open public sharing with short, readable links and rich social previews.',
        ],
      },
      {
        number: '02',
        heading: 'CORE INFRASTRUCTURE',
        bullets: [
          'Google Firebase Authentication, Realtime Database, and Cloud Firestore for real-time sync.',
          'Cloudinary media delivery for fast photo, video, and file optimization.',
          'Serverless API endpoints for OTP verification, security checks, and link previews.',
          'WebRTC technology for direct audio and video calling.',
        ],
      },
      {
        number: '03',
        heading: 'SECURITY & PRIVACY DESIGN',
        numbered: [
          'Two-Factor Authentication (2FA) and Chat Lock passcodes are hashed and validated server-side.',
          'Users can add an email address anytime and verify it with a 6-digit OTP code sent directly from Syphra.',
          'Account deletion requires password confirmation to prevent unauthorized removal.',
          'Private messages, restricted posts, phone numbers, and emails are never exposed on public preview pages.',
        ],
      },
      {
        number: '04',
        heading: 'PUBLIC SHARING & ACCESS',
        paragraphs: [
          'Public posts, reels, videos, photos, user profiles, and groups can be opened via short links even before signing in. Visitors see only approved public information, while private content remains protected.',
        ],
      },
    ],
  },
  contact: {
    headerTitle: 'Contact Us',
    headerSubtitle: 'Official Syphra Telegram channels',
    docTitle: 'CONTACT US',
    docTag: 'Syphra • Official Channels',
    lastUpdated: 'December 24, 2026',
    introParagraphs: [],
    sections: [],
  },
  disclaimer: {
    headerTitle: 'Disclaimer',
    headerSubtitle: 'Usage notice, limitations & liability',
    docTitle: 'DISCLAIMER',
    docTag: 'Syphra • Official Legal Policy',
    lastUpdated: 'December 24, 2026',
    introParagraphs: [
      'This Disclaimer applies to your access and use of Syphra, including all messaging tools, public feeds, reels, stories, groups, media uploads, and external links shared across the platform.',
      'By using Syphra, you acknowledge and accept the limitations described below.',
    ],
    sections: [
      {
        number: '01',
        heading: 'USER-GENERATED CONTENT',
        numbered: [
          'All posts, captions, comments, stories, reels, group descriptions, profile bios, files, and messages are created solely by individual users.',
          'Syphra does not endorse, verify, or guarantee the accuracy, completeness, or legality of any user-submitted content.',
          'Users are solely responsible for the content they publish or transmit through their accounts.',
        ],
      },
      {
        number: '02',
        heading: 'VIEW-ONCE & TEMPORARY MEDIA',
        numbered: [
          'View-Once photos/videos and expiring timers restrict standard replay within Syphra.',
          'No web or mobile platform can prevent recipients from capturing screenshots, screen recordings, or external photos.',
          'Please share sensitive or confidential media only with people you trust.',
        ],
      },
      {
        number: '03',
        heading: 'PROHIBITED RELIANCE & EXTERNAL LINKS',
        intro: 'Content on Syphra must not be relied upon as professional advice:',
        bullets: [
          'Posts and discussions do not constitute legal, financial, tax, or medical advice.',
          'External websites or Telegram links shared by users are outside Syphra’s control.',
          'Syphra is not responsible for the safety, accuracy, or privacy practices of third-party sites.',
        ],
      },
      {
        number: '04',
        heading: 'SERVICE AVAILABILITY & LIABILITY',
        numbered: [
          'Syphra relies on third-party networks and cloud providers (including Firebase, Cloudinary, and email relays) and is provided on an "as-is" and "as-available" basis.',
          'We do not guarantee uninterrupted, error-free, or permanently available service.',
          'To the maximum extent permitted by law, Syphra is not liable for indirect, incidental, consequential, or punitive damages resulting from platform use or outages.',
        ],
      },
    ],
  },
  privacy: {
    headerTitle: 'Privacy Policy',
    headerSubtitle: 'How your data is collected, used & protected',
    docTitle: 'PRIVACY POLICY',
    docTag: 'Syphra • Official Legal Policy',
    lastUpdated: 'December 24, 2026',
    introParagraphs: [
      'Welcome to Syphra. Your privacy matters to us. This Privacy Policy explains what information Syphra collects, how it is used, how it is protected, and the choices you control.',
      'By creating an account or accessing Syphra, you acknowledge that you have read and understood this Privacy Policy.',
    ],
    sections: [
      {
        number: '01',
        heading: 'INFORMATION WE COLLECT',
        bullets: [
          'Account details you supply such as name, username, phone number, email address, bio, and profile photo.',
          'Content you create, including posts, reels, stories, comments, group messages, direct messages, and uploaded media.',
          'Security metadata such as session device/browser info, sign-in timestamps, and verification status.',
          'Support requests, bug reports, and safety moderation submissions.',
        ],
      },
      {
        number: '02',
        heading: 'HOW WE USE YOUR INFORMATION',
        numbered: [
          'To authenticate accounts, deliver real-time messages, calls, notifications, and public feeds.',
          'To send 6-digit OTP verification codes for account emails, recovery emails, and password resets.',
          'To generate safe OpenGraph link previews for approved public posts, profiles, and groups.',
          'To detect abuse, prevent spam, enforce community rules, and improve platform reliability.',
        ],
      },
      {
        number: '03',
        heading: 'PUBLIC VS. PRIVATE DATA',
        numbered: [
          'Display names, usernames, avatars, bios, verified badges, and posts set to Public may be viewed by signed-in users and logged-out visitors opening share links.',
          'Direct messages, private groups, restricted posts, phone numbers, and email addresses are never exposed through public preview endpoints unless you explicitly allow public visibility.',
          'We never sell your personal information to advertisers or third-party data brokers.',
        ],
      },
      {
        number: '04',
        heading: 'DATA SECURITY & THIRD-PARTY SERVICES',
        bullets: [
          '2FA and Chat Lock passcodes are hashed and verified on secure servers — never stored in plaintext.',
          'Syphra uses Google Firebase, Cloudinary, and Brevo/Gmail SMTP strictly to operate core services.',
          'Lightweight local preferences (theme, language, font size, data saver, notification toggles) are stored on your device.',
        ],
      },
      {
        number: '05',
        heading: 'YOUR RIGHTS, EXPORT & DELETION',
        numbered: [
          'You may export your profile data and preferences anytime via Settings → Account → Export My Data.',
          'You may permanently delete your account via Settings → Account → Delete Account after confirming your account password.',
          'Syphra is intended strictly for users aged 13 and older. Accounts belonging to children under 13 will be removed upon report.',
        ],
      },
    ],
  },
  terms: {
    headerTitle: 'Terms & Conditions',
    headerSubtitle: 'Platform rules, usage conditions & guidelines',
    docTitle: 'TERMS & CONDITIONS',
    docTag: 'Syphra • Official Legal Policy',
    lastUpdated: 'December 24, 2026',
    introParagraphs: [
      'Welcome to Syphra. These Terms & Conditions govern your access to and use of the Syphra platform, including messaging, calling, posts, reels, stories, groups, public sharing, and related features.',
      'By creating an account, accessing the platform, or using any Syphra feature, you acknowledge that you have read, understood, and agreed to these Terms & Conditions.',
    ],
    sections: [
      {
        number: '01',
        heading: 'ACCOUNT REGISTRATION & ELIGIBILITY',
        numbered: [
          'Users must be at least 13 years old to register and use Syphra.',
          'Your profile identity and account information must be accurate and authentic.',
          'Each user is responsible for maintaining the confidentiality and security of their password, 2FA passcode, and Chat Lock passcode.',
          'Users must not impersonate others, create fraudulent accounts, or misuse another person’s identity.',
          'Any suspicious, unauthorized, or abusive account activity may result in temporary restrictions or account suspension.',
          'Users are responsible for all activities performed through their accounts.',
        ],
      },
      {
        number: '02',
        heading: 'CONTENT OWNERSHIP & SHARING',
        numbered: [
          'You retain full ownership of the original text, photos, videos, reels, and media you create on Syphra.',
          'By posting content, you grant Syphra a limited, non-exclusive license to host, optimize, display, and transmit that content solely to operate the platform.',
          'Public content shared via short links may be accessible to visitors without requiring an account.',
        ],
      },
      {
        number: '03',
        heading: 'PROHIBITED CONDUCT & CONTENT',
        intro: 'The following content and behavior are strictly prohibited:',
        bullets: [
          'Harassment, hate speech, threats, bullying, or targeted abuse.',
          'Malware, phishing links, viruses, or harmful software.',
          'Illegal products, services, or criminal activities.',
          'Unauthorized use of copyrighted or trademarked materials.',
          'Fraud, impersonation, misleading scams, or automated spam.',
          'Content designed to steal personal information or compromise account security.',
        ],
      },
      {
        number: '04',
        heading: 'MODERATION, TERMINATION & UPDATES',
        numbered: [
          'Syphra may review reported content, issue warnings or strikes, remove violating material, or suspend/ban accounts that break these Terms.',
          'Verified badges are granted at Syphra’s discretion and may be revoked if an account violates community rules.',
          'You may delete your account anytime from Settings → Account after confirming your account password.',
          'These Terms may be updated periodically. Continued use of Syphra after updates constitutes acceptance of the revised Terms.',
        ],
      },
    ],
  },
};

function renderContactPageBody(bodyEl: HTMLElement): void {
  const cfg = getAppConfig();
  const buttons: Array<{ label: string; url: string; iconClass: string; iconBg: string }> = [
    {
      label: 'Telegram Support',
      url: cfg.telegramSupportUrl || DEFAULT_TELEGRAM_URL,
      iconClass: 'fab fa-telegram-plane',
      iconBg: 'bg-[#229ED9]',
    },
    {
      label: 'Telegram Help Center',
      url: cfg.telegramHelpCenterUrl || DEFAULT_TELEGRAM_URL,
      iconClass: 'fas fa-life-ring',
      iconBg: 'bg-blue-600',
    },
    {
      label: 'Telegram Community',
      url: cfg.telegramCommunityUrl || DEFAULT_TELEGRAM_URL,
      iconClass: 'fas fa-users',
      iconBg: 'bg-emerald-600',
    },
  ];

  bodyEl.innerHTML = `
    <div class="space-y-3 pt-2">
      ${buttons
        .map((item) => {
          const safeHref = sanitizeUrl(item.url, DEFAULT_TELEGRAM_URL) || DEFAULT_TELEGRAM_URL;
          return `
            <a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer"
               class="w-full min-h-[58px] px-4 py-3.5 rounded-2xl border border-[var(--sy-border)] bg-[var(--sy-surface)] hover:border-blue-500/50 active:scale-[0.99] transition flex items-center justify-between gap-3 shadow-sm">
              <span class="flex items-center gap-3.5 min-w-0">
                <span class="w-10 h-10 rounded-xl ${item.iconBg} text-white flex items-center justify-center text-base shrink-0">
                  <i class="${item.iconClass}"></i>
                </span>
                <span class="text-sm font-extrabold text-[var(--sy-text)] truncate">${escapeHtml(item.label)}</span>
              </span>
              <i class="fas fa-chevron-right text-xs text-[var(--sy-text-muted)] shrink-0"></i>
            </a>`;
        })
        .join('')}
    </div>
  `;
}

function renderPolicySectionHtml(section: PolicySection): string {
  const introHtml = section.intro
    ? `<p class="text-[14px] leading-[1.65] text-[var(--sy-text-secondary)]">${escapeHtml(section.intro)}</p>`
    : '';

  const paragraphsHtml = (section.paragraphs || [])
    .map(
      (p) =>
        `<p class="text-[14px] leading-[1.65] text-[var(--sy-text-secondary)]">${escapeHtml(p)}</p>`,
    )
    .join('');

  const numberedHtml = section.numbered?.length
    ? `<ol class="space-y-3.5 pl-1">
        ${section.numbered
          .map(
            (item, idx) => `
          <li class="flex items-start gap-2.5 text-[14px] leading-[1.65] text-[var(--sy-text-secondary)]">
            <span class="font-extrabold text-[var(--sy-text)] shrink-0 tabular-nums w-5 text-right">${idx + 1}.</span>
            <span class="min-w-0 flex-1">${escapeHtml(item)}</span>
          </li>`,
          )
          .join('')}
      </ol>`
    : '';

  const bulletsHtml = section.bullets?.length
    ? `<ul class="space-y-3 pl-2">
        ${section.bullets
          .map(
            (item) => `
          <li class="flex items-start gap-3 text-[14px] leading-[1.65] text-[var(--sy-text-secondary)]">
            <span class="w-1.5 h-1.5 rounded-full bg-[var(--sy-text)] mt-[10px] shrink-0"></span>
            <span class="min-w-0 flex-1">${escapeHtml(item)}</span>
          </li>`,
          )
          .join('')}
      </ul>`
    : '';

  return `
    <section class="space-y-3.5 pt-2">
      <h3 class="text-[19px] leading-[1.25] font-black tracking-tight uppercase text-[var(--sy-text)]">
        ${escapeHtml(section.number)}. ${escapeHtml(section.heading)}
      </h3>
      ${introHtml}
      ${paragraphsHtml}
      ${numberedHtml}
      ${bulletsHtml}
    </section>`;
}

export function openInfoPage(page: InfoPageKey): void {
  const screen = document.getElementById('screen-info-page');
  const titleEl = document.getElementById('info-page-title');
  const subtitleEl = document.getElementById('info-page-subtitle');
  const bodyEl = document.getElementById('info-page-body');

  const meta = INFO_PAGES[page];
  if (!screen || !titleEl || !subtitleEl || !bodyEl || !meta) return;

  titleEl.textContent = meta.headerTitle;
  subtitleEl.textContent = meta.headerSubtitle;

  if (page === 'contact') {
    renderContactPageBody(bodyEl);
    void loadAppConfig().then(() => {
      if (!screen.classList.contains('hidden') && appState.activeSubPage === 'contact') {
        renderContactPageBody(bodyEl);
      }
    });
    screen.classList.remove('hidden');
    return;
  }

  const introHtml = meta.introParagraphs
    .map((p) => {
      const escaped = escapeHtml(p).replace(/\bSyphra\b/, '<strong class="font-extrabold text-[var(--sy-text)]">Syphra</strong>');
      return `<p class="text-[14.5px] leading-[1.7] text-[var(--sy-text-secondary)]">${escaped}</p>`;
    })
    .join('');

  bodyEl.innerHTML = `
    <article class="rounded-3xl border border-[var(--sy-border)] bg-[var(--sy-surface)] px-5 py-7 sm:px-7 sm:py-8 space-y-6 shadow-sm">
      <header class="space-y-2 pb-5 border-b border-[var(--sy-border)]">
        <h2 class="text-[28px] leading-[1.15] font-black tracking-tight uppercase text-[var(--sy-text)]">${escapeHtml(meta.docTitle)}</h2>
        <p class="text-[13.5px] font-semibold text-[var(--sy-text-muted)]">${escapeHtml(meta.docTag)}</p>
        <p class="text-[13px] font-medium text-[var(--sy-text-muted)] pt-1">Last Updated: ${escapeHtml(meta.lastUpdated)}</p>
      </header>
      <div class="space-y-4">
        ${introHtml}
      </div>
      <div class="space-y-8 pt-2">
        ${meta.sections.map(renderPolicySectionHtml).join('')}
      </div>
    </article>
  `;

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

  listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center px-4 py-4">Loading tickets...</p>`;
  try {
    const q = query(
      collection(firestore, 'support_tickets'),
      where('uid', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(15),
    );
    const snap = await getDocs(q);
    if (snap.empty) {
      listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center px-4 py-4">No support requests submitted yet.</p>`;
      return;
    }
    listEl.innerHTML = snap.docs
      .map((d) => {
        const data = d.data() as { subject: string; category: string; message: string; status: string; createdAt: unknown };
        return `
          <div class="px-4 py-3.5 space-y-1">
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
    listEl.innerHTML = `<p class="text-xs text-[var(--sy-text-muted)] text-center px-4 py-4">Unable to load previous tickets right now.</p>`;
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
