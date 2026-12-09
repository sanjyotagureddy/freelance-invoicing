# Lekhyra v2.0 — Product & Experience Redesign

**Status:** Implementation specification  
**Last updated:** 2026-12-09  
**Target branch:** `feature/redesign`

> This package is the implementation source of truth for the v2.0 redesign. It turns the product review into page-level behavior, visual rules, technical constraints and verifiable delivery work. Existing product and architecture documents remain useful background; where wording conflicts, this specification takes precedence until those documents are reconciled.

## The product we are building

Lekhyra is a local-first invoicing and receivables workspace for Indian freelancers, consultants and small businesses. It should help a user answer three questions quickly:

1. What money is owed to me?
2. What needs my attention today?
3. What is the next safe action I can take?

This is not a generic accounting dashboard full of decorative charts. The experience prioritizes accurate invoices, collections, client records, GST/TDS review and trustworthy backup/recovery.

## Approved decisions

- Local-first remains the product model. This redesign does not move user data to a hosted service.
- **Invoice creation retains the summary-window workflow. There is no live PDF preview beside the form.**
- The builder is a focused data-entry workflow. The summary/review window presents authoritative calculations. From there, the user may optionally open a PDF preview, save a draft or issue the invoice.
- PDF rendering is on demand after Preview PDF, Download PDF or Issue. It must not rerender on every keystroke.
- Draft save and invoice issue are separate actions.
- Payments support allocation across multiple invoices for the same client, with exact paise arithmetic and transactional consistency.
- Unapplied credit balances are out of v2.0. The received amount must be fully allocated in the same operation.
- GST and TDS share a navigation group only; their domain models, calculations and records remain separate.
- Overview is receivables-led. Every metric and attention item must lead to a useful destination.
- Existing tax calculations, audit history, authorization, encryption, backup and restore behavior must not be weakened.
- Responsive behavior is designed for desktop, tablet and mobile task completion. Mobile is not a shrunken desktop table.

## Specification map

| Document                                                   | Scope                                                       |
| ---------------------------------------------------------- | ----------------------------------------------------------- |
| `pages/01-shell-and-overview.md`                           | Application frame, navigation, global create, overview      |
| `pages/02-invoice-workflow.md`                             | Invoice list, builder, summary window, detail and lifecycle |
| `pages/03-clients-receivables-payments.md`                 | Clients, statements, receivables and payment allocation     |
| `pages/04-finance-reports-tax-banking.md`                  | Reports, GST, TDS, banking, quotes and recurring            |
| `pages/05-management-and-support.md`                       | Businesses, services, settings, backup and recovery         |
| `design/06-visual-responsive-accessibility.md`             | Visual language, ergonomics, breakpoints and accessibility  |
| `engineering/07-architecture-data-performance-security.md` | Routing, API, database, performance, tenancy and security   |
| `engineering/08-pdf-and-document-system.md`                | Invoice, printer-friendly, quote and receipt templates      |
| `quality/09-quality-and-release-gates.md`                  | Test strategy, acceptance gates and release readiness       |
| `TODO.md`                                                  | Granular implementation tracker                             |

## How to use this specification

1. Read the relevant page specification before changing that page.
2. Check prerequisites in `TODO.md`.
3. Implement behavior and loading, empty, error, permission and responsive states together.
4. Add or update tests in the same change.
5. Mark work complete only after implementation and verification.
6. Record scope changes in the decision log before implementation diverges.

## Definition of done

An item is complete only when behavior matches the specification; keyboard and responsive behavior work; loading, empty, validation, permission and failure states are handled; server authorization enforces the same rules as the UI; financial values reconcile; automated tests cover important rules; visual verification is performed at documented viewport sizes; and no backup, restore, audit, tax or PDF regression is introduced.

## Decision log

| Date       | Decision                                                                       | Reason                                                                             |
| ---------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| 2026-12-09 | Keep invoice creation summary-window based; no live PDF preview in the builder | Faster, calmer data entry; avoids duplicating the form as a live document renderer |
| 2026-12-09 | PDF preview is optional from summary/review                                    | Users can inspect the final artifact without forcing preview into every session    |
| 2026-12-09 | PDF render is on demand, not keystroke-driven                                  | Avoid unnecessary work, flicker and stale document states                          |
| 2026-12-09 | Payment allocations must fully allocate received amount                        | Keep ledger model explicit; unapplied credit remains out of scope                  |
