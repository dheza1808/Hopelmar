import React from 'react';
import type { RolePageProps } from '../shared/rolePageTypes';

export const SalesSupportPage: React.FC<RolePageProps> = ({ activeTab, views }) => {
  if (activeTab === 'customers') return <>{views.customers()}</>;
  if (activeTab === 'quotations') return <>{views.quotations()}</>;
  if (activeTab === 'job-orders') return <>{views.supportJobOrders()}</>;
  if (activeTab === 'extra-costs') return <>{views.supportExtraCosts()}</>;
  if (activeTab === 'vendors') return <>{views.vendors()}</>;
  return <>{views.dashboard()}</>;
};
