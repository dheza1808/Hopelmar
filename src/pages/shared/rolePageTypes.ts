import type { ReactNode } from 'react';

export interface RolePageViews {
  dashboard: () => ReactNode;
  jobHistory: () => ReactNode;
  customers: () => ReactNode;
  quotations: () => ReactNode;
  salesPnlReport: () => ReactNode;
  reports: () => ReactNode;
  supportJobOrders: () => ReactNode;
  supportExtraCosts: () => ReactNode;
  vendors: () => ReactNode;
  fieldTasks: () => ReactNode;
  customsDocuments: () => ReactNode;
  exim: () => ReactNode;
  soa: () => ReactNode;
  debitNotes: () => ReactNode;
  payments: () => ReactNode;
  pettyCash: () => ReactNode;
  invoicing: () => ReactNode;
  accountingInvoices: () => ReactNode;
  reconciliation: () => ReactNode;
}

export interface RolePageProps {
  activeTab: string;
  views: RolePageViews;
}
