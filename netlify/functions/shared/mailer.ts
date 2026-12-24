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

async function sendViaBrevo(opts: SyphraMailOptions): Promise<void> {
  const cfg = getBrevoConfig();
  if (!cfg) throw new Error('Brevo mailer is not configured.');
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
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
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Brevo API error (${res.status}): ${errText.slice(0, 200)}`);
  }
}

export function classifyMailError(err: unknown): { code: string; message: string } {
  const e = err as { code?: string; responseCode?: number; message?: string } | null;
  const msg = String(e?.message || '').toLowerCase();
  const code = String(e?.code || '').toUpperCase();
  const respCode = Number(e?.responseCode || 0);
  if (code === 'EAUTH' || respCode === 534 || respCode === 535 || msg.includes('invalid login') || msg.includes('username and password')) {
    return {
      code: 'SMTP_AUTH_FAILED',
      message: 'Gmail SMTP rejected the login. Use a 16-character Google App Password (with 2-Step Verification enabled).',
    };
  }
  if (code === 'ETIMEDOUT' || code === 'ESOCKET' || msg.includes('timeout')) {
    return {
      code: 'SMTP_TIMEOUT',
      message: 'Gmail SMTP connection timed out on the server. Consider adding Brevo API key as a fast HTTP mailer.',
    };
  }
  if (code === 'ECONNECTION' || code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EHOSTUNREACH') {
    return {
      code: 'SMTP_CONNECTION_FAILED',
      message: 'Unable to reach the SMTP mail server. Check SMTP_HOST/SMTP_PORT or use Brevo API key.',
    };
  }
  if (msg.includes('brevo api error')) {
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
): Promise<void> {
  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port,
    secure: port === 465,
    requireTLS: port === 587,
    connectionTimeout: 3500,
    greetingTimeout: 3500,
    socketTimeout: 5000,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
  });
  await transporter.sendMail({
    from: `"${cfg.fromName.replace(/"/g, '')}" <${cfg.fromEmail}>`,
    to: opts.to,
    subject: opts.subject,
    text: opts.text,
    html: opts.html,
  });
}

async function sendViaSmtp(opts: SyphraMailOptions): Promise<void> {
  const cfg = getSmtpConfig();
  if (!cfg) throw new Error('SMTP mailer is not configured.');
  try {
    await sendViaSmtpWithPort(cfg, cfg.port, opts);
  } catch (err) {
    const info = classifyMailError(err);
    // If Gmail port 465 times out or refuses connection, try port 587 STARTTLS once automatically
    if (cfg.port === 465 && (info.code === 'SMTP_TIMEOUT' || info.code === 'SMTP_CONNECTION_FAILED')) {
      console.warn('[Syphra Mailer] SMTP port 465 failed, retrying port 587 STARTTLS...');
      await sendViaSmtpWithPort(cfg, 587, opts);
      return;
    }
    throw err;
  }
}

/**
 * Sends a Syphra-branded email using the primary provider with automatic backup failover.
 */
export async function sendSyphraMail(opts: SyphraMailOptions): Promise<{ provider: 'brevo' | 'smtp'; usedBackup: boolean }> {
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
      if (provider === 'brevo') await sendViaBrevo(opts);
      else await sendViaSmtp(opts);
      return { provider, usedBackup: i > 0 };
    } catch (err) {
      lastErr = err;
      console.warn(`[Syphra Mailer] ${provider} failed, attempting backup if available:`, err);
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
  const safeSite = escapeEmailHtml(params.siteUrl || '');
  const heading = isReset ? 'Reset your Syphra password' : 'Verify your email on Syphra';
  const subject = isReset ? `${params.code} is your Syphra password reset code` : `${params.code} is your Syphra verification code`;
  const intro = isReset
    ? `We received a request to reset the Syphra account password linked to <strong>${safeEmail}</strong>.`
    : `Use the 6-digit code below to verify <strong>${safeEmail}</strong> for your Syphra account.`;

  const text = [
    'Syphra Security',
    '',
    isReset
      ? `Your Syphra password reset code for ${params.recipientEmail} is: ${params.code}`
      : `Your Syphra email verification code for ${params.recipientEmail} is: ${params.code}`,
    '',
    `This code expires in ${params.expiresMinutes} minutes.`,
    'If you did not request this, you can safely ignore this email.',
    '',
    '— Syphra Team',
  ].join('\n');

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeEmailHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#0b1120;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f8fafc;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;margin:0 auto;background:#111827;border:1px solid #1f2937;border-radius:24px;overflow:hidden;">
    <tr>
      <td style="padding:28px 28px 18px;text-align:center;background:linear-gradient(135deg,#1d4ed8 0%,#4f46e5 55%,#7c3aed 100%);">
        <div style="font-size:24px;font-weight:900;letter-spacing:0.06em;color:#ffffff;">SYPHRA</div>
        <div style="font-size:11px;font-weight:600;color:#dbeafe;letter-spacing:0.14em;text-transform:uppercase;margin-top:4px;">Account Security</div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px;">
        <h1 style="margin:0 0 10px;font-size:19px;font-weight:800;color:#ffffff;">${heading}</h1>
        <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#cbd5e1;">${intro}</p>
        <div style="background:#0f172a;border:1px solid #334155;border-radius:16px;padding:18px;text-align:center;margin-bottom:20px;">
          <div style="font-size:11px;font-weight:700;letter-spacing:0.14em;color:#94a3b8;text-transform:uppercase;margin-bottom:8px;">Verification Code</div>
          <div style="font-size:34px;font-weight:900;letter-spacing:0.28em;color:#60a5fa;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;">${safeCode}</div>
        </div>
        <p style="margin:0 0 8px;font-size:12.5px;line-height:1.5;color:#94a3b8;">This code expires in <strong style="color:#e2e8f0;">${params.expiresMinutes} minutes</strong> and can only be used once.</p>
        <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">If you did not request this code, no action is needed. Never share this code with anyone.</p>
        ${safeSite ? `<p style="margin:18px 0 0;font-size:11px;color:#475569;text-align:center;">Sent securely from <span style="color:#93c5fd;">${safeSite}</span></p>` : ''}
      </td>
    </tr>
    <tr>
      <td style="padding:14px 24px;border-top:1px solid #1f2937;text-align:center;font-size:11px;color:#64748b;">
        &copy; ${new Date().getFullYear()} Syphra &bull; All rights reserved
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}
