import React from 'react';
import type { RolePageProps } from '../shared/rolePageTypes';

export const SalesMarketingPage: React.FC<RolePageProps> = ({ activeTab, views }) => {
  if (activeTab === 'customers') return <>{views.customers()}</>;
  if (activeTab === 'quotations') return <>{views.quotations()}</>;
  if (activeTab === 'vendors') return <>{views.vendors()}</>;
  if (activeTab === 'pnl-report') return <>{views.salesPnlReport()}</>;
  return <>{views.dashboard()}</>;
};
