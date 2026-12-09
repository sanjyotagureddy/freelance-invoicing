import type { DatabaseSync } from 'node:sqlite';
import { seedBusinessDefaults, withTransaction } from './database.js';
import { calculateInvoiceFinancials } from '../engine/calculator.js';
import { encryptSensitiveText, getAccountLast4 } from '../utils/crypto.js';

export function seedDemoDataIfEmpty(db: DatabaseSync): void {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM businesses').get() as { cnt: number };
  if (existing.cnt > 0) return;

  withTransaction(db, () => {
    // Primary Business (synthetic placeholder data)
    const sandeepBizId = Number(
      db
        .prepare(
          `INSERT INTO businesses (name, legal_name, state_code, state_name, address, invoice_prefix, is_default, is_active)
           VALUES (?, ?, ?, ?, ?, 'SFS', 1, 1)`
        )
        .run(
          'Sample Freelancer Studio',
          'Sample Freelancer Studio',
          '27',
          'Maharashtra',
          '123 Sample Business Park, Mumbai, Maharashtra'
        ).lastInsertRowid
    );

    seedBusinessDefaults(db, sandeepBizId, {
      gstEnabled: true,
      gstin: null,
      registrationType: 'REGULAR',
      effectiveFrom: '2025-04-01',
      financialYear: '2026-27',
    });

    const sandeepRate18 = db
      .prepare('SELECT id FROM gst_rates WHERE business_id = ? AND rate_bps = 1800 LIMIT 1')
      .get(sandeepBizId) as { id: number };
    const sandeepRule194J = db
      .prepare(
        "SELECT id FROM tds_rules WHERE business_id = ? AND section = '194J' AND rate_bps = 1000 LIMIT 1"
      )
      .get(sandeepBizId) as { id: number };

    db.prepare(
      `INSERT INTO clients (
        business_id, name, billing_address, state_code, state_name,
        pan, gstin, gst_treatment, default_gst_rate_id, default_tds_rule_id
      ) VALUES (?, ?, ?, '27', 'Maharashtra', ?, ?, 'REGISTERED', ?, ?)`
    ).run(
      sandeepBizId,
      'Example Client Pvt Ltd',
      '100 Example Plaza, Sample Industrial Estate, Thane - 400000',
      'AAAAA0000A',
      '27AAAAA0000A1Z5',
      sandeepRate18.id,
      sandeepRule194J.id
    );

    // Demo Business 2: Regular GST-registered Consulting Firm in Maharashtra (27)
    const biz1Id = Number(
      db
        .prepare(
          `INSERT INTO businesses (name, legal_name, state_code, state_name, address, pan, email, phone, invoice_prefix, next_invoice_seq, is_default, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'DTC', 3, 0, 1)`
        )
        .run(
          'Demo Tech Consulting',
          'Demo Tech Consulting LLP',
          '27',
          'Maharashtra',
          '100 Example Avenue, Mumbai, Maharashtra 400001',
          'AAAAD0001D',
          'billing@example.invalid',
          '+91 00000 00001'
        ).lastInsertRowid
    );

    seedBusinessDefaults(db, biz1Id, {
      gstEnabled: true,
      gstin: '27AAAAD0001D1Z5',
      registrationType: 'REGULAR',
      tanNumber: 'EXMP00001A',
      effectiveFrom: '2025-04-01',
      financialYear: '2026-27',
    });

    // Business 3: Non-GST / Unregistered Design Studio in Karnataka (29)
    const biz2Id = Number(
      db
        .prepare(
          `INSERT INTO businesses (name, legal_name, state_code, state_name, address, pan, email, phone, invoice_prefix, is_default, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'EDS', 0, 1)`
        )
        .run(
          'Example Design Studio',
          'Example Design Studio',
          '29',
          'Karnataka',
          '200 Placeholder Lane, Bengaluru, Karnataka 560001',
          'AAAAE0002E',
          'hello@example.invalid',
          '+91 00000 00002'
        ).lastInsertRowid
    );

    seedBusinessDefaults(db, biz2Id, {
      gstEnabled: false,
      gstin: null,
      registrationType: 'UNREGISTERED',
      effectiveFrom: '2025-04-01',
      financialYear: '2026-27',
    });

    // Bank accounts for Business 2 (obviously synthetic account numbers)
    const biz1Bank1 = Number(
      db
        .prepare(
          `INSERT INTO bank_accounts (
            business_id, account_holder, bank_name, account_number_encrypted, account_number_last4,
            ifsc, branch, account_type, upi_id, swift_bic, currency, payment_instructions,
            is_default, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'CURRENT', ?, ?, 'INR', ?, 1, 1)`
        )
        .run(
          biz1Id,
          'Demo Tech Consulting LLP',
          'Example National Bank',
          encryptSensitiveText('0000000000012345'),
          getAccountLast4('0000000000012345'),
          'EXMP0000001',
          'Example Main Branch, Mumbai',
          'demo@examplebank',
          'EXMPINBB',
          'Please quote invoice number in NEFT/IMPS remarks.'
        ).lastInsertRowid
    );

    const biz1Bank2 = Number(
      db
        .prepare(
          `INSERT INTO bank_accounts (
            business_id, account_holder, bank_name, account_number_encrypted, account_number_last4,
            ifsc, branch, account_type, upi_id, swift_bic, currency, payment_instructions,
            is_default, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'CURRENT', ?, NULL, 'INR', ?, 0, 1)`
        )
        .run(
          biz1Id,
          'Demo Tech Consulting LLP',
          'Sample Commercial Bank',
          encryptSensitiveText('0000000000067890'),
          getAccountLast4('0000000000067890'),
          'EXMP0000002',
          'Placeholder Branch, Mumbai',
          'demo.retainer@examplebank',
          'Preferred for enterprise retainer invoices.'
        ).lastInsertRowid
    );

    // Bank account for Business 3 (isolated)
    db.prepare(
      `INSERT INTO bank_accounts (
        business_id, account_holder, bank_name, account_number_encrypted, account_number_last4,
        ifsc, branch, account_type, upi_id, currency, payment_instructions, is_default, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SAVINGS', ?, 'INR', ?, 1, 1)`
    ).run(
      biz2Id,
      'Example Design Studio',
      'Sample Metro Bank',
      encryptSensitiveText('0000000000099999'),
      getAccountLast4('0000000000099999'),
      'EXMP0000003',
      'Example Branch, Bengaluru',
      'design@examplebank',
      'UPI or IMPS within 15 days.'
    );

    const biz1Rate18 = db
      .prepare('SELECT id FROM gst_rates WHERE business_id = ? AND rate_bps = 1800 LIMIT 1')
      .get(biz1Id) as { id: number };
    const biz1Rule194J = db
      .prepare(
        "SELECT id FROM tds_rules WHERE business_id = ? AND section = '194J' AND rate_bps = 1000 LIMIT 1"
      )
      .get(biz1Id) as { id: number };
    const biz1Rule194C = db
      .prepare(
        "SELECT id FROM tds_rules WHERE business_id = ? AND section = '194C' AND rate_bps = 200 LIMIT 1"
      )
      .get(biz1Id) as { id: number };

    // Clients for Business 2 (1 Intra-state MH, 1 Inter-state KA)
    const clientMhId = Number(
      db
        .prepare(
          `INSERT INTO clients (
            business_id, name, email, billing_address, state_code, state_name,
            pan, gstin, gst_treatment, default_gst_rate_id, default_tds_rule_id,
            preferred_bank_account_id
          ) VALUES (?, ?, ?, ?, '27', 'Maharashtra', ?, ?, 'REGISTERED', ?, ?, ?)`
        )
        .run(
          biz1Id,
          'Sample FinTech Pvt Ltd',
          'ap@example.invalid',
          '10 Example Complex, Mumbai, Maharashtra 400002',
          'AAAAS0003S',
          '27AAAAS0003S1Z5',
          biz1Rate18.id,
          biz1Rule194J.id,
          biz1Bank2
        ).lastInsertRowid
    );

    const clientKaId = Number(
      db
        .prepare(
          `INSERT INTO clients (
            business_id, name, email, billing_address, state_code, state_name,
            pan, gstin, gst_treatment, default_gst_rate_id, default_tds_rule_id,
            preferred_bank_account_id
          ) VALUES (?, ?, ?, ?, '29', 'Karnataka', ?, ?, 'REGISTERED', ?, ?, ?)`
        )
        .run(
          biz1Id,
          'Placeholder Cloud Systems Pvt Ltd',
          'finance@example.invalid',
          '20 Sample Tech Corridor, Bengaluru, Karnataka 560002',
          'AAAAP0004P',
          '29AAAAP0004P1Z5',
          biz1Rate18.id,
          biz1Rule194C.id,
          biz1Bank1
        ).lastInsertRowid
    );

    // Client for Business 3
    db.prepare(
      `INSERT INTO clients (
        business_id, name, email, billing_address, state_code, state_name,
        pan, gst_treatment
      ) VALUES (?, ?, ?, ?, '29', 'Karnataka', ?, 'UNREGISTERED')`
    ).run(
      biz2Id,
      'Sample Artisans Collective',
      'accounts@example.invalid',
      '30 Example Block, Bengaluru, Karnataka 560003',
      'AAAAA0005A'
    );

    // Services for Business 1
    const srv1Id = Number(
      db
        .prepare(
          `INSERT INTO services (
            business_id, name, description, sac_code, default_unit_price_paise, gst_rate_id, gst_taxability
          ) VALUES (?, ?, ?, '998314', ?, ?, 'TAXABLE')`
        )
        .run(
          biz1Id,
          'Architecture & Backend Engineering',
          'Full-stack consulting & cloud architecture advisory',
          10000000, // Rs 1,00,000
          biz1Rate18.id
        ).lastInsertRowid
    );

    // Sample Invoice 1 (Intra-State, Exclusive GST, 194J 10% TDS, Paid)
    const calc1 = calculateInvoiceFinancials(db, {
      businessId: biz1Id,
      clientId: clientMhId,
      invoiceDate: '2026-05-15',
      pricingMode: 'EXCLUSIVE',
      roundingMode: 'NEAREST_RUPEE',
      items: [
        {
          serviceId: srv1Id,
          description: 'May 2026 Platform Engineering Retainer',
          sacCode: '998314',
          quantityMilli: 1000,
          unitPricePaise: 10000000,
        },
      ],
    });

    const inv1Id = Number(
      db
        .prepare(
          `INSERT INTO invoices (
            business_id, client_id, bank_account_id, invoice_number, invoice_date, due_date,
            financial_year, place_of_supply_state_code, place_of_supply_state_name, status,
            pricing_mode, service_value_paise, discount_paise, taxable_value_paise, gst_amount_paise,
            rounding_mode, rounding_adjustment_paise, gross_invoice_amount_paise,
            tds_deduction_paise, net_payable_paise, actual_cash_received_paise,
            tds_credit_receivable_paise, remaining_balance_paise
          ) VALUES (?, ?, ?, 'INV-2026-27-0001', '2026-05-15', '2026-05-30', ?, ?, ?, 'PAID',
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
        )
        .run(
          biz1Id,
          clientMhId,
          biz1Bank2,
          calc1.financialYear,
          calc1.placeOfSupplyStateCode,
          calc1.placeOfSupplyStateName,
          calc1.pricingMode,
          calc1.serviceValuePaise,
          calc1.discountPaise,
          calc1.taxableValuePaise,
          calc1.gstAmountPaise,
          calc1.roundingMode,
          calc1.roundingAdjustmentPaise,
          calc1.grossInvoiceAmountPaise,
          calc1.tdsDeductionPaise,
          calc1.netPayablePaise,
          calc1.netPayablePaise,
          calc1.tdsCreditReceivablePaise
        ).lastInsertRowid
    );

    for (const item of calc1.items) {
      db.prepare(
        `INSERT INTO invoice_items (
          business_id, invoice_id, service_id, description, sac_code, quantity_milli,
          unit_price_paise, discount_paise, pricing_mode, gst_taxability, gst_rate_id,
          gst_rate_bps, service_value_paise, taxable_value_paise, cgst_paise, sgst_paise,
          igst_paise, total_gst_paise, line_total_paise
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        biz1Id,
        inv1Id,
        item.serviceId,
        item.description,
        item.sacCode,
        item.quantityMilli,
        item.unitPricePaise,
        0,
        item.pricingMode,
        item.gstTaxability,
        item.gstRateId,
        item.gstRateBps,
        item.serviceValuePaise,
        item.taxableValuePaise,
        item.cgstPaise,
        item.sgstPaise,
        item.igstPaise,
        item.totalGstPaise,
        item.lineTotalPaise
      );
    }

    db.prepare(
      `INSERT INTO invoice_tax_details (
        business_id, invoice_id, gst_enabled, gstin, registration_type, business_state_code,
        business_state_name, place_of_supply_state_code, place_of_supply_state_name,
        supply_type, auto_determined_supply_type, pricing_mode, taxable_amount_paise,
        cgst_paise, sgst_paise, igst_paise, total_gst_paise, rounding_adjustment_paise,
        gross_invoice_amount_paise, tax_breakdown_json
      ) VALUES (?, ?, 1, '27AAAAD0001D1Z5', 'REGULAR', '27', 'Maharashtra', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      biz1Id,
      inv1Id,
      calc1.placeOfSupplyStateCode,
      calc1.placeOfSupplyStateName,
      calc1.supplyType,
      calc1.autoDeterminedSupplyType,
      calc1.pricingMode,
      calc1.taxableValuePaise,
      calc1.cgstPaise,
      calc1.sgstPaise,
      calc1.igstPaise,
      calc1.gstAmountPaise,
      calc1.roundingAdjustmentPaise,
      calc1.grossInvoiceAmountPaise,
      JSON.stringify(calc1.rateBreakdown)
    );

    db.prepare(
      `INSERT INTO invoice_tds_details (
        business_id, invoice_id, tds_applicable, tds_rule_id, tds_name, tds_section,
        deduction_mode, rate_bps, threshold_paise, threshold_exceeded, deduction_base_paise,
        tds_amount_paise, net_payable_paise, financial_year
      ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
    ).run(
      biz1Id,
      inv1Id,
      calc1.tds.tdsRuleId,
      calc1.tds.tdsName,
      calc1.tds.tdsSection,
      calc1.tds.deductionMode,
      calc1.tds.rateBps,
      calc1.tds.thresholdPaise,
      calc1.tds.deductionBasePaise,
      calc1.tds.tdsAmountPaise,
      calc1.netPayablePaise,
      calc1.financialYear
    );

    const cert1Id = Number(
      db
        .prepare(
          `INSERT INTO tds_certificates (
            business_id, client_id, certificate_number, financial_year, quarter,
            issue_date, received_date, total_tds_amount_paise, tan_of_deductor,
            pan_of_deductee, verification_status
          ) VALUES (?, ?, 'F16A-Q1-2026-0001', ?, 'Q1', '2026-08-10', '2026-08-12', ?, 'EXMP00001B', 'AAAAD0001D', 'VERIFIED')`
        )
        .run(biz1Id, clientMhId, calc1.financialYear, calc1.tds.tdsAmountPaise).lastInsertRowid
    );

    db.prepare(
      `INSERT INTO tds_transactions (
        business_id, client_id, invoice_id, tds_rule_id, tds_section, tds_rate_bps,
        deduction_base_paise, deducted_amount_paise, deduction_date, financial_year,
        client_pan, form_16a_received, certificate_id, certificate_reference, reconciliation_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '2026-05-15', ?, 'AAAAS0003S', 1, ?, 'F16A-Q1-2026-0001', 'RECONCILED')`
    ).run(
      biz1Id,
      clientMhId,
      inv1Id,
      calc1.tds.tdsRuleId,
      calc1.tds.tdsSection,
      calc1.tds.rateBps,
      calc1.tds.deductionBasePaise,
      calc1.tds.tdsAmountPaise,
      calc1.financialYear,
      cert1Id
    );

    const pay1Id = Number(
      db
        .prepare(
          `INSERT INTO payments (
            business_id, invoice_id, client_id, bank_account_id, payment_date, amount_paise,
            payment_mode, reference_number, notes
          ) VALUES (?, ?, ?, ?, '2026-05-25', ?, 'NEFT', 'UTR-EXAMPLE-0001', 'Settled net of 10% 194J TDS')`
        )
        .run(biz1Id, inv1Id, clientMhId, biz1Bank2, calc1.netPayablePaise).lastInsertRowid
    );
    db.prepare(
      `INSERT INTO payment_allocations (business_id, payment_id, invoice_id, allocated_paise)
       VALUES (?, ?, ?, ?)`
    ).run(biz1Id, pay1Id, inv1Id, calc1.netPayablePaise);

    // Sample Invoice 2 (Inter-State KA, Pending Form 16A, Partially Paid)
    const calc2 = calculateInvoiceFinancials(db, {
      businessId: biz1Id,
      clientId: clientKaId,
      invoiceDate: '2026-06-10',
      pricingMode: 'EXCLUSIVE',
      roundingMode: 'NEAREST_RUPEE',
      items: [
        {
          serviceId: srv1Id,
          description: 'Cloud Migration Milestone 1',
          sacCode: '998314',
          quantityMilli: 1000,
          unitPricePaise: 5000000, // Rs 50,000
        },
      ],
    });

    const inv2Id = Number(
      db
        .prepare(
          `INSERT INTO invoices (
            business_id, client_id, bank_account_id, invoice_number, invoice_date, due_date,
            financial_year, place_of_supply_state_code, place_of_supply_state_name, status,
            pricing_mode, service_value_paise, discount_paise, taxable_value_paise, gst_amount_paise,
            rounding_mode, rounding_adjustment_paise, gross_invoice_amount_paise,
            tds_deduction_paise, net_payable_paise, actual_cash_received_paise,
            tds_credit_receivable_paise, remaining_balance_paise
          ) VALUES (?, ?, ?, 'INV-2026-27-0002', '2026-06-10', '2026-06-25', ?, ?, ?, 'ISSUED',
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
        )
        .run(
          biz1Id,
          clientKaId,
          biz1Bank1,
          calc2.financialYear,
          calc2.placeOfSupplyStateCode,
          calc2.placeOfSupplyStateName,
          calc2.pricingMode,
          calc2.serviceValuePaise,
          calc2.discountPaise,
          calc2.taxableValuePaise,
          calc2.gstAmountPaise,
          calc2.roundingMode,
          calc2.roundingAdjustmentPaise,
          calc2.grossInvoiceAmountPaise,
          calc2.tdsDeductionPaise,
          calc2.netPayablePaise,
          calc2.tdsCreditReceivablePaise,
          calc2.netPayablePaise
        ).lastInsertRowid
    );

    for (const item of calc2.items) {
      db.prepare(
        `INSERT INTO invoice_items (
          business_id, invoice_id, service_id, description, sac_code, quantity_milli,
          unit_price_paise, discount_paise, pricing_mode, gst_taxability, gst_rate_id,
          gst_rate_bps, service_value_paise, taxable_value_paise, cgst_paise, sgst_paise,
          igst_paise, total_gst_paise, line_total_paise
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        biz1Id,
        inv2Id,
        item.serviceId,
        item.description,
        item.sacCode,
        item.quantityMilli,
        item.unitPricePaise,
        0,
        item.pricingMode,
        item.gstTaxability,
        item.gstRateId,
        item.gstRateBps,
        item.serviceValuePaise,
        item.taxableValuePaise,
        item.cgstPaise,
        item.sgstPaise,
        item.igstPaise,
        item.totalGstPaise,
        item.lineTotalPaise
      );
    }

    db.prepare(
      `INSERT INTO invoice_tax_details (
        business_id, invoice_id, gst_enabled, gstin, registration_type, business_state_code,
        business_state_name, place_of_supply_state_code, place_of_supply_state_name,
        supply_type, auto_determined_supply_type, pricing_mode, taxable_amount_paise,
        cgst_paise, sgst_paise, igst_paise, total_gst_paise, rounding_adjustment_paise,
        gross_invoice_amount_paise, tax_breakdown_json
      ) VALUES (?, ?, 1, '27AAAAD0001D1Z5', 'REGULAR', '27', 'Maharashtra', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      biz1Id,
      inv2Id,
      calc2.placeOfSupplyStateCode,
      calc2.placeOfSupplyStateName,
      calc2.supplyType,
      calc2.autoDeterminedSupplyType,
      calc2.pricingMode,
      calc2.taxableValuePaise,
      calc2.cgstPaise,
      calc2.sgstPaise,
      calc2.igstPaise,
      calc2.gstAmountPaise,
      calc2.roundingAdjustmentPaise,
      calc2.grossInvoiceAmountPaise,
      JSON.stringify(calc2.rateBreakdown)
    );

    db.prepare(
      `INSERT INTO invoice_tds_details (
        business_id, invoice_id, tds_applicable, tds_rule_id, tds_name, tds_section,
        deduction_mode, rate_bps, threshold_paise, threshold_exceeded, deduction_base_paise,
        tds_amount_paise, net_payable_paise, financial_year
      ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
    ).run(
      biz1Id,
      inv2Id,
      calc2.tds.tdsRuleId,
      calc2.tds.tdsName,
      calc2.tds.tdsSection,
      calc2.tds.deductionMode,
      calc2.tds.rateBps,
      calc2.tds.thresholdPaise,
      calc2.tds.deductionBasePaise,
      calc2.tds.tdsAmountPaise,
      calc2.netPayablePaise,
      calc2.financialYear
    );

    db.prepare(
      `INSERT INTO tds_transactions (
        business_id, client_id, invoice_id, tds_rule_id, tds_section, tds_rate_bps,
        deduction_base_paise, deducted_amount_paise, deduction_date, financial_year,
        client_pan, form_16a_received, reconciliation_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '2026-06-10', ?, 'AAAAP0004P', 0, 'PENDING')`
    ).run(
      biz1Id,
      clientKaId,
      inv2Id,
      calc2.tds.tdsRuleId,
      calc2.tds.tdsSection,
      calc2.tds.rateBps,
      calc2.tds.deductionBasePaise,
      calc2.tds.tdsAmountPaise,
      calc2.financialYear
    );
  });
}
