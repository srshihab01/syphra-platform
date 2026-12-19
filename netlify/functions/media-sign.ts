import crypto from 'node:crypto';
import { z } from 'zod';
import { isAdminConfigured } from './shared/firebaseAdmin.ts';
import {
  extractBearerToken,
  handleFunctionError,
  HttpError,
  jsonResponse,
  parseJsonBody,
  verifyCaller,
} from './shared/securityHelpers.ts';

const MediaSignSchema = z.object({
  folder: z.enum([
    'syphra/avatars',
    'syphra/covers',
    'syphra/posts',
    'syphra/reels',
    'syphra/stories',
    'syphra/chat',
    'syphra/groups',
    'syphra/themes',
  ]),
  resourceType: z.enum(['image', 'video', 'raw', 'auto']).default('auto'),
});

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
    const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
    const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();

    if (!cloudName || !apiKey || !apiSecret) {
      return jsonResponse(200, { configured: false });
    }

    if (isAdminConfigured()) {
      await verifyCaller(req, true);
    } else if (!extractBearerToken(req)) {
      throw new HttpError(401, 'Missing Authorization Bearer token.');
    }

    const body = MediaSignSchema.parse(await parseJsonBody(req));
    const timestamp = Math.floor(Date.now() / 1000);
    const paramsToSign = `folder=${body.folder}&timestamp=${timestamp}${apiSecret}`;
    const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex');

    return jsonResponse(200, {
      configured: true,
      cloudName,
      apiKey,
      timestamp,
      signature,
      folder: body.folder,
      resourceType: body.resourceType,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return jsonResponse(400, { error: err.issues[0]?.message || 'Invalid media sign request' });
    }
    return handleFunctionError(err);
  }
}
