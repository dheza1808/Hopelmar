import React, { useEffect, useRef, useState } from 'react';
import { Navbar, WorkspaceNotification, WorkspaceSearchResult } from './Navbar';
import { Sidebar } from './Sidebar';
import { useAuth } from '../../context/AuthContext';
import { installFormDraftPersistence } from '../../lib/formDrafts';

interface DashboardLayoutProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  breadcrumb: string[];
  onNewQuotation?: () => void;
  onNavigateHome?: () => void;
  notifications?: WorkspaceNotification[];
  onSelectNotification?: (notification: WorkspaceNotification) => void;
  searchResults?: WorkspaceSearchResult[];
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  onSelectSearchResult?: (result: WorkspaceSearchResult) => void;
  children: React.ReactNode;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  activeTab,
  setActiveTab,
  breadcrumb,
  onNewQuotation,
  onNavigateHome,
  notifications,
  onSelectNotification,
  searchResults,
  searchValue,
  onSearchChange,
  onSelectSearchResult,
  children,
}) => {
  const { user } = useAuth();
  const mainRef = useRef<HTMLElement>(null);
  const [formDraftNotice, setFormDraftNotice] = useState('');

  useEffect(() => {
    if (!mainRef.current) return;
    return installFormDraftPersistence(
      mainRef.current,
      user?.id || 'guest',
      activeTab,
      setFormDraftNotice,
    );
  }, [activeTab, user?.id]);

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [activeTab]);

  return (
    <div className="min-h-screen bg-[#f8fafc] flex flex-col font-['Plus_Jakarta_Sans',sans-serif] antialiased">
      <Navbar 
        breadcrumb={breadcrumb}  
        onNewQuotation={onNewQuotation}
        onNavigateHome={onNavigateHome}
        notifications={notifications}
        onSelectNotification={onSelectNotification}
        searchResults={searchResults}
        searchValue={searchValue}
        onSearchChange={onSearchChange}
        onSelectSearchResult={onSelectSearchResult}
      />
      <div className="flex min-w-0 flex-1 flex-col md:flex-row">
        <Sidebar activeTab={activeTab} setActiveTab={setActiveTab} />
        <main
          ref={mainRef}
          data-draft-scope={activeTab}
          className="min-w-0 flex-1 overflow-x-hidden p-3 sm:p-6 md:overflow-y-auto max-w-[1400px] w-full mx-auto"
        >
          {formDraftNotice && (
            <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
              <span>{formDraftNotice}</span>
              <button type="button" onClick={() => setFormDraftNotice('')} className="font-bold underline">Tutup</button>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
};
