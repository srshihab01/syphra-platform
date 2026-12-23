import { GoogleGenAI } from '@google/genai';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { firebaseConfig } from './firebase-config.ts';
import { getAdminFirestore, getAdminRtdb, isAdminConfigured } from './shared/firebaseAdmin.ts';
import {
  extractBearerToken,
  handleFunctionError,
  HttpError,
  jsonResponse,
  parseJsonBody,
  verifyCaller,
} from './shared/securityHelpers.ts';

const ModerateMediaSchema = z.object({
  kind: z.enum(['post', 'reel', 'story', 'profile', 'cover', 'group']).default('post'),
  pass: z.number().int().min(1).max(3).default(1),
  itemId: z.string().min(1).max(160),
  mediaType: z.enum(['image', 'video', 'text']).default('image'),
  caption: z.string().max(2500).optional().default(''),
  frameBase64: z.string().max(1_800_000).optional().default(''),
  frameMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional().default('image/jpeg'),
  mediaUrl: z.string().max(1500).optional().default(''),
});

export interface ModerationVerdict {
  isAdult18Plus: boolean;
  confidence: number;
  category: 'safe' | 'nudity' | 'explicit_sexual' | 'nsfw_suggestive' | 'other_unsafe';
  reason: string;
}

const MODERATION_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    isAdult18Plus: {
      type: 'boolean',
      description: 'True if the image or caption contains adult nudity, bare/exposed breasts or nipples, genitalia, pornography, sexual acts, sexually explicit 18+ solicitation, or explicit erotic content.',
    },
    confidence: {
      type: 'number',
      description: 'Confidence score from 0.0 to 1.0.',
    },
    category: {
      type: 'string',
      description: 'One of: safe, nudity, explicit_sexual, nsfw_suggestive, other_unsafe',
    },
    reason: {
      type: 'string',
      description: 'Short, neutral safety classification summary.',
    },
  },
  required: ['isAdult18Plus', 'confidence', 'category', 'reason'],
};

const MODERATION_SYSTEM_INSTRUCTION =
  'You are an automated 18+ adult-content safety classifier for Syphra, a general-audience social and messaging app. ' +
  'Inspect every supplied image frame and caption strictly for: bare/exposed breasts, nipples, buttocks, genitalia, full/partial nudity, pornography, sexual acts, explicit erotic/NSFW poses, or 18+ sexual solicitation. ' +
  'If ANY nudity, exposed breasts/cleavage-porn, sexually suggestive 18+ imagery, or explicit adult content is present — even in profile avatars, cover photos, or group pictures — you MUST set isAdult18Plus: true with high confidence (>= 0.80). ' +
  'Everyday fully-clothed portraits, selfies, street scenes, sports, concerts, nature, food, and normal UI screenshots are SAFE (isAdult18Plus: false). ' +
  'Return strictly valid JSON matching the schema with no markdown.';

function normalizeBase64Payload(raw: string): string {
  const trimmed = raw.trim();
  const commaIdx = trimmed.indexOf(',');
  if (trimmed.startsWith('data:') && commaIdx !== -1) {
    return trimmed.slice(commaIdx + 1).trim();
  }
  return trimmed;
}

const ALLOWED_MEDIA_HOST_SUFFIXES = [
  'res.cloudinary.com',
  '.cloudinary.com',
  'firebasestorage.googleapis.com',
  '.firebasestorage.app',
  'lh3.googleusercontent.com',
];

function isAllowedRemoteMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || /^[0-9.]+$/.test(host) || host.includes(':')) {
      return false;
    }
    return ALLOWED_MEDIA_HOST_SUFFIXES.some((suffix) =>
      suffix.startsWith('.') ? host.endsWith(suffix) : host === suffix,
    );
  } catch {
    return false;
  }
}

async function verifyFirebaseIdTokenRest(idToken: string): Promise<string> {
  const apiKey = firebaseConfig.apiKey;
  if (!apiKey) {
    throw new HttpError(503, 'Authentication verification is unavailable.');
  }
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    },
  );
  if (!res.ok) {
    throw new HttpError(401, 'Invalid or expired authentication token.');
  }
  const data = (await res.json()) as { users?: Array<{ localId?: string; disabled?: boolean }> };
  const user = data.users?.[0];
  if (!user?.localId) throw new HttpError(401, 'Invalid authentication token.');
  if (user.disabled === true) throw new HttpError(403, 'Account is disabled.');
  return user.localId;
}

async function resolveRemoteImageBase64(url: string): Promise<{ data: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' } | null> {
  if (!url || !isAllowedRemoteMediaUrl(url)) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(url, { signal: controller.signal, redirect: 'error' });
    clearTimeout(timer);
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > 4_000_000) return null;
    const mimeType: 'image/jpeg' | 'image/png' | 'image/webp' = ct.includes('png')
      ? 'image/png'
      : ct.includes('webp')
        ? 'image/webp'
        : 'image/jpeg';
    return { data: buf.toString('base64'), mimeType };
  } catch {
    return null;
  }
}

function extractJsonObjectString(raw: string): string | null {
  const stripped = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (stripped.startsWith('{') && stripped.endsWith('}')) return stripped;
  const match = raw.match(/\{[\s\S]*\}/);
  return match ? match[0] : null;
}

export function parseModerationVerdict(
  rawText: string | undefined,
  opts?: { hasImageInput?: boolean; interactionStatus?: string },
): ModerationVerdict {
  const fallbackSafe: ModerationVerdict = {
    isAdult18Plus: false,
    confidence: 0,
    category: 'safe',
    reason: 'No explicit 18+ content detected.',
  };

  const trimmed = (rawText || '').trim();
  const status = (opts?.interactionStatus || '').toLowerCase();

  // If an image was sent and Gemini returned an empty/failed/safety-refused response, treat as flagged NSFW
  if (!trimmed || status === 'failed') {
    if (opts?.hasImageInput) {
      return {
        isAdult18Plus: true,
        confidence: 0.92,
        category: 'explicit_sexual',
        reason: '18+ explicit content blocked by safety filter.',
      };
    }
    return fallbackSafe;
  }

  const jsonCandidate = extractJsonObjectString(trimmed);
  if (jsonCandidate) {
    try {
      const parsed = JSON.parse(jsonCandidate) as Partial<ModerationVerdict>;
      const conf = Number(parsed.confidence);
      const validCategories = ['safe', 'nudity', 'explicit_sexual', 'nsfw_suggestive', 'other_unsafe'] as const;
      const cat = validCategories.includes(parsed.category as ModerationVerdict['category'])
        ? (parsed.category as ModerationVerdict['category'])
        : 'safe';
      return {
        isAdult18Plus: Boolean(parsed.isAdult18Plus),
        confidence: Number.isFinite(conf) ? Math.min(1, Math.max(0, conf)) : 0,
        category: cat,
        reason: typeof parsed.reason === 'string' && parsed.reason.trim() ? parsed.reason.trim().slice(0, 180) : fallbackSafe.reason,
      };
    } catch {
      // fall through to safety refusal check
    }
  }

  if (/\b(cannot|can't|unable|policy|safety|explicit|nudity|sexual|adult|nsfw|inappropriate)\b/i.test(trimmed)) {
    return {
      isAdult18Plus: true,
      confidence: 0.88,
      category: 'explicit_sexual',
      reason: 'Explicit adult content detected during safety analysis.',
    };
  }

  return fallbackSafe;
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  try {
    let callerUid = 'anonymous';
    if (isAdminConfigured()) {
      const caller = await verifyCaller(req, true);
      callerUid = caller.uid;
    } else {
      const bearer = extractBearerToken(req);
      if (!bearer) {
        throw new HttpError(401, 'Missing Authorization Bearer token.');
      }
      callerUid = await verifyFirebaseIdTokenRest(bearer);
    }

    const body = ModerateMediaSchema.parse(await parseJsonBody(req));

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new HttpError(503, 'Safety moderation service key is not configured on the server.');
    }

    let imageBase64 = normalizeBase64Payload(body.frameBase64 || '');
    let imageMime: 'image/jpeg' | 'image/png' | 'image/webp' = body.frameMimeType;

    if (!imageBase64 && body.mediaType === 'image' && body.mediaUrl) {
      const fetched = await resolveRemoteImageBase64(body.mediaUrl);
      if (fetched) {
        imageBase64 = fetched.data;
        imageMime = fetched.mimeType;
      }
    }

    if (!imageBase64 && !body.caption.trim()) {
      return jsonResponse(200, {
        ok: true,
        pass: body.pass,
        flagged: false,
        verdict: {
          isAdult18Plus: false,
          confidence: 0,
          category: 'safe',
          reason: 'No media frame or caption supplied for this pass.',
        },
      });
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const inputParts: Array<
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    > = [];

    if (imageBase64) {
      inputParts.push({
        type: 'image',
        mime_type: imageMime,
        data: imageBase64,
      });
    }

    inputParts.push({
      type: 'text',
      text: `Background safety pass #${body.pass}/3 for ${body.kind} (${body.mediaType}).${
        body.caption ? ` Caption: "${body.caption}"` : ' No caption provided.'
      } Classify whether this contains 18+ adult nudity, exposed breasts/genitalia, pornography, or sexually explicit content.`,
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: inputParts,
      system_instruction: MODERATION_SYSTEM_INSTRUCTION,
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: MODERATION_RESPONSE_SCHEMA,
      },
    });

    const outputsFallback = Array.isArray((interaction as { outputs?: Array<{ text?: string }> }).outputs)
      ? (interaction as { outputs?: Array<{ text?: string }> }).outputs
          ?.map((o) => o?.text || '')
          .filter(Boolean)
          .join('\n')
      : '';
    const rawOutputText = interaction.output_text || outputsFallback;
    const verdict = parseModerationVerdict(rawOutputText, {
      hasImageInput: Boolean(imageBase64),
      interactionStatus: (interaction as { status?: string }).status,
    });
    const minThreshold = verdict.category === 'nudity' || verdict.category === 'explicit_sexual' ? 0.55 : 0.62;
    const flagged = verdict.isAdult18Plus && verdict.confidence >= minThreshold;

    if (flagged && isAdminConfigured()) {
      try {
        await getAdminFirestore().collection('moderation_flags').add({
          uid: callerUid,
          kind: body.kind,
          itemId: body.itemId,
          pass: body.pass,
          verdict,
          createdAt: FieldValue.serverTimestamp(),
        });
        if (callerUid !== 'anonymous') {
          const adminRtdb = getAdminRtdb();
          if (body.kind === 'story') {
            await adminRtdb.ref(`stories/${callerUid}/${body.itemId}`).remove().catch(() => undefined);
          } else if (body.kind === 'profile') {
            await adminRtdb.ref(`users/${callerUid}/pfp`).set('').catch(() => undefined);
          } else if (body.kind === 'cover') {
            await adminRtdb.ref(`users/${callerUid}/coverPhoto`).set('').catch(() => undefined);
          } else if (body.kind === 'group') {
            await adminRtdb.ref(`groups/${body.itemId}/pfp`).set('').catch(() => undefined);
          } else {
            await Promise.all([
              adminRtdb.ref(`posts/${callerUid}/${body.itemId}`).remove(),
              adminRtdb.ref(`post_reactions/${callerUid}_${body.itemId}`).remove(),
              adminRtdb.ref(`post_comments/${callerUid}_${body.itemId}`).remove(),
            ]).catch(() => undefined);
          }
        }
      } catch {
        // Non-fatal server log cleanup failure
      }
    }

    return jsonResponse(200, {
      ok: true,
      pass: body.pass,
      flagged,
      verdict,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return jsonResponse(400, { error: err.issues[0]?.message || 'Invalid moderation request payload.' });
    }
    return handleFunctionError(err);
  }
}
