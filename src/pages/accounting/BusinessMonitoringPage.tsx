import React, { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, Pencil, Plus, Search } from 'lucide-react';
import { Modal } from '../../components/shared/Modal';
import { useAuth } from '../../context/AuthContext';
import { downloadBusinessMonitoringExcel } from '../../lib/exportBusinessMonitoringExcel';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import type { DebitNote, Invoice, Job } from '../../types';

const COST_FIELDS = [
  { key: 'lsKso', label: 'LS KSO' },
  { key: 'pajakPib', label: 'Pajak PIB' },
  { key: 'originInvoice', label: 'Origin Invoice' },
  { key: 'bankFee', label: 'Bank Fee' },
  { key: 'pengantarDo', label: 'Pengantar DO' },
  { key: 'agentOfCarrierDo', label: 'Agent of Carrier / DO' },
  { key: 'containerGuaranty', label: 'Container Guaranty' },
  { key: 'printBl', label: 'Print BL' },
  { key: 'extendDo', label: 'Extend DO' },
  { key: 'demurrage', label: 'Demurrage' },
  { key: 'behandleMovement', label: 'Behandle Pergerakan' },
  { key: 'nhi', label: 'NHI' },
  { key: 'behandle', label: 'Behandle' },
  { key: 'extraBehandle', label: 'Extra Behandle' },
  { key: 'portStorage', label: 'Port Storage' },
  { key: 'depoLolo', label: 'Depo Lolo' },
  { key: 'repair', label: 'Repair' },
  { key: 'ski', label: 'SKI' },
  { key: 'telex', label: 'Telex' },
  { key: 'storageLcl', label: 'Storage LCL' },
  { key: 'handlingStorage', label: 'Handling Storage' },
  { key: 'trucking', label: 'Trucking' },
  { key: 'insurance', label: 'Insurance' },
  { key: 'komisi', label: 'Komisi' },
  { key: 'stamp', label: 'Stamp' },
  { key: 'ops', label: 'Ops' },
  { key: 'unallocatedCost', label: 'Costing Belum Dirinci' },
] as const;

type CostKey = (typeof COST_FIELDS)[number]['key'];
type CostBreakdown = Record<CostKey, number>;

const COST_KEYS = COST_FIELDS.map((field) => field.key) as CostKey[];

interface MonitoringValues {
  jobNo: string;
  customerName: string;
  aeName: string;
  incoterm: string;
  pol: string;
  pod: string;
  etd: string;
  eta: string;
  vessel: string;
  costs: CostBreakdown;
  incomeInvoice: number;
  incomeDebitNote: number;
  incomeForeign: number;
  ppn: number;
  paid: number;
  note: string;
}

interface MonitoringOverride {
  job_no: string;
  data: MonitoringValues;
  entry_type: 'manual' | 'edited';
}

interface MonitoringRow {
  values: MonitoringValues;
  override: MonitoringOverride | null;
}

interface JobCostRecord {
  job_id: string;
  category: string;
  description: string;
  estimated_cost: number;
  actual_cost: number;
  is_verified: boolean;
}

interface MonitoringTotals {
  totalCost: number;
  totalIncome: number;
  grossProfit: number;
  margin: number;
}

const emptyCosts = (): CostBreakdown => Object.fromEntries(
  COST_KEYS.map((key) => [key, 0]),
) as CostBreakdown;

const emptyValues = (): MonitoringValues => ({
  jobNo: '',
  customerName: '',
  aeName: '',
  incoterm: '',
  pol: '',
  pod: '',
  etd: '',
  eta: '',
  vessel: '',
  costs: emptyCosts(),
  incomeInvoice: 0,
  incomeDebitNote: 0,
  incomeForeign: 0,
  ppn: 0,
  paid: 0,
  note: '',
});

const calculateFinancials = (values: MonitoringValues): MonitoringTotals => {
  const totalCost = COST_KEYS.reduce((sum, key) => sum + values.costs[key], 0);
  const totalIncome = values.incomeInvoice + values.incomeDebitNote + values.incomeForeign;
  const grossProfit = totalIncome - values.ppn - totalCost;
  return {
    totalCost,
    totalIncome,
    grossProfit,
    margin: totalIncome === 0 ? 0 : (grossProfit / totalIncome) * 100,
  };
};

const isRecord = (value: unknown): value is Record<string, unknown> => (
  typeof value === 'object' && value !== null && !Array.isArray(value)
);

const normalizeValues = (value: unknown): MonitoringValues | null => {
  if (!isRecord(value) || !isRecord(value.costs)) return null;

  const costs = emptyCosts();
  for (const key of COST_KEYS) {
    const cost = value.costs[key];
    if (typeof cost === 'number' && Number.isFinite(cost)) costs[key] = cost;
  }

  const numberField = (key: 'incomeInvoice' | 'incomeDebitNote' | 'incomeForeign' | 'ppn' | 'paid') => {
    const field = value[key];
    return typeof field === 'number' && Number.isFinite(field) ? field : 0;
  };
  const textField = (key: keyof Omit<MonitoringValues, 'costs' | 'incomeInvoice' | 'incomeDebitNote' | 'incomeForeign' | 'ppn' | 'paid'>) => (
    typeof value[key] === 'string' ? value[key] as string : ''
  );

  return {
    jobNo: textField('jobNo'),
    customerName: textField('customerName'),
    aeName: textField('aeName'),
    incoterm: textField('incoterm'),
    pol: textField('pol'),
    pod: textField('pod'),
    etd: textField('etd'),
    eta: textField('eta'),
    vessel: textField('vessel'),
    costs,
    incomeInvoice: numberField('incomeInvoice'),
    incomeDebitNote: numberField('incomeDebitNote'),
    incomeForeign: numberField('incomeForeign'),
    ppn: numberField('ppn'),
    paid: numberField('paid'),
    note: textField('note'),
  };
};

const normalizeOverride = (value: unknown): MonitoringOverride | null => {
  if (!isRecord(value)) return null;
  const data = normalizeValues(value.data);
  if (
    !data
    || typeof value.job_no !== 'string'
    || (value.entry_type !== 'manual' && value.entry_type !== 'edited')
  ) return null;

  return {
    job_no: value.job_no,
    data,
    entry_type: value.entry_type,
  };
};

const currency = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
});

const formatDate = (value: string) => {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
};

const dateInputValue = (value: string) => {
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
};

const isForeignInvoice = (invoice: Invoice) => invoice.sections?.some((section) => (
  section.lines.some((line) => line.currency.trim().toUpperCase() !== 'IDR')
)) || false;

const matchesJobNo = (left: string, right: string) => (
  left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase()
);

const normalizeCostLabel = (value: string) => value.toLocaleLowerCase().replace(/[^a-z0-9]/g, '');

const costKeyForRecord = (record: JobCostRecord): CostKey => {
  const searchText = normalizeCostLabel(`${record.category} ${record.description}`);
  return [...COST_FIELDS]
    .sort((left, right) => normalizeCostLabel(right.label).length - normalizeCostLabel(left.label).length)
    .find((field) => searchText.includes(normalizeCostLabel(field.label)))?.key
    || 'unallocatedCost';
};

const toMonitoringRow = (
  job: Job,
  inputs: {
    invoices: Invoice[];
    debitNotes: DebitNote[];
    vendorBills: { jobNumber: string; amount: number }[];
    jobCosts: JobCostRecord[];
    quotations: { id: string; salesPic?: string }[];
  },
  overridesByJobNo: Map<string, MonitoringOverride>,
): MonitoringRow => {
  const jobInvoices = inputs.invoices.filter((invoice) => (
    invoice.jobId === job.id || matchesJobNo(invoice.jobNo, job.jobNo)
  ));
  const jobInvoiceIds = new Set(jobInvoices.map((invoice) => invoice.id));
  const jobDebitNotes = inputs.debitNotes.filter((note) => (
    matchesJobNo(note.jobNumber, job.jobNo) || jobInvoiceIds.has(note.invoiceId)
  ));
  const notesByInvoice = new Map<string, number>();
  for (const note of jobDebitNotes) {
    notesByInvoice.set(note.invoiceId, (notesByInvoice.get(note.invoiceId) || 0) + note.amount);
  }

  let incomeInvoice = 0;
  let incomeForeign = 0;
  for (const invoice of jobInvoices) {
    const baseIncome = Math.max(0, invoice.totalSelling - (notesByInvoice.get(invoice.id) || 0));
    if (isForeignInvoice(invoice)) incomeForeign += baseIncome;
    else incomeInvoice += baseIncome;
  }

  const jobCosts = inputs.jobCosts.filter((cost) => cost.job_id === job.id);
  const detailedCostTotal = jobCosts.reduce(
    (sum, cost) => sum + (cost.is_verified ? cost.actual_cost : cost.estimated_cost),
    0,
  );
  const hasCostDetails = jobCosts.length > 0 && (detailedCostTotal > 0 || jobCosts.some((cost) => cost.is_verified));
  const jobBills = inputs.vendorBills.filter((bill) => matchesJobNo(bill.jobNumber, job.jobNo));
  const totalCost = hasCostDetails
    ? detailedCostTotal
    : jobBills.length > 0
      ? jobBills.reduce((sum, bill) => sum + bill.amount, 0)
      : job.costingTotal;
  const quotation = inputs.quotations.find((item) => item.id === job.quotationId);
  const values = emptyValues();
  values.jobNo = job.jobNo;
  values.customerName = job.customerName;
  values.aeName = quotation?.salesPic || job.assignedPic || job.assignedSupport || '';
  values.incoterm = job.incoterm || '';
  values.pol = job.pol || job.origin || '';
  values.pod = job.pod || job.destination || '';
  values.etd = dateInputValue(job.etd || '');
  values.eta = dateInputValue(job.eta || '');
  values.vessel = job.carrierName || job.vesselOrFlight || '';
  if (hasCostDetails) {
    for (const cost of jobCosts) {
      const amount = cost.is_verified ? cost.actual_cost : cost.estimated_cost;
      const key = costKeyForRecord(cost);
      values.costs[key] += amount;
    }
  } else {
    values.costs.unallocatedCost = totalCost;
  }
  values.incomeInvoice = incomeInvoice;
  values.incomeDebitNote = jobDebitNotes.reduce((sum, note) => sum + note.amount, 0);
  values.incomeForeign = incomeForeign;
  values.ppn = jobInvoices.reduce((sum, invoice) => sum + invoice.taxAmount, 0);
  values.paid = jobInvoices.reduce((sum, invoice) => sum + invoice.totalPaid, 0);

  return {
    values,
    override: overridesByJobNo.get(job.jobNo.toLocaleLowerCase()) || null,
  };
};

type EditorState =
  | { kind: 'manual'; row: null }
  | { kind: 'edit'; row: MonitoringRow };

type ShipmentField = 'jobNo' | 'customerName' | 'aeName' | 'incoterm' | 'pol' | 'pod' | 'etd' | 'eta' | 'vessel';

export const BusinessMonitoringPage: React.FC = () => {
  const { role, jobs, invoices, debitNotes, vendorBills, quotations } = useAuth();
  const canEdit = role === 'bod';
  const [overrides, setOverrides] = useState<MonitoringOverride[]>([]);
  const [jobCostRecords, setJobCostRecords] = useState<JobCostRecord[]>([]);
  const [loadingOverrides, setLoadingOverrides] = useState(true);
  const [loadingJobCosts, setLoadingJobCosts] = useState(true);
  const [error, setError] = useState('');
  const [costDataError, setCostDataError] = useState('');
  const [success, setSuccess] = useState('');
  const [search, setSearch] = useState('');
  const [selectedAe, setSelectedAe] = useState('all');
  const [selectedYear, setSelectedYear] = useState('all');
  const [selectedMonth, setSelectedMonth] = useState('all');
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [draft, setDraft] = useState<MonitoringValues>(emptyValues);
  const [activeFormTab, setActiveFormTab] = useState(0);

  useEffect(() => {
    setLoadingOverrides(true);
    setError('');
    try {
      const saved = window.localStorage.getItem('hopelmar.business-monitoring.overrides');
      if (!saved) {
        setOverrides([]);
      } else {
        const savedValues: unknown = JSON.parse(saved);
        if (!Array.isArray(savedValues)) throw new Error('Data input harus berupa daftar.');
        const parsed = savedValues.map(normalizeOverride);
        if (parsed.some((item) => item === null)) {
          setError('Data input lokal Business Monitoring memiliki format yang tidak valid.');
        } else {
          setOverrides(parsed.filter((item): item is MonitoringOverride => item !== null));
        }
      }
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : String(loadError);
      setError(`Gagal memuat data input lokal Business Monitoring: ${message}`);
    } finally {
      setLoadingOverrides(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const loadJobCosts = async () => {
      setLoadingJobCosts(true);
      try {
        if (!isSupabaseConfigured) {
          setCostDataError('Supabase belum dikonfigurasi; rincian job_costs belum dapat dimuat.');
          return;
        }

        const { data, error: costsError } = await supabase
          .from('job_costs')
          .select('job_id, category, description, estimated_cost, actual_cost, is_verified');
        if (!active) return;
        if (costsError) {
          setCostDataError(`Gagal memuat rincian costing: ${costsError.message}`);
        } else {
          setJobCostRecords((data || []).map((record) => ({
            job_id: record.job_id,
            category: record.category || '',
            description: record.description || '',
            estimated_cost: Number(record.estimated_cost) || 0,
            actual_cost: Number(record.actual_cost) || 0,
            is_verified: Boolean(record.is_verified),
          })));
        }
      } catch (costsError) {
        if (active) {
          const message = costsError instanceof Error ? costsError.message : String(costsError);
          setCostDataError(`Gagal memuat rincian costing: ${message}`);
        }
      } finally {
        if (active) setLoadingJobCosts(false);
      }
    };

    void loadJobCosts();
    return () => {
      active = false;
    };
  }, []);

  const rows = useMemo(() => {
    const overridesByJobNo = new Map(
      overrides.map((item) => [item.job_no.toLocaleLowerCase(), item]),
    );
    const jobNumbers = new Set(jobs.map((job) => job.jobNo.toLocaleLowerCase()));
    const automaticRows = jobs.map((job) => toMonitoringRow(
      job,
      { invoices, debitNotes, vendorBills, jobCosts: jobCostRecords, quotations },
      overridesByJobNo,
    ));
    const manualRows = overrides
      .filter((item) => !jobNumbers.has(item.job_no.toLocaleLowerCase()))
      .map((item) => ({ values: item.data, override: item }));

    return [...automaticRows, ...manualRows].map((row) => ({
      ...row,
      values: row.override?.data || row.values,
    }));
  }, [jobs, invoices, debitNotes, vendorBills, jobCostRecords, quotations, overrides]);

  const aeNames = useMemo(() => Array.from(new Set(
    rows.map((row) => row.values.aeName.trim()).filter(Boolean),
  )).sort((a, b) => a.localeCompare(b)), [rows]);

  const filteredRows = rows.filter(({ values }) => {
    const query = search.trim().toLocaleLowerCase();
    const matchesSearch = !query
      || values.jobNo.toLocaleLowerCase().includes(query)
      || values.customerName.toLocaleLowerCase().includes(query);
    const matchesAe = selectedAe === 'all' || values.aeName === selectedAe;
    const date = values.etd || values.eta;
    const matchesYear = selectedYear === 'all' || date.slice(0, 4) === selectedYear;
    const matchesMonth = selectedMonth === 'all' || date.slice(5, 7) === selectedMonth;
    return matchesSearch && matchesAe && matchesYear && matchesMonth;
  });

  const totals = filteredRows.reduce((result, row) => {
    const rowTotals = calculateFinancials(row.values);
    result.totalCost += rowTotals.totalCost;
    result.totalIncome += rowTotals.totalIncome;
    result.grossProfit += rowTotals.grossProfit;
    return result;
  }, { totalCost: 0, totalIncome: 0, grossProfit: 0 });

  const openManualEntry = () => {
    setError('');
    setSuccess('');
    setDraft(emptyValues());
    setActiveFormTab(0);
    setEditor({ kind: 'manual', row: null });
  };

  const openEdit = (row: MonitoringRow) => {
    setError('');
    setSuccess('');
    setDraft({ ...row.values, costs: { ...row.values.costs } });
    setActiveFormTab(0);
    setEditor({ kind: 'edit', row });
  };

  const updateShipment = (field: ShipmentField, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
  };

  const updateCost = (field: CostKey, value: string) => {
    setDraft((current) => ({
      ...current,
      costs: { ...current.costs, [field]: Math.max(0, Number(value) || 0) },
    }));
  };

  const updateIncome = (field: 'incomeInvoice' | 'incomeDebitNote' | 'incomeForeign' | 'ppn' | 'paid', value: string) => {
    setDraft((current) => ({ ...current, [field]: Math.max(0, Number(value) || 0) }));
  };

  const saveOverride = (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (!canEdit) {
      setError('Hanya role BOD yang dapat menambah atau mengubah data Business Monitoring.');
      return;
    }
    if (!draft.jobNo.trim() || !draft.customerName.trim()) {
      setError('JO NO dan Customer Name wajib diisi.');
      setActiveFormTab(0);
      return;
    }

    const originalJobNo = editor?.kind === 'edit' ? editor.row.values.jobNo : '';
    const currentOverride = editor?.kind === 'edit' ? editor.row.override : null;
    const originalJob = jobs.find((job) => matchesJobNo(job.jobNo, originalJobNo));
    if (originalJob && !matchesJobNo(originalJob.jobNo, draft.jobNo)) {
      setError('JO NO yang terhubung ke Job Order tidak dapat diubah.');
      setActiveFormTab(0);
      return;
    }

    const matchingJob = jobs.find((job) => matchesJobNo(job.jobNo, draft.jobNo));
    if (matchingJob && !matchesJobNo(matchingJob.jobNo, originalJobNo)) {
      setError('JO NO tersebut sudah terhubung ke Job Order. Gunakan tombol Edit pada baris yang ada.');
      setActiveFormTab(0);
      return;
    }
    const matchingOverride = overrides.find((item) => (
      matchesJobNo(item.job_no, draft.jobNo)
      && (!currentOverride || !matchesJobNo(item.job_no, currentOverride.job_no))
    ));
    if (matchingOverride) {
      setError('JO NO tersebut sudah ada di input lokal Business Monitoring.');
      setActiveFormTab(0);
      return;
    }

    const normalizedDraft = { ...draft, jobNo: draft.jobNo.trim(), customerName: draft.customerName.trim() };
    const entryType = currentOverride?.entry_type
      || (editor?.kind === 'manual' ? 'manual' : 'edited');
    const savedOverride: MonitoringOverride = {
      job_no: normalizedDraft.jobNo,
      data: normalizedDraft,
      entry_type: entryType,
    };
    const nextOverrides = [
      ...overrides.filter((item) => (
        !matchesJobNo(item.job_no, savedOverride.job_no)
        && (!currentOverride || !matchesJobNo(item.job_no, currentOverride.job_no))
      )),
      savedOverride,
    ];
    try {
      window.localStorage.setItem('hopelmar.business-monitoring.overrides', JSON.stringify(nextOverrides));
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : String(saveError);
      setError(`Gagal menyimpan input Business Monitoring di browser ini: ${message}`);
      return;
    }
    setOverrides(nextOverrides);
    setEditor(null);
    setSuccess(`Data JO ${savedOverride.job_no} tersimpan lokal di browser ini.`);
  };

  const draftTotals = calculateFinancials(draft);

  const exportExcel = () => {
    const headers = [
      'JO NO',
      'Customer Name',
      'AE Name',
      'Incoterm',
      'POL',
      'POD',
      'ETD',
      'ETA',
      'Pelayaran',
      ...COST_FIELDS.map((field) => field.label),
      'Total Cost',
      'Invoice',
      'Debit Note',
      'Inv Foreign',
      'Total Income',
      'PPN',
      'Paid',
      'GP',
      '% Margin',
      'Note',
      'Data Source',
    ];
    const exportRows = filteredRows.map(({ values, override }) => {
      const rowTotals = calculateFinancials(values);
      return [
        values.jobNo,
        values.customerName,
        values.aeName,
        values.incoterm,
        values.pol,
        values.pod,
        values.etd,
        values.eta,
        values.vessel,
        ...COST_FIELDS.map((field) => values.costs[field.key]),
        rowTotals.totalCost,
        values.incomeInvoice,
        values.incomeDebitNote,
        values.incomeForeign,
        rowTotals.totalIncome,
        values.ppn,
        values.paid,
        rowTotals.grossProfit,
        `${rowTotals.margin.toFixed(2)}%`,
        values.note,
        override?.entry_type === 'manual'
          ? 'Manual'
          : override
            ? 'Edited by BOD'
            : 'Auto',
      ];
    });
    downloadBusinessMonitoringExcel(headers, exportRows);
  };

  const renderTextField = (field: ShipmentField, label: string, type: 'text' | 'date' = 'text') => (
    <label key={field} className="block space-y-1.5">
      <span className="text-xs font-semibold text-slate-600">{label}</span>
      <input
        required={field === 'jobNo' || field === 'customerName'}
        type={type}
        value={type === 'date' ? dateInputValue(draft[field]) : draft[field]}
        onChange={(event) => updateShipment(field, event.target.value)}
        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
      />
    </label>
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-blue-700">
            {role === 'bod' ? 'BOD · Management Report' : 'Accounting · Management Report'}
          </p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900">Business Monitoring</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            Rekap shipment, biaya, pendapatan, pembayaran, dan gross profit per Job Order.
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Input manual tersimpan di browser ini saja dan tidak disimpan ke database; ekspor .xlsx untuk membagikan rekap.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportExcel}
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-2.5 text-sm font-bold text-emerald-800 shadow-sm transition hover:bg-emerald-50"
          >
            <FileSpreadsheet className="h-4 w-4" /> Export Excel (.xlsx)
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={openManualEntry}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800"
            >
              <Plus className="h-4 w-4" /> Tambah Data Manual
            </button>
          )}
        </div>
      </header>

      {error && !editor && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {error}
        </div>
      )}
      {costDataError && (
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {costDataError} Nilai cost fallback dari vendor bills atau costing Job Order tetap ditampilkan.
        </div>
      )}
      {success && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {success}
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-3">
        {[
          { label: 'Total Cost', value: currency.format(totals.totalCost) },
          { label: 'Total Income', value: currency.format(totals.totalIncome) },
          { label: 'Gross Profit', value: currency.format(totals.grossProfit) },
        ].map((item) => (
          <div key={item.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">{item.label}</p>
            <p className="mt-2 text-xl font-black text-slate-900">{item.value}</p>
          </div>
        ))}
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari JO NO / Customer"
              className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500"
            />
          </label>
          <select value={selectedYear} onChange={(event) => setSelectedYear(event.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <option value="all">Semua Tahun</option>
            <option value="2025">2025</option>
            <option value="2026">2026</option>
          </select>
          <select value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <option value="all">Semua Bulan</option>
            {Array.from({ length: 12 }, (_, index) => {
              const value = String(index + 1).padStart(2, '0');
              return <option key={value} value={value}>{new Date(2024, index, 1).toLocaleDateString('id-ID', { month: 'long' })}</option>;
            })}
          </select>
          <select value={selectedAe} onChange={(event) => setSelectedAe(event.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <option value="all">Semua AE Name</option>
            {aeNames.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-100">
          <table className="min-w-[1550px] w-full border-collapse text-left text-xs">
            <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="sticky left-0 z-10 bg-slate-50 px-3 py-3">JO NO</th>
                <th className="px-3 py-3">Customer Name</th>
                <th className="px-3 py-3">AE Name</th>
                <th className="px-3 py-3">Incoterm</th>
                <th className="px-3 py-3">POL</th>
                <th className="px-3 py-3">POD</th>
                <th className="px-3 py-3">ETD</th>
                <th className="px-3 py-3">ETA</th>
                <th className="px-3 py-3">Pelayaran</th>
                <th className="px-3 py-3 text-right">Total Cost</th>
                <th className="px-3 py-3 text-right">Invoice</th>
                <th className="px-3 py-3 text-right">Debit Note</th>
                <th className="px-3 py-3 text-right">Inv Foreign</th>
                <th className="px-3 py-3 text-right">Total Income</th>
                <th className="px-3 py-3 text-right">PPN</th>
                <th className="px-3 py-3 text-right">Paid</th>
                <th className="px-3 py-3 text-right">GP</th>
                <th className="px-3 py-3 text-right">% Margin</th>
                <th className="px-3 py-3">Note</th>
                <th className="px-3 py-3">Sumber</th>
                {canEdit && <th className="sticky right-0 bg-slate-50 px-3 py-3 text-center">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loadingOverrides || loadingJobCosts ? (
                <tr><td colSpan={canEdit ? 21 : 20} className="px-4 py-10 text-center text-slate-500">Memuat data Business Monitoring...</td></tr>
              ) : filteredRows.length === 0 ? (
                <tr><td colSpan={canEdit ? 21 : 20} className="px-4 py-10 text-center text-slate-500">Tidak ada data untuk filter yang dipilih.</td></tr>
              ) : filteredRows.map(({ values, override }) => {
                const rowTotals = calculateFinancials(values);
                return (
                  <tr key={values.jobNo} className="align-top hover:bg-slate-50/70">
                    <td className="sticky left-0 z-[1] bg-white px-3 py-3 font-bold text-slate-900">{values.jobNo}</td>
                    <td className="max-w-48 px-3 py-3 font-medium text-slate-700">{values.customerName || '-'}</td>
                    <td className="px-3 py-3">{values.aeName || '-'}</td>
                    <td className="px-3 py-3">{values.incoterm || '-'}</td>
                    <td className="px-3 py-3">{values.pol || '-'}</td>
                    <td className="px-3 py-3">{values.pod || '-'}</td>
                    <td className="whitespace-nowrap px-3 py-3">{formatDate(values.etd)}</td>
                    <td className="whitespace-nowrap px-3 py-3">{formatDate(values.eta)}</td>
                    <td className="px-3 py-3">{values.vessel || '-'}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">{currency.format(rowTotals.totalCost)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">{currency.format(values.incomeInvoice)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">{currency.format(values.incomeDebitNote)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">{currency.format(values.incomeForeign)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-semibold">{currency.format(rowTotals.totalIncome)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">{currency.format(values.ppn)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">{currency.format(values.paid)}</td>
                    <td className={`whitespace-nowrap px-3 py-3 text-right font-bold ${rowTotals.grossProfit < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{currency.format(rowTotals.grossProfit)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">{rowTotals.margin.toFixed(2)}%</td>
                    <td className="max-w-52 whitespace-normal px-3 py-3">{values.note || '-'}</td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {override && (
                        <span className={`inline-flex rounded-full px-2 py-1 text-[10px] font-bold ${override.entry_type === 'manual' ? 'bg-violet-50 text-violet-700' : 'bg-amber-50 text-amber-700'}`}>
                          {override.entry_type === 'manual' ? 'Manual' : 'Edited by BOD'}
                        </span>
                      )}
                    </td>
                    {canEdit && (
                      <td className="sticky right-0 bg-white px-3 py-3 text-center">
                        <button
                          type="button"
                          onClick={() => openEdit({ values, override })}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-bold text-slate-700 hover:bg-slate-100"
                        >
                          <Pencil className="h-3 w-3" /> Edit
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-slate-500">
            Menampilkan {filteredRows.length} dari {rows.length} JO. Filter periode menggunakan ETD, lalu ETA jika ETD kosong.
        </p>
      </section>

      <Modal
        isOpen={Boolean(editor)}
        onClose={() => setEditor(null)}
        title={editor?.kind === 'manual' ? 'Tambah Data Manual' : `Edit Business Monitoring${draft.jobNo ? ` · ${draft.jobNo}` : ''}`}
        maxWidth="5xl"
      >
        {editor && (
          <form onSubmit={saveOverride} className="space-y-5">
            {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</div>}
            <div className="flex flex-wrap gap-2 border-b border-slate-100 pb-3">
              {['1. Info Shipment', '2. Rincian Cost', '3. Income & Profit'].map((label, index) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setActiveFormTab(index)}
                  className={`rounded-lg px-3 py-2 text-xs font-bold ${activeFormTab === index ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                >
                  {label}
                </button>
              ))}
            </div>

            {activeFormTab === 0 && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {renderTextField('jobNo', 'JO NO')}
                {renderTextField('customerName', 'Customer Name')}
                {renderTextField('aeName', 'AE Name')}
                {renderTextField('incoterm', 'Incoterm')}
                {renderTextField('pol', 'POL')}
                {renderTextField('pod', 'POD')}
                {renderTextField('etd', 'ETD', 'date')}
                {renderTextField('eta', 'ETA', 'date')}
                {renderTextField('vessel', 'Pelayaran')}
              </div>
            )}

            {activeFormTab === 1 && (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {COST_FIELDS.map((field) => (
                    <label key={field.key} className="block space-y-1.5">
                      <span className="text-xs font-semibold text-slate-600">{field.label}</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={draft.costs[field.key]}
                        onChange={(event) => updateCost(field.key, event.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      />
                    </label>
                  ))}
                </div>
                <div className="rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-3">
                  <p className="text-[10px] font-bold uppercase text-slate-500">Total Cost (otomatis)</p>
                  <p className="mt-1 font-bold text-slate-900">{currency.format(draftTotals.totalCost)}</p>
                </div>
              </div>
            )}

            {activeFormTab === 2 && (
              <div className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {([
                    ['incomeInvoice', 'Invoice'],
                    ['incomeDebitNote', 'Debit Note'],
                    ['incomeForeign', 'Inv Foreign'],
                    ['ppn', 'PPN'],
                    ['paid', 'Paid'],
                  ] as const).map(([field, label]) => (
                    <label key={field} className="block space-y-1.5">
                      <span className="text-xs font-semibold text-slate-600">{label}</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={draft[field]}
                        onChange={(event) => updateIncome(field, event.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                      />
                    </label>
                  ))}
                  <label className="block space-y-1.5 sm:col-span-2 lg:col-span-3">
                    <span className="text-xs font-semibold text-slate-600">Note</span>
                    <textarea
                      rows={3}
                      value={draft.note}
                      onChange={(event) => setDraft((current) => ({ ...current, note: event.target.value }))}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    />
                  </label>
                </div>
                <div className="grid gap-3 rounded-xl border border-blue-100 bg-blue-50/60 p-4 sm:grid-cols-2 xl:grid-cols-4">
                  <div><p className="text-[10px] font-bold uppercase text-slate-500">Total Cost</p><p className="mt-1 font-bold">{currency.format(draftTotals.totalCost)}</p></div>
                  <div><p className="text-[10px] font-bold uppercase text-slate-500">Total Income</p><p className="mt-1 font-bold">{currency.format(draftTotals.totalIncome)}</p></div>
                  <div><p className="text-[10px] font-bold uppercase text-slate-500">GP</p><p className={`mt-1 font-bold ${draftTotals.grossProfit < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{currency.format(draftTotals.grossProfit)}</p></div>
                  <div><p className="text-[10px] font-bold uppercase text-slate-500">% Margin</p><p className="mt-1 font-bold">{draftTotals.margin.toFixed(2)}%</p></div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={() => setActiveFormTab((current) => Math.max(0, current - 1))}
                disabled={activeFormTab === 0}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Kembali
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditor(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
                >
                  Batal
                </button>
                {activeFormTab < 2 ? (
                  <button
                    type="button"
                    onClick={() => setActiveFormTab((current) => Math.min(2, current + 1))}
                    className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-800"
                  >
                    Berikutnya
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                  Simpan Input
                  </button>
                )}
              </div>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
