export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS businesses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  legal_name TEXT NOT NULL,
  state_code TEXT NOT NULL,
  state_name TEXT NOT NULL,
  address TEXT NOT NULL,
  pan TEXT,
  signatory_name TEXT,
  signature_image_data TEXT,
  show_stamp INTEGER NOT NULL DEFAULT 1 CHECK (show_stamp IN (0, 1)),
  signing_public_key_pem TEXT,
  signing_private_key_encrypted TEXT,
  signing_key_fingerprint TEXT,
  email TEXT,
  phone TEXT,
  base_currency TEXT NOT NULL DEFAULT 'INR',
  invoice_prefix TEXT NOT NULL DEFAULT 'INV',
  next_invoice_seq INTEGER NOT NULL DEFAULT 1,
  seq_padding INTEGER NOT NULL DEFAULT 4,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  deleted_at TEXT,
  deleted_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  pin_hash TEXT,
  pin_updated_at TEXT,
  avatar_data TEXT,
  role TEXT NOT NULL DEFAULT 'accountant' CHECK (role IN ('admin', 'accountant', 'viewer')),
  access_scope TEXT NOT NULL DEFAULT 'SELECTED' CHECK (access_scope IN ('ALL', 'SELECTED')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS applied_migrations (
  key TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS webauthn_credentials (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  public_key_b64 TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports_json TEXT,
  device_name TEXT NOT NULL DEFAULT 'Biometric Device',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS webauthn_challenges (
  id TEXT PRIMARY KEY,
  user_id INTEGER,
  kind TEXT NOT NULL CHECK (kind IN ('register', 'authenticate')),
  challenge TEXT NOT NULL,
  rp_id TEXT NOT NULL,
  origin TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_business_access (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  business_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'accountant' CHECK (role IN ('admin', 'accountant', 'viewer')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  UNIQUE (user_id, business_id)
);

CREATE TABLE IF NOT EXISTS app_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  backup_directory TEXT NOT NULL,
  backup_folder_configured INTEGER NOT NULL DEFAULT 0 CHECK (backup_folder_configured IN (0, 1)),
  auto_backup_enabled INTEGER NOT NULL DEFAULT 1 CHECK (auto_backup_enabled IN (0, 1)),
  auto_backup_frequency TEXT NOT NULL DEFAULT 'daily' CHECK (auto_backup_frequency IN ('daily', 'weekly', 'on_close')),
  max_backups_to_keep INTEGER NOT NULL DEFAULT 10,
  include_key_in_backup INTEGER NOT NULL DEFAULT 0 CHECK (include_key_in_backup IN (0, 1)),
  auto_lock_minutes INTEGER NOT NULL DEFAULT 0 CHECK (auto_lock_minutes >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS gst_rates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  rate_bps INTEGER NOT NULL CHECK (rate_bps >= 0),
  cgst_bps INTEGER NOT NULL CHECK (cgst_bps >= 0),
  sgst_bps INTEGER NOT NULL CHECK (sgst_bps >= 0),
  igst_bps INTEGER NOT NULL CHECK (igst_bps >= 0),
  sac_code TEXT,
  taxability_type TEXT NOT NULL CHECK (taxability_type IN ('TAXABLE', 'EXEMPT', 'ZERO_RATED', 'NON_GST')),
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS gst_configurations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  gst_enabled INTEGER NOT NULL DEFAULT 1 CHECK (gst_enabled IN (0, 1)),
  gstin TEXT,
  lut_arn TEXT,
  registered_address TEXT NOT NULL,
  state_code TEXT NOT NULL,
  state_name TEXT NOT NULL,
  registration_type TEXT NOT NULL CHECK (registration_type IN ('REGULAR', 'COMPOSITION', 'UNREGISTERED', 'SEZ', 'EXPORT')),
  default_gst_rate_id INTEGER,
  default_pricing_mode TEXT NOT NULL DEFAULT 'EXCLUSIVE' CHECK (default_pricing_mode IN ('EXCLUSIVE', 'INCLUSIVE')),
  rounding_mode TEXT NOT NULL DEFAULT 'NEAREST_RUPEE' CHECK (rounding_mode IN ('NONE', 'NEAREST_RUPEE', 'UP_RUPEE', 'DOWN_RUPEE')),
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (default_gst_rate_id) REFERENCES gst_rates(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS tds_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  section TEXT NOT NULL,
  description TEXT,
  rate_bps INTEGER NOT NULL CHECK (rate_bps >= 0),
  threshold_paise INTEGER NOT NULL DEFAULT 0 CHECK (threshold_paise >= 0),
  single_transaction_threshold_paise INTEGER CHECK (single_transaction_threshold_paise IS NULL OR single_transaction_threshold_paise >= 0),
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  deduction_basis TEXT NOT NULL DEFAULT 'EXCLUSIVE_OF_GST' CHECK (deduction_basis IN ('EXCLUSIVE_OF_GST', 'INCLUSIVE_OF_GST', 'CUSTOM_BASE', 'NO_TDS')),
  financial_year TEXT NOT NULL,
  conditions_json TEXT,
  is_preset INTEGER NOT NULL DEFAULT 0 CHECK (is_preset IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tds_configurations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  tds_enabled INTEGER NOT NULL DEFAULT 1 CHECK (tds_enabled IN (0, 1)),
  default_tds_rule_id INTEGER,
  default_deduction_mode TEXT NOT NULL DEFAULT 'EXCLUSIVE_OF_GST' CHECK (default_deduction_mode IN ('EXCLUSIVE_OF_GST', 'INCLUSIVE_OF_GST', 'CUSTOM_BASE', 'NO_TDS')),
  tan_number TEXT,
  effective_from TEXT NOT NULL,
  effective_to TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (default_tds_rule_id) REFERENCES tds_rules(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS bank_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  account_holder TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  account_number_encrypted TEXT NOT NULL,
  account_number_last4 TEXT NOT NULL,
  ifsc TEXT NOT NULL,
  branch TEXT,
  account_type TEXT NOT NULL DEFAULT 'CURRENT' CHECK (account_type IN ('CURRENT', 'SAVINGS', 'OD', 'CC', 'OTHER')),
  upi_id TEXT,
  swift_bic TEXT,
  currency TEXT NOT NULL DEFAULT 'INR',
  payment_instructions TEXT,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  billing_address TEXT NOT NULL,
  state_code TEXT NOT NULL,
  state_name TEXT NOT NULL,
  pan TEXT,
  gstin TEXT,
  gst_treatment TEXT NOT NULL DEFAULT 'REGISTERED' CHECK (gst_treatment IN ('REGISTERED', 'UNREGISTERED', 'COMPOSITION', 'SEZ', 'EXPORT', 'EXEMPT')),
  default_gst_rate_id INTEGER,
  default_tds_rule_id INTEGER,
  tds_override_mode TEXT CHECK (tds_override_mode IS NULL OR tds_override_mode IN ('EXCLUSIVE_OF_GST', 'INCLUSIVE_OF_GST', 'CUSTOM_BASE', 'NO_TDS')),
  preferred_bank_account_id INTEGER,
  notes TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (default_gst_rate_id) REFERENCES gst_rates(id) ON DELETE SET NULL,
  FOREIGN KEY (default_tds_rule_id) REFERENCES tds_rules(id) ON DELETE SET NULL,
  FOREIGN KEY (preferred_bank_account_id) REFERENCES bank_accounts(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS client_contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER NOT NULL,
  business_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  role_title TEXT,
  email TEXT,
  phone TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE,
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  item_kind TEXT NOT NULL DEFAULT 'SERVICE' CHECK (item_kind IN ('SERVICE', 'EXPENSE')),
  sac_code TEXT,
  default_unit_price_paise INTEGER NOT NULL DEFAULT 0 CHECK (default_unit_price_paise >= 0),
  gst_rate_id INTEGER,
  gst_taxability TEXT NOT NULL DEFAULT 'TAXABLE' CHECK (gst_taxability IN ('TAXABLE', 'EXEMPT', 'ZERO_RATED', 'NON_GST')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (gst_rate_id) REFERENCES gst_rates(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS invoice_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  layout_style TEXT NOT NULL DEFAULT 'EXECUTIVE_BAND' CHECK (layout_style IN ('EXECUTIVE_BAND', 'CLASSIC_LEDGER', 'MINIMAL_SLATE', 'PRINTER_FRIENDLY')),
  show_tax_section INTEGER NOT NULL DEFAULT 1 CHECK (show_tax_section IN (0, 1)),
  show_bank_section INTEGER NOT NULL DEFAULT 1 CHECK (show_bank_section IN (0, 1)),
  show_upi INTEGER NOT NULL DEFAULT 1 CHECK (show_upi IN (0, 1)),
  show_tds_section INTEGER NOT NULL DEFAULT 1 CHECK (show_tds_section IN (0, 1)),
  show_sac_code INTEGER NOT NULL DEFAULT 1 CHECK (show_sac_code IN (0, 1)),
  show_place_of_supply INTEGER NOT NULL DEFAULT 1 CHECK (show_place_of_supply IN (0, 1)),
  show_rounding_adjustment INTEGER NOT NULL DEFAULT 1 CHECK (show_rounding_adjustment IN (0, 1)),
  show_amount_in_words INTEGER NOT NULL DEFAULT 1 CHECK (show_amount_in_words IN (0, 1)),
  show_signature INTEGER NOT NULL DEFAULT 1 CHECK (show_signature IN (0, 1)),
  show_stamp INTEGER NOT NULL DEFAULT 1 CHECK (show_stamp IN (0, 1)),
  show_qr_code INTEGER NOT NULL DEFAULT 1 CHECK (show_qr_code IN (0, 1)),
  footer_notes TEXT,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  template_id INTEGER,
  bank_account_id INTEGER,
  invoice_number TEXT NOT NULL,
  invoice_date TEXT NOT NULL,
  due_date TEXT,
  billing_period_from TEXT,
  billing_period_to TEXT,
  duration_months INTEGER,
  billing_period_label TEXT,
  financial_year TEXT NOT NULL,
  place_of_supply_state_code TEXT NOT NULL,
  place_of_supply_state_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ISSUED' CHECK (status IN ('DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED')),
  document_type TEXT NOT NULL DEFAULT 'INVOICE' CHECK (document_type IN ('INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE')),
  original_invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
  reverse_charge INTEGER NOT NULL DEFAULT 0 CHECK (reverse_charge IN (0, 1)),
  is_pure_agent_reimbursement INTEGER NOT NULL DEFAULT 0 CHECK (is_pure_agent_reimbursement IN (0, 1)),
  lut_arn TEXT,
  currency TEXT NOT NULL DEFAULT 'INR',
  pricing_mode TEXT NOT NULL DEFAULT 'EXCLUSIVE' CHECK (pricing_mode IN ('EXCLUSIVE', 'INCLUSIVE')),
  discount_type TEXT NOT NULL DEFAULT 'NONE' CHECK (discount_type IN ('NONE', 'PERCENTAGE', 'FIXED')),
  discount_value INTEGER NOT NULL DEFAULT 0,
  service_value_paise INTEGER NOT NULL DEFAULT 0,
  discount_paise INTEGER NOT NULL DEFAULT 0,
  taxable_value_paise INTEGER NOT NULL DEFAULT 0,
  gst_amount_paise INTEGER NOT NULL DEFAULT 0,
  rounding_mode TEXT NOT NULL DEFAULT 'NEAREST_RUPEE' CHECK (rounding_mode IN ('NONE', 'NEAREST_RUPEE', 'UP_RUPEE', 'DOWN_RUPEE')),
  rounding_adjustment_paise INTEGER NOT NULL DEFAULT 0,
  gross_invoice_amount_paise INTEGER NOT NULL DEFAULT 0,
  tds_deduction_paise INTEGER NOT NULL DEFAULT 0,
  net_payable_paise INTEGER NOT NULL DEFAULT 0,
  actual_cash_received_paise INTEGER NOT NULL DEFAULT 0,
  tds_credit_receivable_paise INTEGER NOT NULL DEFAULT 0,
  remaining_balance_paise INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  digitally_signed INTEGER NOT NULL DEFAULT 0 CHECK (digitally_signed IN (0, 1)),
  signed_at TEXT,
  signed_by TEXT,
  signed_by_user TEXT,
  signature_digest TEXT,
  signature_value TEXT,
  signer_fingerprint TEXT,
  revision_number INTEGER NOT NULL DEFAULT 0,
  last_revision_reason TEXT,
  last_revised_at TEXT,
  follow_up_status TEXT NOT NULL DEFAULT 'NONE' CHECK (follow_up_status IN ('NONE', 'REMINDED', 'PROMISED', 'DISPUTED', 'ESCALATED')),
  follow_up_notes TEXT,
  next_follow_up_date TEXT,
  follow_up_updated_at TEXT,
  follow_up_updated_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE RESTRICT,
  FOREIGN KEY (template_id) REFERENCES invoice_templates(id) ON DELETE SET NULL,
  FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id) ON DELETE SET NULL,
  UNIQUE (business_id, invoice_number)
);

CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  invoice_id INTEGER NOT NULL,
  service_id INTEGER,
  item_kind TEXT NOT NULL DEFAULT 'SERVICE' CHECK (item_kind IN ('SERVICE', 'EXPENSE')),
  description TEXT NOT NULL,
  item_date TEXT,
  sub_items_json TEXT,
  sac_code TEXT,
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  pricing_mode TEXT NOT NULL DEFAULT 'EXCLUSIVE' CHECK (pricing_mode IN ('EXCLUSIVE', 'INCLUSIVE')),
  gst_taxability TEXT NOT NULL DEFAULT 'TAXABLE' CHECK (gst_taxability IN ('TAXABLE', 'EXEMPT', 'ZERO_RATED', 'NON_GST')),
  gst_rate_id INTEGER,
  gst_rate_bps INTEGER NOT NULL DEFAULT 0,
  service_value_paise INTEGER NOT NULL DEFAULT 0,
  taxable_value_paise INTEGER NOT NULL DEFAULT 0,
  cgst_paise INTEGER NOT NULL DEFAULT 0,
  sgst_paise INTEGER NOT NULL DEFAULT 0,
  igst_paise INTEGER NOT NULL DEFAULT 0,
  total_gst_paise INTEGER NOT NULL DEFAULT 0,
  line_total_paise INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
  FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE SET NULL,
  FOREIGN KEY (gst_rate_id) REFERENCES gst_rates(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS invoice_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  invoice_id INTEGER NOT NULL,
  revision_number INTEGER NOT NULL,
  revision_reason TEXT NOT NULL,
  revised_by TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
  UNIQUE (business_id, invoice_id, revision_number)
);

CREATE TABLE IF NOT EXISTS invoice_tax_details (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  invoice_id INTEGER NOT NULL UNIQUE,
  gst_enabled INTEGER NOT NULL DEFAULT 1 CHECK (gst_enabled IN (0, 1)),
  gstin TEXT,
  lut_arn TEXT,
  registration_type TEXT NOT NULL,
  business_state_code TEXT NOT NULL,
  business_state_name TEXT NOT NULL,
  place_of_supply_state_code TEXT NOT NULL,
  place_of_supply_state_name TEXT NOT NULL,
  supply_type TEXT NOT NULL CHECK (supply_type IN ('INTRA_STATE', 'INTER_STATE', 'EXEMPT', 'ZERO_RATED', 'NON_GST')),
  auto_determined_supply_type TEXT NOT NULL CHECK (auto_determined_supply_type IN ('INTRA_STATE', 'INTER_STATE', 'EXEMPT', 'ZERO_RATED', 'NON_GST')),
  is_supply_type_overridden INTEGER NOT NULL DEFAULT 0 CHECK (is_supply_type_overridden IN (0, 1)),
  reverse_charge INTEGER NOT NULL DEFAULT 0 CHECK (reverse_charge IN (0, 1)),
  override_reason TEXT,
  authorized_by TEXT,
  pricing_mode TEXT NOT NULL CHECK (pricing_mode IN ('EXCLUSIVE', 'INCLUSIVE')),
  taxable_amount_paise INTEGER NOT NULL DEFAULT 0,
  cgst_paise INTEGER NOT NULL DEFAULT 0,
  sgst_paise INTEGER NOT NULL DEFAULT 0,
  igst_paise INTEGER NOT NULL DEFAULT 0,
  total_gst_paise INTEGER NOT NULL DEFAULT 0,
  rounding_adjustment_paise INTEGER NOT NULL DEFAULT 0,
  gross_invoice_amount_paise INTEGER NOT NULL DEFAULT 0,
  tax_breakdown_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS invoice_tds_details (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  invoice_id INTEGER NOT NULL UNIQUE,
  tds_applicable INTEGER NOT NULL DEFAULT 0 CHECK (tds_applicable IN (0, 1)),
  tds_rule_id INTEGER,
  tds_name TEXT,
  tds_section TEXT,
  deduction_mode TEXT NOT NULL CHECK (deduction_mode IN ('EXCLUSIVE_OF_GST', 'INCLUSIVE_OF_GST', 'CUSTOM_BASE', 'NO_TDS')),
  rate_bps INTEGER NOT NULL DEFAULT 0,
  threshold_paise INTEGER NOT NULL DEFAULT 0,
  threshold_exceeded INTEGER NOT NULL DEFAULT 1 CHECK (threshold_exceeded IN (0, 1)),
  deduction_base_paise INTEGER NOT NULL DEFAULT 0,
  custom_base_paise INTEGER,
  tds_amount_paise INTEGER NOT NULL DEFAULT 0,
  net_payable_paise INTEGER NOT NULL DEFAULT 0,
  is_overridden INTEGER NOT NULL DEFAULT 0 CHECK (is_overridden IN (0, 1)),
  override_reason TEXT,
  authorized_by TEXT,
  financial_year TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
  FOREIGN KEY (tds_rule_id) REFERENCES tds_rules(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS tds_certificates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  certificate_number TEXT NOT NULL,
  financial_year TEXT NOT NULL,
  quarter TEXT NOT NULL CHECK (quarter IN ('Q1', 'Q2', 'Q3', 'Q4')),
  issue_date TEXT NOT NULL,
  received_date TEXT,
  total_tds_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (total_tds_amount_paise >= 0),
  tan_of_deductor TEXT,
  pan_of_deductee TEXT,
  verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (verification_status IN ('UNVERIFIED', 'VERIFIED', 'MISMATCH')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE RESTRICT,
  UNIQUE (business_id, certificate_number, financial_year)
);

CREATE TABLE IF NOT EXISTS tds_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  invoice_id INTEGER NOT NULL,
  tds_rule_id INTEGER,
  tds_section TEXT NOT NULL,
  tds_rate_bps INTEGER NOT NULL DEFAULT 0,
  deduction_base_paise INTEGER NOT NULL DEFAULT 0,
  deducted_amount_paise INTEGER NOT NULL DEFAULT 0,
  deduction_date TEXT NOT NULL,
  financial_year TEXT NOT NULL,
  client_pan TEXT,
  form_16a_received INTEGER NOT NULL DEFAULT 0 CHECK (form_16a_received IN (0, 1)),
  certificate_id INTEGER,
  certificate_reference TEXT,
  reconciliation_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (reconciliation_status IN ('PENDING', 'PARTIAL', 'RECONCILED', 'DISPUTED')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE RESTRICT,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
  FOREIGN KEY (tds_rule_id) REFERENCES tds_rules(id) ON DELETE SET NULL,
  FOREIGN KEY (certificate_id) REFERENCES tds_certificates(id) ON DELETE SET NULL,
  UNIQUE (business_id, invoice_id)
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  invoice_id INTEGER,
  client_id INTEGER NOT NULL,
  bank_account_id INTEGER,
  payment_date TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  unapplied_paise INTEGER NOT NULL DEFAULT 0 CHECK (unapplied_paise >= 0),
  payment_mode TEXT NOT NULL DEFAULT 'NEFT' CHECK (payment_mode IN ('NEFT', 'RTGS', 'IMPS', 'UPI', 'CHEQUE', 'WIRE', 'CASH', 'OTHER')),
  reference_number TEXT,
  notes TEXT,
  idempotency_key TEXT,
  is_reversed INTEGER NOT NULL DEFAULT 0 CHECK (is_reversed IN (0, 1)),
  reversed_at TEXT,
  reversed_by TEXT,
  reversal_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE RESTRICT,
  FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  payment_id INTEGER NOT NULL,
  invoice_id INTEGER NOT NULL,
  allocated_paise INTEGER NOT NULL CHECK (allocated_paise > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE CASCADE,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
  UNIQUE (payment_id, invoice_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER,
  entity_type TEXT NOT NULL,
  entity_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  changed_by TEXT NOT NULL DEFAULT 'system',
  reason TEXT,
  old_values_json TEXT,
  new_values_json TEXT,
  prev_hash TEXT,
  entry_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_user_biz_access ON user_business_access(user_id, business_id);

-- Indexes for business scoping, date ranges, and reporting
CREATE INDEX IF NOT EXISTS idx_gst_rates_business ON gst_rates(business_id, is_active, effective_from, effective_to);
CREATE INDEX IF NOT EXISTS idx_gst_configs_business ON gst_configurations(business_id, is_active, effective_from, effective_to);
CREATE INDEX IF NOT EXISTS idx_tds_rules_business ON tds_rules(business_id, section, financial_year, is_active, effective_from, effective_to);
CREATE INDEX IF NOT EXISTS idx_tds_configs_business ON tds_configurations(business_id, is_active, effective_from, effective_to);
CREATE INDEX IF NOT EXISTS idx_bank_accounts_business ON bank_accounts(business_id, is_default, is_active);
CREATE INDEX IF NOT EXISTS idx_clients_business ON clients(business_id, is_active);
CREATE INDEX IF NOT EXISTS idx_services_business ON services(business_id, is_active);
CREATE INDEX IF NOT EXISTS idx_templates_business ON invoice_templates(business_id, is_default);
CREATE INDEX IF NOT EXISTS idx_invoices_business_date ON invoices(business_id, invoice_date, financial_year);
CREATE INDEX IF NOT EXISTS idx_invoices_client ON invoices(business_id, client_id);
CREATE INDEX IF NOT EXISTS idx_invoice_revisions_invoice ON invoice_revisions(business_id, invoice_id, revision_number);
CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON invoice_items(business_id, invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoice_tax_details_biz ON invoice_tax_details(business_id, invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoice_tds_details_biz ON invoice_tds_details(business_id, invoice_id, financial_year);
CREATE INDEX IF NOT EXISTS idx_tds_tx_business_fy ON tds_transactions(business_id, financial_year, reconciliation_status);
CREATE INDEX IF NOT EXISTS idx_tds_tx_client ON tds_transactions(business_id, client_id);
CREATE INDEX IF NOT EXISTS idx_tds_certs_business_fy ON tds_certificates(business_id, financial_year, client_id);
CREATE INDEX IF NOT EXISTS idx_payments_business_bank ON payments(business_id, bank_account_id, payment_date);
CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(business_id, invoice_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_payment ON payment_allocations(business_id, payment_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_invoice ON payment_allocations(business_id, invoice_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_business_entity ON audit_logs(business_id, entity_type, entity_id, created_at);

CREATE TABLE IF NOT EXISTS quotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  template_id INTEGER,
  bank_account_id INTEGER,
  quote_number TEXT NOT NULL,
  quote_type TEXT NOT NULL DEFAULT 'QUOTE' CHECK (quote_type IN ('QUOTE', 'ESTIMATE', 'PROFORMA')),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SENT', 'ACCEPTED', 'DECLINED', 'CONVERTED')),
  quote_date TEXT NOT NULL,
  valid_until TEXT,
  place_of_supply_state_code TEXT NOT NULL,
  place_of_supply_state_name TEXT NOT NULL,
  taxable_value_paise INTEGER NOT NULL DEFAULT 0,
  gst_amount_paise INTEGER NOT NULL DEFAULT 0,
  gross_amount_paise INTEGER NOT NULL DEFAULT 0,
  tds_amount_paise INTEGER NOT NULL DEFAULT 0,
  net_payable_paise INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL,
  notes TEXT,
  converted_invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
  converted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE RESTRICT,
  FOREIGN KEY (template_id) REFERENCES invoice_templates(id) ON DELETE SET NULL,
  FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id) ON DELETE SET NULL,
  UNIQUE (business_id, quote_number)
);

CREATE TABLE IF NOT EXISTS recurring_invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  template_id INTEGER,
  bank_account_id INTEGER,
  title TEXT NOT NULL,
  frequency TEXT NOT NULL CHECK (frequency IN ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY')),
  start_date TEXT NOT NULL,
  next_run_date TEXT NOT NULL,
  last_run_date TEXT,
  end_date TEXT,
  due_days INTEGER NOT NULL DEFAULT 15,
  auto_issue INTEGER NOT NULL DEFAULT 0 CHECK (auto_issue IN (0, 1)),
  payload_json TEXT NOT NULL,
  estimated_gross_paise INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE RESTRICT,
  FOREIGN KEY (template_id) REFERENCES invoice_templates(id) ON DELETE SET NULL,
  FOREIGN KEY (bank_account_id) REFERENCES bank_accounts(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_quotes_business_date ON quotes(business_id, quote_date, status);
CREATE INDEX IF NOT EXISTS idx_recurring_invoices_due ON recurring_invoices(business_id, is_active, next_run_date);

CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit_logs is append-only: updates are forbidden');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'audit_logs is append-only: deletes are forbidden');
END;
`;
