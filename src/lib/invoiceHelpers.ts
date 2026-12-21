import type {
  BankAccountKey,
  CustomerAccount,
  DebitNote,
  Invoice,
  InvoiceCategorySection,
  InvoiceColumn,
  InvoiceInsurance,
  InvoiceLineRow,
  Job,
  PettyCashCategory,
  Quotation,
} from '../types';

export interface BankAccountOption {
  key: BankAccountKey;
  label: string;
  currency: 'IDR' | 'USD';
  companyName: string;
  companyAddress: string;
  accountNo: string;
  bankName: string;
  bankAddress: string;
  swiftCode: string;
}

export const BANK_ACCOUNT_OPTIONS: BankAccountOption[] = [
  {
    key: 'mandiri_idr',
    label: 'Bank Mandiri (IDR) — 165-00-1606.1971',
    currency: 'IDR',
    companyName: 'PT. HOPELMAR INTERNASIONAL',
    companyAddress: 'Komplek Perkantoran Apartemen Permata Executive Lantai.2<br>R.5 Jl. Raya Pos Pengumben, Jakarta Barat 11550',
    accountNo: '165-00-1606.1971',
    bankName: 'MANDIRI BANK',
    bankAddress: 'CABANG BUSINESS PARK – KEBON JERUK JAKARTA BARAT',
    swiftCode: 'BMRIIDJA',
  },
  {
    key: 'mandiri_usd',
    label: 'Bank Mandiri (USD) — [ISI NO. REKENING USD]',
    currency: 'USD',
    companyName: 'PT. HOPELMAR INTERNASIONAL',
    companyAddress: 'Komplek Perkantoran Apartemen Permata Executive Lantai.2<br>R.5 Jl. Raya Pos Pengumben, Jakarta Barat 11550',
    accountNo: '000-00-0000.0000 (USD - GANTI NO. REKENING)',
    bankName: 'MANDIRI BANK (USD)',
    bankAddress: 'CABANG BUSINESS PARK – KEBON JERUK JAKARTA BARAT',
    swiftCode: 'BMRIIDJA',
  },
];

export const getBankAccountOption = (key?: BankAccountKey): BankAccountOption => (
  BANK_ACCOUNT_OPTIONS.find((item) => item.key === key) || BANK_ACCOUNT_OPTIONS[0]
);

export const calculateInsuranceAmountIdr = (
  insurance: Pick<InvoiceInsurance, 'currency' | 'minAmount' | 'tsiAmount' | 'percentage'>,
  currencyRates?: Record<string, number>,
): number => {
  const pctAmount = (Number(insurance.tsiAmount) || 0) * ((Number(insurance.percentage) || 0) / 100);
  const code = (insurance.currency || 'USD').toUpperCase();
  const rate = code === 'IDR' ? 1 : (Number(currencyRates?.[code]) > 0 ? Number(currencyRates?.[code]) : 16000);
  const minIdr = (Number(insurance.minAmount) || 0) * rate;
  const raw = Math.max(pctAmount, minIdr);
  return Math.round(raw * 100) / 100;
};

export const PETTY_CASH_CATEGORIES: PettyCashCategory[] = [
  'Transport',
  'Konsumsi',
  'ATK',
  'Listrik',
  'Parkir',
  'Pantry',
  'Uang Makan',
  'Lain-lain',
];

export const defaultInvoiceColumns: InvoiceColumn[] = [
  { id: 'description', label: 'DESCRIPTION', field: 'description' },
  { id: 'currency', label: 'CURRENCY', field: 'currency' },
  { id: 'exchangeRate', label: 'KURS (IDR)', field: 'exchangeRate' },
  { id: 'unitPrice', label: 'UNIT PRICE', field: 'unitPrice' },
  { id: 'quantity', label: 'QTY', field: 'quantity' },
  { id: 'amountIdr', label: 'AMOUNT (IDR)', field: 'amountIdr' },
];

export const getInvoiceSectionColumns = (section: InvoiceCategorySection): InvoiceColumn[] => (
  section.columns && section.columns.length > 0 ? section.columns : defaultInvoiceColumns
);

export const parseNumericQuantity = (qty: number | string): number => {
  if (typeof qty === 'number') return Number.isFinite(qty) ? qty : 0;
  const trimmed = String(qty).trim();
  if (!trimmed) return 0;
  if (trimmed.endsWith('%')) {
    const pct = Number(trimmed.slice(0, -1).replace(/,/g, '.'));
    return Number.isFinite(pct) ? pct / 100 : 0;
  }
  const parsed = Number(trimmed.replace(/,/g, '.'));
  return Number.isFinite(parsed) ? parsed : 0;
};

export const calculateInvoiceLineAmountIdr = (
  line: Pick<InvoiceLineRow, 'currency' | 'exchangeRate' | 'unitPrice' | 'quantity'>,
  currencyRates?: Record<string, number>,
): number => {
  const unitPrice = Number(line.unitPrice) || 0;
  const qty = parseNumericQuantity(line.quantity);
  const code = (line.currency || 'IDR').toUpperCase();
  const rate = code === 'IDR'
    ? 1
    : (Number(line.exchangeRate) > 0 ? Number(line.exchangeRate) : Number(currencyRates?.[code]) || 1);
  const raw = unitPrice * qty * rate;
  return Math.round(raw * 100) / 100;
};

export const createEmptyInvoiceLine = (currency = 'IDR', exchangeRate = 1): InvoiceLineRow => ({
  description: '',
  currency,
  exchangeRate: currency === 'IDR' ? 1 : exchangeRate,
  unitPrice: 0,
  quantity: 1,
  amountIdr: 0,
});

export const createDefaultInvoiceSections = (
  job?: Job,
  quotation?: Quotation,
): InvoiceCategorySection[] => {
  const lines: InvoiceLineRow[] = [];
  const quotationItems = quotation?.lineItems?.map((item) => ({
    description: item.description,
    currency: 'IDR',
    exchangeRate: 1,
    unitPrice: item.unitPrice,
    quantity: item.quantity,
    amountIdr: item.quantity * item.unitPrice,
  }));
  const quotationTotal = quotationItems?.reduce((sum, item) => sum + item.amountIdr, 0);

  if (quotationItems?.length && job && quotationTotal === job.sellingPrice) {
    lines.push(...quotationItems);
  } else if (job) {
    lines.push({
      description: `${job.serviceType || job.mode || 'Freight Service'} (${job.origin || '-'} - ${job.destination || '-'})`,
      currency: 'IDR',
      exchangeRate: 1,
      unitPrice: job.sellingPrice,
      quantity: 1,
      amountIdr: job.sellingPrice,
    });
  }

  if (job && job.additionalCost > 0) {
    lines.push({
      description: job.additionalCostDescription
        ? `Biaya tambahan: ${job.additionalCostDescription}`
        : 'Biaya tambahan',
      currency: 'IDR',
      exchangeRate: 1,
      unitPrice: job.additionalCost,
      quantity: 1,
      amountIdr: job.additionalCost,
    });
  }

  if (lines.length === 0) {
    lines.push({
      description: 'AIR FREIGHT',
      currency: 'USD',
      exchangeRate: 19000,
      unitPrice: 247.2,
      quantity: 1,
      amountIdr: 4696800,
    });
    lines.push({
      description: 'FSC',
      currency: 'USD',
      exchangeRate: 19000,
      unitPrice: 22.2,
      quantity: 1,
      amountIdr: 421800,
    });
  }

  if (!job && !quotation) {
    return [
      {
        id: `sec-freight-${Date.now()}`,
        title: 'AIR FREIGHT',
        columns: defaultInvoiceColumns.map((col) => ({ ...col })),
        lines,
      },
      {
        id: `sec-exwork-${Date.now()}`,
        title: 'EXWORK',
        columns: defaultInvoiceColumns.map((col) => ({ ...col })),
        lines: [
          { description: 'WAREHOUSE TRANSFER', currency: 'USD', exchangeRate: 19000, unitPrice: 50, quantity: 1, amountIdr: 950000 },
          { description: 'HANDLING', currency: 'USD', exchangeRate: 19000, unitPrice: 85, quantity: 1, amountIdr: 1615000 },
          { description: 'PICK UP', currency: 'USD', exchangeRate: 19000, unitPrice: 270, quantity: 1, amountIdr: 5130000 },
          { description: 'HAND, AES, HSF', currency: 'USD', exchangeRate: 19000, unitPrice: 150, quantity: 1, amountIdr: 2850000 },
          { description: 'TRANSFER', currency: 'USD', exchangeRate: 19000, unitPrice: 150, quantity: 1, amountIdr: 2850000 },
          { description: 'DGR FEE TRUCKING', currency: 'USD', exchangeRate: 19000, unitPrice: 0, quantity: 1, amountIdr: 0 },
          { description: 'DGR FEE', currency: 'USD', exchangeRate: 19000, unitPrice: 0, quantity: 1, amountIdr: 0 },
        ],
      },
      {
        id: `sec-customs-${Date.now()}`,
        title: 'CUSTOM CLEARANCE',
        columns: defaultInvoiceColumns.map((col) => ({ ...col })),
        lines: [
          { description: 'HANDLING', currency: 'IDR', exchangeRate: 1, unitPrice: 500000, quantity: 1, amountIdr: 500000 },
          { description: 'TRUCKING', currency: 'IDR', exchangeRate: 1, unitPrice: 1100000, quantity: 1, amountIdr: 1100000 },
          { description: 'EDI', currency: 'IDR', exchangeRate: 1, unitPrice: 150000, quantity: 1, amountIdr: 150000 },
          { description: 'DOCUMENT FEE', currency: 'IDR', exchangeRate: 1, unitPrice: 300000, quantity: 1, amountIdr: 300000 },
          { description: 'ADMINISTRATION FEE', currency: 'IDR', exchangeRate: 1, unitPrice: 150000, quantity: 1, amountIdr: 150000 },
          { description: 'HAND OVER D/O', currency: 'IDR', exchangeRate: 1, unitPrice: 1000000, quantity: 1, amountIdr: 1000000 },
          { description: 'LS KSO', currency: 'IDR', exchangeRate: 1, unitPrice: 500000, quantity: 1, amountIdr: 500000 },
        ],
      },
    ];
  }

  return [{
    id: `sec-${Date.now()}`,
    title: job?.incoterm ? job.incoterm.toUpperCase() : 'CUSTOMS CLEARANCE',
    columns: defaultInvoiceColumns.map((col) => ({ ...col })),
    lines,
  }];
};

const units = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas'];

const convertIntegerToWords = (num: number): string => {
  const n = Math.floor(Math.abs(num));
  if (n === 0) return '';
  if (n < 12) return units[n];
  if (n < 20) return `${units[n - 10]} Belas`;
  if (n < 100) return `${units[Math.floor(n / 10)]} Puluh ${convertIntegerToWords(n % 10)}`.trim();
  if (n < 200) return `Seratus ${convertIntegerToWords(n - 100)}`.trim();
  if (n < 1000) return `${units[Math.floor(n / 100)]} Ratus ${convertIntegerToWords(n % 100)}`.trim();
  if (n < 2000) return `Seribu ${convertIntegerToWords(n - 1000)}`.trim();
  if (n < 1_000_000) return `${convertIntegerToWords(Math.floor(n / 1000))} Ribu ${convertIntegerToWords(n % 1000)}`.trim();
  if (n < 1_000_000_000) return `${convertIntegerToWords(Math.floor(n / 1_000_000))} Juta ${convertIntegerToWords(n % 1_000_000)}`.trim();
  if (n < 1_000_000_000_000) return `${convertIntegerToWords(Math.floor(n / 1_000_000_000))} Miliar ${convertIntegerToWords(n % 1_000_000_000)}`.trim();
  return `${convertIntegerToWords(Math.floor(n / 1_000_000_000_000))} Triliun ${convertIntegerToWords(n % 1_000_000_000_000)}`.trim();
};

export const numberToIndonesianWords = (value: number): string => {
  if (!Number.isFinite(value) || value === 0) return 'Nol Rupiah';
  const rounded = Math.round(Math.abs(value) * 100) / 100;
  const integerPart = Math.floor(rounded);
  const decimalPart = Math.round((rounded - integerPart) * 100);
  const integerWords = integerPart === 0 ? 'Nol' : convertIntegerToWords(integerPart);
  if (decimalPart > 0) {
    const decimalWords = convertIntegerToWords(decimalPart);
    return `${integerWords} Koma ${decimalWords} Rupiah`;
  }
  return `${integerWords} Rupiah`;
};

export const parseFlexibleDate = (value?: string): Date | null => {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const iso = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  }
  const dmy = trimmed.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dmy) {
    return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

export const toIsoDate = (date = new Date()): string => (
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
);

export const formatDisplayDateId = (value?: string): string => {
  const parsed = parseFlexibleDate(value);
  if (!parsed) return value || '-';
  return parsed.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
};

export const formatShortDmy = (value?: string): string => {
  const parsed = parseFlexibleDate(value);
  if (!parsed) return value || '-';
  const dd = String(parsed.getDate()).padStart(2, '0');
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const yyyy = parsed.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
};

export const extractCreditTermDays = (creditTerms?: string): number => {
  if (!creditTerms) return 30;
  if (creditTerms.toLowerCase().includes('cod')) return 0;
  const match = creditTerms.match(/(\d+)/);
  if (match) {
    const days = Number(match[1]);
    if (Number.isFinite(days) && days >= 0) return days;
  }
  return 30;
};

export const addDaysToIsoDate = (isoDate: string, days: number): string => {
  const parsed = parseFlexibleDate(isoDate) || new Date();
  const next = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate() + days);
  return toIsoDate(next);
};

export interface SoaRow {
  invoice: Invoice;
  invoiceAmount: number;
  debitNoteAmount: number;
  billingTotal: number;
  paidAmount: number;
  balance: number;
  daysPastDue: number;
}

export interface SoaAgingSummary {
  current: number;
  days1To15: number;
  days15To30: number;
  over30: number;
  amountDue: number;
}

export const buildCustomerSoaData = (
  customerName: string,
  invoices: Invoice[],
  debitNotes: DebitNote[],
  asOfDateIso = toIsoDate(),
  customer?: CustomerAccount,
) => {
  const asOfDate = parseFlexibleDate(asOfDateIso) || new Date();
  asOfDate.setHours(0, 0, 0, 0);

  const customerInvoices = invoices
    .filter((inv) => inv.customerName === customerName && inv.outstandingBalance > 0)
    .sort((a, b) => {
      const da = parseFlexibleDate(a.issueDate)?.getTime() ?? 0;
      const db = parseFlexibleDate(b.issueDate)?.getTime() ?? 0;
      return da - db;
    });

  const rows: SoaRow[] = customerInvoices.map((inv) => {
    const invDebitNotes = debitNotes
      .filter((note) => note.invoiceId === inv.id || note.invoiceNumber === inv.invoiceNo)
      .reduce((sum, note) => sum + note.amount, 0);
    // Notice: when addDebitNote runs, it adds note.amount into inv.totalSelling.
    // So base invoice IDR = totalSelling - invDebitNotes (clamped >= 0), and Billing Total = totalSelling!
    const debitNoteAmount = invDebitNotes;
    const invoiceAmount = Math.max(0, inv.totalSelling - debitNoteAmount);
    const billingTotal = invoiceAmount + debitNoteAmount;
    const balance = inv.outstandingBalance;

    const due = parseFlexibleDate(inv.dueDate);
    let daysPastDue = 0;
    if (due) {
      due.setHours(0, 0, 0, 0);
      daysPastDue = Math.floor((asOfDate.getTime() - due.getTime()) / (1000 * 60 * 60 * 24));
    }

    return {
      invoice: inv,
      invoiceAmount,
      debitNoteAmount,
      billingTotal,
      paidAmount: inv.totalPaid,
      balance,
      daysPastDue,
    };
  });

  const aging = rows.reduce<SoaAgingSummary>(
    (acc, row) => {
      if (row.daysPastDue <= 0) {
        acc.current += row.balance;
      } else if (row.daysPastDue <= 15) {
        acc.days1To15 += row.balance;
      } else if (row.daysPastDue <= 30) {
        acc.days15To30 += row.balance;
      } else {
        acc.over30 += row.balance;
      }
      acc.amountDue += row.balance;
      return acc;
    },
    { current: 0, days1To15: 0, days15To30: 0, over30: 0, amountDue: 0 },
  );

  return {
    customerName,
    attn: customer?.contactPerson || customerInvoices.find((i) => i.attn)?.attn || '-',
    asOfDateIso,
    rows,
    totalInvoiceIdr: rows.reduce((sum, r) => sum + r.invoiceAmount, 0),
    totalDebitNoteIdr: rows.reduce((sum, r) => sum + r.debitNoteAmount, 0),
    totalBillingIdr: rows.reduce((sum, r) => sum + r.billingTotal, 0),
    totalBalance: rows.reduce((sum, r) => sum + r.balance, 0),
    aging,
  };
};
