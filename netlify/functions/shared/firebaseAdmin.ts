import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getDatabase, type Database } from 'firebase-admin/database';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { firebaseConfig } from '../firebase-config.ts';

let adminApp: App | null = null;
let initAttempted = false;
let lastInitErrorCode: string | null = null;

function stripEnvValue(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseServiceAccountFromEnv(): ServiceAccount | null {
  const rawJson = stripEnvValue(process.env.FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (rawJson) {
    let parsed: {
      project_id?: string;
      client_email?: string;
      private_key?: string;
      projectId?: string;
      clientEmail?: string;
      privateKey?: string;
    } | null = null;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      try {
        // Handle JSON pasted with unescaped literal newlines inside private_key
        parsed = JSON.parse(rawJson.replace(/\r?\n/g, '\\n'));
      } catch (err) {
        lastInitErrorCode = 'INVALID_SERVICE_ACCOUNT_JSON';
        console.error('Invalid FIREBASE_SERVICE_ACCOUNT env var:', err);
      }
    }
    if (parsed) {
      const projectId = (parsed.project_id || parsed.projectId || '').trim();
      const clientEmail = (parsed.client_email || parsed.clientEmail || '').trim();
      const privateKey = (parsed.private_key || parsed.privateKey || '').replace(/\\n/g, '\n').trim();
      if (projectId && clientEmail && privateKey) {
        return { projectId, clientEmail, privateKey };
      }
      lastInitErrorCode = 'MISSING_SERVICE_ACCOUNT_FIELDS';
    }
  }

  const projectId = stripEnvValue(process.env.FIREBASE_PROJECT_ID);
  const clientEmail = stripEnvValue(process.env.FIREBASE_CLIENT_EMAIL);
  const privateKey = stripEnvValue(process.env.FIREBASE_PRIVATE_KEY).replace(/\\n/g, '\n').trim();

  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey };
  }
  if (!lastInitErrorCode) {
    lastInitErrorCode = 'MISSING_ADMIN_ENV';
  }
  return null;
}

export function getFirebaseAdminApp(): App | null {
  if (adminApp) return adminApp;
  if (getApps().length > 0) {
    adminApp = getApps()[0];
    lastInitErrorCode = null;
    return adminApp;
  }
  if (initAttempted) return null;
  initAttempted = true;

  const serviceAccount = parseServiceAccountFromEnv();
  if (!serviceAccount) {
    return null;
  }

  const databaseURL =
    stripEnvValue(process.env.FIREBASE_DB_URL) ||
    stripEnvValue(process.env.FIREBASE_DATABASE_URL) ||
    firebaseConfig.databaseURL;

  try {
    adminApp = initializeApp({
      credential: cert(serviceAccount),
      databaseURL,
    });
    lastInitErrorCode = null;
    return adminApp;
  } catch (err) {
    lastInitErrorCode = 'ADMIN_INIT_FAILED';
    console.error('Failed to initialize Firebase Admin SDK:', err);
    return null;
  }
}

export function isAdminConfigured(): boolean {
  return getFirebaseAdminApp() !== null;
}

export function getFirebaseAdminInitError(): string | null {
  getFirebaseAdminApp();
  return lastInitErrorCode;
}

export function getAdminAuth(): Auth {
  const app = getFirebaseAdminApp();
  if (!app) throw new Error('Firebase Admin SDK is not configured on the server.');
  return getAuth(app);
}

export function getAdminFirestore(): Firestore {
  const app = getFirebaseAdminApp();
  if (!app) throw new Error('Firebase Admin SDK is not configured on the server.');
  return getFirestore(app);
}

export function getAdminRtdb(): Database {
  const app = getFirebaseAdminApp();
  if (!app) throw new Error('Firebase Admin SDK is not configured on the server.');
  return getDatabase(app);
}
