import React from 'react';
import { Calculator, FilePdf, PencilSimple, PlusCircle } from '@phosphor-icons/react';
import { paiseToIndianWords } from '../../../shared/amountInWords';
import { bpsToInput, formatInr } from '../../utils/format';
import { Alert } from '../ui/alert';
import { AnimatedNumber } from '../ui/animated-number';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input, Label } from '../ui/input';
import type { InvoiceDocumentType } from '../../../shared/types';
import type { EditingInvoiceMeta } from './invoiceBuilderReducer';

interface InvoiceCalculationSidebarProps {
  preview: any;
  previewStatus: 'idle' | 'calculating' | 'stale' | 'ready' | 'error';
  previewError: string | null;
  editingInvoice: EditingInvoiceMeta | null;
  builderGoal?: 'invoice' | 'quote' | 'recurring';
  documentType?: InvoiceDocumentType;
  revisionReason: string;
  onRevisionReasonChange: (val: string) => void;
  digitallySign: boolean;
  onDigitallySignChange: (val: boolean) => void;
  clientId: string;
  busyPreview: boolean;
  busyPdfPreview: boolean;
  busyCreate: boolean;
  onRecalculate: () => void;
  onOpenSummaryReview?: () => void;
  onPdfPreview: () => void;
  onSaveDraft: () => void;
  onSaveAsQuote?: () => void;
  onSaveAsRecurring?: () => void;
}

export const InvoiceCalculationSidebar: React.FC<InvoiceCalculationSidebarProps> = ({
  preview,
  previewStatus,
  previewError,
  editingInvoice,
  builderGoal = 'invoice',
  documentType = 'INVOICE',
  revisionReason,
  onRevisionReasonChange,
  digitallySign,
  onDigitallySignChange,
  clientId,
  busyPreview,
  busyPdfPreview,
  busyCreate,
  onRecalculate,
  onOpenSummaryReview,
  onPdfPreview,
  onSaveDraft,
  onSaveAsQuote,
  onSaveAsRecurring,
}) => {
  return (
    <div className="min-w-0 space-y-3 xl:sticky xl:top-3">
      <div className="summary-box space-y-2.5 p-3.5">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] pb-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
            9-Step Live Breakdown
          </span>
          <div className="flex items-center gap-1.5">
            {previewStatus === 'calculating' && <Badge variant="amber">Calculating...</Badge>}
            {previewStatus === 'stale' && <Badge variant="amber">Updating...</Badge>}
            {previewStatus === 'ready' && <Badge variant="success">Live</Badge>}
            {previewStatus === 'error' && <Badge variant="danger">Error</Badge>}
            {preview && <Badge variant="info">{preview.supplyType}</Badge>}
          </div>
        </div>

        {previewError && <Alert variant="warning">{previewError}</Alert>}

        {!preview ? (
          <div className="py-8 text-center text-xs text-[var(--text-secondary)] space-y-2.5">
            <Calculator
              className="h-8 w-8 mx-auto text-[var(--accent-primary)]"
              weight="duotone"
              aria-hidden="true"
            />
            <p>
              Select a client and add line items to see live GST &amp; TDS computation, or click{' '}
              <strong>Recalculate</strong>.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5 text-xs">
            <div className="summary-row">
              <span className="text-[var(--text-secondary)]">1. Service Value</span>
              <strong className="tabular-nums">
                <AnimatedNumber value={preview.serviceValuePaise} format={formatInr} />
              </strong>
            </div>
            <div className="summary-row">
              <span className="text-[var(--text-secondary)]">2. Discount</span>
              <span className="tabular-nums">
                -<AnimatedNumber value={preview.discountPaise} format={formatInr} />
              </span>
            </div>
            <div className="summary-row">
              <span className="text-[var(--text-secondary)]">3. Taxable Value</span>
              <strong className="tabular-nums">
                <AnimatedNumber value={preview.taxableValuePaise} format={formatInr} />
              </strong>
            </div>
            <div>
              <div className="flex items-center justify-between gap-3 py-0.5">
                <span className="text-[var(--text-secondary)]">
                  4. GST {preview.isSupplyTypeOverridden ? '(Overridden)' : ''}
                </span>
                <strong className="tabular-nums">
                  <AnimatedNumber value={preview.gstAmountPaise} format={formatInr} />
                </strong>
              </div>
              {preview.supplyType === 'INTRA_STATE' ? (
                <div className="mt-1 space-y-1 pl-4 text-[11px]">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[var(--text-muted)]">CGST</span>
                    <span className="tabular-nums">
                      <AnimatedNumber value={preview.cgstPaise} format={formatInr} />
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[var(--text-muted)]">SGST</span>
                    <span className="tabular-nums">
                      <AnimatedNumber value={preview.sgstPaise} format={formatInr} />
                    </span>
                  </div>
                </div>
              ) : preview.supplyType === 'INTER_STATE' ? (
                <div className="mt-1.5 flex items-center justify-between pl-4 text-[11px]">
                  <span className="text-[var(--text-muted)]">IGST</span>
                  <span className="tabular-nums">
                    <AnimatedNumber value={preview.igstPaise} format={formatInr} />
                  </span>
                </div>
              ) : null}
            </div>
            {preview.roundingAdjustmentPaise !== 0 && (
              <div className="summary-row">
                <span className="text-[var(--text-secondary)]">Rounding Adj.</span>
                <span className="tabular-nums">
                  <AnimatedNumber value={preview.roundingAdjustmentPaise} format={formatInr} />
                </span>
              </div>
            )}
            <div className="summary-row">
              <span className="text-[var(--text-secondary)]">5. Gross Invoice</span>
              <strong className="tabular-nums">
                <AnimatedNumber value={preview.grossInvoiceAmountPaise} format={formatInr} />
              </strong>
            </div>
            <div className="summary-row">
              <span className="text-[var(--text-secondary)]">
                6. TDS ({preview.tds.tdsSection || 'None'} @ {bpsToInput(preview.tds.rateBps)}%)
              </span>
              <span className="tabular-nums text-[var(--status-warning)] font-medium">
                -<AnimatedNumber value={preview.tdsDeductionPaise} format={formatInr} />
              </span>
            </div>
            <div className="summary-row">
              <span className="text-[var(--text-secondary)]">7. TDS Receivable</span>
              <span className="tabular-nums">
                <AnimatedNumber value={preview.tdsCreditReceivablePaise} format={formatInr} />
              </span>
            </div>
            <div className="summary-row total">
              <span>Net Client Payable</span>
              <span className="tabular-nums text-[var(--accent-primary)]">
                <AnimatedNumber value={preview.netPayablePaise} format={formatInr} />
              </span>
            </div>
            <div className="pt-2.5 border-t border-[var(--border-default)] text-xs leading-relaxed text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-primary)]">In Words: </span>
              {paiseToIndianWords(preview.netPayablePaise)}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2 pt-1">
          {editingInvoice && editingInvoice.status !== 'DRAFT' && (
            <div className="rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-2.5 space-y-1.5">
              <Label htmlFor="rev-reason" className="text-xs font-semibold">
                Revision Reason (for Rev {editingInvoice.revision_number + 1}) *
              </Label>
              <Input
                id="rev-reason"
                placeholder="e.g. Updated consulting hours / rate"
                value={revisionReason}
                onChange={(e) => onRevisionReasonChange(e.target.value)}
                required
              />
              {editingInvoice.digitally_signed === 1 && (
                <p className="text-xs text-[var(--text-secondary)]">
                  Prior signature will be cleared on edit; keep Sign as business checked to sign Rev{' '}
                  {editingInvoice.revision_number + 1}.
                </p>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onRecalculate}
              disabled={busyPreview || !clientId}
            >
              <Calculator className="h-4 w-4" aria-hidden="true" />
              <span>{busyPreview ? 'Calculating...' : 'Recalculate'}</span>
            </Button>
            {onOpenSummaryReview ? (
              <Button
                type="button"
                variant="outline"
                onClick={onOpenSummaryReview}
                disabled={!preview || !clientId}
              >
                <FilePdf className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
                <span>Review Summary</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                onClick={onPdfPreview}
                disabled={busyPdfPreview || !clientId}
              >
                <FilePdf className="h-4 w-4 text-rose-500" aria-hidden="true" />
                <span>{busyPdfPreview ? 'Rendering...' : 'Preview PDF'}</span>
              </Button>
            )}
          </div>
          <label className="flex items-start gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={digitallySign}
              onChange={(e) => onDigitallySignChange(e.target.checked)}
              className="mt-0.5 rounded border-[var(--border-strong)]"
            />
            <span>
              <strong className="text-[var(--text-primary)] block">
                {editingInvoice && editingInvoice.status !== 'DRAFT'
                  ? `Apply self-signed integrity seal to Rev ${editingInvoice.revision_number + 1}`
                  : 'Apply self-signed integrity seal upon issue'}
              </strong>
              <span className="text-[var(--text-muted)]">
                Ed25519 tamper-evident seal only — not a statutory CA-issued DSC
              </span>
            </span>
          </label>
          {!editingInvoice && builderGoal === 'quote' && onSaveAsQuote ? (
            <Button
              type="button"
              variant="primary"
              className="w-full"
              disabled={busyCreate || !clientId}
              onClick={(e) => {
                const form = e.currentTarget.form;
                if (form && !form.reportValidity()) return;
                onSaveAsQuote();
              }}
            >
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              <span>Save / Issue Quote or Proforma</span>
            </Button>
          ) : !editingInvoice && builderGoal === 'recurring' && onSaveAsRecurring ? (
            <Button
              type="button"
              variant="primary"
              className="w-full"
              disabled={busyCreate || !clientId}
              onClick={(e) => {
                const form = e.currentTarget.form;
                if (form && !form.reportValidity()) return;
                onSaveAsRecurring();
              }}
            >
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              <span>Save Recurring Schedule</span>
            </Button>
          ) : (
            <>
              {(!editingInvoice || editingInvoice.status === 'DRAFT') && (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={busyCreate || !clientId}
                  onClick={(e) => {
                    const form = e.currentTarget.form;
                    if (form && !form.reportValidity()) return;
                    onSaveDraft();
                  }}
                >
                  <PencilSimple className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {busyCreate
                      ? 'Saving Draft...'
                      : editingInvoice
                        ? 'Save Draft Changes'
                        : 'Save as Draft'}
                  </span>
                </Button>
              )}
              <Button
                type="submit"
                variant="primary"
                className="w-full"
                disabled={busyCreate || !clientId}
              >
                {editingInvoice ? (
                  <PencilSimple className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {busyCreate
                    ? editingInvoice && editingInvoice.status !== 'DRAFT'
                      ? 'Saving Revision...'
                      : 'Issuing...'
                    : editingInvoice
                      ? editingInvoice.status === 'DRAFT'
                        ? 'Issue Invoice Now'
                        : `Save Revision (Rev ${editingInvoice.revision_number + 1})`
                      : 'Create & Issue Invoice'}
                </span>
              </Button>
              {!editingInvoice &&
                documentType === 'INVOICE' &&
                (onSaveAsQuote || onSaveAsRecurring) && (
                  <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[var(--border-default)]">
                    {onSaveAsQuote && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyCreate || !clientId}
                        onClick={onSaveAsQuote}
                      >
                        Save as Quote / PI
                      </Button>
                    )}
                    {onSaveAsRecurring && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyCreate || !clientId}
                        onClick={onSaveAsRecurring}
                      >
                        Make Recurring
                      </Button>
                    )}
                  </div>
                )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
