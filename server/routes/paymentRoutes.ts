import type express from 'express';
import { z } from 'zod';
import type { DbContext } from '../services/backupService.js';
import {
  applyUnappliedPayment,
  getPaymentDetail,
  listPayments,
  recordClientPayment,
  reversePayment,
} from '../services/paymentService.js';
import { generateGeneralPaymentReceiptPdfBuffer } from '../services/paymentReceiptPdf.js';
import {
  clientStatementToCsv,
  clientStatementToPdfBuffer,
  getClientStatement,
  getReceivablesSummary,
  receivablesToCsv,
  receivablesToPdfBuffer,
  updateInvoiceFollowUp,
} from '../services/receivablesService.js';
import { sendRouteError } from '../utils/errors.js';
import { requireWriteRole } from './middleware.js';
import { parseId } from './routeHelpers.js';

const allocationItemSchema = z.object({
  invoiceId: z.number().int().positive(),
  amountPaise: z.number().int().positive(),
});

const createPaymentSchema = z.object({
  clientId: z.number().int().positive(),
  bankAccountId: z.number().int().positive().nullable().optional(),
  paymentDate: z.string().min(10),
  amountPaise: z.number().int().positive(),
  paymentMode: z
    .enum(['NEFT', 'RTGS', 'IMPS', 'UPI', 'CHEQUE', 'WIRE', 'CASH', 'OTHER'])
    .default('NEFT'),
  referenceNumber: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
  allocations: z.array(allocationItemSchema).optional().default([]),
});

const allocatePaymentSchema = z.object({
  allocations: z.array(allocationItemSchema).min(1),
});

const reversePaymentSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Reversal reason must be at least 3 characters.')
    .max(500, 'Reversal reason cannot exceed 500 characters.'),
});

const followUpSchema = z.object({
  followUpStatus: z.enum(['NONE', 'REMINDED', 'PROMISED', 'DISPUTED', 'ESCALATED']),
  followUpNotes: z.string().max(1000).nullable().optional(),
  nextFollowUpDate: z.string().nullable().optional(),
});

export function registerPaymentRoutes(router: express.Router, ctx: DbContext): void {
  router.get('/businesses/:businessId/receivables', async (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const statusRaw = String(req.query.status || 'ALL').toUpperCase();
      const status =
        statusRaw === 'OVERDUE' || statusRaw === 'DUE_SOON' || statusRaw === 'CURRENT'
          ? statusRaw
          : 'ALL';
      const summary = getReceivablesSummary(ctx.db, businessId, {
        clientId: req.query.clientId ? parseId(String(req.query.clientId)) : undefined,
        status,
        fromDate: (req.query.fromDate as string) || undefined,
        toDate: (req.query.toDate as string) || undefined,
        asOfDate: (req.query.asOfDate as string) || undefined,
      });

      const format = String(req.query.format || 'json').toLowerCase();
      if (format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="receivables.csv"');
        return res.send(receivablesToCsv(summary));
      }
      if (format === 'pdf') {
        const pdf = await receivablesToPdfBuffer(summary);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'attachment; filename="receivables.pdf"');
        return res.send(pdf);
      }

      res.json({ receivables: summary });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.put(
    '/businesses/:businessId/invoices/:invoiceId/follow-up',
    requireWriteRole,
    (req, res) => {
      try {
        const businessId = parseId(req.params.businessId);
        const invoiceId = parseId(req.params.invoiceId);
        const data = followUpSchema.parse(req.body);
        const updated = updateInvoiceFollowUp(
          ctx.db,
          businessId,
          invoiceId,
          data,
          req.authUser!.username
        );
        res.json({ invoice: updated });
      } catch (err: unknown) {
        sendRouteError(res, err, 400);
      }
    }
  );

  router.get('/businesses/:businessId/clients/:clientId/statement', async (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const clientId = parseId(req.params.clientId);
      const statement = getClientStatement(ctx.db, businessId, clientId, {
        fromDate: (req.query.fromDate as string) || undefined,
        toDate: (req.query.toDate as string) || undefined,
      });

      const format = String(req.query.format || 'json').toLowerCase();
      if (format === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="statement-client-${clientId}.csv"`
        );
        return res.send(clientStatementToCsv(statement));
      }
      if (format === 'pdf') {
        const pdf = await clientStatementToPdfBuffer(statement);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="statement-client-${clientId}.pdf"`
        );
        return res.send(pdf);
      }

      res.json({ statement });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.get('/businesses/:businessId/payments', (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const payments = listPayments(ctx.db, businessId, {
        clientId: req.query.clientId ? parseId(String(req.query.clientId)) : undefined,
        includeReversed: req.query.includeReversed === 'true' || req.query.includeReversed === '1',
        unappliedOnly: req.query.unappliedOnly === 'true' || req.query.unappliedOnly === '1',
        fromDate: (req.query.fromDate as string) || undefined,
        toDate: (req.query.toDate as string) || undefined,
      });
      res.json({ payments });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.get('/businesses/:businessId/payments/:paymentId', (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const paymentId = parseId(req.params.paymentId);
      const payment = getPaymentDetail(ctx.db, businessId, paymentId);
      res.json({ payment });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.post('/businesses/:businessId/payments', requireWriteRole, (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const data = createPaymentSchema.parse(req.body);
      const result = recordClientPayment(ctx.db, businessId, data, req.authUser!.username);
      res.status(result.idempotentReplay ? 200 : 201).json(result);
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  router.post(
    '/businesses/:businessId/payments/:paymentId/allocate',
    requireWriteRole,
    (req, res) => {
      try {
        const businessId = parseId(req.params.businessId);
        const paymentId = parseId(req.params.paymentId);
        const data = allocatePaymentSchema.parse(req.body);
        const result = applyUnappliedPayment(
          ctx.db,
          businessId,
          paymentId,
          data.allocations,
          req.authUser!.username
        );
        res.json(result);
      } catch (err: unknown) {
        sendRouteError(res, err, 400);
      }
    }
  );

  router.post(
    '/businesses/:businessId/payments/:paymentId/reverse',
    requireWriteRole,
    (req, res) => {
      try {
        const businessId = parseId(req.params.businessId);
        const paymentId = parseId(req.params.paymentId);
        const data = reversePaymentSchema.parse(req.body ?? {});
        const result = reversePayment(
          ctx.db,
          businessId,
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

  router.get('/businesses/:businessId/payments/:paymentId/receipt.pdf', async (req, res) => {
    try {
      const businessId = parseId(req.params.businessId);
      const paymentId = parseId(req.params.paymentId);
      const { buffer, receiptNumber } = await generateGeneralPaymentReceiptPdfBuffer(
        ctx.db,
        businessId,
        paymentId
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${receiptNumber}.pdf"`);
      res.send(buffer);
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });
}
