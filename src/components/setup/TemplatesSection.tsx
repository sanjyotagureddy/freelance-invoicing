import React, { useState } from 'react';
import { Check, FilePdf, GearSix, Star } from '@phosphor-icons/react';
import type { InvoiceTemplate, InvoiceTemplateLayoutStyle } from '../../../shared/types';
import { apiRequest, openAuthenticatedPdf } from '../../api';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Dialog, DialogBody, DialogFooter, DialogHeader } from '../ui/dialog';
import { Label, Select, Switch, Textarea } from '../ui/input';

interface TemplatesSectionProps {
  businessId: number;
  templates: InvoiceTemplate[];
  sampleClientId?: number | null;
  onRefresh: () => void;
  onMessage: (msg: { type: 'success' | 'error'; text: string } | null) => void;
}

const SAMPLE_PDF_BY_STYLE: Record<InvoiceTemplateLayoutStyle, string> = {
  EXECUTIVE_BAND: '/samples/executive-band.pdf',
  CLASSIC_LEDGER: '/samples/classic-ledger.pdf',
  MINIMAL_SLATE: '/samples/minimal-slate.pdf',
  PRINTER_FRIENDLY: '/samples/printer-friendly.pdf',
};

export const TemplatesSection: React.FC<TemplatesSectionProps> = ({
  businessId,
  templates,
  sampleClientId = null,
  onRefresh,
  onMessage,
}) => {
  const [footerDrafts, setFooterDrafts] = useState<Record<number, string>>({});
  const [configuringId, setConfiguringId] = useState<number | null>(null);
  const [previewingId, setPreviewingId] = useState<number | null>(null);

  const configuringTemplate = templates.find((t) => t.id === configuringId) ?? null;

  const previewSamplePdf = async (tmpl: InvoiceTemplate) => {
    onMessage(null);
    setPreviewingId(tmpl.id);
    try {
      const style = (tmpl.layout_style || 'EXECUTIVE_BAND') as InvoiceTemplateLayoutStyle;
      const staticUrl = SAMPLE_PDF_BY_STYLE[style] || '/samples/executive-band.pdf';
      const win = window.open(staticUrl, '_blank');
      if (!win && sampleClientId) {
        await openAuthenticatedPdf(
          `/businesses/${businessId}/invoices/preview-pdf?templateId=${tmpl.id}`,
          {
            clientId: sampleClientId,
            templateId: tmpl.id,
            invoiceNumber: 'SFS-2026-27-0001',
            invoiceDate: '2026-06-01',
            dueDate: '2026-06-16',
            status: 'ISSUED',
            discountType: 'NONE',
            discountValue: 0,
            items: [
              {
                itemKind: 'SERVICE',
                description: 'Advisory & Architecture Retainer',
                sacCode: '998314',
                quantityMilli: 1000,
                unitPricePaise: 5000000,
                gstRateBpsOverride: 1800,
              },
            ],
            notes: 'Sample preview generated for template verification.',
          }
        );
      } else if (!win) {
        const a = document.createElement('a');
        a.href = staticUrl;
        a.download = `SFS-2026-27-0001-${style.toLowerCase()}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch (err: any) {
      onMessage({ type: 'error', text: err.message });
    } finally {
      setPreviewingId(null);
    }
  };

  const toggleTemplateFlag = async (
    tmpl: InvoiceTemplate,
    field: keyof InvoiceTemplate,
    currentVal: number
  ) => {
    try {
      await apiRequest(`/businesses/${businessId}/templates/${tmpl.id}`, {
        method: 'PUT',
        body: JSON.stringify({ [field]: currentVal !== 1 }),
      });
      onRefresh();
    } catch (err: any) {
      onMessage({ type: 'error', text: err.message });
    }
  };

  const setTemplateDefault = async (tmpl: InvoiceTemplate) => {
    onMessage(null);
    try {
      await apiRequest(`/businesses/${businessId}/templates/${tmpl.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_default: true }),
      });
      onMessage({ type: 'success', text: `"${tmpl.name}" set as the default invoice template.` });
      onRefresh();
    } catch (err: any) {
      onMessage({ type: 'error', text: err.message });
    }
  };

  const updateTemplateMeta = async (
    tmpl: InvoiceTemplate,
    patch: { layout_style?: InvoiceTemplateLayoutStyle; footer_notes?: string | null }
  ) => {
    onMessage(null);
    try {
      await apiRequest(`/businesses/${businessId}/templates/${tmpl.id}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      onMessage({ type: 'success', text: `Updated "${tmpl.name}".` });
      onRefresh();
    } catch (err: any) {
      onMessage({ type: 'error', text: err.message });
    }
  };

  return (
    <div className="max-w-6xl space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {templates.map((t) => {
          const style = t.layout_style || 'EXECUTIVE_BAND';
          const palette =
            style === 'PRINTER_FRIENDLY'
              ? {
                  primary: '#111827',
                  topStrip: '#d1d5db',
                  topStripAccent: '#ffffff',
                  headerBg: '#ffffff',
                  softFill: '#ffffff',
                  border: '#6b7280',
                  rule: '#9ca3af',
                  accent: '#4b5563',
                }
              : style === 'CLASSIC_LEDGER'
                ? {
                    primary: '#51432e',
                    topStrip: '#51432e',
                    topStripAccent: '#d5ad68',
                    headerBg: '#f3ede1',
                    softFill: '#faf7f0',
                    border: '#7d6e58',
                    rule: '#cfc3ae',
                    accent: '#927044',
                  }
                : style === 'MINIMAL_SLATE'
                  ? {
                      primary: '#416b8a',
                      topStrip: '#213a5c',
                      topStripAccent: '#8ebdd5',
                      headerBg: '#ebf2f7',
                      softFill: '#f5f7f8',
                      border: '#b0c8d8',
                      rule: '#d5dde4',
                      accent: '#213a5c',
                    }
                  : {
                      primary: '#367456',
                      topStrip: '#173b2f',
                      topStripAccent: '#e85a45',
                      headerBg: '#e6f0eb',
                      softFill: '#f6f5ef',
                      border: '#b6d1c3',
                      rule: '#dcd9cd',
                      accent: '#173b2f',
                    };
          const styleLabel =
            style === 'PRINTER_FRIENDLY'
              ? 'B&W Ink-Saver (Zero Shading)'
              : style === 'CLASSIC_LEDGER'
                ? 'Warm Ivory & Earth Brown Grid'
                : style === 'MINIMAL_SLATE'
                  ? 'Prussian Blue & Sky Minimal'
                  : 'Forest Branded (Oat Milk & Deep Forest)';

          return (
            <Card
              key={t.id}
              className={`flex flex-col justify-between ${
                t.is_default === 1
                  ? 'border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/30'
                  : ''
              }`}
            >
              <CardHeader className="pb-3 space-y-3">
                <div className="rounded-lg border border-[var(--border-default)] bg-white p-3 shadow-inner flex items-center justify-center">
                  <svg
                    viewBox="0 0 180 96"
                    className="w-full h-36"
                    role="img"
                    aria-label={`${t.name} layout preview`}
                  >
                    <rect x="0" y="0" width="132" height="3" fill={palette.topStrip} />
                    <rect x="132" y="0" width="48" height="3" fill={palette.topStripAccent} />
                    {style === 'CLASSIC_LEDGER' ? (
                      <>
                        <rect
                          x="6"
                          y="8"
                          width="168"
                          height="10"
                          fill={palette.headerBg}
                          stroke={palette.border}
                          strokeWidth="0.7"
                        />
                        <rect
                          x="6"
                          y="18"
                          width="96"
                          height="22"
                          fill="#ffffff"
                          stroke={palette.border}
                          strokeWidth="0.7"
                        />
                        <rect
                          x="102"
                          y="18"
                          width="72"
                          height="22"
                          fill="#ffffff"
                          stroke={palette.border}
                          strokeWidth="0.7"
                        />
                        <rect
                          x="6"
                          y="42"
                          width="168"
                          height="26"
                          fill="#ffffff"
                          stroke={palette.border}
                          strokeWidth="0.7"
                        />
                        <line
                          x1="88"
                          y1="42"
                          x2="88"
                          y2="68"
                          stroke={palette.rule}
                          strokeWidth="0.5"
                        />
                        <line
                          x1="126"
                          y1="42"
                          x2="126"
                          y2="68"
                          stroke={palette.rule}
                          strokeWidth="0.5"
                        />
                        <rect
                          x="6"
                          y="70"
                          width="96"
                          height="20"
                          fill="#ffffff"
                          stroke={palette.border}
                          strokeWidth="0.7"
                        />
                        <rect
                          x="102"
                          y="70"
                          width="72"
                          height="20"
                          fill={palette.softFill}
                          stroke={palette.border}
                          strokeWidth="0.7"
                        />
                      </>
                    ) : style === 'MINIMAL_SLATE' || style === 'PRINTER_FRIENDLY' ? (
                      <>
                        <rect x="8" y="10" width="68" height="6" rx="1" fill={palette.accent} />
                        <rect x="122" y="10" width="50" height="6" rx="1" fill={palette.primary} />
                        <rect
                          x="8"
                          y="21"
                          width="164"
                          height="11"
                          rx="2"
                          fill={palette.headerBg}
                          stroke={palette.border}
                          strokeWidth="0.6"
                        />
                        <line
                          x1="8"
                          y1="40"
                          x2="172"
                          y2="40"
                          stroke={palette.primary}
                          strokeWidth="1"
                        />
                        <rect
                          x="8"
                          y="45"
                          width="164"
                          height="5"
                          fill={palette.softFill}
                          stroke={style === 'PRINTER_FRIENDLY' ? palette.border : 'none'}
                          strokeWidth="0.4"
                        />
                        <rect x="8" y="54" width="164" height="5" fill="#ffffff" />
                        <line
                          x1="8"
                          y1="63"
                          x2="172"
                          y2="63"
                          stroke={palette.rule}
                          strokeWidth="0.6"
                        />
                        <rect
                          x="8"
                          y="68"
                          width="22"
                          height="22"
                          rx="1"
                          fill="#ffffff"
                          stroke={palette.rule}
                          strokeWidth="0.6"
                        />
                        <rect
                          x="106"
                          y="68"
                          width="66"
                          height="12"
                          rx="2"
                          fill={palette.softFill}
                          stroke={palette.border}
                          strokeWidth="0.6"
                        />
                      </>
                    ) : (
                      <>
                        <rect x="8" y="10" width="66" height="6" rx="1" fill={palette.topStrip} />
                        <rect
                          x="112"
                          y="9"
                          width="60"
                          height="20"
                          rx="2"
                          fill="#ffffff"
                          stroke={palette.border}
                          strokeWidth="0.6"
                        />
                        <rect x="112" y="9" width="60" height="6" fill={palette.headerBg} />
                        <rect
                          x="8"
                          y="33"
                          width="80"
                          height="15"
                          rx="2"
                          fill="#ffffff"
                          stroke={palette.rule}
                          strokeWidth="0.6"
                        />
                        <rect
                          x="92"
                          y="33"
                          width="80"
                          height="15"
                          rx="2"
                          fill="#ffffff"
                          stroke={palette.rule}
                          strokeWidth="0.6"
                        />
                        <rect
                          x="8"
                          y="52"
                          width="164"
                          height="7"
                          fill={palette.headerBg}
                          stroke={palette.border}
                          strokeWidth="0.5"
                        />
                        <rect x="8" y="60" width="164" height="8" fill={palette.softFill} />
                        <rect
                          x="8"
                          y="72"
                          width="20"
                          height="18"
                          rx="1"
                          fill={palette.softFill}
                          stroke={palette.rule}
                          strokeWidth="0.5"
                        />
                        <rect
                          x="102"
                          y="72"
                          width="70"
                          height="18"
                          rx="2"
                          fill={palette.headerBg}
                          stroke={palette.border}
                          strokeWidth="0.6"
                        />
                      </>
                    )}
                  </svg>
                </div>

                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-sm leading-snug">{t.name}</CardTitle>
                    {t.is_default === 1 && <Badge variant="info">Default</Badge>}
                  </div>
                  <CardDescription className="text-xs">{styleLabel}</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="pt-0 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={previewingId === t.id}
                    onClick={() => void previewSamplePdf(t)}
                  >
                    <FilePdf className="h-3.5 w-3.5 text-rose-500" aria-hidden="true" />
                    <span>{previewingId === t.id ? 'Rendering...' : 'Preview'}</span>
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setConfiguringId(t.id)}>
                    <GearSix className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Configure</span>
                  </Button>
                </div>
                {t.is_default !== 1 && (
                  <Button
                    size="sm"
                    variant="primary"
                    className="w-full"
                    onClick={() => void setTemplateDefault(t)}
                  >
                    <Star className="h-3.5 w-3.5" weight="fill" aria-hidden="true" />
                    <span>Set as Default</span>
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Dialog
        open={Boolean(configuringTemplate)}
        onOpenChange={(open) => {
          if (!open) setConfiguringId(null);
        }}
        labelledBy="template-config-dialog-title"
        maxWidthClassName="max-w-3xl"
      >
        {configuringTemplate && (
          <>
            <DialogHeader
              titleId="template-config-dialog-title"
              title={`Configure Template: ${configuringTemplate.name}`}
              subtitle="Customize layout style, payment terms, and visible PDF sections"
              onClose={() => setConfiguringId(null)}
            />
            <DialogBody className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex-1 min-w-[260px] max-w-sm">
                  <Label htmlFor="tmpl-layout-style">Layout Style</Label>
                  <Select
                    id="tmpl-layout-style"
                    value={configuringTemplate.layout_style || 'EXECUTIVE_BAND'}
                    onChange={(e) =>
                      void updateTemplateMeta(configuringTemplate, {
                        layout_style: e.target.value as InvoiceTemplateLayoutStyle,
                      })
                    }
                  >
                    <option value="EXECUTIVE_BAND">Executive Clean (Forest &amp; Oat Milk)</option>
                    <option value="CLASSIC_LEDGER">
                      Classic Tax Ledger (Warm Ivory &amp; Brown)
                    </option>
                    <option value="MINIMAL_SLATE">Minimal Studio (Prussian &amp; Sky)</option>
                    <option value="PRINTER_FRIENDLY">Printer-Friendly (B&amp;W)</option>
                  </Select>
                </div>
                {configuringTemplate.is_default !== 1 && (
                  <Button
                    size="md"
                    variant="outline"
                    onClick={() => void setTemplateDefault(configuringTemplate)}
                  >
                    <Star className="h-4 w-4" aria-hidden="true" />
                    <span>Make Default</span>
                  </Button>
                )}
              </div>

              <div>
                <Label htmlFor={`tmpl-footer-${configuringTemplate.id}`}>
                  Payment Terms &amp; Conditions (Printed on Invoice PDF)
                </Label>
                <Textarea
                  id={`tmpl-footer-${configuringTemplate.id}`}
                  rows={4}
                  className="text-xs leading-relaxed"
                  value={
                    footerDrafts[configuringTemplate.id] ?? (configuringTemplate.footer_notes || '')
                  }
                  onChange={(e) =>
                    setFooterDrafts((prev) => ({
                      ...prev,
                      [configuringTemplate.id]: e.target.value,
                    }))
                  }
                  placeholder="1. Payment due on or before the due date..."
                />
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Visible PDF Sections
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(
                    [
                      ['show_tax_section', 'Tax Section (GSTIN / CGST / SGST / IGST)'],
                      ['show_bank_section', 'Bank Account Details'],
                      ['show_upi', 'UPI Payment ID'],
                      ['show_tds_section', 'TDS Breakdown Section'],
                      ['show_sac_code', 'SAC Code Column'],
                      ['show_place_of_supply', 'Place of Supply'],
                      ['show_rounding_adjustment', 'Rounding Adjustment Line'],
                      ['show_amount_in_words', 'Net Payable in Words'],
                      ['show_signature', 'Authorised Signatory Block'],
                      ['show_stamp', 'Company Stamp / Seal'],
                      ['show_qr_code', 'Vector QR Code (UPI / Verify)'],
                    ] as const
                  ).map(([key, label]) => (
                    <div
                      key={key}
                      className="flex items-center justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface-muted)]/50 px-3.5 py-2.5"
                    >
                      <span className="text-xs font-medium text-[var(--text-primary)] pr-2">
                        {label}
                      </span>
                      <Switch
                        aria-label={`${configuringTemplate.name}: ${label}`}
                        checked={(configuringTemplate[key] ?? 1) === 1}
                        onCheckedChange={() =>
                          toggleTemplateFlag(
                            configuringTemplate,
                            key,
                            configuringTemplate[key] ?? 1
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>
            </DialogBody>
            <DialogFooter className="flex-wrap justify-between gap-2">
              <Button
                variant="outline"
                disabled={previewingId === configuringTemplate.id}
                onClick={() => void previewSamplePdf(configuringTemplate)}
              >
                <FilePdf className="h-4 w-4 text-rose-500" aria-hidden="true" />
                <span>
                  {previewingId === configuringTemplate.id
                    ? 'Rendering...'
                    : 'Preview Sample SFS-2026-27-0001'}
                </span>
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  onClick={() =>
                    void updateTemplateMeta(configuringTemplate, {
                      footer_notes:
                        (
                          footerDrafts[configuringTemplate.id] ??
                          (configuringTemplate.footer_notes || '')
                        ).trim() || null,
                    })
                  }
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>Save Terms</span>
                </Button>
                <Button variant="primary" onClick={() => setConfiguringId(null)}>
                  Done
                </Button>
              </div>
            </DialogFooter>
          </>
        )}
      </Dialog>
    </div>
  );
};
