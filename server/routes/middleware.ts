import type { NextFunction, Request, Response } from 'express';
import type { UserDTO, UserRole } from '../../shared/types.js';
import { getSessionUser, userCanAccessBusiness } from '../services/authService.js';
import type { DbContext } from '../services/backupService.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      authToken?: string | null;
      authUser?: UserDTO | null;
      businessRole?: UserRole;
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.slice(7).trim() || null;
  }
  return null;
}

export function attachAuth(ctx: DbContext) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    req.authToken = token;
    req.authUser = token ? getSessionUser(ctx.db, token) : null;
    next();
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Administrator permission required.' });
    return;
  }
  next();
}

export function requireBusinessAccess(ctx: DbContext) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const rawId = req.params.businessId;
    const bizId = Number(rawId);
    if (!Number.isInteger(bizId) || bizId <= 0) {
      res.status(400).json({ error: 'Invalid business ID' });
      return;
    }
    const check = userCanAccessBusiness(ctx.db, req.authUser, bizId);
    if (!check.allowed) {
      res.status(403).json({ error: 'You do not have access to this business entity.' });
      return;
    }
    const activeBiz = ctx.db
      .prepare('SELECT id FROM businesses WHERE id = ? AND deleted_at IS NULL')
      .get(bizId);
    if (!activeBiz) {
      res.status(404).json({ error: `Business ${bizId} not found` });
      return;
    }
    req.businessRole = check.effectiveRole;
    next();
  };
}

export function requireWriteRole(req: Request, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const role = req.businessRole || req.authUser.role;
  if (role === 'viewer') {
    res.status(403).json({ error: 'Read-only viewer role cannot modify records.' });
    return;
  }
  next();
}
