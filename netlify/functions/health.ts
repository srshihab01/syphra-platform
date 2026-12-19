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

export default async function handler(): Promise<Response> {
  return new Response(
    JSON.stringify({
      ok: true,
      service: 'syphra-api',
      timestamp: Date.now(),
      firebaseAdminConfigured: isFirebaseAdminEnvPresent(),
      cloudinaryConfigured: isCloudinaryEnvPresent(),
    }),
    {
      status: 200,
      headers: JSON_HEADERS,
    },
  );
}
