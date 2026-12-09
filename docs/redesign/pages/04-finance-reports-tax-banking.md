# Page Specifications 04 — Reports, GST, TDS and Banking

## Finance navigation

Finance is for financial review and reconciliation, not a miscellaneous drawer for every setting.

Destinations: Reports; Tax & Compliance with separate GST and TDS pages; Banking; Quotes; Recurring Schedules.

GST and TDS may share a navigation group and page-header pattern. They must not share calculations, records or ambiguous combined totals.

## Reports landing

Use one consistent report selector and filter area: reporting period, financial year where applicable, client/business scope and report-specific filters only when needed.

Report categories may include revenue, invoices, collections, receivables, GST and TDS, subject to actual data availability. Each report states what it measures and its date basis.

Avoid a report dropdown and duplicate category tabs controlling the same state. Choose one primary navigation pattern.

Report output:

- Clear title and period label.
- Key totals before detailed rows.
- Drill-through to source invoices/payments where possible.
- Consistent currency formatting and rounding.
- Loading, empty and failure states.
- Export uses the same filters and calculations as the screen.

Audit logs are separate operational records. Changing report filters must not reload audit logs unless the audit view is opened.

## GST

Sections: registration/profile context; effective tax configuration and rates; period summary; source invoice breakdown; export/reconciliation.

Show taxable value, CGST, SGST and IGST distinctly. Identify exempt/non-taxable values where supported. Display business and period at all times.

Configuration changes are effective-dated and validated. Do not retroactively change historical invoice snapshots. Overrides require reason, role permission and audit history.

Do not imply GSTN/CBIC integration, return submission or statutory approval unless actually implemented and certified. Reports are for internal bookkeeping/reconciliation.

## TDS

Sections: overview and pending reconciliation; configuration/rules where supported; invoice deduction ledger; certificate/Form 16A tracking; reconciliation/export.

Statuses are explicit: Pending, Partially Reconciled, Reconciled or Disputed. Certificate references link to affected client/invoice/period.

TDS is not GST. Do not merge deductions into GST cards or present TDS as supplier-collected GST. Keep source amounts, deductions, certificate references and reconciliation state traceable.

## Banking

Manage business receiving accounts and payment instructions.

List: bank/account nickname, bank name, masked account number, IFSC, account type, default indicator and active/archived state.

Form: account holder, bank, account number and confirmation, IFSC, account type, UPI ID if supported and default-for-receipts selection.

Sensitive account values remain protected in storage and are revealed only through existing authenticated server-side behavior. Never log full account numbers or expose them in errors.

Archiving an account must not invalidate historical invoice/payment references. Existing documents retain their saved bank instruction snapshot unless explicitly revised.

## Quotes

Quotes have a first-class route and list. Support draft, sent/shared only if delivery exists, accepted, declined, expired and converted states where domain supports them.

Detail shows client, validity, line items, tax assumptions, total and history. Conversion preserves approved values and shows the relationship to the invoice. Later catalog edits must not mutate existing quotes.

## Recurring schedules

Show client, source/template invoice, frequency, next run, last result, status and auto-issue preference.

Draft generation is the safe default. Auto-issue is an explicit opt-in with clear explanation that it changes lifecycle state and may allocate an invoice number. Show the setting in the UI.

Every run is idempotent by schedule and period. Show failed runs and missed periods. Catch-up is bounded, observable and recoverable. Do not silently execute recurring generation as a side effect of opening the app.

## Acceptance criteria

- Report filters are consistent and shareable.
- Exported totals match screen and source records.
- Audit loading is not coupled to report filter changes.
- GST/TDS have separate records, calculations and details.
- No statutory filing/accreditation claim is implied.
- Sensitive bank data remains protected.
- Quote conversion is traceable.
- Recurring runs are observable, idempotent and safe by default.
