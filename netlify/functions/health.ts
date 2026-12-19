import { isAdminConfigured } from './shared/firebaseAdmin.ts';
import { jsonResponse } from './shared/securityHelpers.ts';

export default async function handler(): Promise<Response> {
  const cloudinaryConfigured = Boolean(
    process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET,
  );
  return jsonResponse(200, {
    ok: true,
    service: 'syphra-api',
    timestamp: Date.now(),
    firebaseAdminConfigured: isAdminConfigured(),
    cloudinaryConfigured,
  });
}
