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

function isCloudinaryEnvPresent(): boolean {
  if (
    process.env.CLOUDINARY_CLOUD_NAME?.trim() &&
    process.env.CLOUDINARY_API_KEY?.trim() &&
    process.env.CLOUDINARY_API_SECRET?.trim()
  ) {
    return true;
  }
  return Boolean(process.env.CLOUDINARY_URL?.trim().startsWith('cloudinary://'));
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
