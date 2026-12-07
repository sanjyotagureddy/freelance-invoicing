import React, { useState } from 'react';
import { Check, Star } from '@phosphor-icons/react';
import type { InvoiceTemplate, InvoiceTemplateLayoutStyle } from '../../../shared/types';
import { apiRequest } from '../../api';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Label, Select, Switch, Textarea } from '../ui/input';

interface TemplatesSectionProps {
  businessId: number;
  templates: InvoiceTemplate[];
  onRefresh: () => void;
  onMessage: (msg: { type: 'success' | 'error'; text: string } | null) => void;
}

export const TemplatesSection: React.FC<TemplatesSectionProps> = ({
  businessId,
  templates,
  onRefresh,
  onMessage,
}) => {
  const [footerDrafts, setFooterDrafts] = useState<Record<number, string>>({});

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
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {templates.map((t) => {
          const style = t.layout_style || 'EXECUTIVE_BAND';
          const accentColor =
            style === 'PRINTER_FRIENDLY'
              ? '#4b5563'
              : style === 'CLASSIC_LEDGER'
                ? '#475569'
                : style === 'MINIMAL_SLATE'
                  ? '#0f766e'
                  : '#2563eb';
          const softColor =
            style === 'PRINTER_FRIENDLY'
              ? '#ffffff'
              : style === 'CLASSIC_LEDGER'
                ? '#f1f5f9'
                : style === 'MINIMAL_SLATE'
                  ? '#f0fdfa'
                  : '#eff6ff';
          const styleLabel =
            style === 'PRINTER_FRIENDLY'
              ? 'B&W Ink-Saver (Zero Shading)'
              : style === 'CLASSIC_LEDGER'
                ? 'Light Boxed Ledger Grid'
                : style === 'MINIMAL_SLATE'
                  ? 'Open Minimal Mint Layout'
                  : 'Light Executive Soft Blue';

          return (
            <Card
              key={t.id}
              className={
                t.is_default === 1
                  ? 'border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/30'
                  : ''
              }
            >
              <CardHeader className="pb-3 space-y-3">
                <div className="rounded-lg border border-[var(--border-default)] bg-white p-2.5 shadow-inner">
                  <svg
                    viewBox="0 0 180 96"
                    className="w-full h-24"
                    role="img"
                    aria-label={`${t.name} layout preview`}
                  >
                    {style !== 'PRINTER_FRIENDLY' && (
                      <rect x="0" y="0" width="180" height="3" fill={softColor} />
                    )}
                    {style === 'CLASSIC_LEDGER' ? (
                      <>
                        <rect
                          x="6"
                          y="8"
                          width="168"
                          height="10"
                          fill={softColor}
                          stroke="#64748b"
                          strokeWidth="0.7"
                        />
                        <rect
                          x="6"
                          y="18"
                          width="96"
                          height="22"
                          fill="#ffffff"
                          stroke="#64748b"
                          strokeWidth="0.7"
                        />
                        <rect
                          x="102"
                          y="18"
                          width="72"
                          height="22"
                          fill="#ffffff"
                          stroke="#64748b"
                          strokeWidth="0.7"
                        />
                        <rect
                          x="6"
                          y="42"
                          width="168"
                          height="26"
                          fill="#ffffff"
                          stroke="#64748b"
                          strokeWidth="0.7"
                        />
                        <line x1="88" y1="42" x2="88" y2="68" stroke="#94a3b8" strokeWidth="0.5" />
                        <line
                          x1="126"
                          y1="42"
                          x2="126"
                          y2="68"
                          stroke="#94a3b8"
                          strokeWidth="0.5"
                        />
                        <rect
                          x="6"
                          y="70"
                          width="96"
                          height="20"
                          fill="#ffffff"
                          stroke="#64748b"
                          strokeWidth="0.7"
                        />
                        <rect
                          x="102"
                          y="70"
                          width="72"
                          height="20"
                          fill={softColor}
                          stroke="#64748b"
                          strokeWidth="0.7"
                        />
                      </>
                    ) : style === 'MINIMAL_SLATE' || style === 'PRINTER_FRIENDLY' ? (
                      <>
                        <rect x="8" y="10" width="68" height="6" rx="1" fill="#334155" />
                        <rect x="122" y="10" width="50" height="6" rx="1" fill={accentColor} />
                        <rect
                          x="8"
                          y="21"
                          width="164"
                          height="11"
                          rx="2"
                          fill={softColor}
                          stroke={style === 'PRINTER_FRIENDLY' ? '#6b7280' : '#99f6e4'}
                          strokeWidth="0.6"
                        />
                        <line
                          x1="8"
                          y1="40"
                          x2="172"
                          y2="40"
                          stroke={accentColor}
                          strokeWidth="1"
                        />
                        <rect
                          x="8"
                          y="45"
                          width="164"
                          height="5"
                          fill={style === 'PRINTER_FRIENDLY' ? '#ffffff' : '#f8fafc'}
                          stroke={style === 'PRINTER_FRIENDLY' ? '#9ca3af' : 'none'}
                          strokeWidth="0.4"
                        />
                        <rect x="8" y="54" width="164" height="5" fill="#ffffff" />
                        <line x1="8" y1="63" x2="172" y2="63" stroke="#cbd5e1" strokeWidth="0.6" />
                        <rect
                          x="8"
                          y="68"
                          width="22"
                          height="22"
                          rx="1"
                          fill="#ffffff"
                          stroke="#9ca3af"
                          strokeWidth="0.6"
                        />
                        <rect
                          x="106"
                          y="68"
                          width="66"
                          height="12"
                          rx="2"
                          fill={softColor}
                          stroke="#9ca3af"
                          strokeWidth="0.6"
                        />
                      </>
                    ) : (
                      <>
                        <rect x="8" y="10" width="66" height="6" rx="1" fill="#334155" />
                        <rect
                          x="112"
                          y="9"
                          width="60"
                          height="20"
                          rx="2"
                          fill="#ffffff"
                          stroke="#93c5fd"
                          strokeWidth="0.6"
                        />
                        <rect x="112" y="9" width="60" height="6" fill={softColor} />
                        <rect
                          x="8"
                          y="33"
                          width="80"
                          height="15"
                          rx="2"
                          fill="#ffffff"
                          stroke="#cbd5e1"
                          strokeWidth="0.6"
                        />
                        <rect
                          x="92"
                          y="33"
                          width="80"
                          height="15"
                          rx="2"
                          fill="#ffffff"
                          stroke="#cbd5e1"
                          strokeWidth="0.6"
                        />
                        <rect
                          x="8"
                          y="52"
                          width="164"
                          height="7"
                          fill={softColor}
                          stroke="#93c5fd"
                          strokeWidth="0.5"
                        />
                        <rect x="8" y="60" width="164" height="8" fill="#ffffff" />
                        <rect
                          x="8"
                          y="72"
                          width="20"
                          height="18"
                          rx="1"
                          fill="#f1f5f9"
                          stroke="#cbd5e1"
                          strokeWidth="0.5"
                        />
                        <rect
                          x="102"
                          y="72"
                          width="70"
                          height="18"
                          rx="2"
                          fill={softColor}
                          stroke="#93c5fd"
                          strokeWidth="0.6"
                        />
                      </>
                    )}
                  </svg>
                </div>

                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <span>{t.name}</span>
                      {t.is_default === 1 && <Badge variant="info">Default</Badge>}
                    </CardTitle>
                    <CardDescription className="mt-0.5">{styleLabel}</CardDescription>
                  </div>
                  {t.is_default !== 1 && (
                    <Button size="sm" variant="primary" onClick={() => void setTemplateDefault(t)}>
                      <Star className="h-3.5 w-3.5" weight="fill" aria-hidden="true" />
                      <span>Set Default</span>
                    </Button>
                  )}
                </div>
              </CardHeader>
            </Card>
          );
        })}
      </div>

      {templates.map((t) => (
        <Card key={t.id}>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 pb-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <span>{t.name}</span>
                {t.is_default === 1 && <Badge variant="info">Default Template</Badge>}
              </CardTitle>
              <CardDescription>
                Customize layout style, footer note, and visible tax/QR/signature sections
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Select
                aria-label={`${t.name} Layout Style`}
                className="h-8 text-xs py-1 w-52"
                value={t.layout_style || 'EXECUTIVE_BAND'}
                onChange={(e) =>
                  void updateTemplateMeta(t, {
                    layout_style: e.target.value as InvoiceTemplateLayoutStyle,
                  })
                }
              >
                <option value="EXECUTIVE_BAND">Executive Clean (Light Blue)</option>
                <option value="CLASSIC_LEDGER">Classic Tax Ledger (Light Grid)</option>
                <option value="MINIMAL_SLATE">Minimal Studio Light</option>
                <option value="PRINTER_FRIENDLY">Printer-Friendly (B&amp;W)</option>
              </Select>
              {t.is_default !== 1 && (
                <Button size="sm" variant="outline" onClick={() => void setTemplateDefault(t)}>
                  <Star className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Make Default</span>
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[260px]">
                <Label htmlFor={`tmpl-footer-${t.id}`}>
                  Payment Terms &amp; Conditions (Printed on Invoice PDF)
                </Label>
                <Textarea
                  id={`tmpl-footer-${t.id}`}
                  rows={4}
                  className="text-xs leading-relaxed"
                  value={footerDrafts[t.id] ?? (t.footer_notes || '')}
                  onChange={(e) => setFooterDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                  placeholder="1. Payment due on or before the due date..."
                />
              </div>
              <Button
                size="md"
                variant="outline"
                onClick={() =>
                  void updateTemplateMeta(t, {
                    footer_notes: (footerDrafts[t.id] ?? (t.footer_notes || '')).trim() || null,
                  })
                }
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>Save Terms</span>
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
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
                    aria-label={`${t.name}: ${label}`}
                    checked={(t[key] ?? 1) === 1}
                    onCheckedChange={() => toggleTemplateFlag(t, key, t[key] ?? 1)}
                  />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
};
