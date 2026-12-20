import React from 'react';
import type { RolePageProps } from '../shared/rolePageTypes';

export const InvoicingPage: React.FC<RolePageProps> = ({ activeTab, views }) => {
  if (activeTab === 'soa') return <>{views.soa()}</>;
  if (activeTab === 'debit-notes') return <>{views.debitNotes()}</>;
  if (activeTab === 'outstanding-paid') return <>{views.outstandingPaid()}</>;
  if (activeTab === 'deposit-container') return <>{views.containerDeposits()}</>;
  if (activeTab === 'petty-cash') return <>{views.pettyCash()}</>;
  if (activeTab === 'billing') return <>{views.invoicing()}</>;
  return <>{views.dashboard()}</>;
};
