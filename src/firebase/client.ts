import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getDatabase, type Database } from 'firebase/database';
import { getFirestore, doc, getDocFromServer, type Firestore } from 'firebase/firestore';
import { getAnalytics, type Analytics } from 'firebase/analytics';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  databaseURL: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId: string;
}

export let app: FirebaseApp;
export let auth: Auth;
export let rtdb: Database;
export let firestore: Firestore;
export let analytics: Analytics | null = null;

let initPromise: Promise<FirebaseApp> | null = null;

const CONFIG_CACHE_KEY = 'syphra_fb_cfg_v1';

async function loadFirebaseWebConfig(): Promise<FirebaseWebConfig> {
  if (typeof sessionStorage !== 'undefined') {
    try {
      const cached = sessionStorage.getItem(CONFIG_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as Partial<FirebaseWebConfig>;
        if (parsed?.apiKey && parsed?.projectId && parsed?.appId) {
          return parsed as FirebaseWebConfig;
        }
      }
    } catch {
      // ignore storage/parse error
    }
  }

  const res = await fetch('/api/firebase-config', { cache: 'default' });
  if (!res.ok) {
    throw new Error(`Failed to load Firebase configuration (${res.status})`);
  }
  const cfg = (await res.json()) as FirebaseWebConfig;
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(cfg));
    } catch {
      // ignore
    }
  }
  return cfg;
}

export async function initFirebaseClient(): Promise<FirebaseApp> {
  if (app) return app;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const firebaseConfig = await loadFirebaseWebConfig();

    app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(app);
    rtdb = getDatabase(app);
    firestore = getFirestore(app);

    if (typeof window !== 'undefined') {
      try {
        analytics = getAnalytics(app);
      } catch {
        analytics = null;
      }
    }

    return app;
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

export async function testFirestoreConnection(): Promise<void> {
  if (typeof window === 'undefined' || !firestore) return;
  try {
    await getDocFromServer(doc(firestore, 'system_settings', 'feature_limits'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore offline check: unable to reach server yet.');
    }
  }
}
