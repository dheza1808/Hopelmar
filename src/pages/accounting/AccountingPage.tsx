import React from 'react';
import type { RolePageProps } from '../shared/rolePageTypes';
import { BusinessMonitoringPage } from './BusinessMonitoringPage';

export const AccountingPage: React.FC<RolePageProps> = ({ activeTab, views }) => {
  if (activeTab === 'business-monitoring') return <BusinessMonitoringPage />;
  if (activeTab === 'billing') return <>{views.accountingInvoices()}</>;
  if (activeTab === 'pnl-data') {
    return <div className="space-y-5">{views.reports()}{views.reconciliation()}</div>;
  }
  return <>{views.dashboard()}</>;
};
