import React, { createContext, Dispatch, SetStateAction, useContext, useEffect, useRef, useState } from 'react';
import {
  AssignedJob,
  BankAccountKey,
  ContainerDeposit,
  ContainerDepositStatus,
  CustomerAccount,
  DebitNote,
  DebitNoteLineItem,
  FieldTask,
  Invoice,
  InvoiceCategorySection,
  InvoiceInsurance,
  Job,
  JobActivityLog,
  JobCustomsDocumentEntry,
  JobDocument,
  JobStatus,
  PnlReport,
  PaymentMethod,
  PettyCashEntry,
  PettyCashEntryType,
  PettyCashLineItem,
  ProcurementRequest,
  Quotation,
  QuotationRevisionHistoryEntry,
  QuotationRevisionSnapshot,
  QuotationWorkflowStage,
  JobWorkflowStage,
  Vendor,
  VendorBill,
  UserProfile,
  UserRole,
} from '../types';
import { getQuotationRevisionChanges } from '../lib/quotationRevisionChanges';
import {
  addDaysToIsoDate,
  extractCreditTermDays,
  numberToIndonesianWords,
  toIsoDate,
} from '../lib/invoiceHelpers';
import { getJobAdditionalCostHistory } from '../lib/jobAdditionalCostHistory';
import { getJobCustomsDocumentHistory } from '../lib/jobCustomsDocumentHistory';
import {
  initialCustomerAccounts,
  initialAssignedJobs,
  isSupabaseConfigured,
  supabase,
} from '../lib/supabase';
import { createDefaultQuotationRateSections } from '../components/shared/QuotationRateEditor';

export interface InvoiceDraftInput {
  customerName?: string;
  jobNo?: string;
  invoiceNo?: string;
  issueDate?: string;
  dueDate?: string;
  attn?: string;
  awbNo?: string;
  pengajuanNo?: string;
  referenceNote?: string;
  shipmentHeader?: string;
  currencyRates?: Record<string, number>;
  sections?: InvoiceCategorySection[];
  insurance?: InvoiceInsurance;
  bankAccountKey?: BankAccountKey;
  subtotal?: number;
  vatTaxBase?: number;
  vatRate?: number;
  taxAmount?: number;
  stampFee?: number;
  totalSelling?: number;
  inWords?: string;
  paymentMethod?: PaymentMethod;
}

interface AuthContextType {
  user: UserProfile | null;
  role: UserRole | null;
  loading: boolean;
  authError: string | null;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;

  // Data Collections
  customers: CustomerAccount[];
  jobs: Job[];
  documents: JobDocument[];
  invoices: Invoice[];
  quotations: Quotation[];
  pnlReports: PnlReport[];
  vendors: Vendor[];
  vendorBills: VendorBill[];
  fieldTasks: FieldTask[];
  procurementRequests: ProcurementRequest[];
  pettyCashEntries: PettyCashEntry[];
  debitNotes: DebitNote[];
  containerDeposits: ContainerDeposit[];
  activityLogs: JobActivityLog[];
  selectedCustomerId: string | null;
  setSelectedCustomerId: (id: string | null) => void;

  // Actions
  addCustomer: (customer: Omit<CustomerAccount, 'id' | 'code' | 'totalJobs' | 'activeJobs' | 'closedJobs'>) => string;
  updateCustomerInfo: (customerId: string, updates: Partial<Pick<CustomerAccount, 'companyName' | 'contactPerson' | 'email' | 'phone' | 'address' | 'creditTerms'>>) => void;
  addJob: (job: Omit<AssignedJob, 'id'>) => void;
  updateJobStatus: (jobId: string, status: JobStatus) => void;
  updateJobShipmentInfo: (jobId: string, info: Partial<Pick<Job, 'carrierName' | 'vesselOrFlight' | 'containerNo' | 'blNumber' | 'pibAjuNo' | 'etd' | 'eta' | 'origin' | 'destination' | 'status' | 'trackingUrl' | 'shipmentNote'>>) => void;
  addDocument: (document: Omit<JobDocument, 'id' | 'uploadedAt'>) => void;
  updateDocumentStatus: (documentId: string, status: JobDocument['status']) => void;
  addQuotation: (quotation: Omit<Quotation, 'id' | 'estimatedMargin' | 'workflowStage' | 'revisionNumber' | 'customerType'> & Partial<Pick<Quotation, 'workflowStage' | 'revisionNumber' | 'customerType'>>) => void;
  updateQuotationDetails: (quotationId: string, updates: Pick<Quotation, 'customerId' | 'customerName' | 'customerType' | 'salesPic' | 'rfqNo' | 'incoterm' | 'origin' | 'destination' | 'serviceType' | 'cargoDescription' | 'totalSellingEst' | 'totalCostEst' | 'validUntil' | 'paymentTerms' | 'notes' | 'rateSections'> & Partial<Pick<Quotation, 'quotationNo'>>, action?: 'keep' | 'draft' | 'send_to_support') => void;
  sendQuotationToSupport: (quotationId: string) => void;
  updateInvoiceStatus: (invoiceId: string, amountPaid: number, paymentMethod: PaymentMethod) => void;
  updateInvoicePaymentRecord: (
    invoiceId: string,
    updates: {
      status: 'paid' | 'unpaid' | 'partial';
      paidDate?: string;
      billingReceivedDate?: string;
      paymentTerms?: string;
      paymentNotes?: string;
      amountPaid?: number;
      paymentMethod?: PaymentMethod;
    },
  ) => void;
  recordCustomerApproval: (quotationId: string) => void;
  requestQuotationRevision: (quotationId: string) => void;
  reviseQuotation: (quotationId: string, revision: Pick<Quotation, 'serviceType' | 'cargoDescription' | 'totalSellingEst' | 'totalCostEst' | 'validUntil' | 'rfqNo' | 'incoterm' | 'rateSections'>) => void;
  updateCustomerLegalStatus: (customerId: string, verified: boolean) => void;
  createJobFromQuotation: (
    quotationId: string,
    assignment?: { jobNumber?: string; eximPic?: string; shipmentNote?: string },
  ) => void;
  completeEximWork: (
    jobId: string,
    customsDocuments: Array<Pick<JobCustomsDocumentEntry, 'documentNumber' | 'documentName' | 'issuedAt'>>,
  ) => void;
  addCustomsDocumentsToJob: (
    jobId: string,
    customsDocuments: Array<Pick<JobCustomsDocumentEntry, 'documentNumber' | 'documentName' | 'issuedAt'>>,
  ) => void;
  decideAdditionalCost: (jobId: string, hasAdditionalCost: boolean) => void;
  cancelAdditionalCostEntry: (jobId: string) => void;
  saveAdditionalCost: (jobId: string, entries: Array<{ amount: number; description: string }>) => void;
  createInvoiceForJob: (jobId: string, draft?: InvoiceDraftInput) => void;
  createManualInvoice: (draft: InvoiceDraftInput) => void;
  updateInvoiceDetails: (invoiceId: string, draft: InvoiceDraftInput) => void;
  sendInvoiceToCustomer: (invoiceId: string, sentDate?: string, dueDate?: string) => void;
  createPnlReport: () => void;
  addVendor: (vendor: Omit<Vendor, 'id'>) => void;
  updateVendorInfo: (vendorId: string, updates: Partial<Pick<Vendor, 'name' | 'picName' | 'country' | 'email' | 'phone' | 'type' | 'contact'>>) => void;
  deleteVendor: (vendorId: string) => void;
  addVendorBill: (bill: Omit<VendorBill, 'id' | 'reconciled'>) => void;
  reconcileVendorBill: (billId: string) => void;
  addFieldTask: (task: Omit<FieldTask, 'id' | 'completed'>) => void;
  completeFieldTask: (taskId: string) => void;
  addProcurementRequest: (description: string, amount: number) => void;
  addPettyCashEntry: (expenseDate: string, items: PettyCashLineItem[], entryType?: PettyCashEntryType) => void;
  addDebitNote: (
    jobId: string,
    amount: number,
    reason: string,
    details?: {
      debitNoteNo?: string;
      attn?: string;
      awbNo?: string;
      pengajuanNo?: string;
      shipmentHeader?: string;
      stampFee?: number;
      bankAccountKey?: BankAccountKey;
      items?: DebitNoteLineItem[];
    },
  ) => void;
  addContainerDeposit: (data: Omit<ContainerDeposit, 'id' | 'createdAt'>) => void;
  updateContainerDeposit: (
    depositId: string,
    updates: Partial<Pick<ContainerDeposit, 'jobNo' | 'customerName' | 'containerSize' | 'shippingLine' | 'eta' | 'ajuNumber' | 'containerOrBlNo' | 'amount' | 'status' | 'remarks' | 'notes'>>,
  ) => void;
}

const initialQuotationDemo: Quotation[] = [{
  id: 'quo-demo-sumber-alfaria-2026',
  quotationNo: 'QUO-HPL-2026-0001',
  rfqNo: 'RFQ-SUMBER-ALFARIA-2026-001',
  incoterm: 'CIF',
  customerId: 'c-1',
  customerName: 'PT Sumber Alfaria Tbk',
  origin: 'Indonesia',
  destination: 'China',
  serviceType: 'Air Freight',
  cargoDescription: 'General Cargo - 6 KG',
  totalSellingEst: 15600000,
  totalCostEst: 12480000,
  estimatedMargin: 3120000,
  status: 'Waiting Confirmation',
  validUntil: '2027-01-31',
  issuedAt: '2026-12-21',
  paymentTerms: '30 Days',
  notes: 'Air freight quotation for 6 KG general cargo.',
  salesPic: 'Yunita',
  subtotal: 15600000,
  taxAmount: 0,
  rateSections: createDefaultQuotationRateSections(),
  customerType: 'regular',
  workflowStage: 'customer_review',
  revisionNumber: 0,
}];

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const IDLE_TIMEOUT_MS = 4 * 60 * 60 * 1000;
const ACTIVITY_UPDATE_THROTTLE_MS = 30_000;
const ACTIVITY_STORAGE_PREFIX = 'hopelmar.last-activity.';

const getActivityStorageKey = (userId: string) => `${ACTIVITY_STORAGE_PREFIX}${userId}`;

const readLastActivityAt = (userId: string): number | null => {
  try {
    const raw = window.localStorage.getItem(getActivityStorageKey(userId));
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
};

const writeLastActivityAt = (userId: string, timestamp = Date.now()) => {
  try {
    window.localStorage.setItem(getActivityStorageKey(userId), String(timestamp));
  } catch (error) {
    console.error('Failed to update last activity timestamp.', error);
  }
};

const clearLastActivityAt = (userId?: string | null) => {
  try {
    if (userId) {
      window.localStorage.removeItem(getActivityStorageKey(userId));
      return;
    }
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith(ACTIVITY_STORAGE_PREFIX))
      .forEach((key) => window.localStorage.removeItem(key));
  } catch (error) {
    console.error('Failed to clear last activity timestamp.', error);
  }
};

const clearQuotationDrafts = () => {
  try {
    Object.keys(window.sessionStorage)
      .filter((key) => key.startsWith('hopelmar.quotation-draft.'))
      .forEach((key) => window.sessionStorage.removeItem(key));
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith('hopelmar.form-draft.v1.') && key.endsWith('.quotation-form'))
      .forEach((key) => window.localStorage.removeItem(key));
  } catch (error) {
    console.error('Failed to clear quotation drafts.', error);
  }
};

function usePersistentState<T>(key: string, initialValue: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = window.localStorage.getItem(`hopelmar.${key}`);
      if (!saved) return initialValue;
      const parsed = JSON.parse(saved) as T;
      if (key === 'quotations' && Array.isArray(parsed) && parsed.length === 0) return initialValue;
      return parsed;
    } catch (error) {
      console.error(`Failed to load local workflow data "${key}".`, error);
      return initialValue;
    }
  });
  const latestValueRef = useRef(value);
  latestValueRef.current = value;

  useEffect(() => {
    const persist = () => {
      try {
        window.localStorage.setItem(`hopelmar.${key}`, JSON.stringify(latestValueRef.current));
      } catch (error) {
        console.error(`Failed to save local workflow data "${key}".`, error);
      }
    };
    const timer = window.setTimeout(persist, 300);
    window.addEventListener('pagehide', persist);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', persist);
      persist();
    };
  }, [key, value]);

  return [value, setValue];
}

const normalizeUserRole = (value: unknown): UserRole | null => {
  const normalizedValue = typeof value === 'string' ? value.trim().toLowerCase() : value;
  switch (normalizedValue) {
    case 'sales':
    case 'sales_marketing':
      return 'sales_marketing';
    case 'sales_support':
      return 'sales_support';
    case 'customer_service':
    case 'exim':
    case 'exim1':
    case 'exim2':
    case 'exim 1':
    case 'exim 2':
    case 'exim_1':
    case 'exim_2':
    case 'exim-1':
    case 'exim-2':
      return 'exim';
    case 'finance':
    case 'admin_invoice':
      return 'admin_invoice';
    case 'accounting':
      return 'accounting';
    case 'bod':
    case 'board_of_directors':
    case 'board of directors':
      return 'bod';
    case 'super_admin':
      return 'super_admin';
    case 'manager':
      return 'sales_marketing';
    default:
      return null;
  }
};

const toJob = (job: AssignedJob): Job => {
  const [etd = 'TBD', eta = 'TBD'] = (job.etdEta || '').split('/').map((date) => date.trim());
  const statusByCurrentStatus: Record<AssignedJob['currentStatus'], JobStatus> = {
    'Customs Process': 'customs_clearance',
    Documentation: 'booking_confirmed',
    Exim: 'in_transit',
    Quotation: 'draft',
    Completed: 'delivered',
  };

  return {
    ...job,
    jobNo: job.jobNumber,
    customerName: job.customer,
    serviceType: job.mode,
    origin: job.pol || 'Belum diisi',
    destination: job.pod || 'Belum diisi',
    vesselOrFlight: '',
    containerNo: '',
    assignedSupport: job.assignedPic || 'Belum ditentukan',
    etd,
    eta,
    status: statusByCurrentStatus[job.currentStatus],
    sellingPrice: 0,
    costingTotal: 0,
    margin: 0,
    quotationId: null,
    workflowStage: 'legacy',
    additionalCostReviewCompleted: false,
    incoterm: '',
    documentsComplete: false,
    additionalCost: 0,
  };
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [workflowLoading, setWorkflowLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [customers, setCustomers] = usePersistentState<CustomerAccount[]>('customers', initialCustomerAccounts);
  const [jobs, setJobs] = usePersistentState<Job[]>('jobs', initialAssignedJobs.map(toJob));
  const [documents, setDocuments] = usePersistentState<JobDocument[]>('documents', []);
  const [invoices, setInvoices] = usePersistentState<Invoice[]>('invoices', []);
  const [quotations, setQuotations] = usePersistentState<Quotation[]>('quotations', initialQuotationDemo);
  const [pnlReports, setPnlReports] = usePersistentState<PnlReport[]>('pnl-reports', []);
  const [vendors, setVendors] = usePersistentState<Vendor[]>('vendors', []);
  const [vendorBills, setVendorBills] = usePersistentState<VendorBill[]>('vendor-bills', []);
  const [fieldTasks, setFieldTasks] = usePersistentState<FieldTask[]>('field-tasks', []);
  const [procurementRequests, setProcurementRequests] = usePersistentState<ProcurementRequest[]>('procurement-requests', []);
  const [pettyCashEntries, setPettyCashEntries] = usePersistentState<PettyCashEntry[]>('petty-cash', []);
  const [debitNotes, setDebitNotes] = usePersistentState<DebitNote[]>('debit-notes', []);
  const [containerDeposits, setContainerDeposits] = usePersistentState<ContainerDeposit[]>('container-deposits', []);
  const [activityLogs, setActivityLogs] = usePersistentState<JobActivityLog[]>('activity-logs', []);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const resolvedUserId = useRef<string | null>(null);
  const workflowReady = useRef(false);
  const workflowSnapshot = useRef(new Map<string, string>());
  const additionalCostDecisionLocks = useRef(new Set<string>());
  const localWorkflowState = useRef({
    customers,
    quotations,
    jobs,
    invoices,
    documents,
    pnlReports,
    vendors,
    vendorBills,
    fieldTasks,
    procurementRequests,
    pettyCashEntries,
    debitNotes,
    containerDeposits,
  });
  localWorkflowState.current = {
    customers,
    quotations,
    jobs,
    invoices,
    documents,
    pnlReports,
    vendors,
    vendorBills,
    fieldTasks,
    procurementRequests,
    pettyCashEntries,
    debitNotes,
    containerDeposits,
  };

  useEffect(() => {
    let active = true;
    let profileRequest = 0;

    const syncSession = async (session: Awaited<ReturnType<typeof supabase.auth.getSession>>['data']['session']) => {
      const requestId = ++profileRequest;
      setAuthError(null);

      if (!session?.user) {
        resolvedUserId.current = null;
        setUser(null);
        setLoading(false);
        return;
      }

      const isCurrentUser = resolvedUserId.current === session.user.id;
      if (!isCurrentUser) setLoading(true);
      try {
        // Load the profile role and display name from the profiles table.
        const { data, error } = await supabase
          .from('profiles')
          .select('id, role, full_name')
          .eq('id', session.user.id)
          .maybeSingle();

        if (error) throw error;
        if (!data) throw new Error('Profil pengguna tidak ditemukan.');
        if (!active || requestId !== profileRequest) return;

        const role = normalizeUserRole(data.role);
        if (!role) {
          throw new Error(`Role profil "${data.role}" tidak dikenal. Periksa role pada tabel profiles.`);
        }
        const roleTitles: Record<UserRole, string> = {
          sales_marketing: 'Sales & Marketing',
          sales_support: 'Sales Support',
          exim: 'Exim',
          admin_invoice: 'Admin Invoice + Pengadaan',
          accounting: 'Accounting',
          bod: 'BOD',
          super_admin: 'Super Admin',
        };

        const fullName = data.full_name || session.user.email?.split('@')[0] || 'User';

        resolvedUserId.current = data.id;
        setUser({
          id: data.id,
          email: session.user.email || '',
          fullName,
          role,
          avatarChar: fullName.trim().charAt(0).toUpperCase() || 'U',
          title: roleTitles[role] || role,
        });
      } catch (error) {
        if (!active || requestId !== profileRequest) return;
        if (!isCurrentUser) {
          resolvedUserId.current = null;
          setUser(null);
        }
        setAuthError(error instanceof Error ? error.message : 'Gagal memuat profil pengguna.');
      } finally {
        if (active && requestId === profileRequest) setLoading(false);
      }
    };

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      queueMicrotask(() => {
        if (!active) return;
        if (
          (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN')
          && session?.user.id === resolvedUserId.current
        ) return;
        void syncSession(session);
      });
    });

    const getSession = async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (active) await syncSession(data.session);
      } catch (error) {
        if (!active) return;
        setAuthError(error instanceof Error ? error.message : 'Gagal memeriksa sesi pengguna.');
        setLoading(false);
      }
    };

    void getSession();

    return () => {
      active = false;
      profileRequest += 1;
      authListener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const currentUserId = user?.id;
    if (!currentUserId) return;

    let active = true;
    let timeoutId: number | null = null;
    let lastRecordedAt = readLastActivityAt(currentUserId) ?? Date.now();
    if (readLastActivityAt(currentUserId) === null) {
      writeLastActivityAt(currentUserId, lastRecordedAt);
    }

    const expireSession = async () => {
      if (!active) return;
      active = false;
      clearLastActivityAt(currentUserId);
      resolvedUserId.current = null;
      setUser(null);
      setAuthError('Sesi berakhir karena tidak ada aktivitas selama 4 jam. Silakan login kembali.');
      try {
        const { error } = await supabase.auth.signOut();
        if (error) {
          await supabase.auth.signOut({ scope: 'local' });
        }
      } catch {
        try {
          await supabase.auth.signOut({ scope: 'local' });
        } catch {
          // Local state is already cleared; user is returned to login.
        }
      }
    };

    const scheduleExpirationCheck = () => {
      if (!active) return;
      if (timeoutId !== null) window.clearTimeout(timeoutId);

      const storedAt = readLastActivityAt(currentUserId);
      const effectiveLastActivity = storedAt ? Math.max(lastRecordedAt, storedAt) : lastRecordedAt;
      lastRecordedAt = effectiveLastActivity;

      const remaining = IDLE_TIMEOUT_MS - (Date.now() - effectiveLastActivity);
      if (remaining <= 0) {
        void expireSession();
        return;
      }
      timeoutId = window.setTimeout(() => {
        void checkIdleExpiration();
      }, Math.min(remaining, 60_000));
    };

    const checkIdleExpiration = () => {
      if (!active) return;
      const storedAt = readLastActivityAt(currentUserId);
      const effectiveLastActivity = storedAt ? Math.max(lastRecordedAt, storedAt) : lastRecordedAt;
      lastRecordedAt = effectiveLastActivity;
      if (Date.now() - effectiveLastActivity >= IDLE_TIMEOUT_MS) {
        void expireSession();
        return;
      }
      scheduleExpirationCheck();
    };

    const recordActivity = () => {
      if (!active) return;
      const now = Date.now();
      const storedAt = readLastActivityAt(currentUserId);
      if (storedAt && now - storedAt >= IDLE_TIMEOUT_MS) {
        void expireSession();
        return;
      }
      if (now - lastRecordedAt < ACTIVITY_UPDATE_THROTTLE_MS) return;
      lastRecordedAt = now;
      writeLastActivityAt(currentUserId, now);
      scheduleExpirationCheck();
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible' || !document.hidden) {
        checkIdleExpiration();
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== getActivityStorageKey(currentUserId)) return;
      if (event.newValue === null) {
        checkIdleExpiration();
        return;
      }
      const parsed = Number(event.newValue);
      if (Number.isFinite(parsed) && parsed > lastRecordedAt) {
        lastRecordedAt = parsed;
        scheduleExpirationCheck();
      }
    };

    checkIdleExpiration();

    const activityEvents: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'scroll',
      'touchstart',
      'mousemove',
    ];
    activityEvents.forEach((eventName) => {
      window.addEventListener(eventName, recordActivity, { passive: true });
    });
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('storage', handleStorage);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    const intervalId = window.setInterval(checkIdleExpiration, 60_000);

    return () => {
      active = false;
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      window.clearInterval(intervalId);
      activityEvents.forEach((eventName) => {
        window.removeEventListener(eventName, recordActivity);
      });
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || !isSupabaseConfigured) {
      workflowReady.current = false;
      workflowSnapshot.current.clear();
      setWorkflowLoading(false);
      return;
    }

    let active = true;
    workflowReady.current = false;
    setWorkflowLoading(true);
    setAuthError(null);
    const userId = user.id;
    const userRole = user.role;
    const recordKey = (type: string, id: string) => `${type}:${id}`;
    const canWrite = (type: string) => {
      if (type === 'customer') return userRole === 'sales_marketing' || userRole === 'sales_support';
      if (type === 'quotation') return userRole === 'sales_marketing' || userRole === 'sales_support';
      if (type === 'invoice') return userRole === 'admin_invoice' || userRole === 'accounting';
      if (type === 'job_document') return userRole === 'exim' || userRole === 'sales_support';
      if (type === 'pnl_report') return userRole === 'accounting';
      if (type === 'vendor' || type === 'vendor_bill') return userRole === 'sales_support';
      if (type === 'field_task') return userRole === 'exim';
      if (type === 'procurement_request' || type === 'petty_cash' || type === 'debit_note' || type === 'container_deposit') {
        return userRole === 'admin_invoice';
      }
      return type === 'job' && userRole !== 'bod' && userRole !== 'super_admin';
    };

    const syncWorkflow = async () => {
      try {
        const { data: currentRecords, error: loadError } = await supabase
          .from('workflow_records')
          .select('record_type, record_id');
        if (loadError) throw loadError;

        const remoteKeys = new Set((currentRecords || []).map((record) => recordKey(record.record_type, record.record_id)));
        const local = localWorkflowState.current;
        const seedRows = [
          ...local.customers.filter((item) => canWrite('customer') && !remoteKeys.has(recordKey('customer', item.id)))
            .map((item) => ({ record_type: 'customer', record_id: item.id, payload: item })),
          ...local.quotations.filter((item) => canWrite('quotation') && !remoteKeys.has(recordKey('quotation', item.id)))
            .map((item) => ({ record_type: 'quotation', record_id: item.id, payload: item })),
          ...local.jobs.filter((item) => canWrite('job') && !remoteKeys.has(recordKey('job', item.id)))
            .map((item) => ({ record_type: 'job', record_id: item.id, payload: item })),
          ...local.invoices.filter((item) => canWrite('invoice') && !remoteKeys.has(recordKey('invoice', item.id)))
            .map((item) => ({ record_type: 'invoice', record_id: item.id, payload: item })),
          ...local.documents.filter((item) => canWrite('job_document') && !remoteKeys.has(recordKey('job_document', item.id)))
            .map((item) => ({ record_type: 'job_document', record_id: item.id, payload: item })),
          ...local.pnlReports.filter((item) => canWrite('pnl_report') && !remoteKeys.has(recordKey('pnl_report', item.id)))
            .map((item) => ({ record_type: 'pnl_report', record_id: item.id, payload: item })),
          ...local.vendors.filter((item) => canWrite('vendor') && !remoteKeys.has(recordKey('vendor', item.id)))
            .map((item) => ({ record_type: 'vendor', record_id: item.id, payload: item })),
          ...local.vendorBills.filter((item) => canWrite('vendor_bill') && !remoteKeys.has(recordKey('vendor_bill', item.id)))
            .map((item) => ({ record_type: 'vendor_bill', record_id: item.id, payload: item })),
          ...local.fieldTasks.filter((item) => canWrite('field_task') && !remoteKeys.has(recordKey('field_task', item.id)))
            .map((item) => ({ record_type: 'field_task', record_id: item.id, payload: item })),
          ...local.procurementRequests.filter((item) => canWrite('procurement_request') && !remoteKeys.has(recordKey('procurement_request', item.id)))
            .map((item) => ({ record_type: 'procurement_request', record_id: item.id, payload: item })),
          ...local.pettyCashEntries.filter((item) => canWrite('petty_cash') && !remoteKeys.has(recordKey('petty_cash', item.id)))
            .map((item) => ({ record_type: 'petty_cash', record_id: item.id, payload: item })),
          ...local.debitNotes.filter((item) => canWrite('debit_note') && !remoteKeys.has(recordKey('debit_note', item.id)))
            .map((item) => ({ record_type: 'debit_note', record_id: item.id, payload: item })),
          ...local.containerDeposits.filter((item) => canWrite('container_deposit') && !remoteKeys.has(recordKey('container_deposit', item.id)))
            .map((item) => ({ record_type: 'container_deposit', record_id: item.id, payload: item })),
        ];

        if (seedRows.length) {
          const { error: seedError } = await supabase.from('workflow_records').upsert(
            seedRows.map((record) => ({
              ...record,
              updated_by: userId,
              should_notify: true,
            })),
            { onConflict: 'record_type,record_id', ignoreDuplicates: true },
          );
          if (seedError) throw seedError;
        }

        const { data, error } = await supabase
          .from('workflow_records')
          .select('record_type, record_id, payload');
        if (error) throw error;
        if (!active) return;

        const cloudCustomers = (data || [])
          .filter((record) => record.record_type === 'customer')
          .map((record) => record.payload as CustomerAccount);
        const cloudQuotations = (data || [])
          .filter((record) => record.record_type === 'quotation')
          .map((record) => record.payload as Quotation);
        const cloudJobs = (data || [])
          .filter((record) => record.record_type === 'job')
          .map((record) => record.payload as Job);
        const cloudInvoices = (data || [])
          .filter((record) => record.record_type === 'invoice')
          .map((record) => record.payload as Invoice);
        const cloudDocuments = (data || [])
          .filter((record) => record.record_type === 'job_document')
          .map((record) => record.payload as JobDocument);
        const cloudPnlReports = (data || [])
          .filter((record) => record.record_type === 'pnl_report')
          .map((record) => record.payload as PnlReport);
        const cloudVendors = (data || [])
          .filter((record) => record.record_type === 'vendor')
          .map((record) => record.payload as Vendor);
        const cloudVendorBills = (data || [])
          .filter((record) => record.record_type === 'vendor_bill')
          .map((record) => record.payload as VendorBill);
        const cloudFieldTasks = (data || [])
          .filter((record) => record.record_type === 'field_task')
          .map((record) => record.payload as FieldTask);
        const cloudProcurementRequests = (data || [])
          .filter((record) => record.record_type === 'procurement_request')
          .map((record) => record.payload as ProcurementRequest);
        const cloudPettyCashEntries = (data || [])
          .filter((record) => record.record_type === 'petty_cash')
          .map((record) => record.payload as PettyCashEntry);
        const cloudDebitNotes = (data || [])
          .filter((record) => record.record_type === 'debit_note')
          .map((record) => record.payload as DebitNote);
        const cloudContainerDeposits = (data || [])
          .filter((record) => record.record_type === 'container_deposit')
          .map((record) => record.payload as ContainerDeposit);

        const mergeById = <T extends { id: string }>(localItems: T[], cloudItems: T[]) => {
          const merged = new Map(localItems.map((item) => [item.id, item]));
          cloudItems.forEach((item) => merged.set(item.id, item));
          return [...merged.values()];
        };
        const mergedCustomers = mergeById(local.customers, cloudCustomers);
        const mergedQuotations = mergeById(local.quotations, cloudQuotations);
        const mergedJobs = mergeById(local.jobs, cloudJobs);
        const mergedInvoices = mergeById(local.invoices, cloudInvoices);
        const mergedDocuments = mergeById(local.documents, cloudDocuments);
        const mergedPnlReports = mergeById(local.pnlReports, cloudPnlReports);
        const mergedVendors = mergeById(local.vendors, cloudVendors);
        const mergedVendorBills = mergeById(local.vendorBills, cloudVendorBills);
        const mergedFieldTasks = mergeById(local.fieldTasks, cloudFieldTasks);
        const mergedProcurementRequests = mergeById(local.procurementRequests, cloudProcurementRequests);
        const mergedPettyCashEntries = mergeById(local.pettyCashEntries, cloudPettyCashEntries);
        const mergedDebitNotes = mergeById(local.debitNotes, cloudDebitNotes);
        const mergedContainerDeposits = mergeById(local.containerDeposits, cloudContainerDeposits);

        workflowSnapshot.current.clear();
        mergedCustomers.forEach((item) => workflowSnapshot.current.set(recordKey('customer', item.id), JSON.stringify(item)));
        mergedQuotations.forEach((item) => workflowSnapshot.current.set(recordKey('quotation', item.id), JSON.stringify(item)));
        mergedJobs.forEach((item) => workflowSnapshot.current.set(recordKey('job', item.id), JSON.stringify(item)));
        mergedInvoices.forEach((item) => workflowSnapshot.current.set(recordKey('invoice', item.id), JSON.stringify(item)));
        mergedDocuments.forEach((item) => workflowSnapshot.current.set(recordKey('job_document', item.id), JSON.stringify(item)));
        mergedPnlReports.forEach((item) => workflowSnapshot.current.set(recordKey('pnl_report', item.id), JSON.stringify(item)));
        mergedVendors.forEach((item) => workflowSnapshot.current.set(recordKey('vendor', item.id), JSON.stringify(item)));
        mergedVendorBills.forEach((item) => workflowSnapshot.current.set(recordKey('vendor_bill', item.id), JSON.stringify(item)));
        mergedFieldTasks.forEach((item) => workflowSnapshot.current.set(recordKey('field_task', item.id), JSON.stringify(item)));
        mergedProcurementRequests.forEach((item) => workflowSnapshot.current.set(recordKey('procurement_request', item.id), JSON.stringify(item)));
        mergedPettyCashEntries.forEach((item) => workflowSnapshot.current.set(recordKey('petty_cash', item.id), JSON.stringify(item)));
        mergedDebitNotes.forEach((item) => workflowSnapshot.current.set(recordKey('debit_note', item.id), JSON.stringify(item)));
        mergedContainerDeposits.forEach((item) => workflowSnapshot.current.set(recordKey('container_deposit', item.id), JSON.stringify(item)));
        setCustomers(mergedCustomers);
        setQuotations(mergedQuotations);
        setJobs(mergedJobs);
        setInvoices(mergedInvoices);
        setDocuments(mergedDocuments);
        setPnlReports(mergedPnlReports);
        setVendors(mergedVendors);
        setVendorBills(mergedVendorBills);
        setFieldTasks(mergedFieldTasks);
        setProcurementRequests(mergedProcurementRequests);
        setPettyCashEntries(mergedPettyCashEntries);
        setDebitNotes(mergedDebitNotes);
        setContainerDeposits(mergedContainerDeposits);
        workflowReady.current = true;
        setAuthError(null);
        setWorkflowLoading(false);

        const channel = supabase.channel(`workflow-records-${userId}`)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'workflow_records' }, (change) => {
            if (change.eventType === 'DELETE') return;
            const record = change.new as { record_type?: string; record_id?: string; payload?: unknown };
            if (
              typeof record.record_type !== 'string'
              || typeof record.record_id !== 'string'
              || !record.payload
              || typeof record.payload !== 'object'
            ) return;
            const payload = record.payload as { id?: string };
            if (payload.id !== record.record_id) return;

            workflowSnapshot.current.set(recordKey(record.record_type, record.record_id), JSON.stringify(payload));
            if (record.record_type === 'customer') {
              setCustomers((items) => mergeById(items, [payload as CustomerAccount]));
            } else if (record.record_type === 'quotation') {
              setQuotations((items) => mergeById(items, [payload as Quotation]));
            } else if (record.record_type === 'job') {
              setJobs((items) => mergeById(items, [payload as Job]));
            } else if (record.record_type === 'invoice') {
              setInvoices((items) => mergeById(items, [payload as Invoice]));
            } else if (record.record_type === 'job_document') {
              setDocuments((items) => mergeById(items, [payload as JobDocument]));
            } else if (record.record_type === 'pnl_report') {
              setPnlReports((items) => mergeById(items, [payload as PnlReport]));
            } else if (record.record_type === 'vendor') {
              setVendors((items) => mergeById(items, [payload as Vendor]));
            } else if (record.record_type === 'vendor_bill') {
              setVendorBills((items) => mergeById(items, [payload as VendorBill]));
            } else if (record.record_type === 'field_task') {
              setFieldTasks((items) => mergeById(items, [payload as FieldTask]));
            } else if (record.record_type === 'procurement_request') {
              setProcurementRequests((items) => mergeById(items, [payload as ProcurementRequest]));
            } else if (record.record_type === 'petty_cash') {
              setPettyCashEntries((items) => mergeById(items, [payload as PettyCashEntry]));
            } else if (record.record_type === 'debit_note') {
              setDebitNotes((items) => mergeById(items, [payload as DebitNote]));
            } else if (record.record_type === 'container_deposit') {
              setContainerDeposits((items) => mergeById(items, [payload as ContainerDeposit]));
            }
          })
          .subscribe((status) => {
            if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
              console.error('Shared workflow updates could not be received.', status);
              if (active) setAuthError('Pembaruan workflow langsung terputus. Muat ulang aplikasi untuk menyinkronkan ulang.');
            }
          });

        const channelCleanup = () => { void supabase.removeChannel(channel); };
        cleanupRealtime = channelCleanup;
      } catch (error) {
        console.error('Failed to sync shared workflow data.', error);
        if (active) {
          const detail = error instanceof Error
            ? error.message
            : typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
              ? error.message
              : String(error);
          setAuthError(`Data workflow bersama gagal dimuat: ${detail}`);
          setWorkflowLoading(false);
        }
      }
    };

    let cleanupRealtime = () => {};
    void syncWorkflow();
    return () => {
      active = false;
      cleanupRealtime();
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id || !isSupabaseConfigured || !workflowReady.current) return;
    const records = [
      ...customers.map((item) => ({ type: 'customer', id: item.id, payload: item })),
      ...quotations.map((item) => ({ type: 'quotation', id: item.id, payload: item })),
      ...jobs.map((item) => ({ type: 'job', id: item.id, payload: item })),
      ...invoices.map((item) => ({ type: 'invoice', id: item.id, payload: item })),
      ...documents.map((item) => ({ type: 'job_document', id: item.id, payload: item })),
      ...pnlReports.map((item) => ({ type: 'pnl_report', id: item.id, payload: item })),
      ...vendors.map((item) => ({ type: 'vendor', id: item.id, payload: item })),
      ...vendorBills.map((item) => ({ type: 'vendor_bill', id: item.id, payload: item })),
      ...fieldTasks.map((item) => ({ type: 'field_task', id: item.id, payload: item })),
      ...procurementRequests.map((item) => ({ type: 'procurement_request', id: item.id, payload: item })),
      ...pettyCashEntries.map((item) => ({ type: 'petty_cash', id: item.id, payload: item })),
      ...debitNotes.map((item) => ({ type: 'debit_note', id: item.id, payload: item })),
      ...containerDeposits.map((item) => ({ type: 'container_deposit', id: item.id, payload: item })),
    ];
    const changed = records.filter((record) => (
      workflowSnapshot.current.get(`${record.type}:${record.id}`) !== JSON.stringify(record.payload)
    ));
    if (!changed.length) return;

    changed.forEach((record) => {
      workflowSnapshot.current.set(`${record.type}:${record.id}`, JSON.stringify(record.payload));
    });
    const syncRecords = async () => {
      for (const type of [
        'customer',
        'quotation',
        'job',
        'invoice',
        'job_document',
        'pnl_report',
        'vendor',
        'vendor_bill',
        'field_task',
        'procurement_request',
        'petty_cash',
        'debit_note',
        'container_deposit',
      ]) {
        const batch = changed.filter((record) => record.type === type);
        if (!batch.length) continue;
        const { error } = await supabase.from('workflow_records').upsert(
          batch.map((record) => ({
            record_type: record.type,
            record_id: record.id,
            payload: record.payload,
            updated_by: user.id,
            should_notify: true,
          })),
          { onConflict: 'record_type,record_id' },
        );
        if (error) {
          console.error(`Failed to sync ${type} workflow records.`, error);
          changed.forEach((record) => {
            const key = `${record.type}:${record.id}`;
            if (workflowSnapshot.current.get(key) === JSON.stringify(record.payload)) {
              workflowSnapshot.current.delete(key);
            }
          });
          setAuthError(`Perubahan ${type} gagal disimpan ke server. Periksa koneksi dan izin akun.`);
          return;
        }
      }
    };
    void syncRecords();
  }, [
    customers,
    debitNotes,
    documents,
    fieldTasks,
    invoices,
    jobs,
    pettyCashEntries,
    pnlReports,
    procurementRequests,
    quotations,
    user?.id,
    vendorBills,
    vendors,
    containerDeposits,
  ]);

  const login = async (username: string, password: string) => {
    setAuthError(null);
    if (!isSupabaseConfigured) {
      const err = new Error('Supabase belum dikonfigurasi. Atur VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY.');
      setAuthError(err.message);
      throw err;
    }

    try {
      const { data, error } = await supabase.functions.invoke('login-with-username', {
        body: { username: username.trim(), password },
      });
      if (error) throw new Error('Tidak dapat menghubungi layanan login username. Pastikan Edge Function sudah di-deploy dan konfigurasi Supabase benar.');
      if (data?.error) throw new Error(data.error);
      if (!data?.access_token || !data?.refresh_token) {
        throw new Error('Username atau password salah. Silakan coba lagi.');
      }

      try {
        const lastTabKeys = Object.keys(window.localStorage).filter((key) =>
          key.startsWith('hopelmar.last-tab.')
        );
        lastTabKeys.forEach((key) => window.localStorage.removeItem(key));
      } catch (error) {
        console.error('Failed to reset the workspace tab after login.', error);
      }

      clearLastActivityAt();
      clearQuotationDrafts();

      const { data: sessionData, error: sessionError } = await supabase.auth.setSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
      });
      if (sessionError) throw sessionError;
      if (sessionData.user?.id) {
        writeLastActivityAt(sessionData.user.id, Date.now());
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Login gagal. Silakan coba lagi.';
      setAuthError(message);
      throw error;
    }
  };

  const logout = async () => {
    setAuthError(null);
    clearLastActivityAt(user?.id);
    clearQuotationDrafts();
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        await supabase.auth.signOut({ scope: 'local' });
        setAuthError(error.message);
      }
    } catch (error) {
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        // Ignore fallback error; local user state will still be cleared.
      }
      setAuthError(error instanceof Error ? error.message : 'Logout gagal. Silakan coba lagi.');
    } finally {
      resolvedUserId.current = null;
      setUser(null);
    }
  };

  const logActivity = (jobId: string, jobNo: string, action: string) => {
    setActivityLogs((prev) => [{
      id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      jobId,
      jobNo,
      actorName: user?.fullName || user?.email || 'Staff',
      actorRole: user?.role || 'staff',
      action,
      createdAt: new Date().toLocaleString('id-ID'),
    }, ...prev].slice(0, 200));
  };

  const addCustomer = (data: Omit<CustomerAccount, 'id' | 'code' | 'totalJobs' | 'activeJobs' | 'closedJobs'>) => {
    const nextSeq = String(customers.length + 1).padStart(4, '0');
    const newCust: CustomerAccount = {
      ...data,
      id: `c-${Date.now()}`,
      code: `CUS-${nextSeq}`,
      createdAt: data.createdAt || new Date().toISOString().slice(0, 10),
      totalJobs: 0,
      activeJobs: 0,
      closedJobs: 0,
    };
    setCustomers(prev => [newCust, ...prev]);
    return newCust.id;
  };

  const updateCustomerInfo = (
    customerId: string,
    updates: Partial<Pick<CustomerAccount, 'companyName' | 'contactPerson' | 'email' | 'phone' | 'address' | 'creditTerms'>>,
  ) => {
    if (!customers.some((c) => c.id === customerId)) {
      throw new Error('Customer tidak ditemukan.');
    }
    if (updates.companyName !== undefined && !updates.companyName.trim()) {
      throw new Error('Nama perusahaan wajib diisi.');
    }
    setCustomers((prev) => prev.map((c) => (c.id === customerId ? { ...c, ...updates } : c)));
  };

  const updateJobShipmentInfo = (
    jobId: string,
    info: Partial<Pick<Job, 'carrierName' | 'vesselOrFlight' | 'containerNo' | 'blNumber' | 'pibAjuNo' | 'etd' | 'eta' | 'origin' | 'destination' | 'status' | 'trackingUrl' | 'shipmentNote'>>,
  ) => {
    const targetJob = jobs.find((item) => item.id === jobId);
    if (!targetJob) {
      throw new Error('Job Order tidak ditemukan.');
    }
    setJobs((prev) => prev.map((item) => (
      item.id === jobId
        ? {
            ...item,
            ...info,
            etdEta: info.etd || info.eta
              ? `${info.etd ?? item.etd} / ${info.eta ?? item.eta}`
              : item.etdEta,
          }
        : item
    )));
    logActivity(jobId, targetJob.jobNo, `Memperbarui info shipment${info.carrierName ? ` (${info.carrierName})` : ''}`);
  };

  const addJob = (data: Omit<AssignedJob, 'id'>) => {
    const newJob = toJob({
      ...data,
      id: `j-${Date.now()}`,
    });
    setJobs(prev => [newJob, ...prev]);
  };

  const updateJobStatus = (jobId: string, status: JobStatus) => {
    const currentStatusByJobStatus: Record<JobStatus, AssignedJob['currentStatus']> = {
      draft: 'Quotation',
      booking_confirmed: 'Documentation',
      in_transit: 'Exim',
      customs_clearance: 'Customs Process',
      pending_customs: 'Customs Process',
      delivered: 'Completed',
    };
    setJobs((prev) => prev.map((job) => (
      job.id === jobId
        ? { ...job, status, currentStatus: currentStatusByJobStatus[status] }
        : job
    )));
  };

  const addDocument = (data: Omit<JobDocument, 'id' | 'uploadedAt'>) => {
    const newDocument: JobDocument = {
      ...data,
      id: `doc-${Date.now()}`,
      uploadedAt: new Date().toLocaleDateString('id-ID'),
    };
    setDocuments((prev) => [newDocument, ...prev]);
  };

  const updateDocumentStatus: AuthContextType['updateDocumentStatus'] = (documentId, status) => {
    if (!documents.some((document) => document.id === documentId)) {
      throw new Error('Dokumen tidak ditemukan.');
    }
    setDocuments((prev) => prev.map((document) => (
      document.id === documentId ? { ...document, status } : document
    )));
  };

  const addQuotation: AuthContextType['addQuotation'] = (data) => {
    const newQuotation: Quotation = {
      ...data,
      id: `quo-${Date.now()}`,
      estimatedMargin: data.totalSellingEst > 0 ? data.totalSellingEst - data.totalCostEst : 0,
      salesPic: data.salesPic || user?.fullName || 'Sales & Marketing',
      customerType: data.customerType || 'regular',
      workflowStage: data.workflowStage || 'customer_review',
      revisionNumber: data.revisionNumber || 0,
    };
    setQuotations((prev) => [newQuotation, ...prev]);
  };

  const createQuotationRevisionSnapshot = (quotation: Quotation): QuotationRevisionSnapshot => ({
    customerId: quotation.customerId,
    customerName: quotation.customerName,
    customerType: quotation.customerType,
    salesPic: quotation.salesPic,
    rfqNo: quotation.rfqNo,
    incoterm: quotation.incoterm,
    origin: quotation.origin,
    destination: quotation.destination,
    serviceType: quotation.serviceType,
    cargoDescription: quotation.cargoDescription,
    totalSellingEst: quotation.totalSellingEst,
    totalCostEst: quotation.totalCostEst,
    validUntil: quotation.validUntil,
    paymentTerms: quotation.paymentTerms,
    notes: quotation.notes,
    rateSections: quotation.rateSections,
  });

  const createQuotationRevisionHistoryEntry = (
    quotation: Quotation,
    updatedQuotation: Quotation,
    revisionNumber: number,
  ): QuotationRevisionHistoryEntry => {
    const snapshot = createQuotationRevisionSnapshot(quotation);
    return {
      revisionNumber,
      revisedAt: new Date().toISOString(),
      snapshot,
      changes: getQuotationRevisionChanges(snapshot, createQuotationRevisionSnapshot(updatedQuotation)),
    };
  };

  const updateQuotationDetails: AuthContextType['updateQuotationDetails'] = (quotationId, updates, action = 'keep') => {
    const quotation = quotations.find((item) => item.id === quotationId);
    if (!quotation) throw new Error('Quotation tidak ditemukan.');
    if (quotation.workflowStage === 'job_created') {
      throw new Error('Quotation yang Job Order-nya sudah terbit tidak dapat diedit.');
    }

    const nextRevisionNumber = quotation.revisionNumber + 1;
    const historyEntry = createQuotationRevisionHistoryEntry(
      quotation,
      { ...quotation, ...updates },
      nextRevisionNumber,
    );
    setQuotations((prev) => prev.map((item) => item.id === quotationId
      ? {
          ...item,
          ...updates,
          estimatedMargin: updates.totalSellingEst > 0 ? updates.totalSellingEst - updates.totalCostEst : 0,
          subtotal: updates.totalSellingEst,
          taxAmount: 0,
          lineItems: [{
            description: `${updates.serviceType}${updates.cargoDescription ? ` · ${updates.cargoDescription}` : ''}`,
            quantity: 1,
            unitPrice: updates.totalSellingEst,
            taxRate: 0,
          }],
          revisionNumber: nextRevisionNumber,
          revisionHistory: [...(item.revisionHistory || []), historyEntry],
          workflowStage: action === 'draft'
            ? 'draft'
            : action === 'send_to_support' ? 'ready_for_support' : item.workflowStage,
          status: action === 'draft'
            ? 'draft'
            : action === 'send_to_support' ? 'Approved' : item.status,
        }
      : item));
  };

  const sendQuotationToSupport: AuthContextType['sendQuotationToSupport'] = (quotationId) => {
    const quotation = quotations.find((item) => item.id === quotationId);
    if (!quotation) throw new Error('Quotation tidak ditemukan.');
    if (quotation.workflowStage !== 'draft') {
      throw new Error('Hanya quotation berstatus Draft yang dapat dikirim ke Sales Support.');
    }
    setQuotations((prev) => prev.map((item) => item.id === quotationId
      ? { ...item, workflowStage: 'ready_for_support', status: 'Approved' }
      : item));
  };

  const updateQuotationStage = (quotationId: string, workflowStage: QuotationWorkflowStage, status: Quotation['status']) => {
    if (!quotations.some((quotation) => quotation.id === quotationId)) {
      throw new Error('Quotation tidak ditemukan.');
    }
    setQuotations((prev) => prev.map((quotation) => (
      quotation.id === quotationId ? { ...quotation, workflowStage, status } : quotation
    )));
  };

  const recordCustomerApproval = (quotationId: string) => {
    const quotation = quotations.find((item) => item.id === quotationId);
    if (!quotation || quotation.workflowStage !== 'customer_review') {
      throw new Error('Quotation tidak tersedia untuk persetujuan pelanggan.');
    }
    const customer = customers.find((item) => item.id === quotation.customerId);
    const requiresLegalCheck = quotation.customerType === 'incidental' && !customer?.npwpVerified;

    updateQuotationStage(
      quotationId,
      requiresLegalCheck ? 'legality_check' : 'ready_for_support',
      'Approved',
    );
  };

  const requestQuotationRevision = (quotationId: string) => {
    const quotation = quotations.find((item) => item.id === quotationId);
    if (!quotation || quotation.workflowStage !== 'customer_review') {
      throw new Error('Quotation tidak tersedia untuk permintaan revisi.');
    }
    updateQuotationStage(quotationId, 'revision_requested', 'revision_requested');
  };

  const reviseQuotation = (
    quotationId: string,
    revision: Pick<Quotation, 'serviceType' | 'cargoDescription' | 'totalSellingEst' | 'totalCostEst' | 'validUntil' | 'rfqNo' | 'incoterm' | 'rateSections'>,
  ) => {
    const quotation = quotations.find((item) => item.id === quotationId);
    if (!quotation || quotation.workflowStage !== 'revision_requested') {
      throw new Error('Quotation tidak berada dalam tahap revisi.');
    }
    const nextRevisionNumber = quotation.revisionNumber + 1;
    const historyEntry = createQuotationRevisionHistoryEntry(
      quotation,
      { ...quotation, ...revision },
      nextRevisionNumber,
    );
    setQuotations((prev) => prev.map((item) => item.id === quotationId
      ? {
          ...item,
          ...revision,
          estimatedMargin: revision.totalSellingEst > 0 ? revision.totalSellingEst - revision.totalCostEst : 0,
          subtotal: revision.totalSellingEst,
          taxAmount: 0,
          lineItems: [{
            description: `${revision.serviceType}${revision.cargoDescription ? ` · ${revision.cargoDescription}` : ''}`,
            quantity: 1,
            unitPrice: revision.totalSellingEst,
            taxRate: 0,
          }],
          revisionNumber: nextRevisionNumber,
          revisionHistory: [...(item.revisionHistory || []), historyEntry],
          workflowStage: 'customer_review',
          status: 'sent',
        }
      : item));
  };

  const updateCustomerLegalStatus = (customerId: string, verified: boolean) => {
    if (!customers.some((customer) => customer.id === customerId)) {
      throw new Error('Customer tidak ditemukan.');
    }

    setCustomers((prev) => prev.map((customer) => customer.id === customerId
      ? { ...customer, npwpVerified: verified }
      : customer));

    if (verified) {
      const legalCheckQuotes = quotations.filter((quotation) =>
        quotation.customerId === customerId && quotation.workflowStage === 'legality_check',
      );
      setQuotations((prev) => prev.map((quotation) => (
        quotation.customerId === customerId && quotation.workflowStage === 'legality_check'
          ? { ...quotation, workflowStage: 'ready_for_support', status: 'Approved' }
          : quotation
      )));
      if (legalCheckQuotes.length > 0) {
        console.info(`Customer legalitas verified; ${legalCheckQuotes.length} quotation moved to Sales Support.`);
      }
    }
  };

  const createJobFromQuotation: AuthContextType['createJobFromQuotation'] = (quotationId, assignment = {}) => {
    const quotation = quotations.find((item) => item.id === quotationId);
    if (!quotation || quotation.workflowStage !== 'ready_for_support') {
      throw new Error('Quotation belum siap diterima Sales Support.');
    }
    if (!quotation.incoterm?.trim()) {
      throw new Error('Incoterm wajib diisi di quotation sebelum menerbitkan Job Order.');
    }
    const customer = customers.find((item) => item.id === quotation.customerId);
    if (quotation.customerType === 'incidental' && !customer?.npwpVerified) {
      throw new Error('Legalitas customer insidental belum terverifikasi di Master Customer.');
    }

    const currentYear = new Date().getFullYear();
    const jobNumberPrefix = `HPL-${currentYear}-`;
    const nextSequence = jobs.reduce((highest, job) => {
      if (!job.jobNo.startsWith(jobNumberPrefix)) return highest;
      const sequence = Number(job.jobNo.slice(jobNumberPrefix.length));
      return Number.isInteger(sequence) ? Math.max(highest, sequence) : highest;
    }, 0) + 1;
    const jobNumber = assignment.jobNumber?.trim() || `${jobNumberPrefix}${String(nextSequence).padStart(4, '0')}`;
    if (!jobNumber) {
      throw new Error('Nomor Job Order wajib diisi.');
    }
    if (jobs.some((job) => job.jobNo === jobNumber)) {
      throw new Error(`Job Number ${jobNumber} sudah digunakan. Tutup konfirmasi dan coba lagi untuk mendapatkan nomor terbaru.`);
    }
    const normalizedQuotationMeta = `${quotation.quotationNo} ${quotation.serviceType}`.toLowerCase();
    const inferredShipmentType: Job['shipmentType'] = normalizedQuotationMeta.includes('domest')
      ? 'Domestic'
      : normalizedQuotationMeta.includes('impor')
        ? 'Import'
        : 'Export';
    const job = toJob({
      id: `j-${Date.now()}`,
      jobNumber,
      customer: quotation.customerName,
      customerId: quotation.customerId,
      shipmentType: inferredShipmentType,
      mode: quotation.serviceType,
      pol: quotation.origin,
      pod: quotation.destination,
      date: new Date().toLocaleDateString('id-ID'),
      currentStatus: 'Exim',
      quotationStatus: 'Approved',
      assignedPic: 'Sales Support',
    });

    setJobs((prev) => [{
      ...job,
      quotationId: quotation.id,
      workflowStage: 'exim_work',
      assignedExim: assignment.eximPic?.trim() || '',
      shipmentNote: assignment.shipmentNote?.trim() || '',
      incoterm: quotation.incoterm || '',
      sellingPrice: quotation.totalSellingEst,
      costingTotal: quotation.totalCostEst,
      margin: quotation.estimatedMargin,
    }, ...prev]);
    updateQuotationStage(quotationId, 'job_created', 'Approved');
    logActivity(job.id, jobNumber, 'Menerbitkan Job Order dari quotation');
  };

  const createCustomsDocumentEntries = (
    customsDocuments: Array<Pick<JobCustomsDocumentEntry, 'documentNumber' | 'documentName' | 'issuedAt'>>,
  ): JobCustomsDocumentEntry[] => {
    if (!customsDocuments.length) throw new Error('Masukkan setidaknya satu dokumen pabean.');

    const cleanDocuments = customsDocuments.map((document) => ({
      documentNumber: document.documentNumber.trim(),
      documentName: document.documentName.trim(),
      issuedAt: document.issuedAt.trim(),
    }));
    if (cleanDocuments.some((document) => (
      !document.documentNumber
      || !document.documentName
      || !document.issuedAt
      || Number.isNaN(new Date(document.issuedAt).getTime())
    ))) {
      throw new Error('Nomor, nama, dan tanggal terbit wajib diisi untuk setiap dokumen.');
    }

    const recordedAt = new Date().toISOString();
    return cleanDocuments.map((document) => ({
      ...document,
      id: `customs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      recordedAt,
      recordedBy: user?.fullName || user?.email || 'Staff',
    }));
  };

  const completeEximWork = (
    jobId: string,
    customsDocuments: Array<Pick<JobCustomsDocumentEntry, 'documentNumber' | 'documentName' | 'issuedAt'>>,
  ) => {
    const job = jobs.find((item) => item.id === jobId);
    if (!job || job.workflowStage !== 'exim_work' || job.additionalCostReviewCompleted) {
      throw new Error('Job tidak tersedia untuk diselesaikan oleh Exim.');
    }

    const historyEntries = createCustomsDocumentEntries(customsDocuments);
    const customsDocumentHistory = [
      ...getJobCustomsDocumentHistory(job),
      ...historyEntries,
    ];
    setJobs((prev) => prev.map((item) => item.id === jobId
      ? {
          ...item,
          documentsComplete: true,
          customsDocumentHistory,
          workflowStage: 'needs_extra_cost_decision',
          currentStatus: 'Completed',
          status: 'delivered',
        }
      : item));
    logActivity(
      jobId,
      job.jobNo,
      `Menyelesaikan pekerjaan Exim (Job Done · Incoterm ${job.incoterm || '-'} · ${historyEntries.length} dokumen pabean)`,
    );
  };

  const addCustomsDocumentsToJob = (
    jobId: string,
    customsDocuments: Array<Pick<JobCustomsDocumentEntry, 'documentNumber' | 'documentName' | 'issuedAt'>>,
  ) => {
    const job = jobs.find((item) => item.id === jobId);
    if (!job || job.workflowStage !== 'needs_extra_cost_decision' || job.additionalCostReviewCompleted) {
      throw new Error('Dokumen tambahan hanya dapat dicatat saat Job menunggu pemeriksaan biaya.');
    }

    const historyEntries = createCustomsDocumentEntries(customsDocuments);
    setJobs((prev) => prev.map((item) => item.id === jobId
      ? {
          ...item,
          customsDocumentHistory: [
            ...getJobCustomsDocumentHistory(item),
            ...historyEntries,
          ],
        }
      : item));
    logActivity(
      jobId,
      job.jobNo,
      `Menambahkan ${historyEntries.length} dokumen pabean setelah Job Done`,
    );
  };

  const decideAdditionalCost = (jobId: string, hasAdditionalCost: boolean) => {
    const currentStage: JobWorkflowStage = hasAdditionalCost ? 'support_extra_cost' : 'ready_for_invoice';
    const job = jobs.find((item) => item.id === jobId);
    if (!job || job.workflowStage !== 'needs_extra_cost_decision' || job.additionalCostReviewCompleted) {
      throw new Error('Keputusan biaya tambahan untuk Job ini sudah dilakukan atau tidak sedang menunggu pemeriksaan.');
    }
    if (additionalCostDecisionLocks.current.has(jobId)) {
      throw new Error('Keputusan biaya tambahan untuk Job ini sedang diproses.');
    }
    additionalCostDecisionLocks.current.add(jobId);
    setJobs((prev) => prev.map((item) => item.id === jobId
      ? { ...item, workflowStage: currentStage, additionalCostReviewCompleted: !hasAdditionalCost }
      : item));
    logActivity(jobId, job.jobNo, hasAdditionalCost ? 'Menandai ada biaya tambahan' : 'Konfirmasi tidak ada biaya tambahan');
  };

  const cancelAdditionalCostEntry = (jobId: string) => {
    const job = jobs.find((item) => item.id === jobId);
    if (
      !job
      || job.workflowStage !== 'support_extra_cost'
      || getJobAdditionalCostHistory(job, activityLogs).length > 0
    ) {
      throw new Error('Input biaya tambahan tidak dapat dibatalkan pada tahap ini.');
    }

    setJobs((prev) => prev.map((item) => item.id === jobId
      ? { ...item, workflowStage: 'needs_extra_cost_decision', additionalCostReviewCompleted: false }
      : item));
    additionalCostDecisionLocks.current.delete(jobId);
    logActivity(jobId, job.jobNo, 'Membatalkan input biaya tambahan sebelum disimpan');
  };

  const saveAdditionalCost = (
    jobId: string,
    entries: Array<{ amount: number; description: string }>,
  ) => {
    const job = jobs.find((item) => item.id === jobId);
    if (!job || job.workflowStage !== 'support_extra_cost') {
      throw new Error('Job tidak menunggu input biaya tambahan.');
    }
    if (!entries.length) {
      throw new Error('Masukkan setidaknya satu biaya tambahan.');
    }
    const newEntries = entries.map((entry) => ({
      amount: Number(entry.amount),
      description: entry.description.trim(),
    }));
    if (newEntries.some((entry) => !Number.isFinite(entry.amount) || entry.amount <= 0)) {
      throw new Error('Setiap biaya tambahan harus lebih besar dari nol.');
    }
    if (newEntries.some((entry) => !entry.description)) {
      throw new Error('Deskripsi wajib diisi untuk setiap biaya tambahan.');
    }

    const createdAt = new Date().toISOString();
    const historyEntries = newEntries.map((entry) => ({
      ...entry,
      id: `cost-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt,
      actorName: user?.fullName || user?.email || 'Staff',
      actorRole: user?.role || 'staff',
    }));
    const additionalCostHistory = [
      ...getJobAdditionalCostHistory(job, activityLogs),
      ...historyEntries,
    ];
    const totalAdditionalCost = Math.max(
      job.additionalCost,
      additionalCostHistory.reduce((total, entry) => total + entry.amount, 0),
    );
    setJobs((prev) => prev.map((item) => item.id === jobId
      ? {
          ...item,
          additionalCost: totalAdditionalCost,
          additionalCostDescription: additionalCostHistory
            .map((entry) => entry.description)
            .filter(Boolean)
            .join('; '),
          additionalCostHistory,
          workflowStage: 'ready_for_invoice',
          additionalCostReviewCompleted: true,
        }
      : item));
    historyEntries.forEach((entry) => {
        logActivity(
          jobId,
          job.jobNo,
          `Menyimpan biaya tambahan Rp ${entry.amount.toLocaleString('id-ID')} (${entry.description})`,
        );
    });
  };

  const createInvoiceForJob = (jobId: string, draft?: InvoiceDraftInput) => {
    const job = jobs.find((item) => item.id === jobId);
    if (!job || job.workflowStage !== 'ready_for_invoice') {
      throw new Error('Job belum siap dibuatkan invoice.');
    }
    if (invoices.some((invoice) => invoice.jobId === jobId)) {
      throw new Error('Invoice untuk job ini sudah dibuat.');
    }

    const customer = customers.find((item) => item.id === job.customerId || item.companyName === job.customerName);
    const todayIso = toIsoDate();
    const issueDate = draft?.issueDate || todayIso;
    const termDays = extractCreditTermDays(customer?.creditTerms);
    const dueDate = draft?.dueDate || addDaysToIsoDate(issueDate, termDays);
    const quotation = quotations.find((item) => item.id === job.quotationId);
    const quotationItems = quotation?.lineItems?.map((item) => ({
      description: item.description,
      amount: item.quantity * item.unitPrice,
    }));
    const useQuotationItems = Boolean(
      quotationItems?.length
      && quotationItems.reduce((sum, item) => sum + item.amount, 0) === job.sellingPrice,
    );

    const sectionLineItems = draft?.sections?.flatMap((sec) => (
      sec.lines
        .filter((line) => line.description.trim() || line.amountIdr > 0)
        .map((line) => ({
          description: sec.title ? `${sec.title} · ${line.description || '-'}` : (line.description || '-'),
          amount: line.amountIdr,
        }))
    ));

    const fallbackLineItems = [
      ...(useQuotationItems
        ? quotationItems || []
        : [{
            description: `${job.serviceType} · ${job.origin} → ${job.destination}`,
            amount: job.sellingPrice,
          }]),
      ...(job.additionalCost > 0
        ? [{
            description: job.additionalCostDescription
              ? `Biaya tambahan: ${job.additionalCostDescription}`
              : 'Biaya tambahan',
            amount: job.additionalCost,
          }]
        : []),
    ];

    const lineItems = sectionLineItems?.length ? sectionLineItems : fallbackLineItems;
    const subtotal = draft?.subtotal ?? (job.sellingPrice + job.additionalCost);
    const taxAmount = draft?.taxAmount ?? 0;
    const stampFee = draft?.stampFee ?? 0;
    const totalSelling = draft?.totalSelling ?? (subtotal + taxAmount + stampFee);
    const defaultNo = `HOL/INV/${todayIso.slice(2, 4)}/${String(invoices.length + 1).padStart(3, '0')}`;

    const invoice: Invoice = {
      id: `inv-${Date.now()}`,
      jobId,
      invoiceNo: draft?.invoiceNo?.trim() || defaultNo,
      jobNo: job.jobNo,
      customerName: job.customerName,
      totalSelling,
      totalPaid: 0,
      outstandingBalance: totalSelling,
      issueDate,
      createdAt: new Date().toISOString(),
      dueDate,
      subtotal,
      taxAmount,
      vatTaxBase: draft?.vatTaxBase ?? subtotal,
      vatRate: draft?.vatRate ?? 0,
      stampFee,
      inWords: draft?.inWords?.trim() || numberToIndonesianWords(totalSelling),
      attn: draft?.attn?.trim() ?? customer?.contactPerson ?? '',
      awbNo: draft?.awbNo?.trim() ?? job.blNumber ?? '',
      pengajuanNo: draft?.pengajuanNo?.trim() ?? job.pibAjuNo ?? '',
      referenceNote: draft?.referenceNote?.trim() || '',
      shipmentHeader: draft?.shipmentHeader?.trim() || `${job.shipmentType?.toUpperCase() || ''}-${(job.serviceType || job.mode || '').toUpperCase()} . ${job.customerName.toUpperCase()} . ${(job.origin || '').toUpperCase()} - ${(job.destination || '').toUpperCase()}`,
      currencyRates: draft?.currencyRates,
      sections: draft?.sections,
      insurance: draft?.insurance,
      bankAccountKey: draft?.bankAccountKey || 'mandiri_idr',
      lineItems,
      status: 'unpaid',
      deliveryStatus: 'draft',
      paymentMethod: draft?.paymentMethod || (customer?.creditTerms.toLowerCase().includes('cod') ? 'COD' : 'Kredit'),
    };

    setInvoices((prev) => [invoice, ...prev]);
    setJobs((prev) => prev.map((item) => item.id === jobId
      ? { ...item, workflowStage: 'invoiced' }
      : item));
    logActivity(jobId, job.jobNo, `Membuat invoice ${invoice.invoiceNo}`);
  };

  const createManualInvoice = (draft: InvoiceDraftInput) => {
    const customerName = draft.customerName?.trim();
    if (!customerName) {
      throw new Error('Nama customer (Bill To) wajib diisi.');
    }
    const customer = customers.find((item) => item.companyName.toLowerCase() === customerName.toLowerCase());
    const todayIso = toIsoDate();
    const issueDate = draft.issueDate || todayIso;
    const termDays = extractCreditTermDays(customer?.creditTerms);
    const dueDate = draft.dueDate || addDaysToIsoDate(issueDate, termDays);
    const sectionLineItems = draft.sections?.flatMap((sec) => (
      sec.lines
        .filter((line) => line.description.trim() || line.amountIdr > 0)
        .map((line) => ({
          description: sec.title ? `${sec.title} · ${line.description || '-'}` : (line.description || '-'),
          amount: line.amountIdr,
        }))
    )) || [];
    const subtotal = draft.subtotal ?? sectionLineItems.reduce((sum, item) => sum + item.amount, 0);
    const taxAmount = draft.taxAmount ?? 0;
    const stampFee = draft.stampFee ?? 0;
    const totalSelling = draft.totalSelling ?? (subtotal + taxAmount + stampFee);
    const defaultNo = `HOL/INV/${todayIso.slice(2, 4)}/${String(invoices.length + 1).padStart(3, '0')}`;

    const invoice: Invoice = {
      id: `inv-${Date.now()}`,
      jobId: '',
      invoiceNo: draft.invoiceNo?.trim() || defaultNo,
      jobNo: draft.jobNo?.trim() || 'MANUAL',
      customerName,
      totalSelling,
      totalPaid: 0,
      outstandingBalance: totalSelling,
      issueDate,
      createdAt: new Date().toISOString(),
      dueDate,
      subtotal,
      taxAmount,
      vatTaxBase: draft.vatTaxBase ?? subtotal,
      vatRate: draft.vatRate ?? 0,
      stampFee,
      inWords: draft.inWords?.trim() || numberToIndonesianWords(totalSelling),
      attn: draft.attn?.trim() ?? customer?.contactPerson ?? '',
      awbNo: draft.awbNo?.trim() ?? '',
      pengajuanNo: draft.pengajuanNo?.trim() ?? '',
      referenceNote: draft.referenceNote?.trim() || '',
      shipmentHeader: draft.shipmentHeader?.trim() || '',
      currencyRates: draft.currencyRates,
      sections: draft.sections,
      insurance: draft.insurance,
      bankAccountKey: draft.bankAccountKey || 'mandiri_idr',
      lineItems: sectionLineItems,
      status: 'unpaid',
      deliveryStatus: 'draft',
      paymentMethod: draft.paymentMethod || (customer?.creditTerms.toLowerCase().includes('cod') ? 'COD' : 'Kredit'),
    };

    setInvoices((prev) => [invoice, ...prev]);
  };

  const updateInvoiceDetails = (invoiceId: string, draft: InvoiceDraftInput) => {
    const existing = invoices.find((item) => item.id === invoiceId);
    if (!existing) throw new Error('Invoice tidak ditemukan.');

    const sectionLineItems = draft.sections?.flatMap((sec) => (
      sec.lines
        .filter((line) => line.description.trim() || line.amountIdr > 0)
        .map((line) => ({
          description: sec.title ? `${sec.title} · ${line.description || '-'}` : (line.description || '-'),
          amount: line.amountIdr,
        }))
    ));

    const subtotal = draft.subtotal ?? existing.subtotal;
    const taxAmount = draft.taxAmount ?? existing.taxAmount;
    const stampFee = draft.stampFee ?? existing.stampFee ?? 0;
    const totalSelling = draft.totalSelling ?? (subtotal + taxAmount + stampFee);
    const outstandingBalance = Math.max(0, totalSelling - existing.totalPaid);

    setInvoices((prev) => prev.map((item) => (
      item.id === invoiceId
        ? {
            ...item,
            invoiceNo: draft.invoiceNo?.trim() || item.invoiceNo,
            issueDate: draft.issueDate || item.issueDate,
            dueDate: draft.dueDate || item.dueDate,
            attn: draft.attn !== undefined ? draft.attn.trim() : item.attn,
            awbNo: draft.awbNo !== undefined ? draft.awbNo.trim() : item.awbNo,
            pengajuanNo: draft.pengajuanNo !== undefined ? draft.pengajuanNo.trim() : item.pengajuanNo,
            referenceNote: draft.referenceNote !== undefined ? draft.referenceNote.trim() : item.referenceNote,
            shipmentHeader: draft.shipmentHeader !== undefined ? draft.shipmentHeader.trim() : item.shipmentHeader,
            currencyRates: draft.currencyRates ?? item.currencyRates,
            sections: draft.sections ?? item.sections,
            insurance: draft.insurance ?? item.insurance,
            bankAccountKey: draft.bankAccountKey ?? item.bankAccountKey,
            lineItems: sectionLineItems?.length ? sectionLineItems : item.lineItems,
            subtotal,
            vatTaxBase: draft.vatTaxBase ?? item.vatTaxBase,
            vatRate: draft.vatRate ?? item.vatRate,
            taxAmount,
            stampFee,
            totalSelling,
            outstandingBalance,
            inWords: draft.inWords?.trim() || numberToIndonesianWords(totalSelling),
            paymentMethod: draft.paymentMethod ?? item.paymentMethod,
            status: outstandingBalance === 0 ? 'paid' : item.totalPaid > 0 ? 'partial' : 'unpaid',
          }
        : item
    )));
    logActivity(existing.jobId, existing.jobNo, `Memperbarui rincian invoice ${draft.invoiceNo?.trim() || existing.invoiceNo}`);
  };

  const sendInvoiceToCustomer = (invoiceId: string, sentDate?: string, dueDate?: string) => {
    const invoice = invoices.find((item) => item.id === invoiceId);
    if (!invoice) {
      throw new Error('Invoice tidak ditemukan.');
    }
    const resolvedSentDate = sentDate || toIsoDate();
    const customer = customers.find((item) => item.companyName === invoice.customerName);
    const termDays = extractCreditTermDays(customer?.creditTerms);
    const resolvedDueDate = dueDate || addDaysToIsoDate(resolvedSentDate, termDays);
    setInvoices((prev) => prev.map((item) => item.id === invoiceId
      ? {
          ...item,
          deliveryStatus: 'sent',
          sentDate: resolvedSentDate,
          dueDate: resolvedDueDate,
        }
      : item));
    logActivity(
      invoice.jobId,
      invoice.jobNo,
      `Mengirim invoice ${invoice.invoiceNo} pada ${resolvedSentDate} (jatuh tempo ${resolvedDueDate})`,
    );
  };

  const createPnlReport = () => {
    const completedJobs = jobs.filter((job) => job.workflowStage === 'invoiced');
    const totalRevenue = completedJobs.reduce((total, job) => {
      const debitNoteRevenue = debitNotes
        .filter((note) => note.jobNumber === job.jobNo)
        .reduce((jobTotal, note) => jobTotal + note.amount, 0);
      return total + job.sellingPrice + job.additionalCost + debitNoteRevenue;
    }, 0);
    const totalCost = completedJobs.reduce((total, job) => {
      const actualVendorCost = vendorBills
        .filter((bill) => bill.jobNumber === job.jobNo)
        .reduce((jobTotal, bill) => jobTotal + bill.amount, 0);
      return total + (actualVendorCost || job.costingTotal);
    }, 0);

    setPnlReports((prev) => [{
      id: `pnl-${Date.now()}`,
      createdAt: new Date().toLocaleString('id-ID'),
      jobCount: completedJobs.length,
      totalRevenue,
      totalCost,
      margin: totalRevenue - totalCost,
    }, ...prev]);
  };

  const addVendor = (data: Omit<Vendor, 'id'>) => {
    if (user?.role !== 'sales_support') throw new Error('Hanya role Sales Support yang dapat menambah data Vendor/Agent.');
    if (!data.name.trim()) throw new Error('Nama PT / perusahaan vendor wajib diisi.');
    setVendors((prev) => [{
      ...data,
      name: data.name.trim(),
      picName: data.picName?.trim() || '',
      country: data.country?.trim() || '',
      email: data.email?.trim() || '',
      phone: data.phone?.trim() || '',
      id: `vendor-${Date.now()}`,
    }, ...prev]);
  };

  const updateVendorInfo = (
    vendorId: string,
    updates: Partial<Pick<Vendor, 'name' | 'picName' | 'country' | 'email' | 'phone' | 'type' | 'contact'>>,
  ) => {
    if (user?.role !== 'sales_support') throw new Error('Hanya role Sales Support yang dapat mengubah data Vendor/Agent.');
    if (!vendors.some((v) => v.id === vendorId)) {
      throw new Error('Vendor tidak ditemukan.');
    }
    if (updates.name !== undefined && !updates.name.trim()) {
      throw new Error('Nama PT / perusahaan vendor wajib diisi.');
    }
    setVendors((prev) => prev.map((v) => (v.id === vendorId ? { ...v, ...updates } : v)));
  };

  const deleteVendor = (vendorId: string) => {
    if (user?.role !== 'sales_support') throw new Error('Hanya role Sales Support yang dapat menghapus data Vendor/Agent.');
    setVendors((prev) => prev.filter((v) => v.id !== vendorId));
  };

  const addVendorBill = (data: Omit<VendorBill, 'id' | 'reconciled'>) => {
    if (!Number.isFinite(data.amount) || data.amount <= 0) throw new Error('Nilai invoice vendor harus lebih dari nol.');
    setVendorBills((prev) => [{ ...data, id: `vendor-bill-${Date.now()}`, reconciled: false }, ...prev]);
  };

  const reconcileVendorBill = (billId: string) => {
    const bill = vendorBills.find((item) => item.id === billId);
    if (!bill) throw new Error('Invoice vendor tidak ditemukan.');
    setVendorBills((prev) => prev.map((item) => item.id === billId ? { ...item, reconciled: true } : item));
  };

  const addFieldTask = (data: Omit<FieldTask, 'id' | 'completed'>) => {
    if (!jobs.some((job) => job.id === data.jobId)) throw new Error('Pilih job yang valid.');
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    setFieldTasks((prev) => [{
      ...data,
      id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: data.createdAt || todayIso,
      completed: false,
    }, ...prev]);
  };

  const completeFieldTask = (taskId: string) => {
    setFieldTasks((prev) => prev.map((task) => task.id === taskId ? { ...task, completed: true } : task));
  };

  const addProcurementRequest = (description: string, amount: number) => {
    if (!description.trim() || !Number.isFinite(amount) || amount <= 0) {
      throw new Error('Isi kebutuhan dan nominal pengadaan dengan benar.');
    }
    setProcurementRequests((prev) => [{
      id: `proc-${Date.now()}`,
      description: description.trim(),
      amount,
      status: 'Diajukan',
      createdAt: new Date().toLocaleString('id-ID'),
    }, ...prev]);
  };

  const addPettyCashEntry = (
    expenseDate: string,
    items: PettyCashLineItem[],
    entryType: PettyCashEntryType = 'kredit',
  ) => {
    const parsedExpenseDate = new Date(expenseDate);
    if (
      Number.isNaN(parsedExpenseDate.getTime())
      || parsedExpenseDate.toISOString().slice(0, 10) !== expenseDate
    ) {
      throw new Error('Pilih tanggal transaksi yang valid.');
    }

    const normalizedItems = items.map((item) => ({
      description: item.description.trim(),
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      category: entryType === 'kredit' ? (item.category || 'Lain-lain') : undefined,
    }));
    if (
      normalizedItems.length === 0
      || normalizedItems.some((item) => (
        !item.description
        || !Number.isFinite(item.quantity)
        || item.quantity <= 0
        || !Number.isFinite(item.unitPrice)
        || item.unitPrice <= 0
        || !Number.isFinite(item.quantity * item.unitPrice)
      ))
    ) {
      throw new Error('Isi keterangan/nama barang/jasa, jumlah, dan nominal setiap item dengan benar.');
    }
    const amount = normalizedItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Total transaksi kas kecil harus lebih dari nol.');
    }
    setPettyCashEntries((prev) => [{
      id: `cash-${Date.now()}`,
      description: normalizedItems.map((item) => item.description).join(', '),
      amount,
      entryType,
      category: entryType === 'kredit' ? (normalizedItems[0]?.category || 'Lain-lain') : undefined,
      items: normalizedItems,
      expenseDate,
      createdAt: new Date().toLocaleString('id-ID'),
    }, ...prev]);
  };

  const addDebitNote = (
    jobId: string,
    amount: number,
    reason: string,
    details?: {
      debitNoteNo?: string;
      attn?: string;
      awbNo?: string;
      pengajuanNo?: string;
      shipmentHeader?: string;
      stampFee?: number;
      bankAccountKey?: BankAccountKey;
      items?: DebitNoteLineItem[];
    },
  ) => {
    const job = jobs.find((item) => item.id === jobId);
    const invoice = invoices.find((item) => item.jobId === jobId);
    if (!job || job.workflowStage !== 'invoiced' || !invoice) {
      throw new Error('Debit note hanya dapat dibuat untuk job yang sudah memiliki invoice.');
    }
    if (!Number.isFinite(amount) || amount <= 0 || !reason.trim()) throw new Error('Isi alasan dan nominal debit note.');
    const yearShort = toIsoDate().slice(2, 4);
    const defaultDnNo = invoice.invoiceNo.includes('/INV/')
      ? invoice.invoiceNo.replace('/INV/', '/DN/')
      : `HOL/DN/${yearShort}/${String(debitNotes.length + 1).padStart(3, '0')}`;
    setDebitNotes((prev) => [{
      id: `debit-${Date.now()}`,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNo,
      debitNoteNo: details?.debitNoteNo?.trim() || defaultDnNo,
      jobNumber: job.jobNo,
      customerName: job.customerName,
      attn: details?.attn?.trim() ?? invoice.attn ?? '',
      awbNo: details?.awbNo?.trim() ?? invoice.awbNo ?? job.blNumber ?? '',
      pengajuanNo: details?.pengajuanNo?.trim() ?? invoice.pengajuanNo ?? job.pibAjuNo ?? '',
      shipmentHeader: details?.shipmentHeader?.trim() ?? invoice.shipmentHeader ?? '',
      bankAccountKey: details?.bankAccountKey || invoice.bankAccountKey || 'mandiri_idr',
      stampFee: details?.stampFee ?? 0,
      items: details?.items,
      amount,
      reason: reason.trim(),
      createdAt: new Date().toISOString(),
    }, ...prev]);
    setInvoices((prev) => prev.map((item) => item.id === invoice.id
      ? {
          ...item,
          totalSelling: item.totalSelling + amount,
          subtotal: item.subtotal + amount,
          outstandingBalance: item.outstandingBalance + amount,
          status: item.totalPaid > 0 ? 'partial' : 'unpaid',
        }
      : item));
  };

  const updateInvoiceStatus = (invoiceId: string, amountPaid: number, paymentMethod: PaymentMethod) => {
    const invoice = invoices.find((item) => item.id === invoiceId);
    if (!invoice) throw new Error('Invoice tidak ditemukan.');
    if (!Number.isFinite(amountPaid) || amountPaid <= 0 || amountPaid > invoice.outstandingBalance) {
      throw new Error('Nominal pembayaran harus lebih dari nol dan tidak boleh melebihi saldo invoice.');
    }
    if (paymentMethod === 'COD' && amountPaid !== invoice.outstandingBalance) {
      throw new Error('Pembayaran COD harus melunasi seluruh saldo invoice.');
    }
    setInvoices((prev) => prev.map((invoice) => {
      if (invoice.id !== invoiceId) return invoice;

      const totalPaid = invoice.totalPaid + amountPaid;
      const outstandingBalance = invoice.totalSelling - totalPaid;

      return {
        ...invoice,
        totalPaid,
        outstandingBalance,
        paymentMethod,
        paidDate: outstandingBalance === 0 ? (invoice.paidDate || toIsoDate()) : invoice.paidDate,
        status: outstandingBalance === 0 ? 'paid' : totalPaid > 0 ? 'partial' : 'unpaid',
      };
    }));
  };

  const updateInvoicePaymentRecord = (
    invoiceId: string,
    updates: {
      status: 'paid' | 'unpaid' | 'partial';
      paidDate?: string;
      billingReceivedDate?: string;
      paymentTerms?: string;
      paymentNotes?: string;
      amountPaid?: number;
      paymentMethod?: PaymentMethod;
    },
  ) => {
    const invoice = invoices.find((item) => item.id === invoiceId);
    if (!invoice) throw new Error('Invoice tidak ditemukan.');

    let nextTotalPaid = invoice.totalPaid;
    if (updates.status === 'paid') {
      nextTotalPaid = invoice.totalSelling;
    } else if (updates.status === 'unpaid') {
      nextTotalPaid = 0;
    } else {
      const parsedAmount = Number(updates.amountPaid ?? invoice.totalPaid);
      if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount >= invoice.totalSelling) {
        throw new Error('Nominal dibayar sebagian harus lebih dari 0 dan kurang dari total tagihan.');
      }
      nextTotalPaid = parsedAmount;
    }

    const nextOutstanding = Math.max(0, invoice.totalSelling - nextTotalPaid);
    const nextStatus = nextOutstanding === 0 ? 'paid' : nextTotalPaid > 0 ? 'partial' : 'unpaid';
    const nextPaidDate = nextStatus === 'paid'
      ? (updates.paidDate?.trim() || toIsoDate())
      : (updates.paidDate?.trim() || '');
    const nextBillingReceivedDate = updates.billingReceivedDate !== undefined
      ? updates.billingReceivedDate.trim()
      : (invoice.billingReceivedDate || '');
    const nextPaymentTerms = updates.paymentTerms !== undefined
      ? updates.paymentTerms.trim()
      : (invoice.paymentTerms || '');
    const nextPaymentNotes = updates.paymentNotes !== undefined
      ? updates.paymentNotes.trim()
      : (invoice.paymentNotes || '');

    setInvoices((prev) => prev.map((item) => (
      item.id === invoiceId
        ? {
            ...item,
            totalPaid: nextTotalPaid,
            outstandingBalance: nextOutstanding,
            status: nextStatus,
            paidDate: nextPaidDate || undefined,
            billingReceivedDate: nextBillingReceivedDate || undefined,
            paymentTerms: nextPaymentTerms || undefined,
            paymentNotes: nextPaymentNotes || undefined,
            paymentMethod: updates.paymentMethod ?? item.paymentMethod,
          }
        : item
    )));

    logActivity(
      invoice.jobId,
      invoice.jobNo,
      `Memperbarui status pembayaran ${invoice.invoiceNo} menjadi ${nextStatus === 'paid' ? `Lunas (${nextPaidDate})` : nextStatus === 'partial' ? 'Dibayar Sebagian' : 'Belum Lunas'}`,
    );
  };

  const addContainerDeposit = (data: Omit<ContainerDeposit, 'id' | 'createdAt'>) => {
    const jobNo = data.jobNo.trim();
    const customerName = data.customerName.trim();
    const containerSize = data.containerSize?.trim() || '';
    const shippingLine = data.shippingLine?.trim() || '';
    const eta = data.eta?.trim() || '';
    const ajuNumber = data.ajuNumber?.trim() || '';
    const containerOrBlNo = data.containerOrBlNo.trim() || containerSize || shippingLine || '-';
    const amount = Number(data.amount);
    if (!customerName) {
      throw new Error('Nama Perusahaan (Customer) wajib diisi.');
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Nominal jaminan / deposit harus lebih besar dari nol.');
    }
    const status: ContainerDepositStatus = data.status === 'Selesai/Kembali' ? 'Selesai/Kembali' : 'Belum Selesai';
    const nowIso = new Date().toISOString();
    setContainerDeposits((prev) => [{
      id: `dep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      jobId: data.jobId,
      jobNo: jobNo || ajuNumber || '-',
      customerName,
      containerSize: containerSize || undefined,
      shippingLine: shippingLine || undefined,
      eta: eta || undefined,
      ajuNumber: ajuNumber || undefined,
      containerOrBlNo,
      amount,
      status,
      remarks: data.remarks?.trim() || data.notes?.trim() || '',
      notes: data.notes?.trim() || data.remarks?.trim() || '',
      createdAt: nowIso,
      updatedAt: nowIso,
    }, ...prev]);
  };

  const updateContainerDeposit = (
    depositId: string,
    updates: Partial<Pick<ContainerDeposit, 'jobNo' | 'customerName' | 'containerSize' | 'shippingLine' | 'eta' | 'ajuNumber' | 'containerOrBlNo' | 'amount' | 'status' | 'remarks' | 'notes'>>,
  ) => {
    const existing = containerDeposits.find((item) => item.id === depositId);
    if (!existing) throw new Error('Data deposit kontainer tidak ditemukan.');
    if (updates.amount !== undefined && (!Number.isFinite(updates.amount) || updates.amount <= 0)) {
      throw new Error('Nominal deposit harus lebih besar dari nol.');
    }
    setContainerDeposits((prev) => prev.map((item) => (
      item.id === depositId
        ? {
            ...item,
            ...updates,
            jobNo: updates.jobNo !== undefined ? updates.jobNo.trim() : item.jobNo,
            customerName: updates.customerName !== undefined ? updates.customerName.trim() : item.customerName,
            containerSize: updates.containerSize !== undefined ? (updates.containerSize.trim() || undefined) : item.containerSize,
            shippingLine: updates.shippingLine !== undefined ? (updates.shippingLine.trim() || undefined) : item.shippingLine,
            eta: updates.eta !== undefined ? (updates.eta.trim() || undefined) : item.eta,
            ajuNumber: updates.ajuNumber !== undefined ? (updates.ajuNumber.trim() || undefined) : item.ajuNumber,
            containerOrBlNo: updates.containerOrBlNo !== undefined ? updates.containerOrBlNo.trim() : item.containerOrBlNo,
            remarks: updates.remarks !== undefined ? updates.remarks.trim() : item.remarks,
            notes: updates.notes !== undefined ? updates.notes.trim() : item.notes,
            updatedAt: new Date().toISOString(),
          }
        : item
    )));
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        role: user?.role ?? null,
        loading: loading || workflowLoading,
        authError,
        login,
        logout,
        customers,
        jobs,
        documents,
        invoices,
        quotations,
        pnlReports,
        vendors,
        vendorBills,
        fieldTasks,
        procurementRequests,
        pettyCashEntries,
        debitNotes,
        containerDeposits,
        activityLogs,
        selectedCustomerId,
        setSelectedCustomerId,
        addCustomer,
        updateCustomerInfo,
        addJob,
        updateJobStatus,
        updateJobShipmentInfo,
        addDocument,
        updateDocumentStatus,
        addQuotation,
        updateQuotationDetails,
        sendQuotationToSupport,
        updateInvoiceStatus,
        updateInvoicePaymentRecord,
        recordCustomerApproval,
        requestQuotationRevision,
        reviseQuotation,
        updateCustomerLegalStatus,
        createJobFromQuotation,
        completeEximWork,
        addCustomsDocumentsToJob,
        decideAdditionalCost,
        cancelAdditionalCostEntry,
        saveAdditionalCost,
        createInvoiceForJob,
        createManualInvoice,
        updateInvoiceDetails,
        sendInvoiceToCustomer,
        createPnlReport,
        addVendor,
        updateVendorInfo,
        deleteVendor,
        addVendorBill,
        reconcileVendorBill,
        addFieldTask,
        completeFieldTask,
        addProcurementRequest,
        addPettyCashEntry,
        addDebitNote,
        addContainerDeposit,
        updateContainerDeposit,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};