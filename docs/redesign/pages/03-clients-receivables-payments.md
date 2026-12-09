# Page Specifications 03 — Clients, Receivables and Payments

**Routes:** `/clients`, `/clients/new`, `/clients/:clientId`, `/clients/:clientId/statement`, `/receivables`, `/receivables/payments`, `/receivables/payments/new`, `/receivables/payments/:paymentId`

## Clients directory

The directory is the client's index, not a combined client-and-service catalog. Recommended columns: client name/type, primary contact, GST treatment/GSTIN indicator, total outstanding, last invoice date, last payment date, active/archived status and actions.

Primary action is Add Client. Search covers name, email, phone, GSTIN and supported reference fields. Archived clients remain available for historical records but are excluded from new-invoice defaults.

## Client create/edit

Use sections:

- Identity: display/legal name, type and optional tax identifiers.
- Contact: email, phone and billing contact.
- Billing address and place-of-supply context.
- GST treatment and optional defaults.
- Notes/internal metadata only where a persisted, permission-safe model exists.

Validate GSTIN/PAN format without implying government verification unless a real verification service exists. Field errors identify the field and preserve the rest of the form.

## Client detail

Answer: who is this client, what have we invoiced, what have they paid and what remains outstanding?

Header: client name/status, contact shortcuts where supported, New Invoice, Record Payment, Edit and Archive according to role.

Summary: invoiced total, collected total, current outstanding and overdue balance for the selected period/as-of basis.

Sections: Overview, Invoices, Payments, Statement and tax/certificate references where supported. Avoid vague customer-health scores. Use factual indicators such as “2 invoices overdue” only when underlying rules are explicit.

## Client statement

A statement is a financial document, not a filtered invoice list. It includes opening balance, invoice debits, payment credits, reversals/corrections, closing balance and source references.

Define whether the period uses transaction date or invoice date. Reversals must not silently rewrite prior periods. A payment received before the period but allocated later must follow one documented rule consistently.

Provide PDF/CSV export where supported. Exported rows and totals match the screen. Distinguish payment received from invoice amount settled. Unapplied credit is not a supported balance model in v2.0.

## Receivables workspace

Receivables is the collection work queue. Support invoice-wise, client-wise, overdue, due-soon and useful paid/partial history views.

Header summaries: total outstanding, overdue amount, due-soon amount and number of overdue invoices.

Use a clear ageing basis. Invoice date and due date are different: filters must say which one they use. “Overdue by” derives from due date and the documented business timezone/date rule.

Invoice-wise columns: invoice, client, issue date, due date, days overdue, total, received, balance, status and action. Client-wise rows aggregate invoices and open the underlying invoice list.

### Critical data dependency

Eligible open invoices for payment allocation must be fetched independently of current receivables filters. A user filtering the page to one invoice must still be able to allocate a payment across other eligible invoices for that client.

## Record payment

Payment entry is explicit about cash received and allocation.

Required fields: client, amount received, payment date, method, receiving bank/account if configured, transaction/reference number and optional note.

Show eligible open invoices for the selected client. Each row shows invoice number, due date, outstanding balance and amount to allocate. User can allocate across one or more invoices.

### Allocation invariants

- One business and one client per payment.
- Every invoice belongs to the same business and client.
- Received amount is positive.
- Each allocation is positive and does not exceed remaining invoice balance.
- Sum of allocations equals received amount exactly in integer paise.
- No unapplied remainder is accepted in v2.0.
- Payment and all allocations commit in one transaction or none do.
- Concurrent payments cannot over-allocate.
- Duplicate submission cannot create a second payment.
- Reversal is audited and recalculates affected invoices.

If payment cannot be fully allocated, explain which balances/allocations need correction. Never silently discard remainder or create hidden credit.

## Payment detail and history

Search/filter by date, client, method, bank and status. Payment detail shows amount/date/method/reference, client/business, allocated invoices and amounts, allocation reconciliation, reversal history and receipt PDF action.

The user must understand which invoices the payment settled. Reversed payments remain visible with reversal status.

## Failure behavior

- Failed submission preserves entered values.
- If server reports changed invoice balance, refresh eligible balances and ask user to review allocations.
- Same idempotency key with different payload returns conflict, not the earlier payment.
- If receivables loads but payment history fails, keep receivables visible and offer local retry.
- Do not show zero balances during initial loading.

## Acceptance criteria

- Clients and Services are separate destinations.
- Client detail totals reconcile to source records.
- Statements reconcile before and after reversals.
- Receivables distinguishes due-date ageing from invoice-date filtering.
- Payment options are independent of active list filters.
- Multi-invoice allocation is same-client, same-business and exact to paise.
- Payment and allocations are atomic.
- No unapplied remainder is accepted.
- Concurrency and duplicate requests cannot over-allocate.
