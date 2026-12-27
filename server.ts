import 'dotenv/config';
import express, { type Request as ExpressRequest, type Response as ExpressResponse } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import adminActionHandler from './netlify/functions/admin-action.ts';
import appConfigHandler from './netlify/functions/app-config.ts';
import authAccountHandler from './netlify/functions/auth-account.ts';
import authEmailOtpHandler from './netlify/functions/auth-email-otp.ts';
import authLoginCheckHandler from './netlify/functions/auth-login-check.ts';
import deleteAccountHandler from './netlify/functions/delete-account.ts';
import firebaseConfigHandler from './netlify/functions/firebase-config.ts';
import healthHandler from './netlify/functions/health.ts';
import mediaSignHandler from './netlify/functions/media-sign.ts';
import moderateMediaHandler from './netlify/functions/moderate-media.ts';
import notificationsHandler from './netlify/functions/notifications.ts';
import publicContentHandler from './netlify/functions/public-content.ts';
import reportsHandler from './netlify/functions/reports.ts';
import security2faHandler from './netlify/functions/security-2fa.ts';
import securityAccountsHandler from './netlify/functions/security-accounts.ts';
import securityChatlockHandler from './netlify/functions/security-chatlock.ts';
import securityConvlockHandler from './netlify/functions/security-convlock.ts';
import securitySessionHandler from './netlify/functions/security-session.ts';
import sharePreviewHandler from './netlify/functions/share-preview.ts';

type WebFn = (req: Request) => Promise<Response>;

const FUNCTION_MAP: Record<string, WebFn> = {
  health: healthHandler,
  'app-config': appConfigHandler,
  'firebase-config': firebaseConfigHandler,
  'media-sign': mediaSignHandler,
  'moderate-media': moderateMediaHandler,
  'public-content': publicContentHandler,
  'share-preview': sharePreviewHandler,
  notifications: notificationsHandler,
  'auth-account': authAccountHandler,
  'auth-login-check': authLoginCheckHandler,
  'auth-email-otp': authEmailOtpHandler,
  'delete-account': deleteAccountHandler,
  'security-chatlock': securityChatlockHandler,
  'security-convlock': securityConvlockHandler,
  'security-2fa': security2faHandler,
  'security-accounts': securityAccountsHandler,
  'security-session': securitySessionHandler,
  reports: reportsHandler,
  'admin-action': adminActionHandler,
};

async function bridgeNetlifyFunction(req: ExpressRequest, res: ExpressResponse, fn: WebFn): Promise<void> {
  try {
    const protocol = req.protocol || 'http';
    const host = req.get('host') || 'localhost:3000';
    const url = `${protocol}://${host}${req.originalUrl}`;

    const headers = new Headers();
    Object.entries(req.headers).forEach(([k, v]) => {
      const lower = k.toLowerCase();
      if (lower === 'host' || lower === 'content-length' || lower === 'connection' || lower === 'transfer-encoding') {
        return;
      }
      if (typeof v === 'string') headers.set(k, v);
      else if (Array.isArray(v)) headers.set(k, v.join(','));
    });

    const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
    const bodyStr = hasBody && req.body !== undefined ? JSON.stringify(req.body) : undefined;

    const webReq = new Request(url, {
      method: req.method,
      headers,
      body: bodyStr,
    });

    const webRes = await fn(webReq);
    res.status(webRes.status);
    webRes.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });
    const text = await webRes.text();
    res.send(text);
  } catch (err) {
    console.error('Express Netlify bridge error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));

  const handleApiRoute = async (req: ExpressRequest, res: ExpressResponse) => {
    const fnName = String(req.params.fn || '').replace(/\.ts$/, '');
    const handler = FUNCTION_MAP[fnName];
    if (!handler) {
      res.status(404).json({ error: `Unknown API function: ${fnName}` });
      return;
    }
    await bridgeNetlifyFunction(req, res, handler);
  };

  app.all('/api/:fn', handleApiRoute);
  app.all('/.netlify/functions/:fn', handleApiRoute);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Syphra server listening on port ${port}`);
  });
}

void startServer();
