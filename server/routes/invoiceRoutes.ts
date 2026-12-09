import type express from 'express';
import { z } from 'zod';
import { STATUTORY_DISCLAIMER } from '../../shared/types.js';
import { assertBusinessExists, resolveInvoiceParties } from '../repositories/invoiceRepository.js';
import type { DbContext } from '../services/backupService.js';
import {
  generateInvoicePdfBuffer,
  generatePreviewInvoicePdfBuffer,
} from '../services/invoicePdf.js';
import { generatePaymentReceiptPdfBuffer } from '../services/paymentReceiptPdf.js';
import {
  cancelInvoice,
  changeInvoiceTemplate,
  createInvoice,
  getInvoiceDetail,
  listInvoices,
  listInvoicesWithPagination,
  previewInvoiceCalculation,
  recordInvoicePayment,
  reverseInvoicePayment,
  signInvoice,
  updateOrReviseInvoice,
} from '../services/invoiceService.js';
import { sendRouteError } from '../utils/errors.js';
import { buildInvoiceSealProof } from '../services/signatureService.js';
import { requireWriteRole } from './middleware.js';
import { parseId } from './routeHelpers.js';

const invoiceSubItemSchema = z.object({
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

const invoiceLineSchema = z.object({
  serviceId: z.number().int().positive().nullable().optional(),
  itemKind: z.enum(['SERVICE', 'EXPENSE']).optional(),
  description: z.string().min(1),
  itemDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid expense/item date format (YYYY-MM-DD)')
    .nullable()
    .optional(),
  subItems: z.array(invoiceSubItemSchema).optional(),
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

const invoiceRequestSchema = z.object({
  clientId: z.number().int().positive(),
  templateId: z.number().int().positive().nullable().optional(),
  bankAccountId: z.number().int().positive().nullable().optional(),
  invoiceNumber: z.string().min(1).optional(),
  invoiceDate: z.string().min(10),
  dueDate: z.string().nullable().optional(),
  billingPeriodFrom: z.string().nullable().optional(),
  billingPeriodTo: z.string().nullable().optional(),
  durationMonths: z.number().int().min(1).max(60).nullable().optional(),
  billingPeriodLabel: z.string().nullable().optional(),
  status: z.enum(['DRAFT', 'ISSUED']).default('ISSUED'),
  documentType: z.enum(['INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE']).optional(),
  originalInvoiceId: z.number().int().positive().nullable().optional(),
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
  items: z.array(invoiceLineSchema).min(1),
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
  digitallySign: z.boolean().optional(),
});

const invoiceRevisionSchema = invoiceRequestSchema.extend({
  revisionReason: z.string().trim().min(1).optional(),
});

const paymentSchema = z.object({
  bankAccountId: z.number().int().positive().nullable().optional(),
  paymentDate: z.string().min(10),
  amountPaise: z.number().int().positive(),
  paymentMode: z
    .enum(['NEFT', 'RTGS', 'IMPS', 'UPI', 'CHEQUE', 'WIRE', 'CASH', 'OTHER'])
    .default('NEFT'),
  referenceNumber: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});

const reversePaymentSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Reversal reason must be at least 3 characters.')
    .max(500, 'Reversal reason cannot exceed 500 characters.'),
});

const cancelInvoiceSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Cancellation reason must be at least 3 characters.')
    .max(500, 'Cancellation reason cannot exceed 500 characters.'),
});

export function registerInvoiceRoutes(router: express.Router, ctx: DbContext): void {
  router.post('/businesses/:businessId/invoices/preview', (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const data = invoiceRequestSchema.parse(req.body);
      const calc = previewInvoiceCalculation(ctx.db, businessId, data);
      res.json({ calculation: calc, disclaimer: STATUTORY_DISCLAIMER });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.get('/businesses/:businessId/invoices', (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const hasPagination = req.query.page !== undefined || req.query.pageSize !== undefined;
      if (hasPagination) {
        const result = listInvoicesWithPagination(ctx.db, businessId, {
          page: req.query.page ? Number(req.query.page) : 1,
          pageSize: req.query.pageSize ? Number(req.query.pageSize) : 25,
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
          clientId: req.query.clientId ? Number(req.query.clientId) : undefined,
          fromDate: typeof req.query.from === 'string' ? req.query.from : undefined,
          toDate: typeof req.query.to === 'string' ? req.query.to : undefined,
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
          sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : undefined,
          sortDir: req.query.sortDir === 'asc' ? 'asc' : 'desc',
        });
        res.json(result);
        return;
      }
      const invoices = listInvoices(ctx.db, businessId);
      res.json({ invoices });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.get('/businesses/:businessId/invoices/:invoiceId', (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const invoiceId = parseId(req.params.invoiceId);
      res.json(getInvoiceDetail(ctx.db, businessId, invoiceId));
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.post('/businesses/:businessId/invoices', (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const data = invoiceRequestSchema.parse(req.body);
      const created = createInvoice(ctx.db, businessId, data, req.authUser!.username);
      res.status(201).json(created);
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.put('/businesses/:businessId/invoices/:invoiceId', requireWriteRole, (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const invoiceId = parseId(req.params.invoiceId);
      const data = invoiceRevisionSchema.parse(req.body);
      const result = updateOrReviseInvoice(
        ctx.db,
        businessId,
        invoiceId,
        data,
        req.authUser!.username
      );
      res.json(result);
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.post('/businesses/:businessId/invoices/:invoiceId/payments', (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const invoiceId = parseId(req.params.invoiceId);
      const data = paymentSchema.parse(req.body);
      const result = recordInvoicePayment(
        ctx.db,
        businessId,
        invoiceId,
        data,
        req.authUser!.username
      );
      res.status(201).json(result);
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.post(
    '/businesses/:businessId/invoices/:invoiceId/payments/:paymentId/reverse',
    requireWriteRole,
    (req, res) => {
      try {
        const businessId = parseId(req.params.businessId);
        const invoiceId = parseId(req.params.invoiceId);
        const paymentId = parseId(req.params.paymentId);
        const data = reversePaymentSchema.parse(req.body ?? {});
        const result = reverseInvoicePayment(
          ctx.db,
          businessId,
          invoiceId,
          paymentId,
          req.authUser!.username,
          data.reason
        );
        res.json(result);
      } catch (err: unknown) {
        sendRouteError(res, err, 400);
      }
    }
  );

  router.put('/businesses/:businessId/invoices/:invoiceId/cancel', (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const invoiceId = parseId(req.params.invoiceId);
      const data = cancelInvoiceSchema.parse(req.body ?? {});
      const invoice = cancelInvoice(
        ctx.db,
        businessId,
        invoiceId,
        req.authUser!.username,
        data.reason
      );
      res.json({ invoice });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.post('/businesses/:businessId/invoices/:invoiceId/sign', requireWriteRole, (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const invoiceId = parseId(req.params.invoiceId);
      const signerName = typeof req.body?.signerName === 'string' ? req.body.signerName : undefined;
      res.json(signInvoice(ctx.db, businessId, invoiceId, req.authUser!.username, signerName));
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.get('/businesses/:businessId/invoices/:invoiceId/seal-proof', (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const invoiceId = parseId(req.params.invoiceId);
      const proof = buildInvoiceSealProof(ctx.db, businessId, invoiceId);
      if (!proof) {
        return res
          .status(404)
          .json({ error: 'No self-signed integrity seal found on this invoice.' });
      }
      const payload = JSON.parse(proof.payloadJson) as { invoiceNumber?: string };
      const safeNum = String(payload?.invoiceNumber || `invoice-${invoiceId}`).replace(
        /[^A-Za-z0-9-_]/g,
        '_'
      );
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeNum}.lekhyra-seal.json"`);
      res.json(proof);
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.put(
    '/businesses/:businessId/invoices/:invoiceId/template',
    requireWriteRole,
    (req, res) => {
      try {
        const businessId = parseId(req.params.businessId);
        const invoiceId = parseId(req.params.invoiceId);
        const rawId = req.body?.templateId;
        const templateId =
          rawId === null || rawId === '' || rawId === undefined ? null : Number(rawId);
        const invoice = changeInvoiceTemplate(
          ctx.db,
          businessId,
          invoiceId,
          templateId,
          req.authUser!.username
        );
        res.json({ invoice });
      } catch (err: unknown) {
        sendRouteError(res, err, 400);
      }
    }
  );

  router.post('/businesses/:businessId/invoices/preview-pdf', async (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      assertBusinessExists(ctx.db, businessId);
      const data = invoiceRequestSchema.parse(req.body);
      const { client } = resolveInvoiceParties(ctx.db, businessId, data);

      const rawTemplateId = req.query.templateId ? Number(req.query.templateId) : undefined;
      const templateIdOverride =
        rawTemplateId && Number.isInteger(rawTemplateId) && rawTemplateId > 0
          ? rawTemplateId
          : (data.templateId ?? undefined);
      const printerFriendly =
        req.query.printerFriendly === '1' || req.query.printerFriendly === 'true';

      const { buffer, invoiceNumber } = await generatePreviewInvoicePdfBuffer(
        ctx.db,
        businessId,
        {
          clientId: data.clientId,
          templateId: data.templateId ?? null,
          bankAccountId: data.bankAccountId ?? client.preferred_bank_account_id ?? null,
          invoiceNumber: data.invoiceNumber ?? null,
          dueDate: data.dueDate ?? null,
          billingPeriodFrom: data.billingPeriodFrom ?? null,
          billingPeriodTo: data.billingPeriodTo ?? null,
          durationMonths: data.durationMonths ?? null,
          billingPeriodLabel: data.billingPeriodLabel ?? null,
          documentType: data.documentType ?? 'INVOICE',
          originalInvoiceId: data.originalInvoiceId ?? null,
          isPureAgentReimbursement: Boolean(data.isPureAgentReimbursement),
          notes: data.notes ?? null,
          calcInput: {
            businessId,
            clientId: data.clientId,
            invoiceDate: data.invoiceDate,
            placeOfSupplyStateCode: data.placeOfSupplyStateCode,
            supplyTypeOverride: data.supplyTypeOverride,
            supplyTypeOverrideReason: data.supplyTypeOverrideReason,
            supplyTypeAuthorizedBy: data.supplyTypeAuthorizedBy,
            pricingMode: data.pricingMode,
            roundingMode: data.roundingMode,
            discountType: data.discountType,
            discountValue: data.discountValue,
            items: data.items,
            tds: data.tds,
            reverseCharge: data.reverseCharge,
            lutArn: data.lutArn,
          },
        },
        { templateIdOverride, printerFriendly }
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="preview-${invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf"`
      );
      res.send(buffer);
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.get('/businesses/:businessId/invoices/:invoiceId/pdf', async (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const invoiceId = parseId(req.params.invoiceId);
      const rawTemplateId = req.query.templateId ? Number(req.query.templateId) : undefined;
      const templateIdOverride =
        rawTemplateId && Number.isInteger(rawTemplateId) && rawTemplateId > 0
          ? rawTemplateId
          : undefined;
      const printerFriendly =
        req.query.printerFriendly === '1' || req.query.printerFriendly === 'true';
      const { buffer, invoiceNumber } = await generateInvoicePdfBuffer(
        ctx.db,
        businessId,
        invoiceId,
        { templateIdOverride, printerFriendly }
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="invoice-${invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf"`
      );
      res.send(buffer);
    } catch (err: unknown) {
      sendRouteError(res, err, 404);
    }
  });

  router.get(
    '/businesses/:businessId/invoices/:invoiceId/payments/:paymentId/receipt.pdf',
    async (req, res) => {
      try {
        const businessId = parseId(req.params.businessId);
        const invoiceId = parseId(req.params.invoiceId);
        const paymentId = parseId(req.params.paymentId);
        const { buffer, receiptNumber } = await generatePaymentReceiptPdfBuffer(
          ctx.db,
          businessId,
          invoiceId,
          paymentId
        );
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `inline; filename="${receiptNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf"`
        );
        res.send(buffer);
      } catch (err: unknown) {
        sendRouteError(res, err, 404);
      }
    }
  );
}
