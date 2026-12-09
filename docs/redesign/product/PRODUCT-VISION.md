# Lekhyra v2.0 Product Vision

**Status:** Approved  
**Date:** 2026-12-08

## Product promise

Lekhyra is a local-first workspace for Indian freelancers, consultants and
small businesses to create invoices, track collections, reconcile GST/TDS
records, and recover their financial workspace without surrendering their data
to a hosted service.

The redesigned product must feel calm and approachable while retaining exact
financial behavior, tenant isolation, security controls and recoverability.

## Audience

### Primary audience

- Freelancers
- Independent consultants
- Small professional-service practices

Typical needs:

- Create an accurate invoice quickly
- Reuse clients and services
- Know what is unpaid and overdue
- Record full or partial payments
- Review GST/TDS records and Form 16A status
- Keep a recoverable local backup

### Secondary audience

- Independent businesses with a small number of business entities or operators
- Accountants and viewers granted access to selected businesses

## Product positioning

Approved positioning:

> Lekhyra is a local-first Indian invoicing and receivables workspace for
> freelancers and small businesses, with GST/TDS calculation support, secure
> records, PDF documents and recoverable local backups.

Required qualifications:

- Lekhyra is not a GSTN, CBIC, CBDT, TRACES or ICAI-accredited service.
- Tax calculations and reports are for internal bookkeeping and reconciliation.
- Lekhyra does not submit statutory returns or imply government filing.
- A qualified Chartered Accountant or tax professional should review statutory
  reliance.

## Primary jobs to be done

1. **Create a first invoice without unnecessary setup.**
2. **See receivables that need action.**
3. **Record and reconcile collections safely.**
4. **Reuse clients, bank accounts and services.**
5. **Review GST and TDS without confusing them.**
6. **Switch businesses without data leakage.**
7. **Back up and recover the workspace with confidence.**
8. **Understand permission failures and correct input errors.**

## v2.0 outcomes

- Every major destination has a stable route and survives refresh.
- The dashboard prioritizes outstanding receivables and action.
- Invoices, clients, services, payments and receivables are focused workflows.
- GST and TDS are grouped for navigation but remain separate domain systems.
- Existing invoice, payment, PDF, audit and security behavior is preserved.
- A user can understand whether their workspace is backed up and recoverable.
- All pages use the approved Soft Sage, Soft Sky and Soft Peach light-only
  design system.

## In scope

- Application shell and route architecture
- Dashboard
- First-run and login refinement
- Invoice list, builder, detail and lifecycle
- Client directory, detail and statement
- Payments and receivables
- GST, TDS, banking and reports
- Businesses, services/items and user/access settings
- Backup and recovery
- Quotes and recurring schedules at least at parity with current functionality
- Light-only pastel visual system

## Explicitly out of scope for v2.0

Unless separately approved:

- Hosted/cloud accounting
- Government filing or e-invoice submission
- Unapplied credit balances
- Automated tax filing
- Mobile-first operation as a separate product
- Public marketing website within the desktop repository
- Replacement of the authoritative integer-paise tax engine
- Destructive database rewrite
- Statutory certification, accreditation or legal/tax advice claims

## Product principles

1. **Local-first:** user data remains on the workstation unless the user chooses
   a backup location.
2. **Exact money:** all financial source values remain integer paise; totals
   reconcile server-side.
3. **Actionable, not merely decorative:** dashboard visuals must lead to a
   real filtered page or operation.
4. **Progressive disclosure:** advanced tax and override controls appear when
   relevant.
5. **One authoritative workflow:** the same lifecycle rules apply from every
   entry point.
6. **Recovery before convenience:** backup and restore consequences are explicit.
7. **Permission parity:** hidden UI actions are still enforced server-side.

## Proposed success measures

| Measure                                                  | Target for acceptance testing  |
| -------------------------------------------------------- | ------------------------------ |
| Time from clean install to first saved draft             | <= 8 minutes                   |
| Time to find overdue receivables                         | <= 15 seconds                  |
| Invoice/payment totals reconcile                         | 100%                           |
| Unauthorized route access rejected                       | 100%                           |
| Critical routes survive refresh                          | 100%                           |
| Existing v1.0.2 backup restore                           | Pass with exact reconciliation |
| Critical task keyboard usability                         | Pass                           |
| Dashboard API avoids browser aggregation of all invoices | Pass                           |

The time targets are test hypotheses and should be calibrated during moderated
or task-based QA.

## Phase 1 approval requested

- Audience and positioning
- v2.0 scope and explicit exclusions
- Core jobs and success measures

## Approved scope decisions

- **Audience:** freelancers and consultants are primary; independent/small
  businesses are secondary.
- **Navigation:** Workspace, Finance, Manage and Support groupings are approved.
- **Payments:** v2.0 must support one payment allocated across multiple
  invoices. This is an additive domain requirement; schema and migration
  design are deferred to Phase 12.
- Multi-invoice allocation must preserve exact paise arithmetic, transaction
  safety, reversals/corrections and audit history.
- Unapplied credit balances remain out of scope unless separately approved.
