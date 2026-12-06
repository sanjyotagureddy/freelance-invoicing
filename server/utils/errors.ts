import type { NextFunction, Request, Response } from 'express';
import { z, ZodError } from 'zod';

export interface FieldValidationError {
  field: string;
  message: string;
}

export interface ApiErrorPayload {
  error: string;
  code: string;
  fields?: FieldValidationError[];
}

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(message: string, statusCode = 400, code = 'APP_ERROR', details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function badRequest(message: string, code = 'BAD_REQUEST', details?: unknown): AppError {
  return new AppError(message, 400, code, details);
}

export function unauthorized(message = 'Authentication required.'): AppError {
  return new AppError(message, 401, 'UNAUTHORIZED');
}

export function forbidden(message = 'Permission denied.'): AppError {
  return new AppError(message, 403, 'FORBIDDEN');
}

export function notFound(message = 'Resource not found.'): AppError {
  return new AppError(message, 404, 'NOT_FOUND');
}

export function conflict(message = 'Resource conflict', code = 'CONFLICT'): AppError {
  return new AppError(message, 409, code);
}

export function tooManyRequests(
  message = 'Too many attempts. Please wait before trying again.',
  code = 'RATE_LIMITED',
  details?: unknown
): AppError {
  return new AppError(message, 429, code, details);
}

export function internalError(
  message = 'An unexpected internal error occurred. Please try again.'
): AppError {
  return new AppError(message, 500, 'INTERNAL_ERROR');
}

export function parsePartialSchema<T extends z.ZodRawShape>(
  schema: z.ZodObject<T>,
  body: unknown
): Partial<z.output<z.ZodObject<T>>> {
  const obj = z.looseObject({}).parse(body);
  const pickMask: Record<string, true> = {};
  for (const key of Object.keys(obj)) {
    if (key in schema.shape && obj[key] !== undefined) {
      pickMask[key] = true;
    }
  }
  return schema.pick(pickMask as Parameters<typeof schema.pick>[0]).parse(obj) as Partial<
    z.output<z.ZodObject<T>>
  >;
}

export function formatZodIssues(err: ZodError): FieldValidationError[] {
  return err.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.map(String).join('.') : '_root',
    message: issue.message,
  }));
}

export function formatZodMessage(fields: FieldValidationError[]): string {
  if (fields.length === 0) return 'Invalid request payload.';
  const summary = fields
    .slice(0, 3)
    .map((f) => (f.field === '_root' ? f.message : `${f.field}: ${f.message}`))
    .join('; ');
  const extra = fields.length > 3 ? ` (+${fields.length - 3} more)` : '';
  return `Validation failed: ${summary}${extra}`;
}

export function getErrorMessage(err: unknown, fallback = 'Unexpected error'): string {
  if (err instanceof ZodError) {
    return formatZodMessage(formatZodIssues(err));
  }
  if (err instanceof Error) return err.message || fallback;
  if (typeof err === 'string' && err.trim()) return err;
  return fallback;
}

export function getErrorStatus(err: unknown, fallbackStatus = 400): number {
  if (err instanceof AppError) return err.statusCode;
  if (err instanceof ZodError) return 400;
  if (
    typeof err === 'object' &&
    err !== null &&
    'statusCode' in err &&
    typeof (err as { statusCode: unknown }).statusCode === 'number'
  ) {
    return (err as { statusCode: number }).statusCode;
  }
  return fallbackStatus;
}

export function normalizeRouteError(err: unknown): {
  statusCode: number;
  body: ApiErrorPayload;
  isInternal: boolean;
} {
  if (err instanceof AppError) {
    const fields = Array.isArray(err.details) ? (err.details as FieldValidationError[]) : undefined;
    return {
      statusCode: err.statusCode,
      body: {
        error: err.message,
        code: err.code,
        ...(fields && fields.length > 0 ? { fields } : {}),
      },
      isInternal: err.statusCode >= 500,
    };
  }

  if (err instanceof ZodError) {
    const fields = formatZodIssues(err);
    return {
      statusCode: 400,
      body: {
        error: formatZodMessage(fields),
        code: 'VALIDATION_ERROR',
        fields,
      },
      isInternal: false,
    };
  }

  if (typeof err === 'object' && err !== null) {
    const rec = err as { type?: unknown; status?: unknown; code?: unknown; message?: unknown };
    if (rec.type === 'entity.parse.failed' || (err instanceof SyntaxError && rec.status === 400)) {
      return {
        statusCode: 400,
        body: {
          error: 'Invalid JSON request body.',
          code: 'INVALID_JSON',
        },
        isInternal: false,
      };
    }
    if (rec.type === 'entity.too.large') {
      return {
        statusCode: 413,
        body: {
          error: 'Request payload is too large.',
          code: 'PAYLOAD_TOO_LARGE',
        },
        isInternal: false,
      };
    }
    if (rec.code === 'ERR_SQLITE_ERROR' && typeof rec.message === 'string') {
      if (/UNIQUE constraint failed/i.test(rec.message)) {
        return {
          statusCode: 409,
          body: {
            error: 'A record with these unique details already exists.',
            code: 'CONFLICT',
          },
          isInternal: false,
        };
      }
      if (/FOREIGN KEY constraint failed/i.test(rec.message)) {
        return {
          statusCode: 409,
          body: {
            error:
              'This record cannot be modified or removed because it is referenced by other records.',
            code: 'FOREIGN_KEY_CONFLICT',
          },
          isInternal: false,
        };
      }
    }
  }

  return {
    statusCode: 500,
    body: {
      error: 'An unexpected internal error occurred. Please try again.',
      code: 'INTERNAL_ERROR',
    },
    isInternal: true,
  };
}

export function sendRouteError(res: Response, err: unknown, _fallbackStatus = 400): void {
  if (res.headersSent) return;
  const normalized = normalizeRouteError(err);
  if (normalized.isInternal) {
    console.error('[Lekhyra API Error]', err);
  }
  if (
    err instanceof AppError &&
    err.statusCode === 429 &&
    err.details &&
    typeof (err.details as { retryAfterSec?: unknown }).retryAfterSec === 'number'
  ) {
    res.setHeader(
      'Retry-After',
      String(Math.max(1, Math.trunc((err.details as { retryAfterSec: number }).retryAfterSec)))
    );
  }
  res.status(normalized.statusCode).json(normalized.body);
}

export function errorHandlerMiddleware(
  err: unknown,
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(err);
    return;
  }
  const normalized = normalizeRouteError(err);
  if (normalized.isInternal) {
    console.error('[Lekhyra API Error]', err);
  }
  res.status(normalized.statusCode).json(normalized.body);
}
