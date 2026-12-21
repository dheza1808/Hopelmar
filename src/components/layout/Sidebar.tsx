import React from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  LayoutDashboard,
  Users,
  FileText,
  BarChart3,
  BriefcaseBusiness,
  Coins,
  ContactRound,
  ClipboardList,
  FolderOpen,
  ReceiptText,
  CreditCard,
  Package,
  Wallet,
  History,
  LogOut
} from 'lucide-react';
import type { UserRole } from '../../types';

export const roleNavItems: Record<
  UserRole,
  { id: string; label: string; icon: typeof LayoutDashboard }[]
> = {
  sales_marketing: [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'job-history', label: 'Riwayat Job Order', icon: History },
    { id: 'customers', label: 'Master Customer', icon: Users },
    { id: 'quotations', label: 'Quotation', icon: FileText },
    { id: 'vendors', label: 'Data Agent', icon: ContactRound },
    { id: 'pnl-report', label: 'Report PNL', icon: BarChart3 },
  ],

  sales_support: [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'job-history', label: 'Riwayat Job Order', icon: History },
    { id: 'customers', label: 'Master Customer', icon: Users },
    { id: 'quotations', label: 'Quotation', icon: FileText },
    { id: 'job-orders', label: 'Job Order', icon: BriefcaseBusiness },
    { id: 'extra-costs', label: 'Biaya Tambahan', icon: Coins },
    { id: 'vendors', label: 'Data Vendor/Agent', icon: ContactRound },
  ],

  exim: [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'job-history', label: 'Riwayat Job Order', icon: History },
    { id: 'field-tasks', label: 'Task Lapangan', icon: ClipboardList },
    { id: 'customs-documents', label: 'Dokumen Pabean', icon: FolderOpen },
  ],

  admin_invoice: [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'job-history', label: 'Riwayat Job Order', icon: History },
    { id: 'billing', label: 'Billing/Invoice', icon: ReceiptText },
    { id: 'debit-notes', label: 'Debit Note', icon: FileText },
    { id: 'soa', label: 'SOA', icon: FileText },
    { id: 'outstanding-paid', label: 'Outstanding & Paid', icon: CreditCard },
    { id: 'deposit-container', label: 'Deposit Container', icon: Package },
    { id: 'petty-cash', label: 'Pengeluaran Operasional', icon: Wallet },
  ],

  accounting: [
    { id: 'dashboard', label: 'Dashboard Keuangan', icon: LayoutDashboard },
    { id: 'business-monitoring', label: 'Business Monitoring', icon: BarChart3 },
    { id: 'job-history', label: 'Riwayat Job Order', icon: History },
    { id: 'pnl-data', label: 'Data PNL', icon: BarChart3 },
  ],

  bod: [
    { id: 'dashboard', label: 'Dashboard BOD', icon: LayoutDashboard },
    { id: 'business-monitoring', label: 'Business Monitoring', icon: BarChart3 },
    { id: 'job-history', label: 'Riwayat Job Order', icon: History },
  ],

  super_admin: [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'business-monitoring', label: 'Business Monitoring', icon: BarChart3 },
    { id: 'job-history', label: 'Riwayat Job Order', icon: History },
    { id: 'pnl-data', label: 'Data PNL', icon: BarChart3 },
    { id: 'accounts', label: 'Manajemen Akun', icon: Users },
    { id: 'activity-log', label: 'Log Aktivitas', icon: History },
  ],
};

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
}

const roleLabels: Record<UserRole, string> = {
  sales_marketing: 'Sales & Marketing',
  sales_support: 'Sales Support',
  exim: 'Exim',
  admin_invoice: 'Admin Invoice',
  accounting: 'Accounting',
  bod: 'BOD',
  super_admin: 'Super Admin',
};

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
}) => {
  const { logout, role, setSelectedCustomerId } = useAuth();

  const handleNavClick = (tab: string) => {
    setActiveTab(tab);

    if (tab !== 'customers') {
      setSelectedCustomerId(null);
    }
  };

  const navItems = role ? roleNavItems[role] : [];

  return (
    <aside className="flex w-full shrink-0 flex-row items-center border-b border-slate-200 bg-white font-['Plus_Jakarta_Sans',sans-serif] md:min-h-[calc(100vh-60px)] md:w-[240px] md:flex-col md:items-stretch md:border-b-0 md:border-r">

      {/* Active Perspective Card */}
      <div className="hidden px-2.5 pb-0.5 pt-2.5 md:block">
        <div className="p-2.5 bg-slate-50/70 border border-slate-200/80 rounded-xl flex items-center justify-between">
          <div>
            <div className="text-[9px] font-medium text-slate-400 uppercase tracking-wide">
              Active Perspective
            </div>
            <div className="text-xs font-bold text-slate-800">
              Role: {role ? roleLabels[role] : 'Unknown'}
            </div>
          </div>
        </div>
      </div>

      {/* Nav links */}
      <nav className="min-w-0 flex-1 overflow-x-auto px-2 md:min-h-0 md:overflow-x-hidden md:overflow-y-auto md:px-3">
        <div className="flex w-max items-center gap-1 py-2 md:w-auto md:flex-col md:items-stretch md:space-y-1 md:pb-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`flex w-auto shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-colors md:w-full md:gap-3 ${
                  isActive
                    ? 'bg-[#fee2e2] text-[#b91c1c] font-bold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`w-4 h-4 ${
                    isActive ? 'text-[#b91c1c]' : 'text-slate-500'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Bottom Logout */}
      <div className="shrink-0 p-2 md:border-t md:border-slate-100 md:p-3">
        <button
          type="button"
          title="Logout"
          aria-label="Logout"
          onClick={logout}
          className="flex w-auto items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-bold text-[#b91c1c] transition hover:bg-red-50 md:w-full md:px-3"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Logout</span>
        </button>
      </div>
    </aside>
  );
};
