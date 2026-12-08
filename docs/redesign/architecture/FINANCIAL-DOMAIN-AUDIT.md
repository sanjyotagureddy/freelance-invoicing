# Financial Domain Audit

**Status:** Phase 0 complete  
**Baseline:** v1.0.2 / schema v14

## Authoritative paths

| Concern                       | Authoritative implementation               |
| ----------------------------- | ------------------------------------------ |
| Invoice calculation           | `server/engine/calculator.ts`              |
| Integer money and rounding    | `server/engine/money.ts`                   |
| Invoice lifecycle             | `server/services/invoiceService.ts`        |
| Party and invoice persistence | `server/repositories/invoiceRepository.ts` |
| Invoice API validation        | `server/routes/invoiceRoutes.ts`           |
| GST/TDS configuration         | `server/routes/taxRoutes.ts`               |
| PDF                           | `server/services/invoicePdf.ts`            |
| Signature verification        | `server/services/signatureService.ts`      |

The browser previews calculations, but the server remains authoritative for
creation, updates, issue transitions and payments.

## Money and calculation model

All persisted financial values use integer paise. GST is calculated using basis
points, with deterministic half-up split behavior for odd values. Rounding modes
are `NONE`, `NEAREST_RUPEE`, `UP_RUPEE` and `DOWN_RUPEE`.

The calculation sequence is:

1. Resolve effective GST and TDS configuration for the invoice date.
2. Resolve client, place of supply and automatic supply type.
3. Calculate each invoice line from quantity, unit price and line discount.
4. Allocate invoice-level discount.
5. Calculate taxable value and GST.
6. Split CGST/SGST or assign IGST.
7. Apply invoice rounding.
8. Determine TDS basis, rule, cumulative threshold and deduction.
9. Calculate gross, net payable and remaining balance.

Manual supply-type overrides require an authorized approver and reason, and
the resulting override is audited.

## Invoice creation and issue

`createInvoice`:

1. Verifies the business and invoice parties.
2. Calculates values with the server engine.
3. Starts an immediate transaction.
4. Allocates a unique invoice number.
5. Inserts the invoice header.
6. Inserts items and GST/TDS detail records.
7. Writes applicable tax/TDS override audit entries.
8. Optionally signs the issued invoice.
9. Commits.

Drafts receive temporary `DRAFT-*` numbers. Issuing a draft allocates the
permanent number and advances the business sequence. Manual numbers and
generated numbers must satisfy the configured character and uniqueness rules.

Issued invoice modifications capture revision snapshots before replacement and
invalidate an existing digital signature. A revision cannot reduce net payable
below cash already received.

## Status and lifecycle rules

Supported invoice statuses are:

- `DRAFT`
- `ISSUED`
- `PARTIALLY_PAID`
- `PAID`
- `CANCELLED`

Only issued/non-draft invoices can receive payments. Cancelled invoices cannot
receive or reverse payments. Credit and debit notes may reference only an
existing eligible issued original invoice.

## Payment and allocation model

The baseline `payments` table links exactly one payment to one invoice and one
business/client context. It supports:

- Multiple partial payments per invoice
- Positive payment validation
- Payment date, method, bank account, reference and notes
- Overpayment rejection
- Transactional invoice balance and status updates
- Reversal actor, timestamp and reason
- Payment receipt PDFs
- Audit history

One payment cannot cover multiple invoices, and unapplied credits are not
represented. These are product gaps to decide in Phase 1—not evidence that the
schema is currently inconsistent.

`recordInvoicePayment` executes in an immediate transaction:

1. Sum current non-reversed payments.
2. Validate the remaining balance.
3. Insert the payment.
4. Recalculate actual cash and remaining balance.
5. Update invoice status.
6. Write an audit record.
7. Commit.

`reverseInvoicePayment` uses the same transactional pattern and marks the
original payment reversed instead of deleting it.

## GST records

Each invoice persists:

- Business and place-of-supply state
- Automatic and resulting supply type
- Override authorization metadata
- CGST, SGST and IGST
- Tax-rate breakdown
- Reverse-charge and LUT metadata

The authoritative GST configuration and rates are scoped by business and
effective-date ranges.

## TDS records

TDS configuration and rules are business/date-scoped. Invoice TDS details
capture rule, section, rate, threshold, base, amount, override reason and
financial year. A separate TDS transaction supports Form 16A reconciliation;
certificates link to TDS records and clients.

TDS credit receivable remains distinct from actual cash received and outstanding
invoice balance.

## Audit coverage

Audit records cover major financial operations including:

- Invoice create and issue
- GST/TDS override
- Revision
- Payment and reversal
- Invoice cancellation
- Business and access changes
- Backup and recovery operations

Audit rows are append-only through database triggers.

## Concurrency and idempotency

Financial writes use `BEGIN IMMEDIATE`, serializing competing SQLite writers.
The main protections are:

- Transactional invoice-number allocation
- Unique business/invoice-number constraint
- Unique payment/reversal state transition checks
- Remaining-balance validation inside the payment transaction

There is no client idempotency-token field. UI actions disable duplicate
submissions, but explicit API idempotency should be evaluated for payment and
issue operations during Phase 8.

## Recovery and reconciliation evidence

A populated synthetic backup restored successfully from a supported hot SQLite
snapshot:

- 3 businesses
- 4 clients
- 2 invoices
- 2 invoice items
- 1 payment
- 3 bank accounts
- 2 TDS transactions
- 1 TDS certificate

Before and after restore:

- Gross: 17,700,000 paise
- Cash: 10,800,000 paise
- Remaining: 5,800,000 paise
- TDS: 1,100,000 paise

Entity counts and all four financial totals matched exactly. Encrypted bank
account data remained readable, and sessions were invalidated.

## Financial redesign constraints

1. Keep server calculation authority.
2. Keep all persisted amounts in integer paise.
3. Never infer paid status solely from UI state.
4. Preserve revision history and audit records.
5. Preserve invoice-number uniqueness and monotonic allocation.
6. Keep payment/reversal updates transactionally coupled to invoice balances.
7. Reconcile dashboard, receivables, statements and reports against source
   invoice/payment records.
8. Add multi-invoice allocation or unapplied payment support only through an
   explicit additive schema decision.
