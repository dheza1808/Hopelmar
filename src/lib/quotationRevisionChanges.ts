import type {
  Quotation,
  QuotationRevisionChange,
  QuotationRevisionHistoryEntry,
  QuotationRevisionSnapshot,
} from '../types';

const snapshotFields: Array<[keyof QuotationRevisionSnapshot, string]> = [
  ['customerName', 'Nama customer'],
  ['customerType', 'Jenis customer'],
  ['salesPic', 'PIC Sales'],
  ['rfqNo', 'RFQ No.'],
  ['incoterm', 'Incoterm'],
  ['origin', 'Origin'],
  ['destination', 'Destination'],
  ['serviceType', 'Jenis layanan'],
  ['cargoDescription', 'Deskripsi kargo'],
  ['totalSellingEst', 'Nilai penawaran (Selling)'],
  ['totalCostEst', 'Estimasi biaya (Cost)'],
  ['validUntil', 'Masa berlaku'],
  ['paymentTerms', 'Syarat pembayaran'],
  ['notes', 'Catatan'],
];

const ratePartLabels: Record<string, string> = {
  oceanFreight: 'Ocean Freight',
  exw: 'EXW',
  oceanImportHandling: 'Ocean Import Handling',
  freightType: 'Jenis freight',
  columns: 'Kolom',
  additionalColumns: 'Kolom tambahan',
  description: 'Deskripsi',
  currency: 'Mata uang',
  rate20ft: 'Tarif 20ft',
  rate40ft: 'Tarif 40ft',
  rateLcl: 'Tarif LCL',
  rateOthers: 'Tarif lainnya',
  additionalRates: 'Tarif tambahan',
  uom: 'Satuan',
  remarks: 'Catatan',
  label: 'Label',
  field: 'Field',
};

const displayValue = (value: unknown, field?: keyof QuotationRevisionSnapshot) => {
  if (value === undefined || value === null || value === '') return '—';
  if (field === 'customerType') return value === 'regular' ? 'Regular' : 'Insidental';
  if (field === 'totalSellingEst' || field === 'totalCostEst') {
    return `Rp ${Number(value).toLocaleString('id-ID')}`;
  }
  if (typeof value === 'number') return value.toLocaleString('id-ID');
  return String(value);
};

const flattenRateSections = (value: unknown, path: string, result: Map<string, unknown>) => {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      result.set(path, null);
      return;
    }
    value.forEach((item, index) => flattenRateSections(item, `${path} · Baris ${index + 1}`, result));
    return;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) {
      result.set(path, null);
      return;
    }
    entries.forEach(([key, item]) => {
      const label = ratePartLabels[key] || key;
      flattenRateSections(item, path ? `${path} · ${label}` : label, result);
    });
    return;
  }
  result.set(path, value);
};

export const getQuotationRevisionChanges = (
  before: QuotationRevisionSnapshot,
  after: QuotationRevisionSnapshot,
): QuotationRevisionChange[] => {
  const changes: QuotationRevisionChange[] = [];

  snapshotFields.forEach(([field, label]) => {
    const beforeValue = before[field];
    const afterValue = after[field];
    if (displayValue(beforeValue, field) !== displayValue(afterValue, field)) {
      changes.push({
        field: label,
        before: displayValue(beforeValue, field),
        after: displayValue(afterValue, field),
      });
    }
  });

  const beforeRates = new Map<string, unknown>();
  const afterRates = new Map<string, unknown>();
  flattenRateSections(before.rateSections, 'Tarif', beforeRates);
  flattenRateSections(after.rateSections, 'Tarif', afterRates);
  const ratePaths = new Set([...beforeRates.keys(), ...afterRates.keys()]);

  ratePaths.forEach((path) => {
    const beforeValue = beforeRates.get(path);
    const afterValue = afterRates.get(path);
    const beforeDisplay = displayValue(beforeValue);
    const afterDisplay = displayValue(afterValue);
    if (beforeDisplay !== afterDisplay) {
      changes.push({ field: path, before: beforeDisplay, after: afterDisplay });
    }
  });

  return changes;
};

export const getQuotationRevisionHistoryChanges = (
  history: QuotationRevisionHistoryEntry[],
  current: Quotation,
) => history.map((entry, index) => ({
  ...entry,
  changes: entry.changes ?? getQuotationRevisionChanges(
    entry.snapshot,
    history[index + 1]?.snapshot ?? current,
  ),
}));
