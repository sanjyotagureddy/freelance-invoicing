export type GstRegistrationType = 'REGULAR' | 'COMPOSITION' | 'UNREGISTERED' | 'SEZ' | 'EXPORT';

export type GstTaxabilityType = 'TAXABLE' | 'EXEMPT' | 'ZERO_RATED' | 'NON_GST';
export type PricingMode = 'EXCLUSIVE' | 'INCLUSIVE';
export type SupplyType = 'INTRA_STATE' | 'INTER_STATE' | 'EXEMPT' | 'ZERO_RATED' | 'NON_GST';
export type RoundingMode = 'NONE' | 'NEAREST_RUPEE' | 'UP_RUPEE' | 'DOWN_RUPEE';

export type TdsDeductionMode = 'EXCLUSIVE_OF_GST' | 'INCLUSIVE_OF_GST' | 'CUSTOM_BASE' | 'NO_TDS';

export type TdsReconciliationStatus = 'PENDING' | 'PARTIAL' | 'RECONCILED' | 'DISPUTED';
export type BankAccountType = 'CURRENT' | 'SAVINGS' | 'OD' | 'CC' | 'OTHER';
export type InvoiceDocumentType = 'INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE';
export type InvoiceStatus = 'DRAFT' | 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';
export type DiscountType = 'NONE' | 'PERCENTAGE' | 'FIXED';

export interface Business {
  id: number;
  name: string;
  legal_name: string;
  state_code: string;
  state_name: string;
  address: string;
  pan: string | null;
  signatory_name: string | null;
  signature_image_data?: string | null;
  show_stamp?: number;
  signing_key_fingerprint?: string | null;
  email: string | null;
  phone: string | null;
  base_currency: string;
  invoice_prefix: string;
  next_invoice_seq: number;
  seq_padding: number;
  is_default: number;
  is_active: number;
  deleted_at?: string | null;
  deleted_by?: string | null;
  created_at: string;
  updated_at: string;
  stats?: {
    clientCount: number;
    invoiceCount: number;
    bankCount: number;
    grossInvoicedPaise: number;
    pendingBalancePaise: number;
  };
}

export interface GstConfiguration {
  id: number;
  business_id: number;
  gst_enabled: number; // 0 | 1
  gstin: string | null;
  lut_arn?: string | null;
  registered_address: string;
  state_code: string;
  state_name: string;
  registration_type: GstRegistrationType;
  default_gst_rate_id: number | null;
  default_pricing_mode: PricingMode;
  rounding_mode: RoundingMode;
  effective_from: string;
  effective_to: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface GstRate {
  id: number;
  business_id: number;
  name: string;
  rate_bps: number; // 1800 = 18.00%
  cgst_bps: number;
  sgst_bps: number;
  igst_bps: number;
  sac_code: string | null;
  taxability_type: GstTaxabilityType;
  effective_from: string;
  effective_to: string | null;
  is_default: number;
  is_active: number;
  deleted_at?: string | null;
  deleted_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TdsConfiguration {
  id: number;
  business_id: number;
  tds_enabled: number;
  default_tds_rule_id: number | null;
  default_deduction_mode: TdsDeductionMode;
  tan_number: string | null;
  effective_from: string;
  effective_to: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface TdsRule {
  id: number;
  business_id: number;
  name: string;
  section: string;
  description: string | null;
  rate_bps: number; // 1000 = 10%, 10 = 0.1%
  threshold_paise: number;
  single_transaction_threshold_paise: number | null;
  effective_from: string;
  effective_to: string | null;
  deduction_basis: TdsDeductionMode;
  financial_year: string;
  conditions_json: string | null;
  is_preset: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface BankAccountPublic {
  id: number;
  business_id: number;
  account_holder: string;
  bank_name: string;
  masked_account_number: string;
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
  deleted_at?: string | null;
  deleted_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClientContactDTO {
  id?: number;
  client_id?: number;
  business_id?: number;
  name: string;
  role_title: string | null;
  email: string | null;
  phone: string | null;
  is_primary: boolean | number;
}

export interface Client {
  id: number;
  business_id: number;
  name: string;
  email: string | null;
  phone: string | null;
  billing_address: string;
  state_code: string;
  state_name: string;
  pan: string | null;
  gstin: string | null;
  gst_treatment: 'REGISTERED' | 'UNREGISTERED' | 'COMPOSITION' | 'SEZ' | 'EXPORT' | 'EXEMPT';
  default_gst_rate_id: number | null;
  default_tds_rule_id: number | null;
  tds_override_mode: TdsDeductionMode | null;
  preferred_bank_account_id: number | null;
  notes?: string | null;
  tags?: string[];
  contacts?: ClientContactDTO[];
  is_active: number;
  created_at: string;
  updated_at: string;
}

export type CatalogItemKind = 'SERVICE' | 'EXPENSE';

export interface ServiceItem {
  id: number;
  business_id: number;
  name: string;
  description: string | null;
  item_kind?: CatalogItemKind;
  sac_code: string | null;
  default_unit_price_paise: number;
  gst_rate_id: number | null;
  gst_taxability: GstTaxabilityType;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export type InvoiceTemplateLayoutStyle =
  'EXECUTIVE_BAND' | 'CLASSIC_LEDGER' | 'MINIMAL_SLATE' | 'PRINTER_FRIENDLY';

export interface InvoiceTemplate {
  id: number;
  business_id: number;
  name: string;
  layout_style: InvoiceTemplateLayoutStyle;
  show_tax_section: number;
  show_bank_section: number;
  show_upi: number;
  show_tds_section: number;
  show_sac_code: number;
  show_place_of_supply: number;
  show_rounding_adjustment: number;
  show_amount_in_words: number;
  show_signature: number;
  show_stamp?: number;
  show_qr_code: number;
  footer_notes: string | null;
  is_default: number;
  created_at: string;
  updated_at: string;
}

export interface TdsTransaction {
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
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface TdsCertificate {
  id: number;
  business_id: number;
  client_id: number;
  certificate_number: string;
  financial_year: string;
  quarter: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  issue_date: string;
  received_date: string | null;
  total_tds_amount_paise: number;
  tan_of_deductor: string | null;
  pan_of_deductee: string | null;
  verification_status: 'UNVERIFIED' | 'VERIFIED' | 'MISMATCH';
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export type UserRole = 'admin' | 'accountant' | 'viewer';
export type UserAccessScope = 'ALL' | 'SELECTED';

export interface UserDTO {
  id: number;
  username: string;
  fullName: string;
  role: UserRole;
  accessScope: UserAccessScope;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  lastLoginAt: string | null;
  businessCount?: number;
  passkeyCount?: number;
  hasPin?: boolean;
  avatarData?: string | null;
}

export interface BusinessSearchHitDTO {
  id: number;
  name: string;
  legal_name: string;
  state_name: string;
  pan: string | null;
  is_default: number;
}

export interface UserTenantAssignmentDTO {
  businessId: number;
  businessName: string;
  role: UserRole | 'none';
}

export interface UserBusinessAccessDTO {
  userId: number;
  username: string;
  fullName: string;
  globalRole: UserRole;
  businessRole: UserRole;
}

export interface AppSettingsDTO {
  backupDirectory: string;
  backupFolderConfigured: boolean;
  autoBackupEnabled: boolean;
  autoBackupFrequency: 'daily' | 'weekly' | 'on_close';
  maxBackupsToKeep: number;
  includeKeyInBackup: boolean;
  autoLockMinutes?: number;
  updatedAt: string;
}

export interface BackupEntryDTO {
  fileName: string;
  filePath: string;
  sizeBytes: number;
  createdAt: string;
  isAutomatic: boolean;
  monthKey?: string;
  isArchived?: boolean;
}

export interface MonthlyArchiveResultDTO {
  archivedCount: number;
  monthKeys: string[];
  createdSnapshot: BackupEntryDTO | null;
}

export interface BackupStatusDTO {
  backupDirectory: string;
  directoryAccessible: boolean;
  directoryError: string | null;
  lastBackup: BackupEntryDTO | null;
  lastAutoBackup: BackupEntryDTO | null;
}

export interface DatabaseRecordSummaryDTO {
  businesses: number;
  clients: number;
  invoices: number;
  payments: number;
  tdsTransactions: number;
  bankAccounts: number;
  users: number;
}

export interface DecryptionCheckDTO {
  ok: boolean;
  checkedBankAccounts: boolean;
  checkedSigningKeys: boolean;
  warnings: string[];
  keyIdsNeeded: string[];
}

export interface BackupVerificationDTO {
  valid: boolean;
  integrityOk: boolean;
  integrityDetails: string[];
  missingTables: string[];
  schemaVersion: number;
  schemaCompatible: boolean;
  hasPairedKey: boolean;
  pairedKeyFileName: string | null;
  decryptionCheck: DecryptionCheckDTO;
  fileName: string;
  filePath: string;
  sizeBytes: number;
  modifiedAt: string;
  backupSummary: DatabaseRecordSummaryDTO | null;
  currentSummary: DatabaseRecordSummaryDTO;
}

export interface RestoreBackupResultDTO {
  restoredFrom: string;
  decryptionCheck: DecryptionCheckDTO;
  warning: string | null;
  sessionsInvalidated?: boolean;
}

export interface RecoveryKeyExportDTO {
  fileName: string;
  recoveryBundleJson: string;
  activeKid: string;
  keyCount: number;
}

export interface DataPathsDTO {
  dataDir: string;
  databasePath: string;
  backupsDir: string;
  keyPath: string;
}

export interface AuditChainStatusDTO {
  valid: boolean;
  totalEntries: number;
  checkedEntries: number;
  brokenAtId: number | null;
  tailHash: string | null;
}

export interface FsQuickLocationDTO {
  label: string;
  path: string;
  kind: 'onedrive' | 'backups' | 'home' | 'desktop' | 'documents' | 'downloads' | 'drive';
}

export interface FsEntryDTO {
  name: string;
  path: string;
  kind: 'directory' | 'file';
  sizeBytes?: number;
  modifiedAt?: string;
}

export interface FsBrowseResponseDTO {
  currentPath: string;
  parentPath: string | null;
  isDrivesRoot: boolean;
  quickLocations: FsQuickLocationDTO[];
  entries: FsEntryDTO[];
}

export interface DashboardStatsDTO {
  businessId: number;
  periodFrom: string | null;
  periodTo: string | null;
  clientCount: number;
  serviceCount: number;
  bankAccountCount: number;
  invoiceCount: number;
  openInvoiceCount: number;
  overdueCount: number;
  overdueAmountPaise: number;
  draftCount: number;
  draftAmountPaise: number;
  grossInvoicedPaise: number;
  gstCollectedPaise: number;
  tdsCreditReceivablePaise: number;
  tdsPendingReconciliationCount: number;
  tdsPendingAmountPaise: number;
  cashReceivedPaise: number;
  remainingBalancePaise: number;
  recentInvoices: Array<{
    id: number;
    invoice_number: string;
    invoice_date: string;
    due_date?: string | null;
    client_name: string;
    gross_invoice_amount_paise: number;
    tds_deduction_paise: number;
    net_payable_paise: number;
    remaining_balance_paise: number;
    status: string;
  }>;
  recentPayments?: Array<{
    id: number;
    payment_date: string;
    client_name: string;
    amount_paise: number;
    payment_mode: string;
    reference_number: string | null;
  }>;
  collectionsTrend?: Array<{
    month: string;
    label: string;
    collectedPaise: number;
    paymentCount: number;
  }>;
}

export interface InvoiceSignatureVerificationDTO {
  signed: boolean;
  valid: boolean;
  reason?: string;
  signedAt: string | null;
  signedBy: string | null;
  signedByUser?: string | null;
  signerFingerprint: string | null;
  digest: string | null;
}

export interface InvoiceSealProofDTO {
  format: 'lekhyra-seal-v1';
  algorithm: 'Ed25519';
  signedAt: string;
  signedBy: string;
  signedByUser: string | null;
  signerFingerprint: string;
  digest: string;
  signature: string;
  publicKeyPem: string;
  payloadJson: string;
}

export interface StandaloneSealVerificationResultDTO {
  valid: boolean;
  reason?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  sellerName?: string;
  buyerName?: string;
  netPayablePaise?: number;
  signedAt?: string;
  signedBy?: string;
  signedByUser?: string | null;
  signerFingerprint?: string;
  computedFingerprint?: string;
  digest?: string;
  computedDigest?: string;
  payload?: Record<string, unknown>;
}

export const APP_NAME = 'Lekhyra';
export const APP_TAGLINE = 'Indian GST, TDS & Banking Invoicing Suite';
export const APP_AUTHOR = 'Sanjyot Agureddy';
export const APP_AUTHOR_GITHUB_HANDLE = 'sanjyotagureddy';
export const APP_AUTHOR_GITHUB_URL = 'https://github.com/sanjyotagureddy';
export const APP_REPO_SLUG = 'sanjyotagureddy/freelance-invoicing';
export const APP_RELEASES_URL = 'https://github.com/sanjyotagureddy/freelance-invoicing/releases';

export type UpdateCheckStatus =
  'up_to_date' | 'update_available' | 'no_releases_yet' | 'offline' | 'error';

export interface UpdateCheckResultDTO {
  currentVersion: string;
  latestVersion: string | null;
  status: UpdateCheckStatus;
  message: string;
  releaseUrl: string;
  downloadUrl: string | null;
  releaseName: string | null;
  releaseNotes: string | null;
  publishedAt: string | null;
  checkedAt: string;
}

export type NativeUpdaterPhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up_to_date'
  | 'downloading'
  | 'downloaded'
  | 'error'
  | 'unsupported';

export interface NativeUpdaterStateDTO {
  supported: boolean;
  isPortable: boolean;
  phase: NativeUpdaterPhase;
  currentVersion: string;
  latestVersion: string | null;
  releaseName: string | null;
  releaseNotes: string | null;
  progressPercent: number | null;
  bytesPerSecond: number | null;
  transferredBytes: number | null;
  totalBytes: number | null;
  message: string;
  releaseUrl: string;
  checkedAt: string | null;
}

export const STATUTORY_DISCLAIMER =
  'Notice: Lekhyra is NOT accredited or approved by GSTN, CBIC, CBDT, ICAI, or any statutory tax authority. All GST, TDS & invoice outputs are for internal bookkeeping only — consult a Chartered Accountant (CA) or qualified tax/legal authority before filing.';

export type QuoteType = 'QUOTE' | 'ESTIMATE' | 'PROFORMA';
export type QuoteStatus = 'DRAFT' | 'SENT' | 'ACCEPTED' | 'DECLINED' | 'CONVERTED';
export type RecurringFrequency = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY';

export interface QuoteDTO {
  id: number;
  business_id: number;
  client_id: number;
  client_name?: string;
  template_id: number | null;
  bank_account_id: number | null;
  quote_number: string;
  quote_type: QuoteType;
  status: QuoteStatus;
  quote_date: string;
  valid_until: string | null;
  place_of_supply_state_code: string;
  place_of_supply_state_name: string;
  taxable_value_paise: number;
  gst_amount_paise: number;
  gross_amount_paise: number;
  tds_amount_paise: number;
  net_payable_paise: number;
  payload_json: string;
  notes: string | null;
  converted_invoice_id: number | null;
  converted_invoice_number?: string | null;
  converted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecurringInvoiceDTO {
  id: number;
  business_id: number;
  client_id: number;
  client_name?: string;
  template_id: number | null;
  bank_account_id: number | null;
  title: string;
  frequency: RecurringFrequency;
  start_date: string;
  next_run_date: string;
  last_run_date: string | null;
  end_date: string | null;
  due_days: number;
  auto_issue: number;
  payload_json: string;
  estimated_gross_paise: number;
  notes: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export type PaymentMode = 'NEFT' | 'RTGS' | 'IMPS' | 'UPI' | 'CHEQUE' | 'WIRE' | 'CASH' | 'OTHER';

export type FollowUpStatus = 'NONE' | 'REMINDED' | 'PROMISED' | 'DISPUTED' | 'ESCALATED';

export type ReceivableAgingBucket = 'CURRENT' | 'DUE_SOON' | '1_30' | '31_60' | '61_90' | '90_PLUS';

export interface PaymentAllocationDTO {
  id: number;
  business_id: number;
  payment_id: number;
  invoice_id: number;
  allocated_paise: number;
  invoice_number?: string;
  invoice_date?: string;
  due_date?: string | null;
  net_payable_paise?: number;
  remaining_balance_paise?: number;
  created_at: string;
}

export interface PaymentDTO {
  id: number;
  business_id: number;
  invoice_id: number | null;
  client_id: number;
  client_name?: string;
  bank_account_id: number | null;
  bank_name?: string | null;
  account_number_last4?: string | null;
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
  allocations?: PaymentAllocationDTO[];
}

export interface ReceivableInvoiceDTO {
  id: number;
  invoice_number: string;
  invoice_date: string;
  due_date: string | null;
  client_id: number;
  client_name: string;
  status: InvoiceStatus;
  net_payable_paise: number;
  actual_cash_received_paise: number;
  remaining_balance_paise: number;
  tds_credit_receivable_paise: number;
  days_overdue: number;
  aging_bucket: ReceivableAgingBucket;
  follow_up_status: FollowUpStatus;
  follow_up_notes: string | null;
  next_follow_up_date: string | null;
  follow_up_updated_at: string | null;
}

export interface ReceivableClientSummaryDTO {
  client_id: number;
  client_name: string;
  open_invoice_count: number;
  overdue_count: number;
  total_outstanding_paise: number;
  overdue_paise: number;
  due_soon_paise: number;
  unapplied_credit_paise: number;
  net_receivable_paise: number;
  last_payment_date: string | null;
}

export interface ReceivablesSummaryDTO {
  asOfDate: string;
  totalOutstandingPaise: number;
  overduePaise: number;
  dueSoonPaise: number;
  unappliedCreditPaise: number;
  openInvoiceCount: number;
  overdueInvoiceCount: number;
  dueSoonInvoiceCount: number;
  invoices: ReceivableInvoiceDTO[];
  clients: ReceivableClientSummaryDTO[];
}

export interface ClientStatementEntryDTO {
  date: string;
  type: 'INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'PAYMENT' | 'REVERSAL';
  reference: string;
  description: string;
  debitPaise: number;
  creditPaise: number;
  balancePaise: number;
  invoiceId?: number;
  paymentId?: number;
}

export interface ClientStatementDTO {
  businessName: string;
  clientId: number;
  clientName: string;
  clientGstin: string | null;
  clientAddress: string;
  fromDate: string | null;
  toDate: string | null;
  openingBalancePaise: number;
  totalInvoicedPaise: number;
  totalPaymentsPaise: number;
  totalUnappliedPaise: number;
  closingBalancePaise: number;
  entries: ClientStatementEntryDTO[];
}

export interface ClientSummaryDTO {
  client: Client;
  totals: {
    totalInvoicedPaise: number;
    totalCollectedPaise: number;
    outstandingPaise: number;
    unappliedCreditPaise: number;
    invoiceCount: number;
    openInvoiceCount: number;
    paymentCount: number;
  };
  invoices: Array<{
    id: number;
    invoice_number: string;
    invoice_date: string;
    due_date: string | null;
    document_type: InvoiceDocumentType;
    status: InvoiceStatus;
    gross_invoice_amount_paise: number;
    net_payable_paise: number;
    actual_cash_received_paise: number;
    remaining_balance_paise: number;
  }>;
  payments: PaymentDTO[];
  statement: ClientStatementDTO;
}
