import type {
  BankAccountType,
  CatalogItemKind,
  DiscountType,
  GstRegistrationType,
  GstTaxabilityType,
  InvoiceDocumentType,
  InvoiceStatus,
  InvoiceTemplateLayoutStyle,
  PricingMode,
  RoundingMode,
  SupplyType,
  TdsDeductionMode,
  TdsReconciliationStatus,
  UserAccessScope,
  UserRole,
} from '../../shared/types.js';

export type PaymentMode = 'NEFT' | 'RTGS' | 'IMPS' | 'UPI' | 'CHEQUE' | 'WIRE' | 'CASH' | 'OTHER';

export interface DbRow {
  [column: string]: unknown;
}

export interface CountRow {
  cnt: number;
}

export interface IdRow {
  id: number;
}

export interface UserRow {
  id: number;
  username: string;
  full_name: string;
  password_hash: string;
  pin_hash?: string | null;
  pin_updated_at?: string | null;
  avatar_data?: string | null;
  role: UserRole;
  access_scope: UserAccessScope;
  is_active: number;
  must_change_password: number;
  created_at: string;
  last_login_at: string | null;
}

export interface BusinessRow {
  id: number;
  name: string;
  legal_name: string;
  state_code: string;
  state_name: string;
  address: string;
  pan: string | null;
  email: string | null;
  phone: string | null;
  base_currency: string;
  invoice_prefix: string;
  next_invoice_seq: number;
  seq_padding: number;
  is_default: number;
  is_active: number;
  deleted_at: string | null;
  deleted_by: string | null;
  signatory_name: string | null;
  signature_image_data: string | null;
  show_stamp: number;
  signing_public_key_pem: string | null;
  signing_private_key_encrypted: string | null;
  signing_key_fingerprint: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClientRow {
  id: number;
  business_id: number;
  name: string;
  email: string | null;
  phone: string | null;
  billing_address: string;
  shipping_address: string | null;
  state_code: string;
  state_name: string;
  pan: string | null;
  gstin: string | null;
  gst_treatment: string;
  default_gst_rate_id: number | null;
  default_tds_rule_id: number | null;
  preferred_bank_account_id: number | null;
  is_active: number;
}

export interface BankAccountRow {
  id: number;
  business_id: number;
  account_holder: string;
  bank_name: string;
  account_number_encrypted: string;
  account_number_last4: string;
  ifsc: string;
  branch: string | null;
  account_type: BankAccountType;
  upi_id: string | null;
  swift_bic: string | null;
  currency: string;
  payment_instructions: string | null;
  is_default: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface InvoiceRow {
  id: number;
  business_id: number;
  client_id: number;
  template_id: number | null;
  bank_account_id: number | null;
  invoice_number: string;
  invoice_date: string;
  due_date: string | null;
  billing_period_from: string | null;
  billing_period_to: string | null;
  duration_months: number | null;
  billing_period_label: string | null;
  financial_year: string;
  place_of_supply_state_code: string;
  place_of_supply_state_name: string;
  status: InvoiceStatus;
  document_type: InvoiceDocumentType;
  original_invoice_id: number | null;
  reverse_charge: number;
  is_pure_agent_reimbursement: number;
  lut_arn: string | null;
  currency: string;
  pricing_mode: PricingMode;
  discount_type: DiscountType;
  discount_value: number;
  service_value_paise: number;
  discount_paise: number;
  taxable_value_paise: number;
  gst_amount_paise: number;
  rounding_mode: RoundingMode;
  rounding_adjustment_paise: number;
  gross_invoice_amount_paise: number;
  tds_deduction_paise: number;
  net_payable_paise: number;
  actual_cash_received_paise: number;
  tds_credit_receivable_paise: number;
  remaining_balance_paise: number;
  notes: string | null;
  digitally_signed: number;
  signed_at: string | null;
  signed_by: string | null;
  signed_by_user: string | null;
  signature_digest: string | null;
  signature_value: string | null;
  signer_fingerprint: string | null;
  revision_number: number;
  last_revision_reason: string | null;
  last_revised_at: string | null;
  follow_up_status?: string;
  follow_up_notes?: string | null;
  next_follow_up_date?: string | null;
  follow_up_updated_at?: string | null;
  follow_up_updated_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface InvoiceItemRow {
  id: number;
  business_id: number;
  invoice_id: number;
  service_id: number | null;
  item_kind: CatalogItemKind;
  description: string;
  item_date: string | null;
  sub_items_json: string | null;
  sac_code: string | null;
  quantity_milli: number;
  unit_price_paise: number;
  discount_paise: number;
  pricing_mode: PricingMode;
  gst_taxability: GstTaxabilityType;
  gst_rate_id: number | null;
  gst_rate_bps: number;
  service_value_paise: number;
  taxable_value_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  total_gst_paise: number;
  line_total_paise: number;
}

export interface InvoiceTaxDetailRow {
  id: number;
  business_id: number;
  invoice_id: number;
  gst_enabled: number;
  gstin: string | null;
  registration_type: GstRegistrationType;
  business_state_code: string;
  business_state_name: string;
  place_of_supply_state_code: string;
  place_of_supply_state_name: string;
  supply_type: SupplyType;
  auto_determined_supply_type: SupplyType;
  is_supply_type_overridden: number;
  reverse_charge: number;
  override_reason: string | null;
  authorized_by: string | null;
  pricing_mode: PricingMode;
  taxable_amount_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  total_gst_paise: number;
  rounding_adjustment_paise: number;
  gross_invoice_amount_paise: number;
  tax_breakdown_json: string;
}

export interface InvoiceTdsDetailRow {
  id: number;
  business_id: number;
  invoice_id: number;
  tds_applicable: number;
  tds_rule_id: number | null;
  tds_name: string | null;
  tds_section: string | null;
  deduction_mode: TdsDeductionMode;
  rate_bps: number;
  threshold_paise: number;
  threshold_exceeded: number;
  deduction_base_paise: number;
  custom_base_paise: number | null;
  tds_amount_paise: number;
  net_payable_paise: number;
  is_overridden: number;
  override_reason: string | null;
  authorized_by: string | null;
  financial_year: string;
}

export interface InvoiceRevisionRow {
  id: number;
  business_id: number;
  invoice_id: number;
  revision_number: number;
  revision_reason: string | null;
  revised_by: string;
  snapshot_json: string;
  created_at: string;
}

export interface PaymentRow {
  id: number;
  business_id: number;
  invoice_id: number | null;
  client_id: number;
  bank_account_id: number | null;
  payment_date: string;
  amount_paise: number;
  unapplied_paise: number;
  payment_mode: PaymentMode;
  reference_number: string | null;
  notes: string | null;
  idempotency_key: string | null;
  is_reversed: number;
  reversed_at: string | null;
  reversed_by: string | null;
  reversal_reason: string | null;
  created_at: string;
}

export interface PaymentAllocationRow {
  id: number;
  business_id: number;
  payment_id: number;
  invoice_id: number;
  allocated_paise: number;
  created_at: string;
}

export interface InvoiceTemplateRow {
  id: number;
  business_id: number;
  name: string;
  layout_style: InvoiceTemplateLayoutStyle;
  accent_color: string;
  header_note: string | null;
  footer_note: string | null;
  terms_and_conditions: string | null;
  show_gst_breakdown: number;
  show_tds_summary: number;
  show_bank_details: number;
  show_upi_qr: number;
  show_amount_in_words: number;
  show_signature: number;
  show_stamp: number;
  show_qr_code: number;
  is_default: number;
}

export interface TdsTransactionRow {
  id: number;
  business_id: number;
  client_id: number;
  invoice_id: number;
  tds_rule_id: number | null;
  tds_section: string;
  tds_rate_bps: number;
  deduction_base_paise: number;
  deducted_amount_paise: number;
  deduction_date: string;
  financial_year: string;
  client_pan: string | null;
  form_16a_received: number;
  certificate_id: number | null;
  certificate_reference: string | null;
  reconciliation_status: TdsReconciliationStatus;
}
