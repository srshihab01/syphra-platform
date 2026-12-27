import nodemailer from 'nodemailer';

export interface SyphraMailOptions {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface MailerConfigStatus {
  configured: boolean;
  hasBrevo: boolean;
  hasSmtp: boolean;
  primaryProvider: 'brevo' | 'smtp' | 'none';
}

function escapeEmailHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripEnv(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function getBrevoConfig(): { apiKey: string; fromEmail: string; fromName: string } | null {
  const apiKey = stripEnv(process.env.BREVO_API_KEY);
  const fromEmail = stripEnv(process.env.MAIL_FROM_EMAIL) || stripEnv(process.env.BREVO_SENDER_EMAIL) || stripEnv(process.env.SMTP_USER);
  const fromName = stripEnv(process.env.MAIL_FROM_NAME) || 'Syphra';
  if (!apiKey || !fromEmail) return null;
  return { apiKey, fromEmail, fromName };
}

function getSmtpConfig(): {
  host: string;
  port: number;
  user: string;
  pass: string;
  fromEmail: string;
  fromName: string;
} | null {
  const user = stripEnv(process.env.SMTP_USER);
  const pass = stripEnv(process.env.SMTP_PASS).replace(/\s+/g, '');
  if (!user || !pass) return null;
  const host = stripEnv(process.env.SMTP_HOST) || 'smtp.gmail.com';
  const port = Number(stripEnv(process.env.SMTP_PORT) || 465) || 465;
  const isGmailHost = /(^|\.)gmail\.com$/i.test(host);
  // Gmail heavily filters messages whose From address does not match the authenticated SMTP account.
  const fromEmail = isGmailHost ? user : stripEnv(process.env.MAIL_FROM_EMAIL) || user;
  const fromName = stripEnv(process.env.MAIL_FROM_NAME) || 'Syphra';
  return { host, port, user, pass, fromEmail, fromName };
}

export function getMailerConfigStatus(): MailerConfigStatus {
  const hasBrevo = Boolean(getBrevoConfig());
  const hasSmtp = Boolean(getSmtpConfig());
  const pref = stripEnv(process.env.MAIL_PROVIDER).toLowerCase();
  let primaryProvider: MailerConfigStatus['primaryProvider'] = 'none';
  if (pref === 'smtp' && hasSmtp) primaryProvider = 'smtp';
  else if (pref === 'brevo' && hasBrevo) primaryProvider = 'brevo';
  else if (hasBrevo) primaryProvider = 'brevo';
  else if (hasSmtp) primaryProvider = 'smtp';
  return {
    configured: hasBrevo || hasSmtp,
    hasBrevo,
    hasSmtp,
    primaryProvider,
  };
}

async function sendViaBrevo(opts: SyphraMailOptions): Promise<{ messageId?: string }> {
  const cfg = getBrevoConfig();
  if (!cfg) throw new Error('Brevo mailer is not configured.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  let res: Response;
  try {
    res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': cfg.apiKey,
      },
      body: JSON.stringify({
        sender: { name: cfg.fromName, email: cfg.fromEmail },
        to: [{ email: opts.to }],
        subject: opts.subject,
        htmlContent: opts.html,
        textContent: opts.text,
      }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
  const rawBody = await res.text().catch(() => '');
  if (!res.ok) {
    throw new Error(`Brevo API error (${res.status}): ${rawBody.slice(0, 240)}`);
  }
  let messageId = '';
  try {
    const parsed = JSON.parse(rawBody) as { messageId?: string; messageIds?: string[] };
    messageId = String(parsed?.messageId || parsed?.messageIds?.[0] || '').trim();
  } catch {
    // ignore non-JSON 2xx response
  }
  console.info('[Syphra Mailer] Brevo accepted email', {
    status: res.status,
    messageId: messageId || 'unknown',
    fromDomain: cfg.fromEmail.split('@')[1] || 'unknown',
  });
  return { messageId: messageId || undefined };
}

export function classifyMailError(err: unknown): { code: string; message: string } {
  const e = err as { code?: string; responseCode?: number; message?: string; name?: string } | null;
  const msg = String(e?.message || '').toLowerCase();
  const code = String(e?.code || '').toUpperCase();
  const name = String(e?.name || '');
  const respCode = Number(e?.responseCode || 0);
  if (code === 'EAUTH' || respCode === 534 || respCode === 535 || msg.includes('invalid login') || msg.includes('username and password')) {
    return {
      code: 'SMTP_AUTH_FAILED',
      message: 'Gmail SMTP rejected the login. Use a 16-character Google App Password (with 2-Step Verification enabled).',
    };
  }
  if (name === 'AbortError' || code === 'ETIMEDOUT' || code === 'ESOCKET' || msg.includes('timeout')) {
    return {
      code: 'SMTP_TIMEOUT',
      message: 'Email server connection timed out. Verify SMTP settings or use Brevo API key as the primary HTTP mailer.',
    };
  }
  if (code === 'ECONNECTION' || code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EHOSTUNREACH') {
    return {
      code: 'SMTP_CONNECTION_FAILED',
      message: 'Unable to reach the SMTP mail server. Check SMTP_HOST/SMTP_PORT or use Brevo API key.',
    };
  }
  if (msg.includes('brevo api error')) {
    if (msg.includes('sender') || msg.includes('unverified')) {
      return {
        code: 'BREVO_SENDER_UNVERIFIED',
        message: 'Your Brevo sender email (MAIL_FROM_EMAIL / BREVO_SENDER_EMAIL) is not verified in Brevo.',
      };
    }
    if (msg.includes('(401)') || msg.includes('unauthorized') || msg.includes('key not found')) {
      return {
        code: 'BREVO_API_KEY_INVALID',
        message: 'BREVO_API_KEY is invalid or expired. Check your Netlify environment variables.',
      };
    }
    return {
      code: 'BREVO_API_ERROR',
      message: 'Brevo email service rejected the request. Check BREVO_API_KEY and verified sender email.',
    };
  }
  return {
    code: 'MAIL_SEND_FAILED',
    message: 'Email server could not send the verification code right now.',
  };
}

async function sendViaSmtpWithPort(
  cfg: NonNullable<ReturnType<typeof getSmtpConfig>>,
  port: number,
  opts: SyphraMailOptions,
): Promise<{ messageId?: string }> {
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port,
    secure: port === 465,
    requireTLS: port === 587,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
  });
  const info = await transporter.sendMail({
    from: `"${cfg.fromName.replace(/"/g, '')}" <${cfg.fromEmail}>`,
    replyTo: cfg.fromEmail,
    to: opts.to,
    subject: opts.subject,
    text: opts.text,
    html: opts.html,
    headers: {
      'Auto-Submitted': 'auto-generated',
    },
  });
  console.info('[Syphra Mailer] SMTP accepted email', {
    host: cfg.host,
    port,
    messageId: info.messageId || 'unknown',
    acceptedCount: Array.isArray(info.accepted) ? info.accepted.length : 0,
    rejectedCount: Array.isArray(info.rejected) ? info.rejected.length : 0,
    response: String(info.response || '').slice(0, 120),
  });
  if (Array.isArray(info.rejected) && info.rejected.length > 0 && (!Array.isArray(info.accepted) || info.accepted.length === 0)) {
    throw new Error(`SMTP rejected recipient (${info.rejected.length} rejected)`);
  }
  return { messageId: info.messageId || undefined };
}

async function sendViaSmtp(opts: SyphraMailOptions): Promise<{ messageId?: string }> {
  const cfg = getSmtpConfig();
  if (!cfg) throw new Error('SMTP mailer is not configured.');
  try {
    return await sendViaSmtpWithPort(cfg, cfg.port, opts);
  } catch (err) {
    const info = classifyMailError(err);
    // If Gmail port 465 times out or refuses connection, try port 587 STARTTLS once automatically
    if (cfg.port === 465 && (info.code === 'SMTP_TIMEOUT' || info.code === 'SMTP_CONNECTION_FAILED')) {
      console.warn('[Syphra Mailer] SMTP port 465 failed, retrying port 587 STARTTLS...');
      return await sendViaSmtpWithPort(cfg, 587, opts);
    }
    throw err;
  }
}

/**
 * Sends a Syphra-branded email using the primary provider with automatic backup failover.
 */
export async function sendSyphraMail(
  opts: SyphraMailOptions,
): Promise<{ provider: 'brevo' | 'smtp'; usedBackup: boolean; messageId?: string }> {
  const status = getMailerConfigStatus();
  if (!status.configured) {
    throw new Error('Email service is not configured yet. Please add BREVO_API_KEY or SMTP_USER/SMTP_PASS in Netlify.');
  }

  const order: Array<'brevo' | 'smtp'> =
    status.primaryProvider === 'smtp' ? ['smtp', 'brevo'] : ['brevo', 'smtp'];

  let lastErr: unknown = null;
  for (let i = 0; i < order.length; i++) {
    const provider = order[i];
    if (provider === 'brevo' && !status.hasBrevo) continue;
    if (provider === 'smtp' && !status.hasSmtp) continue;
    try {
      const result = provider === 'brevo' ? await sendViaBrevo(opts) : await sendViaSmtp(opts);
      return { provider, usedBackup: i > 0, messageId: result.messageId };
    } catch (err) {
      lastErr = err;
      const classified = classifyMailError(err);
      console.warn(`[Syphra Mailer] ${provider} failed (${classified.code}):`, err instanceof Error ? err.message : err);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('All configured email providers failed.');
}

export function buildSyphraOtpEmailTemplate(params: {
  purpose: 'verify' | 'reset' | 'delete';
  code: string;
  recipientEmail: string;
  recipientName?: string;
  recipientAvatarUrl?: string;
  recipientVerified?: boolean;
  expiresMinutes: number;
  siteUrl?: string;
}): { subject: string; html: string; text: string } {
  const isReset = params.purpose === 'reset';
  const isDelete = params.purpose === 'delete';
  const cleanCode = String(params.code || '')
    .replace(/\D/g, '')
    .slice(0, 6);
  const safeCode = escapeEmailHtml(cleanCode);
  const safeEmail = escapeEmailHtml(params.recipientEmail);
  const rawName = (params.recipientName || '').trim();
  const displayName = rawName || '';
  const safeGreetingName = escapeEmailHtml(displayName || 'there');
  const safeCardName = escapeEmailHtml(displayName || params.recipientEmail);
  const rawSite = (params.siteUrl || '').replace(/\/+$/, '');
  const isHttpsSite = /^https:\/\//i.test(rawSite);
  const ctaUrl = isHttpsSite ? escapeEmailHtml(rawSite) : 'https://ssyphra.netlify.app';

  const safeAvatarUrl = (() => {
    const raw = (params.recipientAvatarUrl || '').trim();
    if (!/^https:\/\//i.test(raw)) return '';
    if (raw.length > 512) return '';
    if (/\.netlify\.app\//i.test(raw)) return '';
    return escapeEmailHtml(raw);
  })();

  const initialSource = displayName || params.recipientEmail || 'S';
  const avatarInitial = escapeEmailHtml(
    Array.from(initialSource.trim())[0]?.toUpperCase() || 'S',
  );

  // Email-client-safe blue verified tick badge (renders identically in Gmail, Apple Mail, and Outlook with zero images)
  const blueTickHtml = `<span style="display:inline-block;width:16px;height:16px;line-height:16px;border-radius:50%;background-color:#1877f2;color:#ffffff;font-size:10px;font-weight:700;text-align:center;vertical-align:middle;margin-left:5px;" aria-label="Verified">&#10003;</span>`;
  const userVerifiedTickHtml = params.recipientVerified ? blueTickHtml : '';

  const heading = isDelete
    ? 'Confirm account deletion'
    : isReset
      ? 'Your password reset code'
      : 'Your email confirmation code';

  const subject = isDelete
    ? 'Confirm Syphra account deletion'
    : isReset
      ? 'Your Syphra password reset code'
      : 'Your Syphra email confirmation code';

  const introLine = isDelete
    ? 'To permanently delete your Syphra account, we need to verify that this request came from you.'
    : isReset
      ? 'To help us reset your password on Syphra, we need to confirm your identity.'
      : 'To help us confirm your identity on Syphra, we need to verify your email address.';

  const codeLabel = isDelete
    ? 'Your account deletion code'
    : isReset
      ? 'Your password reset code'
      : 'Your email confirmation code';

  const securityLine = isDelete
    ? `This code expires in ${params.expiresMinutes} minutes and can only be used once. If you didn't request account deletion, ignore this email and change your password.`
    : `This code expires in ${params.expiresMinutes} minutes and can only be used once. If you didn't request a code, please ignore this email. Never share this code with anyone else.`;

  const ctaLabel = isReset ? 'Log In to Syphra' : 'Open Syphra';

  const preheader = isDelete
    ? `Enter ${cleanCode} to confirm your Syphra account deletion.`
    : isReset
      ? `Enter ${cleanCode} to reset your Syphra password.`
      : `Enter ${cleanCode} to confirm your email address on Syphra.`;

  const accountAvatarHtml = safeAvatarUrl
    ? `<img src="${safeAvatarUrl}" alt="${safeCardName}" width="44" height="44" style="display:block;width:44px;height:44px;border-radius:50%;object-fit:cover;border:1px solid #dadde1;">`
    : `<div style="width:44px;height:44px;line-height:44px;border-radius:50%;background-color:#1877f2;color:#ffffff;font-size:18px;font-weight:700;text-align:center;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">${avatarInitial}</div>`;

  const text = [
    'Syphra',
    heading,
    '',
    `Hi ${displayName || 'there'},`,
    '',
    introLine,
    '',
    securityLine,
    '',
    codeLabel,
    cleanCode,
    '',
    displayName ? `Account: ${displayName}` : `Account: ${params.recipientEmail}`,
    `${ctaLabel}: ${ctaUrl}`,
    '',
    'Thanks,',
    'The Syphra team',
    '',
    `This message was sent to ${params.recipientEmail} at your request.`,
    'Syphra Account Security',
  ].join('\n');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${escapeEmailHtml(subject)}</title>
  <style>
    :root { color-scheme: light dark; supported-color-schemes: light dark; }
    @media (prefers-color-scheme: dark) {
      .sy-mail-body, .sy-mail-wrap { background-color: #121212 !important; color: #e4e6eb !important; }
      .sy-mail-card { background-color: #18191a !important; }
      .sy-mail-divider { border-top-color: #3a3b3c !important; }
      .sy-mail-brand, .sy-mail-title, .sy-mail-text, .sy-mail-code, .sy-mail-name { color: #e4e6eb !important; }
      .sy-mail-muted { color: #b0b3b8 !important; }
      .sy-mail-acct { background-color: #18191a !important; border-color: #3a3b3c !important; }
      .sy-mail-footer { color: #8a8d91 !important; }
    }
  </style>
</head>
<body class="sy-mail-body" style="margin:0;padding:0;background-color:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1c1e21;-webkit-font-smoothing:antialiased;">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeEmailHtml(preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="sy-mail-wrap" style="background-color:#ffffff;">
    <tr>
      <td align="center" style="padding:24px 16px 28px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="sy-mail-card" style="max-width:520px;background-color:#ffffff;text-align:left;">
          <!-- Header: Text-only Syphra brand with verified blue tick (zero logo image) -->
          <tr>
            <td style="padding:4px 0 18px;">
              <span class="sy-mail-brand" style="font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#1877f2;vertical-align:middle;">Syphra</span>${blueTickHtml}
            </td>
          </tr>
          <tr>
            <td class="sy-mail-divider" style="border-top:1px solid #dadde1;font-size:1px;line-height:1px;">&nbsp;</td>
          </tr>
          <!-- Content -->
          <tr>
            <td style="padding:24px 0 8px;">
              <h1 class="sy-mail-title" style="margin:0 0 16px;font-size:19px;font-weight:700;line-height:1.35;color:#1c1e21;">${heading}</h1>
              <p class="sy-mail-text" style="margin:0 0 14px;font-size:15px;line-height:1.5;color:#1c1e21;">Hi ${safeGreetingName},</p>
              <p class="sy-mail-text" style="margin:0 0 14px;font-size:15px;line-height:1.5;color:#1c1e21;">${introLine}</p>
              <p class="sy-mail-text" style="margin:0 0 22px;font-size:15px;line-height:1.5;color:#1c1e21;">${securityLine}</p>

              <p class="sy-mail-muted" style="margin:0 0 8px;font-size:14px;line-height:1.4;color:#606770;">${codeLabel}</p>
              <!-- Single continuous 6-digit string enables Gmail native Copy code pill & top card -->
              <p class="sy-mail-code" style="margin:0 0 24px;font-size:28px;font-weight:700;line-height:1.25;letter-spacing:6px;color:#1c1e21;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-user-select:all;user-select:all;">${safeCode}</p>

              <!-- Account Identity Card: User photo + name (+ blue tick only when verified) -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="sy-mail-acct" style="margin:0 0 22px;border:1px solid #dadde1;border-radius:10px;background-color:#ffffff;">
                <tr>
                  <td width="60" valign="middle" style="padding:14px 0 14px 16px;width:60px;">
                    ${accountAvatarHtml}
                  </td>
                  <td valign="middle" style="padding:14px 16px 14px 10px;">
                    <div class="sy-mail-name" style="font-size:15px;font-weight:600;line-height:1.3;color:#1c1e21;">${safeCardName}${userVerifiedTickHtml}</div>
                  </td>
                </tr>
              </table>

              <!-- Primary Action Button -->
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 28px;">
                <tr>
                  <td align="center" bgcolor="#1877f2" style="background-color:#1877f2;border-radius:6px;">
                    <a href="${ctaUrl}" target="_blank" rel="noopener noreferrer" style="display:block;padding:12px 20px;font-size:15px;font-weight:600;line-height:1.25;color:#ffffff;text-decoration:none;border-radius:6px;text-align:center;">${ctaLabel}</a>
                  </td>
                </tr>
              </table>

              <p class="sy-mail-text" style="margin:0;font-size:15px;line-height:1.5;color:#1c1e21;">Thanks,<br>The Syphra team</p>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 0 16px;">
              <div class="sy-mail-divider" style="border-top:1px solid #dadde1;font-size:1px;line-height:1px;">&nbsp;</div>
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td class="sy-mail-footer" style="font-size:12px;line-height:1.5;color:#65676b;">
              This message was sent to <span style="color:#1877f2;">${safeEmail}</span> at your request.<br>
              Syphra Account Security
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}
