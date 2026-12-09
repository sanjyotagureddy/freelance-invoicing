import { useCallback, useRef, useState } from 'react';
import type {
  AppSettingsDTO,
  BankAccountPublic,
  Business,
  Client,
  GstConfiguration,
  GstRate,
  InvoiceTemplate,
  ServiceItem,
  TdsConfiguration,
  TdsRule,
} from '../../shared/types';
import { apiRequest } from '../api';
import { useToast } from './toast';

export function useWorkspace() {
  const { notify } = useToast();
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [selectedBusinessId, setSelectedBusinessId] = useState<number | null>(null);
  const [settings, setSettings] = useState<AppSettingsDTO | null>(null);

  const [gstConfig, setGstConfig] = useState<GstConfiguration | null>(null);
  const [gstRates, setGstRates] = useState<GstRate[]>([]);
  const [tdsConfig, setTdsConfig] = useState<TdsConfiguration | null>(null);
  const [tdsRules, setTdsRules] = useState<TdsRule[]>([]);
  const [bankAccounts, setBankAccounts] = useState<BankAccountPublic[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [templates, setTemplates] = useState<InvoiceTemplate[]>([]);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const contextSeqRef = useRef(0);
  const lastLoadedBizRef = useRef<number | null>(null);

  const loadWorkspace = useCallback(async () => {
    const [bRes, sRes] = await Promise.allSettled([
      apiRequest<{ businesses: Business[] }>('/businesses'),
      apiRequest<{ settings: AppSettingsDTO }>('/settings'),
    ]);
    const failures: string[] = [];
    if (bRes.status === 'fulfilled') {
      setBusinesses(bRes.value.businesses);
      if (bRes.value.businesses.length > 0) {
        let rememberedId: number | null = null;
        try {
          const raw = window.localStorage.getItem('lekhyra_selected_business_id');
          const parsed = raw ? Number(raw) : NaN;
          if (Number.isInteger(parsed) && parsed > 0) rememberedId = parsed;
        } catch {
          // ignore storage errors
        }
        setSelectedBusinessId((prev) => {
          for (const candidate of [prev, rememberedId]) {
            if (
              candidate &&
              bRes.value.businesses.some((b) => b.id === candidate && b.is_active === 1)
            ) {
              return candidate;
            }
          }
          const def = bRes.value.businesses.find((b) => b.is_default === 1 && b.is_active === 1);
          const firstActive = bRes.value.businesses.find((b) => b.is_active === 1);
          return def?.id ?? firstActive?.id ?? bRes.value.businesses[0].id;
        });
      }
    } else {
      failures.push(`Businesses (${bRes.reason?.message || 'failed'})`);
    }
    if (sRes.status === 'fulfilled') {
      setSettings(sRes.value.settings);
    } else {
      failures.push(`App Settings (${sRes.reason?.message || 'failed'})`);
    }
    setLoadErrors(failures);
  }, []);

  const loadBusinessContext = useCallback(
    async (bizId: number) => {
      const reqSeq = ++contextSeqRef.current;
      if (lastLoadedBizRef.current !== null && lastLoadedBizRef.current !== bizId) {
        setGstConfig(null);
        setGstRates([]);
        setTdsConfig(null);
        setTdsRules([]);
        setBankAccounts([]);
        setClients([]);
        setServices([]);
        setTemplates([]);
        setLoadErrors([]);
      }
      lastLoadedBizRef.current = bizId;

      const results = await Promise.allSettled([
        apiRequest<{ config: GstConfiguration | null }>(`/businesses/${bizId}/gst-config`),
        apiRequest<{ rates: GstRate[] }>(`/businesses/${bizId}/gst-rates`),
        apiRequest<{ config: TdsConfiguration | null }>(`/businesses/${bizId}/tds-config`),
        apiRequest<{ rules: TdsRule[] }>(`/businesses/${bizId}/tds-rules`),
        apiRequest<{ bankAccounts: BankAccountPublic[] }>(`/businesses/${bizId}/bank-accounts`),
        apiRequest<{ clients: Client[] }>(`/businesses/${bizId}/clients`),
        apiRequest<{ services: ServiceItem[] }>(`/businesses/${bizId}/services`),
        apiRequest<{ templates: InvoiceTemplate[] }>(`/businesses/${bizId}/templates`),
      ]);
      if (reqSeq !== contextSeqRef.current) return;
      const [gc, gr, tc, tr, ba, cl, sv, tp] = results;
      const failures: string[] = [];

      if (gc.status === 'fulfilled') setGstConfig(gc.value.config);
      else failures.push(`GST Config (${gc.reason?.message || 'failed'})`);

      if (gr.status === 'fulfilled') setGstRates(gr.value.rates);
      else failures.push(`GST Rates (${gr.reason?.message || 'failed'})`);

      if (tc.status === 'fulfilled') setTdsConfig(tc.value.config);
      else failures.push(`TDS Config (${tc.reason?.message || 'failed'})`);

      if (tr.status === 'fulfilled') setTdsRules(tr.value.rules);
      else failures.push(`TDS Rules (${tr.reason?.message || 'failed'})`);

      if (ba.status === 'fulfilled') setBankAccounts(ba.value.bankAccounts);
      else failures.push(`Bank Accounts (${ba.reason?.message || 'failed'})`);

      if (cl.status === 'fulfilled') setClients(cl.value.clients);
      else failures.push(`Clients (${cl.reason?.message || 'failed'})`);

      if (sv.status === 'fulfilled') setServices(sv.value.services);
      else failures.push(`Services (${sv.reason?.message || 'failed'})`);

      if (tp.status === 'fulfilled') setTemplates(tp.value.templates);
      else failures.push(`Invoice Templates (${tp.reason?.message || 'failed'})`);

      setLoadErrors(failures);
      if (failures.length > 0) {
        notify({
          type: 'error',
          title: 'Partial Load Error',
          description: failures.join('; '),
        });
      }
    },
    [notify]
  );

  return {
    businesses,
    selectedBusinessId,
    setSelectedBusinessId,
    settings,
    setSettings,
    gstConfig,
    gstRates,
    tdsConfig,
    tdsRules,
    bankAccounts,
    clients,
    services,
    templates,
    loadErrors,
    setLoadErrors,
    loadWorkspace,
    loadBusinessContext,
  };
}
