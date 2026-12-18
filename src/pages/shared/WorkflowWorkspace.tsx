import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DashboardLayout } from '../../components/layout/DashboardLayout';
import { roleNavItems } from '../../components/layout/Sidebar';
import { useAuth } from '../../context/AuthContext';
import { CustomerAccount, DebitNoteLineItem, Invoice, Job, JobDocumentType, JobStatus, JobWorkflowStage, PaymentMethod, PettyCashCategory, PettyCashEntry, PettyCashEntryType, Quotation, QuotationRateLine, QuotationRateSections } from '../../types';
import { ArrowUpRight, BarChart3, BriefcaseBusiness, Calendar, CheckCircle2, ClipboardList, Clock3, CreditCard, Download, ExternalLink, FileSpreadsheet, FileText, Pencil, Printer, Search, Send, Trash2, Truck, Users, Wallet } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { getQuotationRateColumns, getQuotationRateValues } from '../../lib/quotationRateColumns';
import {
  printDebitNoteDocument,
  printDocument,
  printInvoiceDocument,
  printJobOrder,
  printPettyCashReport,
  printPnlReport,
  printQuotationDocument,
  printSoaDocument,
} from '../../lib/printDocument';
import { downloadPettyCashExcel } from '../../lib/exportPettyCashExcel';
import { buildBusinessMonitoringRows, BUSINESS_COST_COLUMNS, BUSINESS_INFO_COLUMNS, BUSINESS_RESULT_COLUMNS, getBusinessMonitoringCells, getBusinessMonitoringTotals } from '../../lib/businessMonitoring';
import { clearLastSubmittedFormDraft } from '../../lib/formDrafts';
import {
  PETTY_CASH_CATEGORIES,
  addDaysToIsoDate,
  buildCustomerSoaData,
  extractCreditTermDays,
  formatDisplayDateId,
  toIsoDate,
} from '../../lib/invoiceHelpers';
import { CustomerLegalDocuments } from '../../components/shared/CustomerLegalDocuments';
import { InvoiceEditor } from '../../components/shared/InvoiceEditor';
import { Modal } from '../../components/shared/Modal';
import { createDefaultQuotationRateSections, QuotationRateEditor } from '../../components/shared/QuotationRateEditor';
import { RolePageContent } from './RolePageContent';
import type { RolePageViews } from './rolePageTypes';
import type { WorkspaceNotification, WorkspaceSearchResult } from '../../components/layout/Navbar';

const currency = (amount: number) => `Rp ${amount.toLocaleString('id-ID')}`;
const excelColumnName = (columnNumber: number) => {
  let number = columnNumber;
  let name = '';
  while (number > 0) {
    const remainder = (number - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    number = Math.floor((number - 1) / 26);
  }
  return name;
};
const getLocalDateString = (date = new Date()) => (
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
);
const createCashForm = () => ({
  expenseDate: getLocalDateString(),
  entryType: 'kredit' as PettyCashEntryType,
  items: [{ description: '', quantity: 1, unitPrice: 0, category: 'Transport' as PettyCashCategory }],
});
const getExpenseDate = (entry: Pick<PettyCashEntry, 'expenseDate' | 'createdAt'>) => {
  if (entry.expenseDate) return entry.expenseDate;
  const localizedDate = entry.createdAt.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (localizedDate) {
    const [day, month, year] = localizedDate.slice(1).map(Number);
    const parsedDate = new Date(year, month - 1, day);
    if (parsedDate.getFullYear() === year && parsedDate.getMonth() === month - 1 && parsedDate.getDate() === day) {
      return getLocalDateString(parsedDate);
    }
  }
  const parsedDate = new Date(entry.createdAt);
  return Number.isNaN(parsedDate.getTime()) ? '' : getLocalDateString(parsedDate);
};
const formatExpenseDate = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
};
const incotermOptions = ['EXW', 'FCA', 'CPT', 'CIP', 'DAP', 'DDU', 'DDP', 'FAS', 'FOB', 'CFR', 'CIF'];
const JOB_HISTORY_PAGE_SIZE = 10;
type QuotationFormState = {
  customerId: string;
  manualCustomerName: string;
  manualCustomerAddress: string;
  customerType: 'regular' | 'incidental';
  salesPic: string;
  rfqNo: string;
  incoterm: string;
  serviceType: string;
  cargoDescription: string;
  origin: string;
  destination: string;
  totalSellingEst: number;
  totalCostEst: number;
  validUntil: string;
  paymentTerms: string;
  notes: string;
  rateSections: QuotationRateSections;
};
const QUOTATION_DRAFT_PREFIX = 'hopelmar.quotation-draft.';
const quotationDraftKey = (userId: string) => `${QUOTATION_DRAFT_PREFIX}${userId}`;
let handledInitialReloadDraftCleanup = false;
const isExplicitPageReload = () => {
  if (typeof window === 'undefined') return false;
  const doc = window.document as Document & { wasDiscarded?: boolean };
  if (doc?.wasDiscarded) return false;
  const navEntries = window.performance?.getEntriesByType?.('navigation') as PerformanceNavigationTiming[] | undefined;
  if (navEntries && navEntries.length > 0) {
    return navEntries[0].type === 'reload';
  }
  return window.performance?.navigation?.type === 1;
};
const clearQuotationDraftOnReload = () => {
  if (handledInitialReloadDraftCleanup || typeof window === 'undefined') return;
  handledInitialReloadDraftCleanup = true;
  if (!isExplicitPageReload()) return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith(QUOTATION_DRAFT_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => window.sessionStorage.removeItem(key));
  } catch (error) {
    console.error('Failed to clear quotation draft on reload.', error);
  }
};
const isRecord = (value: unknown): value is Record<string, unknown> => (
  typeof value === 'object' && value !== null
);
const isQuotationRateLine = (value: unknown): value is QuotationRateLine => (
  isRecord(value)
  && typeof value.description === 'string'
  && typeof value.currency === 'string'
  && (typeof value.rate20ft === 'string' || typeof value.rate20ft === 'number' || value.rate20ft === null)
  && (typeof value.rate40ft === 'string' || typeof value.rate40ft === 'number' || value.rate40ft === null)
  && (typeof value.rateLcl === 'string' || typeof value.rateLcl === 'number' || value.rateLcl === null)
  && typeof value.rateOthers === 'string'
  && typeof value.uom === 'string'
  && typeof value.remarks === 'string'
);
const isQuotationRateSections = (value: unknown): value is QuotationRateSections => (
  isRecord(value)
  && Array.isArray(value.oceanFreight)
  && value.oceanFreight.every(isQuotationRateLine)
  && Array.isArray(value.exw)
  && value.exw.every(isQuotationRateLine)
  && Array.isArray(value.oceanImportHandling)
  && value.oceanImportHandling.every(isQuotationRateLine)
);
const isQuotationFormState = (value: unknown): value is QuotationFormState => (
  isRecord(value)
  && typeof value.customerId === 'string'
  && typeof value.manualCustomerName === 'string'
  && typeof value.manualCustomerAddress === 'string'
  && (value.customerType === 'regular' || value.customerType === 'incidental')
  && typeof value.salesPic === 'string'
  && typeof value.rfqNo === 'string'
  && typeof value.incoterm === 'string'
  && typeof value.serviceType === 'string'
  && typeof value.cargoDescription === 'string'
  && typeof value.origin === 'string'
  && typeof value.destination === 'string'
  && typeof value.totalSellingEst === 'number'
  && typeof value.totalCostEst === 'number'
  && typeof value.validUntil === 'string'
  && typeof value.paymentTerms === 'string'
  && typeof value.notes === 'string'
  && isQuotationRateSections(value.rateSections)
);
const createQuotationFormState = (customers: CustomerAccount[]): QuotationFormState => ({
  customerId: customers[0]?.id || '',
  manualCustomerName: '',
  manualCustomerAddress: '',
  customerType: 'regular',
  salesPic: '',
  rfqNo: '',
  incoterm: '',
  serviceType: '',
  cargoDescription: '',
  origin: '',
  destination: '',
  totalSellingEst: 0,
  totalCostEst: 0,
  validUntil: '',
  paymentTerms: customers[0]?.creditTerms || '',
  notes: '',
  rateSections: createDefaultQuotationRateSections(),
});
const restoreQuotationFormState = (
  userId: string | undefined,
  defaults: QuotationFormState,
): QuotationFormState => {
  clearQuotationDraftOnReload();
  if (!userId) return defaults;
  try {
    const savedDraft = window.sessionStorage.getItem(quotationDraftKey(userId));
    if (!savedDraft) return defaults;
    const parsedDraft: unknown = JSON.parse(savedDraft);
    if (!isQuotationFormState(parsedDraft)) {
      console.error('The saved quotation draft has an invalid format.');
      return defaults;
    }
    return parsedDraft;
  } catch (error) {
    console.error('Failed to restore the quotation draft.', error);
    return defaults;
  }
};
const getInvoiceLineItems = (invoice: Invoice, jobs: Job[], quotations: Quotation[]) => {
  if (invoice.lineItems?.length) return invoice.lineItems;

  const job = jobs.find((item) => item.id === invoice.jobId);
  if (!job) return [{ description: 'Layanan dan biaya Job Order', amount: invoice.subtotal }];

  const quotation = quotations.find((item) => item.id === job.quotationId);
  const quotationItems = quotation?.lineItems?.map((item) => ({
    description: item.description,
    amount: item.quantity * item.unitPrice,
  }));
  const quotationTotal = quotationItems?.reduce((sum, item) => sum + item.amount, 0);
  const baseItems = quotationItems?.length && quotationTotal === job.sellingPrice
    ? quotationItems
    : [{
        description: `${job.serviceType} · ${job.origin} → ${job.destination}`,
        amount: job.sellingPrice,
      }];

  return [
    ...baseItems,
    ...(job.additionalCost > 0
      ? [{
          description: job.additionalCostDescription
            ? `Biaya tambahan: ${job.additionalCostDescription}`
            : 'Biaya tambahan',
          amount: job.additionalCost,
        }]
      : []),
  ];
};
const getNextJobNumberParts = (jobs: Job[], rawPrefix: string) => {
  const cleanPrefix = rawPrefix.trim().replace(/-+$/, '');
  if (!cleanPrefix) {
    return { prefix: '', sequence: '0001', fullNumber: '' };
  }
  const fullPrefix = `${cleanPrefix}-`;
  const upperPrefix = fullPrefix.toUpperCase();
  const nextSequence = jobs.reduce((highest, job) => {
    if (!job.jobNo.toUpperCase().startsWith(upperPrefix)) return highest;
    const remainder = job.jobNo.slice(fullPrefix.length);
    if (!/^\d+$/.test(remainder)) return highest;
    const sequence = Number(remainder);
    return Number.isInteger(sequence) ? Math.max(highest, sequence) : highest;
  }, 0) + 1;
  const sequence = String(nextSequence).padStart(4, '0');
  return {
    prefix: cleanPrefix,
    sequence,
    fullNumber: `${fullPrefix}${sequence}`,
  };
};

const downloadCsv = (filename: string, headers: string[], rows: (string | number)[][]) => {
  const escapeCell = (value: string | number) => {
    const str = String(value ?? '');
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const csvContent = [headers, ...rows].map((row) => row.map(escapeCell).join(',')).join('\n');
  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const isInvoiceOverdue = (dueDate: string, outstandingBalance: number) => {
  if (outstandingBalance <= 0 || !dueDate) return false;
  const due = parseReportDate(dueDate);
  if (!due) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  due.setHours(0, 0, 0, 0);
  return due < today;
};

const parseReportDate = (value?: string) => {
  if (!value) return null;
  const dateOnly = value.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (dateOnly) {
    return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
  }
  const dayFirst = value.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dayFirst) {
    return new Date(Number(dayFirst[3]), Number(dayFirst[2]) - 1, Number(dayFirst[1]));
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const reportPeriodForDate = (date: Date) => (
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
);

const formatReportPeriod = (period: string) => {
  const [year, month] = period.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('id-ID', {
    month: 'long',
    year: 'numeric',
  });
};

const formatReportDate = (date: Date | null) => (
  date
    ? date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'Tanggal belum tersedia'
);
const salesTeamMembers = ['Yunita', 'Dita'] as const;
const normalizeSalesPerson = (value?: string | null) => (
  salesTeamMembers.find((name) => name.toLowerCase() === value?.trim().toLowerCase()) || null
);

const roleTitles = {
  sales_marketing: 'Sales & Marketing',
  sales_support: 'Sales Support',
  exim: 'Exim',
  admin_invoice: 'Admin Invoice',
  super_admin: 'Super Admin',
} as const;

const quotationStageLabels: Record<Quotation['workflowStage'], string> = {
  customer_review: 'Menunggu keputusan customer',
  revision_requested: 'Menunggu revisi quotation',
  legality_check: 'Perlu cek legalitas PT',
  ready_for_support: 'Siap diterima Sales Support',
  job_created: 'Job number sudah diterbitkan',
};

const jobStageLabels: Record<JobWorkflowStage, string> = {
  legacy: 'Job lama / belum dipetakan',
  exim_work: 'Sedang dikerjakan Exim',
  needs_extra_cost_decision: 'Menunggu keputusan biaya',
  support_extra_cost: 'Input biaya tambahan',
  ready_for_invoice: 'Selesai · menunggu invoice',
  invoiced: 'Invoice telah dibuat',
};

const shipmentStatusLabels: Record<JobStatus, string> = {
  draft: 'Persiapan / Draft',
  booking_confirmed: 'Booking Dikonfirmasi',
  in_transit: 'Dalam Perjalanan (In Transit)',
  customs_clearance: 'Proses Bea Cukai (Customs)',
  pending_customs: 'Pending Pabean',
  delivered: 'Sudah Tiba / Terkirim (Delivered)',
};

const toDateInputValue = (value?: string) => {
  if (!value || value === 'TBD') return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = parseReportDate(value);
  return parsed ? getLocalDateString(parsed) : '';
};

const getJobStatusBadge = (job: Job): { pill: string; dot: string } => {
  if (job.workflowStage === 'invoiced') {
    return { pill: 'border-pink-200 bg-pink-50 text-pink-700', dot: 'bg-pink-500' };
  }
  if (job.workflowStage === 'ready_for_invoice') {
    return { pill: 'border-yellow-300 bg-yellow-50 text-yellow-800', dot: 'bg-yellow-500' };
  }
  if (job.workflowStage === 'needs_extra_cost_decision') {
    return { pill: 'border-red-200 bg-red-50 text-red-700', dot: 'bg-red-500' };
  }
  if (job.workflowStage === 'support_extra_cost') {
    return { pill: 'border-orange-200 bg-orange-50 text-orange-700', dot: 'bg-orange-500' };
  }
  if (job.workflowStage === 'exim_work') {
    return { pill: 'border-blue-200 bg-blue-50 text-blue-700', dot: 'bg-blue-500' };
  }
  switch (job.currentStatus) {
    case 'Completed':
      return { pill: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' };
    case 'Customs Process':
      return { pill: 'border-indigo-200 bg-indigo-50 text-indigo-700', dot: 'bg-indigo-500' };
    case 'Documentation':
      return { pill: 'border-purple-200 bg-purple-50 text-purple-700', dot: 'bg-purple-500' };
    case 'Exim':
      return { pill: 'border-sky-200 bg-sky-50 text-sky-700', dot: 'bg-sky-500' };
    default:
      return { pill: 'border-slate-200 bg-slate-100 text-slate-700', dot: 'bg-slate-400' };
  }
};

const jobNextStep = (job: Job, outstandingBalance: number | undefined) => {
  switch (job.workflowStage) {
    case 'legacy':
      return 'Lengkapi detail dan status job';
    case 'exim_work':
      return 'Exim melengkapi dokumen dan Incoterm';
    case 'needs_extra_cost_decision':
      return 'Sales Support konfirmasi biaya tambahan';
    case 'support_extra_cost':
      return 'Sales Support input nominal biaya tambahan';
    case 'ready_for_invoice':
      return 'Admin Invoice membuat invoice';
    case 'invoiced':
      return outstandingBalance && outstandingBalance > 0
        ? 'Pantau pembayaran invoice'
        : 'Accounting rekonsiliasi biaya dan laporan margin';
  }
};

const hasMeaningfulValue = (value: string) => {
  const normalized = value.trim().toLowerCase();
  return Boolean(normalized) && !['belum diisi', 'tbd', '-'].includes(normalized);
};

const isJobDone = (job: Job) => (
  job.currentStatus === 'Completed' || ['ready_for_invoice', 'invoiced'].includes(job.workflowStage)
);

const isJobWaitingForFollowUp = (job: Job) => (
  !isJobDone(job) && ['needs_extra_cost_decision', 'support_extra_cost'].includes(job.workflowStage)
);

const isJobInProgress = (job: Job) => !isJobDone(job) && !isJobWaitingForFollowUp(job);

const Panel: React.FC<{ title: string; subtitle?: string; children: React.ReactNode }> = ({
  title,
  subtitle,
  children,
}) => (
  <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
    <div className="mb-4 flex items-start gap-2.5">
      <span className="mt-1 h-4 w-1 shrink-0 rounded-full bg-red-600" aria-hidden="true" />
      <div>
        <h2 className="text-sm font-bold text-slate-900">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
      </div>
    </div>
    {children}
  </section>
);

const EmptyState: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-6 text-center text-xs text-slate-500">
    {children}
  </p>
);

const CustomerOption: React.FC<{ customer: CustomerAccount }> = ({ customer }) => (
  <option value={customer.id}>{customer.companyName}</option>
);

interface ProspectFormValues {
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  salesPic: string;
}

const createEmptyProspectForm = (): ProspectFormValues => ({
  companyName: '',
  contactPerson: '',
  email: '',
  phone: '',
  salesPic: '',
});

const readProspectFormDraft = (storageKey: string, legacyStorageKey: string): ProspectFormValues => {
  const parseDraft = (rawDraft: string): ProspectFormValues | null => {
    const parsedDraft = JSON.parse(rawDraft) as Record<string, unknown>;
    const fields = parsedDraft.fields && typeof parsedDraft.fields === 'object'
      ? parsedDraft.fields as Record<string, unknown>
      : parsedDraft;
    const readValue = (keys: string[]) => {
      for (const key of keys) {
        const value = fields[key];
        if (typeof value === 'string') return value;
        if (value && typeof value === 'object' && 'value' in value && typeof value.value === 'string') {
          return value.value;
        }
      }
      return undefined;
    };
    const values = {
      companyName: readValue(['companyName', 'text:Nama perusahaan']),
      contactPerson: readValue(['contactPerson', 'text:Nama PIC']),
      email: readValue(['email', 'email:Email']),
      phone: readValue(['phone', 'text:Nomor telepon']),
      salesPic: readValue(['salesPic', 'text:Sales PIC']),
    };
    if (!Object.values(values).some((value) => value !== undefined)) return null;
    return {
      companyName: values.companyName || '',
      contactPerson: values.contactPerson || '',
      email: values.email || '',
      phone: values.phone || '',
      salesPic: values.salesPic || '',
    };
  };

  try {
    const rawDraft = window.localStorage.getItem(storageKey);
    if (rawDraft) {
      const currentDraft = parseDraft(rawDraft);
      if (currentDraft) return currentDraft;
    }
    const legacyDraft = window.localStorage.getItem(legacyStorageKey);
    if (legacyDraft) {
      const parsedLegacyDraft = parseDraft(legacyDraft);
      if (parsedLegacyDraft) return parsedLegacyDraft;
    }

    const userScopePrefix = legacyStorageKey.slice(0, legacyStorageKey.lastIndexOf('.') + 1);
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const candidateKey = window.localStorage.key(index);
      if (!candidateKey?.startsWith(userScopePrefix) || candidateKey === legacyStorageKey) continue;
      try {
        const candidate = JSON.parse(window.localStorage.getItem(candidateKey) || 'null') as {
          fields?: Record<string, unknown>;
        } | null;
        const fields = candidate?.fields;
        if (
          !fields
          || (!Object.prototype.hasOwnProperty.call(fields, 'salesPic')
            && !Object.prototype.hasOwnProperty.call(fields, 'text:Sales PIC'))
        ) continue;
        const parsedCandidate = parseDraft(JSON.stringify(candidate));
        if (parsedCandidate) return parsedCandidate;
      } catch (error) {
        console.error('Failed to inspect legacy prospect form draft.', error);
      }
    }
    return createEmptyProspectForm();
  } catch (error) {
    console.error('Failed to restore prospect form draft.', error);
    return createEmptyProspectForm();
  }
};

export const WorkflowWorkspace: React.FC = () => {
  const {
    user,
    role: userRole,
    authError,
    customers,
    jobs,
    documents,
    invoices,
    quotations,
    pnlReports,
    vendors,
    vendorBills,
    fieldTasks,
    pettyCashEntries,
    debitNotes,
    activityLogs,
    addQuotation,
    recordCustomerApproval,
    requestQuotationRevision,
    reviseQuotation,
    updateCustomerLegalStatus,
    updateCustomerInfo,
    createJobFromQuotation,
    updateJobShipmentInfo,
    completeEximWork,
    decideAdditionalCost,
    saveAdditionalCost,
    createInvoiceForJob,
    createManualInvoice,
    updateInvoiceDetails,
    sendInvoiceToCustomer,
    createPnlReport,
    addCustomer,
    addVendor,
    updateVendorInfo,
    deleteVendor,
    reconcileVendorBill,
    addFieldTask,
    completeFieldTask,
    addPettyCashEntry,
    addDebitNote,
    addDocument,
    updateDocumentStatus,
    updateInvoiceStatus,
  } = useAuth();
  const businessMonitoringRows = useMemo(
    () => buildBusinessMonitoringRows(jobs, invoices, vendorBills, debitNotes),
    [debitNotes, invoices, jobs, vendorBills],
  );
  const [activeTab, setActiveTab] = useState(() => {
    if (!user?.id || !userRole) return 'dashboard';
    try {
      const savedTab = window.localStorage.getItem(`hopelmar.last-tab.${user.id}`);
      return roleNavItems[userRole].find((item) => item.id === savedTab)?.id || 'dashboard';
    } catch (error) {
      console.error('Failed to restore the last workspace tab.', error);
      return 'dashboard';
    }
  });
  const [actionError, setActionError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [formError, setFormError] = useState('');
  const [businessExporting, setBusinessExporting] = useState(false);
  const [businessExportError, setBusinessExportError] = useState('');
  const [businessMonitoringFocus, setBusinessMonitoringFocus] = useState('');
  const [jobHistorySearch, setJobHistorySearch] = useState('');
  const [jobHistoryStage, setJobHistoryStage] = useState<JobWorkflowStage | 'all'>('all');
  const [jobHistoryQuickFilter, setJobHistoryQuickFilter] = useState<'all' | 'in-progress' | 'follow-up' | 'done'>('all');
  const [jobHistoryPreset, setJobHistoryPreset] = useState<'all' | 'active' | 'in-progress'>('all');
  const [pendingQuotationFilter, setPendingQuotationFilter] = useState(false);
  const [jobHistoryPage, setJobHistoryPage] = useState(1);
  const [expandedCustomerDocuments, setExpandedCustomerDocuments] = useState<Set<string>>(new Set());
  const [globalSearch, setGlobalSearch] = useState('');
  const [salesJobFilter, setSalesJobFilter] = useState<'all' | 'sea' | 'air'>('all');
  const [salesJobSearch, setSalesJobSearch] = useState('');
  const [salesJobPage, setSalesJobPage] = useState(1);
  const [salesJobStatusFilter, setSalesJobStatusFilter] = useState<Set<string>>(new Set());
  const [salesFilterOpen, setSalesFilterOpen] = useState(false);
  const salesFilterRef = useRef<HTMLDivElement>(null);
  const [selectedJobDetail, setSelectedJobDetail] = useState<Job | null>(null);
  const [quotationToIssue, setQuotationToIssue] = useState<Quotation | null>(null);
  const [jobNumberPrefix, setJobNumberPrefix] = useState(`HPL-${new Date().getFullYear()}`);
  const [eximPicForm, setEximPicForm] = useState('');
  const [jobShipmentNoteForm, setJobShipmentNoteForm] = useState('');
  const [negativeMarginApproved, setNegativeMarginApproved] = useState(false);
  const [supportJobSearch, setSupportJobSearch] = useState('');
  const [supportJobMonth, setSupportJobMonth] = useState('all');
  const [supportJobSort, setSupportJobSort] = useState<'month-desc' | 'month-asc' | 'jobno-asc' | 'jobno-desc'>('month-desc');
  const [supportJobStageFilter, setSupportJobStageFilter] = useState<JobWorkflowStage | 'all'>('all');
  const [supportJobModeFilter, setSupportJobModeFilter] = useState<'all' | 'sea' | 'air'>('all');
  const [supportJobTypeFilter, setSupportJobTypeFilter] = useState<'all' | 'Export' | 'Import'>('all');
  const [supportJobPage, setSupportJobPage] = useState(1);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerLegalFilter, setCustomerLegalFilter] = useState<'all' | 'verified' | 'unverified'>('all');
  const [customerDocumentCounts, setCustomerDocumentCounts] = useState<Record<string, number>>({});
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<'all' | 'unpaid' | 'overdue' | 'paid'>('all');
  const [selectedBillingSummary, setSelectedBillingSummary] = useState<'readyJobs' | 'totalInvoices' | 'unpaidInvoices' | 'outstanding' | null>(null);
  const [isManualInvoiceModalOpen, setIsManualInvoiceModalOpen] = useState(false);
  const [invoiceFromMonth, setInvoiceFromMonth] = useState('');
  const [invoiceToMonth, setInvoiceToMonth] = useState('');
  const [invoiceCustomerFilter, setInvoiceCustomerFilter] = useState('all');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceSortField, setInvoiceSortField] = useState<'totalSelling' | 'totalPaid' | 'outstandingBalance'>('outstandingBalance');
  const [invoiceSortDirection, setInvoiceSortDirection] = useState<'asc' | 'desc'>('desc');
  const [expandedInvoiceId, setExpandedInvoiceId] = useState<string | null>(null);
  const [manualInvoiceResetKey, setManualInvoiceResetKey] = useState(0);
  const [invoiceEditorTarget, setInvoiceEditorTarget] = useState<{ mode: 'create'; job: Job } | { mode: 'edit'; invoice: Invoice } | null>(null);
  const [sendInvoiceTarget, setSendInvoiceTarget] = useState<Invoice | null>(null);
  const [sendInvoiceDate, setSendInvoiceDate] = useState(getLocalDateString());
  const [sendInvoiceDueDate, setSendInvoiceDueDate] = useState(getLocalDateString());
  const [soaCustomerFilter, setSoaCustomerFilter] = useState('');
  const [soaAsOfDate, setSoaAsOfDate] = useState(getLocalDateString());
  const [soaAttnOverride, setSoaAttnOverride] = useState('');
  const [salesPnlDate, setSalesPnlDate] = useState('');
  const [salesPnlMarginFilter, setSalesPnlMarginFilter] = useState<'all' | 'profit' | 'loss'>('all');
  const [salesPnlCustomerFilter, setSalesPnlCustomerFilter] = useState('all');
  const [salesPnlSalesFilter, setSalesPnlSalesFilter] = useState('all');
  const [salesPnlSearch, setSalesPnlSearch] = useState('');
  const [quotationConfirmationOpen, setQuotationConfirmationOpen] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    try {
      window.localStorage.setItem(`hopelmar.last-tab.${user.id}`, activeTab);
    } catch (error) {
      console.error('Failed to save the last workspace tab.', error);
    }
  }, [activeTab, user?.id]);

  useEffect(() => {
    if (!isSupabaseConfigured || customers.length === 0) return;

    let active = true;
    void (async () => {
      try {
        const customerKeys = customers.map((customer) => customer.accountCode);
        const { data, error } = await supabase
          .from('customer_documents')
          .select('customer_key')
          .in('customer_key', customerKeys);
        if (error) throw error;
        if (!active) return;

        const counts: Record<string, number> = {};
        (data || []).forEach((item) => {
          const customerKey = item.customer_key as string;
          counts[customerKey] = (counts[customerKey] || 0) + 1;
        });
        setCustomerDocumentCounts(counts);
        customers.forEach((customer) => {
          updateCustomerLegalStatus(
            customer.id,
            (counts[customer.accountCode] || 0) > 0,
          );
        });
      } catch (error) {
        console.error('Failed to synchronize customer legality status.', error);
      }
    })();

    return () => { active = false; };
  }, []);
  const [executiveOverviewOpen, setExecutiveOverviewOpen] = useState(false);
  const [shipmentModalJobId, setShipmentModalJobId] = useState<string | null>(null);
  const [shipmentForm, setShipmentForm] = useState({
    carrierName: '',
    vesselOrFlight: '',
    containerNo: '',
    blNumber: '',
    pibAjuNo: '',
    etd: '',
    eta: '',
    origin: '',
    destination: '',
    status: 'booking_confirmed' as JobStatus,
    trackingUrl: '',
    shipmentNote: '',
  });
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [customerEditForm, setCustomerEditForm] = useState({
    companyName: '',
    contactPerson: '',
    email: '',
    phone: '',
    address: '',
    creditTerms: '',
  });
  const [editingVendorId, setEditingVendorId] = useState<string | null>(null);
  const [deletingVendorId, setDeletingVendorId] = useState<string | null>(null);
  const [vendorEditForm, setVendorEditForm] = useState({
    picName: '',
    name: '',
    country: '',
    email: '',
    phone: '',
  });
  const SALES_JOB_PAGE_SIZE = 10;

  const openShipmentModal = (job: Job) => {
    setSuccessMessage('');
    setShipmentModalJobId(job.id);
    setShipmentForm({
      carrierName: job.carrierName || '',
      vesselOrFlight: job.vesselOrFlight === 'TBD' ? '' : (job.vesselOrFlight || ''),
      containerNo: job.containerNo === 'TBD' ? '' : (job.containerNo || ''),
      blNumber: job.blNumber || '',
      pibAjuNo: job.pibAjuNo || '',
      etd: toDateInputValue(job.etd),
      eta: toDateInputValue(job.eta),
      origin: job.origin === 'TBD' ? '' : (job.origin || ''),
      destination: job.destination === 'TBD' ? '' : (job.destination || ''),
      status: job.status || 'booking_confirmed',
      trackingUrl: job.trackingUrl || '',
      shipmentNote: job.shipmentNote || '',
    });
  };

  const openJobIssueModal = (quotation: Quotation) => {
    setActionError('');
    setSuccessMessage('');
    setQuotationToIssue(quotation);
    setJobNumberPrefix(`HPL-${new Date().getFullYear()}`);
    setEximPicForm('');
    setJobShipmentNoteForm('');
    setNegativeMarginApproved(false);
  };

  const handleConfirmJobIssue = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!quotationToIssue) return;
    const { fullNumber } = getNextJobNumberParts(jobs, jobNumberPrefix);
    if (!fullNumber) {
      setActionError('Kode awalan Job Number wajib diisi.');
      return;
    }
    const margin = quotationToIssue.totalSellingEst - quotationToIssue.totalCostEst;
    if (margin < 0 && !negativeMarginApproved) {
      setActionError('Persetujuan margin minus wajib dicentang sebelum Job Number diterbitkan.');
      return;
    }

    if (runAction(() => createJobFromQuotation(quotationToIssue.id, {
      jobNumber: fullNumber,
      eximPic: eximPicForm,
      shipmentNote: jobShipmentNoteForm,
    }))) {
      setSuccessMessage(`Job ${fullNumber} berhasil diterbitkan dan siap diproses Exim.`);
      setQuotationToIssue(null);
    }
  };

  const handleSaveShipmentInfo = (event: React.FormEvent) => {
    event.preventDefault();
    if (!shipmentModalJobId) return;
    if (runAction(() => updateJobShipmentInfo(shipmentModalJobId, shipmentForm))) {
      setSelectedJobDetail((prev) => (prev && prev.id === shipmentModalJobId ? { ...prev, ...shipmentForm } : prev));
      setShipmentModalJobId(null);
      setSuccessMessage('Info shipment berhasil diperbarui.');
    }
  };

  useEffect(() => {
    if (!salesFilterOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (salesFilterRef.current && !salesFilterRef.current.contains(event.target as Node)) {
        setSalesFilterOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSalesFilterOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [salesFilterOpen]);
  const [revisionId, setRevisionId] = useState<string | null>(null);
  const [revision, setRevision] = useState({
    serviceType: '',
    cargoDescription: '',
    totalSellingEst: 0,
    totalCostEst: 0,
    validUntil: '',
    rfqNo: '',
    incoterm: '',
    rateSections: createDefaultQuotationRateSections(),
  });
  const [incoterms, setIncoterms] = useState<Record<string, string>>({});
  const [documentsConfirmed, setDocumentsConfirmed] = useState<Record<string, boolean>>({});
  const [extraCosts, setExtraCosts] = useState<Record<string, number>>({});
  const [extraCostDescriptions, setExtraCostDescriptions] = useState<Record<string, string>>({});
  const [customsDocumentNotes, setCustomsDocumentNotes] = useState<Record<string, string>>({});
  const [vendorForm, setVendorForm] = useState({
    picName: '',
    name: '',
    country: '',
    email: '',
    phone: '',
  });
  const [fieldTaskForm, setFieldTaskForm] = useState({
    jobId: '',
    description: '',
    opsSelection: '',
    customOpsName: '',
    dueDate: '',
  });
  const prospectDraftUserKey = encodeURIComponent(user?.id || 'guest');
  const prospectDraftStorageKey = `hopelmar.form-state-draft.v1.${prospectDraftUserKey}.customers.prospect-form`;
  const legacyProspectDraftStorageKey = `hopelmar.form-draft.v1.${prospectDraftUserKey}.customers.prospect-form`;
  const [prospectDraftLoadedKey, setProspectDraftLoadedKey] = useState(prospectDraftStorageKey);
  const [prospectForm, setProspectForm] = useState(() => (
    readProspectFormDraft(prospectDraftStorageKey, legacyProspectDraftStorageKey)
  ));
  useEffect(() => {
    if (prospectDraftLoadedKey === prospectDraftStorageKey) return;
    setProspectForm(readProspectFormDraft(prospectDraftStorageKey, legacyProspectDraftStorageKey));
    setProspectDraftLoadedKey(prospectDraftStorageKey);
  }, [legacyProspectDraftStorageKey, prospectDraftLoadedKey, prospectDraftStorageKey]);
  useEffect(() => {
    if (prospectDraftLoadedKey !== prospectDraftStorageKey) return;
    try {
      if (Object.values(prospectForm).some((value) => value.trim())) {
        window.localStorage.setItem(prospectDraftStorageKey, JSON.stringify(prospectForm));
      } else {
        window.localStorage.removeItem(prospectDraftStorageKey);
      }
    } catch (error) {
      console.error('Failed to save prospect form draft.', error);
    }
  }, [prospectDraftLoadedKey, prospectDraftStorageKey, prospectForm]);
  const [cashForm, setCashForm] = useState(createCashForm);
  const [cashReportMode, setCashReportMode] = useState<'daily' | 'monthly'>('daily');
  const [cashReportDate, setCashReportDate] = useState(getLocalDateString());
  const [cashReportMonth, setCashReportMonth] = useState(getLocalDateString().slice(0, 7));
  const [paymentForms, setPaymentForms] = useState<Record<string, number>>({});
  const [paymentMethodForms, setPaymentMethodForms] = useState<Record<string, PaymentMethod>>({});
  const [debitNoteForm, setDebitNoteForm] = useState<{
    jobId: string;
    debitNoteNo: string;
    attn: string;
    awbNo: string;
    pengajuanNo: string;
    shipmentHeader: string;
    stampFee: boolean;
    items: DebitNoteLineItem[];
  }>({
    jobId: '',
    debitNoteNo: '',
    attn: '',
    awbNo: '',
    pengajuanNo: '',
    shipmentHeader: '',
    stampFee: false,
    items: [{ description: '', unitPrice: 0, quantity: 1, amount: 0 }],
  });
  const [quotationForm, setQuotationForm] = useState<QuotationFormState>(() => restoreQuotationFormState(
    user?.id,
    createQuotationFormState(customers),
  ));
  const quotationFormRef = useRef(quotationForm);
  quotationFormRef.current = quotationForm;

  useEffect(() => {
    if (!user?.id) return;
    try {
      window.sessionStorage.setItem(quotationDraftKey(user.id), JSON.stringify(quotationForm));
    } catch (error) {
      console.error('Failed to save the quotation draft.', error);
    }
  }, [quotationForm, user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    const flushDraft = () => {
      try {
        window.sessionStorage.setItem(quotationDraftKey(user.id), JSON.stringify(quotationFormRef.current));
      } catch (error) {
        console.error('Failed to flush the quotation draft.', error);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' || document.hidden) {
        flushDraft();
      }
    };

    window.addEventListener('blur', flushDraft);
    window.addEventListener('pagehide', flushDraft);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('blur', flushDraft);
      window.removeEventListener('pagehide', flushDraft);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user?.id]);

  const role = userRole;
  useEffect(() => {
    if (role !== 'super_admin') return;
    if (activeTab !== 'business-monitoring') {
      if (businessMonitoringFocus) setBusinessMonitoringFocus('');
      return;
    }
    if (!businessMonitoringFocus) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(`business-column-${businessMonitoringFocus}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'center',
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeTab, businessMonitoringFocus, role]);

  const workspaceNotifications = useMemo<WorkspaceNotification[]>(() => {
    const items: WorkspaceNotification[] = [];
    const push = (id: string, title: string, message: string, tab: string) => {
      items.push({ id, title, message, tab });
    };

    if (role === 'sales_marketing') {
      quotations.filter((item) => item.workflowStage === 'customer_review'
        || item.workflowStage === 'revision_requested'
        || item.workflowStage === 'legality_check').forEach((item) => {
        push(`quotation-${item.id}-${item.workflowStage}`, 'Quotation perlu ditindaklanjuti', `${item.quotationNo} · ${item.customerName} · ${quotationStageLabels[item.workflowStage]}`, 'quotations');
      });
      customers.filter((item) => !item.npwpVerified).forEach((item) => {
        push(`customer-legal-${item.id}`, 'Legalitas customer belum lengkap', `${item.companyName} perlu pemeriksaan dokumen legalitas.`, 'customers');
      });
    }

    if (role === 'sales_support') {
      quotations.filter((item) => item.workflowStage === 'ready_for_support').forEach((item) => {
        push(`quotation-${item.id}-ready_for_support`, 'Quotation siap diproses', `${item.quotationNo} · ${item.customerName} siap dibuatkan Job Order.`, 'job-orders');
      });
      jobs.filter((item) => item.workflowStage === 'needs_extra_cost_decision'
        || item.workflowStage === 'support_extra_cost').forEach((item) => {
        push(`job-${item.id}-${item.workflowStage}`, 'Job perlu tindak lanjut Support', `${item.jobNo} · ${item.customerName} · ${jobStageLabels[item.workflowStage]}`, 'extra-costs');
      });
    }

    if (role === 'exim') {
      jobs.filter((item) => item.workflowStage === 'exim_work').forEach((item) => {
        push(`job-${item.id}-exim_work`, 'Dokumen job perlu dilengkapi', `${item.jobNo} · ${item.customerName} menunggu dokumen dan Incoterm.`, 'customs-documents');
      });
      documents.filter((item) => item.status === 'Rejected').forEach((item) => {
        push(`document-${item.id}-Rejected`, 'Dokumen perlu diperbaiki', `${item.jobNo} · ${item.documentName} ditolak. Perbaiki dan unggah ulang dari laptop/PC.`, 'customs-documents');
      });
    }

    if (role === 'admin_invoice') {
      jobs.filter((item) => item.workflowStage === 'ready_for_invoice').forEach((item) => {
        push(`job-${item.id}-ready_for_invoice`, 'Job siap dibuatkan invoice', `${item.jobNo} · ${item.customerName} menunggu invoice.`, 'billing');
      });
    }

    if (role === 'admin_invoice') {
      invoices.filter((item) => item.outstandingBalance > 0
        && (item.status === 'unpaid' || item.status === 'partial' || item.status === 'overdue')).forEach((item) => {
        push(`invoice-${item.id}-${item.status}`, 'Invoice belum lunas', `${item.invoiceNo} · ${item.customerName} · Sisa ${currency(item.outstandingBalance)}.`, 'soa');
      });
    }

    if (role === 'sales_support') {
      documents.filter((item) => item.status === 'Pending').forEach((item) => {
        push(
          `document-${item.id}-Pending`,
          'Dokumen menunggu verifikasi',
          `${item.jobNo} · ${item.documentName} perlu diperiksa oleh Sales Support.`,
          'job-orders',
        );
      });
    }
    return items;
  }, [customers, documents, invoices, jobs, quotations, role]);

  const globalSearchResults = useMemo<WorkspaceSearchResult[]>(() => {
    const term = globalSearch.trim().toLowerCase();
    if (!term) return [];
    const results: WorkspaceSearchResult[] = [];
    jobs.forEach((job) => {
      if ([job.jobNo, job.customerName, job.blNumber || '', job.serviceType, job.origin, job.destination]
        .some((value) => String(value ?? '').toLowerCase().includes(term))) {
        results.push({ id: `job-${job.id}`, label: job.jobNo, detail: `${job.customerName} · ${job.serviceType} · ${job.blNumber || 'No. BL/AWB belum ada'}`, tab: 'job-history' });
      }
    });
    if (role === 'sales_marketing' || role === 'sales_support') {
      quotations.forEach((item) => {
        if ([item.quotationNo, item.customerName, item.serviceType].some((value) => value.toLowerCase().includes(term))) {
          results.push({ id: `quotation-${item.id}`, label: item.quotationNo, detail: `${item.customerName} · ${item.serviceType}`, tab: 'quotations' });
        }
      });
    }
    if (role === 'sales_marketing' || role === 'sales_support') {
      customers.forEach((item) => {
        if ([item.companyName, item.accountCode, item.contactPerson, item.email].some((value) => value.toLowerCase().includes(term))) {
          results.push({ id: `customer-${item.id}`, label: item.companyName, detail: `${item.accountCode} · ${item.contactPerson}`, tab: 'customers' });
        }
      });
    }
    return results.slice(0, 10);
  }, [customers, globalSearch, jobs, quotations, role]);
  if (!role) return null;

  const roleTitle = roleTitles[role];
  const activeLabel = roleNavItems[role].find((item) => item.id === activeTab)?.label || roleTitle;
  const openBusinessMonitoring = (focusColumn = 'A') => {
    setBusinessMonitoringFocus(focusColumn);
    setActiveTab('business-monitoring');
  };

  const runAction = (action: () => void): boolean => {
    setActionError('');
    setSuccessMessage('');
    setFormError('');
    try {
      action();
      clearLastSubmittedFormDraft();
      return true;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Proses gagal. Silakan coba lagi.');
      return false;
    }
  };

  const handleCreateQuotation = (event: React.FormEvent) => {
    event.preventDefault();
    setFormError('');
    setQuotationConfirmationOpen(true);
  };

  const confirmCreateQuotation = () => {
    setQuotationConfirmationOpen(false);
    setFormError('');
    const isManualCustomer = quotationForm.customerId === 'other';
    const customer = isManualCustomer
      ? null
      : customers.find((item) => item.id === quotationForm.customerId);
    const manualCustomerName = quotationForm.manualCustomerName.trim();
    if (!isManualCustomer && !customer) {
      setFormError('Pilih customer sebelum membuat quotation.');
      return;
    }
    if (isManualCustomer && !manualCustomerName) {
      setFormError('Nama customer wajib diisi ketika memilih Lainnya.');
      return;
    }
    if (isManualCustomer && !quotationForm.manualCustomerAddress.trim()) {
      setFormError('Alamat customer wajib diisi ketika memilih Lainnya.');
      return;
    }
    if (!normalizeSalesPerson(quotationForm.salesPic)) {
      setFormError('Pilih Sales PIC untuk quotation.');
      return;
    }
    const rateLines = [
      ...quotationForm.rateSections.oceanFreight.map((line) => ({ line, section: 'oceanFreight' as const })),
      ...quotationForm.rateSections.exw.map((line) => ({ line, section: 'exw' as const })),
      ...quotationForm.rateSections.oceanImportHandling.map((line) => ({ line, section: 'oceanImportHandling' as const })),
    ];
    const invalidRate = rateLines.some(({ line, section }) => getQuotationRateValues(
      quotationForm.rateSections,
      section,
      line,
    ).some((rate) => typeof rate === 'number' && (!Number.isFinite(rate) || rate < 0)));
    if (invalidRate) {
      setFormError('Tarif quotation harus berupa angka nol atau lebih.');
      return;
    }
    const pricedLines = rateLines.filter(({ line, section }) => getQuotationRateValues(
      quotationForm.rateSections,
      section,
      line,
    ).some((rate) => rate !== null && rate !== ''));
    if (!pricedLines.length) {
      setFormError('Isi setidaknya satu tarif pada tabel penawaran.');
      return;
    }
    if (pricedLines.some(({ line, section }) => (
      getQuotationRateColumns(quotationForm.rateSections, section).some((column) => column.field === 'currency')
      && !line.currency.trim()
    ))) {
      setFormError('Isi mata uang pada setiap baris yang memiliki tarif.');
      return;
    }
    const totalSellingEst = Number(quotationForm.totalSellingEst);
    if (totalSellingEst <= 0 || quotationForm.totalCostEst < 0) {
      setFormError('Total penawaran harus lebih dari nol dan estimasi biaya tidak boleh negatif.');
      return;
    }

    const saved = runAction(() => {
      let customerId = customer?.id || '';
      let customerName = customer?.companyName || '';

      if (isManualCustomer) {
        customerId = addCustomer({
          accountCode: `#CUSTOMER-${String(customers.length + 1).padStart(4, '0')}`,
          companyName: manualCustomerName,
          category: 'Customer insidental',
          contactPerson: 'Belum diisi',
          roleTitle: 'PIC',
          phone: 'Belum diisi',
          email: 'Belum diisi',
          address: quotationForm.manualCustomerAddress.trim(),
          npwpVerified: false,
          totalTeu: 0,
          airWeightKg: 0,
          creditTerms: quotationForm.paymentTerms || 'Belum ditentukan',
          creditStatus: 'Belum ditentukan',
          industry: 'Belum ditentukan',
          status: 'Inactive',
          region: 'Belum ditentukan',
          salesPic: quotationForm.salesPic,
          createdAt: new Date().toISOString().slice(0, 10),
        });
        customerName = manualCustomerName;
      }

      addQuotation({
        quotationNo: `QUO-HPL-${new Date().getFullYear()}-${String(quotations.length + 1).padStart(4, '0')}`,
        customerId,
        customerName,
        customerType: isManualCustomer ? 'incidental' : quotationForm.customerType,
        salesPic: quotationForm.salesPic,
        rfqNo: quotationForm.rfqNo.trim(),
        incoterm: quotationForm.incoterm.trim(),
        origin: quotationForm.origin,
        destination: quotationForm.destination,
        serviceType: quotationForm.serviceType,
        cargoDescription: quotationForm.cargoDescription,
        totalSellingEst,
        totalCostEst: Number(quotationForm.totalCostEst),
        issuedAt: new Date().toISOString().slice(0, 10),
        paymentTerms: quotationForm.paymentTerms,
        notes: quotationForm.notes,
        subtotal: totalSellingEst,
        taxAmount: 0,
        rateSections: quotationForm.rateSections,
        status: isManualCustomer
          ? 'sent'
          : (quotationForm.customerType === 'regular' ? 'Approved' : 'sent'),
        validUntil: quotationForm.validUntil,
        workflowStage: isManualCustomer
          ? 'customer_review'
          : (quotationForm.customerType === 'regular' ? 'ready_for_support' : 'customer_review'),
      });
    });
    if (saved) setQuotationForm((current) => ({
      ...current,
      manualCustomerName: '',
      manualCustomerAddress: '',
      rfqNo: '',
      incoterm: '',
      serviceType: '',
      cargoDescription: '',
      origin: '',
      destination: '',
      totalSellingEst: 0,
      totalCostEst: 0,
      notes: '',
      rateSections: createDefaultQuotationRateSections(),
    }));
  };

  const startRevision = (quotation: Quotation) => {
    setRevisionId(quotation.id);
    setRevision({
      serviceType: quotation.serviceType,
      cargoDescription: quotation.cargoDescription,
      totalSellingEst: quotation.totalSellingEst,
      totalCostEst: quotation.totalCostEst,
      validUntil: quotation.validUntil,
      rfqNo: quotation.rfqNo || '',
      incoterm: quotation.incoterm || '',
      rateSections: quotation.rateSections
        ? {
            freightType: quotation.rateSections.freightType || 'ocean',
            oceanFreight: quotation.rateSections.oceanFreight.map((line) => ({
              ...line,
              additionalRates: line.additionalRates ? { ...line.additionalRates } : undefined,
            })),
            exw: quotation.rateSections.exw.map((line) => ({
              ...line,
              additionalRates: line.additionalRates ? { ...line.additionalRates } : undefined,
            })),
            oceanImportHandling: quotation.rateSections.oceanImportHandling.map((line) => ({
              ...line,
              additionalRates: line.additionalRates ? { ...line.additionalRates } : undefined,
            })),
            additionalColumns: quotation.rateSections.additionalColumns
              ? {
                  oceanFreight: quotation.rateSections.additionalColumns.oceanFreight?.map((column) => ({ ...column })),
                  exw: quotation.rateSections.additionalColumns.exw?.map((column) => ({ ...column })),
                  oceanImportHandling: quotation.rateSections.additionalColumns.oceanImportHandling?.map((column) => ({ ...column })),
                }
              : undefined,
            columns: quotation.rateSections.columns
              ? {
                  oceanFreight: quotation.rateSections.columns.oceanFreight?.map((column) => ({ ...column })),
                  exw: quotation.rateSections.columns.exw?.map((column) => ({ ...column })),
                  oceanImportHandling: quotation.rateSections.columns.oceanImportHandling?.map((column) => ({ ...column })),
                }
              : undefined,
          }
        : createDefaultQuotationRateSections(),
    });
  };

  const handleRevision = (event: React.FormEvent, quotationId: string) => {
    event.preventDefault();
    const rateLines = [
      ...revision.rateSections.oceanFreight.map((line) => ({ line, section: 'oceanFreight' as const })),
      ...revision.rateSections.exw.map((line) => ({ line, section: 'exw' as const })),
      ...revision.rateSections.oceanImportHandling.map((line) => ({ line, section: 'oceanImportHandling' as const })),
    ];
    if (rateLines.some(({ line, section }) => getQuotationRateValues(
      revision.rateSections,
      section,
      line,
    ).some((rate) => typeof rate === 'number' && (!Number.isFinite(rate) || rate < 0)))) {
      setFormError('Tarif quotation harus berupa angka nol atau lebih.');
      return;
    }
    const pricedLines = rateLines.filter(({ line, section }) => getQuotationRateValues(
      revision.rateSections,
      section,
      line,
    ).some((rate) => rate !== null && rate !== ''));
    if (!pricedLines.length) {
      setFormError('Isi setidaknya satu tarif pada tabel penawaran.');
      return;
    }
    if (pricedLines.some(({ line, section }) => (
      getQuotationRateColumns(revision.rateSections, section).some((column) => column.field === 'currency')
      && !line.currency.trim()
    ))) {
      setFormError('Isi mata uang pada setiap baris yang memiliki tarif.');
      return;
    }
    if (revision.totalSellingEst <= 0 || revision.totalCostEst < 0) {
      setFormError('Total penawaran harus lebih dari nol dan estimasi biaya tidak boleh negatif.');
      return;
    }
    if (runAction(() => reviseQuotation(quotationId, revision))) setRevisionId(null);
  };

  const handleCreateProspect = (event: React.FormEvent) => {
    event.preventDefault();
    const companyName = prospectForm.companyName.trim();
    const salesPic = prospectForm.salesPic.trim();
    if (!companyName || !prospectForm.email.trim() || !prospectForm.phone.trim() || !salesPic) {
      setFormError('Nama perusahaan, email, nomor telepon, dan Sales PIC wajib diisi.');
      return;
    }
    const saved = runAction(() => addCustomer({
      companyName,
      salesPic,
      accountCode: `#PROSPECT-${String(customers.length + 1).padStart(4, '0')}`,
      category: 'Prospek',
      contactPerson: prospectForm.contactPerson.trim() || 'Belum diisi',
      roleTitle: 'PIC',
      phone: prospectForm.phone.trim(),
      email: prospectForm.email.trim(),
      address: 'Belum diisi',
      npwpVerified: false,
      totalTeu: 0,
      airWeightKg: 0,
      creditTerms: 'Belum ditentukan',
      creditStatus: 'Prospek',
      industry: 'Belum ditentukan',
      status: 'Inactive',
      region: 'Belum ditentukan',
    }));
    if (saved) {
      setProspectForm({ companyName: '', contactPerson: '', email: '', phone: '', salesPic: '' });
      setFormError('');
    }
  };

  const handleAddVendor = (event: React.FormEvent) => {
    event.preventDefault();
    if (runAction(() => addVendor(vendorForm))) {
      setVendorForm({ picName: '', name: '', country: '', email: '', phone: '' });
    }
  };

  const handleAddFieldTask = (event: React.FormEvent) => {
    event.preventDefault();
    const job = jobs.find((item) => item.id === fieldTaskForm.jobId);
    if (!job) {
      setFormError('Pilih job untuk task lapangan.');
      return;
    }
    const resolvedOpsName = fieldTaskForm.opsSelection === 'other'
      ? fieldTaskForm.customOpsName.trim()
      : fieldTaskForm.opsSelection.trim();
    if (!resolvedOpsName) {
      setFormError('Pilih atau ketik nama ops lapangan.');
      return;
    }
    if (!fieldTaskForm.dueDate) {
      setFormError('Pilih due date task lapangan.');
      return;
    }
    if (runAction(() => addFieldTask({
      jobId: job.id,
      jobNumber: job.jobNo,
      description: fieldTaskForm.description,
      opsName: resolvedOpsName,
      createdAt: getLocalDateString(),
      dueDate: fieldTaskForm.dueDate,
    }))) {
      setFieldTaskForm({ jobId: '', description: '', opsSelection: '', customOpsName: '', dueDate: '' });
    }
  };

  const handleDownloadDocument = async (storagePath: string) => {
    setActionError('');
    try {
      if (storagePath.startsWith('http')) {
        window.open(storagePath, '_blank', 'noopener,noreferrer');
        return;
      }
      const { data, error } = await supabase.storage.from('job-documents').createSignedUrl(storagePath, 60);
      if (error) throw error;
      const link = document.createElement('a');
      link.href = data.signedUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    } catch (error) {
      setActionError(error instanceof Error ? `Dokumen tidak dapat dibuka: ${error.message}` : 'Dokumen tidak dapat dibuka.');
    }
  };

  const handlePayment = (event: React.FormEvent, invoiceId: string) => {
    event.preventDefault();
    const invoice = invoices.find((item) => item.id === invoiceId);
    if (!invoice) {
      setFormError('Invoice tidak ditemukan.');
      return;
    }
    const paymentMethod = paymentMethodForms[invoiceId] || invoice.paymentMethod || 'Kredit';
    const amount = paymentMethod === 'COD' ? invoice.outstandingBalance : paymentForms[invoiceId] || 0;
    if (runAction(() => updateInvoiceStatus(invoiceId, amount, paymentMethod))) {
      setPaymentForms({ ...paymentForms, [invoiceId]: 0 });
    }
  };

  const handlePettyCash = (event: React.FormEvent) => {
    event.preventDefault();
    if (runAction(() => addPettyCashEntry(cashForm.expenseDate, cashForm.items, cashForm.entryType))) {
      setCashForm(createCashForm());
    }
  };

  const handleDebitNote = (event: React.FormEvent) => {
    event.preventDefault();
    const validItems = debitNoteForm.items.map((item) => ({
      description: item.description.trim(),
      quantity: item.quantity || 1,
      unitPrice: item.unitPrice || 0,
      amount: (item.quantity || 1) * (item.unitPrice || 0),
    })).filter((item) => item.description && item.amount > 0);
    const itemsTotal = validItems.reduce((sum, item) => sum + item.amount, 0);
    const stampAmount = debitNoteForm.stampFee ? 10000 : 0;
    const totalAmount = itemsTotal + stampAmount;
    const summaryReason = validItems.map((item) => item.description).join(', ');
    if (runAction(() => addDebitNote(debitNoteForm.jobId, totalAmount, summaryReason, {
      debitNoteNo: debitNoteForm.debitNoteNo,
      attn: debitNoteForm.attn,
      awbNo: debitNoteForm.awbNo,
      pengajuanNo: debitNoteForm.pengajuanNo,
      shipmentHeader: debitNoteForm.shipmentHeader,
      stampFee: stampAmount,
      items: validItems,
    }))) {
      setDebitNoteForm({
        jobId: '',
        debitNoteNo: '',
        attn: '',
        awbNo: '',
        pengajuanNo: '',
        shipmentHeader: '',
        stampFee: false,
        items: [{ description: '', unitPrice: 0, quantity: 1, amount: 0 }],
      });
    }
  };

  const renderSales = () => {
    const visibleQuotations = pendingQuotationFilter
      ? quotations.filter((quotation) => ['customer_review', 'revision_requested', 'legality_check'].includes(quotation.workflowStage))
      : quotations;
    const selectedQuotationCustomer = customers.find((customer) => customer.id === quotationForm.customerId);
    const selectedQuotationCustomerName = quotationForm.customerId === 'other'
      ? quotationForm.manualCustomerName
      : selectedQuotationCustomer?.companyName;
    const selectedQuotationCustomerAddress = quotationForm.customerId === 'other'
      ? quotationForm.manualCustomerAddress
      : selectedQuotationCustomer?.address;
    const quotationNoPreview = `QUO-HPL-${new Date().getFullYear()}-${String(quotations.length + 1).padStart(4, '0')}`;
    const issueDate = new Date().toLocaleDateString('id-ID');

    return (
    <div className="space-y-5">
      <Panel title="Buat quotation" subtitle="Quotation customer regular langsung ke Sales Support; quotation insidental dikirim ke customer untuk disetujui atau direvisi.">
        <form id="quotation-form" onSubmit={handleCreateQuotation} className="space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-5 border-b-4 border-orange-500 pb-4">
            <div className="rounded-lg bg-slate-50 p-4">
              <p className="text-sm font-black text-blue-800">PT Hopelmar International</p>
              <p className="mt-1 text-xs text-slate-500">Freight Forwarding &amp; Logistics</p>
            </div>
            <div className="min-w-[220px] flex-1 text-right">
              <h3 className="text-2xl font-black text-slate-800">QUOTATION</h3>
              <p className="mt-2 text-xs text-slate-500">Quotation No.: <strong className="text-slate-800">{quotationNoPreview}</strong></p>
              <p className="mt-1 text-xs text-slate-500">Date: <strong className="text-slate-800">{issueDate}</strong></p>
              <label className="mt-1 flex items-center justify-end gap-2 text-xs text-slate-500">
                Valid Through
                <input required type="date" value={quotationForm.validUntil} onChange={(event) => setQuotationForm({ ...quotationForm, validUntil: event.target.value })} className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-800" />
              </label>
            </div>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <div className="space-y-3">
              <p className="border-b border-slate-300 pb-2 text-xs font-bold uppercase text-slate-700">Receiver</p>
              <label className="block space-y-1 text-xs font-semibold text-slate-600">
                Customer
                <select required value={quotationForm.customerId} onChange={(event) => {
                  const customer = customers.find((item) => item.id === event.target.value);
                  setQuotationForm({
                    ...quotationForm,
                    customerId: event.target.value,
                    manualCustomerName: event.target.value === 'other' ? quotationForm.manualCustomerName : '',
                    manualCustomerAddress: event.target.value === 'other' ? quotationForm.manualCustomerAddress : '',
                    customerType: event.target.value === 'other' ? 'incidental' : quotationForm.customerType,
                    paymentTerms: customer?.creditTerms || '',
                  });
                }} className="w-full rounded border border-slate-300 px-3 py-2 text-sm">
                  <option value="">Pilih customer</option>
                  {customers.map((customer) => <CustomerOption key={customer.id} customer={customer} />)}
                  <option value="other">Lainnya</option>
                </select>
              </label>
              {quotationForm.customerId === 'other' && (
                <>
                  <label className="block space-y-1 text-xs font-semibold text-slate-600">
                    Nama customer
                    <input
                      required
                      type="text"
                      placeholder="Masukkan nama customer"
                      value={quotationForm.manualCustomerName}
                      onChange={(event) => setQuotationForm({ ...quotationForm, manualCustomerName: event.target.value })}
                      className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block space-y-1 text-xs font-semibold text-slate-600">
                    Alamat customer
                    <textarea
                      required
                      rows={2}
                      placeholder="Masukkan alamat customer"
                      value={quotationForm.manualCustomerAddress}
                      onChange={(event) => setQuotationForm({ ...quotationForm, manualCustomerAddress: event.target.value })}
                      className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
                    />
                  </label>
                </>
              )}
              <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                <p className="font-bold text-slate-800">{selectedQuotationCustomerName || 'Nama customer'}</p>
                <p className="mt-1">{selectedQuotationCustomerAddress || 'Alamat customer belum tersedia'}</p>
                {selectedQuotationCustomer && <p className="mt-1">{selectedQuotationCustomer.email} · {selectedQuotationCustomer.phone}</p>}
              </div>
              <label className="block space-y-1 text-xs font-semibold text-slate-600">
                Tipe customer
                <select value={quotationForm.customerType} onChange={(event) => setQuotationForm({ ...quotationForm, customerType: event.target.value as 'regular' | 'incidental' })} className="w-full rounded border border-slate-300 px-3 py-2 text-sm">
                  <option value="regular">Regular</option>
                  <option value="incidental">Insidental / customer baru</option>
                </select>
              </label>
              <label className="block space-y-1 text-xs font-semibold text-slate-600">
                Sales PIC
                <select required value={quotationForm.salesPic} onChange={(event) => setQuotationForm({ ...quotationForm, salesPic: event.target.value })} className="w-full rounded border border-slate-300 px-3 py-2 text-sm">
                  <option value="">Pilih Sales PIC</option>
                  {salesTeamMembers.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
              <label className="block space-y-1 text-xs font-semibold text-slate-600">
                RFQ No.
                <input value={quotationForm.rfqNo} onChange={(event) => setQuotationForm({ ...quotationForm, rfqNo: event.target.value })} className="w-full rounded border border-slate-300 px-3 py-2 text-sm" />
              </label>
            </div>
            <div className="space-y-3">
              <p className="border-b border-slate-300 pb-2 text-xs font-bold uppercase text-slate-700">Informasi penawaran</p>
              <label className="block space-y-1 text-xs font-semibold text-slate-600">
                Services
                <input required value={quotationForm.serviceType} onChange={(event) => setQuotationForm({ ...quotationForm, serviceType: event.target.value })} placeholder="Ocean Freight, Air Freight..." className="w-full rounded border border-slate-300 px-3 py-2 text-sm" />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  POL / Asal
                  <input required value={quotationForm.origin} onChange={(event) => setQuotationForm({ ...quotationForm, origin: event.target.value })} className="w-full rounded border border-slate-300 px-3 py-2 text-sm" />
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  POD / Tujuan
                  <input required value={quotationForm.destination} onChange={(event) => setQuotationForm({ ...quotationForm, destination: event.target.value })} className="w-full rounded border border-slate-300 px-3 py-2 text-sm" />
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  Incoterm
                  <select value={quotationForm.incoterm} onChange={(event) => setQuotationForm({ ...quotationForm, incoterm: event.target.value })} className="w-full rounded border border-slate-300 px-3 py-2 text-sm">
                    <option value="">Pilih Incoterm</option>
                    {incotermOptions.map((term) => <option key={term} value={term}>{term}</option>)}
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  Estimasi biaya internal (Rp)
                  <input required min="0" type="number" value={quotationForm.totalCostEst} onChange={(event) => setQuotationForm({ ...quotationForm, totalCostEst: Number(event.target.value) })} className="w-full rounded border border-slate-300 px-3 py-2 text-sm" />
                </label>
                <label className="space-y-1 text-xs font-semibold text-slate-600">
                  Estimasi selling untuk workflow (Rp)
                  <input required min="1" type="number" value={quotationForm.totalSellingEst || ''} onChange={(event) => setQuotationForm({ ...quotationForm, totalSellingEst: Number(event.target.value) })} className="w-full rounded border border-slate-300 px-3 py-2 text-sm" />
                </label>
              </div>
              <label className="block space-y-1 text-xs font-semibold text-slate-600">
                Payment Conditions
                <textarea rows={2} value={quotationForm.paymentTerms} onChange={(event) => setQuotationForm({ ...quotationForm, paymentTerms: event.target.value })} placeholder="Contoh: 30 hari setelah invoice" className="w-full rounded border border-slate-300 px-3 py-2 text-sm" />
              </label>
            </div>
          </div>

          <label className="block space-y-1 text-xs font-semibold text-slate-600">
            Deskripsi barang / kargo
            <textarea required value={quotationForm.cargoDescription} onChange={(event) => setQuotationForm({ ...quotationForm, cargoDescription: event.target.value })} rows={2} className="w-full rounded border border-slate-300 px-3 py-2 text-sm" />
          </label>

          <div className="space-y-2">
            <div>
              <h4 className="text-sm font-bold text-slate-800">Rincian tarif</h4>
              <p className="text-[11px] text-slate-500">Isi mata uang dan tarif sesuai ukuran/jenis pengiriman. Estimasi selling internal di atas dipakai untuk alur Job Order dan invoice, bukan dicetak sebagai total tarif.</p>
            </div>
            <QuotationRateEditor
              value={quotationForm.rateSections}
              incoterm={quotationForm.incoterm}
              onChange={(rateSections) => setQuotationForm((current) => ({ ...current, rateSections }))}
            />
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4 border-t border-slate-200 pt-4">
            <label className="min-w-[240px] flex-1 space-y-1 text-xs font-semibold text-slate-600">
              Notes
              <textarea rows={2} value={quotationForm.notes} onChange={(event) => setQuotationForm({ ...quotationForm, notes: event.target.value })} className="w-full rounded border border-slate-300 px-3 py-2 text-sm" />
            </label>
            <div className="w-full max-w-sm space-y-2 text-xs">
              <div className="flex justify-between"><span>Estimasi margin internal</span><strong>{currency(quotationForm.totalSellingEst - quotationForm.totalCostEst)}</strong></div>
              <button type="submit" className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-3 text-sm font-bold text-white shadow-sm shadow-blue-700/20 transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2">
                <FileText className="h-4 w-4" />
                Buat &amp; kirim quotation
              </button>
            </div>
          </div>
        </form>
        {formError && <p role="alert" className="mt-3 text-xs text-red-700">{formError}</p>}
      </Panel>

      <Panel title="Quotations" subtitle="Catat persetujuan atau permintaan revisi dari customer.">
        {pendingQuotationFilter && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <span>Filter: Pending / Menunggu tindak lanjut</span>
            <button type="button" onClick={() => setPendingQuotationFilter(false)} className="font-bold underline">
              Tampilkan semua
            </button>
          </div>
        )}
        <div className="space-y-3">
          {visibleQuotations.length === 0 && (
            <EmptyState>{pendingQuotationFilter ? 'Tidak ada quotation yang menunggu tindak lanjut.' : 'Belum ada quotation.'}</EmptyState>
          )}
          {visibleQuotations.map((quotation) => (
            <article key={quotation.id} className="rounded-xl border border-slate-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-slate-900">{quotation.quotationNo} · {quotation.customerName}</p>
                  <p className="mt-1 text-xs text-slate-500">{quotation.customerType === 'regular' ? 'Regular' : 'Insidental'} · {quotation.serviceType} · {quotation.origin} → {quotation.destination}</p>
                  <p className="mt-1 text-xs text-slate-600">{quotationStageLabels[quotation.workflowStage]} · Revisi {quotation.revisionNumber}</p>
                  <p className="mt-1 text-xs font-semibold text-slate-700">{currency(quotation.totalSellingEst)} · Estimasi margin {currency(quotation.estimatedMargin)}</p>
                </div>
                <button
                  onClick={() => runAction(() => printQuotationDocument(
                    quotation,
                    customers.find((customer) => customer.id === quotation.customerId),
                  ))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" /> Cetak / Simpan PDF
                </button>
                {quotation.workflowStage === 'customer_review' && (
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => runAction(() => recordCustomerApproval(quotation.id))} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white">Customer setuju</button>
                    <button onClick={() => runAction(() => requestQuotationRevision(quotation.id))} className="rounded-lg border border-amber-300 px-3 py-2 text-xs font-bold text-amber-800">Minta revisi</button>
                  </div>
                )}
                {quotation.workflowStage === 'legality_check' && (
                  <button onClick={() => setActiveTab('customers')} className="rounded-lg bg-amber-700 px-3 py-2 text-xs font-bold text-white">
                    Periksa status di Master Customer
                  </button>
                )}
                {quotation.workflowStage === 'revision_requested' && (
                  <button onClick={() => startRevision(quotation)} className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white">Revisi & kirim ulang</button>
                )}
              </div>
              {revisionId === quotation.id && (
                <form onSubmit={(event) => handleRevision(event, quotation.id)} className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                  <div className="grid gap-2 md:grid-cols-2">
                    <input aria-label="RFQ No. revisi" value={revision.rfqNo} onChange={(event) => setRevision({ ...revision, rfqNo: event.target.value })} placeholder="RFQ No." className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    <select aria-label="Incoterm revisi" value={revision.incoterm} onChange={(event) => setRevision({ ...revision, incoterm: event.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
                      <option value="">Pilih Incoterm</option>
                      {revision.incoterm && !incotermOptions.includes(revision.incoterm) && <option value={revision.incoterm}>{revision.incoterm}</option>}
                      {incotermOptions.map((term) => <option key={term} value={term}>{term}</option>)}
                    </select>
                    <input aria-label="Jenis layanan revisi" required value={revision.serviceType} onChange={(event) => setRevision({ ...revision, serviceType: event.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    <input aria-label="Deskripsi barang revisi" required value={revision.cargoDescription} onChange={(event) => setRevision({ ...revision, cargoDescription: event.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    <input aria-label="Harga penawaran revisi untuk workflow" required min="1" type="number" value={revision.totalSellingEst} onChange={(event) => setRevision({ ...revision, totalSellingEst: Number(event.target.value) })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    <input aria-label="Estimasi biaya revisi" required min="0" type="number" value={revision.totalCostEst} onChange={(event) => setRevision({ ...revision, totalCostEst: Number(event.target.value) })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                    <input aria-label="Berlaku sampai revisi" required type="date" value={revision.validUntil} onChange={(event) => setRevision({ ...revision, validUntil: event.target.value })} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                  <QuotationRateEditor
                    value={revision.rateSections}
                    incoterm={revision.incoterm}
                    onChange={(rateSections) => setRevision((current) => ({ ...current, rateSections }))}
                  />
                  <div className="flex gap-2">
                    <button type="submit" className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white">Simpan & kirim ulang</button>
                    <button type="button" onClick={() => setRevisionId(null)} className="rounded-lg border px-3 py-2 text-xs">Batal</button>
                  </div>
                </form>
              )}
            </article>
          ))}
        </div>
      </Panel>
      {renderReports()}
    </div>
    );
  };

  const renderSupport = (section: 'job-orders' | 'extra-costs' | 'all' = 'all') => {
    const readyQuotes = quotations.filter((quotation) => quotation.workflowStage === 'ready_for_support');
    const jobsAwaitingDecision = jobs.filter((job) => job.workflowStage === 'needs_extra_cost_decision');
    const jobsNeedingExtraCost = jobs.filter((job) => job.workflowStage === 'support_extra_cost');
    const supportJobPeriods = Array.from(
      new Set(
        jobs
          .map((job) => parseReportDate(job.date))
          .filter((date): date is Date => Boolean(date))
          .map((date) => reportPeriodForDate(date)),
      ),
    ).sort((a, b) => b.localeCompare(a));
    const supportSearchTerm = supportJobSearch.trim().toLowerCase();
    const filteredSupportJobs = jobs
      .filter((job) => {
        const parsedDate = parseReportDate(job.date);
        const period = parsedDate ? reportPeriodForDate(parsedDate) : '';
        const matchesMonth = supportJobMonth === 'all' || period === supportJobMonth;
        const matchesStage = supportJobStageFilter === 'all' || job.workflowStage === supportJobStageFilter;
        const matchesMode = supportJobModeFilter === 'all'
          || (supportJobModeFilter === 'sea'
            ? job.mode.toLowerCase().includes('sea')
            : job.mode.toLowerCase().includes('air'));
        const matchesType = supportJobTypeFilter === 'all' || job.shipmentType === supportJobTypeFilter;
        const matchesSearch = !supportSearchTerm || [
          job.jobNo,
          job.customerName,
          job.serviceType,
          job.origin,
          job.destination,
          job.blNumber || '',
          job.assignedExim || '',
        ].some((value) => value.toLowerCase().includes(supportSearchTerm));
        return matchesMonth && matchesStage && matchesMode && matchesType && matchesSearch;
      })
      .sort((a, b) => {
        if (supportJobSort === 'jobno-asc') return a.jobNo.localeCompare(b.jobNo);
        if (supportJobSort === 'jobno-desc') return b.jobNo.localeCompare(a.jobNo);
        const dateA = parseReportDate(a.date)?.getTime() ?? 0;
        const dateB = parseReportDate(b.date)?.getTime() ?? 0;
        if (dateA !== dateB) {
          return supportJobSort === 'month-asc' ? dateA - dateB : dateB - dateA;
        }
        return supportJobSort === 'month-asc'
          ? a.jobNo.localeCompare(b.jobNo)
          : b.jobNo.localeCompare(a.jobNo);
      });
    const SUPPORT_JOB_PAGE_SIZE = 10;
    const supportJobTotalPages = Math.max(1, Math.ceil(filteredSupportJobs.length / SUPPORT_JOB_PAGE_SIZE));
    const currentSupportJobPage = Math.min(supportJobPage, supportJobTotalPages);
    const pagedSupportJobs = filteredSupportJobs.slice(
      (currentSupportJobPage - 1) * SUPPORT_JOB_PAGE_SIZE,
      currentSupportJobPage * SUPPORT_JOB_PAGE_SIZE,
    );
    const hasActiveSupportJobFilters = Boolean(
      supportJobSearch
      || supportJobMonth !== 'all'
      || supportJobStageFilter !== 'all'
      || supportJobModeFilter !== 'all'
      || supportJobTypeFilter !== 'all',
    );
    return (
      <div className="space-y-5">
        {(section === 'job-orders' || section === 'all') && <Panel title="Quotation final · Siap Terbit Job Number" subtitle="Periksa legalitas dan margin, lalu tinjau pratinjau nomor sebelum Job Order diterbitkan.">
          <div className="space-y-3">
            {readyQuotes.length === 0 && <EmptyState>Tidak ada quotation yang menunggu Sales Support.</EmptyState>}
            {readyQuotes.map((quotation) => {
              const customer = customers.find((item) => item.id === quotation.customerId);
              const margin = quotation.totalSellingEst - quotation.totalCostEst;
              const legalityReady = quotation.customerType !== 'incidental' || customer?.npwpVerified === true;
              const canIssue = Boolean(customer) && legalityReady;
              return (
                <article key={quotation.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
                  <div className="min-w-[240px] flex-1">
                    <p className="text-sm font-bold text-slate-900">{quotation.quotationNo} · {quotation.customerName}</p>
                    <p className="mt-1 text-xs text-slate-600">{quotation.serviceType} · {quotation.origin} → {quotation.destination}</p>
                    <p className="mt-1 text-xs text-slate-600">Biaya auto-fill: <strong>{currency(quotation.totalCostEst)}</strong> · Harga: <strong>{currency(quotation.totalSellingEst)}</strong></p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {customer?.npwpVerified ? (
                        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700">Legalitas OK</span>
                      ) : quotation.customerType === 'incidental' ? (
                        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-bold text-amber-800">Legalitas belum OK</span>
                      ) : (
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">Legalitas tidak wajib untuk customer reguler</span>
                      )}
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600">
                        Sales: {quotation.salesPic || 'Belum tercatat'}
                      </span>
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${margin < 0 ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>
                        {margin < 0 ? `Margin Minus ${currency(margin)}` : `Estimasi Margin ${currency(margin)}`}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!canIssue}
                    onClick={() => openJobIssueModal(quotation)}
                    title={!canIssue ? 'Legalitas customer insidental harus OK sebelum Job Number diterbitkan.' : undefined}
                    className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
                  >
                    Pratinjau & Terbitkan Job Number
                  </button>
                </article>
              );
            })}
          </div>
        </Panel>}
        {(section === 'job-orders' || section === 'all') && <Panel title="Pemeriksaan dokumen job" subtitle="Periksa dokumen yang diunggah Exim dan minta perbaikan bila diperlukan.">
          <div className="space-y-2">
            {documents.length === 0 && <EmptyState>Belum ada dokumen job untuk diperiksa.</EmptyState>}
            {documents.map((document) => (
              <div key={document.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-100 p-3 text-xs">
                <div>
                  <p className="font-bold text-slate-800">{document.jobNo} · {document.documentName}</p>
                  <p className="mt-1 text-[10px] text-slate-500">{document.docType} · Status: {document.status} · Diunggah oleh {document.uploadedBy}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!document.fileUrl.startsWith('local://') && (
                    <button type="button" onClick={() => void handleDownloadDocument(document.fileUrl)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-bold text-slate-700 hover:bg-slate-50">
                      Buka dokumen
                    </button>
                  )}
                  {document.status === 'Pending' && (
                    <>
                      <button type="button" onClick={() => runAction(() => updateDocumentStatus(document.id, 'Verified'))} className="rounded-lg bg-emerald-700 px-2.5 py-1.5 font-bold text-white hover:bg-emerald-800">
                        Tandai sesuai
                      </button>
                      <button type="button" onClick={() => runAction(() => updateDocumentStatus(document.id, 'Rejected'))} className="rounded-lg bg-amber-600 px-2.5 py-1.5 font-bold text-white hover:bg-amber-700">
                        Minta perbaikan
                      </button>
                    </>
                  )}
                  {document.status === 'Rejected' && <span className="rounded-full bg-amber-50 px-2.5 py-1 font-bold text-amber-800">Menunggu upload ulang Exim</span>}
                </div>
              </div>
            ))}
          </div>
        </Panel>}
        {(section === 'extra-costs' || section === 'all') && <Panel title="Konfirmasi biaya di luar penawaran">
          <div className="space-y-3">
            {jobsAwaitingDecision.length === 0 && jobsNeedingExtraCost.length === 0 && <EmptyState>Tidak ada job yang menunggu keputusan biaya tambahan.</EmptyState>}
            {jobsAwaitingDecision.map((job) => (
              <div key={job.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
                <div><p className="text-sm font-bold">{job.jobNo} · {job.customerName}</p><p className="text-xs text-slate-500">Exim menyelesaikan job dengan Incoterm {job.incoterm}.</p></div>
                <div className="flex gap-2">
                  <button onClick={() => runAction(() => decideAdditionalCost(job.id, false))} className="rounded-lg border px-3 py-2 text-xs font-bold">Tidak ada biaya tambahan</button>
                  <button onClick={() => runAction(() => decideAdditionalCost(job.id, true))} className="rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white">Ada biaya tambahan</button>
                </div>
              </div>
            ))}
            {jobsNeedingExtraCost.map((job) => (
              <form
                key={job.id}
                onSubmit={(event) => {
                  event.preventDefault();
                  if (runAction(() => saveAdditionalCost(job.id, extraCosts[job.id] || 0, extraCostDescriptions[job.id] || ''))) {
                    setExtraCosts((current) => ({ ...current, [job.id]: 0 }));
                    setExtraCostDescriptions((current) => ({ ...current, [job.id]: '' }));
                  }
                }}
                className="grid gap-3 rounded-xl border border-slate-200 p-4 md:grid-cols-[1fr_1.4fr_auto] md:items-end"
              >
                <div>
                  <p className="text-sm font-bold text-slate-900">{job.jobNo} · {job.customerName}</p>
                  <label className="mt-2 block text-xs font-semibold text-slate-700">
                    Biaya tambahan (Rp)
                    <input
                      required
                      min="1"
                      type="number"
                      value={extraCosts[job.id] || ''}
                      onChange={(event) => setExtraCosts({ ...extraCosts, [job.id]: Number(event.target.value) })}
                      className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </label>
                </div>
                <label className="block text-xs font-semibold text-slate-700">
                  Deskripsi biaya tambahan
                  <input
                    required
                    type="text"
                    value={extraCostDescriptions[job.id] || ''}
                    onChange={(event) => setExtraCostDescriptions({ ...extraCostDescriptions, [job.id]: event.target.value })}
                    placeholder="Contoh: Biaya demurrage, storage pelabuhan, atau trucking tambahan"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <button type="submit" className="rounded-lg bg-blue-700 px-3 py-2.5 text-xs font-bold text-white hover:bg-blue-800">
                  Simpan biaya tambahan
                </button>
              </form>
            ))}
          </div>
        </Panel>}
        {(section === 'job-orders' || section === 'all') && <Panel title="Daftar Job Order" subtitle={`Menampilkan ${filteredSupportJobs.length} dari ${jobs.length} Job Order · urutkan per bulan atau saring berdasarkan status, mode, dan tipe pengiriman.`}>
          <div className="mb-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <label className="relative xl:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={supportJobSearch}
                onChange={(event) => { setSupportJobSearch(event.target.value); setSupportJobPage(1); }}
                placeholder="Cari Job No, customer, BL, rute, atau PIC..."
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-xs"
              />
            </label>
            <select
              aria-label="Filter bulan Job Order"
              value={supportJobMonth}
              onChange={(event) => { setSupportJobMonth(event.target.value); setSupportJobPage(1); }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
            >
              <option value="all">Semua Bulan</option>
              {supportJobPeriods.map((period) => (
                <option key={period} value={period}>{formatReportPeriod(period)}</option>
              ))}
            </select>
            <select
              aria-label="Urutkan Job Order"
              value={supportJobSort}
              onChange={(event) => { setSupportJobSort(event.target.value as 'month-desc' | 'month-asc' | 'jobno-asc' | 'jobno-desc'); setSupportJobPage(1); }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
            >
              <option value="month-desc">Urut: Bulan Terbaru</option>
              <option value="month-asc">Urut: Bulan Terlama</option>
              <option value="jobno-asc">Urut: Job Number A–Z</option>
              <option value="jobno-desc">Urut: Job Number Z–A</option>
            </select>
            <select
              aria-label="Filter status workflow"
              value={supportJobStageFilter}
              onChange={(event) => { setSupportJobStageFilter(event.target.value as JobWorkflowStage | 'all'); setSupportJobPage(1); }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
            >
              <option value="all">Semua Status</option>
              {(Object.keys(jobStageLabels) as JobWorkflowStage[]).map((stage) => (
                <option key={stage} value={stage}>{jobStageLabels[stage]}</option>
              ))}
            </select>
            <div className="flex gap-2">
              <select
                aria-label="Filter mode pengiriman"
                value={supportJobModeFilter}
                onChange={(event) => { setSupportJobModeFilter(event.target.value as 'all' | 'sea' | 'air'); setSupportJobPage(1); }}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700"
              >
                <option value="all">Semua Mode</option>
                <option value="sea">Sea</option>
                <option value="air">Air</option>
              </select>
              <select
                aria-label="Filter tipe shipment"
                value={supportJobTypeFilter}
                onChange={(event) => { setSupportJobTypeFilter(event.target.value as 'all' | 'Export' | 'Import'); setSupportJobPage(1); }}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-700"
              >
                <option value="all">Export / Import</option>
                <option value="Export">Export</option>
                <option value="Import">Import</option>
              </select>
            </div>
          </div>
          {hasActiveSupportJobFilters && (
            <div className="mb-3 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setSupportJobSearch('');
                  setSupportJobMonth('all');
                  setSupportJobStageFilter('all');
                  setSupportJobModeFilter('all');
                  setSupportJobTypeFilter('all');
                  setSupportJobPage(1);
                }}
                className="text-xs font-bold text-red-700 hover:underline"
              >
                Reset semua filter
              </button>
            </div>
          )}
          {pagedSupportJobs.length === 0 ? (
            <EmptyState>{jobs.length === 0 ? 'Job yang diterbitkan dari Quotation akan muncul di sini.' : 'Tidak ada Job Order yang cocok dengan filter yang dipilih.'}</EmptyState>
          ) : (
            <div className="space-y-2">
              {pagedSupportJobs.map((job) => {
                const parsedDate = parseReportDate(job.date);
                const monthLabel = parsedDate ? formatReportPeriod(reportPeriodForDate(parsedDate)) : 'Bulan belum tercatat';
                const statusBadge = getJobStatusBadge(job);
                return (
                <div key={job.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-xs transition hover:bg-slate-50/70">
                  <div className="min-w-[240px] flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold text-slate-900">{job.jobNo} · {job.customerName}</p>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">{monthLabel}</span>
                      <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusBadge.pill}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${statusBadge.dot}`} />
                        {job.workflowStage === 'legacy' ? job.currentStatus : jobStageLabels[job.workflowStage]}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600">{job.shipmentType} · {job.mode} · {job.serviceType} · {job.origin} → {job.destination}</p>
                    <p className="mt-1 text-[10px] text-slate-500">Tanggal: {job.date || '—'} · PIC Exim: {job.assignedExim || 'Belum ditentukan'}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => runAction(() => printJobOrder(job))} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 font-bold text-slate-700 hover:bg-slate-50">
                      <Printer className="h-3.5 w-3.5" /> Cetak Job Order
                    </button>
                    <button type="button" onClick={() => setSelectedJobDetail(job)} className="rounded-lg bg-blue-700 px-3 py-2 font-bold text-white hover:bg-blue-800">
                      Lihat Detail
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          )}
          {supportJobTotalPages > 1 && (
            <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
              <span>
                Menampilkan <strong>{(currentSupportJobPage - 1) * SUPPORT_JOB_PAGE_SIZE + 1}</strong>–<strong>{Math.min(currentSupportJobPage * SUPPORT_JOB_PAGE_SIZE, filteredSupportJobs.length)}</strong> dari <strong>{filteredSupportJobs.length}</strong> Job Order
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentSupportJobPage === 1}
                  onClick={() => setSupportJobPage((p) => Math.max(1, p - 1))}
                  className="rounded border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  ← Sebelumnya
                </button>
                <span className="px-2">Hal {currentSupportJobPage} / {supportJobTotalPages}</span>
                <button
                  type="button"
                  disabled={currentSupportJobPage === supportJobTotalPages}
                  onClick={() => setSupportJobPage((p) => Math.min(supportJobTotalPages, p + 1))}
                  className="rounded border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Berikutnya →
                </button>
              </div>
            </div>
          )}
        </Panel>}
      </div>
    );
  };

  const renderDashboard = () => {
    if (role === 'sales_marketing') {
      const activeJobs = jobs.filter((job) => job.currentStatus !== 'Completed' && job.workflowStage !== 'invoiced');
      const jobsInProgress = jobs.filter((job) => job.workflowStage !== 'legacy' && job.workflowStage !== 'invoiced');
      const pendingQuotations = quotations.filter((quotation) =>
        ['customer_review', 'revision_requested', 'legality_check'].includes(quotation.workflowStage),
      );
      const quotationPipeline = [
        {
          label: 'Draft',
          description: 'Estimasi internal & routing',
          count: quotations.filter((item) => ['Draft', 'draft'].includes(item.status)).length,
          tone: 'border-slate-200 bg-slate-50 text-slate-700',
        },
        {
          label: 'Menunggu konfirmasi',
          description: 'Dikirim ke customer',
          count: quotations.filter((item) => ['customer_review', 'revision_requested', 'legality_check'].includes(item.workflowStage)).length,
          tone: 'border-amber-200 bg-amber-50 text-amber-800',
        },
        {
          label: 'Approved',
          description: 'Siap menjadi Job Order',
          count: quotations.filter((item) => ['ready_for_support', 'job_created'].includes(item.workflowStage)).length,
          tone: 'border-emerald-200 bg-emerald-50 text-emerald-800',
        },
      ];
      const filteredSalesJobs = jobs.filter((job) => {
        const matchesMode = salesJobFilter === 'all'
          || (salesJobFilter === 'sea'
            ? String(job.mode ?? '').toLowerCase().includes('sea')
            : String(job.mode ?? '').toLowerCase().includes('air'));
        const searchTerm = salesJobSearch.trim().toLowerCase();
        const matchesSearch = !searchTerm || [job.jobNo, job.customerName, job.serviceType, job.origin, job.destination]
          .some((value) => String(value ?? '').toLowerCase().includes(searchTerm));
        const matchesStatus = salesJobStatusFilter.size === 0 || salesJobStatusFilter.has(job.workflowStage);
        return matchesMode && matchesSearch && matchesStatus;
      });
      const salesJobTotalPages = Math.max(1, Math.ceil(filteredSalesJobs.length / SALES_JOB_PAGE_SIZE));
      const pagedSalesJobs = filteredSalesJobs.slice(
        (salesJobPage - 1) * SALES_JOB_PAGE_SIZE,
        salesJobPage * SALES_JOB_PAGE_SIZE,
      );
      const currentQuarter = Math.floor(new Date().getMonth() / 3) + 1;
      const periodLabel = `Q${currentQuarter} ${new Date().getFullYear()} · berjalan`;

      const metricCards = [
        {
          label: 'Active Jobs',
          value: activeJobs.length,
          caption: 'Shipment yang belum selesai',
          detail: `${activeJobs.filter((job) => job.status === 'in_transit').length} in transit`,
          icon: BriefcaseBusiness,
          tone: 'bg-rose-50 text-rose-600',
        },
        {
          label: 'Pending Quotations',
          value: pendingQuotations.length,
          caption: 'Menunggu tindak lanjut',
          detail: `${quotations.filter((item) => item.workflowStage === 'customer_review').length} menunggu customer`,
          icon: FileText,
          tone: 'bg-orange-50 text-orange-600',
        },
        {
          label: 'Total Customers',
          value: customers.length,
          caption: 'Akun customer terdaftar',
          detail: `${customers.filter((customer) => customer.status === 'Active Client').length} akun aktif`,
          icon: Users,
          tone: 'bg-slate-100 text-slate-600',
        },
        {
          label: 'Jobs in Progress',
          value: jobsInProgress.length,
          caption: 'Job yang sudah masuk workflow',
          detail: `${jobs.filter((job) => job.workflowStage === 'exim_work').length} sedang ditangani Exim`,
          icon: Clock3,
          tone: 'bg-blue-50 text-blue-600',
        },
      ];

      const conversionRate = quotations.length ? ((quotationPipeline[2].count / quotations.length) * 100) : 0;

      return (
        <div className="space-y-5">
          <section className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-red-900 p-6 text-white shadow-md">
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-red-200 backdrop-blur-sm">
                  Commercial workspace
                </span>
                <h2 className="mt-2 text-2xl font-black tracking-tight text-white">Sales Operations Overview</h2>
                <p className="mt-1 text-xs text-slate-300">
                  Commercial pipeline &amp; active consignments assigned to Sales PIC: <strong className="font-semibold text-white">{user?.fullName || 'Tim Sales'}</strong>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-slate-100 backdrop-blur-sm">
                  <Clock3 className="h-3.5 w-3.5 text-red-300" />
                  Periode: {periodLabel}
                </div>
                <button
                  type="button"
                  onClick={() => setExecutiveOverviewOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-sm transition hover:bg-white/20"
                >
                  Ringkasan Eksekutif
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('quotations')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-red-500"
                >
                  + Buat Quotation
                </button>
              </div>
            </div>
          </section>

          <section className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4" aria-label="Sales performance indicators">
            {metricCards.map((metric) => {
              const Icon = metric.icon;
              const openMetric = () => {
                if (metric.label === 'Active Jobs') {
                  setJobHistoryQuickFilter('all');
                  setJobHistoryPreset('active');
                  setJobHistoryStage('all');
                  setJobHistorySearch('');
                  setJobHistoryPage(1);
                  setActiveTab('job-history');
                } else if (metric.label === 'Pending Quotations') {
                  setPendingQuotationFilter(true);
                  setActiveTab('quotations');
                } else if (metric.label === 'Total Customers') {
                  setActiveTab('customers');
                } else {
                  setJobHistoryQuickFilter('all');
                  setJobHistoryPreset('in-progress');
                  setJobHistoryStage('all');
                  setJobHistorySearch('');
                  setJobHistoryPage(1);
                  setActiveTab('job-history');
                }
              };
              return (
                <button
                  key={metric.label}
                  type="button"
                  onClick={openMetric}
                  aria-label={`${metric.label}: ${metric.value}. Buka daftar terkait`}
                  className="group cursor-pointer rounded-2xl border border-slate-200/80 bg-white p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-red-200 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{metric.label}</p>
                    <span className={`rounded-xl p-2 transition-transform group-hover:scale-105 ${metric.tone}`}><Icon className="h-4 w-4" /></span>
                  </div>
                  <p className="mt-2 text-3xl font-black tracking-tight text-slate-900">{metric.value}</p>
                  <p className="mt-1 text-xs text-slate-500">{metric.caption}</p>
                  <span className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] font-semibold text-slate-600">
                    <span>{metric.detail}</span>
                    <span className="inline-flex items-center gap-1 text-red-700">
                      Lihat daftar <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                    </span>
                  </span>
                </button>
              );
            })}
          </section>

          <section className="grid gap-5 xl:grid-cols-[0.85fr_1.15fr]">
            <Panel title="Quotation Pipeline Status" subtitle={`Total: ${quotations.length}`}>
              <div className="space-y-2.5">
                {quotationPipeline.map((item) => (
                  <button
                    key={item.label}
                    onClick={() => setActiveTab('quotations')}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition hover:shadow-sm ${item.tone}`}
                  >
                    <span className="min-w-0">
                      <span className="block text-xs font-bold uppercase">{item.label}</span>
                      <span className="mt-1 block text-[11px] opacity-80">{item.description}</span>
                    </span>
                    <span className="shrink-0 text-lg font-black">{item.count}<span className="ml-1 text-[10px] font-medium">items</span></span>
                  </button>
                ))}
              </div>
              <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-500">Conversion Rate: <strong className="text-slate-800">{conversionRate.toFixed(1)}%</strong></span>
                  <button onClick={() => setActiveTab('quotations')} className="inline-flex items-center gap-1 font-bold text-red-700 hover:text-red-800">
                    Manage Quotations <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-600 transition-all"
                    style={{ width: `${Math.min(100, conversionRate)}%` }}
                  />
                </div>
              </div>
            </Panel>

            <Panel title="Customer & Quotation Follow-ups" subtitle="Daftar quotation yang memerlukan tindak lanjut dari Sales.">
              {pendingQuotations.length === 0 ? <EmptyState>Tidak ada quotation yang menunggu tindak lanjut.</EmptyState> : (
                <div className="grid gap-3 lg:grid-cols-2">
                  {pendingQuotations.slice(0, 5).map((quotation) => (
                    <article key={quotation.id} className="flex min-h-36 flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/40 p-3.5 transition hover:border-slate-300 hover:bg-white hover:shadow-sm">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Quotation #{quotation.quotationNo}</p>
                          <span className="rounded bg-amber-100 px-2 py-1 text-[9px] font-bold text-amber-800">Tindak lanjut</span>
                        </div>
                        <p className="mt-2 text-xs font-bold text-slate-900">{quotation.customerName}</p>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                          {quotationStageLabels[quotation.workflowStage]} · {quotation.serviceType}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">Rute: {quotation.origin} → {quotation.destination}</p>
                      </div>
                      <button onClick={() => setActiveTab('quotations')} className="mt-3 self-end rounded-md border border-slate-200 px-3 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-50">
                        Tindak lanjuti
                      </button>
                    </article>
                  ))}
                </div>
              )}
              {pendingQuotations.length > 5 && <button onClick={() => setActiveTab('quotations')} className="mt-3 text-xs font-bold text-blue-700 hover:text-blue-900">Lihat {pendingQuotations.length - 5} follow-up lainnya</button>}
            </Panel>
          </section>

          <Panel title="Recent Jobs Under PIC Care" subtitle={`Menampilkan ${filteredSalesJobs.length} shipment yang tercatat${user?.fullName ? ` · PIC ${user.fullName}` : ''}.`}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <label className="flex min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
                <Search className="h-4 w-4 text-slate-400" />
                <input value={salesJobSearch} onChange={(event) => { setSalesJobSearch(event.target.value); setSalesJobPage(1); }} placeholder="Cari Job, BL, customer..." className="w-full text-xs outline-none" />
              </label>
              <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 p-1">
                {([
                  ['all', `All (${jobs.length})`],
                  ['sea', 'Sea Freight'],
                  ['air', 'Air Freight'],
                ] as const).map(([filter, label]) => (
                  <button key={filter} onClick={() => { setSalesJobFilter(filter); setSalesJobPage(1); }} className={`rounded-md px-3 py-1.5 text-[10px] font-bold ${salesJobFilter === filter ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:bg-slate-50'}`}>
                    {label}
                  </button>
                ))}
              </div>

              {/* Filter checklist dropdown */}
              <div ref={salesFilterRef} className="relative">
                <button
                  onClick={() => setSalesFilterOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold transition ${salesJobStatusFilter.size > 0 ? 'border-red-300 bg-red-50 text-red-700' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="11" y1="18" x2="13" y2="18"/></svg>
                  Filter Status
                  {salesJobStatusFilter.size > 0 && (
                    <span className="rounded-full bg-red-700 px-1.5 py-0.5 text-[9px] font-black text-white">{salesJobStatusFilter.size}</span>
                  )}
                </button>

                {salesFilterOpen && (
                  <div className="absolute right-0 z-20 mt-1 w-56 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Filter Status</span>
                      {salesJobStatusFilter.size > 0 && (
                        <button
                          onClick={() => { setSalesJobStatusFilter(new Set()); setSalesJobPage(1); }}
                          className="text-[10px] font-bold text-red-600 hover:underline"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                    <div className="space-y-1">
                      {(Object.entries(jobStageLabels) as [string, string][]).map(([stage, label]) => {
                        const checked = salesJobStatusFilter.has(stage);
                        return (
                          <label key={stage} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-slate-50">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setSalesJobStatusFilter((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(stage)) next.delete(stage);
                                  else next.add(stage);
                                  return next;
                                });
                                setSalesJobPage(1);
                              }}
                              className="h-3.5 w-3.5 accent-red-700"
                            />
                            <span className="text-[11px] text-slate-700 leading-tight">{label}</span>
                          </label>
                        );
                      })}
                    </div>
                    <button
                      onClick={() => setSalesFilterOpen(false)}
                      className="mt-3 w-full rounded-lg bg-slate-100 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-200 transition"
                    >
                      Tutup
                    </button>
                  </div>
                )}
              </div>
            </div>
            {filteredSalesJobs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">
                <p>Tidak ada job yang cocok dengan pencarian atau filter.</p>
                {(salesJobSearch || salesJobFilter !== 'all' || salesJobStatusFilter.size > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSalesJobSearch('');
                      setSalesJobFilter('all');
                      setSalesJobStatusFilter(new Set());
                      setSalesJobPage(1);
                    }}
                    className="mt-2 rounded-lg border border-slate-200 px-3 py-1.5 font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Reset pencarian & filter
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[800px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 text-[10px] uppercase tracking-wide text-slate-400">
                      <th className="pb-3 pr-4 font-bold">Job Number</th>
                      <th className="pb-3 pr-4 font-bold">Customer</th>
                      <th className="pb-3 pr-4 font-bold">Shipment Type</th>
                      <th className="pb-3 pr-4 font-bold">Mode</th>
                      <th className="pb-3 pr-4 font-bold">Current Status</th>
                      <th className="pb-3 pr-4 font-bold">Quotation Status</th>
                      <th className="pb-3 font-bold">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedSalesJobs.map((job) => {
                      const quotation = quotations.find((item) => item.id === job.quotationId);
                      const jobStatus = job.workflowStage === 'legacy' ? job.currentStatus : jobStageLabels[job.workflowStage];
                      const statusBadge = getJobStatusBadge(job);
                      return (
                        <tr key={job.id} className="border-b border-slate-100/80 transition-colors hover:bg-slate-50/80 last:border-0">
                          <td className="py-3 pr-4 font-bold text-red-700">{job.jobNo}</td>
                          <td className="py-3 pr-4 font-medium text-slate-800">{job.customerName}</td>
                          <td className="py-3 pr-4"><span className="rounded bg-slate-100 px-2 py-1 text-[10px]">{job.shipmentType}</span></td>
                          <td className="py-3 pr-4 text-slate-600">{job.mode}</td>
                          <td className="py-3 pr-4">
                            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold ${statusBadge.pill}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${statusBadge.dot}`} />
                              {jobStatus}
                            </span>
                          </td>
                          <td className="py-3 pr-4 text-slate-700">{quotation ? quotationStageLabels[quotation.workflowStage] : job.quotationStatus || '—'}</td>
                          <td className="py-3">
                            <button onClick={() => setSelectedJobDetail(job)} className="rounded border border-slate-200 px-3 py-1.5 text-[10px] font-semibold hover:bg-slate-50">View</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                {/* Pagination */}
                {salesJobTotalPages > 1 && (
                  <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
                    <div>
                      Menampilkan{' '}
                      <strong>{(salesJobPage - 1) * SALES_JOB_PAGE_SIZE + 1}</strong>–<strong>{Math.min(salesJobPage * SALES_JOB_PAGE_SIZE, filteredSalesJobs.length)}</strong>
                      {' dari '}
                      <strong>{filteredSalesJobs.length}</strong> shipment
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setSalesJobPage((p) => Math.max(1, p - 1))}
                        disabled={salesJobPage === 1}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-slate-600 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 transition"
                      >
                        ← Back
                      </button>
                      {Array.from({ length: salesJobTotalPages }, (_, i) => i + 1).map((page) => (
                        <button
                          key={page}
                          onClick={() => setSalesJobPage(page)}
                          className={`rounded px-2.5 py-1 font-semibold transition ${page === salesJobPage ? 'bg-red-700 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
                        >
                          {page}
                        </button>
                      ))}
                      <button
                        onClick={() => setSalesJobPage((p) => Math.min(salesJobTotalPages, p + 1))}
                        disabled={salesJobPage === salesJobTotalPages}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-slate-600 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-50 transition"
                      >
                        Next →
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </Panel>
        </div>
      );
    }

    const stats: {
      label: string;
      value: string | number;
      tab: string;
      caption: string;
      detail: string;
      icon: typeof BriefcaseBusiness;
      tone: string;
      focusColumn?: string;
    }[] = (() => {
      switch (role) {
        case 'sales_support':
          return [
            { label: 'Quotation final', value: quotations.filter((item) => item.workflowStage === 'ready_for_support').length, tab: 'job-orders', caption: 'Siap diproses Sales Support', detail: 'Buka Job Order', icon: FileText, tone: 'bg-orange-50 text-orange-600' },
            { label: 'Total Job Order', value: jobs.filter((item) => item.workflowStage !== 'legacy').length, tab: 'job-history', caption: 'Job yang masuk workflow', detail: 'Lihat riwayat job', icon: BriefcaseBusiness, tone: 'bg-blue-50 text-blue-600' },
            { label: 'Keputusan biaya', value: jobs.filter((item) => item.workflowStage === 'needs_extra_cost_decision').length, tab: 'extra-costs', caption: 'Menunggu keputusan biaya', detail: 'Buka biaya tambahan', icon: Clock3, tone: 'bg-amber-50 text-amber-600' },
            { label: 'Vendor/Agent', value: vendors.length, tab: 'vendors', caption: 'Vendor terdaftar', detail: 'Buka data vendor', icon: Users, tone: 'bg-slate-100 text-slate-600' },
          ];
        case 'exim':
          return [
            { label: 'Task lapangan', value: fieldTasks.filter((item) => !item.completed).length, tab: 'field-tasks', caption: 'Task yang belum selesai', detail: 'Buka task lapangan', icon: ClipboardList, tone: 'bg-blue-50 text-blue-600' },
            { label: 'Pekerjaan Exim', value: jobs.filter((item) => item.workflowStage === 'exim_work').length, tab: 'customs-documents', caption: 'Job menunggu proses Exim', detail: 'Buka dokumen & Incoterm', icon: BriefcaseBusiness, tone: 'bg-rose-50 text-rose-600' },
            { label: 'Dokumen pabean', value: documents.length, tab: 'customs-documents', caption: 'Dokumen tercatat', detail: 'Buka dokumen pabean', icon: FileText, tone: 'bg-slate-100 text-slate-600' },
            { label: 'Flag biaya tambahan', value: jobs.filter((item) => item.workflowStage === 'needs_extra_cost_decision').length, tab: 'customs-documents', caption: 'Menunggu tindak lanjut', detail: 'Lihat pekerjaan terkait', icon: Clock3, tone: 'bg-amber-50 text-amber-600' },
          ];
        case 'admin_invoice': {
          const readyInvoiceJobs = jobs.filter((item) => item.workflowStage === 'ready_for_invoice').length;
          const unpaidInvoices = invoices.filter((item) => item.outstandingBalance > 0);
          const outstandingAmount = unpaidInvoices.reduce((sum, item) => sum + item.outstandingBalance, 0);
          return [
            { label: 'Job siap invoice', value: readyInvoiceJobs, tab: 'billing', caption: 'Menunggu dibuatkan tagihan', detail: 'Buka daftar job siap invoice', icon: BriefcaseBusiness, tone: 'bg-emerald-50 text-emerald-600' },
            { label: 'Total invoice', value: invoices.length, tab: 'billing', caption: 'Invoice tercatat', detail: 'Buka daftar invoice', icon: FileText, tone: 'bg-blue-50 text-blue-600' },
            { label: 'Belum lunas', value: unpaidInvoices.length, tab: 'soa', caption: 'Invoice masih memiliki saldo', detail: 'Buka daftar piutang', icon: Clock3, tone: 'bg-amber-50 text-amber-600' },
            { label: 'Sisa piutang', value: currency(outstandingAmount), tab: 'soa', caption: 'Total tagihan yang belum lunas', detail: 'Lihat sisa piutang', icon: Wallet, tone: 'bg-rose-50 text-rose-600' },
          ];
        }
        case 'super_admin': {
          const unpaidInvoices = invoices.filter((item) => item.outstandingBalance > 0);
          const currentMargin = businessMonitoringRows.reduce(
            (sum, row) => sum + getBusinessMonitoringTotals(row).grossProfit,
            0,
          );
          return [
          { label: 'Invoice belum lunas', value: unpaidInvoices.length, tab: 'business-monitoring', caption: 'Invoice masih memiliki saldo', detail: 'Ringkasan status pembayaran', icon: CreditCard, tone: 'bg-amber-50 text-amber-600' },
          { label: 'Data PNL', value: pnlReports.length, tab: 'business-monitoring', caption: 'Laporan tersedia', detail: 'Jumlah laporan tersimpan', icon: BarChart3, tone: 'bg-blue-50 text-blue-600' },
          { label: 'Belum rekonsiliasi', value: vendorBills.filter((item) => !item.reconciled).length, tab: 'business-monitoring', caption: 'Tagihan vendor perlu diperiksa', detail: 'Ringkasan tagihan vendor', icon: FileText, tone: 'bg-slate-100 text-slate-600' },
          { label: 'Laba Kotor (GP)', value: currency(currentMargin), tab: 'business-monitoring', focusColumn: 'AS', caption: 'Estimasi laba kotor pekerjaan', detail: 'Lihat total GP per job', icon: BarChart3, tone: 'bg-emerald-50 text-emerald-600' },
          ];
        }
        default:
          return [];
      }
    })();

    const chartItems: { label: string; value: number; display: string; tab: string; color: string; focusColumn?: string }[] = (() => {
      switch (role) {
        case 'sales_support': {
          const readyQuotations = quotations.filter((item) => item.workflowStage === 'ready_for_support').length;
          const activeJobs = jobs.filter((item) => item.workflowStage !== 'legacy' && item.workflowStage !== 'invoiced').length;
          const pendingCostDecisions = jobs.filter((item) => item.workflowStage === 'needs_extra_cost_decision').length;
          return [
            { label: 'Quotation siap Job Order', value: readyQuotations, display: `${readyQuotations} quotation`, tab: 'job-orders', color: 'from-blue-500 to-cyan-400' },
            { label: 'Job aktif', value: activeJobs, display: `${activeJobs} job`, tab: 'job-history', color: 'from-emerald-500 to-teal-400' },
            { label: 'Keputusan biaya', value: pendingCostDecisions, display: `${pendingCostDecisions} job`, tab: 'extra-costs', color: 'from-amber-500 to-orange-400' },
          ];
        }
        case 'exim': {
          const openTasks = fieldTasks.filter((item) => !item.completed).length;
          const completedTasks = fieldTasks.filter((item) => item.completed).length;
          const eximJobs = jobs.filter((item) => item.workflowStage === 'exim_work').length;
          return [
            { label: 'Task belum selesai', value: openTasks, display: `${openTasks} task`, tab: 'field-tasks', color: 'from-amber-500 to-orange-400' },
            { label: 'Task selesai', value: completedTasks, display: `${completedTasks} task`, tab: 'field-tasks', color: 'from-emerald-500 to-teal-400' },
            { label: 'Pekerjaan dalam proses Exim', value: eximJobs, display: `${eximJobs} job`, tab: 'customs-documents', color: 'from-blue-500 to-cyan-400' },
          ];
        }
        case 'admin_invoice': {
          const paidAmount = invoices.reduce((sum, item) => sum + item.totalPaid, 0);
          const outstandingAmount = invoices.reduce((sum, item) => sum + item.outstandingBalance, 0);
          const operationalExpenses = pettyCashEntries
            .filter((item) => item.entryType !== 'debit')
            .reduce((sum, item) => sum + item.amount, 0);
          return [
            { label: 'Pembayaran diterima', value: paidAmount, display: currency(paidAmount), tab: 'soa', color: 'from-emerald-500 to-teal-400' },
            { label: 'Sisa tagihan (SOA)', value: outstandingAmount, display: currency(outstandingAmount), tab: 'soa', color: 'from-amber-500 to-orange-400' },
            { label: 'Pengeluaran operasional', value: operationalExpenses, display: currency(operationalExpenses), tab: 'petty-cash', color: 'from-blue-500 to-cyan-400' },
          ];
        }
        case 'super_admin': {
          const reconciledAmount = vendorBills.filter((item) => item.reconciled).reduce((sum, item) => sum + item.amount, 0);
          const unreconciledAmount = vendorBills.filter((item) => !item.reconciled).reduce((sum, item) => sum + item.amount, 0);
          return [
            { label: 'Tagihan vendor direkonsiliasi', value: reconciledAmount, display: currency(reconciledAmount), tab: 'business-monitoring', color: 'from-emerald-500 to-teal-400' },
            { label: 'Tagihan menunggu rekonsiliasi', value: unreconciledAmount, display: currency(unreconciledAmount), tab: 'business-monitoring', color: 'from-amber-500 to-orange-400' },
          ];
        }
        default:
          return [];
      }
    })();
    const chartMaxValue = Math.max(1, ...chartItems.map((item) => item.value));

    const attentionItems: { id: string; title: string; description: string; tab: string; focusColumn?: string }[] = (() => {
      switch (role) {
        case 'sales_support':
          return [
            ...quotations
              .filter((item) => item.workflowStage === 'ready_for_support')
              .map((item) => ({
                id: `quotation-${item.id}`,
                title: `${item.quotationNo} · ${item.customerName}`,
                description: 'Siap dibuatkan Job Order',
                tab: 'job-orders',
              })),
            ...jobs
              .filter((item) => item.workflowStage === 'needs_extra_cost_decision')
              .map((item) => ({
                id: `cost-${item.id}`,
                title: `${item.jobNo} · ${item.customerName}`,
                description: 'Menunggu keputusan biaya tambahan',
                tab: 'extra-costs',
              })),
          ].slice(0, 3);
        case 'exim':
          return [
            ...fieldTasks
              .filter((item) => !item.completed)
              .map((item) => ({
                id: `task-${item.id}`,
                title: item.description,
                description: `Job ${item.jobNumber}${item.phone ? ` · ${item.phone}` : ''}`,
                tab: 'field-tasks',
              })),
            ...jobs
              .filter((item) => item.workflowStage === 'exim_work')
              .map((item) => ({
                id: `exim-${item.id}`,
                title: `${item.jobNo} · ${item.customerName}`,
                description: item.documentsComplete ? 'Tinjau progres pekerjaan Exim' : 'Dokumen pabean perlu dilengkapi',
                tab: 'customs-documents',
              })),
          ].slice(0, 3);
        case 'admin_invoice':
          return invoices
            .filter((item) => item.outstandingBalance > 0)
            .map((item) => ({
              id: `invoice-${item.id}`,
              title: `${item.invoiceNo} · ${item.customerName}`,
              description: `Sisa tagihan ${currency(item.outstandingBalance)}`,
              tab: 'soa',
            }))
            .slice(0, 3);
        case 'super_admin':
          return invoices
            .filter((item) => item.outstandingBalance > 0)
            .map((item) => ({
              id: `super-admin-invoice-${item.id}`,
              title: `${item.invoiceNo} · ${item.customerName}`,
              description: `Pembayaran belum lunas ${currency(item.outstandingBalance)}`,
              tab: 'business-monitoring',
            }))
            .slice(0, 3);
        default:
          return [];
      }
    })();

    const currentQuarter = Math.floor(new Date().getMonth() / 3) + 1;
    const periodLabel = `Q${currentQuarter} ${new Date().getFullYear()} · berjalan`;

    return (
      <div className="space-y-4">
        <section className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-red-900 p-6 text-white shadow-md">
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-red-200 backdrop-blur-sm">
                <span className="h-1.5 w-1.5 rounded-full bg-red-300" />
                {role === 'admin_invoice' ? 'Billing workspace' : role === 'super_admin' ? 'Super Admin' : roleTitles[role]}
              </span>
              <h2 className="mt-2 text-2xl font-black tracking-tight text-white">
                {role === 'admin_invoice' ? 'Billing & Invoice Overview' : role === 'super_admin' ? 'Dashboard' : 'Pantauan operasional'}
              </h2>
              <p className="mt-1 text-xs text-slate-300">
                {role === 'admin_invoice'
                  ? 'Pantau job siap invoice, tagihan customer, dan sisa piutang.'
                  : role === 'super_admin'
                    ? 'Ikhtisar kinerja bisnis dan hal yang perlu menjadi perhatian.'
                    : 'Ringkasan kinerja dan pekerjaan yang perlu diperhatikan.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-slate-100 backdrop-blur-sm">
                <Clock3 className="h-3.5 w-3.5 text-red-300" />
                Periode: {periodLabel}
              </div>
              <button
                type="button"
                onClick={() => setExecutiveOverviewOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-sm transition hover:bg-white/20"
              >
                Ringkasan Eksekutif
              </button>
              {role === 'admin_invoice' && (
                <button
                  type="button"
                  onClick={() => setIsManualInvoiceModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-red-500"
                >
                  + Buat Invoice
                </button>
              )}
            </div>
          </div>
        </section>
        <section className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4" aria-label="Ringkasan dashboard">
          {stats.map(({ label, value, tab, caption, detail, icon: Icon, tone, focusColumn }) => {
            const canOpen = role !== 'super_admin' || Boolean(focusColumn);
            return (
            <button
              key={label}
              type="button"
              disabled={!canOpen}
              onClick={() => {
                if (!canOpen) return;
                if (role === 'admin_invoice') {
                  if (label === 'Job siap invoice') setSelectedBillingSummary('readyJobs');
                  if (label === 'Total invoice') {
                    setSelectedBillingSummary('totalInvoices');
                    setInvoiceStatusFilter('all');
                  }
                  if (label === 'Belum lunas') {
                    setSelectedBillingSummary('unpaidInvoices');
                    setInvoiceStatusFilter('unpaid');
                  }
                  if (label === 'Sisa piutang') {
                    setSelectedBillingSummary('outstanding');
                    setInvoiceStatusFilter('unpaid');
                    setInvoiceSortField('outstandingBalance');
                    setInvoiceSortDirection('desc');
                  }
                  if (label !== 'Job siap invoice') {
                    setInvoiceFromMonth('');
                    setInvoiceToMonth('');
                    setInvoiceCustomerFilter('all');
                    setInvoiceSearch('');
                  }
                }
                if (role === 'super_admin') openBusinessMonitoring(focusColumn || 'A');
                else setActiveTab(tab);
              }}
              aria-label={`${label}: ${value}${canOpen ? `. Buka ${detail}` : ''}`}
              className={`group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 text-left shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                canOpen ? 'transition-all hover:-translate-y-0.5 hover:border-rose-200 hover:shadow-md' : 'cursor-default'
              }`}
            >
              <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-rose-400 via-orange-300 to-amber-200" />
              <span className="flex items-start justify-between gap-3">
                <span className="text-xs font-bold text-slate-600">{label}</span>
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${tone} ${canOpen ? 'transition-transform group-hover:rotate-3 group-hover:scale-105' : ''}`}>
                  <Icon className="h-5 w-5" />
                </span>
              </span>
              <span className="mt-1 block break-words text-2xl font-black leading-tight tracking-tight text-slate-900">{value}</span>
              <span className="mt-1 block text-xs text-slate-500">{caption}</span>
              <span className={`mt-3 inline-flex items-center gap-1 text-[11px] font-bold ${canOpen ? 'text-rose-700' : 'text-slate-500'}`}>
                {detail}
                {canOpen && <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />}
              </span>
            </button>
            );
          })}
        </section>
        <section className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
          <div className="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-slate-50 via-white to-sky-50/70 p-4">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Aktivitas bisnis</h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {role === 'super_admin'
                    ? 'Perbandingan tagihan vendor yang sudah dan belum direkonsiliasi.'
                    : 'Pilih indikator untuk melihat rinciannya.'}
                </p>
              </div>
              <span className="rounded-xl bg-white p-2 text-sky-700 shadow-sm"><BarChart3 className="h-4 w-4" /></span>
            </div>
            <div className="space-y-2">
              {chartItems.map((item) => {
                const canOpen = role !== 'super_admin' || Boolean(item.focusColumn);
                return (
                <button
                  key={item.label}
                  type="button"
                  disabled={!canOpen}
                  onClick={() => {
                    if (!canOpen) return;
                    if (role === 'super_admin') openBusinessMonitoring(item.focusColumn || 'A');
                    else setActiveTab(item.tab);
                  }}
                  className={`group w-full rounded-xl p-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                    canOpen ? 'transition-colors hover:bg-white hover:shadow-sm' : 'cursor-default'
                  }`}
                  aria-label={`${item.label}: ${item.display}${canOpen ? '. Buka halaman terkait' : ''}`}
                >
                  <span className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                    <span className="font-medium text-slate-700">{item.label}</span>
                    <span className="shrink-0 font-bold tabular-nums text-slate-900">{item.display}</span>
                  </span>
                  <span className="block h-2 overflow-hidden rounded-full bg-slate-200/70">
                    <span
                      className={`block h-full rounded-full bg-gradient-to-r transition-all duration-500 ${canOpen ? 'group-hover:brightness-105' : ''} ${item.color}`}
                      style={{ width: `${Math.min(100, (item.value / chartMaxValue) * 100)}%` }}
                    />
                  </span>
                </button>
                );
              })}
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl border border-amber-100 bg-gradient-to-br from-amber-50/70 via-white to-orange-50/50">
            <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Perlu ditindaklanjuti</h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {role === 'super_admin' ? 'Invoice yang masih memiliki saldo.' : 'Maksimal 3 pekerjaan prioritas.'}
                </p>
              </div>
              <span className="rounded-full bg-amber-100/80 px-2.5 py-1 text-[10px] font-bold text-amber-800">Prioritas</span>
            </div>
            {attentionItems.length > 0 ? (
              <div className="space-y-1 px-3 pb-3">
                {attentionItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={role === 'super_admin'}
                    onClick={() => {
                      if (role === 'super_admin') return;
                      if (role === 'admin_invoice') setInvoiceStatusFilter('unpaid');
                      setActiveTab(item.tab);
                    }}
                    className={`group flex w-full items-center gap-3 rounded-xl bg-white/80 px-3 py-3 text-left shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                      role === 'super_admin' ? 'cursor-default' : 'transition-all hover:translate-x-0.5 hover:bg-white hover:shadow'
                    }`}
                    aria-label={`${item.title}. ${item.description}${role === 'super_admin' ? '' : '. Buka halaman terkait'}`}
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                      {role === 'super_admin' ? <Clock3 className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-slate-800">{item.title}</span>
                      <span className="mt-0.5 block truncate text-[11px] text-slate-500">{item.description}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="px-4 py-5 text-xs text-slate-500">Belum ada pekerjaan yang perlu ditindaklanjuti.</p>
            )}
          </div>
        </section>
      </div>
    );
  };

  const renderCustomers = () => {
    const searchTerm = customerSearch.trim().toLowerCase();
    const filteredCustomers = customers.filter((customer) => {
      const matchesSearch = !searchTerm || [
        customer.companyName,
        customer.contactPerson,
        customer.email,
        customer.phone,
      ].some((value) => (value || '').toLowerCase().includes(searchTerm));
      const matchesLegal = customerLegalFilter === 'all'
        || (customerLegalFilter === 'verified' ? customer.npwpVerified : !customer.npwpVerified);
      return matchesSearch && matchesLegal;
    });

    return (
    <div className="space-y-5">
      <Panel title="Input prospek" subtitle="Prospek akan masuk ke master customer dengan status legalitas belum diverifikasi. Periksa dokumen perusahaan, lalu perbarui statusnya pada daftar customer.">
        <form id="prospect-form" data-form-draft-managed="state" onSubmit={handleCreateProspect} className="grid gap-3 md:grid-cols-2">
          <input name="companyName" required placeholder="Nama perusahaan" value={prospectForm.companyName} onChange={(event) => setProspectForm((current) => ({ ...current, companyName: event.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <input name="contactPerson" placeholder="Nama PIC" value={prospectForm.contactPerson} onChange={(event) => setProspectForm((current) => ({ ...current, contactPerson: event.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <input name="email" required type="email" placeholder="Email" value={prospectForm.email} onChange={(event) => setProspectForm((current) => ({ ...current, email: event.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <input name="phone" required placeholder="Nomor telepon" value={prospectForm.phone} onChange={(event) => setProspectForm((current) => ({ ...current, phone: event.target.value }))} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <input
            required
            type="text"
            name="salesPic"
            placeholder="Sales PIC"
            value={prospectForm.salesPic}
            onChange={(event) => setProspectForm((current) => ({ ...current, salesPic: event.target.value }))}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button type="submit" className="w-fit rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white">Simpan prospek</button>
        </form>
        {formError && <p role="alert" className="mt-3 text-xs text-red-700">{formError}</p>}
      </Panel>
      <Panel title="Master customer" subtitle="Pemeriksaan dan pembaruan status legalitas dilakukan oleh Sales & Marketing.">
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-emerald-100 bg-emerald-50 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">Legalitas OK</p>
            <p className="mt-1 text-xl font-black text-emerald-800">{customers.filter((customer) => customer.npwpVerified).length}</p>
          </div>
          <div className="rounded-lg border border-amber-100 bg-amber-50 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-amber-700">Belum OK</p>
            <p className="mt-1 text-xl font-black text-amber-800">{customers.filter((customer) => !customer.npwpVerified).length}</p>
          </div>
        </div>
        <div className="mb-4 flex flex-col gap-2 sm:flex-row">
          <label className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={customerSearch}
              onChange={(event) => setCustomerSearch(event.target.value)}
              placeholder="Cari nama perusahaan, PIC, email, atau nomor telepon..."
              className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-xs"
            />
          </label>
          <div className="flex gap-1 rounded-lg border border-slate-200 p-1 text-xs">
            {([
              ['all', `Semua (${customers.length})`],
              ['verified', 'Legalitas OK'],
              ['unverified', 'Belum OK'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setCustomerLegalFilter(key)}
                className={`rounded-md px-3 py-1 font-bold transition ${customerLegalFilter === key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          {filteredCustomers.length === 0 && (
            <EmptyState>
              {customers.length === 0 ? 'Belum ada customer di master data. Tambahkan prospek terlebih dahulu.' : 'Tidak ada customer yang cocok dengan pencarian atau filter.'}
            </EmptyState>
          )}
          {filteredCustomers.map((customer) => (
            <div key={customer.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-100 p-3 text-xs">
              <div className="min-w-[220px] flex-1">
                <p className="font-bold text-slate-800">{customer.companyName}</p>
                <p className="mt-1 text-slate-500">{customer.contactPerson} · {customer.email} · {customer.phone}</p>
              </div>
              <span className={`h-fit rounded-full px-2.5 py-1 font-bold ${customer.npwpVerified ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                {customer.npwpVerified ? 'Legalitas OK' : 'Legalitas belum OK'}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (editingCustomerId === customer.id) {
                    setEditingCustomerId(null);
                  } else {
                    setEditingCustomerId(customer.id);
                    setCustomerEditForm({
                      companyName: customer.companyName || '',
                      contactPerson: customer.contactPerson || '',
                      email: customer.email || '',
                      phone: customer.phone || '',
                      address: customer.address || '',
                      creditTerms: customer.creditTerms || '30 Days',
                    });
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 font-bold text-slate-700 hover:bg-slate-50"
              >
                <Pencil className="h-3 w-3" /> {editingCustomerId === customer.id ? 'Batal' : 'Edit'}
              </button>
              <button
                type="button"
                onClick={() => setExpandedCustomerDocuments((current) => {
                  const next = new Set(current);
                  if (next.has(customer.id)) next.delete(customer.id);
                  else next.add(customer.id);
                  return next;
                })}
                className="rounded-lg border border-blue-200 px-3 py-2 font-bold text-blue-700 hover:bg-blue-50"
              >
                {expandedCustomerDocuments.has(customer.id) ? `Tutup · Dokumen (${customerDocumentCounts[customer.accountCode] || 0})` : `Dokumen (${customerDocumentCounts[customer.accountCode] || 0})`}
              </button>
              {editingCustomerId === customer.id && (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (runAction(() => updateCustomerInfo(customer.id, customerEditForm))) {
                      setEditingCustomerId(null);
                    }
                  }}
                  className="grid w-full gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-3"
                >
                  <input required placeholder="Nama perusahaan" value={customerEditForm.companyName} onChange={(e) => setCustomerEditForm({ ...customerEditForm, companyName: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                  <input placeholder="Nama PIC" value={customerEditForm.contactPerson} onChange={(e) => setCustomerEditForm({ ...customerEditForm, contactPerson: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                  <input required type="email" placeholder="Email" value={customerEditForm.email} onChange={(e) => setCustomerEditForm({ ...customerEditForm, email: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                  <input required placeholder="Nomor telepon" value={customerEditForm.phone} onChange={(e) => setCustomerEditForm({ ...customerEditForm, phone: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                  <input placeholder="Alamat perusahaan" value={customerEditForm.address} onChange={(e) => setCustomerEditForm({ ...customerEditForm, address: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                  <input placeholder="Termin (mis. 30 Days / COD)" value={customerEditForm.creditTerms} onChange={(e) => setCustomerEditForm({ ...customerEditForm, creditTerms: e.target.value })} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                  <div className="flex justify-end gap-2 sm:col-span-3">
                    <button type="button" onClick={() => setEditingCustomerId(null)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-bold text-slate-600">Batal</button>
                    <button type="submit" className="rounded-lg bg-blue-700 px-3 py-1.5 font-bold text-white hover:bg-blue-800">Simpan perubahan</button>
                  </div>
                </form>
              )}
              {expandedCustomerDocuments.has(customer.id) && (
                <div className="w-full">
                  <CustomerLegalDocuments
                    customerKey={customer.accountCode}
                    user={user}
                    customerId={customer.id}
                    onLegalityChange={(customerId, isOk) => {
                      if (runAction(() => updateCustomerLegalStatus(customerId, isOk))) {
                        setSuccessMessage(isOk ? 'Legalitas customer otomatis diperbarui menjadi Legalitas OK.' : 'Dokumen kosong. Legalitas customer otomatis diperbarui menjadi Belum OK.');
                      }
                    }}
                    onDocumentCountChange={(customerId, count) => {
                      const targetCustomer = customers.find((item) => item.id === customerId);
                      if (targetCustomer) {
                        setCustomerDocumentCounts((current) => ({
                          ...current,
                          [targetCustomer.accountCode]: count,
                        }));
                      }
                    }}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </Panel>
    </div>
    );
  };

  const renderVendors = () => (
    <div className="space-y-5">
      <Panel title="Data identitas vendor / agent" subtitle="Catat dan kelola identitas vendor atau agent (Nama PIC, PT, Negara, Email, dan No. HP).">
        <form onSubmit={handleAddVendor} className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          <input
            required
            placeholder="Nama PIC *"
            value={vendorForm.picName}
            onChange={(event) => setVendorForm({ ...vendorForm, picName: event.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            placeholder="Nama PT / Perusahaan *"
            value={vendorForm.name}
            onChange={(event) => setVendorForm({ ...vendorForm, name: event.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            placeholder="Negara *"
            value={vendorForm.country}
            onChange={(event) => setVendorForm({ ...vendorForm, country: event.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            type="email"
            placeholder="Email *"
            value={vendorForm.email}
            onChange={(event) => setVendorForm({ ...vendorForm, email: event.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            required
            type="tel"
            placeholder="No. HP *"
            value={vendorForm.phone}
            onChange={(event) => setVendorForm({ ...vendorForm, phone: event.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-800">
            Tambah vendor / agent
          </button>
        </form>
        {vendors.length === 0 ? <EmptyState>Belum ada data vendor / agent.</EmptyState> : (
          <div className="mt-4 space-y-2">{vendors.map((vendor) => (
            <div key={vendor.id} className="rounded-xl border border-slate-200 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <p className="font-bold text-slate-900">
                    {vendor.name}
                    {vendor.country ? <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">{vendor.country}</span> : null}
                  </p>
                  <p className="text-slate-600">
                    PIC: <strong>{vendor.picName || '—'}</strong> · Email: {vendor.email || '—'} · No. HP: {vendor.phone || vendor.contact || '—'}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (editingVendorId === vendor.id) {
                        setEditingVendorId(null);
                      } else {
                        setEditingVendorId(vendor.id);
                        setVendorEditForm({
                          picName: vendor.picName || '',
                          name: vendor.name || '',
                          country: vendor.country || '',
                          email: vendor.email || '',
                          phone: vendor.phone || vendor.contact || '',
                        });
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <Pencil className="h-3 w-3" /> {editingVendorId === vendor.id ? 'Batal' : 'Edit'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingVendorId(vendor.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 font-bold text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-3 w-3" /> Hapus
                  </button>
                </div>
              </div>
              {editingVendorId === vendor.id && (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (runAction(() => updateVendorInfo(vendor.id, vendorEditForm))) {
                      setEditingVendorId(null);
                    }
                  }}
                  className="mt-3 grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-3"
                >
                  <input required placeholder="Nama PIC" value={vendorEditForm.picName} onChange={(e) => setVendorEditForm({ ...vendorEditForm, picName: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                  <input required placeholder="Nama PT / Perusahaan" value={vendorEditForm.name} onChange={(e) => setVendorEditForm({ ...vendorEditForm, name: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                  <input required placeholder="Negara" value={vendorEditForm.country} onChange={(e) => setVendorEditForm({ ...vendorEditForm, country: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                  <input required type="email" placeholder="Email" value={vendorEditForm.email} onChange={(e) => setVendorEditForm({ ...vendorEditForm, email: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                  <input required type="tel" placeholder="No. HP" value={vendorEditForm.phone} onChange={(e) => setVendorEditForm({ ...vendorEditForm, phone: e.target.value })} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                  <button type="submit" className="rounded-lg bg-blue-700 px-3 py-1.5 font-bold text-white hover:bg-blue-800">Simpan perubahan</button>
                </form>
              )}
            </div>
          ))}</div>
        )}
      </Panel>
    </div>
  );

  const renderFieldTasks = () => {
    const todayIso = getLocalDateString();
    return (
    <div className="space-y-5">
      <Panel title="Task lapangan" subtitle="Tetapkan PIC ops lapangan, deskripsi tugas, serta batas waktu (due date).">
        <form onSubmit={handleAddFieldTask} className="grid gap-3 md:grid-cols-2 lg:grid-cols-5 lg:items-end">
          <label className="block space-y-1 text-xs font-semibold text-slate-700">
            Job Order
            <select required value={fieldTaskForm.jobId} onChange={(event) => setFieldTaskForm({ ...fieldTaskForm, jobId: event.target.value })} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal">
              <option value="">Pilih Job Order</option>{jobs.filter((job) => job.workflowStage === 'exim_work').map((job) => <option key={job.id} value={job.id}>{job.jobNo} · {job.customerName}</option>)}
            </select>
          </label>
          <label className="block space-y-1 text-xs font-semibold text-slate-700">
            Deskripsi task lapangan
            <input required placeholder="Deskripsi task lapangan" value={fieldTaskForm.description} onChange={(event) => setFieldTaskForm({ ...fieldTaskForm, description: event.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" />
          </label>
          <div className="space-y-1.5">
            <label className="block space-y-1 text-xs font-semibold text-slate-700">
              Nama Ops
              <select
                required
                value={fieldTaskForm.opsSelection}
                onChange={(event) => setFieldTaskForm({
                  ...fieldTaskForm,
                  opsSelection: event.target.value,
                  customOpsName: event.target.value === 'other' ? fieldTaskForm.customOpsName : '',
                })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
              >
                <option value="">Pilih Nama Ops</option>
                <option value="Agus">Agus</option>
                <option value="Yanto">Yanto</option>
                <option value="other">Lainnya</option>
              </select>
            </label>
            {fieldTaskForm.opsSelection === 'other' && (
              <input
                required
                placeholder="Ketik nama ops baru..."
                value={fieldTaskForm.customOpsName}
                onChange={(event) => setFieldTaskForm({ ...fieldTaskForm, customOpsName: event.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
              />
            )}
          </div>
          <label className="block space-y-1 text-xs font-semibold text-slate-700">
            Due Date
            <input
              required
              type="date"
              value={fieldTaskForm.dueDate}
              onChange={(event) => setFieldTaskForm({ ...fieldTaskForm, dueDate: event.target.value })}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
            />
          </label>
          <button type="submit" className="rounded-lg bg-blue-700 px-3 py-2.5 text-sm font-bold text-white hover:bg-blue-800">Tambah task</button>
        </form>
        <div className="mt-4 space-y-2">
          {fieldTasks.length === 0 && <EmptyState>Belum ada task lapangan.</EmptyState>}
          {fieldTasks.map((task) => {
            const isOverdue = Boolean(!task.completed && task.dueDate && task.dueDate < todayIso);
            const createdLabel = task.createdAt ? formatReportDate(parseReportDate(task.createdAt)) : '—';
            const dueLabel = task.dueDate ? formatReportDate(parseReportDate(task.dueDate)) : '—';
            return (
              <div key={task.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-xs ${isOverdue ? 'border-red-200 bg-red-50/40' : 'border-slate-200'}`}>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900">{task.jobNumber}</span>
                    <span>· {task.description}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${task.completed ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}`}>
                      {task.completed ? 'Selesai' : 'Berjalan'}
                    </span>
                    {isOverdue && (
                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">Lewat Due Date</span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Ops: <strong className="text-slate-700">{task.opsName || task.phone || 'Belum diisi'}</strong> · Tgl dibuat: <strong className="text-slate-700">{createdLabel}</strong> · Due date: <strong className={isOverdue ? 'text-red-700' : 'text-slate-700'}>{dueLabel}</strong>
                  </p>
                </div>
                {!task.completed && <button onClick={() => runAction(() => completeFieldTask(task.id))} className="rounded-lg bg-emerald-700 px-3 py-1.5 font-bold text-white hover:bg-emerald-800">Selesaikan</button>}
              </div>
            );
          })}
        </div>
      </Panel>
    </div>
    );
  };

  const renderCustomsDocuments = () => (
    <Panel title="Daftar dokumen pabean" subtitle="Nama dokumen dan status ditampilkan sebagai teks; tidak perlu mengunggah file di halaman ini.">
      {documents.length === 0 && !jobs.some((job) => job.customsDocumentNotes)
        ? <EmptyState>Belum ada dokumen pabean yang dicatat.</EmptyState>
        : <div className="space-y-2">
          {jobs.filter((job) => job.customsDocumentNotes).map((job) => (
            <div key={`notes-${job.id}`} className="rounded-lg border p-3 text-xs">
              <strong>{job.jobNo}</strong> · {job.customsDocumentNotes}
            </div>
          ))}
          {documents.map((document) => (
          <div key={document.id} className="rounded-lg border p-3 text-xs">
            <strong>{document.jobNo}</strong> · {document.documentName} · {document.docType} · {document.status}
          </div>
          ))}
        </div>}
    </Panel>
  );

  const renderExim = () => {
    const eximJobs = jobs.filter((job) => job.workflowStage === 'exim_work');
    const jobsAwaitingCostReview = jobs.filter((job) => job.workflowStage === 'needs_extra_cost_decision');
    return (
      <div className="space-y-4">
      {jobsAwaitingCostReview.length > 0 && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm font-bold text-amber-900">Job Done · menunggu pemeriksaan biaya</p>
          <p className="mt-1 text-xs text-amber-800">Pekerjaan sudah diteruskan ke Sales Support untuk konfirmasi apakah ada biaya tambahan lapangan.</p>
          <ul className="mt-2 space-y-1 text-xs font-semibold text-amber-900">
            {jobsAwaitingCostReview.map((job) => <li key={job.id}>{job.jobNo} · {job.customerName}</li>)}
          </ul>
        </div>
      )}
      <Panel title="Dokumen & Incoterm" subtitle="Lengkapi dokumen pengiriman (misalnya MBL, HBL, atau SPPB) dan Incoterm, lalu tandai pekerjaan sebagai Job Done.">
        <div className="space-y-3">
          {eximJobs.length === 0 && <EmptyState>Tidak ada job yang menunggu Exim.</EmptyState>}
          {eximJobs.map((job) => (
            <form key={job.id} onSubmit={(event) => {
              event.preventDefault();
              runAction(() => completeEximWork(
                job.id,
                incoterms[job.id] || '',
                documentsConfirmed[job.id] || false,
                customsDocumentNotes[job.id] ?? job.customsDocumentNotes ?? '',
              ));
            }} className="rounded-xl border p-4">
              <p className="text-sm font-bold">{job.jobNo} · {job.customerName}</p>
              <p className="mt-1 text-xs text-slate-500">{job.serviceType} · {job.origin} → {job.destination}</p>
              <label className="mt-3 block text-xs font-semibold">Daftar dokumen pabean
                <textarea required rows={2} value={customsDocumentNotes[job.id] ?? job.customsDocumentNotes ?? ''} onChange={(event) => setCustomsDocumentNotes({ ...customsDocumentNotes, [job.id]: event.target.value })} placeholder="Contoh: PIB, Invoice, Packing List" className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </label>
              <div className="mt-3 flex flex-wrap items-end gap-4">
                <label className="text-xs font-semibold">Incoterm
                  <select required value={incoterms[job.id] ?? job.incoterm ?? ''} onChange={(event) => setIncoterms({ ...incoterms, [job.id]: event.target.value })} className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm">
                    <option value="">Pilih Incoterm</option>
                    {incotermOptions.map((term) => <option key={term} value={term}>{term}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <input type="checkbox" checked={documentsConfirmed[job.id] || false} onChange={(event) => setDocumentsConfirmed({ ...documentsConfirmed, [job.id]: event.target.checked })} />
                  Dokumen pengiriman lengkap
                </label>
                <button
                  type="button"
                  onClick={() => openShipmentModal(job)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Truck className="h-3.5 w-3.5" /> Update Info Shipment
                </button>
                <button type="submit" className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white">Job Done</button>
              </div>
            </form>
          ))}
        </div>
      </Panel>
      </div>
    );
  };

  const filterInvoices = (sourceInvoices: Invoice[]) => {
    const searchTerm = invoiceSearch.trim().toLocaleLowerCase('id');
    return sourceInvoices.filter((invoice) => {
      if (invoiceStatusFilter === 'overdue' && !isInvoiceOverdue(invoice.dueDate, invoice.outstandingBalance)) return false;
      if (invoiceStatusFilter === 'unpaid' && invoice.outstandingBalance <= 0) return false;
      if (invoiceStatusFilter === 'paid' && invoice.outstandingBalance > 0) return false;
      if (invoiceCustomerFilter !== 'all' && invoice.customerName !== invoiceCustomerFilter) return false;

      const issueMonth = /^\d{4}-(0[1-9]|1[0-2])/.test(invoice.issueDate)
        ? invoice.issueDate.slice(0, 7)
        : '';
      if (invoiceFromMonth && (!issueMonth || issueMonth < invoiceFromMonth)) return false;
      if (invoiceToMonth && (!issueMonth || issueMonth > invoiceToMonth)) return false;
      if (invoiceFromMonth && invoiceToMonth && invoiceFromMonth > invoiceToMonth) return false;

      return !searchTerm || [
        invoice.invoiceNo,
        invoice.jobNo,
        invoice.customerName,
      ].some((value) => value.toLocaleLowerCase('id').includes(searchTerm));
    });
  };

  const renderInvoiceAdditionalFilters = () => (
    <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <label className="text-xs font-semibold text-slate-600">
        Dari bulan terbit
        <input
          type="month"
          value={invoiceFromMonth}
          max={invoiceToMonth || undefined}
          onChange={(event) => setInvoiceFromMonth(event.target.value)}
          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
        />
      </label>
      <label className="text-xs font-semibold text-slate-600">
        Sampai bulan terbit
        <input
          type="month"
          value={invoiceToMonth}
          min={invoiceFromMonth || undefined}
          onChange={(event) => setInvoiceToMonth(event.target.value)}
          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
        />
      </label>
      <label className="text-xs font-semibold text-slate-600">
        Customer
        <select
          value={invoiceCustomerFilter}
          onChange={(event) => setInvoiceCustomerFilter(event.target.value)}
          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
        >
          <option value="all">Semua customer</option>
          {Array.from(new Set(invoices.map((invoice) => invoice.customerName)))
            .sort((left, right) => left.localeCompare(right, 'id'))
            .map((customerName) => <option key={customerName} value={customerName}>{customerName}</option>)}
        </select>
      </label>
      <label className="text-xs font-semibold text-slate-600">
        Cari invoice / job / customer
        <input
          value={invoiceSearch}
          onChange={(event) => setInvoiceSearch(event.target.value)}
          placeholder="Masukkan nomor atau nama"
          className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
        />
      </label>
      {invoiceFromMonth && invoiceToMonth && invoiceFromMonth > invoiceToMonth && (
        <p className="text-xs font-medium text-rose-700 sm:col-span-2 xl:col-span-4">
          Rentang bulan tidak valid: bulan awal harus sebelum atau sama dengan bulan akhir.
        </p>
      )}
    </div>
  );

  const renderAdmin = () => {
    const readyJobs = jobs.filter((job) => job.workflowStage === 'ready_for_invoice');
    const completedInvoiceJobs = jobs.filter((job) => ['ready_for_invoice', 'invoiced'].includes(job.workflowStage));
    const unpaidInvoices = invoices.filter((invoice) => invoice.outstandingBalance > 0);
    const overdueInvoices = unpaidInvoices.filter((invoice) => isInvoiceOverdue(invoice.dueDate, invoice.outstandingBalance));
    const outstandingAmount = unpaidInvoices.reduce((sum, invoice) => sum + invoice.outstandingBalance, 0);
    const filteredAdminInvoices = filterInvoices(invoices)
      .sort((left, right) => {
        const difference = left[invoiceSortField] - right[invoiceSortField];
        return invoiceSortDirection === 'asc' ? difference : -difference;
      });
    const showReadyJobsOnly = selectedBillingSummary === 'readyJobs';
    const displayedInvoiceJobs = showReadyJobsOnly ? readyJobs : completedInvoiceJobs;
    const handleBillingSummaryClick = (
      selection: 'readyJobs' | 'totalInvoices' | 'unpaidInvoices' | 'outstanding',
    ) => {
      setSelectedBillingSummary(selection);
      if (selection === 'readyJobs') return;

      setInvoiceStatusFilter(selection === 'totalInvoices' ? 'all' : 'unpaid');
      setInvoiceFromMonth('');
      setInvoiceToMonth('');
      setInvoiceCustomerFilter('all');
      setInvoiceSearch('');
      if (selection === 'outstanding') {
        setInvoiceSortField('outstandingBalance');
        setInvoiceSortDirection('desc');
      }
    };
    return (
      <div className="space-y-5">
        {activeTab !== 'debit-notes' && (
          <>
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Ringkasan billing dan invoice">
          {[
            { selection: 'readyJobs' as const, label: 'Job siap invoice', value: readyJobs.length, detail: 'Menunggu dibuatkan tagihan', icon: BriefcaseBusiness, tone: 'bg-emerald-50 text-emerald-600' },
            { selection: 'totalInvoices' as const, label: 'Total invoice', value: invoices.length, detail: 'Invoice tercatat', icon: FileText, tone: 'bg-blue-50 text-blue-600' },
            { selection: 'unpaidInvoices' as const, label: 'Belum lunas', value: unpaidInvoices.length, detail: `${overdueInvoices.length} sudah jatuh tempo`, icon: Clock3, tone: 'bg-amber-50 text-amber-700' },
            { selection: 'outstanding' as const, label: 'Sisa piutang', value: currency(outstandingAmount), detail: 'Total tagihan yang belum lunas', icon: Wallet, tone: 'bg-rose-50 text-rose-600' },
          ].map(({ selection, label, value, detail, icon: Icon, tone }) => {
            const content = (
              <>
                <div className="flex items-start justify-between gap-3">
                  <p className="text-xs font-bold text-slate-600">{label}</p>
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}><Icon className="h-5 w-5" /></span>
                </div>
                <p className="mt-2 break-words text-2xl font-black leading-tight text-slate-900">{value}</p>
                <p className="mt-1 text-xs text-slate-500">{detail}</p>
              </>
            );
            const isSelected = selectedBillingSummary === selection;
            const cardClassName = `cursor-pointer rounded-xl border p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-red-200 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
              isSelected ? 'border-red-300 bg-red-50/50' : 'border-slate-200 bg-white'
            }`;

            return (
              <button
                key={label}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleBillingSummaryClick(selection)}
                className={cardClassName}
              >
                {content}
              </button>
            );
          })}
        </section>
        {(!selectedBillingSummary || showReadyJobsOnly) && <section>
        <Panel
          title={showReadyJobsOnly ? 'Job siap invoice' : 'Job selesai & siap ditagih'}
          subtitle={showReadyJobsOnly
            ? 'Daftar pekerjaan yang menunggu dibuatkan tagihan.'
            : 'Status pekerjaan yang sudah selesai dan tindakan untuk membuat invoice.'}
        >
          <div className="space-y-3">
            {showReadyJobsOnly && (
              <button
                type="button"
                onClick={() => setSelectedBillingSummary(null)}
                className="text-xs font-semibold text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
              >
                Tampilkan semua job selesai
              </button>
            )}
            {displayedInvoiceJobs.length === 0 && (
              <EmptyState>{showReadyJobsOnly ? 'Belum ada job yang siap dibuatkan invoice.' : 'Belum ada pekerjaan selesai.'}</EmptyState>
            )}
            {displayedInvoiceJobs.map((job) => (
              <div key={job.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
                <div>
                  <p className="text-sm font-bold text-slate-900">{job.jobNo} · {job.customerName}</p>
                  <p className="mt-1 text-xs text-slate-500">{job.incoterm || 'Incoterm belum tersedia'} · Harga quotation {currency(job.sellingPrice)} + biaya tambahan {currency(job.additionalCost)}</p>
                </div>
                {job.workflowStage === 'ready_for_invoice' ? (
                  <button
                    type="button"
                    onClick={() => setInvoiceEditorTarget({ mode: 'create', job })}
                    className="rounded-lg bg-red-700 px-3 py-2 text-xs font-bold text-white transition hover:bg-red-800"
                  >
                    Buat invoice
                  </button>
                ) : (
                  <span className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700">Invoice sudah dibuat</span>
                )}
              </div>
            ))}
          </div>
        </Panel>
        </section>}
        {!selectedBillingSummary && (
        <Panel
          title="Buat invoice"
          subtitle="Input tabel invoice secara manual seperti Quotation: tambah kategori, kolom, baris, serta kurs mata uang ke IDR lalu cetak PDF sesuai format FM-706-1."
        >
          <InvoiceEditor
            key={`manual-inv-${manualInvoiceResetKey}`}
            customers={customers}
            jobs={jobs}
            nextSequenceNumber={invoices.length + 1}
            onSave={(draft, selectedJobId) => {
              const ok = selectedJobId
                ? runAction(() => createInvoiceForJob(selectedJobId, draft))
                : runAction(() => createManualInvoice(draft));
              if (ok) {
                setManualInvoiceResetKey((k) => k + 1);
                setSuccessMessage('Invoice berhasil diterbitkan dan siap dicetak.');
              }
            }}
          />
        </Panel>
        )}
        {(!selectedBillingSummary || !showReadyJobsOnly) && <section>
        <Panel
          title={selectedBillingSummary === 'unpaidInvoices'
            ? 'Daftar Invoice Belum Lunas'
            : selectedBillingSummary === 'outstanding'
              ? 'Daftar Invoice dengan Sisa Piutang'
              : 'Daftar invoice'}
          subtitle={selectedBillingSummary === 'totalInvoices'
            ? 'Menampilkan seluruh invoice yang tercatat.'
            : selectedBillingSummary === 'unpaidInvoices'
              ? 'Menampilkan invoice yang masih memiliki tagihan belum lunas.'
              : selectedBillingSummary === 'outstanding'
                ? 'Invoice dengan sisa tagihan, diurutkan dari piutang terbesar.'
                : 'Gunakan filter status dan pilih judul nominal untuk mengurutkan daftar.'}
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <label className="text-xs font-semibold text-slate-600">
              Filter status
              <select value={invoiceStatusFilter} onChange={(event) => setInvoiceStatusFilter(event.target.value as typeof invoiceStatusFilter)} className="ml-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                <option value="all">Semua</option>
                <option value="unpaid">Belum lunas</option>
                <option value="overdue">Jatuh tempo</option>
                <option value="paid">Lunas</option>
              </select>
            </label>
            <span className="text-xs text-slate-500">Menampilkan {filteredAdminInvoices.length} dari {invoices.length} invoice</span>
          </div>
          {renderInvoiceAdditionalFilters()}
          {filteredAdminInvoices.length === 0
            ? <EmptyState>Tidak ada invoice yang cocok dengan filter.</EmptyState>
            : <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] text-left text-xs">
                <thead>
                  <tr className="border-b bg-slate-50 text-slate-500">
                    <th className="p-3">No. Invoice</th>
                    <th className="p-3">No. Job</th>
                    <th className="p-3">Customer</th>
                    <th className="p-3">Tgl Dibuat</th>
                    <th className="p-3">Tgl Kirim</th>
                    <th className="p-3">Jatuh Tempo</th>
                    <th className="p-3 text-right">
                      <button type="button" onClick={() => {
                        if (invoiceSortField === 'totalSelling') setInvoiceSortDirection(invoiceSortDirection === 'asc' ? 'desc' : 'asc');
                        else {
                          setInvoiceSortField('totalSelling');
                          setInvoiceSortDirection('desc');
                        }
                      }}>Total Tagihan {invoiceSortField === 'totalSelling' ? `(${invoiceSortDirection})` : ''}</button>
                    </th>
                    <th className="p-3 text-right">
                      <button type="button" onClick={() => {
                        if (invoiceSortField === 'totalPaid') setInvoiceSortDirection(invoiceSortDirection === 'asc' ? 'desc' : 'asc');
                        else {
                          setInvoiceSortField('totalPaid');
                          setInvoiceSortDirection('desc');
                        }
                      }}>Sudah Lunas {invoiceSortField === 'totalPaid' ? `(${invoiceSortDirection})` : ''}</button>
                    </th>
                    <th className="p-3 text-right">
                      <button type="button" onClick={() => {
                        if (invoiceSortField === 'outstandingBalance') setInvoiceSortDirection(invoiceSortDirection === 'asc' ? 'desc' : 'asc');
                        else {
                          setInvoiceSortField('outstandingBalance');
                          setInvoiceSortDirection('desc');
                        }
                      }}>Belum Lunas {invoiceSortField === 'outstandingBalance' ? `(${invoiceSortDirection})` : ''}</button>
                    </th>
                    <th className="p-3">Status</th>
                      <th className="p-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAdminInvoices.map((invoice) => (
                    <React.Fragment key={invoice.id}>
                        <tr className="transition-colors hover:bg-slate-50/80">
                          <td className="p-3 font-bold text-red-700">{invoice.invoiceNo}</td>
                          <td className="p-3 font-medium text-slate-700">{invoice.jobNo}</td>
                          <td className="p-3 font-semibold text-slate-900">{invoice.customerName}</td>
                          <td className="p-3 text-slate-600">{formatDisplayDateId(invoice.issueDate)}</td>
                          <td className="p-3">
                            {invoice.deliveryStatus === 'sent' && invoice.sentDate ? (
                              <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                {formatDisplayDateId(invoice.sentDate)}
                              </span>
                            ) : (
                              <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                                Belum dikirim
                              </span>
                            )}
                          </td>
                          <td className="p-3 text-slate-600">{formatDisplayDateId(invoice.dueDate)}</td>
                          <td className="p-3 text-right font-semibold text-slate-900">{currency(invoice.totalSelling)}</td>
                          <td className="p-3 text-right font-semibold text-emerald-700">{currency(invoice.totalPaid)}</td>
                          <td className="p-3 text-right font-bold text-rose-700">{currency(invoice.outstandingBalance)}</td>
                          <td className="p-3">
                            <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold ${
                              isInvoiceOverdue(invoice.dueDate, invoice.outstandingBalance)
                                ? 'bg-rose-50 text-rose-700'
                                : invoice.outstandingBalance <= 0
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : invoice.totalPaid > 0
                                    ? 'bg-amber-50 text-amber-800'
                                    : 'bg-slate-100 text-slate-700'
                            }`}>
                              {isInvoiceOverdue(invoice.dueDate, invoice.outstandingBalance)
                                ? 'Jatuh tempo'
                                : invoice.outstandingBalance <= 0
                                  ? 'Lunas'
                                  : invoice.totalPaid > 0
                                    ? 'Dibayar sebagian'
                                    : 'Belum lunas'}
                            </span>
                          </td>
                          <td className="p-3">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setExpandedInvoiceId(expandedInvoiceId === invoice.id ? null : invoice.id)}
                                className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-bold text-slate-700 hover:bg-slate-50"
                              >
                                {expandedInvoiceId === invoice.id ? 'Tutup' : 'Rincian'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setInvoiceEditorTarget({ mode: 'edit', invoice })}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-bold text-slate-700 hover:bg-slate-50"
                              >
                                <Pencil className="h-3 w-3" /> Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const cust = customers.find((c) => c.companyName === invoice.customerName);
                                  const termDays = extractCreditTermDays(cust?.creditTerms);
                                  const initialSent = invoice.sentDate || toIsoDate();
                                  setSendInvoiceDate(initialSent);
                                  setSendInvoiceDueDate(
                                    invoice.deliveryStatus === 'sent' && /^\d{4}-\d{2}-\d{2}$/.test(invoice.dueDate)
                                      ? invoice.dueDate
                                      : addDaysToIsoDate(initialSent, termDays),
                                  );
                                  setSendInvoiceTarget(invoice);
                                }}
                                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-bold ${
                                  invoice.deliveryStatus === 'sent'
                                    ? 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                    : 'bg-blue-700 text-white hover:bg-blue-800'
                                }`}
                              >
                                <Send className="h-3 w-3" /> {invoice.deliveryStatus === 'sent' ? 'Ubah Tgl Kirim' : 'Kirim'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const cust = customers.find((c) => c.companyName === invoice.customerName);
                                  const job = jobs.find((j) => j.id === invoice.jobId);
                                  runAction(() => printInvoiceDocument(invoice, cust, job));
                                }}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-2.5 py-1.5 font-bold text-white hover:bg-red-800"
                              >
                                <Printer className="h-3.5 w-3.5" /> Cetak
                              </button>
                            </div>
                        </td>
                      </tr>
                      {expandedInvoiceId === invoice.id && (
                        <tr>
                            <td colSpan={11} className="bg-slate-50 px-4 py-3">
                            <p className="mb-2 font-bold text-slate-700">Rincian tagihan {invoice.invoiceNo}</p>
                            <div className="space-y-1">
                              {getInvoiceLineItems(invoice, jobs, quotations).map((item) => (
                                <div key={item.description} className="flex justify-between gap-4 text-slate-600">
                                  <span>{item.description}</span>
                                  <span>{currency(item.amount)}</span>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>}
        </Panel>
        </section>}
          </>
        )}
        {activeTab === 'debit-notes' && (
        <Panel title="Debit note" subtitle="Buat dan cetak Debit Note sesuai format FM-706-1.">
          <div className="mb-5 rounded-xl border border-slate-100 bg-slate-50/70 p-4">
            <h3 className="text-xs font-bold text-slate-800">Buat debit note</h3>
            <form onSubmit={handleDebitNote} className="mt-3 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <label className="text-xs font-semibold text-slate-600">
                  Job terkait
                  <select
                    required
                    value={debitNoteForm.jobId}
                    onChange={(event) => {
                      const jobId = event.target.value;
                      const selectedJob = jobs.find((j) => j.id === jobId);
                      const inv = invoices.find((i) => i.jobId === jobId);
                      const cust = customers.find((c) => c.id === selectedJob?.customerId || c.companyName === selectedJob?.customerName);
                      const autoDnNo = inv?.invoiceNo.includes('/INV/')
                        ? inv.invoiceNo.replace('/INV/', '/DN/')
                        : `HOL/DN/${toIsoDate().slice(2, 4)}/${String(debitNotes.length + 1).padStart(3, '0')}`;
                      setDebitNoteForm((prev) => ({
                        ...prev,
                        jobId,
                        debitNoteNo: inv ? autoDnNo : prev.debitNoteNo,
                        attn: inv?.attn || cust?.contactPerson || '',
                        awbNo: inv?.awbNo || selectedJob?.blNumber || '',
                        pengajuanNo: inv?.pengajuanNo || selectedJob?.pibAjuNo || '',
                        shipmentHeader: inv?.shipmentHeader || (selectedJob
                          ? `${(selectedJob.shipmentType || '').toUpperCase()}-${(selectedJob.serviceType || selectedJob.mode || '').toUpperCase()} . ${selectedJob.customerName.toUpperCase()} . ${(selectedJob.origin || '').toUpperCase()} - ${(selectedJob.destination || '').toUpperCase()}`
                          : ''),
                      }));
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="">Pilih job</option>
                    {jobs.filter((job) => job.workflowStage === 'invoiced').map((job) => <option key={job.id} value={job.id}>{job.jobNo} · {job.customerName}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  No. Debit Note
                  <input
                    value={debitNoteForm.debitNoteNo}
                    onChange={(e) => setDebitNoteForm({ ...debitNoteForm, debitNoteNo: e.target.value })}
                    placeholder="HOL/DN/26/657"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  ATTN
                  <input
                    value={debitNoteForm.attn}
                    onChange={(e) => setDebitNoteForm({ ...debitNoteForm, attn: e.target.value })}
                    placeholder="PIC Customer"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  AWB / BL No.
                  <input
                    value={debitNoteForm.awbNo}
                    onChange={(e) => setDebitNoteForm({ ...debitNoteForm, awbNo: e.target.value })}
                    placeholder="No. AWB / BL"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600">
                  No. PENGAJUAN
                  <input
                    value={debitNoteForm.pengajuanNo}
                    onChange={(e) => setDebitNoteForm({ ...debitNoteForm, pengajuanNo: e.target.value })}
                    placeholder="No. Pengajuan"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600 sm:col-span-2">
                  Judul Pengiriman (Banner Tabel)
                  <input
                    value={debitNoteForm.shipmentHeader}
                    onChange={(e) => setDebitNoteForm({ ...debitNoteForm, shipmentHeader: e.target.value })}
                    placeholder="IM-AIR FREIGHT ..."
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </label>
                <label className="flex items-center gap-2 self-end rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={debitNoteForm.stampFee}
                    onChange={(e) => setDebitNoteForm({ ...debitNoteForm, stampFee: e.target.checked })}
                  />
                  <span>STAMP 10000 (+Rp 10.000)</span>
                </label>
              </div>
              <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">Rincian Debit Note</span>
                  <button
                    type="button"
                    onClick={() => setDebitNoteForm((prev) => ({
                      ...prev,
                      items: [...prev.items, { description: '', unitPrice: 0, quantity: 1, amount: 0 }],
                    }))}
                    className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                  >
                    + Tambah baris
                  </button>
                </div>
                {debitNoteForm.items.map((item, idx) => (
                  <div key={idx} className="grid items-end gap-2 sm:grid-cols-12">
                    <label className="text-[11px] font-semibold text-slate-600 sm:col-span-5">
                      Deskripsi (mis. DO. THC FEE / STORAGE)
                      <input
                        required
                        value={item.description}
                        onChange={(e) => setDebitNoteForm((prev) => ({
                          ...prev,
                          items: prev.items.map((row, rIdx) => (rIdx === idx ? { ...row, description: e.target.value } : row)),
                        }))}
                        placeholder="STORAGE / DO. THC FEE"
                        className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <label className="text-[11px] font-semibold text-slate-600 sm:col-span-3">
                      Unit Price (IDR)
                      <input
                        required
                        min="1"
                        step="any"
                        type="number"
                        value={item.unitPrice || ''}
                        onChange={(e) => {
                          const unitPrice = Number(e.target.value);
                          setDebitNoteForm((prev) => ({
                            ...prev,
                            items: prev.items.map((row, rIdx) => (rIdx === idx
                              ? { ...row, unitPrice, amount: unitPrice * (row.quantity || 1) }
                              : row)),
                          }));
                        }}
                        className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-right font-mono text-xs"
                      />
                    </label>
                    <label className="text-[11px] font-semibold text-slate-600 sm:col-span-2">
                      Qty
                      <input
                        required
                        min="0.01"
                        step="any"
                        type="number"
                        value={item.quantity}
                        onChange={(e) => {
                          const quantity = Number(e.target.value);
                          setDebitNoteForm((prev) => ({
                            ...prev,
                            items: prev.items.map((row, rIdx) => (rIdx === idx
                              ? { ...row, quantity, amount: (row.unitPrice || 0) * quantity }
                              : row)),
                          }));
                        }}
                        className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-right font-mono text-xs"
                      />
                    </label>
                    <div className="flex items-center justify-between gap-2 sm:col-span-2">
                      <span className="font-mono text-xs font-bold text-slate-800">
                        {currency((item.quantity || 1) * (item.unitPrice || 0))}
                      </span>
                      {debitNoteForm.items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setDebitNoteForm((prev) => ({
                            ...prev,
                            items: prev.items.filter((_, rIdx) => rIdx !== idx),
                          }))}
                          className="rounded px-2 py-1 font-bold text-rose-600 hover:bg-rose-50"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-bold text-slate-800">
                  Total Debit Note: {currency(
                    debitNoteForm.items.reduce((sum, item) => sum + (item.quantity || 1) * (item.unitPrice || 0), 0)
                    + (debitNoteForm.stampFee ? 10000 : 0),
                  )}
                </p>
                <button type="submit" className="rounded-lg bg-red-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-red-800">Simpan debit note</button>
              </div>
            </form>
          </div>
          {debitNotes.length === 0
            ? <EmptyState>Belum ada debit note.</EmptyState>
            : <div className="grid gap-2 md:grid-cols-2">{debitNotes.map((note) => (
              <div key={note.id} className="rounded-xl border border-slate-100 p-4 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-bold text-slate-900">{note.debitNoteNo || note.invoiceNumber} · {note.customerName}</p>
                    <p className="mt-1 text-slate-500">Invoice {note.invoiceNumber} · Job {note.jobNumber} · {formatDisplayDateId(note.createdAt)}</p>
                    <p className="mt-2 text-slate-600">{note.reason}</p>
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <strong className="shrink-0 text-rose-700">{currency(note.amount)}</strong>
                    <button
                      type="button"
                      onClick={() => {
                        const inv = invoices.find((i) => i.id === note.invoiceId || i.invoiceNo === note.invoiceNumber);
                        const cust = customers.find((c) => c.companyName === note.customerName);
                        const job = jobs.find((j) => j.jobNo === note.jobNumber);
                        runAction(() => printDebitNoteDocument(note, inv, cust, job));
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <Printer className="h-3 w-3" /> Cetak DN
                    </button>
                  </div>
                </div>
              </div>
            ))}</div>}
        </Panel>
        )}
      </div>
    );
  };

  const renderSoa = () => {
    const unpaidInvoices = invoices.filter((inv) => inv.outstandingBalance > 0);
    const customerNames = Array.from(new Set(unpaidInvoices.map((inv) => inv.customerName)))
      .sort((a, b) => a.localeCompare(b, 'id'));
    const selectedCustomerName = soaCustomerFilter && customerNames.includes(soaCustomerFilter)
      ? soaCustomerFilter
      : customerNames[0] || '';
    const selectedCustomer = customers.find((c) => c.companyName === selectedCustomerName);
    const soaData = selectedCustomerName
      ? buildCustomerSoaData(selectedCustomerName, invoices, debitNotes, soaAsOfDate, selectedCustomer)
      : null;

    return (
      <div className="space-y-5">
        <Panel
          title="Statement of Accounts (SOA)"
          subtitle="Pantau piutang berdasarkan tanggal pembuatan, tanggal kirim invoice, dan jatuh tempo, lalu cetak format FM-706-2."
        >
          {customerNames.length === 0 ? (
            <EmptyState>Belum ada tagihan customer yang tertunggak untuk SOA.</EmptyState>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-3">
                <label className="text-xs font-semibold text-slate-700">
                  Pilih Customer (TO)
                  <select
                    value={selectedCustomerName}
                    onChange={(e) => {
                      setSoaCustomerFilter(e.target.value);
                      setSoaAttnOverride('');
                    }}
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold"
                  >
                    {customerNames.map((name) => (
                      <option key={name} value={name}>{name}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  ATTN (PIC Customer)
                  <input
                    value={soaAttnOverride || soaData?.attn || ''}
                    onChange={(e) => setSoaAttnOverride(e.target.value)}
                    placeholder="Nama PIC Customer"
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  Tanggal SOA (DATE)
                  <input
                    type="date"
                    value={soaAsOfDate}
                    onChange={(e) => setSoaAsOfDate(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </label>
              </div>

              {soaData && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <div className="rounded-xl border border-slate-200 bg-white p-3">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Current</p>
                      <p className="mt-1 text-base font-black text-slate-900">{currency(soaData.aging.current)}</p>
                    </div>
                    <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                      <p className="text-[10px] font-bold uppercase text-amber-800">1 - 15 Days Past Due</p>
                      <p className="mt-1 text-base font-black text-amber-900">{currency(soaData.aging.days1To15)}</p>
                    </div>
                    <div className="rounded-xl border border-orange-200 bg-orange-50/60 p-3">
                      <p className="text-[10px] font-bold uppercase text-orange-800">15 - 30 Days Past Due</p>
                      <p className="mt-1 text-base font-black text-orange-900">{currency(soaData.aging.days15To30)}</p>
                    </div>
                    <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3">
                      <p className="text-[10px] font-bold uppercase text-rose-700">Over 30 Days Past Due</p>
                      <p className="mt-1 text-base font-black text-rose-900">{currency(soaData.aging.over30)}</p>
                    </div>
                    <div className="rounded-xl border border-red-200 bg-red-50 p-3">
                      <p className="text-[10px] font-bold uppercase text-red-700">Amount Due</p>
                      <p className="mt-1 text-base font-black text-red-800">{currency(soaData.aging.amountDue)}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-600">
                      Menampilkan <strong>{soaData.rows.length}</strong> invoice tertunggak untuk <strong>{soaData.customerName}</strong>
                    </p>
                    <button
                      type="button"
                      onClick={() => runAction(() => printSoaDocument({
                        ...soaData,
                        attn: soaAttnOverride.trim() || soaData.attn,
                      }))}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-800"
                    >
                      <Printer className="h-3.5 w-3.5" /> Cetak SOA (FM-706-2)
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[960px] text-left text-xs">
                      <thead>
                        <tr className="border-b bg-slate-50 text-slate-600">
                          <th className="p-3">No</th>
                          <th className="p-3">Tgl Dibuat</th>
                          <th className="p-3">Tgl Kirim</th>
                          <th className="p-3">Invoice No.</th>
                          <th className="p-3 text-right">Invoice IDR</th>
                          <th className="p-3 text-right">Debit Note IDR</th>
                          <th className="p-3 text-right">Billing Total IDR</th>
                          <th className="p-3">Due Date</th>
                          <th className="p-3 text-right">Balance</th>
                          <th className="p-3">Aging</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {soaData.rows.map((row, idx) => (
                          <tr key={row.invoice.id} className="hover:bg-slate-50/70">
                            <td className="p-3 text-slate-500">{idx + 1}</td>
                            <td className="p-3 text-slate-600">{formatDisplayDateId(row.invoice.issueDate)}</td>
                            <td className="p-3">
                              {row.invoice.sentDate ? (
                                <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                  {formatDisplayDateId(row.invoice.sentDate)}
                                </span>
                              ) : (
                                <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">Belum dikirim</span>
                              )}
                            </td>
                            <td className="p-3 font-bold text-red-700">{row.invoice.invoiceNo}</td>
                            <td className="p-3 text-right font-mono">{currency(row.invoiceAmount)}</td>
                            <td className="p-3 text-right font-mono">{row.debitNoteAmount > 0 ? currency(row.debitNoteAmount) : '-'}</td>
                            <td className="p-3 text-right font-mono font-bold text-slate-900">{currency(row.billingTotal)}</td>
                            <td className="p-3 font-medium text-slate-700">{formatDisplayDateId(row.invoice.dueDate)}</td>
                            <td className="p-3 text-right font-mono font-bold text-rose-700">{currency(row.balance)}</td>
                            <td className="p-3">
                              <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                row.daysPastDue <= 0
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : row.daysPastDue <= 15
                                    ? 'bg-amber-50 text-amber-800'
                                    : row.daysPastDue <= 30
                                      ? 'bg-orange-50 text-orange-800'
                                      : 'bg-rose-50 text-rose-700'
                              }`}>
                                {row.daysPastDue <= 0 ? 'Current' : `${row.daysPastDue} hari`}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </Panel>
      </div>
    );
  };

  const renderPayments = () => (
    <Panel title="Pembayaran masuk" subtitle="Pencatatan pembayaran masuk oleh tim Accounting.">
      {invoices.filter((invoice) => invoice.outstandingBalance > 0).length === 0
        ? <EmptyState>Tidak ada invoice dengan saldo tertunggak.</EmptyState>
        : <div className="space-y-3">{invoices.filter((invoice) => invoice.outstandingBalance > 0).map((invoice) => (
          <form key={invoice.id} onSubmit={(event) => handlePayment(event, invoice.id)} className="flex flex-wrap items-end justify-between gap-3 rounded-xl border p-4">
            <div>
              <p className="text-sm font-bold">{invoice.invoiceNo} · {invoice.customerName}</p>
              <p className="mt-1 text-xs text-slate-500">
                Sisa {currency(invoice.outstandingBalance)} · Status {invoice.status} · Metode {invoice.paymentMethod || 'Kredit'}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Dibuat: {formatDisplayDateId(invoice.issueDate)} · Dikirim: {invoice.sentDate ? formatDisplayDateId(invoice.sentDate) : 'Belum dikirim'} · Jatuh Tempo: {formatDisplayDateId(invoice.dueDate)}
              </p>
            </div>
            <label className="text-xs font-semibold">Metode pembayaran
              <select value={paymentMethodForms[invoice.id] || invoice.paymentMethod || 'Kredit'} onChange={(event) => {
                const paymentMethod = event.target.value as PaymentMethod;
                setPaymentMethodForms({ ...paymentMethodForms, [invoice.id]: paymentMethod });
                if (paymentMethod === 'COD') setPaymentForms({ ...paymentForms, [invoice.id]: invoice.outstandingBalance });
              }} className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm">
                <option value="Kredit">Kredit</option><option value="COD">COD (lunas)</option>
              </select>
            </label>
            <label className="text-xs font-semibold">Nominal diterima (Rp)<input required min="1" max={invoice.outstandingBalance} type="number" value={(paymentMethodForms[invoice.id] || invoice.paymentMethod) === 'COD' ? invoice.outstandingBalance : paymentForms[invoice.id] || ''} onChange={(event) => setPaymentForms({ ...paymentForms, [invoice.id]: Number(event.target.value) })} readOnly={(paymentMethodForms[invoice.id] || invoice.paymentMethod) === 'COD'} className="mt-1 block rounded-lg border border-slate-300 px-3 py-2 text-sm read-only:bg-slate-50" /></label>
            <button type="submit" className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white">Catat pembayaran</button>
          </form>
        ))}</div>}
    </Panel>
  );

  const renderAccountingInvoices = () => {
    const overdueCount = invoices.filter((invoice) => isInvoiceOverdue(invoice.dueDate, invoice.outstandingBalance)).length;
    const unpaidCount = invoices.filter((invoice) => invoice.outstandingBalance > 0).length;
    const paidCount = invoices.filter((invoice) => invoice.outstandingBalance <= 0).length;
    const filteredInvoices = filterInvoices(invoices);

    return (
    <Panel title="Invoice" subtitle="Invoice yang diterbitkan Admin Invoice dan tersinkron dari workflow bersama.">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 p-1 text-xs">
          {([
            ['all', `Semua (${invoices.length})`],
            ['unpaid', `Belum lunas (${unpaidCount})`],
            ['overdue', `Jatuh tempo (${overdueCount})`],
            ['paid', `Lunas (${paidCount})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setInvoiceStatusFilter(key)}
              className={`rounded-md px-3 py-1 font-bold transition ${invoiceStatusFilter === key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {invoices.length > 0 && (
          <button
            type="button"
            onClick={() => downloadCsv(
              `invoice-report-${new Date().toISOString().slice(0, 10)}.csv`,
              ['Invoice No', 'Customer', 'Job No', 'Terbit', 'Jatuh Tempo', 'Total Selling', 'Sudah Dibayar', 'Belum Lunas', 'Status', 'Pengiriman'],
              filteredInvoices.map((inv) => [
                inv.invoiceNo,
                inv.customerName,
                inv.jobNo,
                inv.issueDate,
                inv.dueDate,
                inv.totalSelling,
                inv.totalPaid,
                inv.outstandingBalance,
                isInvoiceOverdue(inv.dueDate, inv.outstandingBalance) ? 'Jatuh Tempo' : inv.status,
                inv.deliveryStatus === 'sent' ? 'Terkirim' : 'Belum dikirim',
              ]),
            )}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
        )}
      </div>
      {renderInvoiceAdditionalFilters()}
      {filteredInvoices.length === 0
        ? <EmptyState>{invoices.length === 0 ? 'Belum ada invoice.' : 'Tidak ada invoice yang cocok dengan filter.'}</EmptyState>
        : <div className="space-y-2">{filteredInvoices.map((invoice) => {
          const overdue = isInvoiceOverdue(invoice.dueDate, invoice.outstandingBalance);
          return (
          <div key={invoice.id} className={`rounded-lg border p-3 text-xs ${overdue ? 'border-red-200 bg-red-50/40' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{invoice.invoiceNo} · {invoice.customerName}</strong>
              <div className="flex items-center gap-1.5">
                {overdue && <span className="rounded-full bg-red-100 px-2 py-0.5 font-bold text-red-700">Jatuh tempo</span>}
                <span className={`rounded-full px-2.5 py-0.5 font-bold ${
                  invoice.outstandingBalance <= 0
                    ? 'bg-emerald-50 text-emerald-700'
                    : invoice.totalPaid > 0
                      ? 'bg-amber-50 text-amber-800'
                      : 'bg-slate-100 text-slate-700'
                }`}>{invoice.status}</span>
              </div>
            </div>
            <p className="mt-1 text-slate-600">
              {invoice.jobNo} · Total {currency(invoice.totalSelling)} · Sudah dibayar {currency(invoice.totalPaid)} · Belum lunas {currency(invoice.outstandingBalance)}
            </p>
            <p className="mt-1 text-slate-500">
              Terbit {invoice.issueDate} · Jatuh tempo {invoice.dueDate}
            </p>
            <div className="mt-2 border-t border-slate-100 pt-2">
              <p className="mb-1 font-bold text-slate-600">Rincian tagihan</p>
              {getInvoiceLineItems(invoice, jobs, quotations).map((item) => (
                <p key={item.description} className="text-slate-500">{item.description}: {currency(item.amount)}</p>
              ))}
            </div>
          </div>
          );
        })}</div>}
    </Panel>
    );
  };

  const renderPettyCash = () => {
    const formTotal = cashForm.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    const datedEntries = pettyCashEntries.map((entry) => ({ entry, date: getExpenseDate(entry) }));
    const undatedEntries = datedEntries.filter(({ date }) => !date);
    const reportEntries = datedEntries.filter(({ date }) => (
      date && (cashReportMode === 'daily' ? date === cashReportDate : date.startsWith(cashReportMonth))
    ));
    const reportDebitTotal = reportEntries
      .filter(({ entry }) => entry.entryType === 'debit')
      .reduce((sum, { entry }) => sum + entry.amount, 0);
    const reportKreditTotal = reportEntries
      .filter(({ entry }) => entry.entryType !== 'debit')
      .reduce((sum, { entry }) => sum + entry.amount, 0);
    const reportBalance = reportDebitTotal - reportKreditTotal;
    const periodLabel = cashReportMode === 'daily'
      ? formatExpenseDate(cashReportDate)
      : (() => {
          const [y, m] = cashReportMonth.split('-').map(Number);
          const firstDay = new Date(y, m - 1, 1);
          const lastDay = new Date(y, m, 0);
          return `01 ${firstDay.toLocaleDateString('id-ID', { month: 'long' })} - ${String(lastDay.getDate()).padStart(2, '0')} ${lastDay.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}`;
        })();
    const entriesByDate = reportEntries.reduce<Record<string, PettyCashEntry[]>>((groups, { entry, date }) => {
      groups[date] = [...(groups[date] || []), entry];
      return groups;
    }, {});
    const reportDays = Object.entries(entriesByDate).sort(([left], [right]) => right.localeCompare(left));

    return (
      <Panel title="Pengeluaran Operasional (Kas Kecil)" subtitle="Catat pemasukan saldo (Debit) maupun pengeluaran (Kredit) per Pos Pengeluaran, lalu cetak/unduh template untuk atasan.">
        <form onSubmit={handlePettyCash} className="mb-5 rounded-xl border border-slate-100 bg-slate-50/70 p-4">
          <div className="mb-4 grid gap-3 sm:grid-cols-2 max-w-xl">
            <label className="text-xs font-semibold text-slate-600">
              Tanggal transaksi
              <input
                required
                type="date"
                value={cashForm.expenseDate}
                onChange={(event) => setCashForm((current) => ({ ...current, expenseDate: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </label>
            <label className="text-xs font-semibold text-slate-600">
              Jenis transaksi
              <select
                value={cashForm.entryType}
                onChange={(event) => setCashForm((current) => ({
                  ...current,
                  entryType: event.target.value as PettyCashEntryType,
                }))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
              >
                <option value="kredit">Pengeluaran (Kredit)</option>
                <option value="debit">Pengisian / Sisa Saldo (Debit)</option>
              </select>
            </label>
          </div>
          <div className="space-y-3">
            {cashForm.items.map((item, index) => (
              <div key={index} className="rounded-xl border border-slate-200 bg-white p-3">
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-800">Item {index + 1}</p>
                  <button
                    type="button"
                    onClick={() => setCashForm((current) => ({
                      ...current,
                      items: current.items.filter((_, itemIndex) => itemIndex !== index),
                    }))}
                    disabled={cashForm.items.length === 1}
                    className="rounded-md px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Hapus
                  </button>
                </div>
                <div className={`grid gap-3 sm:grid-cols-2 ${cashForm.entryType === 'kredit' ? 'xl:grid-cols-5' : 'xl:grid-cols-4'}`}>
                  <label className="text-xs font-semibold text-slate-600 xl:col-span-1">
                    {cashForm.entryType === 'debit' ? 'Keterangan (mis. Sisa saldo / Pengisian)' : 'Nama barang/jasa'}
                    <input
                      required
                      value={item.description}
                      onChange={(event) => setCashForm((current) => ({
                        ...current,
                        items: current.items.map((currentItem, itemIndex) => itemIndex === index
                          ? { ...currentItem, description: event.target.value }
                          : currentItem),
                      }))}
                      placeholder={cashForm.entryType === 'debit' ? 'Contoh: Pengisian kas kecil' : 'Contoh: Kertas A4'}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </label>
                  {cashForm.entryType === 'kredit' && (
                    <label className="text-xs font-semibold text-slate-600">
                      Pos Pengeluaran
                      <select
                        value={item.category || 'Transport'}
                        onChange={(event) => setCashForm((current) => ({
                          ...current,
                          items: current.items.map((currentItem, itemIndex) => itemIndex === index
                            ? { ...currentItem, category: event.target.value as PettyCashCategory }
                            : currentItem),
                        }))}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      >
                        {PETTY_CASH_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>{cat}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="text-xs font-semibold text-slate-600">
                    Jumlah
                    <input
                      required
                      min="0.01"
                      step="0.01"
                      type="number"
                      value={item.quantity}
                      onChange={(event) => setCashForm((current) => ({
                        ...current,
                        items: current.items.map((currentItem, itemIndex) => itemIndex === index
                          ? { ...currentItem, quantity: Number(event.target.value) }
                          : currentItem),
                      }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="text-xs font-semibold text-slate-600">
                    Nominal / Harga satuan (Rp)
                    <input
                      required
                      min="1"
                      step="1"
                      type="number"
                      value={item.unitPrice || ''}
                      onChange={(event) => setCashForm((current) => ({
                        ...current,
                        items: current.items.map((currentItem, itemIndex) => itemIndex === index
                          ? { ...currentItem, unitPrice: Number(event.target.value) }
                          : currentItem),
                      }))}
                      placeholder="0"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </label>
                  <div className="text-xs font-semibold text-slate-600">
                    Total item
                    <p className="mt-1 rounded-lg bg-slate-50 px-3 py-2 text-sm font-bold text-slate-900">
                      {currency(item.quantity * item.unitPrice)}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setCashForm((current) => ({
                ...current,
                items: [...current.items, { description: '', quantity: 1, unitPrice: 0, category: 'Transport' }],
              }))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              + Tambah item
            </button>
            <div className="flex items-center gap-4">
              <p className="text-sm font-bold text-slate-800">
                Total {cashForm.entryType === 'debit' ? 'Debit' : 'Kredit'}: {currency(formTotal)}
              </p>
              <button type="submit" className="rounded-lg bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800">
                {cashForm.entryType === 'debit' ? 'Catat Debit / Saldo' : 'Catat Pengeluaran'}
              </button>
            </div>
          </div>
        </form>
        <section className="rounded-xl border border-slate-200 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Laporan Kas Kecil (Template Atasan)</h3>
              <p className="mt-1 text-xs text-slate-500">Lihat rincian per hari atau rekap bulanan, lalu cetak PDF atau unduh Excel sesuai format laporan.</p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs font-semibold text-slate-600">
                Periode
                <select
                  value={cashReportMode}
                  onChange={(event) => setCashReportMode(event.target.value as 'daily' | 'monthly')}
                  className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="daily">Harian</option>
                  <option value="monthly">Bulanan</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600">
                {cashReportMode === 'daily' ? 'Pilih tanggal' : 'Pilih bulan'}
                <input
                  type={cashReportMode === 'daily' ? 'date' : 'month'}
                  value={cashReportMode === 'daily' ? cashReportDate : cashReportMonth}
                  onChange={(event) => {
                    if (cashReportMode === 'daily') setCashReportDate(event.target.value);
                    else setCashReportMonth(event.target.value);
                  }}
                  className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </label>
              <button
                type="button"
                onClick={() => runAction(() => printPettyCashReport(
                  reportEntries.map(({ entry }) => entry),
                  periodLabel,
                ))}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-3 py-2 text-xs font-bold text-white hover:bg-red-800"
              >
                <Printer className="h-3.5 w-3.5" /> Cetak Laporan Atasan
              </button>
              <button
                type="button"
                onClick={() => runAction(() => downloadPettyCashExcel(
                  reportEntries.map(({ entry }) => entry),
                  periodLabel,
                ))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> Download Excel (.xls)
              </button>
            </div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg bg-emerald-50 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">Total Debit (Masuk)</p>
              <p className="mt-1 text-lg font-black text-emerald-900">{currency(reportDebitTotal)}</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Total Kredit (Keluar)</p>
              <p className="mt-1 text-lg font-black text-slate-900">{currency(reportKreditTotal)}</p>
            </div>
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-amber-800">Sisa Saldo</p>
              <p className="mt-1 text-lg font-black text-amber-900">{currency(reportBalance)}</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Jumlah transaksi</p>
              <p className="mt-1 text-lg font-black text-slate-900">{reportEntries.length}</p>
            </div>
          </div>
          {reportEntries.length === 0 ? (
            <div className="mt-4">
              <EmptyState>
                {pettyCashEntries.length === 0
                  ? 'Belum ada transaksi pengeluaran operasional.'
                  : 'Tidak ada pengeluaran pada periode yang dipilih.'}
              </EmptyState>
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {reportDays.map(([date, entries]) => {
                const dailyTotal = entries.reduce((sum, entry) => sum + entry.amount, 0);
                return (
                  <article key={date} className="overflow-hidden rounded-xl border border-slate-200">
                    <header className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-4 py-3">
                      <div>
                        <h4 className="text-sm font-bold capitalize text-slate-900">{formatExpenseDate(date)}</h4>
                        <p className="mt-0.5 text-[11px] text-slate-500">{entries.length} transaksi</p>
                      </div>
                      <p className="text-sm font-black text-slate-900">{currency(dailyTotal)}</p>
                    </header>
                    <div className="space-y-3 p-3">
                      {entries.map((entry) => (
                        <div key={entry.id} className="rounded-lg border border-slate-100 p-3">
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                entry.entryType === 'debit'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-rose-50 text-rose-700'
                              }`}>
                                {entry.entryType === 'debit' ? 'Debit (Masuk)' : 'Kredit (Keluar)'}
                              </span>
                              <p className="text-xs font-bold text-slate-800">{entry.description}</p>
                            </div>
                            <p className="text-xs font-bold text-slate-900">{currency(entry.amount)}</p>
                          </div>
                          {entry.items?.length ? (
                            <div className="overflow-x-auto">
                              <table className="w-full min-w-[520px] text-left text-xs">
                                <thead className="text-slate-500">
                                  <tr>
                                    <th className="py-2 pr-3 font-semibold">Barang/jasa</th>
                                    <th className="px-3 py-2 font-semibold">Pos Pengeluaran</th>
                                    <th className="px-3 py-2 text-right font-semibold">Jumlah</th>
                                    <th className="px-3 py-2 text-right font-semibold">Harga satuan</th>
                                    <th className="py-2 pl-3 text-right font-semibold">Total</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {entry.items.map((lineItem, index) => (
                                    <tr key={`${entry.id}-${index}`}>
                                      <td className="py-2 pr-3 font-medium text-slate-800">{lineItem.description}</td>
                                      <td className="px-3 py-2 text-slate-600">{entry.entryType === 'debit' ? '-' : (lineItem.category || entry.category || 'Lain-lain')}</td>
                                      <td className="px-3 py-2 text-right text-slate-600">{lineItem.quantity}</td>
                                      <td className="px-3 py-2 text-right text-slate-600">{currency(lineItem.unitPrice)}</td>
                                      <td className="py-2 pl-3 text-right font-bold text-slate-900">{currency(lineItem.quantity * lineItem.unitPrice)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ) : (
                            <p className="text-xs text-slate-600">{entry.description}</p>
                          )}
                          <p className="mt-2 text-[10px] text-slate-400">Dicatat {entry.createdAt}</p>
                        </div>
                      ))}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {undatedEntries.length > 0 && (
            <p className="mt-3 text-[11px] text-amber-700">
              {undatedEntries.length} catatan lama belum memiliki tanggal yang bisa dimasukkan ke laporan periode.
            </p>
          )}
        </section>
      </Panel>
    );
  };

  const renderReconciliation = () => (
    <Panel title="Rekonsiliasi vendor vs invoice">
      {vendorBills.length === 0 ? <EmptyState>Belum ada invoice vendor. Sales Support dapat mencatat vendor dan invoice biayanya.</EmptyState> : (
        <div className="space-y-2">{vendorBills.map((bill) => (
          <div key={bill.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-xs">
            <span>
              <strong>{bill.vendorName}</strong> · {bill.invoiceNumber} · {bill.jobNumber} · Aktual {currency(bill.amount)}
              {(() => {
                const job = jobs.find((item) => item.jobNo === bill.jobNumber);
                const actualJobCost = vendorBills
                  .filter((item) => item.jobNumber === bill.jobNumber)
                  .reduce((total, item) => total + item.amount, 0);
                return job ? <span className="block mt-1 text-slate-500">Estimasi job {currency(job.costingTotal)} · Total aktual vendor {currency(actualJobCost)} · Selisih {currency(actualJobCost - job.costingTotal)}</span> : null;
              })()}
            </span>
            {bill.reconciled ? <span className="font-bold text-emerald-700">Rekonsiliasi selesai</span> : <button onClick={() => runAction(() => reconcileVendorBill(bill.id))} className="rounded-lg bg-blue-700 px-3 py-2 font-bold text-white">Tandai cocok</button>}
          </div>
        ))}</div>
      )}
    </Panel>
  );

  const renderSalesPnlReport = () => {
    const reportJobs = jobs.filter((job) => job.workflowStage !== 'legacy');
    const salesPnlPeriod = salesPnlDate ? salesPnlDate.slice(0, 7) : '';
    const periodJobs = reportJobs.filter((job) => {
      if (!salesPnlPeriod) return true;
      const date = parseReportDate(job.date);
      return date !== null && reportPeriodForDate(date) === salesPnlPeriod;
    });
    const quotationsById = new Map(quotations.map((quotation) => [quotation.id, quotation]));
    const customersById = new Map(customers.map((customer) => [customer.id, customer]));
    const salesPersonForJob = (job: Job) => (
      normalizeSalesPerson(quotationsById.get(job.quotationId || '')?.salesPic)
      || normalizeSalesPerson(customersById.get(job.customerId || '')?.salesPic)
      || 'Dita'
    );
    const attributedQuotationByCustomer = new Map<string, Quotation>();
    [...quotations]
      .filter((quotation) => quotation.issuedAt && normalizeSalesPerson(quotation.salesPic))
      .sort((left, right) => (left.issuedAt || '').localeCompare(right.issuedAt || ''))
      .forEach((quotation) => {
        if (!attributedQuotationByCustomer.has(quotation.customerId)) {
          attributedQuotationByCustomer.set(quotation.customerId, quotation);
        }
      });
    const customerAcquisitions = customers.flatMap((customer) => {
      const sourceQuotation = attributedQuotationByCustomer.get(customer.id);
      const salesPerson = normalizeSalesPerson(customer.salesPic) || normalizeSalesPerson(sourceQuotation?.salesPic);
      const date = parseReportDate(customer.createdAt) || parseReportDate(sourceQuotation?.issuedAt);
      if (!salesPerson || !date) return [];
      if (salesPnlPeriod && reportPeriodForDate(date) !== salesPnlPeriod) return [];
      return [{ customer, salesPerson }];
    });
    const salesPerformanceRows = salesTeamMembers
      .filter((salesPerson) => salesPnlSalesFilter === 'all' || salesPerson === salesPnlSalesFilter)
      .map((salesPerson) => {
        const ownedCustomers = customerAcquisitions
          .filter((item) => item.salesPerson === salesPerson)
          .filter((item) => salesPnlCustomerFilter === 'all'
            || (item.customer.id || item.customer.companyName) === salesPnlCustomerFilter)
          .map((item) => item.customer);
        const ownedJobs = periodJobs.filter((job) => {
          const jobCustomer = job.customerId || job.customerName;
          return salesPersonForJob(job) === salesPerson
            && (salesPnlCustomerFilter === 'all' || jobCustomer === salesPnlCustomerFilter);
        });
        return { salesPerson, customers: ownedCustomers, jobs: ownedJobs };
      });
    const reportRows = periodJobs.map((job) => {
      const jobBills = vendorBills.filter((bill) => bill.jobNumber === job.jobNo);
      const actualCost = jobBills.length > 0;
      const cost = actualCost
        ? jobBills.reduce((sum, bill) => sum + bill.amount, 0)
        : job.costingTotal;
      const debitNoteRevenue = debitNotes
        .filter((note) => note.jobNumber === job.jobNo)
        .reduce((sum, note) => sum + note.amount, 0);
      const revenue = job.sellingPrice + job.additionalCost + debitNoteRevenue;
      const margin = revenue - cost;
      const invoice = invoices.find((item) => item.jobId === job.id);

      return {
        job,
        salesPic: salesPersonForJob(job),
        revenue,
        cost,
        margin,
        marginPercent: revenue === 0 ? 0 : (margin / revenue) * 100,
        costStatus: actualCost
          ? jobBills.every((bill) => bill.reconciled) ? 'Final / Aktual' : 'Aktual'
          : 'Estimasi',
        invoiceStatus: invoice
          ? invoice.status === 'paid' || invoice.outstandingBalance <= 0 ? 'Paid' : 'Unpaid'
          : 'Belum diterbitkan',
      };
    });
    const customerFilterOptions = Array.from(new Map(
      periodJobs.map((job) => [job.customerId || job.customerName, job.customerName]),
    ).entries()).sort((left, right) => left[1].localeCompare(right[1], 'id'));
    const salesFilterOptions = Array.from(new Set(reportRows.map((row) => row.salesPic)))
      .sort((left, right) => left.localeCompare(right, 'id'));
    const selectedCustomerName = customerFilterOptions.find(([customerId]) => (
      customerId === salesPnlCustomerFilter
    ))?.[1];
    const searchTerm = salesPnlSearch.trim().toLowerCase();
    const filteredRows = reportRows.filter((row) => {
      const matchesMargin = salesPnlMarginFilter === 'all'
        || (salesPnlMarginFilter === 'profit' && row.margin > 0)
        || (salesPnlMarginFilter === 'loss' && row.margin < 0);
      const matchesCustomer = salesPnlCustomerFilter === 'all'
        || (row.job.customerId || row.job.customerName) === salesPnlCustomerFilter;
      const matchesSales = salesPnlSalesFilter === 'all' || row.salesPic === salesPnlSalesFilter;
      const matchesSearch = !searchTerm || [
        row.job.jobNo,
        row.job.customerName,
        row.job.serviceType || row.job.mode,
        row.job.origin,
        row.job.destination,
        row.salesPic,
      ].some((value) => String(value ?? '').toLowerCase().includes(searchTerm));
      return matchesMargin && matchesCustomer && matchesSales && matchesSearch;
    });
    const totalRevenue = filteredRows.reduce((sum, row) => sum + row.revenue, 0);
    const totalCost = filteredRows.reduce((sum, row) => sum + row.cost, 0);
    const totalMargin = totalRevenue - totalCost;
    const marginPercent = totalRevenue === 0 ? 0 : (totalMargin / totalRevenue) * 100;
    const completedJobCount = filteredRows.filter((row) => isJobDone(row.job)).length;
    const periodLabel = salesPnlPeriod ? formatReportPeriod(salesPnlPeriod) : 'Semua Periode';
    const reportScopeLabel = [
      periodLabel,
      selectedCustomerName,
      salesPnlSalesFilter === 'all' ? '' : salesPnlSalesFilter,
    ].filter(Boolean).join(' · ');
    const formatPercent = (value: number) => `${value.toLocaleString('id-ID', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })}%`;
    const exportRows = filteredRows.map((row) => {
      const hasOrigin = hasMeaningfulValue(row.job.origin);
      const hasDestination = hasMeaningfulValue(row.job.destination);
      const route = hasOrigin || hasDestination
        ? `${hasOrigin ? row.job.origin : 'Belum diisi'} → ${hasDestination ? row.job.destination : 'Belum diisi'}`
        : 'Rute belum ditentukan';
      return [
        row.job.jobNo,
        row.salesPic,
        row.job.customerName,
        `${row.job.serviceType || row.job.mode} · ${route}`,
        row.revenue,
        row.cost,
        row.costStatus,
        row.margin,
        formatPercent(row.marginPercent),
        row.invoiceStatus,
      ];
    });

    return (
      <div className="space-y-5">
        <Panel title="Filter Periode, Customer & Sales" subtitle="Pilih periode dan gunakan filter customer atau sales untuk menyaring laporan Job Order.">
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 2xl:items-start">
            <label className="text-xs font-semibold text-slate-700">
              Tanggal laporan
              <input
                type="date"
                value={salesPnlDate}
                onChange={(event) => setSalesPnlDate(event.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
              />
              <span className="mt-1 block text-[10px] font-normal text-slate-500">Pilih tanggal dari kalender; laporan akan mencakup seluruh bulan dan tahun tersebut.</span>
            </label>
            <label className="text-xs font-semibold text-slate-700">
              Status margin
              <select
                value={salesPnlMarginFilter}
                onChange={(event) => setSalesPnlMarginFilter(event.target.value as 'all' | 'profit' | 'loss')}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
              >
                <option value="all">Semua Job</option>
                <option value="profit">Profit (+)</option>
                <option value="loss">Rugi / Minus (-)</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-700">
              Customer
              <select
                value={salesPnlCustomerFilter}
                onChange={(event) => setSalesPnlCustomerFilter(event.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
              >
                <option value="all">Semua Customer</option>
                {customerFilterOptions.map(([customerId, customerName]) => (
                  <option key={customerId} value={customerId}>{customerName}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-700">
              Sales
              <select
                value={salesPnlSalesFilter}
                onChange={(event) => setSalesPnlSalesFilter(event.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700"
              >
                <option value="all">Semua Sales</option>
                {salesFilterOptions.map((salesPerson) => (
                  <option key={salesPerson} value={salesPerson}>{salesPerson}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-700">
              Cari Job / Customer
              <span className="relative mt-1 block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={salesPnlSearch}
                  onChange={(event) => setSalesPnlSearch(event.target.value)}
                  placeholder="Job number, customer, layanan, atau rute"
                  className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-xs font-medium text-slate-700"
                />
              </span>
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <span className="text-[11px] font-medium text-slate-500">
              Menampilkan <strong className="text-slate-700">{filteredRows.length}</strong> Job Order · {reportScopeLabel}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={filteredRows.length === 0}
                onClick={() => downloadCsv(
                  `laporan-margin-pnl-${salesPnlPeriod || 'semua-periode'}.csv`,
                  ['Job Number', 'Sales PIC', 'Customer', 'Layanan / Rute', 'Revenue (Rp)', 'Cost (Rp)', 'Status Cost', 'Margin (Rp)', 'Margin (%)', 'Status Invoice'],
                  exportRows,
                )}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-gradient-to-r from-emerald-50 to-teal-50 px-3 py-1.5 text-[11px] font-bold text-emerald-700 shadow-sm transition-all hover:-translate-y-0.5 hover:border-emerald-300 hover:from-emerald-100 hover:to-teal-100 hover:shadow active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
              >
                <Download className="h-3.5 w-3.5 text-emerald-600" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                disabled={filteredRows.length === 0}
                onClick={() => printDocument(
                  'Laporan Margin & PNL',
                  reportScopeLabel,
                  [
                    { label: 'Total Job Selesai', value: `${completedJobCount} Job` },
                    { label: 'Total Revenue', value: currency(totalRevenue) },
                    { label: 'Total Cost', value: currency(totalCost) },
                    { label: 'Gross Margin', value: `${currency(totalMargin)} (${formatPercent(marginPercent)})` },
                  ],
                  {
                    headers: ['Job Number', 'Sales PIC', 'Customer', 'Layanan / Rute', 'Revenue', 'Cost', 'Status Cost', 'Margin', 'Margin %', 'Invoice'],
                    rows: exportRows.map((row) => row.map(String)),
                  },
                )}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm shadow-blue-700/20 transition-all hover:-translate-y-0.5 hover:bg-blue-800 hover:shadow active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Cetak Laporan</span>
              </button>
            </div>
          </div>
        </Panel>

        <Panel title="Customer & Job per Sales" subtitle={`${reportScopeLabel} · ringkasan baca-saja berdasarkan Sales PIC`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-3 font-bold">Nama Sales</th>
                  <th className="px-3 py-3 font-bold">Customer didapat</th>
                  <th className="px-3 py-3 font-bold">Job diterbitkan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {salesPerformanceRows.map((row) => (
                  <tr key={row.salesPerson} className="align-top hover:bg-slate-50/70">
                    <td className="px-3 py-3 font-bold text-slate-900">{row.salesPerson}</td>
                    <td className="px-3 py-3">
                      <p className="font-bold text-slate-800">{row.customers.length}</p>
                      <p className="mt-1 text-[10px] text-slate-500">
                        {row.customers.length > 0
                          ? `${row.customers.slice(0, 3).map((customer) => customer.companyName).join(', ')}${row.customers.length > 3 ? ` +${row.customers.length - 3} lainnya` : ''}`
                          : 'Belum ada customer pada periode ini'}
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      <p className="font-bold text-slate-800">{row.jobs.length}</p>
                      <p className="mt-1 text-[10px] text-slate-500">
                        {row.jobs.length > 0
                          ? `${row.jobs.slice(0, 3).map((job) => job.jobNo).join(', ')}${row.jobs.length > 3 ? ` +${row.jobs.length - 3} lainnya` : ''}`
                          : 'Belum ada job pada periode ini'}
                      </p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[10px] text-slate-500">Customer lama tanpa tanggal/Sales PIC memakai tanggal quotation pertama yang tercatat; data tanpa atribusi tidak dihitung.</p>
        </Panel>

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Ringkasan margin periode terpilih">
          <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Total Job Selesai</p>
            <p className="mt-2 text-2xl font-black text-slate-900">{completedJobCount} <span className="text-sm font-bold">Job</span></p>
            <p className="mt-1 text-[11px] text-slate-500">{periodLabel}</p>
          </article>
          <article className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 shadow-sm">
            <p className="text-[10px] font-bold uppercase tracking-wide text-blue-700">Total Revenue (Penjualan)</p>
            <p className="mt-2 break-words text-xl font-black leading-snug tabular-nums text-blue-900">{currency(totalRevenue)}</p>
            <p className="mt-1 text-[11px] text-blue-700">Akumulasi dari Job yang ditampilkan</p>
          </article>
          <article className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 shadow-sm">
            <p className="text-[10px] font-bold uppercase tracking-wide text-amber-800">Total Cost (Modal / Operasional)</p>
            <p className="mt-2 break-words text-xl font-black leading-snug tabular-nums text-amber-900">{currency(totalCost)}</p>
            <p className="mt-1 text-[11px] text-amber-800">Aktual vendor atau estimasi job</p>
          </article>
          <article className={`rounded-xl border p-4 shadow-sm ${totalMargin < 0 ? 'border-red-200 bg-red-50/60' : 'border-emerald-200 bg-emerald-50/60'}`}>
            <p className={`text-[10px] font-bold uppercase tracking-wide ${totalMargin < 0 ? 'text-red-700' : 'text-emerald-700'}`}>Total Gross Margin</p>
            <p className={`mt-2 break-words text-xl font-black leading-snug tabular-nums ${totalMargin < 0 ? 'text-red-900' : 'text-emerald-900'}`}>{currency(totalMargin)}</p>
            <p className={`mt-1 text-[11px] font-bold ${totalMargin < 0 ? 'text-red-700' : 'text-emerald-700'}`}>Margin {formatPercent(marginPercent)}</p>
          </article>
        </section>

        <Panel title="Rincian Margin per Job" subtitle={`${filteredRows.length} Job · ${reportScopeLabel}`}>
          {filteredRows.length === 0 ? (
            <EmptyState>Tidak ada Job Order yang cocok dengan filter periode, status margin, customer, sales, atau pencarian.</EmptyState>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
                    <th className="px-3 py-3 font-bold">Job Number & Sales PIC</th>
                    <th className="px-3 py-3 font-bold">Customer & Rute</th>
                    <th className="px-3 py-3 text-right font-bold">Revenue (Jual)</th>
                    <th className="px-3 py-3 text-right font-bold">Cost (Beli)</th>
                    <th className="px-3 py-3 text-right font-bold">Margin (Rp & %)</th>
                    <th className="px-3 py-3 font-bold">Status Invoice</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRows.map((row) => {
                    const hasOrigin = hasMeaningfulValue(row.job.origin);
                    const hasDestination = hasMeaningfulValue(row.job.destination);
                    const route = hasOrigin || hasDestination
                      ? `${hasOrigin ? row.job.origin : 'Belum diisi'} → ${hasDestination ? row.job.destination : 'Belum diisi'}`
                      : 'Rute belum ditentukan';
                    const marginTone = row.margin < 0
                      ? 'text-red-700'
                      : row.margin > 0
                        ? 'text-emerald-700'
                        : 'text-slate-600';
                    return (
                      <tr key={row.job.id} className="align-top transition-colors hover:bg-slate-50/70">
                        <td className="px-3 py-3">
                          <p className="font-bold text-slate-900">{row.job.jobNo}</p>
                          <p className="mt-1 text-[10px] text-slate-500">{row.salesPic}</p>
                        </td>
                        <td className="px-3 py-3">
                          <p className="font-semibold text-slate-800">{row.job.customerName}</p>
                          <p className="mt-1 capitalize text-[11px] text-slate-600">{row.job.serviceType || row.job.mode}</p>
                          <p className="mt-1 text-[10px] text-slate-500">{route}</p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-slate-800">{currency(row.revenue)}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right">
                          <p className="font-semibold tabular-nums text-slate-800">{currency(row.cost)}</p>
                          <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[9px] font-bold ${
                            row.costStatus === 'Final / Aktual'
                              ? 'bg-emerald-50 text-emerald-700'
                              : row.costStatus === 'Aktual'
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-amber-50 text-amber-800'
                          }`}>{row.costStatus}</span>
                        </td>
                        <td className={`whitespace-nowrap px-3 py-3 text-right ${marginTone}`}>
                          <p className="font-bold tabular-nums">{currency(row.margin)}</p>
                          <p className="mt-1 text-[10px] font-semibold">{formatPercent(row.marginPercent)}</p>
                        </td>
                        <td className="px-3 py-3">
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-bold ${
                            row.invoiceStatus === 'Paid'
                              ? 'bg-emerald-50 text-emerald-700'
                              : row.invoiceStatus === 'Unpaid'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-slate-100 text-slate-600'
                          }`}>{row.invoiceStatus}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    );
  };

  const renderReports = () => {
    const workflowJobs = jobs.filter((job) => job.workflowStage !== 'legacy');
    return (
    <Panel title="Laporan margin & PNL" subtitle="Ringkasan performa pekerjaan dan laporan PNL yang tersedia.">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
        </div>
        {workflowJobs.length > 0 && (
          <button
            type="button"
            onClick={() => downloadCsv(
              `margin-pnl-${new Date().toISOString().slice(0, 10)}.csv`,
              ['Job No', 'Customer', 'Service', 'Revenue (Rp)', 'Cost (Rp)', 'Sumber Cost', 'Margin (Rp)'],
              workflowJobs.map((job) => {
                const revenue = job.sellingPrice + job.additionalCost + debitNotes
                  .filter((note) => note.jobNumber === job.jobNo)
                  .reduce((total, note) => total + note.amount, 0);
                const vendorCost = vendorBills
                  .filter((bill) => bill.jobNumber === job.jobNo)
                  .reduce((total, bill) => total + bill.amount, 0);
                const cost = vendorCost || job.costingTotal;
                return [
                  job.jobNo,
                  job.customerName,
                  job.serviceType,
                  revenue,
                  cost,
                  vendorCost ? 'Aktual Vendor' : 'Estimasi',
                  revenue - cost,
                ];
              }),
            )}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-gradient-to-r from-emerald-50 to-teal-50 px-3 py-1.5 text-[11px] font-bold text-emerald-700 shadow-sm transition-all hover:-translate-y-0.5 hover:border-emerald-300 hover:from-emerald-100 hover:to-teal-100 hover:shadow active:translate-y-0"
          >
            <Download className="h-3.5 w-3.5 text-emerald-600" />
            <span>Export Margin CSV</span>
          </button>
        )}
      </div>
      {pnlReports.length === 0 ? <EmptyState>Belum ada report PNL.</EmptyState> : (
        <div className="space-y-2">
          {pnlReports.map((report) => (
            <div key={report.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-xs">
              <div className="grid flex-1 gap-2 sm:grid-cols-5">
              <span>{report.createdAt}</span><span>{report.jobCount} job</span>
              <span>Revenue: {currency(report.totalRevenue)}</span><span>Cost: {currency(report.totalCost)}</span>
              <strong>Margin: {currency(report.margin)}</strong>
              </div>
              <button
                onClick={() => runAction(() => printPnlReport(report))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 font-bold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" /> Cetak / Simpan PDF
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="mt-4 border-t pt-4">
        <h3 className="mb-2 text-xs font-bold text-slate-800">Margin per job (read-only)</h3>
        {jobs.filter((job) => job.workflowStage !== 'legacy').length === 0
          ? <p className="text-xs text-slate-500">Belum ada job baru untuk dihitung.</p>
          : <div className="space-y-2">{jobs.filter((job) => job.workflowStage !== 'legacy').map((job) => {
            const revenue = job.sellingPrice + job.additionalCost + debitNotes
              .filter((note) => note.jobNumber === job.jobNo)
              .reduce((total, note) => total + note.amount, 0);
            const vendorCost = vendorBills
              .filter((bill) => bill.jobNumber === job.jobNo)
              .reduce((total, bill) => total + bill.amount, 0);
            const cost = vendorCost || job.costingTotal;
            return (
              <div key={job.id} className="flex flex-wrap justify-between gap-2 rounded-lg border p-3 text-xs">
                <span><strong>{job.jobNo}</strong> · {job.customerName}</span>
                <span>Revenue {currency(revenue)} · Cost {currency(cost)}{vendorCost ? ' (aktual)' : ' (estimasi)'} · <strong>Margin {currency(revenue - cost)}</strong></span>
              </div>
            );
          })}</div>}
      </div>
    </Panel>
    );
  };

  const renderBusinessMonitoring = () => {
    const businessRows = businessMonitoringRows;
    const exportWorkbook = async () => {
      setBusinessExportError('');
      setBusinessExporting(true);
      try {
        const { downloadBusinessMonitoringExcel } = await import('../../lib/exportBusinessMonitoringExcel');
        await downloadBusinessMonitoringExcel(businessRows);
      } catch (caught) {
        setBusinessExportError(caught instanceof Error ? caught.message : 'Gagal membuat file Excel.');
      } finally {
        setBusinessExporting(false);
      }
    };

    return (
      <Panel
        title="Business Monitoring"
        subtitle="Format tabel mengikuti workbook Business Monitoring. Rumus total biaya, total income, GP, dan persentase ikut disertakan pada file XLSX."
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            {businessRows.length} job · Data biaya yang tersimpan sebagai total ditandai sumbernya pada kolom NOTE.
          </div>
          <button
            type="button"
            onClick={() => void exportWorkbook()}
            disabled={businessExporting}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60"
          >
            <FileSpreadsheet className="h-4 w-4" />
            {businessExporting ? 'Menyiapkan XLSX...' : 'Download XLSX'}
          </button>
        </div>
        {businessExportError && (
          <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            Gagal mengekspor workbook: {businessExportError}
          </p>
        )}
        {businessRows.length === 0 ? <EmptyState>Belum ada Job Order untuk ditampilkan.</EmptyState> : (
          <div className="overflow-auto rounded-lg border border-slate-200">
            <table className="min-w-[4200px] border-collapse text-left text-[10px]">
              <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700">
                <tr>
                  {BUSINESS_INFO_COLUMNS.map((label, index) => (
                    <th
                      key={`info-${index}`}
                      id={`business-column-${excelColumnName(index + 1)}`}
                      rowSpan={2}
                      className="border border-slate-300 px-2 py-2 text-center font-bold"
                    >
                      {label || <span className="sr-only">Ukuran</span>}
                    </th>
                  ))}
                  <th rowSpan={2} aria-hidden="true" className="border border-slate-300 px-2 py-2" />
                  <th rowSpan={2} aria-hidden="true" className="border border-slate-300 px-2 py-2" />
                  <th id="business-column-N" colSpan={BUSINESS_COST_COLUMNS.length - 2} className="border border-slate-300 px-2 py-2 text-center font-bold">COST</th>
                  <th id="business-column-AL" rowSpan={2} className="border border-slate-300 px-2 py-2 text-center font-bold">{BUSINESS_RESULT_COLUMNS[0]}</th>
                  <th id="business-column-AM" colSpan={3} className="border border-slate-300 px-2 py-2 text-center font-bold">INCOME</th>
                  {BUSINESS_RESULT_COLUMNS.slice(4).map((label, index) => {
                    const columnNumber = 42 + index;
                    return (
                      <th
                        key={`result-${label}`}
                        id={`business-column-${excelColumnName(columnNumber)}`}
                        rowSpan={2}
                        className="border border-slate-300 px-2 py-2 text-center font-bold"
                      >
                        {label}
                      </th>
                    );
                  })}
                </tr>
                <tr>
                  {BUSINESS_COST_COLUMNS.map((label, index) => (
                    <th
                      key={`cost-${label}`}
                      id={`business-column-${excelColumnName(12 + index)}`}
                      className="border border-slate-300 px-2 py-2 text-center font-bold"
                    >
                      {label}
                    </th>
                  ))}
                  {BUSINESS_RESULT_COLUMNS.slice(1, 4).map((label, index) => (
                    <th
                      key={`income-${label}`}
                      id={`business-column-${excelColumnName(39 + index)}`}
                      className="border border-slate-300 px-2 py-2 text-center font-bold"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {businessRows.map((row) => (
                  <tr key={row.jobNo} className="odd:bg-white even:bg-slate-50">
                    {getBusinessMonitoringCells(row).map((value, index) => {
                      const isCurrency = index >= 11 && index <= 44;
                      const displayValue = isCurrency
                        ? Number(value) === 0 ? '—' : currency(Number(value))
                        : index === 46
                          ? `${Number(value).toFixed(2)}%`
                          : value === '' ? '—' : String(value);
                      return (
                        <td
                          key={`${row.jobNo}-${index}`}
                          className={`border border-slate-200 px-2 py-2 ${isCurrency ? 'text-right' : 'text-left'} ${index === 37 || index === 41 || index === 44 ? 'font-bold' : ''}`}
                        >
                          {displayValue}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    );
  };

  const renderJobOrderHistory = () => {
    const searchTerm = jobHistorySearch.trim().toLowerCase();
    const historyJobs = jobs.filter((job) => {
      const matchesSearch = !searchTerm || [
        job.jobNo,
        job.customerName,
        job.serviceType,
        job.origin,
        job.destination,
        job.blNumber || '',
      ].some((value) => String(value ?? '').toLowerCase().includes(searchTerm));
      const matchesStage = jobHistoryStage === 'all' || job.workflowStage === jobHistoryStage;
      const matchesQuickFilter = jobHistoryQuickFilter === 'all'
        || (jobHistoryQuickFilter === 'done' && isJobDone(job))
        || (jobHistoryQuickFilter === 'in-progress' && isJobInProgress(job))
        || (jobHistoryQuickFilter === 'follow-up' && isJobWaitingForFollowUp(job));
      const matchesPreset = jobHistoryPreset === 'all'
        || (jobHistoryPreset === 'active' && job.currentStatus !== 'Completed' && job.workflowStage !== 'invoiced')
        || (jobHistoryPreset === 'in-progress' && job.workflowStage === 'exim_work');
      return matchesSearch && matchesStage && matchesQuickFilter && matchesPreset;
    });
    const historyPageCount = Math.max(1, Math.ceil(historyJobs.length / JOB_HISTORY_PAGE_SIZE));
    const currentHistoryPage = Math.min(jobHistoryPage, historyPageCount);
    const visibleHistoryJobs = historyJobs.slice(
      (currentHistoryPage - 1) * JOB_HISTORY_PAGE_SIZE,
      currentHistoryPage * JOB_HISTORY_PAGE_SIZE,
    );
    const doneCount = jobs.filter(isJobDone).length;
    const inProgressCount = jobs.filter(isJobInProgress).length;
    const waitingCount = jobs.filter(isJobWaitingForFollowUp).length;
    const summaryCards = [
      { filter: 'all' as const, label: 'Total Job Order', value: jobs.length },
      { filter: 'in-progress' as const, label: 'Dalam proses', value: inProgressCount },
      { filter: 'follow-up' as const, label: 'Menunggu tindak lanjut', value: waitingCount },
      { filter: 'done' as const, label: 'Selesai', value: doneCount },
    ];

    return (
      <div className="space-y-5">
        <section>
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-400">Alur kerja pengiriman</p>
          <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-900">Riwayat Job Order</h2>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            Riwayat job bersama untuk Sales, Sales Support, Exim, Admin Invoice, dan Accounting.
            Semua peran melihat status yang sama sesuai alur kerja job.
          </p>
        </section>

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Ringkasan dan filter Job Order">
          {summaryCards.map((item) => (
            <button
              key={item.filter}
              type="button"
              aria-pressed={jobHistoryQuickFilter === item.filter}
              onClick={() => {
                setJobHistoryQuickFilter(item.filter);
                setJobHistoryPreset('all');
                setJobHistoryStage('all');
                setJobHistorySearch('');
                setJobHistoryPage(1);
              }}
              className={`cursor-pointer rounded-xl border p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-red-200 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                jobHistoryQuickFilter === item.filter ? 'border-red-300 bg-red-50/50' : 'border-slate-200 bg-white'
              }`}
            >
              <p className="text-xs font-medium text-slate-500">{item.label}</p>
              <p className="mt-2 text-2xl font-black text-slate-900">{item.value}</p>
            </button>
          ))}
        </section>

        <Panel title="Daftar Job Order" subtitle={`${doneCount} job selesai; kategori lainnya membagi seluruh ${jobs.length} job tanpa tumpang tindih.`}>
          <div className="mb-4 flex flex-col gap-2 sm:flex-row">
            <label className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={jobHistorySearch}
                onChange={(event) => {
                  setJobHistorySearch(event.target.value);
                  setJobHistoryPage(1);
                }}
                placeholder="Cari Job Number, customer, BL, layanan, atau rute"
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
              />
            </label>
            <select
              aria-label="Filter status Job Order"
              value={jobHistoryStage}
              onChange={(event) => {
                setJobHistoryStage(event.target.value as JobWorkflowStage | 'all');
                setJobHistoryQuickFilter('all');
                setJobHistoryPreset('all');
                setJobHistoryPage(1);
              }}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="all">Semua status workflow</option>
              {(Object.keys(jobStageLabels) as JobWorkflowStage[]).map((stage) => (
                <option key={stage} value={stage}>{jobStageLabels[stage]}</option>
              ))}
            </select>
            {jobHistoryPreset !== 'all' && (
              <button
                type="button"
                onClick={() => {
                  setJobHistoryPreset('all');
                  setJobHistoryPage(1);
                }}
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100"
              >
                Filter: {jobHistoryPreset === 'active' ? 'Job aktif' : 'Sedang dikerjakan Exim'} · Hapus
              </button>
            )}
            {historyJobs.length > 0 && (
              <button
                type="button"
                onClick={() => downloadCsv(
                  `job-order-history-${new Date().toISOString().slice(0, 10)}.csv`,
                  ['Job Number', 'Tanggal', 'Customer', 'Layanan', 'Asal', 'Tujuan', 'Mode', 'Status', 'Invoice', 'Sisa Tagihan'],
                  historyJobs.map((job) => {
                    const inv = invoices.find((item) => item.jobId === job.id);
                    return [
                      job.jobNo,
                      job.date || '-',
                      job.customerName,
                      job.serviceType,
                      job.origin,
                      job.destination,
                      job.mode,
                      jobStageLabels[job.workflowStage],
                      inv ? inv.invoiceNo : 'Belum dibuat',
                      inv ? inv.outstandingBalance : 0,
                    ];
                  }),
                )}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </button>
            )}
          </div>

          {historyJobs.length === 0 ? (
            <EmptyState>{jobs.length ? 'Tidak ada Job Order yang cocok dengan pencarian atau filter.' : 'Belum ada Job Order dalam riwayat.'}</EmptyState>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 text-[10px] uppercase tracking-wide text-slate-400">
                    <th className="pb-3 pr-4 font-bold">Job Number / Tanggal</th>
                    <th className="pb-3 pr-4 font-bold">Customer</th>
                    <th className="pb-3 pr-4 font-bold">Layanan / Rute</th>
                    <th className="pb-3 pr-4 font-bold">Status</th>
                    <th className="pb-3 pr-4 font-bold">PIC / Tahap berikutnya</th>
                    <th className="pb-3 font-bold">Invoice</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleHistoryJobs.map((job) => {
                    const invoice = invoices.find((item) => item.jobId === job.id);
                    const hasOrigin = hasMeaningfulValue(job.origin);
                    const hasDestination = hasMeaningfulValue(job.destination);
                    const serviceLabel = job.serviceType || job.mode;
                    const canPrintJobOrder = Boolean(
                      hasMeaningfulValue(job.customerName)
                      && hasMeaningfulValue(serviceLabel)
                      && hasOrigin
                      && hasDestination,
                    );
                    const owner = job.workflowStage === 'legacy' ? job.assignedPic || 'Belum ditentukan'
                      : ['exim_work', 'needs_extra_cost_decision', 'support_extra_cost'].includes(job.workflowStage) ? 'Exim / Sales Support'
                        : job.workflowStage === 'ready_for_invoice' ? 'Admin Invoice'
                          : 'Accounting / Admin Invoice';
                    return (
                      <tr key={job.id} className="border-b border-slate-50 align-top last:border-0">
                        <td className="py-3 pr-4">
                          <p className="font-bold text-slate-900">{job.jobNo}</p>
                          <p className="mt-1 text-[10px] text-slate-500">{job.date || 'Tanggal belum dicatat'}</p>
                          <div className="mt-2 flex flex-wrap items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setSelectedJobDetail(job)}
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-700 hover:text-slate-900 underline"
                            >
                              Lihat detail
                            </button>
                            <button
                              type="button"
                              disabled={!canPrintJobOrder}
                              title={canPrintJobOrder ? undefined : 'Isi customer, layanan, asal, dan tujuan terlebih dahulu.'}
                              onClick={() => runAction(() => printJobOrder(job))}
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 hover:text-blue-900 disabled:cursor-not-allowed disabled:text-slate-400 disabled:opacity-50 disabled:hover:text-slate-400"
                            >
                              <Printer className="h-3 w-3" /> Cetak Job Order
                            </button>
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <p className="font-semibold text-slate-800">{job.customerName}</p>
                          {job.blNumber && <p className="mt-1 text-[10px] text-slate-500">BL/AWB: {job.blNumber}</p>}
                        </td>
                        <td className="py-3 pr-4">
                          <p className="font-medium text-slate-700 capitalize">{serviceLabel}</p>
                          <p className={`mt-1 text-[10px] ${!hasOrigin && !hasDestination ? 'text-slate-400' : 'text-slate-500'}`}>
                            {!hasOrigin && !hasDestination
                              ? 'Rute belum ditentukan'
                              : `${hasOrigin ? job.origin : 'Belum diisi'} → ${hasDestination ? job.destination : 'Belum diisi'}`}
                          </p>
                        </td>
                        <td className="py-3 pr-4">
                          {(() => {
                            const statusBadge = getJobStatusBadge(job);
                            return (
                              <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold ${statusBadge.pill}`}>
                                <span className={`h-1.5 w-1.5 rounded-full ${statusBadge.dot}`} />
                                {job.workflowStage === 'legacy' ? job.currentStatus : jobStageLabels[job.workflowStage]}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="py-3 pr-4">
                          <p className="font-semibold text-slate-700">{owner}</p>
                          <p className="mt-1 max-w-[220px] text-[10px] leading-relaxed text-slate-500">{jobNextStep(job, invoice?.outstandingBalance)}</p>
                        </td>
                        <td className="py-3">
                          {invoice ? (
                            <>
                              <p className="font-semibold text-slate-800">{invoice.invoiceNo}</p>
                              <p className="mt-1 text-[10px] capitalize text-slate-500">{invoice.status}</p>
                            </>
                          ) : <span className="text-slate-400">Belum dibuat</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {historyJobs.length > JOB_HISTORY_PAGE_SIZE && (
            <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-500">
                Menampilkan {(currentHistoryPage - 1) * JOB_HISTORY_PAGE_SIZE + 1}–
                {Math.min(currentHistoryPage * JOB_HISTORY_PAGE_SIZE, historyJobs.length)} dari {historyJobs.length} Job Order
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setJobHistoryPage((page) => Math.max(1, page - 1))}
                  disabled={currentHistoryPage === 1}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  ← Sebelumnya
                </button>
                <span className="text-xs text-slate-500">
                  Halaman {currentHistoryPage} dari {historyPageCount}
                </span>
                <button
                  type="button"
                  onClick={() => setJobHistoryPage((page) => Math.min(historyPageCount, page + 1))}
                  disabled={currentHistoryPage === historyPageCount}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Berikutnya →
                </button>
              </div>
            </div>
          )}
        </Panel>
        <p className="text-[11px] text-slate-400">
          Klik <strong>Lihat detail</strong> pada setiap baris untuk melihat info pengiriman, dokumen, dan riwayat aktivitas per pengguna.
        </p>
      </div>
    );
  };

  const pageViews: RolePageViews = {
    dashboard: renderDashboard,
    jobHistory: renderJobOrderHistory,
    customers: renderCustomers,
    quotations: renderSales,
    salesPnlReport: renderSalesPnlReport,
    reports: renderReports,
    supportJobOrders: () => renderSupport('job-orders'),
    supportExtraCosts: () => renderSupport('extra-costs'),
    vendors: renderVendors,
    fieldTasks: renderFieldTasks,
    customsDocuments: renderCustomsDocuments,
    exim: renderExim,
    soa: renderSoa,
    debitNotes: renderAdmin,
    payments: renderPayments,
    businessMonitoring: renderBusinessMonitoring,
    pettyCash: renderPettyCash,
    invoicing: renderAdmin,
    accountingInvoices: renderAccountingInvoices,
    reconciliation: renderReconciliation,
  };
  const pageContent = <RolePageContent role={role} activeTab={activeTab} views={pageViews} />;
  const quotationConfirmationCustomer = quotationForm.customerId === 'other'
    ? quotationForm.manualCustomerName
    : customers.find((customer) => customer.id === quotationForm.customerId)?.companyName || 'customer terpilih';
  const quotationWillGoToCustomer = quotationForm.customerId === 'other'
    || quotationForm.customerType === 'incidental';

  return (
    <DashboardLayout
      activeTab={activeTab}
      setActiveTab={setActiveTab}
      breadcrumb={['PT Hopelmar MIS', activeLabel]}
      onNewQuotation={(role === 'sales_marketing' || role === 'sales_support') && activeTab !== 'dashboard' ? () => setActiveTab('quotations') : undefined}
      onNavigateHome={() => setActiveTab('dashboard')}
      notifications={workspaceNotifications}
      onSelectNotification={(notification) => setActiveTab(notification.tab)}
      searchValue={globalSearch}
      onSearchChange={setGlobalSearch}
      searchResults={globalSearchResults}
      onSelectSearchResult={(result) => setActiveTab(result.tab)}
    >
      {activeTab !== 'job-history' && activeTab !== 'dashboard' && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-gradient-to-r from-white via-white to-slate-50 px-5 py-4 shadow-sm">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-red-600">{roleTitle}</p>
            <h1 className="mt-0.5 text-xl font-black tracking-tight text-slate-900">{activeLabel}</h1>
          </div>
          {activeTab === 'dashboard' && (
            <button
              type="button"
              onClick={() => setExecutiveOverviewOpen(true)}
              className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-[11px] font-bold text-slate-700 shadow-sm transition hover:bg-slate-50"
            >
              Ringkasan Eksekutif
            </button>
          )}
        </div>
      )}
      {authError && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{authError}</p>}
      {actionError && <p role="alert" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">{actionError}</p>}
      {successMessage && !selectedJobDetail && <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">{successMessage}</p>}
      {!user && <p role="alert" className="mb-4 text-xs text-red-700">Sesi pengguna tidak tersedia.</p>}
      {pageContent}

      <Modal
        isOpen={quotationConfirmationOpen}
        onClose={() => setQuotationConfirmationOpen(false)}
        title="Konfirmasi Pengiriman Quotation"
        maxWidth="md"
        animated
      >
        <div className="space-y-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-700">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <p className="font-bold text-slate-900">Yakin ingin membuat dan mengirim quotation ini?</p>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">
                Quotation untuk <strong className="text-slate-800">{quotationConfirmationCustomer}</strong> akan dikirim untuk diproses.
              </p>
            </div>
          </div>
          <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm leading-relaxed text-blue-900">
            {quotationWillGoToCustomer
              ? 'Quotation insidental akan dikirim ke customer untuk disetujui atau direvisi.'
              : 'Quotation akan diteruskan ke tim Sales Support untuk diproses menjadi Job Order.'}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setQuotationConfirmationOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={confirmCreateQuotation}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              <CheckCircle2 className="h-4 w-4" />
              Ya, Buat &amp; Kirim
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={Boolean(deletingVendorId)}
        onClose={() => setDeletingVendorId(null)}
        title="Konfirmasi Hapus"
        maxWidth="sm"
        animated
      >
        {vendors.filter((vendor) => vendor.id === deletingVendorId).map((vendor) => (
          <div key={vendor.id} className="space-y-5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <p className="font-bold text-slate-900">Hapus data vendor/agent?</p>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  Data <strong className="text-slate-800">{vendor.name}</strong> akan dihapus. Tindakan ini tidak dapat dibatalkan.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingVendorId(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  if (runAction(() => deleteVendor(vendor.id))) setDeletingVendorId(null);
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700"
              >
                <Trash2 className="h-4 w-4" /> Hapus
              </button>
            </div>
          </div>
        ))}
      </Modal>

      <Modal
        isOpen={Boolean(selectedJobDetail)}
        onClose={() => setSelectedJobDetail(null)}
        title={selectedJobDetail ? `Detail Job Order · ${selectedJobDetail.jobNo}` : 'Detail Job Order'}
        maxWidth="2xl"
      >
        {selectedJobDetail && (() => {
          const job = selectedJobDetail;
          const quotation = quotations.find((item) => item.id === job.quotationId);
          const invoice = invoices.find((item) => item.jobId === job.id);
          const jobDocs = documents.filter((doc) => doc.jobId === job.id || doc.jobNo === job.jobNo);
          const jobBills = vendorBills.filter((bill) => bill.jobNumber === job.jobNo);
          const jobDebits = debitNotes.filter((note) => note.jobNumber === job.jobNo);
          const totalDebit = jobDebits.reduce((sum, note) => sum + note.amount, 0);
          const totalActualVendor = jobBills.reduce((sum, bill) => sum + bill.amount, 0);
          const stageOrder: JobWorkflowStage[] = ['exim_work', 'needs_extra_cost_decision', 'support_extra_cost', 'ready_for_invoice', 'invoiced'];
          const currentStageIdx = stageOrder.indexOf(job.workflowStage);
          const workflowSteps = [
            { label: 'Quotation & Job', done: true },
            { label: 'Exim', done: currentStageIdx > 0 || job.workflowStage === 'ready_for_invoice' || job.workflowStage === 'invoiced', active: job.workflowStage === 'exim_work' },
            { label: 'Biaya Tambahan', done: currentStageIdx > 2 || job.workflowStage === 'ready_for_invoice' || job.workflowStage === 'invoiced', active: job.workflowStage === 'needs_extra_cost_decision' || job.workflowStage === 'support_extra_cost' },
            { label: 'Invoice', done: job.workflowStage === 'invoiced', active: job.workflowStage === 'ready_for_invoice' },
            { label: 'Lunas', done: Boolean(invoice && invoice.outstandingBalance <= 0), active: Boolean(invoice && invoice.outstandingBalance > 0) },
          ];

          return (
            <div className="space-y-4 text-xs">
              {successMessage && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 font-semibold text-emerald-800">{successMessage}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div>
                  <p className="font-bold text-slate-900">{job.customerName}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {job.shipmentType} · {job.mode} · {job.serviceType}
                  </p>
                </div>
                {(() => {
                  const statusBadge = getJobStatusBadge(job);
                  return (
                    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${statusBadge.pill}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${statusBadge.dot}`} />
                      {job.workflowStage === 'legacy' ? job.currentStatus : jobStageLabels[job.workflowStage]}
                    </span>
                  );
                })()}
              </div>

              <div>
                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Progress Workflow</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {workflowSteps.map((step) => (
                    <div
                      key={step.label}
                      className={`rounded-lg border p-2 text-center ${
                        step.done
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : step.active
                            ? 'border-blue-200 bg-blue-50 text-blue-800'
                            : 'border-slate-200 bg-white text-slate-400'
                      }`}
                    >
                      <div className="flex items-center justify-center gap-1 font-bold">
                        {step.done && <CheckCircle2 className="h-3 w-3" />}
                        <span>{step.label}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5 rounded-xl border border-slate-200 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Detail Pengiriman</p>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Rute</span><strong className="text-right text-slate-800">{job.origin || '—'} → {job.destination || '—'}</strong></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Pelayaran / Maskapai</span><strong className="text-slate-800">{job.carrierName || '—'}</strong></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Vessel / Flight</span><strong className="text-slate-800">{job.vesselOrFlight || '—'}</strong></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">No. Kontainer</span><strong className="text-slate-800">{job.containerNo || '—'}</strong></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">BL / AWB</span><strong className="text-slate-800">{job.blNumber || '—'}</strong></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">No. Aju PIB</span><strong className="text-slate-800">{job.pibAjuNo || '—'}</strong></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Incoterm</span><strong className="text-slate-800">{job.incoterm || 'Belum ditentukan'}</strong></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">ETD / ETA</span><strong className="text-slate-800">{job.etd || '—'} / {job.eta || '—'}</strong></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Posisi Barang</span><strong className="text-slate-800">{shipmentStatusLabels[job.status] || (job.status || 'draft').replace(/_/g, ' ')}</strong></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Quotation</span><strong className="text-slate-800">{quotation ? `${quotation.quotationNo} (${quotationStageLabels[quotation.workflowStage]})` : job.quotationStatus || '—'}</strong></div>
                  {job.trackingUrl && (
                    <div className="flex justify-between gap-2 pt-1">
                      <span className="text-slate-500">Link Tracking</span>
                      <a href={job.trackingUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-blue-700 hover:underline">
                        Lacak Pengiriman <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                  {job.shipmentNote && (
                    <p className="mt-1 rounded-lg bg-slate-50 p-2 text-[11px] text-slate-600">Catatan: {job.shipmentNote}</p>
                  )}
                </div>

                <div className="space-y-1.5 rounded-xl border border-slate-200 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Ringkasan Keuangan & Invoice</p>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Selling Price</span><strong className="text-slate-800">{currency(job.sellingPrice)}</strong></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Biaya Tambahan</span><strong className="text-slate-800">{currency(job.additionalCost)}</strong></div>
                  {job.additionalCostDescription && (
                    <div className="flex justify-between gap-2"><span className="text-slate-500">Ket. Biaya Tambahan</span><strong className="text-right text-slate-700">{job.additionalCostDescription}</strong></div>
                  )}
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Debit Note ({jobDebits.length})</span><strong className="text-slate-800">{currency(totalDebit)}</strong></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Estimasi Cost</span><strong className="text-slate-800">{currency(job.costingTotal)}</strong></div>
                  <div className="flex justify-between gap-2"><span className="text-slate-500">Tagihan Vendor ({jobBills.length})</span><strong className="text-slate-800">{currency(totalActualVendor)}</strong></div>
                  <div className="flex justify-between gap-2 border-t border-slate-100 pt-1.5">
                    <span className="text-slate-500">Invoice</span>
                    <strong className="text-slate-900">
                      {invoice ? `${invoice.invoiceNo} · Sisa ${currency(invoice.outstandingBalance)}` : 'Belum diterbitkan'}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-3">
                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Dokumen Terkait ({jobDocs.length})</p>
                {jobDocs.length === 0 ? (
                  <p className="text-[11px] text-slate-400">Belum ada dokumen kepabeanan yang diunggah.</p>
                ) : (
                  <div className="space-y-1.5">
                    {jobDocs.map((doc) => (
                      <div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
                        <span><strong>{doc.docType}</strong> · {doc.documentName} · <span className="text-slate-500">{doc.status}</span></span>
                        {!doc.fileUrl.startsWith('local://') && (
                          <button type="button" onClick={() => void handleDownloadDocument(doc.fileUrl)} className="font-bold text-blue-700 hover:underline">
                            Buka
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 p-3">
                <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Riwayat Aktivitas</p>
                {activityLogs.filter((log) => log.jobId === job.id || log.jobNo === job.jobNo).length === 0 ? (
                  <p className="text-[11px] text-slate-400">Belum ada catatan aktivitas untuk job ini.</p>
                ) : (
                  <div className="max-h-36 space-y-1.5 overflow-y-auto">
                    {activityLogs
                      .filter((log) => log.jobId === job.id || log.jobNo === job.jobNo)
                      .map((log) => (
                        <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px]">
                          <span><strong>{log.actorName}</strong> · {log.action}</span>
                          <span className="text-slate-400">{log.createdAt}</span>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <div className="flex flex-wrap gap-2">
                  {role === 'exim' && (
                    <button
                      type="button"
                      onClick={() => openShipmentModal(job)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 font-bold text-blue-700 hover:bg-blue-100"
                    >
                      <Truck className="h-3.5 w-3.5" /> Update Info Shipment
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => runAction(() => printJobOrder(job))}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <Printer className="h-3.5 w-3.5" /> Cetak Job Order
                  </button>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setJobHistorySearch(job.jobNo);
                      setSelectedJobDetail(null);
                      setActiveTab('job-history');
                    }}
                    className="rounded-lg border border-slate-200 px-3 py-2 font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Lihat di Riwayat
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedJobDetail(null)}
                    className="rounded-lg bg-slate-900 px-4 py-2 font-bold text-white hover:bg-slate-800"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      <Modal
        isOpen={Boolean(shipmentModalJobId)}
        onClose={() => setShipmentModalJobId(null)}
        title="Update Info Shipment"
        maxWidth="lg"
      >
        <form onSubmit={handleSaveShipmentInfo} className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 font-semibold text-slate-700">
              Pelayaran / Maskapai (Carrier)
              <input
                value={shipmentForm.carrierName}
                onChange={(e) => setShipmentForm({ ...shipmentForm, carrierName: e.target.value })}
                placeholder="Misal: Maersk, MSC, Garuda Cargo..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block space-y-1 font-semibold text-slate-700">
              Nama Kapal / No. Penerbangan
              <input
                value={shipmentForm.vesselOrFlight}
                onChange={(e) => setShipmentForm({ ...shipmentForm, vesselOrFlight: e.target.value })}
                placeholder="Misal: MV Meratus / GA-824"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block space-y-1 font-semibold text-slate-700">
              No. BL / AWB
              <input
                value={shipmentForm.blNumber}
                onChange={(e) => setShipmentForm({ ...shipmentForm, blNumber: e.target.value })}
                placeholder="Nomor Bill of Lading / AWB"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block space-y-1 font-semibold text-slate-700">
              No. Kontainer
              <input
                value={shipmentForm.containerNo}
                onChange={(e) => setShipmentForm({ ...shipmentForm, containerNo: e.target.value })}
                placeholder="Misal: MSKU1234567"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block space-y-1 font-semibold text-slate-700 sm:col-span-2">
              No. Aju PIB
              <input
                value={shipmentForm.pibAjuNo}
                onChange={(e) => setShipmentForm({ ...shipmentForm, pibAjuNo: e.target.value })}
                placeholder="Ketik nomor pengajuan (Aju) PIB secara manual..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block space-y-1 font-semibold text-slate-700">
              Asal (POL)
              <input
                value={shipmentForm.origin}
                onChange={(e) => setShipmentForm({ ...shipmentForm, origin: e.target.value })}
                placeholder="Port of Loading"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block space-y-1 font-semibold text-slate-700">
              Tujuan (POD)
              <input
                value={shipmentForm.destination}
                onChange={(e) => setShipmentForm({ ...shipmentForm, destination: e.target.value })}
                placeholder="Port of Discharge"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block space-y-1 font-semibold text-slate-700">
              Tanggal Berangkat (ETD)
              <input
                type="date"
                value={shipmentForm.etd}
                onChange={(e) => setShipmentForm({ ...shipmentForm, etd: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </label>
            <label className="block space-y-1 font-semibold text-slate-700">
              Perkiraan Tiba (ETA)
              <input
                type="date"
                value={shipmentForm.eta}
                onChange={(e) => setShipmentForm({ ...shipmentForm, eta: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </label>
          </div>
          <label className="block space-y-1 font-semibold text-slate-700">
            Status Posisi Barang
            <select
              value={shipmentForm.status}
              onChange={(e) => setShipmentForm({ ...shipmentForm, status: e.target.value as JobStatus })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="draft">Persiapan / Draft</option>
              <option value="booking_confirmed">Booking Dikonfirmasi</option>
              <option value="in_transit">Dalam Perjalanan (In Transit)</option>
              <option value="pending_customs">Pending Pabean</option>
              <option value="customs_clearance">Proses Bea Cukai (Customs)</option>
              <option value="delivered">Sudah Tiba / Terkirim (Delivered)</option>
            </select>
          </label>
          <label className="block space-y-1 font-semibold text-slate-700">
            Link Tracking Eksternal (Opsional)
            <input
              type="url"
              value={shipmentForm.trackingUrl}
              onChange={(e) => setShipmentForm({ ...shipmentForm, trackingUrl: e.target.value })}
              placeholder="https://www.maersk.com/tracking/..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </label>
          <label className="block space-y-1 font-semibold text-slate-700">
            Catatan Pengiriman
            <textarea
              rows={2}
              value={shipmentForm.shipmentNote}
              onChange={(e) => setShipmentForm({ ...shipmentForm, shipmentNote: e.target.value })}
              placeholder="Catatan kondisi lapangan atau jadwal kapal..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </label>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setShipmentModalJobId(null)}
              className="rounded-lg border border-slate-200 px-3 py-2 font-bold text-slate-600 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-700 px-4 py-2 font-bold text-white hover:bg-blue-800"
            >
              Simpan Info Shipment
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(quotationToIssue)}
        onClose={() => {
          setQuotationToIssue(null);
          setActionError('');
        }}
        title="Pratinjau & Konfirmasi Job Order"
        maxWidth="lg"
      >
        {quotationToIssue && (() => {
          const customer = customers.find((item) => item.id === quotationToIssue.customerId);
          const margin = quotationToIssue.totalSellingEst - quotationToIssue.totalCostEst;
          const legalityReady = quotationToIssue.customerType !== 'incidental' || customer?.npwpVerified === true;
          const jobNoParts = getNextJobNumberParts(jobs, jobNumberPrefix);
          const canIssue = Boolean(customer) && legalityReady && Boolean(jobNoParts.fullNumber) && (margin >= 0 || negativeMarginApproved);
          const hasOrigin = hasMeaningfulValue(quotationToIssue.origin);
          const hasDestination = hasMeaningfulValue(quotationToIssue.destination);
          const route = hasOrigin || hasDestination
            ? `${hasOrigin ? quotationToIssue.origin : 'Belum diisi'} → ${hasDestination ? quotationToIssue.destination : 'Belum diisi'}`
            : 'Rute belum ditentukan';

          return (
            <form onSubmit={handleConfirmJobIssue} className="space-y-4 text-xs">
              <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50 p-4">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-blue-700">Template Nomor Job Order</p>
                  <p className="mt-0.5 text-[11px] text-blue-800">Ketik kode awalan secara manual di bagian depan; angka urutan di belakang akan otomatis dibuat sistem.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="min-w-[180px] flex-1 space-y-1 font-semibold text-blue-900">
                    <span className="text-[10px] uppercase tracking-wide">Bagian Depan (Manual)</span>
                    <input
                      required
                      value={jobNumberPrefix}
                      onChange={(event) => setJobNumberPrefix(event.target.value.toUpperCase())}
                      placeholder={`Contoh: HPL-${new Date().getFullYear()} atau JKT`}
                      className="w-full rounded-lg border border-blue-300 bg-white px-3 py-2 font-mono text-sm font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </label>
                  <div className="space-y-1">
                    <span className="block text-[10px] font-semibold uppercase tracking-wide text-blue-900">Angka Belakang (Otomatis)</span>
                    <div className="rounded-lg border border-blue-200 bg-white/80 px-3 py-2 font-mono text-sm font-black text-blue-800">
                      -{jobNoParts.sequence}
                    </div>
                  </div>
                </div>
                <div className="border-t border-blue-200/80 pt-2">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-blue-700">Pratinjau Nomor Job Final:</span>
                  <p className="mt-0.5 font-mono text-xl font-black text-blue-950">
                    {jobNoParts.fullNumber || 'Isi kode depan terlebih dahulu'}
                  </p>
                </div>
              </div>

              <div className="grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500">Quotation & Customer</p>
                  <p className="mt-1 font-bold text-slate-900">{quotationToIssue.quotationNo} · {quotationToIssue.customerName}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500">Sales PIC</p>
                  <p className="mt-1 font-semibold text-slate-800">{quotationToIssue.salesPic || 'Belum tercatat'}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500">Layanan & Rute</p>
                  <p className="mt-1 font-semibold text-slate-800">{quotationToIssue.serviceType}</p>
                  <p className="mt-0.5 text-slate-600">{route}</p>
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase text-slate-500">Estimasi Awal</p>
                  <p className="mt-1 text-slate-700">Cost: <strong>{currency(quotationToIssue.totalCostEst)}</strong></p>
                  <p className="mt-0.5 text-slate-700">Harga jual: <strong>{currency(quotationToIssue.totalSellingEst)}</strong></p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Legalitas</p>
                  {customer?.npwpVerified ? (
                    <span className="mt-1 inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700">Legalitas OK</span>
                  ) : quotationToIssue.customerType === 'incidental' ? (
                    <span className="mt-1 inline-flex rounded-full bg-red-50 px-2.5 py-1 text-[10px] font-bold text-red-700">Legalitas belum OK · Job tidak dapat diterbitkan</span>
                  ) : (
                    <span className="mt-1 inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">Legalitas tidak wajib untuk customer reguler</span>
                  )}
                  {!customer && <p className="mt-1 text-[10px] font-semibold text-red-700">Data customer tidak ditemukan; Job tidak dapat diterbitkan.</p>}
                </div>
              </div>

              {margin < 0 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
                  <p className="font-bold text-amber-900">Peringatan: Margin Minus {currency(margin)}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-amber-800">
                    Estimasi biaya lebih tinggi daripada harga jual. Pastikan sudah ada persetujuan sebelum menerbitkan Job Number.
                  </p>
                  <label className="mt-3 flex cursor-pointer items-start gap-2 text-[11px] font-semibold text-amber-950">
                    <input
                      type="checkbox"
                      checked={negativeMarginApproved}
                      onChange={(event) => {
                        setNegativeMarginApproved(event.target.checked);
                        setActionError('');
                      }}
                      className="mt-0.5 h-4 w-4 accent-amber-700"
                    />
                    <span>Saya telah memperoleh persetujuan untuk melanjutkan Job dengan margin minus.</span>
                  </label>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 font-semibold text-slate-700">
                  PIC Exim (opsional)
                  <input
                    value={eximPicForm}
                    onChange={(event) => setEximPicForm(event.target.value)}
                    placeholder="Nama PIC Exim"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </label>
                <label className="block space-y-1 font-semibold text-slate-700 sm:col-span-2">
                  Catatan khusus untuk tim lapangan (opsional)
                  <textarea
                    rows={2}
                    value={jobShipmentNoteForm}
                    onChange={(event) => setJobShipmentNoteForm(event.target.value)}
                    placeholder="Instruksi penting, jadwal, atau kondisi khusus..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </label>
              </div>

              {actionError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{actionError}</p>}

              <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setQuotationToIssue(null);
                    setActionError('');
                  }}
                  className="rounded-lg border border-slate-200 px-4 py-2 font-bold text-slate-600 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={!canIssue}
                  className="rounded-lg bg-blue-700 px-4 py-2 font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
                >
                  Terbitkan {jobNoParts.fullNumber || 'Job Number'}
                </button>
              </div>
            </form>
          );
        })()}
      </Modal>

      <Modal
        isOpen={isManualInvoiceModalOpen}
        onClose={() => setIsManualInvoiceModalOpen(false)}
        title="Buat Invoice"
        maxWidth="5xl"
      >
        <InvoiceEditor
          key={`manual-inv-modal-${manualInvoiceResetKey}`}
          customers={customers}
          jobs={jobs}
          nextSequenceNumber={invoices.length + 1}
          onCancel={() => setIsManualInvoiceModalOpen(false)}
          onSave={(draft, selectedJobId) => {
            const ok = selectedJobId
              ? runAction(() => createInvoiceForJob(selectedJobId, draft))
              : runAction(() => createManualInvoice(draft));
            if (ok) {
              setManualInvoiceResetKey((key) => key + 1);
              setIsManualInvoiceModalOpen(false);
              setSuccessMessage('Invoice berhasil diterbitkan dan siap dicetak.');
            }
          }}
        />
      </Modal>

      <Modal
        isOpen={Boolean(invoiceEditorTarget)}
        onClose={() => setInvoiceEditorTarget(null)}
        title={invoiceEditorTarget?.mode === 'edit'
          ? `Edit Invoice · ${invoiceEditorTarget.invoice.invoiceNo}`
          : invoiceEditorTarget?.mode === 'create'
            ? `Buat Invoice · ${invoiceEditorTarget.job.jobNo}`
            : 'Invoice'}
        maxWidth="5xl"
      >
        {invoiceEditorTarget && (() => {
          const targetJob = invoiceEditorTarget.mode === 'create'
            ? invoiceEditorTarget.job
            : jobs.find((j) => j.id === invoiceEditorTarget.invoice.jobId);
          const targetCustomer = customers.find((c) => (
            (targetJob && c.id === targetJob.customerId)
            || c.companyName === (invoiceEditorTarget.mode === 'create' ? invoiceEditorTarget.job.customerName : invoiceEditorTarget.invoice.customerName)
          ));
          const targetQuotation = targetJob ? quotations.find((q) => q.id === targetJob.quotationId) : undefined;
          return (
            <InvoiceEditor
              job={targetJob}
              customer={targetCustomer}
              quotation={targetQuotation}
              existingInvoice={invoiceEditorTarget.mode === 'edit' ? invoiceEditorTarget.invoice : undefined}
              nextSequenceNumber={invoices.length + 1}
              onCancel={() => setInvoiceEditorTarget(null)}
              onSave={(draft) => {
                if (invoiceEditorTarget.mode === 'create') {
                  if (runAction(() => createInvoiceForJob(invoiceEditorTarget.job.id, draft))) {
                    setInvoiceEditorTarget(null);
                    setSuccessMessage('Invoice berhasil diterbitkan.');
                  }
                } else if (runAction(() => updateInvoiceDetails(invoiceEditorTarget.invoice.id, draft))) {
                  setInvoiceEditorTarget(null);
                  setSuccessMessage('Perubahan invoice berhasil disimpan.');
                }
              }}
            />
          );
        })()}
      </Modal>

      <Modal
        isOpen={Boolean(sendInvoiceTarget)}
        onClose={() => setSendInvoiceTarget(null)}
        title={sendInvoiceTarget ? `Kirim Invoice · ${sendInvoiceTarget.invoiceNo}` : 'Kirim Invoice'}
        maxWidth="md"
      >
        {sendInvoiceTarget && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (runAction(() => sendInvoiceToCustomer(sendInvoiceTarget.id, sendInvoiceDate, sendInvoiceDueDate))) {
                setSendInvoiceTarget(null);
                setSuccessMessage(`Tanggal kirim invoice ${sendInvoiceTarget.invoiceNo} berhasil disimpan untuk SOA.`);
              }
            }}
            className="space-y-4 text-xs"
          >
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="font-bold text-slate-900">{sendInvoiceTarget.invoiceNo} · {sendInvoiceTarget.customerName}</p>
              <p className="mt-1 text-slate-600">Tanggal dibuat: <strong>{formatDisplayDateId(sendInvoiceTarget.issueDate)}</strong></p>
            </div>
            <label className="block font-semibold text-slate-700">
              Tanggal Mengirim Invoice
              <input
                required
                type="date"
                value={sendInvoiceDate}
                onChange={(e) => {
                  const nextSent = e.target.value;
                  setSendInvoiceDate(nextSent);
                  const cust = customers.find((c) => c.companyName === sendInvoiceTarget.customerName);
                  const termDays = extractCreditTermDays(cust?.creditTerms);
                  setSendInvoiceDueDate(addDaysToIsoDate(nextSent, termDays));
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <label className="block font-semibold text-slate-700">
              Tanggal Jatuh Tempo (untuk SOA)
              <input
                required
                type="date"
                value={sendInvoiceDueDate}
                onChange={(e) => setSendInvoiceDueDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setSendInvoiceTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 font-bold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 font-bold text-white hover:bg-blue-800"
              >
                <Send className="h-3.5 w-3.5" /> Simpan Tanggal Kirim
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        isOpen={executiveOverviewOpen}
        onClose={() => setExecutiveOverviewOpen(false)}
        title={`Ringkasan Eksekutif · ${roleTitle}`}
        maxWidth="2xl"
      >
        {(() => {
          const activeJobCount = jobs.filter((job) => (
            job.currentStatus !== 'Completed' && job.workflowStage !== 'invoiced'
          )).length;
          const pendingQuotations = quotations.filter((quotation) => (
            ['customer_review', 'revision_requested', 'legality_check'].includes(quotation.workflowStage)
          )).length;
          const pendingDocuments = documents.filter((document) => document.status === 'Pending').length;
          const openInvoices = invoices.filter((invoice) => invoice.outstandingBalance > 0);
          const readyInvoiceJobs = jobs.filter((job) => job.workflowStage === 'ready_for_invoice').length;
          const paidInvoices = invoices.filter((invoice) => invoice.totalPaid > 0).length;
          const totalPaid = invoices.reduce((sum, invoice) => sum + invoice.totalPaid, 0);
          const unreconciledBills = vendorBills.filter((bill) => !bill.reconciled).length;
          const supportDecisionJobs = jobs.filter((job) => job.workflowStage === 'needs_extra_cost_decision').length;
          const supportCostJobs = jobs.filter((job) => job.workflowStage === 'support_extra_cost').length;
          const eximJobs = jobs.filter((job) => job.workflowStage === 'exim_work').length;
          const pendingFieldTasks = fieldTasks.filter((task) => !task.completed).length;
          const totalPettyCash = pettyCashEntries.reduce((sum, entry) => sum + entry.amount, 0);
          const pnlMargin = businessMonitoringRows.reduce(
            (margin, row) => margin + getBusinessMonitoringTotals(row).grossProfit,
            0,
          );
          const summaryItems: { tab: string; title: string; value: string; detail: string; focusColumn?: string }[] = (() => {
            switch (role) {
              case 'sales_marketing':
                return [
                  { tab: 'job-history', title: 'Riwayat Job Order', value: `${jobs.length} job`, detail: `${activeJobCount} masih berjalan` },
                  { tab: 'customers', title: 'Master Customer', value: `${customers.length} customer`, detail: `${customers.filter((customer) => customer.status === 'Active Client').length} akun aktif` },
                  { tab: 'quotations', title: 'Quotation', value: `${quotations.length} quotation`, detail: `${pendingQuotations} perlu tindak lanjut` },
                  { tab: 'pnl-report', title: 'Report PNL', value: currency(pnlMargin), detail: `Estimasi margin dari ${jobs.filter((job) => job.workflowStage !== 'legacy').length} job` },
                ];
              case 'sales_support':
                return [
                  { tab: 'job-history', title: 'Riwayat Job Order', value: `${jobs.length} job`, detail: `${activeJobCount} masih berjalan` },
                  { tab: 'job-orders', title: 'Job Order', value: `${quotations.filter((quotation) => quotation.workflowStage === 'ready_for_support').length} siap diproses`, detail: `${pendingDocuments} dokumen menunggu pemeriksaan` },
                  { tab: 'extra-costs', title: 'Biaya Tambahan', value: `${supportDecisionJobs + supportCostJobs} job`, detail: `${supportDecisionJobs} perlu keputusan · ${supportCostJobs} perlu input biaya` },
                  { tab: 'vendors', title: 'Data Vendor/Agent', value: `${vendors.length} vendor`, detail: `${unreconciledBills} biaya vendor belum direkonsiliasi` },
                ];
              case 'exim':
                return [
                  { tab: 'job-history', title: 'Riwayat Job Order', value: `${jobs.length} job`, detail: `${eximJobs} sedang ditangani Exim` },
                  { tab: 'field-tasks', title: 'Task Lapangan', value: `${pendingFieldTasks} task aktif`, detail: `${fieldTasks.length - pendingFieldTasks} task selesai` },
                  { tab: 'customs-documents', title: 'Dokumen Pabean', value: `${documents.length} dokumen`, detail: `${pendingDocuments} menunggu pemeriksaan · ${jobs.filter((job) => Boolean(job.customsDocumentNotes)).length} job bercatatan` },
                ];
              case 'admin_invoice':
                return [
                  { tab: 'billing', title: 'Job siap invoice', value: `${readyInvoiceJobs} job`, detail: 'Menunggu dibuatkan tagihan' },
                  { tab: 'billing', title: 'Total invoice', value: `${invoices.length} invoice`, detail: 'Invoice tercatat' },
                  { tab: 'soa', title: 'Belum lunas', value: `${openInvoices.length} invoice`, detail: `Sisa piutang ${currency(openInvoices.reduce((sum, invoice) => sum + invoice.outstandingBalance, 0))}` },
                  { tab: 'petty-cash', title: 'Pengeluaran operasional', value: currency(totalPettyCash), detail: `${pettyCashEntries.length} transaksi tercatat` },
                ];
              case 'super_admin':
                return [
                  { tab: 'business-monitoring', title: 'Job Order', value: `${jobs.length} job`, detail: `${activeJobCount} masih berjalan`, focusColumn: 'B' },
                  { tab: 'business-monitoring', title: 'Pembayaran Masuk', value: currency(totalPaid), detail: `${paidInvoices} invoice menerima pembayaran` },
                  { tab: 'business-monitoring', title: 'Data PNL', value: `${pnlReports.length} laporan`, detail: 'Ringkasan PNL tersimpan' },
                  { tab: 'business-monitoring', title: 'Laba Kotor (GP)', value: currency(pnlMargin), detail: `Total GP dari ${businessMonitoringRows.length} job`, focusColumn: 'AS' },
                ];
            }
          })();
          const cardTones = [
            'border-blue-100 bg-blue-50/70',
            'border-rose-100 bg-rose-50/70',
            'border-emerald-100 bg-emerald-50/70',
            'border-amber-100 bg-amber-50/70',
          ];

          return (
            <div className="space-y-4 text-xs">
              <p className="text-slate-500">
                {role === 'super_admin'
                  ? 'Kartu yang terhubung ke detail Monitoring Bisnis dapat dibuka.'
                  : `Ringkasan singkat halaman ${roleTitle}. Pilih kartu untuk membuka detail.`}
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {summaryItems.map((item, index) => {
                  const canOpen = role !== 'super_admin' || Boolean(item.focusColumn);
                  return (
                  <button
                    key={`${item.tab}-${item.title}`}
                    type="button"
                    disabled={!canOpen}
                    onClick={() => {
                      if (!canOpen) return;
                      if (role === 'admin_invoice') {
                        if (item.title === 'Job siap invoice') {
                          setSelectedBillingSummary('readyJobs');
                        } else if (item.title === 'Total invoice') {
                          setSelectedBillingSummary('totalInvoices');
                          setInvoiceStatusFilter('all');
                        } else if (item.title === 'Belum lunas') {
                          setSelectedBillingSummary('unpaidInvoices');
                          setInvoiceStatusFilter('unpaid');
                        } else {
                          setSelectedBillingSummary(null);
                        }
                        if (item.title !== 'Job siap invoice' && item.title !== 'Pengeluaran operasional') {
                          setInvoiceFromMonth('');
                          setInvoiceToMonth('');
                          setInvoiceCustomerFilter('all');
                          setInvoiceSearch('');
                        }
                      }
                      if (role === 'super_admin') openBusinessMonitoring(item.focusColumn || 'A');
                      else setActiveTab(item.tab);
                      setExecutiveOverviewOpen(false);
                    }}
                    aria-label={`${item.title}: ${item.value}${canOpen ? '. Buka halaman' : ''}`}
                    className={`group min-w-0 rounded-xl border p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                      canOpen
                        ? `transition hover:-translate-y-0.5 hover:shadow-md ${cardTones[index % cardTones.length]}`
                        : `cursor-default ${cardTones[index % cardTones.length]}`
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{item.title}</span>
                      {canOpen && <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />}
                    </span>
                    <span className="mt-2 block break-words text-lg font-black leading-tight tabular-nums text-slate-900">{item.value}</span>
                    <span className="mt-1 block text-[11px] text-slate-600">{item.detail}</span>
                  </button>
                  );
                })}
              </div>
              <div className="flex justify-end border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setExecutiveOverviewOpen(false)}
                  className="rounded-lg bg-slate-900 px-4 py-2 font-bold text-white hover:bg-slate-800"
                >
                  Tutup
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>
    </DashboardLayout>
  );
};
