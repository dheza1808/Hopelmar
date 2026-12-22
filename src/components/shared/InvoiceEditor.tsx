import React, { useMemo, useState } from 'react';
import { Plus, Printer, Trash2 } from 'lucide-react';
import type {
  BankAccountKey,
  CustomerAccount,
  Invoice,
  InvoiceCategorySection,
  InvoiceColumn,
  InvoiceInsurance,
  InvoiceLineRow,
  Job,
  PaymentMethod,
  Quotation,
} from '../../types';
import type { InvoiceDraftInput } from '../../context/AuthContext';
import { currencyOptions } from '../../lib/currencies';
import { printInvoiceDocument } from '../../lib/printDocument';
import {
  BANK_ACCOUNT_OPTIONS,
  addDaysToIsoDate,
  calculateInsuranceAmountIdr,
  calculateInvoiceLineAmountIdr,
  createDefaultInvoiceSections,
  createEmptyInvoiceLine,
  defaultInvoiceColumns,
  extractCreditTermDays,
  getBankAccountOption,
  getInvoiceSectionColumns,
  numberToIndonesianWords,
  toIsoDate,
} from '../../lib/invoiceHelpers';

const CATEGORY_SUGGESTIONS = [
  'AIR FREIGHT',
  'OCEAN FREIGHT',
  'EXWORK',
  'CUSTOM CLEARANCE',
  'CUSTOMS CLEARANCE',
  'TRUCKING',
  'HANDLING',
  'INSURANCE MIN $35',
];

type VatPreset = '0' | '1.1' | '11' | '12_dpp' | 'manual';

interface InvoiceEditorProps {
  job?: Job;
  customer?: CustomerAccount;
  quotation?: Quotation;
  customers?: CustomerAccount[];
  jobs?: Job[];
  existingInvoice?: Invoice;
  nextSequenceNumber: number;
  onSave: (draft: InvoiceDraftInput, selectedJobId?: string) => void;
  onCancel?: () => void;
}

export const InvoiceEditor: React.FC<InvoiceEditorProps> = ({
  job,
  customer,
  quotation,
  customers = [],
  jobs = [],
  existingInvoice,
  nextSequenceNumber,
  onSave,
  onCancel,
}) => {
  const todayIso = toIsoDate();
  const [selectedJobId, setSelectedJobId] = useState(job?.id || existingInvoice?.jobId || '');
  const activeJob = useMemo(
    () => job || jobs.find((j) => j.id === selectedJobId),
    [job, jobs, selectedJobId],
  );
  const [selectedCustomerId, setSelectedCustomerId] = useState(() => {
    if (customer?.id) return customer.id;
    const match = customers.find((c) => c.companyName === (existingInvoice?.customerName || job?.customerName));
    return match?.id || (existingInvoice?.customerName ? 'other' : customers[0]?.id || 'other');
  });
  const [manualBillTo, setManualBillTo] = useState(
    existingInvoice?.customerName || job?.customerName || (!customer && !job ? 'PT. MULTI SURYA TUNGGAL' : ''),
  );
  const activeCustomer = useMemo(
    () => customer || (selectedCustomerId !== 'other' ? customers.find((c) => c.id === selectedCustomerId) : undefined),
    [customer, customers, selectedCustomerId],
  );
  const resolvedBillTo = activeJob?.customerName
    || (selectedCustomerId === 'other' ? manualBillTo : activeCustomer?.companyName || manualBillTo);
  const termDays = extractCreditTermDays(activeCustomer?.creditTerms);

  const initialIssueDate = existingInvoice?.issueDate && /^\d{4}-\d{2}-\d{2}$/.test(existingInvoice.issueDate)
    ? existingInvoice.issueDate
    : todayIso;
  const initialDueDate = existingInvoice?.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(existingInvoice.dueDate)
    ? existingInvoice.dueDate
    : addDaysToIsoDate(initialIssueDate, termDays);

  const [invoiceNo, setInvoiceNo] = useState(
    existingInvoice?.invoiceNo
      || `HOL/INV/${todayIso.slice(2, 4)}/${String(nextSequenceNumber).padStart(3, '0')}`,
  );
  const [issueDate, setIssueDate] = useState(initialIssueDate);
  const [dueDate, setDueDate] = useState(initialDueDate);
  const [attn, setAttn] = useState(existingInvoice?.attn ?? customer?.contactPerson ?? (!job ? 'BAPAK RAGA' : ''));
  const [awbNo, setAwbNo] = useState(existingInvoice?.awbNo ?? job?.blNumber ?? (!job ? '160-14278950' : ''));
  const [pengajuanNo, setPengajuanNo] = useState(existingInvoice?.pengajuanNo ?? job?.pibAjuNo ?? (!job ? '000020HOP12920261124000430' : ''));
  const [referenceNote, setReferenceNote] = useState(existingInvoice?.referenceNote ?? (!job ? 'Demo shipment - full field preview' : ''));
  const [shipmentHeader, setShipmentHeader] = useState(
    existingInvoice?.shipmentHeader
      || (job
        ? `${(job.shipmentType || '').toUpperCase()}-${(job.serviceType || job.mode || '').toUpperCase()} . ${job.customerName.toUpperCase()} . ${(job.origin || '').toUpperCase()} - ${(job.destination || '').toUpperCase()}`
        : (!job ? 'IM-AIR FREIGHT 6 KG JAS . IPC INFORMATION SYSTEMS . NEW YORK - JAKARTA' : '')),
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    existingInvoice?.paymentMethod
      || (customer?.creditTerms?.toLowerCase().includes('cod') ? 'COD' : 'Kredit'),
  );
  const [bankAccountKey, setBankAccountKey] = useState<BankAccountKey>(
    existingInvoice?.bankAccountKey || 'mandiri_idr',
  );
  const [insurance, setInsurance] = useState<InvoiceInsurance>(() => ({
    enabled: existingInvoice?.insurance?.enabled ?? (!job ? true : false),
    currency: existingInvoice?.insurance?.currency ?? 'USD',
    minAmount: existingInvoice?.insurance?.minAmount ?? 35,
    tsiAmount: existingInvoice?.insurance?.tsiAmount ?? (!job ? 51637089.86 : 0),
    percentage: existingInvoice?.insurance?.percentage ?? 0.18,
    amountIdr: existingInvoice?.insurance?.amountIdr ?? (!job ? 750000 : 0),
  }));

  const [currencyRates, setCurrencyRates] = useState<Record<string, number>>(
    existingInvoice?.currencyRates || (!job ? { USD: 19000 } : { USD: 16000 }),
  );
  const [newKursCurrency, setNewKursCurrency] = useState('USD');
  const [newKursValue, setNewKursValue] = useState<number>(16000);

  const [sections, setSections] = useState<InvoiceCategorySection[]>(() => {
    if (existingInvoice?.sections && existingInvoice.sections.length > 0) {
      return existingInvoice.sections.map((sec) => ({
        ...sec,
        columns: getInvoiceSectionColumns(sec).map((col) => ({ ...col })),
        lines: sec.lines.map((line) => ({
          ...line,
          additionalFields: line.additionalFields ? { ...line.additionalFields } : undefined,
        })),
      }));
    }
    if (existingInvoice?.lineItems && existingInvoice.lineItems.length > 0) {
      return [
        {
          id: `sec-${Date.now()}`,
          title: job?.incoterm ? job.incoterm.toUpperCase() : 'CUSTOMS CLEARANCE',
          columns: defaultInvoiceColumns.map((col) => ({ ...col })),
          lines: existingInvoice.lineItems.map((item) => ({
            description: item.description,
            currency: 'IDR',
            exchangeRate: 1,
            unitPrice: item.amount,
            quantity: 1,
            amountIdr: item.amount,
          })),
        },
      ];
    }
    return createDefaultInvoiceSections(job, quotation);
  });

  const [vatPreset, setVatPreset] = useState<VatPreset>(() => {
    if (!existingInvoice && !job) return '1.1';
    if (!existingInvoice || !existingInvoice.taxAmount) return '0';
    if (existingInvoice.vatRate === 1.1) return '1.1';
    if (existingInvoice.vatRate === 11) return '11';
    if (existingInvoice.vatRate === 12) return '12_dpp';
    return 'manual';
  });
  const [manualVatTaxBase, setManualVatTaxBase] = useState<number>(existingInvoice?.vatTaxBase ?? existingInvoice?.subtotal ?? 0);
  const [manualVatAmount, setManualVatAmount] = useState<number>(existingInvoice?.taxAmount ?? 0);
  const [useStamp, setUseStamp] = useState<boolean>((existingInvoice?.stampFee ?? (!job ? 10000 : 0)) > 0);
  const [stampFee, setStampFee] = useState<number>(existingInvoice?.stampFee || 10000);
  const [customInWords, setCustomInWords] = useState<string>('');
  const [draggedColumn, setDraggedColumn] = useState<{ sectionId: string; columnId: string } | null>(null);
  const [dragOverColumnId, setDragOverColumnId] = useState<string | null>(null);

  const totalSales = useMemo(
    () => sections.reduce(
      (sum, section) => sum + section.lines.reduce((secSum, line) => secSum + (Number(line.amountIdr) || 0), 0),
      0,
    ) + (insurance.enabled ? (Number(insurance.amountIdr) || 0) : 0),
    [sections, insurance],
  );

  const computedVatTaxBase = useMemo(() => {
    if (vatPreset === '12_dpp') return Math.round((totalSales * 11 / 12) * 100) / 100;
    if (vatPreset === 'manual') return manualVatTaxBase;
    return totalSales;
  }, [vatPreset, totalSales, manualVatTaxBase]);

  const computedVatAmount = useMemo(() => {
    if (vatPreset === '0') return 0;
    if (vatPreset === '1.1') return Math.round(totalSales * 0.011 * 100) / 100;
    if (vatPreset === '11') return Math.round(totalSales * 0.11 * 100) / 100;
    if (vatPreset === '12_dpp') return Math.round(computedVatTaxBase * 0.12 * 100) / 100;
    return manualVatAmount;
  }, [vatPreset, totalSales, computedVatTaxBase, manualVatAmount]);

  const appliedStampFee = useStamp ? (Number(stampFee) || 0) : 0;
  const fullAmount = Math.round((totalSales + computedVatAmount + appliedStampFee) * 100) / 100;
  const generatedInWords = numberToIndonesianWords(fullAmount);

  const usedForeignCurrencies = useMemo(() => {
    const codes = new Set<string>(Object.keys(currencyRates));
    sections.forEach((sec) => {
      sec.lines.forEach((line) => {
        const code = (line.currency || 'IDR').toUpperCase();
        if (code && code !== 'IDR') codes.add(code);
      });
    });
    return Array.from(codes).filter((code) => code !== 'IDR');
  }, [sections, currencyRates]);

  const applyCurrencyRate = (code: string, rate: number) => {
    const upper = code.toUpperCase();
    if (upper === 'IDR') return;
    const validRate = Number.isFinite(rate) && rate > 0 ? rate : 1;
    const nextRates = { ...currencyRates, [upper]: validRate };
    setCurrencyRates(nextRates);
    setSections((prev) => prev.map((sec) => ({
      ...sec,
      lines: sec.lines.map((line) => {
        if ((line.currency || 'IDR').toUpperCase() !== upper) return line;
        const updated = { ...line, exchangeRate: validRate };
        return {
          ...updated,
          amountIdr: calculateInvoiceLineAmountIdr(updated, nextRates),
        };
      }),
    })));
  };

  const removeKursCurrency = (code: string) => {
    const next = { ...currencyRates };
    delete next[code];
    setCurrencyRates(next);
  };

  const updateSection = (sectionId: string, updater: (sec: InvoiceCategorySection) => InvoiceCategorySection) => {
    setSections((prev) => prev.map((sec) => (sec.id === sectionId ? updater(sec) : sec)));
  };

  const addSection = (title = 'KATEGORI BARU') => {
    setSections((prev) => [
      ...prev,
      {
        id: `sec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        columns: defaultInvoiceColumns.map((col) => ({ ...col })),
        lines: [createEmptyInvoiceLine('IDR', 1)],
      },
    ]);
  };

  const removeSection = (sectionId: string) => {
    if (sections.length <= 1) return;
    setSections((prev) => prev.filter((sec) => sec.id !== sectionId));
  };

  const addRow = (sectionId: string) => {
    updateSection(sectionId, (sec) => {
      const lastLine = sec.lines[sec.lines.length - 1];
      const defaultCurrency = lastLine?.currency || 'IDR';
      const defaultRate = defaultCurrency === 'IDR' ? 1 : (currencyRates[defaultCurrency] || lastLine?.exchangeRate || 1);
      return {
        ...sec,
        lines: [...sec.lines, createEmptyInvoiceLine(defaultCurrency, defaultRate)],
      };
    });
  };

  const removeRow = (sectionId: string, rowIndex: number) => {
    updateSection(sectionId, (sec) => ({
      ...sec,
      lines: sec.lines.filter((_, idx) => idx !== rowIndex),
    }));
  };

  const addColumn = (sectionId: string) => {
    updateSection(sectionId, (sec) => {
      const cols = getInvoiceSectionColumns(sec);
      const customCount = cols.filter((c) => !c.field).length + 1;
      const newCol: InvoiceColumn = {
        id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: `Kolom ${customCount}`,
      };
      return {
        ...sec,
        columns: [...cols, newCol],
      };
    });
  };

  const updateColumnLabel = (sectionId: string, columnId: string, label: string) => {
    updateSection(sectionId, (sec) => ({
      ...sec,
      columns: getInvoiceSectionColumns(sec).map((col) => (col.id === columnId ? { ...col, label } : col)),
    }));
  };

  const removeColumn = (sectionId: string, columnId: string) => {
    updateSection(sectionId, (sec) => ({
      ...sec,
      columns: getInvoiceSectionColumns(sec).filter((col) => col.id !== columnId),
    }));
  };

  const moveColumn = (sectionId: string, sourceId: string, targetId: string) => {
    updateSection(sectionId, (sec) => {
      const cols = [...getInvoiceSectionColumns(sec)];
      const sourceIndex = cols.findIndex((c) => c.id === sourceId);
      const targetIndex = cols.findIndex((c) => c.id === targetId);
      if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return sec;
      const [moved] = cols.splice(sourceIndex, 1);
      cols.splice(targetIndex, 0, moved);
      return { ...sec, columns: cols };
    });
  };

  const updateLineField = (
    sectionId: string,
    rowIndex: number,
    column: InvoiceColumn,
    rawValue: string,
  ) => {
    updateSection(sectionId, (sec) => ({
      ...sec,
      lines: sec.lines.map((line, idx) => {
        if (idx !== rowIndex) return line;
        if (!column.field) {
          return {
            ...line,
            additionalFields: { ...line.additionalFields, [column.id]: rawValue || null },
          };
        }

        const nextLine: InvoiceLineRow = { ...line };
        switch (column.field) {
          case 'description':
            nextLine.description = rawValue;
            return nextLine;
          case 'currency': {
            const code = rawValue.toUpperCase();
            nextLine.currency = code;
            const rate = code === 'IDR' ? 1 : (currencyRates[code] || (nextLine.exchangeRate > 1 ? nextLine.exchangeRate : 16000));
            nextLine.exchangeRate = rate;
            if (code !== 'IDR' && !currencyRates[code]) {
              setCurrencyRates((prev) => ({ ...prev, [code]: rate }));
            }
            nextLine.amountIdr = calculateInvoiceLineAmountIdr(nextLine, currencyRates);
            return nextLine;
          }
          case 'exchangeRate': {
            const rate = Number(rawValue);
            nextLine.exchangeRate = Number.isFinite(rate) ? rate : 0;
            nextLine.amountIdr = calculateInvoiceLineAmountIdr(nextLine, currencyRates);
            return nextLine;
          }
          case 'unitPrice': {
            const price = Number(rawValue);
            nextLine.unitPrice = Number.isFinite(price) ? price : 0;
            nextLine.amountIdr = calculateInvoiceLineAmountIdr(nextLine, currencyRates);
            return nextLine;
          }
          case 'quantity': {
            nextLine.quantity = rawValue;
            nextLine.amountIdr = calculateInvoiceLineAmountIdr(nextLine, currencyRates);
            return nextLine;
          }
          case 'amountIdr': {
            const amount = Number(rawValue);
            nextLine.amountIdr = Number.isFinite(amount) ? amount : 0;
            return nextLine;
          }
        }
      }),
    }));
  };

  const buildDraftPayload = (): InvoiceDraftInput => {
    const activeRates: Record<string, number> = {};
    usedForeignCurrencies.forEach((code) => {
      if (currencyRates[code] && currencyRates[code] > 0) {
        activeRates[code] = currencyRates[code];
      }
    });

    return {
      customerName: resolvedBillTo.trim(),
      jobNo: activeJob?.jobNo || existingInvoice?.jobNo || 'MANUAL',
      invoiceNo,
      issueDate,
      dueDate,
      attn,
      awbNo,
      pengajuanNo,
      referenceNote,
      shipmentHeader,
      currencyRates: activeRates,
      sections,
      insurance: insurance.enabled ? insurance : undefined,
      bankAccountKey,
      subtotal: totalSales,
      vatTaxBase: computedVatTaxBase,
      vatRate: vatPreset === '1.1' ? 1.1 : vatPreset === '11' ? 11 : vatPreset === '12_dpp' ? 12 : 0,
      taxAmount: computedVatAmount,
      stampFee: appliedStampFee,
      totalSelling: fullAmount,
      inWords: customInWords.trim() || generatedInWords,
      paymentMethod,
    };
  };

  const handlePreviewPrint = () => {
    const draft = buildDraftPayload();
    const previewInvoice: Invoice = {
      id: existingInvoice?.id || 'preview',
      jobId: activeJob?.id || existingInvoice?.jobId || '',
      invoiceNo: draft.invoiceNo || invoiceNo,
      jobNo: draft.jobNo || 'MANUAL',
      customerName: draft.customerName || 'CUSTOMER',
      totalSelling: draft.totalSelling ?? fullAmount,
      totalPaid: existingInvoice?.totalPaid ?? 0,
      outstandingBalance: draft.totalSelling ?? fullAmount,
      issueDate: draft.issueDate || issueDate,
      dueDate: draft.dueDate || dueDate,
      subtotal: draft.subtotal ?? totalSales,
      taxAmount: draft.taxAmount ?? computedVatAmount,
      vatTaxBase: draft.vatTaxBase,
      vatRate: draft.vatRate,
      stampFee: draft.stampFee,
      inWords: draft.inWords,
      attn: draft.attn,
      awbNo: draft.awbNo,
      pengajuanNo: draft.pengajuanNo,
      referenceNote: draft.referenceNote,
      shipmentHeader: draft.shipmentHeader,
      currencyRates: draft.currencyRates,
      sections: draft.sections,
      insurance: draft.insurance,
      bankAccountKey: draft.bankAccountKey,
      status: existingInvoice?.status || 'unpaid',
      deliveryStatus: existingInvoice?.deliveryStatus || 'draft',
      paymentMethod,
    };
    printInvoiceDocument(previewInvoice, activeCustomer, activeJob);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    onSave(buildDraftPayload(), activeJob?.id || undefined);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5 text-xs">
      {/* Header Metadata (FM-706-1) */}
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="font-semibold text-slate-700">
          No. Invoice
          <input
            required
            value={invoiceNo}
            onChange={(e) => setInvoiceNo(e.target.value)}
            placeholder="HOL/INV/26/657"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
          />
        </label>
        <label className="font-semibold text-slate-700">
          Tanggal Dibuat (Date)
          <input
            required
            type="date"
            value={issueDate}
            onChange={(e) => {
              const nextIssue = e.target.value;
              setIssueDate(nextIssue);
              if (!existingInvoice) {
                setDueDate(addDaysToIsoDate(nextIssue, termDays));
              }
            }}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          />
        </label>
        <label className="font-semibold text-slate-700">
          Jatuh Tempo (Due Date)
          <input
            required
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          />
        </label>
        <label className="font-semibold text-slate-700">
          Metode Pembayaran
          <select
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="Kredit">Kredit</option>
            <option value="COD">COD</option>
          </select>
        </label>
        {!existingInvoice && !job && jobs.length > 0 && (
          <label className="font-semibold text-slate-700 sm:col-span-2">
            Hubungkan ke Job (opsional)
            <select
              value={selectedJobId}
              onChange={(e) => {
                const nextJobId = e.target.value;
                setSelectedJobId(nextJobId);
                const picked = jobs.find((j) => j.id === nextJobId);
                if (picked) {
                  const pickedCust = customers.find((c) => c.id === picked.customerId || c.companyName === picked.customerName);
                  setSelectedCustomerId(pickedCust?.id || 'other');
                  setManualBillTo(picked.customerName);
                  setAttn(pickedCust?.contactPerson || '');
                  setAwbNo(picked.blNumber || '');
                  setPengajuanNo(picked.pibAjuNo || '');
                  setShipmentHeader(`${(picked.shipmentType || '').toUpperCase()}-${(picked.serviceType || picked.mode || '').toUpperCase()} . ${picked.customerName.toUpperCase()} . ${(picked.origin || '').toUpperCase()} - ${(picked.destination || '').toUpperCase()}`);
                  setSections(createDefaultInvoiceSections(picked));
                }
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">Input Invoice Manual (tanpa pilih job)</option>
              {jobs.filter((j) => j.workflowStage === 'ready_for_invoice').map((j) => (
                <option key={j.id} value={j.id}>{j.jobNo} · {j.customerName} (Siap ditagih)</option>
              ))}
            </select>
          </label>
        )}
        <div className="font-semibold text-slate-700">
          Bill To (Customer)
          {existingInvoice || activeJob ? (
            <input
              readOnly
              value={resolvedBillTo || '-'}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-700"
            />
          ) : (
            <div className="mt-1 space-y-1.5">
              <select
                value={selectedCustomerId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setSelectedCustomerId(cid);
                  const picked = customers.find((c) => c.id === cid);
                  if (picked) {
                    setAttn(picked.contactPerson || '');
                    setPaymentMethod(picked.creditTerms.toLowerCase().includes('cod') ? 'COD' : 'Kredit');
                    setDueDate(addDaysToIsoDate(issueDate, extractCreditTermDays(picked.creditTerms)));
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.companyName}</option>
                ))}
                <option value="other">Lainnya (ketik manual)</option>
              </select>
              {selectedCustomerId === 'other' && (
                <input
                  required
                  value={manualBillTo}
                  onChange={(e) => setManualBillTo(e.target.value)}
                  placeholder="Nama PT / Customer..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              )}
            </div>
          )}
        </div>
        <label className="font-semibold text-slate-700">
          ATTN (PIC Customer)
          <input
            value={attn}
            onChange={(e) => setAttn(e.target.value)}
            placeholder="BAPAK / IBU ..."
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          />
        </label>
        <label className="font-semibold text-slate-700">
          AWB / BL No.
          <input
            value={awbNo}
            onChange={(e) => setAwbNo(e.target.value)}
            placeholder="160-14278950"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          />
        </label>
        <label className="font-semibold text-slate-700">
          No. PENGAJUAN
          <input
            value={pengajuanNo}
            onChange={(e) => setPengajuanNo(e.target.value)}
            placeholder="000020HOP..."
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          />
        </label>
        <label className="font-semibold text-slate-700 sm:col-span-2 lg:col-span-3">
          Judul Pengiriman / Banner Tabel
          <input
            value={shipmentHeader}
            onChange={(e) => setShipmentHeader(e.target.value)}
            placeholder="IM-AIR FREIGHT 6 KG JAS . PT CUSTOMER . NEW YORK - JAKARTA"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
          />
        </label>
        <label className="font-semibold text-slate-700">
          Catatan Referensi (opsional)
          <input
            value={referenceNote}
            onChange={(e) => setReferenceNote(e.target.value)}
            placeholder="Opsional"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          />
        </label>
        <label className="font-semibold text-slate-700 sm:col-span-2">
          Rekening Bank Perusahaan (untuk Cetak PDF)
          <select
            value={bankAccountKey}
            onChange={(e) => setBankAccountKey(e.target.value as BankAccountKey)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
          >
            {BANK_ACCOUNT_OPTIONS.map((opt) => (
              <option key={opt.key} value={opt.key}>{opt.label}</option>
            ))}
          </select>
          {(() => {
            const selectedBank = getBankAccountOption(bankAccountKey);
            return (
              <p className="mt-1 text-[11px] font-normal text-slate-500">
                Dicetak di invoice: <span className="font-semibold text-slate-700">{selectedBank.bankName}</span> • No. Rek <span className="font-semibold text-slate-700">{selectedBank.accountNo}</span> ({selectedBank.currency}) • SWIFT <span className="font-semibold text-slate-700">{selectedBank.swiftCode}</span>
              </p>
            );
          })()}
        </label>
      </div>

      {/* Kurs Currency -> IDR Manager */}
      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-bold text-slate-900">Kurs Mata Uang ke IDR</p>
            <p className="text-[11px] text-slate-600">
              Tambahkan kurs mata uang asing (mis. USD → IDR = 19.000). Memilih currency pada baris tabel akan otomatis menghitung Amount (IDR).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Tambah kurs mata uang"
              value={newKursCurrency}
              onChange={(e) => setNewKursCurrency(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
            >
              {currencyOptions.filter((c) => c.code !== 'IDR').map((c) => (
                <option key={c.code} value={c.code}>{c.code} — {c.label}</option>
              ))}
            </select>
            <input
              aria-label="Nilai kurs ke IDR"
              type="number"
              min="1"
              step="any"
              value={newKursValue || ''}
              onChange={(e) => setNewKursValue(Number(e.target.value))}
              placeholder="19000"
              className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
            />
            <button
              type="button"
              onClick={() => applyCurrencyRate(newKursCurrency, newKursValue)}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
            >
              <Plus className="h-3.5 w-3.5" /> Terapkan Kurs
            </button>
          </div>
        </div>
        {Object.keys(currencyRates).length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {Object.entries(currencyRates).map(([code, rate]) => (
              <div key={code} className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-white px-2.5 py-1">
                <span className="font-bold text-slate-800">KURS {code} - IDR:</span>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={rate}
                  onChange={(e) => applyCurrencyRate(code, Number(e.target.value))}
                  className="w-24 rounded border border-slate-200 px-1.5 py-0.5 text-right font-mono font-bold text-slate-900"
                />
                <button
                  type="button"
                  onClick={() => removeKursCurrency(code)}
                  className="font-bold text-rose-600 hover:text-rose-800"
                  title="Hapus kurs"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Category Sections (Quotation-style tables) */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-slate-900">Tabel Rincian Biaya (Kategori Manual)</h4>
            <p className="text-[11px] text-slate-500">
              Ketik nama kategori (mis. AIR FREIGHT, EXWORK, CUSTOM CLEARANCE), lalu tambah/ubah/geser kolom &amp; baris seperti Quotation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => addSection()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" /> Tambah Kategori
            </button>
          </div>
        </div>

        <datalist id="invoice-category-suggestions">
          {CATEGORY_SUGGESTIONS.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>

        {sections.map((section) => {
          const columns = getInvoiceSectionColumns(section);
          return (
            <section key={section.id} className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-1 items-center gap-2 min-w-[200px]">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Kategori:</span>
                  <input
                    list="invoice-category-suggestions"
                    aria-label="Judul kategori invoice"
                    value={section.title}
                    onChange={(e) => updateSection(section.id, (sec) => ({ ...sec, title: e.target.value }))}
                    placeholder="Kosongkan atau ketik kategori (mis. Exwork, Handling Origin)"
                    className="w-full max-w-xs rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-bold text-slate-900"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => addRow(section.id)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                  >
                    + Tambah baris
                  </button>
                  <button
                    type="button"
                    onClick={() => addColumn(section.id)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                  >
                    + Tambah kolom
                  </button>
                  {sections.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeSection(section.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3 w-3" /> Hapus Kategori
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table
                  className="w-full text-left text-[11px]"
                  style={{ minWidth: `${Math.max(880, columns.length * 130 + 60)}px` }}
                >
                  <thead className="bg-slate-100 text-slate-700">
                    <tr>
                      {columns.map((column) => (
                        <th
                          key={column.id}
                          className={`px-2 py-2 ${dragOverColumnId === column.id ? 'bg-blue-100' : ''}`}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            setDragOverColumnId(column.id);
                          }}
                          onDragLeave={() => setDragOverColumnId(null)}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (draggedColumn?.sectionId === section.id) {
                              moveColumn(section.id, draggedColumn.columnId, column.id);
                            }
                            setDraggedColumn(null);
                            setDragOverColumnId(null);
                          }}
                        >
                          <div className="flex items-center gap-1">
                            <span
                              draggable
                              role="button"
                              title="Tarik untuk memindahkan kolom"
                              onDragStart={(e) => {
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', column.id);
                                setDraggedColumn({ sectionId: section.id, columnId: column.id });
                              }}
                              onDragEnd={() => {
                                setDraggedColumn(null);
                                setDragOverColumnId(null);
                              }}
                              className="cursor-grab select-none px-0.5 text-slate-400 active:cursor-grabbing"
                            >
                              ⠿
                            </span>
                            <input
                              value={column.label}
                              onChange={(e) => updateColumnLabel(section.id, column.id, e.target.value)}
                              className="w-full min-w-16 rounded border border-transparent bg-transparent px-1 py-0.5 font-bold focus:border-slate-300 focus:bg-white focus:outline-none"
                            />
                            {columns.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeColumn(section.id, column.id)}
                                className="rounded px-1 font-bold text-red-700 hover:bg-red-50"
                                title="Hapus kolom"
                              >
                                ×
                              </button>
                            )}
                          </div>
                        </th>
                      ))}
                      <th className="w-10 px-2 py-2" aria-label="Aksi" />
                    </tr>
                  </thead>
                  <tbody>
                    {section.lines.map((line, rowIndex) => (
                      <tr key={`${section.id}-${rowIndex}`} className="border-t border-slate-200">
                        {columns.map((column) => (
                          <td key={column.id} className="p-1.5">
                            {column.field === 'currency' ? (
                              <select
                                value={line.currency || 'IDR'}
                                onChange={(e) => updateLineField(section.id, rowIndex, column, e.target.value)}
                                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-semibold"
                              >
                                {currencyOptions.map((c) => (
                                  <option key={c.code} value={c.code}>{c.code}</option>
                                ))}
                              </select>
                            ) : column.field === 'exchangeRate' ? (
                              <input
                                type="number"
                                min="0"
                                step="any"
                                disabled={(line.currency || 'IDR').toUpperCase() === 'IDR'}
                                value={(line.currency || 'IDR').toUpperCase() === 'IDR' ? 1 : line.exchangeRate}
                                onChange={(e) => updateLineField(section.id, rowIndex, column, e.target.value)}
                                className="w-full rounded border border-slate-300 px-2 py-1.5 text-right font-mono disabled:bg-slate-100 disabled:text-slate-400"
                              />
                            ) : column.field === 'unitPrice' ? (
                              <input
                                type="number"
                                step="any"
                                value={line.unitPrice || ''}
                                onChange={(e) => updateLineField(section.id, rowIndex, column, e.target.value)}
                                placeholder="0"
                                className="w-full rounded border border-slate-300 px-2 py-1.5 text-right font-mono"
                              />
                            ) : column.field === 'quantity' ? (
                              <input
                                type="text"
                                value={line.quantity ?? 1}
                                onChange={(e) => updateLineField(section.id, rowIndex, column, e.target.value)}
                                placeholder="1 atau 0.18%"
                                className="w-full rounded border border-slate-300 px-2 py-1.5 text-right font-mono"
                              />
                            ) : column.field === 'amountIdr' ? (
                              <input
                                type="number"
                                step="any"
                                value={line.amountIdr || ''}
                                onChange={(e) => updateLineField(section.id, rowIndex, column, e.target.value)}
                                placeholder="0"
                                className="w-full rounded border border-slate-300 bg-emerald-50/40 px-2 py-1.5 text-right font-mono font-bold text-slate-900"
                              />
                            ) : column.field === 'description' ? (
                              <input
                                type="text"
                                value={line.description}
                                onChange={(e) => updateLineField(section.id, rowIndex, column, e.target.value)}
                                placeholder="Deskripsi biaya..."
                                className="w-full rounded border border-slate-300 px-2 py-1.5"
                              />
                            ) : (
                              <input
                                type="text"
                                value={String(line.additionalFields?.[column.id] ?? '')}
                                onChange={(e) => updateLineField(section.id, rowIndex, column, e.target.value)}
                                className="w-full rounded border border-slate-300 px-2 py-1.5"
                              />
                            )}
                          </td>
                        ))}
                        <td className="p-1.5 text-center">
                          <button
                            type="button"
                            disabled={section.lines.length <= 1}
                            onClick={() => removeRow(section.id, rowIndex)}
                            className="rounded px-2 py-1 font-bold text-red-700 hover:bg-red-50 disabled:opacity-30"
                            title="Hapus baris"
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </div>

      {/* Insurance Section */}
      <div className="rounded-xl border border-slate-300 bg-slate-100/80 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 font-bold text-slate-900">
            <input
              type="checkbox"
              checked={insurance.enabled}
              onChange={(e) => {
                const enabled = e.target.checked;
                setInsurance((prev) => ({
                  ...prev,
                  enabled,
                  amountIdr: enabled && prev.amountIdr <= 0
                    ? calculateInsuranceAmountIdr(prev, currencyRates)
                    : prev.amountIdr,
                }));
              }}
            />
            <span>Tambahan Asuransi (Insurance)</span>
          </label>
          <span className="text-[11px] text-slate-500">
            Baris asuransi diblok di bawah rincian biaya dan otomatis dijumlahkan ke Total Sales.
          </span>
        </div>
        {insurance.enabled && (
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            <label className="font-semibold text-slate-700">
              Mata Uang Min.
              <select
                value={insurance.currency}
                onChange={(e) => {
                  const currency = e.target.value;
                  setInsurance((prev) => {
                    const next = { ...prev, currency };
                    return { ...next, amountIdr: calculateInsuranceAmountIdr(next, currencyRates) };
                  });
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="USD">USD — US Dollar</option>
                <option value="IDR">IDR — Indonesian Rupiah</option>
                {currencyOptions
                  .filter((c) => c.code !== 'USD' && c.code !== 'IDR')
                  .map((c) => (
                    <option key={c.code} value={c.code}>{c.code} — {c.label}</option>
                  ))}
              </select>
            </label>
            <label className="font-semibold text-slate-700">
              Nominal Minimal ({insurance.currency})
              <input
                type="number"
                min="0"
                step="any"
                value={insurance.minAmount}
                onChange={(e) => {
                  const minAmount = Number(e.target.value) || 0;
                  setInsurance((prev) => {
                    const next = { ...prev, minAmount };
                    return { ...next, amountIdr: calculateInsuranceAmountIdr(next, currencyRates) };
                  });
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono text-xs"
              />
            </label>
            <label className="font-semibold text-slate-700">
              Nilai Barang / TSI (IDR)
              <input
                type="number"
                min="0"
                step="any"
                value={insurance.tsiAmount || ''}
                onChange={(e) => {
                  const tsiAmount = Number(e.target.value) || 0;
                  setInsurance((prev) => {
                    const next = { ...prev, tsiAmount };
                    return { ...next, amountIdr: calculateInsuranceAmountIdr(next, currencyRates) };
                  });
                }}
                placeholder="Opsional, misal 51637089.86"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono text-xs"
              />
            </label>
            <label className="font-semibold text-slate-700">
              Persentase Pengali (%)
              <input
                type="number"
                min="0"
                step="any"
                value={insurance.percentage}
                onChange={(e) => {
                  const percentage = Number(e.target.value) || 0;
                  setInsurance((prev) => {
                    const next = { ...prev, percentage };
                    return { ...next, amountIdr: calculateInsuranceAmountIdr(next, currencyRates) };
                  });
                }}
                placeholder="0.15 atau 0.18"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono text-xs"
              />
            </label>
            <label className="font-semibold text-slate-700">
              Amount Asuransi (IDR)
              <input
                type="number"
                min="0"
                step="any"
                value={insurance.amountIdr || ''}
                onChange={(e) => setInsurance((prev) => ({ ...prev, amountIdr: Number(e.target.value) || 0 }))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-emerald-50/50 px-2.5 py-1.5 text-right font-mono text-xs font-bold text-slate-900"
              />
            </label>
          </div>
        )}
      </div>

      {/* Summary & Tax / Stamp */}
      <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 md:grid-cols-2">
        <div className="space-y-2">
          <label className="block font-semibold text-slate-700">
            In Words (Terbilang)
            <textarea
              rows={3}
              value={customInWords}
              onChange={(e) => setCustomInWords(e.target.value)}
              placeholder={generatedInWords}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs italic"
            />
          </label>
          <p className="text-[10px] text-slate-500">Kosongkan untuk menggunakan terbilang otomatis: <strong>{generatedInWords}</strong></p>
        </div>
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-600">Total Sales</span>
            <strong className="font-mono text-sm text-slate-900">Rp {totalSales.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="font-semibold text-slate-600">
              Skema PPN / VAT
              <select
                value={vatPreset}
                onChange={(e) => setVatPreset(e.target.value as VatPreset)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
              >
                <option value="0">Tanpa VAT (0%)</option>
                <option value="1.1">VAT 1.1% (Freight Forwarding)</option>
                <option value="11">VAT 11%</option>
                <option value="12_dpp">VAT 12% × DPP (11/12)</option>
                <option value="manual">Manual</option>
              </select>
            </label>
            <div className="flex flex-col justify-end">
              <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={useStamp}
                  onChange={(e) => setUseStamp(e.target.checked)}
                />
                <span>STAMP 10000</span>
                {useStamp && (
                  <input
                    type="number"
                    min="0"
                    value={stampFee}
                    onChange={(e) => setStampFee(Number(e.target.value))}
                    className="ml-auto w-20 rounded border border-slate-300 px-1.5 py-0.5 text-right font-mono text-xs"
                  />
                )}
              </label>
            </div>
          </div>
          {vatPreset === 'manual' && (
            <div className="grid grid-cols-2 gap-2">
              <label className="font-semibold text-slate-600">
                VAT Tax Base (DPP)
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={manualVatTaxBase}
                  onChange={(e) => setManualVatTaxBase(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-mono"
                />
              </label>
              <label className="font-semibold text-slate-600">
                Nominal VAT
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={manualVatAmount}
                  onChange={(e) => setManualVatAmount(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-mono"
                />
              </label>
            </div>
          )}
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>VAT Tax Base</span>
            <span className="font-mono">Rp {computedVatTaxBase.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>VAT</span>
            <span className="font-mono">Rp {computedVatAmount.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
          <div className="flex items-center justify-between border-t border-slate-300 pt-2 text-sm">
            <span className="font-black text-slate-900">FULL AMOUNT</span>
            <strong className="font-mono text-base font-black text-red-700">
              Rp {fullAmount.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </strong>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3">
        <button
          type="button"
          onClick={handlePreviewPrint}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
        >
          <Printer className="h-3.5 w-3.5" /> Preview / Cetak PDF
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Batal
          </button>
        )}
        <button
          type="submit"
          className="rounded-lg bg-red-700 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-red-800"
        >
          {existingInvoice ? 'Simpan Perubahan Invoice' : 'Terbitkan Invoice'}
        </button>
      </div>
    </form>
  );
};
