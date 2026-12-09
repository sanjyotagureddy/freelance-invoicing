import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { ThemeProvider, normalizeThemePreference, useTheme } from '../../src/lib/theme';
import { ToastProvider } from '../../src/lib/toast';
import { LoginPage } from '../../src/pages/LoginPage';
import { DisplayPreferencesSection } from '../../src/pages/settings/DisplayPreferencesSection';
import { FirstRunSetupPage } from '../../src/pages/FirstRunSetupPage';
import { AppLockScreen } from '../../src/components/AppLockScreen';
import { InvoiceDetailModal } from '../../src/components/InvoiceDetailModal';
import { QuotesSection } from '../../src/components/invoices/QuotesSection';
import { RecurringSection } from '../../src/components/invoices/RecurringSection';
import { ClientsSection } from '../../src/components/setup/ClientsSection';
import { InvoicesTab } from '../../src/components/InvoicesTab';
import { InvoiceLineItemsSection } from '../../src/components/invoices/InvoiceLineItemsSection';
import {
  defaultLineDraft,
  type LineDraft,
} from '../../src/components/invoices/invoiceBuilderReducer';
import {
  InvoiceListSection,
  type InvoiceSummaryRow,
} from '../../src/components/InvoiceListSection';
import { AboutLegalSection } from '../../src/pages/settings/AboutLegalSection';
import { DesignSystemPage } from '../../src/pages/DesignSystemPage';
import { DashboardPage } from '../../src/pages/DashboardPage';
import { ReceivablesPage } from '../../src/pages/ReceivablesPage';
import { DensitySwitcher } from '../../src/components/DensitySwitcher';
import { ThemeSwitcher } from '../../src/components/ThemeSwitcher';
import { Dialog, DialogBody, DialogHeader } from '../../src/components/ui/dialog';
import { Input } from '../../src/components/ui/input';
import { TabsList, TabsPanel } from '../../src/components/ui/tabs';
import type {
  BankAccountPublic,
  Client,
  GstRate,
  InvoiceTemplate,
  NativeUpdaterStateDTO,
  ServiceItem,
  TdsRule,
} from '../../shared/types';

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <ToastProvider>{ui}</ToastProvider>
    </ThemeProvider>
  );
}

async function assertAccessible(container: HTMLElement) {
  const openDialog = document.body.querySelector<HTMLElement>('[role="dialog"]');
  const target = openDialog || container;
  const results = await axe.run(target, {
    rules: {
      // Components render in isolated test containers rather than full document landmark shell
      region: { enabled: false },
    },
  });
  const violations = results.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.help} -> ${v.nodes.map((n) => n.html).join(' | ')}`
  );
  expect(violations).toEqual([]);
}

describe('P2 Frontend Smoke & Accessibility Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    delete window.desktopApp;
  });

  it('LoginPage submits credentials and passes axe accessibility check', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          user: {
            id: 1,
            username: 'admin',
            fullName: 'Workspace Admin',
            role: 'admin',
            accessScope: 'ALL',
            isActive: true,
            mustChangePassword: false,
            createdAt: '2026-04-01T00:00:00Z',
            lastLoginAt: null,
          },
          token: 'tok-123',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const onLogin = vi.fn();

    const { container } = renderWithProviders(<LoginPage onLogin={onLogin} />);
    await assertAccessible(container);

    fireEvent.change(screen.getByLabelText(/username/i), { target: { value: 'admin' } });
    fireEvent.change(screen.getByLabelText(/^password$/i), {
      target: { value: 'StrongPassword123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => expect(onLogin).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/login',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('FirstRunSetupPage enforces setup code, completes Step 1 & Step 2 backup folder setup, and passes axe check', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            user: {
              id: 1,
              username: 'owner',
              fullName: 'Owner Lead',
              role: 'admin',
              accessScope: 'ALL',
              isActive: true,
              mustChangePassword: false,
              createdAt: '2026-04-01T00:00:00Z',
              lastLoginAt: null,
            },
            token: 'setup-tok',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ settings: {} }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    const onComplete = vi.fn();

    const { container } = renderWithProviders(
      <FirstRunSetupPage
        hasExistingBusinesses={false}
        requiresSetupCode={true}
        onComplete={onComplete}
      />
    );
    await assertAccessible(container);

    fireEvent.click(screen.getByRole('button', { name: /start new workspace/i }));
    fireEvent.change(screen.getByLabelText(/admin username/i), { target: { value: 'owner' } });
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Owner Lead' } });
    fireEvent.change(screen.getByLabelText(/password \(min 10 characters\)/i), {
      target: { value: 'StrongAdminPass123!' },
    });

    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: 'StrongAdminPass123!' },
    });
    fireEvent.change(screen.getByLabelText(/one-time server setup code/i), {
      target: { value: 'ABCD-1234-EF56' },
    });
    const checkboxes = screen.getAllByRole('checkbox');
    fireEvent.click(checkboxes[checkboxes.length - 1]);
    fireEvent.click(screen.getByRole('button', { name: /continue to backup setup/i }));

    await screen.findByText(/choose backup folder/i);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/setup',
      expect.objectContaining({ method: 'POST' })
    );

    fireEvent.change(screen.getByLabelText(/backup folder path/i), {
      target: { value: 'C:\\Backups\\Lekhyra' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save backup & enter workspace/i }));

    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/settings',
      expect.objectContaining({ method: 'PUT' })
    );
  });

  it('First-run setup resumes non-sensitive draft fields after a restart without storing secrets', async () => {
    const first = renderWithProviders(
      <FirstRunSetupPage
        hasExistingBusinesses={false}
        requiresSetupCode={false}
        onComplete={() => {}}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /start new workspace/i }));
    fireEvent.change(screen.getByLabelText(/admin username/i), {
      target: { value: 'resume-owner' },
    });
    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Resume Owner' } });
    fireEvent.change(screen.getByLabelText(/password \(min 10 characters\)/i), {
      target: { value: 'DoNotPersist123!' },
    });
    await waitFor(() =>
      expect(window.localStorage.getItem('lekhyra_setup_draft')).toContain('resume-owner')
    );
    expect(window.localStorage.getItem('lekhyra_setup_draft')).not.toContain('DoNotPersist123!');
    first.unmount();

    renderWithProviders(
      <FirstRunSetupPage
        hasExistingBusinesses={false}
        requiresSetupCode={false}
        onComplete={() => {}}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /start new workspace/i }));
    expect(screen.getByLabelText(/admin username/i)).toHaveValue('resume-owner');
    expect(screen.getByLabelText(/full name/i)).toHaveValue('Resume Owner');
    expect(screen.getByLabelText(/password \(min 10 characters\)/i)).toHaveValue('');
  });

  it('InvoicesTab creates and issues an invoice and passes axe check', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const path = String(url);
      if (path.endsWith('/invoices') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify({ invoices: [] }), { status: 200 });
      }
      if (path.endsWith('/invoices/preview')) {
        return new Response(
          JSON.stringify({
            calculation: {
              supplyType: 'INTRA_STATE',
              serviceValuePaise: 2500000,
              discountPaise: 0,
              taxableValuePaise: 2500000,
              cgstPaise: 225000,
              sgstPaise: 225000,
              igstPaise: 0,
              gstAmountPaise: 450000,
              roundingAdjustmentPaise: 0,
              grossInvoiceAmountPaise: 2950000,
              tdsDeductionPaise: 250000,
              tdsCreditReceivablePaise: 250000,
              netPayablePaise: 2700000,
              isSupplyTypeOverridden: false,
              tds: { tdsSection: '194J', rateBps: 1000 },
            },
          }),
          { status: 200 }
        );
      }
      if (path.endsWith('/invoices') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ invoice: { id: 10, invoice_number: 'SFS-2026-27-0001' } }),
          { status: 201 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const clients: Client[] = [
      {
        id: 1,
        business_id: 1,
        name: 'Example Client Pvt Ltd',
        email: null,
        phone: null,
        billing_address: 'Mumbai',
        shipping_address: null,
        state_code: '27',
        state_name: 'Maharashtra',
        pan: 'AAAAA0000A',
        gstin: '27AAAAA0000A1Z5',
        gst_treatment: 'REGISTERED',
        default_gst_rate_id: null,
        default_tds_rule_id: null,
        tds_override_mode: null,
        preferred_bank_account_id: 1,
        is_active: 1,
      },
    ];
    const services: ServiceItem[] = [
      {
        id: 1,
        business_id: 1,
        name: 'Consultant Charges',
        description: null,
        item_kind: 'SERVICE',
        sac_code: '998314',
        default_unit_price_paise: 100000,
        gst_rate_id: 1,
        gst_taxability: 'TAXABLE',
        is_active: 1,
      },
      {
        id: 2,
        business_id: 1,
        name: 'Retainer / Advisory Fee',
        description: null,
        item_kind: 'SERVICE',
        sac_code: '998311',
        default_unit_price_paise: 3000000,
        gst_rate_id: 1,
        gst_taxability: 'TAXABLE',
        is_active: 1,
      },
    ];
    const gstRates: GstRate[] = [
      {
        id: 1,
        business_id: 1,
        name: 'GST 18%',
        rate_bps: 1800,
        cgst_bps: 900,
        sgst_bps: 900,
        igst_bps: 1800,
        sac_code: '998314',
        taxability_type: 'TAXABLE',
        effective_from: '2025-04-01',
        effective_to: null,
        is_default: 1,
        is_active: 1,
      },
    ];
    const tdsRules: TdsRule[] = [];
    const bankAccounts: BankAccountPublic[] = [
      {
        id: 1,
        business_id: 1,
        account_holder: 'Sample Studio',
        bank_name: 'Example Bank',
        masked_account_number: 'XXXX1234',
        account_number_last4: '1234',
        ifsc: 'EXMP0000001',
        branch: null,
        account_type: 'CURRENT',
        upi_id: null,
        swift_bic: null,
        currency: 'INR',
        payment_instructions: null,
        is_default: 1,
        is_active: 1,
        created_at: '2026-04-01',
        updated_at: '2026-04-01',
      },
    ];
    const templates: InvoiceTemplate[] = [];

    const onRefresh = vi.fn();
    const { container } = renderWithProviders(
      <InvoicesTab
        businessId={1}
        businessName="Sample Studio"
        clients={clients}
        services={services}
        gstRates={gstRates}
        tdsRules={tdsRules}
        bankAccounts={bankAccounts}
        templates={templates}
        onRefresh={onRefresh}
      />
    );

    const newInvBtns = await screen.findAllByRole('button', { name: /new invoice/i });
    fireEvent.click(newInvBtns[0]);
    expect(await screen.findByText(/new tax invoice/i)).toBeInTheDocument();

    // Consultant Charges defaults to 30 days @ per-day rate
    const daysInput = screen.getByLabelText('Days') as HTMLInputElement;
    const rateInput = screen.getByLabelText('Per-Day Rate (₹/day)') as HTMLInputElement;
    expect(daysInput.value).toBe('30');
    expect(rateInput.value).toBe('1000.00');
    expect(screen.getByText(/30 days ×/)).toHaveTextContent('30 days × ₹1,000.00/day = ₹30,000.00');

    fireEvent.change(daysInput, { target: { value: '22' } });
    expect(screen.getByText(/22 days ×/)).toBeInTheDocument();
    expect(screen.getByText(/₹22,000\.00/)).toBeInTheDocument();

    // Switching to another service preset resets back to Quantity = 1
    fireEvent.change(screen.getByLabelText('Service / Expense Preset'), { target: { value: '2' } });
    expect((screen.getByLabelText('Quantity') as HTMLInputElement).value).toBe('1');
    fireEvent.change(screen.getByLabelText('Service / Expense Preset'), { target: { value: '1' } });
    expect((screen.getByLabelText('Days') as HTMLInputElement).value).toBe('30');

    await assertAccessible(container);

    fireEvent.click(screen.getByRole('button', { name: /create & issue invoice/i }));
    fireEvent.click(await screen.findByRole('button', { name: 'Create & issue' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/businesses/1/invoices',
        expect.objectContaining({ method: 'POST' })
      )
    );
  });

  it('InvoiceListSection opens and submits payment recording modal', async () => {
    const sampleInvoice: InvoiceSummaryRow = {
      id: 42,
      invoice_number: 'SFS-2026-27-0001',
      invoice_date: '2026-06-01',
      financial_year: '2026-27',
      client_name: 'Example Client Pvt Ltd',
      place_of_supply_state_name: 'Maharashtra',
      supply_type: 'INTRA_STATE',
      taxable_value_paise: 1000000,
      gst_amount_paise: 180000,
      gross_invoice_amount_paise: 1180000,
      tds_deduction_paise: 100000,
      tds_section: '194J',
      net_payable_paise: 1080000,
      actual_cash_received_paise: 0,
      tds_credit_receivable_paise: 100000,
      remaining_balance_paise: 1080000,
      status: 'ISSUED',
    };

    const onSubmitPayment = vi.fn((e: React.FormEvent) => e.preventDefault());
    const { container } = renderWithProviders(
      <InvoiceListSection
        businessId={1}
        invoices={[sampleInvoice]}
        bankAccounts={[]}
        searchQuery=""
        onSearchChange={() => {}}
        statusFilter="ALL"
        onStatusFilterChange={() => {}}
        onNewInvoice={() => {}}
        onModifyInvoice={() => {}}
        onError={() => {}}
        payInvoice={sampleInvoice}
        payAmount="10800"
        payDate="2026-06-15"
        payBankId=""
        payMode="NEFT"
        payRef="UTR-001"
        onOpenPaymentModal={() => {}}
        onClosePaymentModal={() => {}}
        onPayAmountChange={() => {}}
        onPayDateChange={() => {}}
        onPayBankIdChange={() => {}}
        onPayModeChange={() => {}}
        onPayRefChange={() => {}}
        onSubmitPayment={onSubmitPayment}
      />
    );

    await assertAccessible(container);
    expect(screen.getByText(/record payment/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /allocate payment/i }));
    expect(onSubmitPayment).toHaveBeenCalledTimes(1);
  });

  it('AboutLegalSection supports in-app check, download progress, and restart-to-install', async () => {
    let listener: ((state: NativeUpdaterStateDTO) => void) | null = null;
    const baseState: NativeUpdaterStateDTO = {
      supported: true,
      isPortable: false,
      phase: 'idle',
      currentVersion: '1.0.1',
      latestVersion: null,
      releaseName: null,
      releaseNotes: null,
      progressPercent: null,
      bytesPerSecond: null,
      transferredBytes: null,
      totalBytes: null,
      message: 'Ready to check for updates.',
      releaseUrl: 'https://github.com/sanjyotagureddy/freelance-invoicing/releases',
      checkedAt: null,
    };

    const checkForUpdates = vi.fn(async () => {
      const next: NativeUpdaterStateDTO = {
        ...baseState,
        phase: 'available',
        latestVersion: '1.0.2',
        releaseName: 'v1.0.2',
        message: 'Version v1.0.2 is available (currently running v1.0.1).',
      };
      listener?.(next);
      return next;
    });
    const downloadUpdate = vi.fn(async () => {
      const downloaded: NativeUpdaterStateDTO = {
        ...baseState,
        phase: 'downloaded',
        latestVersion: '1.0.2',
        progressPercent: 100,
        message: 'Lekhyra v1.0.2 is downloaded and ready. Restart to install.',
      };
      listener?.(downloaded);
      return downloaded;
    });
    const installUpdate = vi.fn(async () => {});

    window.desktopApp = {
      isElectron: true,
      platform: 'win32',
      canSelfUpdate: true,
      chooseDirectory: async () => null,
      chooseBackupFile: async () => null,
      saveDatabaseDialog: async () => null,
      exportDatabaseToPath: async () => '',
      openPath: async () => '',
      getUpdateState: async () => baseState,
      checkForUpdates,
      downloadUpdate,
      installUpdate,
      onUpdateStateChange: (cb) => {
        listener = cb;
        return () => {
          listener = null;
        };
      },
    };

    const { container } = renderWithProviders(<AboutLegalSection onOpenLegalDoc={() => {}} />);
    await assertAccessible(container);

    fireEvent.click(screen.getByRole('button', { name: /check for updates/i }));
    await waitFor(() => expect(checkForUpdates).toHaveBeenCalledTimes(1));
    await screen.findByRole('button', { name: /download & install update/i });

    fireEvent.click(screen.getByRole('button', { name: /download & install update/i }));
    await waitFor(() => expect(downloadUpdate).toHaveBeenCalledTimes(1));
    await screen.findByRole('button', { name: /restart & install v1\.0\.2/i });

    fireEvent.click(screen.getByRole('button', { name: /restart & install v1\.0\.2/i }));
    await waitFor(() => expect(installUpdate).toHaveBeenCalledTimes(1));
  });

  it('Dialog guards unsaved changes on Escape, ignores backdrop click by default, and restores focus', async () => {
    function Harness() {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Dirty Modal
          </button>
          <Dialog open={open} onOpenChange={setOpen} labelledBy="dirty-dlg-title" dirty={true}>
            <DialogHeader
              titleId="dirty-dlg-title"
              title="Edit Test Form"
              onClose={() => setOpen(false)}
            />
            <DialogBody>
              <input aria-label="Sample Field" defaultValue="edited" />
            </DialogBody>
          </Dialog>
        </div>
      );
    }

    renderWithProviders(<Harness />);
    const trigger = screen.getByRole('button', { name: /open dirty modal/i });
    trigger.focus();
    fireEvent.click(trigger);

    await screen.findByRole('dialog');
    fireEvent.keyDown(window, { key: 'Escape' });
    await screen.findByRole('alertdialog');

    fireEvent.click(screen.getByRole('button', { name: /keep editing/i }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    await screen.findByRole('alertdialog');
    fireEvent.click(screen.getByRole('button', { name: /discard changes/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(document.activeElement).toBe(trigger);
  });

  it('TabsList links aria-controls to TabsPanel and supports arrow-key navigation', async () => {
    function TabsHarness() {
      const [tab, setTab] = React.useState<'one' | 'two'>('one');
      return (
        <div>
          <TabsList
            baseId="test-tabs"
            value={tab}
            onChange={setTab}
            items={[
              { id: 'one', label: 'First Tab' },
              { id: 'two', label: 'Second Tab' },
            ]}
          />
          <TabsPanel baseId="test-tabs" id={tab}>
            <div>Panel {tab}</div>
          </TabsPanel>
        </div>
      );
    }

    const { container } = renderWithProviders(<TabsHarness />);
    await assertAccessible(container);

    const first = screen.getByRole('tab', { name: /first tab/i });
    const panel = screen.getByRole('tabpanel');
    expect(first.getAttribute('aria-controls')).toBe(panel.id);

    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(screen.getByText('Panel two')).toBeInTheDocument();
  });

  it('LoginPage renders inline field-level errors from C6 validation responses', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: 'Validation failed: username: Invalid username',
          code: 'VALIDATION_ERROR',
          fields: [
            { field: 'username', message: 'Invalid username format' },
            { field: 'password', message: 'Password is required' },
          ],
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      )
    );

    renderWithProviders(<LoginPage onLogin={() => {}} />);
    fireEvent.change(screen.getByLabelText(/username/i), { target: { value: 'a' } });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'b' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in locally/i }));

    await screen.findByText('Invalid username format');
    expect(screen.getByText('Password is required')).toBeInTheDocument();
  });

  it('InvoiceLineItemsSection computes fuel sub-item amount from Distance (km) and Rs/km rate', async () => {
    const fuelService: ServiceItem = {
      id: 9,
      business_id: 1,
      name: 'Fuel & Mileage Expense (Petrol / Diesel / CNG)',
      description: 'Fuel reimbursement',
      item_kind: 'EXPENSE',
      sac_code: '996411',
      default_unit_price_paise: 1200,
      gst_rate_id: null,
      gst_taxability: 'NON_GST',
      is_active: 1,
      created_at: '2026-04-01',
      updated_at: '2026-04-01',
    };

    function FuelHarness() {
      const [lines, setLines] = React.useState<LineDraft[]>([
        {
          ...defaultLineDraft(),
          serviceId: '9',
          itemKind: 'EXPENSE',
          description: fuelService.name,
          unitPrice: '12.00',
        },
      ]);
      return (
        <InvoiceLineItemsSection
          businessId={1}
          lines={lines}
          services={[fuelService]}
          gstRates={[]}
          onSetLines={setLines}
          onOpenRatesModal={() => {}}
          onRefresh={() => {}}
          onMessage={() => {}}
        />
      );
    }

    renderWithProviders(<FuelHarness />);
    expect(screen.getByLabelText('Distance (km)')).toBeInTheDocument();
    expect(screen.getByLabelText('Rate (₹/km)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /add sub-item/i }));
    const labelInput = screen.getByLabelText('Line 1 sub-item 1');
    const fuelSelect = screen.getByLabelText('Line 1 sub-item 1 fuel type');
    const distanceInput = screen.getByLabelText('Line 1 sub-item 1 distance in km');
    const rateInput = screen.getByLabelText('Line 1 sub-item 1 rate per km');
    const amountInput = screen.getByLabelText('Line 1 sub-item 1 amount');

    expect((rateInput as HTMLInputElement).value).toBe('12.00');
    fireEvent.change(labelInput, { target: { value: 'Client site visit' } });
    fireEvent.change(fuelSelect, { target: { value: 'PETROL' } });
    fireEvent.change(distanceInput, { target: { value: '42.5' } });

    expect((amountInput as HTMLInputElement).value).toBe('510.00');
    expect((screen.getByLabelText('Line Total (₹, Auto)') as HTMLInputElement).value).toBe(
      '510.00'
    );
  });

  it('ThemeSwitcher supports all five 60-30-10 themes, toggles dark only on Graphite, and passes axe check', async () => {
    window.localStorage.removeItem('lekhyra_theme');
    const { container } = renderWithProviders(<ThemeSwitcher />);
    expect(document.documentElement.dataset.theme).toBe('forest');
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    const trigger = screen.getByRole('button', { name: /change color theme/i });
    await assertAccessible(container);

    fireEvent.click(trigger);
    await assertAccessible(container);

    for (const [labelRe, expectedId, expectedDark] of [
      [/^Ocean$/i, 'ocean', false],
      [/^Plum$/i, 'plum', false],
      [/^Sand$/i, 'sand', false],
      [/^Graphite$/i, 'graphite', true],
      [/^Forest$/i, 'forest', false],
    ] as const) {
      if (!screen.queryByRole('button', { name: labelRe })) {
        fireEvent.click(trigger);
      }
      fireEvent.click(screen.getByRole('button', { name: labelRe }));
      expect(document.documentElement.dataset.theme).toBe(expectedId);
      expect(document.documentElement.classList.contains('dark')).toBe(expectedDark);
      expect(window.localStorage.getItem('lekhyra_theme')).toBe(expectedId);
    }
  });

  it('ThemeProvider migrates legacy sage/sky/peach/unknown preferences cleanly', () => {
    expect(normalizeThemePreference('sage')).toBe('forest');
    expect(normalizeThemePreference('sky')).toBe('ocean');
    expect(normalizeThemePreference('peach')).toBe('plum');
    expect(normalizeThemePreference('something-old')).toBe('forest');
    expect(normalizeThemePreference(null)).toBe('forest');

    window.localStorage.setItem('lekhyra_theme', 'peach');
    renderWithProviders(<ThemeSwitcher />);
    expect(document.documentElement.dataset.theme).toBe('plum');
    expect(window.localStorage.getItem('lekhyra_theme')).toBe('plum');
  });

  it('keeps display preferences isolated between users', async () => {
    function PreferenceHarness() {
      const { theme, setTheme, setPreferenceUserId } = useTheme();
      return (
        <div>
          <span data-testid="active-theme">{theme}</span>
          <button onClick={() => setPreferenceUserId(1)}>User 1</button>
          <button onClick={() => setPreferenceUserId(2)}>User 2</button>
          <button onClick={() => setTheme('ocean')}>Use Ocean</button>
        </div>
      );
    }

    render(
      <ThemeProvider>
        <PreferenceHarness />
      </ThemeProvider>
    );

    fireEvent.click(screen.getByText('User 1'));
    fireEvent.click(screen.getByText('Use Ocean'));
    await waitFor(() => expect(localStorage.getItem('lekhyra_theme_user_1')).toBe('ocean'));

    fireEvent.click(screen.getByText('User 2'));
    expect(screen.getByTestId('active-theme')).toHaveTextContent('forest');
    fireEvent.click(screen.getByText('User 1'));
    expect(screen.getByTestId('active-theme')).toHaveTextContent('ocean');
  });

  it('DisplayPreferencesSection previews all 5 themes and switches cleanly with no axe issues', async () => {
    window.localStorage.setItem('lekhyra_theme', 'forest');
    const { container } = renderWithProviders(<DisplayPreferencesSection />);
    await assertAccessible(container);

    fireEvent.click(screen.getByRole('button', { name: /browse themes/i }));
    const graphiteCard = screen.getByRole('radio', { name: /Graphite/i });
    fireEvent.click(graphiteCard);
    expect(document.documentElement.dataset.theme).toBe('graphite');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(graphiteCard).toHaveAttribute('aria-checked', 'true');
  });

  it('DensitySwitcher defaults to compact and persists a larger density', async () => {
    renderWithProviders(<DensitySwitcher />);
    expect(document.documentElement.dataset.density).toBe('compact');
    fireEvent.click(screen.getByRole('button', { name: 'Comfortable display density' }));
    expect(document.documentElement.dataset.density).toBe('comfortable');
    expect(window.localStorage.getItem('lekhyra_density')).toBe('comfortable');
  });

  it('Design system showcase renders the shared light components accessibly', async () => {
    const { container } = renderWithProviders(<DesignSystemPage />);

    expect(screen.getByRole('heading', { name: 'Lekhyra Design System' })).toBeInTheDocument();
    expect(screen.getByRole('search', { name: 'Filters' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Choose invoice date calendar' })
    ).toBeInTheDocument();
    const monthTrigger = screen.getByRole('button', { name: 'Choose billing month' });
    expect(monthTrigger).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open confirmation' })).toBeInTheDocument();
    expect(screen.getAllByRole('status', { name: 'Loading' })).toHaveLength(1);
    await assertAccessible(container);

    fireEvent.click(monthTrigger);
    expect(screen.getByRole('dialog', { name: 'Choose month' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mar' }));
    expect(monthTrigger).toHaveTextContent(/Mar \d{4}/);

    const onMonthChange = vi.fn();
    renderWithProviders(
      <Input
        type="month"
        aria-label="Input month wrapper"
        value="2026-04"
        onChange={onMonthChange}
      />
    );
    expect(screen.getByRole('button', { name: 'Input month wrapper' })).toHaveTextContent(
      'Apr 2026'
    );
  });

  it('FirstRunSetupPage supports restoring an existing backup directly and passes axe check', async () => {
    const chooseBackupFile = vi.fn(async () => 'C:\\Backups\\Lekhyra-2026.db');
    window.desktopApp = {
      isElectron: true,
      platform: 'win32',
      apiSecret: 'secret-restore-test',
      canSelfUpdate: false,
      chooseDirectory: vi.fn(async () => null),
      chooseBackupFile,
      exportDatabase: vi.fn(async () => null),
      openPath: vi.fn(async () => ''),
    };

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          restored: true,
          needsSetup: false,
          result: { warning: null },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const onRestored = vi.fn();

    const { container } = renderWithProviders(
      <FirstRunSetupPage
        hasExistingBusinesses={false}
        requiresSetupCode={false}
        onComplete={() => {}}
        onRestored={onRestored}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /restore backup/i }));
    await screen.findByText(/restore existing workspace/i);
    await assertAccessible(container);

    fireEvent.click(screen.getByRole('button', { name: /browse/i }));
    await waitFor(() => expect(chooseBackupFile).toHaveBeenCalledTimes(1));

    fireEvent.change(screen.getByLabelText(/recovery code/i), {
      target: { value: 'LEKHYRA-KEY-TEST' },
    });
    fireEvent.click(screen.getByRole('button', { name: /restore backup & continue to sign in/i }));

    await waitFor(() => expect(onRestored).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/setup-restore',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('AppLockScreen unlocks via Quick PIN and passes axe accessibility check', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          user: {
            id: 1,
            username: 'admin',
            fullName: 'Owner',
            role: 'admin',
            isActive: true,
            mustChangePassword: false,
            hasPin: true,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const onUnlocked = vi.fn();

    const { container } = renderWithProviders(
      <AppLockScreen
        user={{
          id: 1,
          username: 'admin',
          fullName: 'Owner',
          role: 'admin',
          isActive: true,
          mustChangePassword: false,
          hasPin: true,
        }}
        onUnlocked={onUnlocked}
        onLogout={() => {}}
      />
    );

    await assertAccessible(container);

    fireEvent.change(screen.getByLabelText(/quick pin/i), { target: { value: '4829' } });
    fireEvent.click(screen.getByRole('button', { name: /unlock workspace/i }));

    await waitFor(() => expect(onUnlocked).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/unlock',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ pin: '4829' }),
      })
    );
  });

  it('ClientsSection supports contacts, tags, internal notes, and tag filtering with no axe issues', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ id: 99 }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const sampleClients: Client[] = [
      {
        id: 1,
        business_id: 1,
        name: 'Alpha Retainer',
        email: 'ap@alpha.in',
        phone: null,
        billing_address: 'Mumbai',
        state_code: '27',
        state_name: 'Maharashtra',
        pan: null,
        gstin: null,
        gst_treatment: 'UNREGISTERED',
        default_gst_rate_id: null,
        default_tds_rule_id: null,
        tds_override_mode: null,
        preferred_bank_account_id: null,
        notes: 'Prefers email PDF',
        tags: ['Retainer'],
        contacts: [
          {
            name: 'Priya',
            role_title: 'Finance',
            email: 'ap@alpha.in',
            phone: null,
            is_primary: true,
          },
        ],
        is_active: 1,
      },
      {
        id: 2,
        business_id: 1,
        name: 'Beta One-Off',
        email: null,
        phone: null,
        billing_address: 'Pune',
        state_code: '27',
        state_name: 'Maharashtra',
        pan: null,
        gstin: null,
        gst_treatment: 'UNREGISTERED',
        default_gst_rate_id: null,
        default_tds_rule_id: null,
        tds_override_mode: null,
        preferred_bank_account_id: null,
        notes: null,
        tags: ['Ad-hoc'],
        contacts: [],
        is_active: 1,
      },
    ];

    const { container } = renderWithProviders(
      <ClientsSection
        businessId={1}
        clients={sampleClients}
        gstRates={[]}
        tdsRules={[]}
        bankAccounts={[]}
        onRefresh={() => {}}
        onMessage={() => {}}
      />
    );

    await assertAccessible(container);

    // Filter directory by tag
    fireEvent.click(screen.getByRole('button', { name: 'Retainer' }));
    expect(screen.getByText('Alpha Retainer')).toBeInTheDocument();
    expect(screen.queryByText('Beta One-Off')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByText('Beta One-Off')).toBeInTheDocument();

    // Open Add Client modal and fill client with additional contact, tag, and internal note
    fireEvent.click(screen.getByRole('button', { name: /add client/i }));
    fireEvent.change(screen.getByLabelText(/client name/i), { target: { value: 'Gamma Co' } });
    fireEvent.change(screen.getByLabelText(/billing address/i), {
      target: { value: 'Bengaluru' },
    });
    fireEvent.click(screen.getByRole('button', { name: /add contact/i }));
    fireEvent.change(screen.getByLabelText(/contact name/i), { target: { value: 'Kiran Rao' } });
    fireEvent.change(screen.getByLabelText(/customer tags/i), { target: { value: 'Enterprise' } });
    fireEvent.click(screen.getByRole('button', { name: /add tag/i }));
    fireEvent.change(screen.getByLabelText(/internal notes/i), {
      target: { value: 'Always quote PO number' },
    });

    const addButtons = screen.getAllByRole('button', { name: /add client/i });
    fireEvent.click(addButtons[addButtons.length - 1]);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [, init] = fetchMock.mock.calls[0];
    const sent = JSON.parse(String(init?.body));
    expect(sent.tags).toEqual(['Enterprise']);
    expect(sent.notes).toBe('Always quote PO number');
    expect(sent.contacts).toHaveLength(1);
    expect(sent.contacts[0].name).toBe('Kiran Rao');
  });

  it('InvoiceDetailModal shows Duplicate, Bill Next Month, Create Credit Note, and Payment Receipt actions (F1, F6, F11)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          invoice: {
            id: 10,
            invoice_number: 'INV-2026-27-0010',
            document_type: 'INVOICE',
            invoice_date: '2026-06-01',
            financial_year: '2026-27',
            status: 'PARTIALLY_PAID',
            client_name: 'Acme Retainer',
            client_address: 'Mumbai',
            client_gstin: '27AAAAA0000A1Z5',
            client_pan: 'AAAAA0000A',
            place_of_supply_state_name: 'Maharashtra',
            place_of_supply_state_code: '27',
            service_value_paise: 1000000,
            discount_paise: 0,
            taxable_value_paise: 1000000,
            gst_amount_paise: 180000,
            rounding_adjustment_paise: 0,
            gross_invoice_amount_paise: 1180000,
            tds_deduction_paise: 0,
            net_payable_paise: 1180000,
            actual_cash_received_paise: 500000,
            remaining_balance_paise: 680000,
            digitally_signed: 0,
            revision_number: 0,
          },
          items: [],
          taxDetails: {
            gst_enabled: 1,
            supply_type: 'INTRA_STATE',
            cgst_paise: 90000,
            sgst_paise: 90000,
            igst_paise: 0,
          },
          tdsDetails: { tds_applicable: 0 },
          payments: [
            {
              id: 77,
              payment_date: '2026-06-05',
              payment_mode: 'NEFT',
              bank_name: 'HDFC',
              account_number_last4: '1234',
              reference_number: 'UTR777',
              amount_paise: 500000,
              is_reversed: 0,
            },
          ],
          revisions: [],
          bankAccount: null,
          signatureVerification: null,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const onDuplicateInvoice = vi.fn();
    const onBillNextMonth = vi.fn();
    const onCreateCreditNote = vi.fn();

    renderWithProviders(
      <InvoiceDetailModal
        businessId={1}
        invoiceId={10}
        onClose={() => {}}
        onUpdated={() => {}}
        onDuplicateInvoice={onDuplicateInvoice}
        onBillNextMonth={onBillNextMonth}
        onCreateCreditNote={onCreateCreditNote}
      />
    );

    await screen.findByText(/INV-2026-27-0010/i);
    expect(screen.getByRole('button', { name: /receipt/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /duplicate/i }));
    fireEvent.click(screen.getByRole('button', { name: /bill next month/i }));
    fireEvent.click(screen.getByRole('button', { name: /create credit note/i }));

    expect(onDuplicateInvoice).toHaveBeenCalledWith(10);
    expect(onBillNextMonth).toHaveBeenCalledWith(10);
    expect(onCreateCreditNote).toHaveBeenCalledWith(10);
  });

  it('QuotesSection converts quote to invoice and passes axe check (F3)', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            quotes: [
              {
                id: 5,
                business_id: 1,
                client_id: 2,
                client_name: 'Orion Designs',
                template_id: null,
                bank_account_id: null,
                quote_number: 'PI-2026-27-0001',
                quote_type: 'PROFORMA',
                status: 'ACCEPTED',
                quote_date: '2026-06-10',
                valid_until: '2026-07-10',
                place_of_supply_state_code: '27',
                place_of_supply_state_name: 'Maharashtra',
                taxable_value_paise: 1000000,
                gst_amount_paise: 180000,
                gross_amount_paise: 1180000,
                tds_amount_paise: 0,
                net_payable_paise: 1180000,
                payload_json: '{}',
                notes: null,
                converted_invoice_id: null,
                converted_invoice_number: null,
                converted_at: null,
                created_at: '2026-06-10',
                updated_at: '2026-06-10',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            quote: { id: 5, status: 'CONVERTED', converted_invoice_id: 88 },
            invoice: { id: 88, invoice_number: 'INV-2026-27-0088' },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ quotes: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const onConverted = vi.fn();
    const { container } = renderWithProviders(
      <QuotesSection
        businessId={1}
        onNewQuoteInBuilder={() => {}}
        onConvertedToInvoice={onConverted}
      />
    );

    await screen.findByText('PI-2026-27-0001');
    await assertAccessible(container);

    fireEvent.click(screen.getByRole('button', { name: /convert & issue/i }));
    await waitFor(() => expect(onConverted).toHaveBeenCalledWith(88, 'INV-2026-27-0088', 'ISSUED'));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/businesses/1/quotes/5/convert',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('RecurringSection triggers run-due draft generation and passes axe check (F2)', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            recurringInvoices: [
              {
                id: 9,
                business_id: 1,
                client_id: 2,
                client_name: 'Orbit Cloud',
                template_id: null,
                bank_account_id: null,
                title: 'Monthly DevOps Retainer',
                frequency: 'MONTHLY',
                start_date: '2026-05-01',
                next_run_date: '2026-06-01',
                last_run_date: '2026-05-01',
                end_date: null,
                due_days: 15,
                auto_issue: 0,
                payload_json: '{}',
                estimated_gross_paise: 5900000,
                notes: null,
                is_active: 1,
                created_at: '2026-05-01',
                updated_at: '2026-05-01',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            count: 1,
            generated: [
              {
                recurringId: 9,
                title: 'Monthly DevOps Retainer',
                invoiceId: 101,
                invoiceNumber: 'DRAFT-2026-27-0001',
                runDate: '2026-06-01',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ recurringInvoices: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const onDraftsGenerated = vi.fn();
    const { container } = renderWithProviders(
      <RecurringSection
        businessId={1}
        onNewScheduleInBuilder={() => {}}
        onDraftsGenerated={onDraftsGenerated}
      />
    );

    await screen.findByText('Monthly DevOps Retainer');
    await assertAccessible(container);

    fireEvent.click(screen.getByRole('button', { name: /generate due drafts now/i }));
    await waitFor(() => expect(onDraftsGenerated).toHaveBeenCalledWith(1));
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/businesses/1/recurring-invoices/run-due',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('DashboardPage renders 5 clickable KPIs, dynamic attention items, date range switching, and passes axe', async () => {
    const mockStats = {
      businessId: 1,
      periodFrom: '2026-04-01',
      periodTo: '2027-03-31',
      clientCount: 2,
      serviceCount: 1,
      bankAccountCount: 1,
      remainingBalancePaise: 5400000,
      openInvoiceCount: 2,
      overdueCount: 1,
      overdueAmountPaise: 1400000,
      grossInvoicedPaise: 11800000,
      gstCollectedPaise: 1800000,
      cashReceivedPaise: 5400000,
      invoiceCount: 3,
      draftCount: 1,
      draftAmountPaise: 2500000,
      tdsCreditReceivablePaise: 1000000,
      tdsPendingReconciliationCount: 2,
      tdsPendingAmountPaise: 600000,
      recentInvoices: [
        {
          id: 42,
          invoice_number: 'INV-2026-27-0001',
          invoice_date: '2026-05-10',
          due_date: '2026-05-25',
          client_name: 'Kaveri Systems',
          gross_invoice_amount_paise: 5900000,
          tds_deduction_paise: 500000,
          net_payable_paise: 5400000,
          remaining_balance_paise: 1400000,
          status: 'PARTIALLY_PAID',
        },
      ],
    };

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ stats: mockStats }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    );

    const onNavigate = vi.fn();
    const onNavigatePath = vi.fn();
    const onOpenInvoice = vi.fn();

    const { container } = renderWithProviders(
      <DashboardPage
        business={{
          id: 1,
          name: 'Lekhyra Studio',
          legal_name: 'Lekhyra Studio LLP',
          state_code: '27',
          address: 'Pune',
          invoice_prefix: 'INV',
          next_invoice_seq: 1,
          seq_padding: 4,
          is_active: 1,
          created_at: '2026-04-01',
          updated_at: '2026-04-01',
        }}
        backupConfigured={false}
        userRole="admin"
        onNavigate={onNavigate}
        onNavigatePath={onNavigatePath}
        onOpenInvoice={onOpenInvoice}
      />
    );

    await screen.findByText('Outstanding Receivables');
    expect(screen.getByText('Lekhyra Studio')).toBeTruthy();
    expect(screen.getByText(/Client-deducted TDS awaiting Form 16A match/i)).toBeTruthy();
    expect(screen.getByText('Overdue Invoices')).toBeTruthy();
    expect(screen.getByText('Drafts Awaiting Issue')).toBeTruthy();
    expect(screen.getByText('Backup Folder Not Configured')).toBeTruthy();

    await assertAccessible(container);

    // Clickable KPI navigation
    fireEvent.click(screen.getByRole('button', { name: /outstanding receivables/i }));
    expect(onNavigatePath).toHaveBeenCalledWith('/invoices?status=OPEN');

    fireEvent.click(screen.getByRole('button', { name: /draft invoices/i }));
    expect(onNavigatePath).toHaveBeenCalledWith('/invoices?status=DRAFT');

    fireEvent.click(screen.getByRole('button', { name: /tds pending/i }));
    expect(onNavigatePath).toHaveBeenCalledWith('/tax/tds');

    // Click recent invoice opens invoice detail
    fireEvent.click(screen.getByRole('button', { name: 'INV-2026-27-0001' }));
    expect(onOpenInvoice).toHaveBeenCalledWith(42);

    // Switch preset to All Time removes date bounds on API call
    fireEvent.click(screen.getByRole('button', { name: 'All Time' }));
    await waitFor(() => {
      const urls = fetchMock.mock.calls.map((c) => String(c[0]));
      expect(urls.some((u) => u === '/api/businesses/1/dashboard')).toBe(true);
    });
  });

  it('InvoiceListSection supports OPEN status filter covering ISSUED and PARTIALLY_PAID', async () => {
    const sampleInvoices: InvoiceSummaryRow[] = [
      {
        id: 1,
        client_id: 10,
        invoice_number: 'INV-001',
        invoice_date: '2026-05-01',
        financial_year: '2026-27',
        client_name: 'Alpha Co',
        place_of_supply_state_name: 'Maharashtra',
        supply_type: 'INTRA_STATE',
        taxable_value_paise: 100000,
        gst_amount_paise: 18000,
        gross_invoice_amount_paise: 118000,
        tds_deduction_paise: 0,
        tds_section: null,
        net_payable_paise: 118000,
        actual_cash_received_paise: 0,
        tds_credit_receivable_paise: 0,
        remaining_balance_paise: 118000,
        status: 'ISSUED',
      },
      {
        id: 2,
        client_id: 10,
        invoice_number: 'INV-002',
        invoice_date: '2026-05-05',
        financial_year: '2026-27',
        client_name: 'Beta Co',
        place_of_supply_state_name: 'Maharashtra',
        supply_type: 'INTRA_STATE',
        taxable_value_paise: 100000,
        gst_amount_paise: 18000,
        gross_invoice_amount_paise: 118000,
        tds_deduction_paise: 0,
        tds_section: null,
        net_payable_paise: 118000,
        actual_cash_received_paise: 50000,
        tds_credit_receivable_paise: 0,
        remaining_balance_paise: 68000,
        status: 'PARTIALLY_PAID',
      },
      {
        id: 3,
        client_id: 10,
        invoice_number: 'INV-003',
        invoice_date: '2026-05-08',
        financial_year: '2026-27',
        client_name: 'Gamma Co',
        place_of_supply_state_name: 'Maharashtra',
        supply_type: 'INTRA_STATE',
        taxable_value_paise: 100000,
        gst_amount_paise: 18000,
        gross_invoice_amount_paise: 118000,
        tds_deduction_paise: 0,
        tds_section: null,
        net_payable_paise: 118000,
        actual_cash_received_paise: 118000,
        tds_credit_receivable_paise: 0,
        remaining_balance_paise: 0,
        status: 'PAID',
      },
    ];

    renderWithProviders(
      <InvoiceListSection
        businessId={1}
        invoices={sampleInvoices}
        bankAccounts={[]}
        searchQuery=""
        onSearchChange={() => {}}
        statusFilter="OPEN"
        onStatusFilterChange={() => {}}
        onNewInvoice={() => {}}
        onModifyInvoice={() => {}}
        onError={() => {}}
        payInvoice={null}
        payAmount=""
        payDate="2026-05-10"
        payBankId=""
        payMode="NEFT"
        payRef=""
        onOpenPaymentModal={() => {}}
        onClosePaymentModal={() => {}}
        onPayAmountChange={() => {}}
        onPayDateChange={() => {}}
        onPayBankIdChange={() => {}}
        onPayModeChange={() => {}}
        onPayRefChange={() => {}}
        onSubmitPayment={() => {}}
      />
    );

    expect(screen.getByText('INV-001')).toBeTruthy();
    expect(screen.getByText('INV-002')).toBeTruthy();
    expect(screen.queryByText('INV-003')).toBeNull();
  });

  it('ReceivablesPage renders KPIs, empty states, and tabs without crashing and passes axe', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/receivables')) {
        return new Response(
          JSON.stringify({
            receivables: {
              totalOutstandingPaise: 1180000,
              openInvoiceCount: 1,
              overduePaise: 1180000,
              overdueInvoiceCount: 1,
              dueSoonPaise: 0,
              dueSoonInvoiceCount: 0,
              unappliedCreditPaise: 0,
              invoices: [],
              clients: [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ payments: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const { container } = renderWithProviders(
      <ReceivablesPage
        business={{
          id: 1,
          name: 'Lekhyra Studio',
          legal_name: 'Lekhyra Studio LLP',
          state_code: '27',
          address: 'Pune',
          invoice_prefix: 'INV',
          next_invoice_seq: 1,
          seq_padding: 4,
          is_active: 1,
          created_at: '2026-04-01',
          updated_at: '2026-04-01',
        }}
        clients={[]}
        bankAccounts={[]}
        canWrite={true}
        onOpenInvoice={() => {}}
      />
    );

    await screen.findByText('Payments & Receivables');
    expect(screen.getByText('Total Outstanding')).toBeTruthy();
    expect(screen.getByText('No matching outstanding invoices')).toBeTruthy();
    await assertAccessible(container);
  });
});
