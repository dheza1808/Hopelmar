import React from 'react';
import type { RolePageProps } from '../shared/rolePageTypes';

export const EximPage: React.FC<RolePageProps> = ({ activeTab, views }) => {
  if (activeTab === 'field-tasks') return <>{views.fieldTasks()}</>;
  if (activeTab === 'customs-documents') {
    return <div className="space-y-5">{views.customsDocuments()}{views.exim()}</div>;
  }
  return <div className="space-y-5">{views.dashboard()}{views.exim()}</div>;
};
