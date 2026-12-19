const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: JSON_HEADERS,
  });
}

export interface SyphraFirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  databaseURL: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId: string;
}

export const firebaseConfig: SyphraFirebaseWebConfig = {
  apiKey: process.env.FIREBASE_WEB_API_KEY?.trim() || 'AIzaSyA-BzkBfgpLvNqq1MuG3aYE-RGSoT51kBw',
  authDomain: process.env.FIREBASE_WEB_AUTH_DOMAIN?.trim() || 'nexagen-313cd.firebaseapp.com',
  databaseURL:
    process.env.FIREBASE_DB_URL?.trim() ||
    process.env.FIREBASE_DATABASE_URL?.trim() ||
    process.env.FIREBASE_WEB_DATABASE_URL?.trim() ||
    'https://nexagen-313cd-default-rtdb.firebaseio.com',
  projectId: process.env.FIREBASE_PROJECT_ID?.trim() || process.env.FIREBASE_WEB_PROJECT_ID?.trim() || 'nexagen-313cd',
  storageBucket: process.env.FIREBASE_WEB_STORAGE_BUCKET?.trim() || 'nexagen-313cd.firebasestorage.app',
  messagingSenderId: process.env.FIREBASE_WEB_MESSAGING_SENDER_ID?.trim() || '374254095683',
  appId: process.env.FIREBASE_WEB_APP_ID?.trim() || '1:374254095683:web:ac6cac9be93846f3be33f6',
  measurementId: process.env.FIREBASE_WEB_MEASUREMENT_ID?.trim() || 'G-P3NP6Y57YK',
};

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }
  return jsonResponse(200, { ...firebaseConfig });
}
