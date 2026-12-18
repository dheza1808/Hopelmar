import React from 'react';
import type { UserRole } from '../../types';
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
    case 'admin_invoice':
      return <InvoicingPage role={role} activeTab={activeTab} views={views} />;
    case 'super_admin':
      if (activeTab === 'business-monitoring') return <>{views.businessMonitoring()}</>;
      return (
        <SuperAdminPage
          activeTab={activeTab}
          businessDashboard={activeTab === 'dashboard' ? views.dashboard() : null}
        />
      );
  }
};
