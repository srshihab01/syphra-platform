const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function isFirebaseAdminEnvPresent(): boolean {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) return true;
  return Boolean(
    process.env.FIREBASE_PROJECT_ID?.trim() &&
      process.env.FIREBASE_CLIENT_EMAIL?.trim() &&
      process.env.FIREBASE_PRIVATE_KEY?.trim(),
  );
}

function stripEnvValue(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function isCloudinaryEnvPresent(): boolean {
  const cloudName =
    stripEnvValue(process.env.CLOUDINARY_CLOUD_NAME) ||
    stripEnvValue(process.env.CLOUDINARY_ADMIN_CLOUD_NAME) ||
    stripEnvValue(process.env.VITE_CLOUDINARY_CLOUD_NAME);
  const apiKey = stripEnvValue(process.env.CLOUDINARY_API_KEY) || stripEnvValue(process.env.CLOUDINARY_ADMIN_API_KEY);
  const apiSecret =
    stripEnvValue(process.env.CLOUDINARY_API_SECRET) || stripEnvValue(process.env.CLOUDINARY_ADMIN_API_SECRET);
  if (cloudName && apiKey && apiSecret) {
    return true;
  }
  return stripEnvValue(process.env.CLOUDINARY_URL).startsWith('cloudinary://');
}

function getFirebaseAdminEnvStatus(): 'ok' | 'invalid_json' | 'missing_fields' | 'missing_env' {
  const rawJson = stripEnvValue(process.env.FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (rawJson) {
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(rawJson) as Record<string, unknown>;
    } catch {
      try {
        parsed = JSON.parse(rawJson.replace(/\r?\n/g, '\\n')) as Record<string, unknown>;
      } catch {
        return 'invalid_json';
      }
    }
    const projectId = String(parsed?.project_id || parsed?.projectId || '').trim();
    const clientEmail = String(parsed?.client_email || parsed?.clientEmail || '').trim();
    const privateKey = String(parsed?.private_key || parsed?.privateKey || '').trim();
    if (projectId && clientEmail && privateKey) return 'ok';
    return 'missing_fields';
  }
  if (
    stripEnvValue(process.env.FIREBASE_PROJECT_ID) &&
    stripEnvValue(process.env.FIREBASE_CLIENT_EMAIL) &&
    stripEnvValue(process.env.FIREBASE_PRIVATE_KEY)
  ) {
    return 'ok';
  }
  return 'missing_env';
}

export default async function handler(): Promise<Response> {
  const hasBrevo = Boolean(
    stripEnvValue(process.env.BREVO_API_KEY) &&
      (stripEnvValue(process.env.MAIL_FROM_EMAIL) ||
        stripEnvValue(process.env.BREVO_SENDER_EMAIL) ||
        stripEnvValue(process.env.SMTP_USER)),
  );
  const hasSmtp = Boolean(stripEnvValue(process.env.SMTP_USER) && stripEnvValue(process.env.SMTP_PASS));
  const firebaseAdminConfigStatus = getFirebaseAdminEnvStatus();

  return new Response(
    JSON.stringify({
      ok: true,
      service: 'syphra-api',
      timestamp: Date.now(),
      firebaseAdminConfigured: firebaseAdminConfigStatus === 'ok' && isFirebaseAdminEnvPresent(),
      firebaseAdminConfigStatus,
      cloudinaryConfigured: isCloudinaryEnvPresent(),
      mailerConfigured: hasBrevo || hasSmtp,
      hasBrevo,
      hasSmtp,
    }),
    {
      status: 200,
      headers: JSON_HEADERS,
    },
  );
}
