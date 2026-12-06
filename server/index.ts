import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { getDataPaths, openDatabase } from './db/database.js';
import { seedDemoDataIfEmpty } from './db/seedDemo.js';
import { createApiRouter } from './routes/api.js';
import { needsFirstRunSetup } from './services/authService.js';
import type { DbContext } from './services/backupService.js';
import {
  API_SECRET_HEADER,
  createSetupCodeGuard,
  generateSetupCode,
  isAllowedHostHeader,
  isSameLoopbackOrigin,
  timingSafeEqualString,
} from './utils/apiSecurity.js';
import { errorHandlerMiddleware } from './utils/errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export type AppMode = 'electron' | 'web';

export interface CreateAppOptions {
  customDistDir?: string;
  mode?: AppMode;
  apiSecret?: string;
  setupCode?: string;
  allowedOrigins?: string[];
  port?: number;
}

const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self' blob:",
  "object-src 'self' blob:",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export function createApp(
  dbOrCtx: DatabaseSync | DbContext,
  customDistDirOrOptions?: string | CreateAppOptions
): express.Express {
  const ctx: DbContext = 'db' in dbOrCtx ? dbOrCtx : { db: dbOrCtx, paths: getDataPaths() };
  const options: CreateAppOptions =
    typeof customDistDirOrOptions === 'string'
      ? { customDistDir: customDistDirOrOptions }
      : (customDistDirOrOptions ?? {});

  const mode: AppMode = options.mode ?? 'web';
  const apiSecret = options.apiSecret?.trim() || undefined;
  const allowedCrossOrigins =
    mode === 'electron'
      ? new Set<string>()
      : new Set((options.allowedOrigins ?? []).map((o) => o.trim()).filter(Boolean));

  const app = express();
  app.disable('x-powered-by');

  // Security headers on every response
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', CSP_POLICY);
    next();
  });

  // DNS-rebinding defence: only accept loopback Host headers matching this port
  app.use((req, res, next) => {
    const localPort = options.port ?? req.socket?.localPort;
    if (!isAllowedHostHeader(req.headers.host, localPort)) {
      res.status(403).json({ error: 'Forbidden: invalid Host header.' });
      return;
    }
    next();
  });

  // Strict origin / CORS check: no wildcard CORS; allow only configured dev origins in web mode
  app.use((req, res, next) => {
    const localPort = options.port ?? req.socket?.localPort;
    const rawOrigin = req.headers.origin;
    if (rawOrigin !== undefined) {
      if (typeof rawOrigin !== 'string') {
        res.status(403).json({ error: 'Forbidden: invalid Origin header.' });
        return;
      }
      const origin = rawOrigin.trim();
      if (isSameLoopbackOrigin(origin, localPort)) {
        if (req.method === 'OPTIONS') {
          res.status(204).end();
          return;
        }
        next();
        return;
      }
      if (allowedCrossOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-Lekhyra-Secret, X-Lekhyra-Setup-Code'
        );
        if (req.method === 'OPTIONS') {
          res.status(204).end();
          return;
        }
        next();
        return;
      }
      res.status(403).json({ error: 'Forbidden: cross-origin request rejected.' });
      return;
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '4mb' }));

  // Per-launch secret required on every /api request when configured (Electron mode)
  if (apiSecret) {
    app.use('/api', (req, res, next) => {
      const provided = req.headers[API_SECRET_HEADER];
      if (typeof provided !== 'string' || !timingSafeEqualString(provided, apiSecret)) {
        res.status(403).json({ error: 'Forbidden: missing or invalid API secret.' });
        return;
      }
      next();
    });
  }

  const setupGuard = createSetupCodeGuard({
    hasApiSecret: Boolean(apiSecret),
    initialSetupCode: options.setupCode,
  });

  app.use(
    '/api',
    createApiRouter(ctx, setupGuard, {
      pinnedOrigins: Array.from(allowedCrossOrigins),
    })
  );
  app.use(errorHandlerMiddleware);

  const candidateDirs = [
    options.customDistDir,
    path.resolve(__dirname, '../../dist'),
    path.resolve(process.cwd(), 'dist'),
  ].filter(Boolean) as string[];

  const distDir = candidateDirs.find((d) => fs.existsSync(path.join(d, 'index.html')));
  if (distDir) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

const isEntryPoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntryPoint) {
  const paths = getDataPaths();
  const db = openDatabase(paths.databasePath);
  if (process.env.SEED_DEMO === '1') {
    seedDemoDataIfEmpty(db);
  }

  const needsSetup = needsFirstRunSetup(db);
  const setupCode = needsSetup ? generateSetupCode() : undefined;
  const isProd = process.env.NODE_ENV === 'production';
  const allowedOrigins = isProd
    ? []
    : [
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        ...(process.env.DEV_CLIENT_ORIGIN ? [process.env.DEV_CLIENT_ORIGIN] : []),
      ];

  const port = Number(process.env.PORT || 3001);
  const app = createApp(
    { db, paths },
    {
      mode: 'web',
      setupCode,
      allowedOrigins,
      port,
    }
  );

  app.listen(port, '127.0.0.1', () => {
    console.log(`Lekhyra API listening on http://localhost:${port} (127.0.0.1:${port})`);
    if (setupCode) {
      console.log('');
      console.log('============================================================');
      console.log('[Lekhyra] First-run administrator setup required.');
      console.log(`[Lekhyra] One-time setup code: ${setupCode}`);
      console.log('============================================================');
      console.log('');
    }
  });
  // Listen on IPv6 ::1 as well (ignoring if IPv6 loopback is unavailable) so localhost resolves seamlessly
  try {
    const v6App = app.listen(port, '::1');
    v6App.on('error', () => {
      // ignore if IPv6 loopback disabled or already bound
    });
  } catch {
    // ignore IPv6 bind errors
  }
}
