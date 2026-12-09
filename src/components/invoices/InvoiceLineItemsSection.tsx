import React, { useState } from 'react';
import { CurrencyInr, Plus, Trash } from '@phosphor-icons/react';
import type { CatalogItemKind, GstRate, ServiceItem } from '../../../shared/types';
import { apiRequest } from '../../api';
import { formatInr, paiseToInput, parseRupeesToPaise } from '../../utils/format';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Input, Label, Select } from '../ui/input';
import {
  FUEL_TYPES,
  FUEL_TYPE_LABELS,
  isFuelExpenseLine,
  type FuelType,
} from '../../../shared/subItems';
import {
  hasSubItemAmounts,
  hasSubItemRateAndQty,
  isConsultationServiceName,
  resolveSubItemPlaceholder,
  syncLineWithSubItems,
  updateSubItemRateOrQty,
  type LineDraft,
} from './invoiceBuilderReducer';

interface InvoiceLineItemsSectionProps {
  businessId: number;
  lines: LineDraft[];
  services: ServiceItem[];
  gstRates: GstRate[];
  onSetLines: (updater: (prev: LineDraft[]) => LineDraft[]) => void;
  onOpenRatesModal: () => void;
  onRefresh: () => void;
  onMessage: (msg: { type: 'success' | 'error'; text: string } | null) => void;
}

export const InvoiceLineItemsSection: React.FC<InvoiceLineItemsSectionProps> = ({
  businessId,
  lines,
  services,
  gstRates,
  onSetLines,
  onOpenRatesModal,
  onRefresh,
  onMessage,
}) => {
  const [savingDefaultLineIdx, setSavingDefaultLineIdx] = useState<number | null>(null);

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 py-3">
        <div>
          <CardTitle as="h2" className="text-sm">
            2. Invoice Line Items ({lines.length})
          </CardTitle>
          <CardDescription>Add services or reimbursable expenses.</CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={onOpenRatesModal}>
            <CurrencyInr className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tenant Default Rates</span>
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() =>
              onSetLines((prev) => [
                ...prev,
                {
                  serviceId: '',
                  itemKind: 'SERVICE',
                  billingUnit: 'QTY',
                  description: '',
                  itemDate: '',
                  subItems: [],
                  sacCode: '998314',
                  qty: '1',
                  unitPrice: '10000',
                  discount: '0',
                  gstRateId: '',
                },
              ])
            }
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add Line Item</span>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 px-4 pb-4 pt-0">
        <div className="space-y-3">
          {lines.map((line, idx) => (
            <div
              key={idx}
              className={`rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] shadow-sm border-l-4 ${
                line.itemKind === 'EXPENSE'
                  ? 'border-l-[var(--status-warning)]'
                  : 'border-l-[var(--accent-primary)]'
              }`}
            >
              <div
                className={`flex items-center justify-between gap-2 rounded-t-[10px] border-b px-3 py-2 ${
                  line.itemKind === 'EXPENSE'
                    ? 'bg-[var(--status-warning-bg)] border-[var(--status-warning-border)]'
                    : 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary-border)]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    Line Item #{idx + 1}
                  </span>
                  <Badge variant={line.itemKind === 'EXPENSE' ? 'amber' : 'info'}>
                    {line.itemKind === 'EXPENSE' ? 'Expense' : 'Service'}
                  </Badge>
                </div>
                {lines.length > 1 && (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => onSetLines((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Remove</span>
                  </Button>
                )}
              </div>
              <div className="space-y-2.5 p-3">
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
                  <div className="md:col-span-4">
                    <Label htmlFor={`l-srv-${idx}`}>Service / Expense Preset</Label>
                    <Select
                      id={`l-srv-${idx}`}
                      value={line.serviceId}
                      onChange={(e) => {
                        const sid = e.target.value;
                        const srv = services.find((s) => String(s.id) === sid);
                        const nextKind: CatalogItemKind =
                          srv?.item_kind === 'EXPENSE' ? 'EXPENSE' : 'SERVICE';
                        const isConsult =
                          nextKind === 'SERVICE' &&
                          Boolean(srv && isConsultationServiceName(srv.name));
                        onSetLines((prev) =>
                          prev.map((item, i) =>
                            i !== idx
                              ? item
                              : srv
                                ? {
                                    ...item,
                                    serviceId: sid,
                                    itemKind: nextKind,
                                    billingUnit: isConsult ? 'DAYS' : 'QTY',
                                    qty: isConsult ? '30' : '1',
                                    itemDate: nextKind === 'EXPENSE' ? item.itemDate : '',
                                    subItems: nextKind === 'EXPENSE' ? item.subItems : [],
                                    description: srv.name,
                                    sacCode: srv.sac_code || '',
                                    unitPrice: paiseToInput(srv.default_unit_price_paise),
                                    gstRateId: srv.gst_rate_id ? String(srv.gst_rate_id) : '',
                                  }
                                : {
                                    ...item,
                                    serviceId: '',
                                    itemKind: 'SERVICE',
                                    billingUnit: 'QTY',
                                    qty: '1',
                                    itemDate: '',
                                    subItems: [],
                                    description: '',
                                    sacCode: '',
                                    unitPrice: '',
                                    discount: '0',
                                    gstRateId: '',
                                  }
                          )
                        );
                      }}
                    >
                      {services
                        .filter((s) => s.is_active === 1 || String(s.id) === line.serviceId)
                        .sort(
                          (a, b) =>
                            (a.item_kind === 'EXPENSE' ? 1 : 0) -
                            (b.item_kind === 'EXPENSE' ? 1 : 0)
                        )
                        .map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.item_kind === 'EXPENSE' ? '[Expense] ' : ''}
                            {s.name} ({formatInr(s.default_unit_price_paise)})
                          </option>
                        ))}
                      <option value="">[Custom Item]</option>
                    </Select>
                    {(() => {
                      const selectedSrv = services.find((s) => String(s.id) === line.serviceId);
                      const cleaned = line.unitPrice.replace(/,/g, '').trim();
                      const isValid = /^\d+(?:\.\d{1,2})?$/.test(cleaned);
                      if (
                        !selectedSrv ||
                        !isValid ||
                        (line.itemKind === 'EXPENSE' && hasSubItemAmounts(line.subItems))
                      ) {
                        return null;
                      }
                      const nextPaise = parseRupeesToPaise(cleaned);
                      if (nextPaise === selectedSrv.default_unit_price_paise) return null;
                      return (
                        <button
                          type="button"
                          disabled={savingDefaultLineIdx === idx}
                          className="mt-1 text-xs font-medium text-[var(--accent-primary)] hover:underline disabled:opacity-50"
                          onClick={async () => {
                            setSavingDefaultLineIdx(idx);
                            onMessage(null);
                            try {
                              await apiRequest(
                                `/businesses/${businessId}/services/${selectedSrv.id}`,
                                {
                                  method: 'PUT',
                                  body: JSON.stringify({
                                    default_unit_price_paise: nextPaise,
                                  }),
                                }
                              );
                              onMessage({
                                type: 'success',
                                text: `Saved ₹${cleaned} as default "${selectedSrv.name}" rate for this tenant.`,
                              });
                              onRefresh();
                            } catch (err: any) {
                              onMessage({ type: 'error', text: err.message });
                            } finally {
                              setSavingDefaultLineIdx(null);
                            }
                          }}
                        >
                          {savingDefaultLineIdx === idx
                            ? 'Saving default...'
                            : `Save ₹${cleaned} as tenant default`}
                        </button>
                      );
                    })()}
                  </div>
                  {!line.serviceId && (
                    <div className="md:col-span-2">
                      <Label htmlFor={`l-kind-${idx}`}>Type</Label>
                      <Select
                        id={`l-kind-${idx}`}
                        value={line.itemKind}
                        onChange={(e) => {
                          const nextKind = e.target.value as CatalogItemKind;
                          onSetLines((prev) =>
                            prev.map((it, i) =>
                              i === idx
                                ? {
                                    ...it,
                                    itemKind: nextKind,
                                    billingUnit: nextKind === 'EXPENSE' ? 'QTY' : it.billingUnit,
                                    itemDate: nextKind === 'EXPENSE' ? it.itemDate : '',
                                    subItems: nextKind === 'EXPENSE' ? it.subItems : [],
                                    gstRateId: nextKind === 'EXPENSE' ? '' : it.gstRateId,
                                  }
                                : it
                            )
                          );
                        }}
                      >
                        <option value="SERVICE">Service</option>
                        <option value="EXPENSE">Expense</option>
                      </Select>
                    </div>
                  )}
                  <div className={line.serviceId ? 'md:col-span-6' : 'md:col-span-4'}>
                    <Label htmlFor={`l-desc-${idx}`}>
                      {line.itemKind === 'EXPENSE'
                        ? 'Expense Category / Heading *'
                        : 'Service Description *'}
                    </Label>
                    <Input
                      id={`l-desc-${idx}`}
                      placeholder={
                        line.itemKind === 'EXPENSE'
                          ? 'e.g. Travel Expenses, Food'
                          : 'e.g. Consultant Charges'
                      }
                      value={line.description}
                      onChange={(e) =>
                        onSetLines((prev) =>
                          prev.map((it, i) =>
                            i === idx ? { ...it, description: e.target.value } : it
                          )
                        )
                      }
                      required
                    />
                  </div>
                  <div className="md:col-span-2">
                    <Label htmlFor={`l-sac-${idx}`}>SAC Code</Label>
                    <Input
                      id={`l-sac-${idx}`}
                      placeholder="998314"
                      className="font-mono"
                      value={line.sacCode}
                      onChange={(e) =>
                        onSetLines((prev) =>
                          prev.map((it, i) => (i === idx ? { ...it, sacCode: e.target.value } : it))
                        )
                      }
                    />
                  </div>
                </div>

                {line.itemKind === 'EXPENSE' &&
                  (() => {
                    const selectedSrv = services.find((s) => String(s.id) === line.serviceId);
                    const isFuelLine = isFuelExpenseLine(selectedSrv?.name || '', line.description);
                    const subPlaceholder = resolveSubItemPlaceholder(
                      selectedSrv?.name || '',
                      line.description
                    );
                    const lastSubRate =
                      [...line.subItems].reverse().find((s) => s.rate.trim().length > 0)?.rate ||
                      '';
                    const defaultFuelRate = !isFuelLine
                      ? ''
                      : lastSubRate ||
                        (selectedSrv && selectedSrv.default_unit_price_paise > 0
                          ? paiseToInput(selectedSrv.default_unit_price_paise)
                          : !hasSubItemAmounts(line.subItems) && Number(line.unitPrice) > 0
                            ? line.unitPrice
                            : '');
                    return (
                      <div className="rounded-lg border border-amber-200 bg-[var(--bg-surface)] p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <Label htmlFor={`l-date-${idx}`} className="mb-0 text-xs">
                              Expense Date (Optional):
                            </Label>
                            <Input
                              id={`l-date-${idx}`}
                              type="date"
                              className="w-40 h-8 py-1 text-xs"
                              value={line.itemDate}
                              onChange={(e) =>
                                onSetLines((prev) =>
                                  prev.map((it, i) =>
                                    i === idx ? { ...it, itemDate: e.target.value } : it
                                  )
                                )
                              }
                            />
                            {line.itemDate && (
                              <button
                                type="button"
                                className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                onClick={() =>
                                  onSetLines((prev) =>
                                    prev.map((it, i) => (i === idx ? { ...it, itemDate: '' } : it))
                                  )
                                }
                              >
                                Clear
                              </button>
                            )}
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              onSetLines((prev) =>
                                prev.map((it, i) =>
                                  i === idx
                                    ? {
                                        ...it,
                                        subItems: [
                                          ...it.subItems,
                                          {
                                            label: '',
                                            date: '',
                                            qty: '',
                                            rate: defaultFuelRate,
                                            unit: isFuelLine ? 'km' : '',
                                            fuelType: '',
                                            amount: '',
                                          },
                                        ],
                                      }
                                    : it
                                )
                              )
                            }
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Add Sub-item</span>
                          </Button>
                        </div>

                        {line.subItems.length > 0 && (
                          <div className="space-y-2 pt-2 border-t border-[var(--border-default)]">
                            {line.subItems.map((sub, subIdx) => {
                              const isComputed = hasSubItemRateAndQty(sub);
                              const showHeaderLabel = subIdx === 0;
                              return (
                                <div
                                  key={subIdx}
                                  className="flex flex-wrap xl:flex-nowrap items-end gap-2"
                                >
                                  <span className="text-xs font-medium text-[var(--text-muted)] w-11 shrink-0 pb-2">
                                    Item {subIdx + 1}:
                                  </span>
                                  <div className="flex-1 min-w-[140px]">
                                    <span
                                      className={
                                        showHeaderLabel
                                          ? 'block text-[11px] font-medium text-[var(--text-muted)] mb-0.5'
                                          : 'sr-only'
                                      }
                                    >
                                      Description
                                    </span>
                                    <Input
                                      aria-label={`Line ${idx + 1} sub-item ${subIdx + 1}`}
                                      className="h-8 py-1 text-xs"
                                      placeholder={subPlaceholder}
                                      value={sub.label}
                                      onChange={(e) =>
                                        onSetLines((prev) =>
                                          prev.map((it, i) =>
                                            i === idx
                                              ? {
                                                  ...it,
                                                  subItems: it.subItems.map((s, si) =>
                                                    si === subIdx
                                                      ? { ...s, label: e.target.value }
                                                      : s
                                                  ),
                                                }
                                              : it
                                          )
                                        )
                                      }
                                    />
                                  </div>
                                  {isFuelLine && (
                                    <div className="w-24 shrink-0">
                                      <span
                                        className={
                                          showHeaderLabel
                                            ? 'block text-[11px] font-medium text-[var(--text-muted)] mb-0.5'
                                            : 'sr-only'
                                        }
                                      >
                                        Fuel
                                      </span>
                                      <Select
                                        aria-label={`Line ${idx + 1} sub-item ${subIdx + 1} fuel type`}
                                        className="h-8 py-1 text-xs"
                                        value={sub.fuelType}
                                        onChange={(e) =>
                                          onSetLines((prev) =>
                                            prev.map((it, i) =>
                                              i === idx
                                                ? {
                                                    ...it,
                                                    subItems: it.subItems.map((s, si) =>
                                                      si === subIdx
                                                        ? {
                                                            ...s,
                                                            fuelType: e.target.value as
                                                              '' | FuelType,
                                                          }
                                                        : s
                                                    ),
                                                  }
                                                : it
                                            )
                                          )
                                        }
                                      >
                                        <option value="">Fuel</option>
                                        {FUEL_TYPES.map((ft) => (
                                          <option key={ft} value={ft}>
                                            {FUEL_TYPE_LABELS[ft]}
                                          </option>
                                        ))}
                                      </Select>
                                    </div>
                                  )}
                                  <div className="w-40 shrink-0">
                                    <span
                                      className={
                                        showHeaderLabel
                                          ? 'block text-[11px] font-medium text-[var(--text-muted)] mb-0.5'
                                          : 'sr-only'
                                      }
                                    >
                                      Date
                                    </span>
                                    <Input
                                      type="date"
                                      aria-label={`Line ${idx + 1} sub-item ${subIdx + 1} date`}
                                      title="Optional date for this sub-item"
                                      className="h-8 px-2.5 py-1 text-xs"
                                      value={sub.date}
                                      onChange={(e) =>
                                        onSetLines((prev) =>
                                          prev.map((it, i) =>
                                            i === idx
                                              ? {
                                                  ...it,
                                                  subItems: it.subItems.map((s, si) =>
                                                    si === subIdx
                                                      ? { ...s, date: e.target.value }
                                                      : s
                                                  ),
                                                }
                                              : it
                                          )
                                        )
                                      }
                                    />
                                  </div>
                                  <div className="w-24 shrink-0">
                                    <span
                                      className={
                                        showHeaderLabel
                                          ? 'block text-[11px] font-medium text-[var(--text-muted)] mb-0.5'
                                          : 'sr-only'
                                      }
                                    >
                                      {isFuelLine ? 'Distance (km)' : 'Qty'}
                                    </span>
                                    <div className="relative">
                                      <Input
                                        aria-label={`Line ${idx + 1} sub-item ${subIdx + 1} ${isFuelLine ? 'distance in km' : 'quantity'}`}
                                        title={
                                          isFuelLine
                                            ? 'Distance in km (multiplies with Rs/km rate)'
                                            : 'Optional quantity (multiplies with rate)'
                                        }
                                        className={`h-8 py-1 text-xs text-right font-mono ${isFuelLine ? 'pr-7' : ''}`}
                                        placeholder={isFuelLine ? '0' : 'Qty'}
                                        value={sub.qty}
                                        onChange={(e) =>
                                          onSetLines((prev) =>
                                            prev.map((it, i) => {
                                              if (i !== idx) return it;
                                              const updated = {
                                                ...it,
                                                subItems: it.subItems.map((s, si) => {
                                                  if (si !== subIdx) return s;
                                                  const next = updateSubItemRateOrQty(s, {
                                                    qty: e.target.value,
                                                  });
                                                  if (isFuelLine && !next.unit) next.unit = 'km';
                                                  return next;
                                                }),
                                              };
                                              return syncLineWithSubItems(updated);
                                            })
                                          )
                                        }
                                      />
                                      {isFuelLine && (
                                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-[var(--text-muted)] pointer-events-none">
                                          km
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <div className="w-24 shrink-0">
                                    <span
                                      className={
                                        showHeaderLabel
                                          ? 'block text-[11px] font-medium text-[var(--text-muted)] mb-0.5'
                                          : 'sr-only'
                                      }
                                    >
                                      {isFuelLine ? 'Rate (₹/km)' : 'Rate (₹)'}
                                    </span>
                                    <div className="relative">
                                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-[var(--text-muted)] pointer-events-none">
                                        ₹
                                      </span>
                                      <Input
                                        aria-label={`Line ${idx + 1} sub-item ${subIdx + 1} ${isFuelLine ? 'rate per km' : 'rate'}`}
                                        title={
                                          isFuelLine
                                            ? 'Rate per km in INR'
                                            : 'Optional unit rate in INR'
                                        }
                                        className="h-8 py-1 pl-5 text-xs text-right font-mono"
                                        placeholder="0.00"
                                        value={sub.rate}
                                        onChange={(e) =>
                                          onSetLines((prev) =>
                                            prev.map((it, i) => {
                                              if (i !== idx) return it;
                                              const updated = {
                                                ...it,
                                                subItems: it.subItems.map((s, si) => {
                                                  if (si !== subIdx) return s;
                                                  const next = updateSubItemRateOrQty(s, {
                                                    rate: e.target.value,
                                                  });
                                                  if (isFuelLine && !next.unit) next.unit = 'km';
                                                  return next;
                                                }),
                                              };
                                              return syncLineWithSubItems(updated);
                                            })
                                          )
                                        }
                                      />
                                    </div>
                                  </div>
                                  <div className="w-28 shrink-0">
                                    <span
                                      className={
                                        showHeaderLabel
                                          ? 'block text-[11px] font-medium text-[var(--text-muted)] mb-0.5'
                                          : 'sr-only'
                                      }
                                    >
                                      {isComputed ? 'Amount (Auto)' : 'Amount (₹)'}
                                    </span>
                                    <div className="relative">
                                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-[var(--text-muted)] pointer-events-none">
                                        ₹
                                      </span>
                                      <Input
                                        aria-label={`Line ${idx + 1} sub-item ${subIdx + 1} amount`}
                                        title={
                                          isComputed
                                            ? 'Auto-calculated (Qty × Rate)'
                                            : 'Sub-item amount in INR (auto-totals onto line item)'
                                        }
                                        readOnly={isComputed}
                                        className={`h-8 py-1 pl-6 text-xs text-right font-mono ${isComputed ? 'bg-[var(--bg-surface-muted)]' : ''}`}
                                        placeholder="0.00"
                                        value={sub.amount}
                                        onChange={(e) =>
                                          onSetLines((prev) =>
                                            prev.map((it, i) => {
                                              if (i !== idx) return it;
                                              const updated = {
                                                ...it,
                                                subItems: it.subItems.map((s, si) =>
                                                  si === subIdx
                                                    ? { ...s, amount: e.target.value }
                                                    : s
                                                ),
                                              };
                                              return syncLineWithSubItems(updated);
                                            })
                                          )
                                        }
                                      />
                                    </div>
                                  </div>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="outline"
                                    className="h-8 w-8 shrink-0 text-[var(--status-danger)]"
                                    aria-label={`Remove sub-item ${subIdx + 1}`}
                                    onClick={() =>
                                      onSetLines((prev) =>
                                        prev.map((it, i) => {
                                          if (i !== idx) return it;
                                          const updated = {
                                            ...it,
                                            subItems: it.subItems.filter((_, si) => si !== subIdx),
                                          };
                                          return syncLineWithSubItems(updated);
                                        })
                                      )
                                    }
                                  >
                                    <Trash className="h-3.5 w-3.5" aria-hidden="true" />
                                  </Button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5">
                  {(() => {
                    const selectedSrv = services.find((s) => String(s.id) === line.serviceId);
                    const isFuelLine =
                      line.itemKind === 'EXPENSE' &&
                      isFuelExpenseLine(selectedSrv?.name || '', line.description);
                    const subAmountsActive =
                      line.itemKind === 'EXPENSE' && hasSubItemAmounts(line.subItems);
                    const isDaysMode = line.itemKind === 'SERVICE' && line.billingUnit === 'DAYS';
                    const cleanedRate = line.unitPrice.replace(/,/g, '').trim();
                    const daysNum = Number(line.qty);
                    const showDaysTotal =
                      isDaysMode &&
                      Number.isFinite(daysNum) &&
                      daysNum > 0 &&
                      /^\d+(?:\.\d{1,2})?$/.test(cleanedRate);
                    const daysLineTotalPaise = showDaysTotal
                      ? Math.round(daysNum * parseRupeesToPaise(cleanedRate))
                      : 0;
                    return (
                      <>
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <Label htmlFor={`l-qty-${idx}`} className="mb-0">
                              {isFuelLine && !subAmountsActive
                                ? 'Distance (km)'
                                : isDaysMode
                                  ? 'Days'
                                  : 'Quantity'}
                            </Label>
                            {line.itemKind === 'SERVICE' && (
                              <button
                                type="button"
                                className="text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
                                onClick={() =>
                                  onSetLines((prev) =>
                                    prev.map((it, i) => {
                                      if (i !== idx) return it;
                                      const nextUnit = it.billingUnit === 'DAYS' ? 'QTY' : 'DAYS';
                                      return {
                                        ...it,
                                        billingUnit: nextUnit,
                                        qty:
                                          nextUnit === 'DAYS' && (it.qty === '1' || !it.qty.trim())
                                            ? '30'
                                            : it.qty,
                                      };
                                    })
                                  )
                                }
                              >
                                {isDaysMode ? 'Use Qty' : 'Bill by Days'}
                              </button>
                            )}
                          </div>
                          <Input
                            id={`l-qty-${idx}`}
                            placeholder={isDaysMode ? '30' : '1'}
                            disabled={subAmountsActive}
                            value={line.qty}
                            onChange={(e) =>
                              onSetLines((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, qty: e.target.value } : it
                                )
                              )
                            }
                          />
                        </div>
                        <div>
                          <Label htmlFor={`l-price-${idx}`}>
                            {subAmountsActive
                              ? 'Line Total (₹, Auto)'
                              : isFuelLine
                                ? 'Rate (₹/km)'
                                : isDaysMode
                                  ? 'Per-Day Rate (₹/day)'
                                  : 'Unit Price (₹)'}
                          </Label>
                          <Input
                            id={`l-price-${idx}`}
                            placeholder={isDaysMode ? '1000' : '50000'}
                            readOnly={subAmountsActive}
                            value={line.unitPrice}
                            onChange={(e) =>
                              onSetLines((prev) =>
                                prev.map((it, i) =>
                                  i === idx ? { ...it, unitPrice: e.target.value } : it
                                )
                              )
                            }
                          />
                          {showDaysTotal && (
                            <p className="mt-1 text-[11px] text-[var(--text-secondary)] tabular-nums">
                              {line.qty} days × {formatInr(parseRupeesToPaise(cleanedRate))}/day ={' '}
                              <span className="font-semibold text-[var(--text-primary)]">
                                {formatInr(daysLineTotalPaise)}
                              </span>
                            </p>
                          )}
                        </div>
                      </>
                    );
                  })()}
                  <div>
                    <Label htmlFor={`l-disc-${idx}`}>Line Discount (₹)</Label>
                    <Input
                      id={`l-disc-${idx}`}
                      placeholder="0"
                      value={line.discount}
                      onChange={(e) =>
                        onSetLines((prev) =>
                          prev.map((it, i) =>
                            i === idx ? { ...it, discount: e.target.value } : it
                          )
                        )
                      }
                    />
                  </div>
                  <div>
                    <Label htmlFor={`l-gst-${idx}`}>GST Rate</Label>
                    <Select
                      id={`l-gst-${idx}`}
                      value={line.gstRateId}
                      onChange={(e) =>
                        onSetLines((prev) =>
                          prev.map((it, i) =>
                            i === idx ? { ...it, gstRateId: e.target.value } : it
                          )
                        )
                      }
                    >
                      <option value="">
                        {line.itemKind === 'EXPENSE' ? 'No GST (Non-GST Expense)' : 'Default Rate'}
                      </option>
                      {gstRates.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
};
