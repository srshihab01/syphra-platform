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
  const fromEmail = stripEnv(process.env.MAIL_FROM_EMAIL) || user;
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
    to: opts.to,
    subject: opts.subject,
    text: opts.text,
    html: opts.html,
  });
  console.info('[Syphra Mailer] SMTP accepted email', {
    host: cfg.host,
    port,
    messageId: info.messageId || 'unknown',
    acceptedCount: Array.isArray(info.accepted) ? info.accepted.length : 0,
    rejectedCount: Array.isArray(info.rejected) ? info.rejected.length : 0,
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
  purpose: 'verify' | 'reset';
  code: string;
  recipientEmail: string;
  expiresMinutes: number;
  siteUrl?: string;
}): { subject: string; html: string; text: string } {
  const isReset = params.purpose === 'reset';
  const safeCode = escapeEmailHtml(params.code);
  const safeEmail = escapeEmailHtml(params.recipientEmail);
  const safeSite = escapeEmailHtml((params.siteUrl || '').replace(/\/+$/, ''));
  const isHttpsSite = /^https:\/\//i.test(params.siteUrl || '');
  const logoUrl = isHttpsSite ? `${safeSite}/assets/brand.png` : '';
  const heading = isReset ? 'Reset your password' : 'Verify your email address';
  const badgeText = isReset ? 'Password Reset' : 'Email Verification';
  const subject = isReset
    ? `${params.code} is your Syphra password reset code`
    : `${params.code} is your Syphra verification code`;
  const intro = isReset
    ? `We received a request to reset the password for your Syphra account (<strong style="color:#0f172a;">${safeEmail}</strong>). Enter the 6-digit code below to continue.`
    : `Use the 6-digit verification code below to confirm <strong style="color:#0f172a;">${safeEmail}</strong> on your Syphra account.`;

  const digits = String(params.code || '')
    .replace(/\D/g, '')
    .slice(0, 6)
    .split('');
  const digitCellsHtml = digits
    .map(
      (d) =>
        `<td align="center" valign="middle" width="44" height="54" style="width:44px;height:54px;background:#f8fafc;border:1.5px solid #cbd5e1;border-radius:12px;font-size:26px;font-weight:800;color:#1d4ed8;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;text-align:center;">${escapeEmailHtml(d)}</td>`,
    )
    .join('<td width="8" style="width:8px;font-size:1px;line-height:1px;">&nbsp;</td>');

  const logoHtml = logoUrl
    ? `<img src="${logoUrl}" alt="Syphra" width="48" height="48" style="display:block;width:48px;height:48px;border-radius:14px;margin:0 auto 12px;border:2px solid rgba(255,255,255,0.35);object-fit:cover;background:#ffffff;">`
    : `<div style="width:48px;height:48px;line-height:48px;border-radius:14px;margin:0 auto 12px;background:rgba(255,255,255,0.18);border:1.5px solid rgba(255,255,255,0.38);color:#ffffff;font-size:24px;font-weight:900;text-align:center;">S</div>`;

  const text = [
    'Syphra Account Security',
    '',
    isReset
      ? `Your Syphra password reset code for ${params.recipientEmail} is: ${params.code}`
      : `Your Syphra email verification code for ${params.recipientEmail} is: ${params.code}`,
    '',
    `This code expires in ${params.expiresMinutes} minutes and can only be used once.`,
    'If you did not request this, you can safely ignore this email.',
    '',
    '— Syphra Security Team',
  ].join('\n');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${escapeEmailHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeEmailHtml(safeCode)} is your Syphra ${isReset ? 'password reset' : 'verification'} code. Expires in ${params.expiresMinutes} minutes.</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f1f5f9;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:460px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;box-shadow:0 12px 32px rgba(15,23,42,0.08);">
          <tr>
            <td align="center" style="padding:30px 28px 24px;background:linear-gradient(135deg,#2563eb 0%,#4f46e5 58%,#7c3aed 100%);text-align:center;">
              ${logoHtml}
              <div style="font-size:21px;font-weight:900;letter-spacing:0.06em;color:#ffffff;line-height:1.1;">SYPHRA</div>
              <div style="display:inline-block;margin-top:10px;padding:4px 12px;border-radius:999px;background:rgba(255,255,255,0.18);border:1px solid rgba(255,255,255,0.28);font-size:10px;font-weight:700;color:#eff6ff;letter-spacing:0.12em;text-transform:uppercase;">${badgeText}</div>
            </td>
          </tr>
          <tr>
            <td style="padding:30px 28px 26px;">
              <h1 style="margin:0 0 10px;font-size:20px;font-weight:800;color:#0f172a;text-align:center;letter-spacing:-0.01em;">${heading}</h1>
              <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#475569;text-align:center;">${intro}</p>

              <table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center" style="margin:0 auto 20px;">
                <tr>${digitCellsHtml}</tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 22px;">
                <tr>
                  <td align="center">
                    <span style="display:inline-block;padding:6px 14px;border-radius:999px;background:#eff6ff;border:1px solid #bfdbfe;font-size:12px;font-weight:700;color:#1d4ed8;">Expires in ${params.expiresMinutes} minutes &bull; Single use</span>
                  </td>
                </tr>
              </table>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;">
                <tr>
                  <td style="padding:14px 16px;font-size:12px;line-height:1.55;color:#64748b;text-align:center;">
                    <strong style="color:#334155;">Never share this code with anyone.</strong><br>
                    If you didn&rsquo;t request this email, you can safely ignore it.
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;text-align:center;">
              <div style="font-size:12px;font-weight:700;color:#334155;">Syphra Account Security</div>
              <div style="font-size:11px;color:#94a3b8;margin-top:4px;">&copy; ${new Date().getFullYear()} Syphra &bull; Automated security message</div>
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
