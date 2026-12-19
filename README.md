# Syphra — Social & Private Messaging Platform

Syphra is a modular TypeScript + Vite + Tailwind CSS v4 social and real-time messaging web application backed by Firebase Authentication, Firebase Realtime Database, Cloud Firestore (Firebase Spark Free Tier), Cloudinary signed media uploads, and Netlify Functions.

---

## Architecture Overview

- **Frontend (`src/`)**: Pure TypeScript DOM architecture with zero frontend framework overhead.
  - `src/app/`: Application state, shell template (`Syphra` wordmark header, slide-out drawer with `./assets/brand.png` + social links, floating pill bottom navigation, separate `+` composer button, preserved Profile / Stories / Group Profile / Group Settings / Settings / Search / Call screens).
  - `src/auth/`: Sign in / sign up, suspension & strike enforcement, broadcast profile sync, global feature limits listener.
  - `src/posts/`, `src/reels/`, `src/stories/`: Engagement-ranked feed, Viewport IntersectionObserver auto-play/pause, 24h stories, vertical reels.
  - `src/chat/`, `src/calls/`, `src/groups/`: 1:1 & group real-time chat, WebRTC calls (`RTCPeerConnection` + TURN/STUN), replies, forward, voice notes, typing & read receipts.
  - `src/security/`: Server-backed Chat Lock (regular password >= 8 chars, any characters, unlimited length, scrypt-hashed server-side, memory-only HMAC unlock token), 2FA passcode (lazy migration + hashed verification), device session tracking & revocation, blocked users.
  - `src/notifications/`, `src/pages/`: Real-time notifications screen, support tickets, safety & bug reports, About / Contact / Disclaimer / Privacy / Terms screens.
- **Backend (`netlify/functions/` + `server.ts`)**:
  - `firebase-config.ts`: Serves the Firebase Web SDK configuration (`nexagen-313cd`) directly from Netlify Functions (`/api/firebase-config`) without any `VITE_` client environment variables.
  - `health.ts`: Public status check (`/api/health`).
  - `media-sign.ts`: Generates signed Cloudinary upload parameters (`/api/media-sign`).
  - `auth-login-check.ts`: Login rate-limiting and security event logging (`/api/auth-login-check`).
  - `security-chatlock.ts`: Scrypt Chat Lock password hashing, verification, and HMAC token issuance (`/api/security-chatlock`).
  - `security-2fa.ts`: Server-verified 2FA passcode management & legacy migration (`/api/security-2fa`).
  - `security-session.ts`: Device session registration and remote token revocation (`/api/security-session`).
  - `reports.ts`: Authenticated safety/bug report intake (`/api/reports`).
  - `admin-action.ts`: Authenticated external Admin App API (`/api/admin-action`).

---

## Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy environment template and populate secrets locally (optional for client-only Firebase features; required for full server-side security & Cloudinary signed uploads):
   ```bash
   cp .env.example .env
   ```
3. Run development server (Express + Vite middleware on port 3000):
   ```bash
   npm run dev
   ```
4. Run type-checks, security rules lint, unit tests, and production build:
   ```bash
   npm test
   npm run lint:all
   npm run build
   ```

---

## Environment Variables (Netlify Dashboard -> Site Configuration -> Environment Variables)

### Required Server-Only Secrets (Netlify Environment Variables)
| Variable | Purpose |
| --- | --- |
| `FIREBASE_SERVICE_ACCOUNT` | Full Firebase Admin SDK service account JSON file content (connects Auth, Realtime Database, and Cloud Firestore together) |
| `FIREBASE_DB_URL` | `https://nexagen-313cd-default-rtdb.firebaseio.com` (Realtime Database URL) |
| `SYPHRA_SESSION_SECRET` | Random secret (`openssl rand -hex 32`) for Chat Lock unlock tokens (optional fallback derives from `FIREBASE_SERVICE_ACCOUNT`) |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary Free Tier cloud name (`Option A` media hosting) |
| `CLOUDINARY_API_KEY` | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret (stays strictly on Netlify server; never bundled into client JS) |

Note: `FIREBASE_SERVICE_ACCOUNT` + `FIREBASE_DB_URL` automatically connect Firebase Auth, Realtime Database, and Cloud Firestore via Firebase Admin SDK (`FIRESTORE_URL` and legacy `FIREBASE_DB_SECRET` are optional). Firebase Web Client SDK config (`nexagen-313cd`) lives directly inside `netlify/functions/firebase-config.ts` and is served cleanly via `/api/firebase-config`.

---

## Deploying to Netlify + Firebase Spark

1. **Deploy Firebase Security Rules**:
   ```bash
   firebase deploy --only firestore:rules,database
   ```
2. **Netlify Build Settings**:
   - Build command: `npm run build`
   - Publish directory: `dist`
   - Functions directory: `netlify/functions`
   - `/api/*` redirects automatically to `/.netlify/functions/:splat` via `netlify.toml`.
3. **Cloudinary Free Tier Setup**:
   - Create a free Cloudinary account (25 monthly credits).
   - Copy Cloud Name, API Key, and API Secret into Netlify Environment Variables (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`).
   - When Cloudinary credentials are absent, Syphra gracefully compresses images client-side via `<canvas>` to keep RTDB documents small on Spark Free Tier.

---

## External Admin App Remote Control Compatibility

Syphra intentionally includes **NO platform Admin Dashboard UI** inside the user-facing app. External separate Admin Apps continue controlling Syphra in two supported ways:

1. **Direct Firebase Paths** (compatible with your existing Admin HTML / Admin SDK tools):
   - `users/{uid}` -> `blocked_until`, `permanentlyDisabled`, `warning`, `isVerified`
   - `broadcast_channel` & `users/nexgen_officials` -> official channel branding & verified flag
   - `system_settings/feature_limits` -> `post_setting`, `post_disabled`, `story_setting`, `story_disabled`
   - `blue_tick_requests/{key}` & `groups/{groupId}/isVerified`
   - Firestore `reports`, `support_tickets`, `notifications`, `admins/{uid}`
2. **Authenticated Server Endpoint (`POST /api/admin-action`)**:
   - Actions: `setUserModeration`, `resolveBlueTick`, `updateBroadcastChannel`, `updateFeatureLimits`, `resolveReport`, `setAdminRole`.
   - Requires Bearer ID token belonging to `admins/{uid}`, custom claim `admin: true`, or `admin@nexgen.com`.

---

## Limitations & Notes

- **WebRTC Calls**: Built with public STUN servers (`stun.l.google.com`). Symmetric corporate/mobile NATs may require configuring a TURN server if direct peer-to-peer ICE fails.
- **2FA Enforcement**: Syphra uses Firebase Email/Password & synthetic phone auth plus an in-app verified 2FA check (`security-2fa.ts`). True pre-token SMS/TOTP MFA at Firebase Identity Platform level requires Firebase Blaze/Identity Platform upgrade.
- **Offline Banner & Firebase Rules**: Be sure to run `firebase deploy --only firestore:rules,database` whenever modifying `firestore.rules` or `database.rules.json`.
