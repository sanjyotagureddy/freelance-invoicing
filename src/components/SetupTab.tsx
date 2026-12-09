import React, { useEffect, useId, useState } from 'react';
import { FileText, GearSix, Users } from '@phosphor-icons/react';
import type {
  BankAccountPublic,
  Client,
  GstRate,
  InvoiceTemplate,
  ServiceItem,
  TdsRule,
} from '../../shared/types';
import { paiseToInput } from '../utils/format';
import { ClientsSection } from './setup/ClientsSection';
import { ServicesSection } from './setup/ServicesSection';
import { TemplatesSection } from './setup/TemplatesSection';
import { Alert } from './ui/alert';
import { TabsList, TabsPanel } from './ui/tabs';

interface Props {
  businessId: number;
  clients: Client[];
  services: ServiceItem[];
  templates: InvoiceTemplate[];
  gstRates: GstRate[];
  tdsRules: TdsRule[];
  bankAccounts: BankAccountPublic[];
  onRefresh: () => void;
  onOpenClient?: (clientId: number) => void;
  openClientTrigger?: number;
  initialSubTab?: 'clients' | 'services' | 'templates';
  onNavigate?: (path: string) => void;
}

export const SetupTab: React.FC<Props> = ({
  businessId,
  clients,
  services,
  templates,
  gstRates,
  tdsRules,
  bankAccounts,
  onRefresh,
  onOpenClient,
  openClientTrigger,
  initialSubTab = 'clients',
  onNavigate,
}) => {
  const tabsId = useId();
  const [subTab, setSubTab] = useState<'clients' | 'services' | 'templates'>(initialSubTab);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (openClientTrigger && openClientTrigger > 0) {
      setSubTab('clients');
    }
  }, [openClientTrigger]);

  return (
    <div className="space-y-5">
      {msg && <Alert variant={msg.type === 'success' ? 'success' : 'danger'}>{msg.text}</Alert>}

      <TabsList
        baseId={tabsId}
        ariaLabel="Clients, Services and Templates"
        value={subTab}
        onChange={(next) => {
          setSubTab(next);
          if (next === 'clients') onNavigate?.('/clients');
          else if (next === 'services') onNavigate?.('/services');
        }}
        items={[
          {
            id: 'clients',
            label: 'Clients Directory',
            icon: <Users className="h-3.5 w-3.5" aria-hidden="true" />,
            badge: clients.length,
          },
          {
            id: 'services',
            label: 'Services & SAC Catalog',
            icon: <GearSix className="h-3.5 w-3.5" aria-hidden="true" />,
            badge: services.length,
          },
          {
            id: 'templates',
            label: 'Invoice PDF Templates',
            icon: <FileText className="h-3.5 w-3.5" aria-hidden="true" />,
            badge: templates.length,
          },
        ]}
      />

      {subTab === 'clients' && (
        <TabsPanel baseId={tabsId} id="clients">
          <ClientsSection
            businessId={businessId}
            clients={clients}
            gstRates={gstRates}
            tdsRules={tdsRules}
            bankAccounts={bankAccounts}
            onRefresh={onRefresh}
            onMessage={setMsg}
            onOpenClient={onOpenClient}
            openCreateTrigger={openClientTrigger}
          />
        </TabsPanel>
      )}

      {subTab === 'services' && (
        <TabsPanel baseId={tabsId} id="services">
          <ServicesSection
            businessId={businessId}
            services={services}
            gstRates={gstRates}
            onRefresh={onRefresh}
            onMessage={setMsg}
          />
        </TabsPanel>
      )}

      {subTab === 'templates' && (
        <TabsPanel baseId={tabsId} id="templates">
          <TemplatesSection
            businessId={businessId}
            templates={templates}
            sampleClientId={clients[0]?.id ?? null}
            onRefresh={onRefresh}
            onMessage={setMsg}
          />
        </TabsPanel>
      )}
    </div>
  );
};

export { paiseToInput };
