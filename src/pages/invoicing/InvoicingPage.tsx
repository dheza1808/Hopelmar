import React from 'react';
import type { RolePageProps } from '../shared/rolePageTypes';
import type { UserRole } from '../../types';

interface InvoicingPageProps extends RolePageProps {
  role: Extract<UserRole, 'admin_invoice' | 'accounting'>;
}

export const InvoicingPage: React.FC<InvoicingPageProps> = ({ role, activeTab, views }) => {
  if (role === 'admin_invoice') {
    if (activeTab === 'soa') return <>{views.soa()}</>;
    if (activeTab === 'debit-notes') return <>{views.debitNotes()}</>;
    if (activeTab === 'petty-cash') return <>{views.pettyCash()}</>;
    if (activeTab === 'billing') return <>{views.invoicing()}</>;
    return <>{views.dashboard()}</>;
  }

  if (activeTab === 'payments') return <>{views.payments()}</>;
  if (activeTab === 'billing') return <>{views.accountingInvoices()}</>;
  if (activeTab === 'pnl-data') {
    return <div className="space-y-5">{views.reports()}{views.reconciliation()}</div>;
  }
  if (activeTab === 'margin-report') return <>{views.reports()}</>;
  return <>{views.dashboard()}</>;
};
