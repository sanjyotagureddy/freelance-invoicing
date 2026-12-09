# Page Specifications 02 — Invoice Workflow

**Routes:** `/invoices`, `/invoices/new`, `/invoices/:invoiceId`, `/invoices/:invoiceId/edit`

## Product decision: summary-window creation

Invoice creation remains a focused form followed by a dedicated summary/review window. **There is no live PDF preview beside the form.** Do not introduce a split-screen editor/document canvas or continuously render PDFs while the user types.

The summary window is the main review surface. It presents authoritative calculations and provides an optional Preview PDF action. PDF preview is deliberate, not mandatory and not the primary content of the builder.

The user is entering structured financial data, not typesetting a document. A live document pane consumes space, duplicates information and adds render work. The summary gives the numbers priority; the PDF is available when the user wants to inspect the final artifact.

## Invoice list

### Header and controls

Provide page title, concise description, Create Invoice, search by invoice number/client/reference, and filters for status, client and issue-date period.

Saved views: All, Drafts, Awaiting Payment, Overdue, Partially Paid, Paid and Cancelled. Filters should be represented in URL query parameters so refresh, browser history and shared links preserve the view.

### Table

Recommended columns:

- Invoice number and document type.
- Client.
- Issue date.
- Due date.
- Total.
- Received.
- Balance.
- Status.
- Row actions.

Use tabular numerals and consistent currency alignment. Status labels are explicit: Draft, Issued, Partially Paid, Paid, Overdue and Cancelled. Overdue is a derived condition and should not erase the underlying payment state.

Tax breakdown and long metadata belong in invoice detail, not every list row.

### Row actions

- Draft: Open/Edit, Delete if allowed, Issue.
- Issued/unpaid: View, Record Payment, Download PDF, Revise/Cancel if permitted.
- Partially paid: View, Record Payment, Download PDF.
- Paid: View, Download PDF, View payment history.
- Cancelled: View historical record and cancellation reason.

Actions depend on role and status. Do not show unexplained disabled actions or bypass lifecycle confirmation.

## Invoice builder

Use a single focused content column with a clear progress/section indicator. The form should feel like a guided business workflow, not a tax form with every advanced option visible.

### A. Client and invoice details

Select existing client or create inline. Capture invoice/due dates, reference/PO number where supported, place of supply and relevant GST context. Invoice numbering remains server-authoritative; do not build a client-side number allocator.

### B. Items and pricing

Allow reusable services/items or one-off lines. Capture description, SAC/HSN where applicable, quantity, unit, rate, discount and tax treatment. Support add/remove/reorder/edit. Long descriptions must wrap without hiding controls.

### C. Tax and adjustments

Show GST treatment based on business registration, client/place of supply and effective configuration. Keep advanced overrides collapsed until needed and enforce permission. Show TDS only when applicable. Explain warnings in plain language and identify the field needing attention.

### D. Additional details

Notes and terms, bank/payment instructions, template choice where supported and optional signature/seal settings.

### Form ergonomics

Persistent labels; placeholders are examples, not labels. Keep related fields together and use sensible tab order. Preserve data between sections and after validation/request failures. Inline client/service creation returns to the original workflow without resetting it. Show unsaved state and protect accidental navigation.

## Summary/review window

The summary window is the final calculation checkpoint before saving or issuing. It should be a focused modal/window or dedicated review state, usable at laptop widths without a live PDF pane.

Required content:

- Business and client identity.
- Invoice and due dates.
- Line-item summary.
- Subtotal and discount total.
- Taxable value.
- GST breakdown: CGST/SGST or IGST as appropriate.
- TDS deduction, when applicable, separately from GST.
- Round-off, if applicable.
- Final invoice amount/payable.
- Warnings or overridden values requiring attention.

The final amount is visually prominent; supporting calculations remain readable. Do not hide TDS inside GST or present it as supplier-collected GST.

Actions:

- **Back to Edit** returns without losing data.
- **Preview PDF** is optional and opens a separately rendered document preview.
- **Save Draft** persists a draft without issuing it.
- **Issue Invoice** begins the issue confirmation and authoritative server operation.

Summary values come from the same authoritative calculation path used by the saved invoice/PDF. If inputs change, mark the summary stale and recalculate before issue.

### PDF rendering rule

Render only when Preview PDF, Download PDF or Issue is explicitly selected. Do not generate on every keystroke, field blur or summary repaint. Cache only when document version and source data are provably identical.

## Draft save and issue confirmation

Draft save does not imply the invoice has been issued or sent. It remains editable according to business rules and shows success only after persistence is confirmed.

Issue explains that the transition may allocate/lock an invoice number, summarizes client and payable amount, requires explicit confirmation and uses an idempotent server operation. Issued status appears only after commit. On failure, the draft remains editable.

## Invoice detail

Treat detail as the permanent record, not a large edit form. Header includes invoice number, client, status and context-aware actions.

Sections:

1. Overview and balance.
2. Parties and invoice metadata.
3. Line items and calculation breakdown.
4. GST/TDS detail.
5. Payment history.
6. Documents and PDF versions.
7. Revision and audit timeline.

Timeline explains created, edited while draft, issued, payment recorded, allocation changed, revised, cancelled and document generated. Avoid internal implementation noise.

## Lifecycle rules

- Drafts are editable according to role and business rules.
- Issued invoices are not silently overwritten; corrections use the approved revision/credit/debit-note lifecycle.
- Payment status derives from active allocations and invoice balance.
- Cancelled/reversed records remain explainable.
- Client/service edits do not rewrite historical invoice snapshots.
- PDF output and on-screen summary use the same source values.

## Acceptance criteria

- Builder contains no live PDF preview pane.
- Summary window is the primary review experience.
- PDF preview is optional from summary/review.
- No PDF render occurs for ordinary typing or field changes.
- Save Draft and Issue Invoice are distinct.
- Validation preserves all form data.
- Totals reconcile exactly to server calculation.
- Duplicate issue requests cannot allocate multiple invoice numbers.
- Detail is refresh-safe and shows lifecycle context.
- Workflow works with keyboard and at tablet/mobile widths.
