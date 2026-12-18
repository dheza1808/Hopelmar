import React from 'react';
import type { RolePageProps } from '../shared/rolePageTypes';

export const EximPage: React.FC<RolePageProps> = ({ activeTab, views }) => {
  if (activeTab === 'field-tasks') return <>{views.fieldTasks()}</>;
  if (activeTab === 'customs-documents') return <>{views.exim()}</>;
  return <>{views.dashboard()}</>;
};
