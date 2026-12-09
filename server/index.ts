import express from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import https from 'node:https';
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
  DEFAULT_WEB_ALLOWED_HOSTS,
  DEFAULT_WEB_ALLOWED_ORIGINS,
  createSetupCodeGuard,
  generateSetupCode,
  isAllowedHostHeader,
  isSameAllowedHostOrigin,
  isSameLoopbackOrigin,
  parseCommaSeparatedEnv,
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
  allowedHosts?: string[];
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
  const allowedHostNames =
    mode === 'electron'
      ? new Set<string>()
      : new Set(
          [
            ...DEFAULT_WEB_ALLOWED_HOSTS,
            ...(options.allowedHosts ?? []),
            ...parseCommaSeparatedEnv(process.env.ALLOWED_HOSTS),
          ]
            .map((h) => h.trim().toLowerCase())
            .filter(Boolean)
        );
  const allowedCrossOrigins =
    mode === 'electron'
      ? new Set<string>()
      : new Set(
          [
            ...DEFAULT_WEB_ALLOWED_ORIGINS,
            ...(options.allowedOrigins ?? []),
            ...parseCommaSeparatedEnv(process.env.ALLOWED_ORIGINS),
          ]
            .map((o) => o.trim())
            .filter(Boolean)
        );

  const app = express();
  app.disable('x-powered-by');
  if (mode === 'web') {
    app.set('trust proxy', 'loopback');
  }

  // Security headers on every response
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', CSP_POLICY);
    next();
  });

  // DNS-rebinding defence: accept loopback Host headers and configured web hosts (e.g. lekhyra.com)
  app.use((req, res, next) => {
    const localPort = options.port ?? req.socket?.localPort;
    if (!isAllowedHostHeader(req.headers.host, localPort, allowedHostNames)) {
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
      const requestHost =
        typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : '';
      let isSameHostOrigin: boolean;
      try {
        const parsedOrigin = new URL(origin);
        const reqHostname = requestHost.split(':')[0];
        isSameHostOrigin =
          parsedOrigin.hostname.toLowerCase() === reqHostname &&
          (isSameLoopbackOrigin(origin, localPort) ||
            isSameAllowedHostOrigin(origin, localPort, allowedHostNames));
      } catch {
        isSameHostOrigin = false;
      }

      if (isSameHostOrigin) {
        if (req.method === 'OPTIONS') {
          res.status(204).end();
          return;
        }
        next();
        return;
      }
      if (
        allowedCrossOrigins.has(origin) ||
        isSameAllowedHostOrigin(origin, localPort, allowedHostNames)
      ) {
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

  // Safe performance telemetry without sensitive payloads or query strings
  app.use('/api', (req, res, next) => {
    const startNs = process.hrtime.bigint();
    const origEnd = res.end.bind(res);
    res.end = ((...args: Parameters<typeof res.end>) => {
      const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      if (!res.headersSent) {
        res.setHeader('X-Response-Time-Ms', elapsedMs.toFixed(1));
      }
      if (elapsedMs > 250 && process.env.NODE_ENV !== 'test') {
        console.warn(
          `[telemetry] slow API ${req.method} ${req.path} -> ${res.statusCode} (${elapsedMs.toFixed(1)}ms)`
        );
      }
      return origEnd(...args);
    }) as typeof res.end;
    next();
  });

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
    const spaLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 600,
      standardHeaders: true,
      legacyHeaders: false,
    });
    app.use(express.static(distDir));
    app.get('/{*splat}', spaLimiter, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

function resolveLocalTlsOptions(): https.ServerOptions | null {
  if (process.env.DISABLE_HTTPS === '1') return null;

  const keyPath = process.env.HTTPS_KEY_PATH?.trim();
  const certPath = process.env.HTTPS_CERT_PATH?.trim();
  if (keyPath && certPath && fs.existsSync(keyPath) && fs.existsSync(certPath)) {
    return {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath),
    };
  }

  const envPfx = process.env.HTTPS_PFX_PATH?.trim();
  const candidateRoots = [process.cwd(), path.resolve(__dirname, '../..')];
  const pfxPath =
    (envPfx && fs.existsSync(envPfx) ? envPfx : undefined) ??
    candidateRoots
      .map((root) => path.join(root, 'certs', 'lekhyra-local-https.pfx'))
      .find((p) => fs.existsSync(p));

  if (!pfxPath) return null;

  let passphrase = process.env.HTTPS_PFX_PASSPHRASE;
  if (passphrase === undefined) {
    const passPath = pfxPath.replace(/\.pfx$/i, '.pass');
    if (fs.existsSync(passPath)) {
      passphrase = fs.readFileSync(passPath, 'utf8').trim();
    }
  }

  return {
    pfx: fs.readFileSync(pfxPath),
    ...(passphrase !== undefined ? { passphrase } : {}),
  };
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
    ? [...DEFAULT_WEB_ALLOWED_ORIGINS, ...parseCommaSeparatedEnv(process.env.ALLOWED_ORIGINS)]
    : [
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://lekhyra.com:5173',
        'http://www.lekhyra.com:5173',
        'https://localhost:5173',
        'https://127.0.0.1:5173',
        'https://lekhyra.com:5173',
        'https://www.lekhyra.com:5173',
        ...DEFAULT_WEB_ALLOWED_ORIGINS,
        ...parseCommaSeparatedEnv(process.env.ALLOWED_ORIGINS),
        ...(process.env.DEV_CLIENT_ORIGIN ? [process.env.DEV_CLIENT_ORIGIN] : []),
      ];
  const allowedHosts = [
    ...DEFAULT_WEB_ALLOWED_HOSTS,
    ...parseCommaSeparatedEnv(process.env.ALLOWED_HOSTS),
  ];

  const port = Number(process.env.PORT || 3001);
  const bindHost = process.env.HOST?.trim() || '127.0.0.1';
  const app = createApp(
    { db, paths },
    {
      mode: 'web',
      setupCode,
      allowedOrigins,
      allowedHosts,
      port,
    }
  );

  const tlsOptions = resolveLocalTlsOptions();
  const protocol = tlsOptions ? 'https' : 'http';
  const onListening = () => {
    console.log(
      `Lekhyra API listening on ${protocol}://lekhyra.com:${port} and ${protocol}://localhost:${port} (${bindHost}:${port})`
    );
    if (setupCode) {
      console.log('');
      console.log('============================================================');
      console.log('[Lekhyra] First-run administrator setup required.');
      console.log(`[Lekhyra] One-time setup code: ${setupCode}`);
      console.log('============================================================');
      console.log('');
    }
  };

  if (tlsOptions) {
    https.createServer(tlsOptions, app).listen(port, bindHost, onListening);
  } else {
    app.listen(port, bindHost, onListening);
  }
  // Listen on IPv6 ::1 as well (ignoring if IPv6 loopback is unavailable) so localhost resolves seamlessly
  try {
    const v6App = tlsOptions
      ? https.createServer(tlsOptions, app).listen(port, '::1')
      : app.listen(port, '::1');
    v6App.on('error', () => {
      // ignore if IPv6 loopback disabled or already bound
    });
  } catch {
    // ignore IPv6 bind errors
  }
}
