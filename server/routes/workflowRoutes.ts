import type express from 'express';
import { z } from 'zod';
import type { DbContext } from '../services/backupService.js';
import {
  convertQuoteToInvoice,
  createQuote,
  createRecurringInvoice,
  deleteQuote,
  deleteRecurringInvoice,
  generateQuotePdfBuffer,
  listQuotes,
  listRecurringInvoices,
  runDueRecurringInvoices,
  updateQuoteStatus,
  updateRecurringInvoice,
} from '../services/workflowService.js';
import { sendRouteError } from '../utils/errors.js';
import { requireWriteRole } from './middleware.js';
import { parseId } from './routeHelpers.js';

const subItemSchema = z.object({
  label: z.string().min(1),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid sub-item date format (YYYY-MM-DD)')
    .nullable()
    .optional(),
  quantityMilli: z.number().int().positive().nullable().optional(),
  unitPricePaise: z.number().int().min(0).nullable().optional(),
  unit: z.string().trim().max(24).nullable().optional(),
  fuelType: z.enum(['PETROL', 'DIESEL', 'CNG']).nullable().optional(),
  amountPaise: z.number().int().min(0).nullable().optional(),
});

const lineItemSchema = z.object({
  serviceId: z.number().int().positive().nullable().optional(),
  itemKind: z.enum(['SERVICE', 'EXPENSE']).optional(),
  description: z.string().min(1),
  itemDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid expense/item date format (YYYY-MM-DD)')
    .nullable()
    .optional(),
  subItems: z.array(subItemSchema).optional(),
  sacCode: z.string().nullable().optional(),
  quantityMilli: z.number().int().positive(),
  unitPricePaise: z.number().int().min(0),
  discountPaise: z.number().int().min(0).optional(),
  pricingMode: z.enum(['EXCLUSIVE', 'INCLUSIVE']).optional(),
  gstRateId: z.number().int().positive().nullable().optional(),
  gstRateBpsOverride: z.number().int().min(0).max(10000).nullable().optional(),
  gstTaxabilityOverride: z
    .enum(['TAXABLE', 'EXEMPT', 'ZERO_RATED', 'NON_GST'])
    .nullable()
    .optional(),
});

const sharedCommercialFields = {
  clientId: z.number().int().positive(),
  templateId: z.number().int().positive().nullable().optional(),
  bankAccountId: z.number().int().positive().nullable().optional(),
  dueDate: z.string().nullable().optional(),
  billingPeriodFrom: z.string().nullable().optional(),
  billingPeriodTo: z.string().nullable().optional(),
  durationMonths: z.number().int().min(1).max(60).nullable().optional(),
  billingPeriodLabel: z.string().nullable().optional(),
  reverseCharge: z.boolean().optional(),
  isPureAgentReimbursement: z.boolean().optional(),
  lutArn: z.string().trim().max(40).nullable().optional(),
  placeOfSupplyStateCode: z.string().nullable().optional(),
  supplyTypeOverride: z
    .enum(['INTRA_STATE', 'INTER_STATE', 'EXEMPT', 'ZERO_RATED', 'NON_GST'])
    .nullable()
    .optional(),
  supplyTypeOverrideReason: z.string().nullable().optional(),
  supplyTypeAuthorizedBy: z.string().nullable().optional(),
  pricingMode: z.enum(['EXCLUSIVE', 'INCLUSIVE']).optional(),
  roundingMode: z.enum(['NONE', 'NEAREST_RUPEE', 'UP_RUPEE', 'DOWN_RUPEE']).optional(),
  discountType: z.enum(['NONE', 'PERCENTAGE', 'FIXED']).default('NONE'),
  discountValue: z.number().int().min(0).default(0),
  items: z.array(lineItemSchema).min(1),
  tds: z
    .object({
      tdsRuleId: z.number().int().positive().nullable().optional(),
      deductionMode: z
        .enum(['EXCLUSIVE_OF_GST', 'INCLUSIVE_OF_GST', 'CUSTOM_BASE', 'NO_TDS'])
        .optional(),
      rateBps: z.number().int().min(0).max(10000).nullable().optional(),
      customBasePaise: z.number().int().min(0).nullable().optional(),
      enforceThreshold: z.boolean().optional(),
      isOverridden: z.boolean().optional(),
      overrideReason: z.string().nullable().optional(),
      authorizedBy: z.string().nullable().optional(),
    })
    .optional(),
  notes: z.string().nullable().optional(),
};

const createQuoteSchema = z.object({
  ...sharedCommercialFields,
  quoteType: z.enum(['QUOTE', 'ESTIMATE', 'PROFORMA']).default('QUOTE'),
  quoteNumber: z.string().trim().max(32).optional(),
  invoiceDate: z.string().min(10),
  validUntil: z.string().nullable().optional(),
  status: z.enum(['DRAFT', 'SENT']).optional(),
});

const updateQuoteStatusSchema = z.object({
  status: z.enum(['DRAFT', 'SENT', 'ACCEPTED', 'DECLINED']),
});

const convertQuoteSchema = z.object({
  invoiceDate: z.string().min(10).optional(),
  dueDate: z.string().nullable().optional(),
  status: z.enum(['DRAFT', 'ISSUED']).optional(),
});

const createRecurringSchema = z.object({
  ...sharedCommercialFields,
  title: z.string().trim().min(1).max(120),
  frequency: z.enum(['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY']).default('MONTHLY'),
  startDate: z.string().min(10),
  endDate: z.string().nullable().optional(),
  dueDays: z.number().int().min(0).max(365).optional(),
  autoIssue: z.boolean().optional(),
});

const updateRecurringSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  frequency: z.enum(['WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY']).optional(),
  nextRunDate: z.string().min(10).optional(),
  endDate: z.string().nullable().optional(),
  dueDays: z.number().int().min(0).max(365).optional(),
  autoIssue: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

const runDueSchema = z.object({
  referenceDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export function registerWorkflowRoutes(router: express.Router, ctx: DbContext): void {
  // Quotes, Estimates & Proformas (F3)
  router.get('/businesses/:businessId/quotes', (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      res.json({ quotes: listQuotes(ctx.db, businessId) });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.post('/businesses/:businessId/quotes', requireWriteRole, (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const data = createQuoteSchema.parse(req.body);
      const quote = createQuote(ctx.db, businessId, data, req.authUser!.username);
      res.status(201).json({ quote });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.put('/businesses/:businessId/quotes/:quoteId/status', requireWriteRole, (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const quoteId = parseId(req.params.quoteId);
      const data = updateQuoteStatusSchema.parse(req.body);
      const quote = updateQuoteStatus(
        ctx.db,
        businessId,
        quoteId,
        data.status,
        req.authUser!.username
      );
      res.json({ quote });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.post('/businesses/:businessId/quotes/:quoteId/convert', requireWriteRole, (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const quoteId = parseId(req.params.quoteId);
      const data = convertQuoteSchema.parse(req.body ?? {});
      const result = convertQuoteToInvoice(
        ctx.db,
        businessId,
        quoteId,
        data,
        req.authUser!.username
      );
      res.status(201).json(result);
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.delete('/businesses/:businessId/quotes/:quoteId', requireWriteRole, (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const quoteId = parseId(req.params.quoteId);
      deleteQuote(ctx.db, businessId, quoteId, req.authUser!.username);
      res.json({ deleted: true });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.get('/businesses/:businessId/quotes/:quoteId/pdf', async (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const quoteId = parseId(req.params.quoteId);
      const printerFriendly =
        req.query.printerFriendly === '1' || req.query.printerFriendly === 'true';
      const { buffer, invoiceNumber } = await generateQuotePdfBuffer(ctx.db, businessId, quoteId, {
        printerFriendly,
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="quote-${invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf"`
      );
      res.send(buffer);
    } catch (err: unknown) {
      sendRouteError(res, err, 404);
    }
  });

  // Recurring Invoices (F2)
  router.get('/businesses/:businessId/recurring-invoices', (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      res.json({ recurringInvoices: listRecurringInvoices(ctx.db, businessId) });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.post('/businesses/:businessId/recurring-invoices', requireWriteRole, (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const data = createRecurringSchema.parse(req.body);
      const recurring = createRecurringInvoice(ctx.db, businessId, data, req.authUser!.username);
      res.status(201).json({ recurring });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.put(
    '/businesses/:businessId/recurring-invoices/:recurringId',
    requireWriteRole,
    (req, res) => {
      try {
        const businessId = parseId(req.params.businessId);
        const recurringId = parseId(req.params.recurringId);
        const patch = updateRecurringSchema.parse(req.body ?? {});
        const recurring = updateRecurringInvoice(
          ctx.db,
          businessId,
          recurringId,
          patch,
          req.authUser!.username
        );
        res.json({ recurring });
      } catch (err: unknown) {
        sendRouteError(res, err, 400);
      }
    }
  );

  router.delete(
    '/businesses/:businessId/recurring-invoices/:recurringId',
    requireWriteRole,
    (req, res) => {
      try {
        const businessId = parseId(req.params.businessId);
        const recurringId = parseId(req.params.recurringId);
        deleteRecurringInvoice(ctx.db, businessId, recurringId, req.authUser!.username);
        res.json({ deleted: true });
      } catch (err: unknown) {
        sendRouteError(res, err, 400);
      }
    }
  );

  router.post(
    '/businesses/:businessId/recurring-invoices/run-due',
    requireWriteRole,
    (req, res) => {
      try {
        const businessId = parseId(req.params.businessId);
        const data = runDueSchema.parse(req.body ?? {});
        const result = runDueRecurringInvoices(
          ctx.db,
          businessId,
          req.authUser!.username,
          data.referenceDate
        );
        res.json(result);
      } catch (err: unknown) {
        sendRouteError(res, err, 400);
      }
    }
  );
}
