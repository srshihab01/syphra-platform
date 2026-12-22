import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getDatabase, type Database } from 'firebase-admin/database';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { firebaseConfig } from '../firebase-config.ts';

let adminApp: App | null = null;
let initAttempted = false;

function parseServiceAccountFromEnv(): ServiceAccount | null {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as {
        project_id?: string;
        client_email?: string;
        private_key?: string;
        projectId?: string;
        clientEmail?: string;
        privateKey?: string;
      };
      const projectId = parsed.project_id || parsed.projectId;
      const clientEmail = parsed.client_email || parsed.clientEmail;
      const privateKey = (parsed.private_key || parsed.privateKey || '').replace(/\\n/g, '\n');
      if (projectId && clientEmail && privateKey) {
        return { projectId, clientEmail, privateKey };
      }
    } catch (err) {
      console.error('Invalid FIREBASE_SERVICE_ACCOUNT env var:', err);
    }
  }

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n').trim();

  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey };
  }
  return null;
}

export function getFirebaseAdminApp(): App | null {
  if (adminApp) return adminApp;
  if (getApps().length > 0) {
    adminApp = getApps()[0];
    return adminApp;
  }
  if (initAttempted) return null;
  initAttempted = true;

  const serviceAccount = parseServiceAccountFromEnv();
  if (!serviceAccount) {
    return null;
  }

  const databaseURL =
    process.env.FIREBASE_DB_URL?.trim() || process.env.FIREBASE_DATABASE_URL?.trim() || firebaseConfig.databaseURL;

  try {
    adminApp = initializeApp({
      credential: cert(serviceAccount),
      databaseURL,
    });
    return adminApp;
  } catch (err) {
    console.error('Failed to initialize Firebase Admin SDK:', err);
    return null;
  }
}

export function isAdminConfigured(): boolean {
  return getFirebaseAdminApp() !== null;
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
