# Lekhyra v2.0 User Journeys

**Status:** Approved  
**Date:** 2026-12-08

Each journey includes the target behavior, important failure state and evidence
required before the journey is complete.

## 1. First install to first invoice

1. Open new workspace.
2. Choose **Start New Workspace** or **Restore Backup**.
3. Create the administrator account.
4. Choose a backup/recovery location and acknowledge key-recovery guidance.
5. Create a business profile with only fields required for the current use.
6. Non-GST users select **Not GST Registered** and skip irrelevant GST fields.
7. Optionally create a client and service, or defer either.
8. Open invoice creation with the setup completed so far.
9. Save a draft.

**Failure/exit behavior**

- Validation preserves entered data.
- Interrupted setup resumes safely.
- Restart never creates duplicate users/businesses.
- Restored workspaces bypass first-run creation.

## 2. Existing user login to overview

1. Enter username/password or passkey.
2. Apply forced-password-change gate if required.
3. Load or restore the workspace session.
4. Select/restore the active business.
5. Open `/overview`.
6. Load actionable receivable metrics and Needs Attention independently.

**Failure behavior**

- Backend unavailable: retry without losing login context.
- Unauthorized session: return to login.
- Partial resource failure: overview remains usable where data is available
  and reports the failed section.

## 3. Create client to issued invoice

1. Create client from `/clients/new` or inline from invoice Step 1.
2. Enter identity, address, GST treatment and optional defaults.
3. Validate PAN/GSTIN and preserve the form on error.
4. Start a new invoice.
5. Select client, business context, dates and reference.
6. Select reusable services/items.
7. Review authoritative GST/TDS calculation and warnings.
8. Save Draft or choose Issue Invoice.
9. Confirm the irreversible status transition.
10. Open invoice detail and PDF.

**Failure behavior**

- A failed save does not show success or issue status.
- Duplicate issue submission cannot allocate the same number twice.
- Inline client creation refreshes the invoice selector once.

## 4. Draft to issued invoice

1. Open draft detail.
2. Continue editing.
3. Revalidate parties, rates and effective dates.
4. Preview authoritative totals and PDF.
5. Select Issue Invoice.
6. Confirm number allocation and signature option.
7. Display the issued invoice and immutable action set.

**Failure behavior**

- A draft remains editable if issue fails.
- Issued status and audit history appear only after commit.

## 5. Invoice to partial payment to paid

1. Open receivables or invoice detail.
2. Select Record Payment.
3. Review remaining balance.
4. Enter date, amount, method, bank, reference and notes.
5. Submit once.
6. Confirm partial-payment status and refreshed balance.
7. Record later payment(s).
8. When balance reaches zero, show Paid and update dashboard/receivables.

**Validation**

- Positive amount.
- Amount cannot exceed remaining balance.
- Payment cannot target drafts or cancelled invoices.
- Concurrent requests cannot over-allocate.

## 5A. One payment allocated across invoices

1. Open Payments & Receivables.
2. Select Record Payment.
3. Select the client and receiving bank/method.
4. Choose one or more unpaid invoices.
5. Allocate all or part of the received amount to each invoice.
6. Validate that allocations equal the received amount and do not exceed any
   invoice's remaining balance.
7. Submit the payment and all allocations in one transaction.
8. Show the resulting payment detail and updated invoice balances.
9. Reverse or correct allocations through an audited workflow.

**Required invariants**

- Exact paise allocation with no rounding drift.
- No partial commit: payment and allocations succeed or fail together.
- Tenant and client ownership are validated.
- Payment total equals the sum of active allocations.
- Reversal recalculates every affected invoice balance.
- The UI identifies which invoices a payment settled.

## 6. Overdue invoice follow-up

1. Open Overview or Receivables.
2. Filter to Overdue.
3. Sort by age or amount.
4. Open the invoice or client statement.
5. Review payment history and client contact details.
6. Record follow-up information only if approved as a persisted feature.
7. Record payment when received.

Needs Attention items must point to one of these actionable states.

## 7. Client statement

1. Open client detail.
2. Select Statement.
3. Choose period/business context.
4. Review invoices, payments, reversals and ending balance.
5. Export PDF/CSV using the approved report format.

**Reconciliation**

Statement totals must equal underlying invoice and payment records. Cancelled
and reversed records remain explainable rather than silently disappearing.

## 8. GST review

1. Open Finance → Tax & Compliance.
2. Select GST.
3. Choose business and period.
4. Review configuration/effective rates.
5. Review taxable value, CGST, SGST and IGST.
6. Open source invoices for discrepancies.
7. Export period report.

The UI must state calculation basis and not imply filing.

## 9. TDS review

1. Open Finance → Tax & Compliance.
2. Select TDS.
3. Review pending credit/certificate status.
4. Open invoice deduction detail.
5. Create/associate a certificate.
6. Update reconciliation status with supporting reference.
7. Export the period ledger.

GST and TDS may share navigation grouping, not domain calculations.

## 10. Backup

1. Open Backup & Recovery.
2. Verify backup directory, last successful backup and integrity state.
3. Create backup.
4. Receive a truthful saved/failed result.
5. Verify encryption key/recovery dependency availability.
6. Open or copy the backup destination.

## 11. Restore

1. Open Restore.
2. Select a backup.
3. Verify integrity, schema, required tables and decryption readiness.
4. Show entity summary and consequences.
5. Require explicit confirmation of data replacement.
6. Create pre-restore safety snapshot.
7. Restore, migrate and invalidate sessions.
8. Return to login or verified restored workspace.

**Safety**

- Newer/incompatible schema is rejected.
- Failed swap restores the rollback copy.
- No cleanup of the source backup is bundled with restore.

## 12. Multi-business switch

1. Select another business from the shell.
2. Invalidate page-owned cached detail and lists.
3. Reload route data for the selected business.
4. Preserve route where supported; otherwise return to overview.
5. Confirm business name in page context.

The user must never see the previous business's data under the new selector.

## 13. Permission denied

1. A viewer or unassigned user navigates to a protected URL/action.
2. Server returns 401/403.
3. UI shows access denied without leaking record existence.
4. Offer Back, Overview or Sign Out.
5. Remain authenticated when the session is otherwise valid.

## 14. Validation error

1. Submit invalid financial or identity data.
2. Preserve all current form state.
3. Focus or announce the error summary.
4. Associate server field errors with inputs.
5. Correct and resubmit safely.

No validation failure may create, issue, pay or restore partially.

## Phase 1 approval requested

- Critical journey order
- Mandatory versus deferrable onboarding steps
- The approved v2.0 model allows one payment across multiple invoices.
- Receivables follow-up notes as included or deferred

Receivables follow-up notes remain proposed until Phase 8 product approval.
