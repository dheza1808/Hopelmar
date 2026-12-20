export type UserRole = 
  | 'sales_marketing' 
  | 'sales_support' 
  | 'exim' 
  | 'admin_invoice' 
  | 'accounting'
  | 'bod'
  | 'super_admin';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  avatarChar: string;
  title: string;
}

export interface CustomerAccount {
  id: string;
  code: string; // e.g. CUS-0012
  accountCode: string; // e.g. #ACC-ID-ALFA-901
  companyName: string;
  subName?: string; // e.g. (Alfamart Group)
  category: string; // e.g. FMCG / Retail Logistics Key Account
  contactPerson: string;
  roleTitle: string;
  phone: string;
  altPhone?: string;
  email: string;
  address: string;
  npwpVerified: boolean;
  totalJobs: number;
  activeJobs: number;
  closedJobs: number;
  totalTeu: number;
  airWeightKg: number;
  creditTerms: string; // e.g. 30 Days
  creditStatus: string; // e.g. Regular Standing
  industry: string;
  status: 'Active Client' | 'Inactive';
  region: string;
  picName?: string;
  salesPic?: string;
  createdAt?: string;
  totalRevenue?: number;
}

export type ShipmentMode = 
  | "Sea FCL (1×40'HC)" 
  | "Sea FCL (2×40'HC)" 
  | "Sea FCL (1×20'GP)" 
  | "Sea FCL 4×40'FR"
  | "Sea FCL 6×40'GP"
  | "Sea LCL (12 CBM)" 
  | "Sea LCL (18 CBM)" 
  | "Sea LCL"
  | "Air Express" 
  | "Air Freight (450 kg)"
  | "Air Freight";

export type JobCurrentStatus = 
  | 'Customs Process' 
  | 'Documentation' 
  | 'Exim' 
  | 'Quotation' 
  | 'Completed';

export type QuotationStatus = 
  | 'Approved' 
  | 'Waiting Confirmation' 
  | 'Draft' 
  | 'Rejected'
  | 'sent'
  | 'draft'
  | 'accepted'
  | 'rejected'
  | 'revision_requested';

export interface AssignedJob {
  id: string;
  jobNumber: string; // e.g. #JKT-2025-0891
  customer: string;
  customerId?: string;
  shipmentType: 'Export' | 'Import' | 'Domestic';
  mode: ShipmentMode | string;
  pol?: string;
  pod?: string;
  blNumber?: string;
  etdEta?: string; // e.g. 28 Oct / 02 Nov
  date?: string; // e.g. 22 Oct 2025
  currentStatus: JobCurrentStatus;
  quotationStatus?: QuotationStatus;
  runningDays?: string; // e.g. 4 Days
  assignedPic?: string;
}

export type JobStatus =
  | 'draft'
  | 'booking_confirmed'
  | 'in_transit'
  | 'customs_clearance'
  | 'pending_customs'
  | 'delivered';

export interface Job extends AssignedJob {
  jobNo: string;
  customerName: string;
  serviceType: string;
  origin: string;
  destination: string;
  vesselOrFlight: string;
  containerNo: string;
  assignedSupport: string;
  etd: string;
  eta: string;
  status: JobStatus;
  sellingPrice: number;
  costingTotal: number;
  margin: number;
  quotationId: string | null;
  workflowStage: JobWorkflowStage;
  additionalCostReviewCompleted?: boolean;
  assignedExim?: string;
  incoterm: string;
  documentsComplete: boolean;
  customsDocumentNotes?: string;
  customsDocumentHistory?: JobCustomsDocumentEntry[];
  additionalCost: number;
  additionalCostDescription?: string;
  additionalCostHistory?: JobAdditionalCostEntry[];
  carrierName?: string;
  pibAjuNo?: string;
  trackingUrl?: string;
  shipmentNote?: string;
}

export interface JobCustomsDocumentEntry {
  id: string;
  documentNumber: string;
  documentName: string;
  issuedAt: string;
  recordedAt: string;
  recordedBy: string;
}

export interface JobAdditionalCostEntry {
  id: string;
  amount: number;
  description: string;
  createdAt: string;
  actorName: string;
  actorRole: string;
}

export interface JobActivityLog {
  id: string;
  jobId: string;
  jobNo: string;
  actorName: string;
  actorRole: string;
  action: string;
  createdAt: string;
}

export type QuotationWorkflowStage =
  | 'draft'
  | 'customer_review'
  | 'revision_requested'
  | 'legality_check'
  | 'ready_for_support'
  | 'job_created';

export type JobWorkflowStage =
  | 'legacy'
  | 'exim_work'
  | 'needs_extra_cost_decision'
  | 'support_extra_cost'
  | 'ready_for_invoice'
  | 'invoiced';

export type JobDocumentType =
  | 'B/L'
  | 'AWB'
  | 'MBL'
  | 'HBL'
  | 'SPPB'
  | 'PEB'
  | 'PIB'
  | 'PEB/PIB'
  | 'COO'
  | 'Delivery Order'
  | 'Invoice'
  | 'Packing List';

export interface JobDocument {
  id: string;
  jobId: string;
  jobNo: string;
  documentName: string;
  docType: JobDocumentType;
  fileUrl: string;
  status: 'Verified' | 'Pending' | 'Rejected' | 'Replaced';
  uploadedBy: string;
  uploadedAt: string;
}

export interface QuotationRevisionSnapshot {
  customerId: string;
  customerName: string;
  customerType: 'regular' | 'incidental';
  salesPic?: string;
  rfqNo?: string;
  incoterm?: string;
  origin: string;
  destination: string;
  serviceType: string;
  cargoDescription: string;
  totalSellingEst: number;
  totalCostEst: number;
  validUntil: string;
  paymentTerms?: string;
  notes?: string;
  rateSections?: QuotationRateSections;
}

export interface QuotationRevisionHistoryEntry {
  revisionNumber: number;
  revisedAt: string;
  snapshot: QuotationRevisionSnapshot;
  changes?: QuotationRevisionChange[];
}

export interface QuotationRevisionChange {
  field: string;
  before: string;
  after: string;
}

export interface Quotation {
  id: string;
  quotationNo: string;
  rfqNo?: string;
  incoterm?: string;
  customerId: string;
  customerName: string;
  origin: string;
  destination: string;
  serviceType: string;
  cargoDescription: string;
  totalSellingEst: number;
  totalCostEst: number;
  estimatedMargin: number;
  status: QuotationStatus;
  validUntil: string;
  issuedAt?: string;
  paymentTerms?: string;
  notes?: string;
  salesPic?: string;
  subtotal?: number;
  taxAmount?: number;
  lineItems?: QuotationLineItem[];
  rateSections?: QuotationRateSections;
  customerType: 'regular' | 'incidental';
  workflowStage: QuotationWorkflowStage;
  revisionNumber: number;
  revisionHistory?: QuotationRevisionHistoryEntry[];
}

export interface QuotationRateLine {
  description: string;
  currency: string;
  rate20ft: number | string | null;
  rate40ft: number | string | null;
  rateLcl: number | string | null;
  rateOthers: string;
  additionalRates?: Record<string, string | number | null>;
  uom: string;
  remarks: string;
}

export type QuotationRateField =
  | 'description'
  | 'currency'
  | 'rate20ft'
  | 'rate40ft'
  | 'rateLcl'
  | 'rateOthers'
  | 'uom'
  | 'remarks';

export interface QuotationRateColumn {
  id: string;
  label: string;
  field?: QuotationRateField;
}

export interface QuotationRateSections {
  oceanFreight: QuotationRateLine[];
  exw: QuotationRateLine[];
  oceanImportHandling: QuotationRateLine[];
  freightType?: 'ocean' | 'air';
  columns?: Partial<Record<'oceanFreight' | 'exw' | 'oceanImportHandling', QuotationRateColumn[]>>;
  additionalColumns?: Partial<Record<'oceanFreight' | 'exw' | 'oceanImportHandling', QuotationRateColumn[]>>;
}

export interface QuotationLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  taxRate: number;
}

export type InvoiceStatus = 'unpaid' | 'partial' | 'paid' | 'overdue';
export type PaymentMethod = 'Kredit' | 'COD';

export type InvoiceColumnField =
  | 'description'
  | 'currency'
  | 'exchangeRate'
  | 'unitPrice'
  | 'quantity'
  | 'amountIdr';

export interface InvoiceColumn {
  id: string;
  label: string;
  field?: InvoiceColumnField;
}

export interface InvoiceLineRow {
  description: string;
  currency: string;
  exchangeRate: number;
  unitPrice: number;
  quantity: number | string;
  amountIdr: number;
  additionalFields?: Record<string, string | number | null>;
}

export interface InvoiceCategorySection {
  id: string;
  title: string;
  columns?: InvoiceColumn[];
  lines: InvoiceLineRow[];
}

export type BankAccountKey = 'mandiri_idr' | 'mandiri_usd';

export interface InvoiceInsurance {
  enabled: boolean;
  currency: string;
  minAmount: number;
  tsiAmount: number;
  percentage: number;
  amountIdr: number;
}

export interface Invoice {
  id: string;
  jobId: string;
  invoiceNo: string;
  jobNo: string;
  customerName: string;
  totalSelling: number;
  totalPaid: number;
  outstandingBalance: number;
  issueDate: string;
  createdAt?: string;
  sentDate?: string;
  dueDate: string;
  paidDate?: string;
  billingReceivedDate?: string;
  paymentTerms?: string;
  paymentNotes?: string;
  subtotal: number;
  taxAmount: number;
  vatTaxBase?: number;
  vatRate?: number;
  stampFee?: number;
  inWords?: string;
  attn?: string;
  awbNo?: string;
  pengajuanNo?: string;
  referenceNote?: string;
  shipmentHeader?: string;
  currencyRates?: Record<string, number>;
  sections?: InvoiceCategorySection[];
  insurance?: InvoiceInsurance;
  bankAccountKey?: BankAccountKey;
  lineItems?: { description: string; amount: number }[];
  status: InvoiceStatus;
  deliveryStatus: 'draft' | 'sent';
  paymentMethod: PaymentMethod;
}

export interface PnlReport {
  id: string;
  createdAt: string;
  jobCount: number;
  totalRevenue: number;
  totalCost: number;
  margin: number;
}

export interface Vendor {
  id: string;
  name: string;
  picName?: string;
  country?: string;
  email?: string;
  phone?: string;
  type?: string;
  contact?: string;
}

export interface VendorBill {
  id: string;
  vendorId: string;
  vendorName: string;
  jobNumber: string;
  amount: number;
  invoiceNumber: string;
  reconciled: boolean;
}

export interface FieldTask {
  id: string;
  jobId: string;
  jobNumber: string;
  description: string;
  opsName?: string;
  phone?: string;
  createdAt?: string;
  dueDate?: string;
  completed: boolean;
}

export interface ProcurementRequest {
  id: string;
  description: string;
  amount: number;
  status: 'Diajukan' | 'Disetujui' | 'Ditolak';
  createdAt: string;
}

export type PettyCashCategory =
  | 'Transport'
  | 'Konsumsi'
  | 'ATK'
  | 'Listrik'
  | 'Parkir'
  | 'Pantry'
  | 'Uang Makan'
  | 'Lain-lain';

export type PettyCashEntryType = 'kredit' | 'debit';

export interface PettyCashEntry {
  id: string;
  description: string;
  amount: number;
  entryType?: PettyCashEntryType;
  category?: PettyCashCategory;
  items?: PettyCashLineItem[];
  expenseDate?: string;
  createdAt: string;
}

export interface PettyCashLineItem {
  description: string;
  quantity: number;
  unitPrice: number;
  category?: PettyCashCategory;
}

export interface DebitNoteLineItem {
  description: string;
  unitPrice: number;
  quantity: number;
  amount: number;
}

export interface DebitNote {
  id: string;
  invoiceId: string;
  invoiceNumber: string;
  debitNoteNo?: string;
  jobNumber: string;
  customerName: string;
  attn?: string;
  awbNo?: string;
  pengajuanNo?: string;
  shipmentHeader?: string;
  stampFee?: number;
  bankAccountKey?: BankAccountKey;
  items?: DebitNoteLineItem[];
  amount: number;
  reason: string;
  createdAt: string;
}

export type ContainerDepositStatus = 'Belum Selesai' | 'Selesai/Kembali';

export interface ContainerDeposit {
  id: string;
  jobId?: string;
  jobNo: string;
  customerName: string;
  containerSize?: string;
  shippingLine?: string;
  eta?: string;
  ajuNumber?: string;
  containerOrBlNo: string;
  amount: number;
  status: ContainerDepositStatus;
  remarks?: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}
