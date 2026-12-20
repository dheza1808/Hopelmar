import React from 'react';
import type { UserRole } from '../../types';
import { AccountingPage } from '../accounting/AccountingPage';
import { BusinessMonitoringPage } from '../accounting/BusinessMonitoringPage';
import { EximPage } from '../exim/EximPage';
import { InvoicingPage } from '../invoicing/InvoicingPage';
import { SalesMarketingPage } from '../sales-marketing/SalesMarketingPage';
import { SalesSupportPage } from '../support/SalesSupportPage';
import { SuperAdminPage } from '../super-admin/SuperAdminPage';
import type { RolePageViews } from './rolePageTypes';

interface RolePageContentProps {
  role: UserRole;
  activeTab: string;
  views: RolePageViews;
}

export const RolePageContent: React.FC<RolePageContentProps> = ({ role, activeTab, views }) => {
  if (activeTab === 'job-history') return <>{views.jobHistory()}</>;

  switch (role) {
    case 'sales_marketing':
      return <SalesMarketingPage activeTab={activeTab} views={views} />;
    case 'sales_support':
      return <SalesSupportPage activeTab={activeTab} views={views} />;
    case 'exim':
      return <EximPage activeTab={activeTab} views={views} />;
    case 'accounting':
    case 'bod':
      return <AccountingPage activeTab={activeTab} views={views} />;
    case 'admin_invoice':
      return <InvoicingPage activeTab={activeTab} views={views} />;
    case 'super_admin': {
      const businessDashboard = activeTab === 'business-monitoring'
        ? <BusinessMonitoringPage />
        : activeTab === 'pnl-data'
          ? <div className="space-y-5">{views.reports()}{views.reconciliation()}</div>
          : views.dashboard();
      return <SuperAdminPage activeTab={activeTab} businessDashboard={businessDashboard} />;
    }
  }
};
