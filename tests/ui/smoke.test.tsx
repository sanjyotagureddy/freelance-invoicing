import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { ThemeProvider } from '../../src/lib/theme';
import { ToastProvider } from '../../src/lib/toast';
import { LoginPage } from '../../src/pages/LoginPage';
import { FirstRunSetupPage } from '../../src/pages/FirstRunSetupPage';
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
import { ThemeSwitcher } from '../../src/components/ThemeSwitcher';
import { Dialog, DialogBody, DialogHeader } from '../../src/components/ui/dialog';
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

  it('ThemeSwitcher switches across light and dark themes and updates DOM attributes', async () => {
    const { container } = renderWithProviders(<ThemeSwitcher />);
    const trigger = screen.getByRole('button', { name: /change color theme/i });
    await assertAccessible(container);

    fireEvent.click(trigger);
    await assertAccessible(container);

    fireEvent.click(screen.getByRole('button', { name: /ledger mint/i }));
    expect(document.documentElement.dataset.theme).toBe('emerald');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(window.localStorage.getItem('lekhyra_theme')).toBe('emerald');

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: /deep nebula/i }));
    expect(document.documentElement.dataset.theme).toBe('ocean');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem('lekhyra_theme')).toBe('ocean');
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
});
