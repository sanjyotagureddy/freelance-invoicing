import type express from 'express';
import {
  generateReportData,
  reportToCsv,
  reportToPdfBuffer,
  type ReportType,
} from '../services/reports.js';
import type { DbContext } from '../services/backupService.js';
import { sendRouteError } from '../utils/errors.js';
import { getBusinessOr404, parseId } from './routeHelpers.js';

export function registerReportRoutes(router: express.Router, ctx: DbContext): void {
  // =========================================================================
  // REPORTS (JSON, CSV, PDF)
  // =========================================================================
  const VALID_REPORTS: ReportType[] = [
    'revenue-summary',
    'invoice-register',
    'collections',
    'receivables-aging',
    'gst-collected',
    'gst-rate-wise',
    'gstr1-summary',
    'tds-receivable',
    'tds-reconciliation',
    'client-tds',
    'bank-payments',
    'fy-tax-summary',
  ];

  router.get('/businesses/:businessId/reports/:reportType', async (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const reportType = req.params.reportType as ReportType;
      if (!VALID_REPORTS.includes(reportType)) {
        return res.status(400).json({ error: `Unsupported report type: ${reportType}` });
      }

      const format = ((req.query.format as string) || 'json').toLowerCase();
      const report = generateReportData(db, reportType, {
        businessId,
        financialYear: (req.query.financialYear as string) || undefined,
        fromDate: (req.query.fromDate as string) || undefined,
        toDate: (req.query.toDate as string) || undefined,
        clientId: req.query.clientId ? parseId(String(req.query.clientId)) : undefined,
      });

      if (format === 'csv') {
        const csv = reportToCsv(report);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${reportType}.csv"`);
        return res.send(csv);
      }

      if (format === 'pdf') {
        const pdf = await reportToPdfBuffer(report);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${reportType}.pdf"`);
        return res.send(pdf);
      }

      res.json({ report });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });

  // =========================================================================
  // AUDIT LOGS
  // =========================================================================
  router.get('/businesses/:businessId/audit-logs', (req, res) => {
    const db = ctx.db;
    try {
      const businessId = parseId(req.params.businessId);
      if (!getBusinessOr404(db, businessId, res)) return;
      const logs = db
        .prepare(
          'SELECT * FROM audit_logs WHERE business_id = ? ORDER BY created_at DESC, id DESC LIMIT 100'
        )
        .all(businessId);
      res.json({ logs });
    } catch (err: unknown) {
      sendRouteError(res, err, 400);
    }
  });
}
