import * as XLSX from 'xlsx';
import type { ContainerDeposit, DebitNote, Invoice, Job } from '../types';

export interface OutstandingMonitoringRow {
  no: number;
  customerName: string;
  invoiceNo: string;
  ajuNumber: string;
  invoiceIdr: number;
  debitNoteIdr: number;
  billingTotalIdr: number;
  billingDate: string;
  billingReceivedDate: string;
  termValue: number | string;
  termUnit: string;
  dueDate: string;
  paidDate: string;
  notes: string;
}

const parseTermParts = (rawTerm: string): { value: number | string; unit: string } => {
  const trimmed = (rawTerm || '').trim();
  if (!trimmed) return { value: '', unit: '' };
  const match = trimmed.match(/^(\d+)\s*(.*)$/);
  if (match) {
    return {
      value: Number(match[1]),
      unit: match[2].trim() || 'Hari',
    };
  }
  return { value: trimmed, unit: '' };
};

export const computeInvoiceMonitoringBreakdown = (
  invoice: Invoice,
  debitNotes: DebitNote[],
  jobs: Job[],
): { ajuNumber: string; invoiceIdr: number; debitNoteIdr: number; billingTotalIdr: number } => {
  const linkedJob = jobs.find((j) => j.id === invoice.jobId || j.jobNo === invoice.jobNo);
  const ajuNumber = invoice.pengajuanNo || linkedJob?.pibAjuNo || '';
  const linkedDn = debitNotes.filter(
    (dn) => dn.invoiceNumber === invoice.invoiceNo || (dn.jobNumber && dn.jobNumber === invoice.jobNo),
  );
  const debitNoteIdr = linkedDn.reduce((sum, dn) => sum + (Number(dn.amount) || 0), 0);
  const invoiceIdr = Number(invoice.totalSelling) || 0;
  return {
    ajuNumber,
    invoiceIdr,
    debitNoteIdr,
    billingTotalIdr: invoiceIdr + debitNoteIdr,
  };
};

export const exportOutstandingMonitoringExcel = ({
  invoices,
  debitNotes,
  jobs,
  containerDeposits,
  sheetYearLabel = String(new Date().getFullYear()),
}: {
  invoices: Invoice[];
  debitNotes: DebitNote[];
  jobs: Job[];
  containerDeposits: ContainerDeposit[];
  sheetYearLabel?: string;
}) => {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Outstanding & Paid (matching OUTSTANDING MONITORING.xlsx -> '2025')
  const rows: (string | number)[][] = [
    ['OUTSTANDING MONITORING'],
    ['HOPELMAR Logistics'],
    [
      'No',
      'CUSTOMER NAME',
      'INVOICE NUMBER',
      'AJU NUMBER',
      'INVOICE\nIDR',
      'DEBIT NOTE\nIDR',
      'BILLING\nTOTAL IDR',
      'BILLING\nDATE',
      'BILLING\nRECEIVED DATE',
      'TERM OF\nPAYMENT',
      '',
      'DUE\nDATE',
      'PAID\nDATE',
      'NOTES',
    ],
  ];

  let totalInv = 0;
  let totalDn = 0;
  let totalBilling = 0;

  invoices.forEach((invoice, idx) => {
    const breakdown = computeInvoiceMonitoringBreakdown(invoice, debitNotes, jobs);
    const term = parseTermParts(invoice.paymentTerms || invoice.paymentMethod || '');
    totalInv += breakdown.invoiceIdr;
    totalDn += breakdown.debitNoteIdr;
    totalBilling += breakdown.billingTotalIdr;

    rows.push([
      idx + 1,
      invoice.customerName,
      invoice.invoiceNo,
      breakdown.ajuNumber,
      breakdown.invoiceIdr,
      breakdown.debitNoteIdr,
      breakdown.billingTotalIdr,
      invoice.sentDate || invoice.issueDate || '',
      invoice.billingReceivedDate || '',
      term.value,
      term.unit,
      invoice.dueDate || '',
      invoice.paidDate || '',
      invoice.paymentNotes || '',
    ]);
  });

  rows.push([
    '',
    'TOTAL',
    '',
    '',
    totalInv,
    totalDn,
    totalBilling,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
  ]);

  const wsMonitoring = XLSX.utils.aoa_to_sheet(rows);
  wsMonitoring['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 13 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 13 } },
    { s: { r: 2, c: 9 }, e: { r: 2, c: 10 } },
  ];
  wsMonitoring['!cols'] = [
    { wch: 5 },
    { wch: 36 },
    { wch: 18 },
    { wch: 28 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
    { wch: 14 },
    { wch: 16 },
    { wch: 8 },
    { wch: 8 },
    { wch: 14 },
    { wch: 14 },
    { wch: 24 },
  ];

  // Number format for currency columns (E, F, G)
  const dataStartRow = 4; // 1-indexed
  const totalRowIdx = rows.length;
  for (let r = dataStartRow; r <= totalRowIdx; r += 1) {
    ['E', 'F', 'G'].forEach((col) => {
      const ref = `${col}${r}`;
      if (wsMonitoring[ref] && typeof wsMonitoring[ref].v === 'number') {
        wsMonitoring[ref].z = '#,##0.00';
      }
    });
  }

  XLSX.utils.book_append_sheet(wb, wsMonitoring, sheetYearLabel);

  // Sheet 2: Jaminan Kon (matching OUTSTANDING MONITORING.xlsx -> 'Jaminan Kon')
  const depositRows: (string | number)[][] = [
    ['', 'NAMA PERUSAHAAN', 'PELAYARAN', 'ETA', 'NO AJU', 'JAMINAN', 'KET', 'STATUS'],
  ];

  let totalDeposit = 0;
  containerDeposits.forEach((dep) => {
    totalDeposit += Number(dep.amount) || 0;
    depositRows.push([
      dep.containerSize || dep.containerOrBlNo || '',
      dep.customerName,
      dep.shippingLine || '',
      dep.eta || '',
      dep.ajuNumber || dep.jobNo || '',
      Number(dep.amount) || 0,
      dep.remarks || dep.notes || '',
      dep.status === 'Selesai/Kembali' ? 'LUNAS' : 'BELUM SELESAI',
    ]);
  });

  depositRows.push(['', '', '', '', '', totalDeposit, '', '']);

  const wsDeposit = XLSX.utils.aoa_to_sheet(depositRows);
  wsDeposit['!cols'] = [
    { wch: 10 },
    { wch: 36 },
    { wch: 14 },
    { wch: 14 },
    { wch: 28 },
    { wch: 16 },
    { wch: 26 },
    { wch: 16 },
  ];

  for (let r = 2; r <= depositRows.length; r += 1) {
    const ref = `F${r}`;
    if (wsDeposit[ref] && typeof wsDeposit[ref].v === 'number') {
      wsDeposit[ref].z = '#,##0';
    }
  }

  XLSX.utils.book_append_sheet(wb, wsDeposit, 'Jaminan Kon');

  XLSX.writeFile(wb, `OUTSTANDING_MONITORING_${sheetYearLabel}.xlsx`);
};
