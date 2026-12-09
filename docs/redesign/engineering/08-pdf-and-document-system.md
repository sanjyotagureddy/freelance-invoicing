# PDF and Document System Specification

## Purpose

Lekhyra documents must look professional, print cleanly and preserve exact financial meaning. The document system shares a visual language without forcing every document into one layout.

The document layer is separate from invoice data entry. Invoice creation is form-first and summary-window based. PDF preview is optional from summary/review; generation is on demand.

## Template family

### A. Branded tax invoice

Customer-facing invoice with:

- Brand mark and business identity in restrained header.
- Document title and invoice metadata.
- Supplier and bill-to details.
- Readable line-item table with repeated header on additional pages.
- Tax summary with CGST/SGST or IGST.
- TDS separately where applicable.
- Prominent final payable amount.
- Bank/payment instructions and terms.
- Signature/seal only when configured and supported.
- Page number and document identity on every page.

### B. Printer-friendly invoice

Low-ink print version:

- White background and minimal colored fills.
- Thin rules and restrained logo.
- Same hierarchy and totals as branded invoice.
- No removal of required information to save ink.
- Strong table contrast and sufficient whitespace.
- No large dark backgrounds or full-page colored blocks.

This is an alternate rendering of the same authoritative invoice data, not a different invoice model.

### C. Quote / estimate

Clearly titled QUOTATION / ESTIMATE, with quote number, issue/validity dates, parties, scope/line items, assumptions, terms, appropriately labeled tax assumptions/totals and acceptance area only if supported. Show conversion reference when converted.

### D. Payment receipt

Show receipt number/date, business/client, amount received, method/reference, allocated invoice numbers and amount per invoice, total allocation equal to received amount, and reversal/correction reference where applicable. Do not imply settlement of invoices not included in allocation.

## Shared rendering primitives

Create reusable primitives for page size/margins, brand/header, party blocks, document metadata, line table/repeated header, tax/TDS summary, amount-in-words if supported, total/amount-due block, bank details, notes/terms, signature/seal, footer/page number/document ID and multi-page row splitting.

Templates compose these primitives. Do not duplicate money formatting, tax breakdown or pagination logic.

## Data preparation and rendering

1. Load authorized business/document.
2. Resolve immutable invoice/payment/quote snapshot values.
3. Run or load authoritative calculations.
4. Validate totals reconcile.
5. Pass typed presentation-ready document model to renderer.
6. Render selected template.
7. Return a clear result or actionable failure.

Renderer must not calculate financial values differently from the domain.

## Template selection and preview

Provide a template gallery in document/business settings or a dedicated template area. Show representative sample and print behavior.

The invoice builder must not show a live PDF canvas. In summary, user can select Preview PDF to render separately. This does not alter the invoice.

Changing template after issue must not silently replace a historical issued artifact unless a versioned document operation is supported.

## Print and pagination

- Consistent margins and readable minimum type.
- Repeat table headers across pages.
- Keep totals with preceding table where possible.
- Do not split a single line item across pages.
- Prevent footer overlap.
- Support long names, addresses, descriptions and notes.
- Page numbering for multi-page documents.
- Preserve Indian currency grouping and precision.
- Printer-friendly output remains legible in grayscale.

## Automated verification

For each template verify:

- Valid, parseable PDF.
- Expected title, IDs and party names.
- Subtotal, GST, TDS and payable totals match source.
- Receipt allocations sum exactly to received amount.
- Multi-page docs contain every line item.
- Page count within fixture expectation.
- Long descriptions do not disappear/overlap.
- Required text is not clipped or outside page bounds.

Fixtures: one-line, many-line, long description, long name, tax-inclusive, tax-exclusive, TDS, multi-page and reversal/receipt.

## Acceptance criteria

- Four templates: branded invoice, printer-friendly invoice, quote/estimate and payment receipt.
- Shared primitives and exact source values.
- Printer-friendly invoice is low-ink without sacrificing clarity.
- Preview is optional from summary/review or detail.
- PDF is not generated continuously during typing.
- Tests verify content and totals, not merely file existence.
