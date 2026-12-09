import express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { INDIAN_STATES } from '../../shared/indianStates.js';
import { STATUTORY_DISCLAIMER } from '../../shared/types.js';
import { getDataPaths } from '../db/database.js';
import type { DbContext } from '../services/backupService.js';
import type { SetupCodeGuard } from '../utils/apiSecurity.js';
import { errorHandlerMiddleware, notFound } from '../utils/errors.js';
import { registerBusinessRoutes } from './businessRoutes.js';
import { registerCatalogRoutes } from './catalogRoutes.js';
import { registerInvoiceRoutes } from './invoiceRoutes.js';
import { attachAuth, requireAuth, requireBusinessAccess, requireWriteRole } from './middleware.js';
import { createPlatformRouter } from './platformRoutes.js';
import { registerPaymentRoutes } from './paymentRoutes.js';
import type { WebAuthnServerConfig } from '../services/webauthnService.js';
import { registerReportRoutes } from './reportRoutes.js';
import { registerTaxRoutes } from './taxRoutes.js';
import { registerWorkflowRoutes } from './workflowRoutes.js';

export function createApiRouter(
  dbOrCtx: DatabaseSync | DbContext,
  setupGuard?: SetupCodeGuard,
  webauthnConfig?: WebAuthnServerConfig
): express.Router {
  const ctx: DbContext = 'db' in dbOrCtx ? dbOrCtx : { db: dbOrCtx, paths: getDataPaths() };

  const router = express.Router();

  // Attach authenticated user if Bearer/query token present
  router.use(attachAuth(ctx));

  router.get('/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  router.get('/states', (_req, res) => {
    res.json({ states: INDIAN_STATES, disclaimer: STATUTORY_DISCLAIMER });
  });

  // Auth, users, settings, backup/restore routes
  router.use(createPlatformRouter(ctx, setupGuard, webauthnConfig));

  // Enforce authentication and per-tenant authorization for all business routes
  router.use('/businesses', requireAuth);
  router.use('/businesses/:businessId', (req, res, next) => {
    // Allow GET /businesses/search to reach its dedicated collection search handler
    if (req.method === 'GET' && req.params.businessId === 'search') {
      next();
      return;
    }
    requireBusinessAccess(ctx)(req, res, next);
  });
  router.use('/businesses/:businessId/*splat', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return requireWriteRole(req, res, next);
    }
    next();
  });

  registerBusinessRoutes(router, ctx);
  registerTaxRoutes(router, ctx);
  registerCatalogRoutes(router, ctx);
  registerInvoiceRoutes(router, ctx);
  registerPaymentRoutes(router, ctx);
  registerWorkflowRoutes(router, ctx);
  registerReportRoutes(router, ctx);

  router.use((_req, _res, next) => {
    next(notFound('API endpoint not found.'));
  });
  router.use(errorHandlerMiddleware);

  return router;
}
