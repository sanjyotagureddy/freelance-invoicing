import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, seedBusinessDefaults, withTransaction } from '../server/db/database.ts';
import { extractPanFromGstin, paiseToIndianWords } from '../shared/amountInWords.ts';
import { calculateInvoiceFinancials } from '../server/engine/calculator.ts';
import {
  bpsToPercentString,
  formatInrPaise,
  getFinancialYearForDate,
  mulDivRoundHalfUp,
  paiseToDecimalString,
  percentToBps,
  roundPaiseToRupee,
  rupeesToPaise,
} from '../server/engine/money.ts';

function createTestBizAndClient() {
  const db = openDatabase(':memory:');
  const bizId = withTransaction(db, () => {
    const id = Number(
      db
        .prepare(
          `INSERT INTO businesses (name, legal_name, state_code, state_name, address, pan)
           VALUES ('Test Biz', 'Test Biz LLP', '27', 'Maharashtra', 'Mumbai, MH', 'AABCT1234K')`
        )
        .run().lastInsertRowid
    );
    seedBusinessDefaults(db, id, {
      gstEnabled: true,
      gstin: '27AABCT1234K1Z5',
      registrationType: 'REGULAR',
      effectiveFrom: '2025-04-01',
      financialYear: '2026-27',
    });
    return id;
  });

  const rate18 = db
    .prepare('SELECT id FROM gst_rates WHERE business_id = ? AND rate_bps = 1800 LIMIT 1')
    .get(bizId) as { id: number };
  const rule194j = db
    .prepare(
      "SELECT id FROM tds_rules WHERE business_id = ? AND section = '194J' AND rate_bps = 1000 LIMIT 1"
    )
    .get(bizId) as { id: number };

  const clientMh = Number(
    db
      .prepare(
        `INSERT INTO clients (business_id, name, billing_address, state_code, state_name, pan, gstin, gst_treatment, default_gst_rate_id, default_tds_rule_id)
         VALUES (?, 'Client MH', 'Pune, MH', '27', 'Maharashtra', 'AABCM1111A', '27AABCM1111A1Z1', 'REGISTERED', ?, ?)`
      )
      .run(bizId, rate18.id, rule194j.id).lastInsertRowid
  );

  const clientKa = Number(
    db
      .prepare(
        `INSERT INTO clients (business_id, name, billing_address, state_code, state_name, pan, gstin, gst_treatment, default_gst_rate_id, default_tds_rule_id)
         VALUES (?, 'Client KA', 'Bengaluru, KA', '29', 'Karnataka', 'AABCK2222B', '29AABCK2222B1Z2', 'REGISTERED', ?, ?)`
      )
      .run(bizId, rate18.id, rule194j.id).lastInsertRowid
  );

  return { db, bizId, clientMh, clientKa, rate18, rule194j };
}

test('Money arithmetic avoids floating-point drift and handles Indian formatting', () => {
  assert.equal(rupeesToPaise('19.99'), 1999);
  assert.equal(rupeesToPaise('100000.50'), 10000050);
  assert.equal(percentToBps('0.1'), 10);
  assert.equal(percentToBps('18'), 1800);
  assert.equal(bpsToPercentString(10), '0.1%');
  assert.equal(paiseToDecimalString(100005), '1000.05');
  assert.equal(formatInrPaise(12345678, 'Rs. '), 'Rs. 1,23,456.78');
  assert.equal(mulDivRoundHalfUp(100005n, 1800n, 10000n), 18001n);
  assert.deepEqual(roundPaiseToRupee(100049n, 'NEAREST_RUPEE'), {
    roundedPaise: 100000n,
    adjustmentPaise: -49n,
  });
  assert.deepEqual(roundPaiseToRupee(100050n, 'NEAREST_RUPEE'), {
    roundedPaise: 100100n,
    adjustmentPaise: 50n,
  });
  assert.equal(getFinancialYearForDate('2026-04-01'), '2026-27');
  assert.equal(getFinancialYearForDate('2026-03-31'), '2025-26');
});

test('Intra-state exclusive GST + 194J exclusive TDS calculation sequence', () => {
  const { db, bizId, clientMh } = createTestBizAndClient();
  const calc = calculateInvoiceFinancials(db, {
    businessId: bizId,
    clientId: clientMh,
    invoiceDate: '2026-05-10',
    pricingMode: 'EXCLUSIVE',
    roundingMode: 'NONE',
    items: [
      {
        description: 'Consulting',
        sacCode: '998314',
        quantityMilli: 1000,
        unitPricePaise: 1000000, // Rs 10,000.00
      },
    ],
  });

  assert.equal(calc.supplyType, 'INTRA_STATE');
  assert.equal(calc.taxableValuePaise, 1000000);
  assert.equal(calc.cgstPaise, 90000);
  assert.equal(calc.sgstPaise, 90000);
  assert.equal(calc.igstPaise, 0);
  assert.equal(calc.gstAmountPaise, 180000);
  assert.equal(calc.grossInvoiceAmountPaise, 1180000); // Rs 11,800.00
  assert.equal(calc.tdsDeductionPaise, 100000); // 10% on Rs 10,000 = Rs 1,000
  assert.equal(calc.tdsCreditReceivablePaise, 100000);
  assert.equal(calc.netPayablePaise, 1080000); // Rs 10,800.00
});

test('Inter-state inclusive GST extraction and all 4 TDS deduction modes', () => {
  const { db, bizId, clientKa } = createTestBizAndClient();

  // Inclusive of 18% GST: Rs 11,800 total -> Rs 10,000 taxable + Rs 1,800 IGST
  const inclusiveCalc = calculateInvoiceFinancials(db, {
    businessId: bizId,
    clientId: clientKa,
    invoiceDate: '2026-06-15',
    pricingMode: 'INCLUSIVE',
    roundingMode: 'NONE',
    items: [
      {
        description: 'Inclusive Retainer',
        quantityMilli: 1000,
        unitPricePaise: 1180000,
      },
    ],
    tds: { deductionMode: 'INCLUSIVE_OF_GST' },
  });

  assert.equal(inclusiveCalc.supplyType, 'INTER_STATE');
  assert.equal(inclusiveCalc.taxableValuePaise, 1000000);
  assert.equal(inclusiveCalc.igstPaise, 180000);
  assert.equal(inclusiveCalc.grossInvoiceAmountPaise, 1180000);
  // TDS Inclusive of GST: 10% of 11,800 = 1,180
  assert.equal(inclusiveCalc.tdsDeductionPaise, 118000);
  assert.equal(inclusiveCalc.netPayablePaise, 1062000);

  // Custom TDS base
  const customBaseCalc = calculateInvoiceFinancials(db, {
    businessId: bizId,
    clientId: clientKa,
    invoiceDate: '2026-06-15',
    pricingMode: 'EXCLUSIVE',
    items: [{ description: 'Work', quantityMilli: 1000, unitPricePaise: 1000000 }],
    tds: { deductionMode: 'CUSTOM_BASE', customBasePaise: 600000 },
  });
  assert.equal(customBaseCalc.tdsDeductionPaise, 60000); // 10% of 6,000

  // NO_TDS
  const noTdsCalc = calculateInvoiceFinancials(db, {
    businessId: bizId,
    clientId: clientKa,
    invoiceDate: '2026-06-15',
    pricingMode: 'EXCLUSIVE',
    items: [{ description: 'Work', quantityMilli: 1000, unitPricePaise: 1000000 }],
    tds: { deductionMode: 'NO_TDS' },
  });
  assert.equal(noTdsCalc.tdsDeductionPaise, 0);
  assert.equal(noTdsCalc.netPayablePaise, 1180000);
});

test('TDS rates and thresholds come from DB and are editable without hardcoding', () => {
  const { db, bizId, clientMh, rule194j } = createTestBizAndClient();

  // Edit 194J rate in DB from 10% (1000 bps) to 7.5% (750 bps) and threshold to Rs 50,000
  db.prepare(
    'UPDATE tds_rules SET rate_bps = 750, threshold_paise = 5000000, single_transaction_threshold_paise = 5000000 WHERE id = ?'
  ).run(rule194j.id);

  const belowThreshold = calculateInvoiceFinancials(db, {
    businessId: bizId,
    clientId: clientMh,
    invoiceDate: '2026-07-01',
    items: [{ description: 'Small job', quantityMilli: 1000, unitPricePaise: 2000000 }],
    tds: { enforceThreshold: true },
  });
  assert.equal(belowThreshold.tds.thresholdExceeded, false);
  assert.equal(belowThreshold.tdsDeductionPaise, 0);

  const aboveThreshold = calculateInvoiceFinancials(db, {
    businessId: bizId,
    clientId: clientMh,
    invoiceDate: '2026-07-01',
    items: [{ description: 'Large job', quantityMilli: 1000, unitPricePaise: 6000000 }],
    tds: { enforceThreshold: true },
  });
  assert.equal(aboveThreshold.tds.rateBps, 750);
  assert.equal(aboveThreshold.tdsDeductionPaise, 450000); // 7.5% of 60,000 = 4,500
});

test('Manual supply type override requires authorization', () => {
  const { db, bizId, clientMh } = createTestBizAndClient();
  assert.throws(() => {
    calculateInvoiceFinancials(db, {
      businessId: bizId,
      clientId: clientMh,
      invoiceDate: '2026-07-01',
      supplyTypeOverride: 'INTER_STATE',
      items: [{ description: 'Work', quantityMilli: 1000, unitPricePaise: 100000 }],
    });
  }, /supplyTypeAuthorizedBy/);

  const authorized = calculateInvoiceFinancials(db, {
    businessId: bizId,
    clientId: clientMh,
    invoiceDate: '2026-07-01',
    supplyTypeOverride: 'INTER_STATE',
    supplyTypeAuthorizedBy: 'CA Sharma',
    supplyTypeOverrideReason: 'SEZ unit supply rule',
    items: [{ description: 'Work', quantityMilli: 1000, unitPricePaise: 100000 }],
  });
  assert.equal(authorized.isSupplyTypeOverridden, true);
  assert.equal(authorized.supplyType, 'INTER_STATE');
  assert.equal(authorized.igstPaise, 18000);
  assert.equal(authorized.cgstPaise, 0);
});

test('Indian currency words converter and GSTIN PAN extraction work accurately', () => {
  assert.equal(paiseToIndianWords(0), 'Indian Rupees Zero Only');
  assert.equal(paiseToIndianWords(5310000), 'Indian Rupees Fifty-Three Thousand One Hundred Only');
  assert.equal(
    paiseToIndianWords(12345675),
    'Indian Rupees One Lakh Twenty-Three Thousand Four Hundred Fifty-Six and Seventy-Five Paise Only'
  );
  assert.equal(paiseToIndianWords(1050000000), 'Indian Rupees One Crore Five Lakh Only');
  assert.equal(extractPanFromGstin('27AADCO0620J1ZO'), 'AADCO0620J');
  assert.equal(extractPanFromGstin('invalid'), null);
});

test('selectGstRateById enforces is_active and effective date range and resolves replacement versions', () => {
  const { db, bizId, clientMh } = createTestBizAndClient();

  const inactiveRateId = Number(
    db
      .prepare(
        `INSERT INTO gst_rates (
          business_id, name, rate_bps, cgst_bps, sgst_bps, igst_bps,
          taxability_type, effective_from, effective_to, is_default, is_active
        ) VALUES (?, 'Deactivated Slab', 1200, 600, 600, 1200, 'TAXABLE', '2025-04-01', NULL, 0, 0)`
      )
      .run(bizId).lastInsertRowid
  );

  assert.throws(() => {
    calculateInvoiceFinancials(db, {
      businessId: bizId,
      clientId: clientMh,
      invoiceDate: '2026-07-01',
      items: [
        {
          description: 'Service',
          quantityMilli: 1000,
          unitPricePaise: 100000,
          gstRateId: inactiveRateId,
        },
      ],
    });
  }, /inactive or not effective/);

  const expiredRateId = Number(
    db
      .prepare(
        `INSERT INTO gst_rates (
          business_id, name, rate_bps, cgst_bps, sgst_bps, igst_bps,
          taxability_type, effective_from, effective_to, is_default, is_active
        ) VALUES (?, 'Versioned Slab', 1200, 600, 600, 1200, 'TAXABLE', '2025-04-01', '2026-03-31', 0, 1)`
      )
      .run(bizId).lastInsertRowid
  );

  // Without a replacement effective on 2026-07-01, expired rate is rejected
  assert.throws(() => {
    calculateInvoiceFinancials(db, {
      businessId: bizId,
      clientId: clientMh,
      invoiceDate: '2026-07-01',
      items: [
        {
          description: 'Service',
          quantityMilli: 1000,
          unitPricePaise: 100000,
          gstRateId: expiredRateId,
        },
      ],
    });
  }, /inactive or not effective/);

  // Adding an active replacement version effective from 2026-04-01 resolves automatically
  db.prepare(
    `INSERT INTO gst_rates (
      business_id, name, rate_bps, cgst_bps, sgst_bps, igst_bps,
      taxability_type, effective_from, effective_to, is_default, is_active
    ) VALUES (?, 'Versioned Slab', 1800, 900, 900, 1800, 'TAXABLE', '2026-04-01', NULL, 0, 1)`
  ).run(bizId);

  const calc = calculateInvoiceFinancials(db, {
    businessId: bizId,
    clientId: clientMh,
    invoiceDate: '2026-07-01',
    items: [
      {
        description: 'Service',
        quantityMilli: 1000,
        unitPricePaise: 100000,
        gstRateId: expiredRateId,
      },
    ],
  });
  assert.equal(calc.gstAmountPaise, 18000);
});
