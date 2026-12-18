import type { DebitNote, Invoice, Job, VendorBill } from '../types';

export const BUSINESS_COST_COLUMNS = [
  'LS KSO',
  'Pajak PIB',
  'ORIGIN INVOICE',
  'BANK FEE',
  'PENGANTAR DO',
  'AGENT OF CARRIER (DO)',
  'CONTAINER GARANTY',
  'PRINT BL',
  'EXTEND DO',
  'DEMURAGE',
  'BEHANDEL pergerakan',
  'NHI',
  'BEHANDLE COST',
  'EXTRA BEHANDLE',
  'PORT STORAGE',
  'DEPO LOLO',
  'REPAIR',
  'SKI',
  'TELEX',
  'STORAGE LCL',
  'Handling Storage',
  'TRUCKING',
  'INSURANCE',
  'KOMISI',
  'STAMP',
  'OPS',
] as const;

export const BUSINESS_INFO_COLUMNS = [
  'NO',
  'JO NO',
  '',
  'COSTUMER NAME',
  'AE NAME',
  'INCOTERM',
  'POL',
  'POD',
  'ETD',
  'ETA',
  'PELAYARAN',
] as const;

export const BUSINESS_RESULT_COLUMNS = [
  'TOTAL COST',
  'INVOICE',
  'DEBIT NOTE',
  'INV FOREIGN',
  'TOTAL',
  'Ppn',
  'PAID',
  'GP',
  'NOTE',
  '%',
] as const;

export interface BusinessMonitoringRow {
  serial: number;
  jobNo: string;
  size: string;
  customerName: string;
  aeName: string;
  incoterm: string;
  pol: string;
  pod: string;
  etd: string;
  eta: string;
  carrier: string;
  costs: number[];
  income: number;
  debitNote: number;
  foreignIncome: number;
  tax: number;
  note: string;
}

export const buildBusinessMonitoringRows = (
  jobs: Job[],
  invoices: Invoice[],
  vendorBills: VendorBill[],
  debitNotes: DebitNote[],
): BusinessMonitoringRow[] => jobs
  .map((job, index) => {
    const jobBills = vendorBills.filter((bill) => bill.jobNumber === job.jobNo);
    const actualVendorCost = jobBills.reduce((sum, bill) => sum + bill.amount, 0);
    const cost = actualVendorCost || job.costingTotal;
    const jobInvoices = invoices.filter((invoice) => invoice.jobNo === job.jobNo);
    const jobDebitNotes = debitNotes.filter((note) => note.jobNumber === job.jobNo);
    const invoiceIncome = jobInvoices.length > 0
      ? jobInvoices.reduce((sum, invoice) => sum + invoice.totalSelling, 0)
      : job.sellingPrice + job.additionalCost;
    const debitNoteIncome = jobDebitNotes.reduce((sum, note) => sum + note.amount, 0);
    const shipmentSize = job.mode.match(/(?:^|[^0-9])(20|40)(?:[^0-9]|$)/)?.[1] || '';
    const costs = Array.from({ length: BUSINESS_COST_COLUMNS.length }, () => 0);

    // The app stores vendor costs as a total, not by the workbook's individual cost categories.
    // Put the available amount in the closest workbook field and identify its source in NOTE.
    if (actualVendorCost > 0) costs[2] = actualVendorCost;
    else costs[costs.length - 1] = cost;

    return {
      serial: index + 1,
      jobNo: job.jobNo,
      size: shipmentSize,
      customerName: job.customerName,
      aeName: job.assignedPic || job.assignedSupport || '',
      incoterm: job.incoterm || '',
      pol: job.pol || job.origin || '',
      pod: job.pod || job.destination || '',
      etd: job.etd || '',
      eta: job.eta || '',
      carrier: job.carrierName || job.vesselOrFlight || '',
      costs,
      income: invoiceIncome,
      debitNote: debitNoteIncome,
      foreignIncome: 0,
      tax: jobInvoices.reduce((sum, invoice) => sum + invoice.taxAmount, 0),
      note: actualVendorCost > 0 ? 'Total invoice vendor (aktual)' : 'Cost estimasi sistem',
    };
  });

export const getBusinessMonitoringCells = (row: BusinessMonitoringRow): (string | number)[] => {
  const { totalCost, totalIncome, paid, grossProfit, marginPercent } = getBusinessMonitoringTotals(row);

  return [
    row.serial,
    row.jobNo,
    row.size,
    row.customerName,
    row.aeName,
    row.incoterm,
    row.pol,
    row.pod,
    row.etd,
    row.eta,
    row.carrier,
    ...row.costs,
    totalCost,
    row.income,
    row.debitNote,
    row.foreignIncome,
    totalIncome,
    row.tax,
    paid,
    grossProfit,
    row.note,
    marginPercent,
  ];
};

export const getBusinessMonitoringTotals = (row: BusinessMonitoringRow) => {
  const totalCost = row.costs.reduce((sum, cost) => sum + cost, 0);
  const totalIncome = row.income + row.debitNote + row.foreignIncome;
  const paid = totalIncome;
  const grossProfit = paid - row.tax - totalCost;

  return {
    totalCost,
    totalIncome,
    paid,
    grossProfit,
    marginPercent: totalIncome ? (grossProfit / totalIncome) * 100 : 0,
  };
};
