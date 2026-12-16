import type { QuotationRateColumn, QuotationRateLine, QuotationRateSections } from '../types';

export type QuotationRateSectionKey = 'oceanFreight' | 'exw' | 'oceanImportHandling';

export const defaultQuotationRateColumns: Record<QuotationRateSectionKey, QuotationRateColumn[]> = {
  oceanFreight: [
    { id: 'description', label: 'Description', field: 'description' },
    { id: 'currency', label: 'Currency', field: 'currency' },
    { id: 'rate20ft', label: "20'", field: 'rate20ft' },
    { id: 'rate40ft', label: "40'", field: 'rate40ft' },
    { id: 'rateLcl', label: 'LCL', field: 'rateLcl' },
    { id: 'uom', label: 'UOM', field: 'uom' },
    { id: 'remarks', label: 'Remarks', field: 'remarks' },
  ],
  exw: [
    { id: 'description', label: 'Description', field: 'description' },
    { id: 'currency', label: 'Currency', field: 'currency' },
    { id: 'rate20ft', label: "20'", field: 'rate20ft' },
    { id: 'rate40ft', label: "40'", field: 'rate40ft' },
    { id: 'uom', label: 'UOM', field: 'uom' },
    { id: 'remarks', label: 'Remarks', field: 'remarks' },
  ],
  oceanImportHandling: [
    { id: 'description', label: 'Description', field: 'description' },
    { id: 'currency', label: 'Currency', field: 'currency' },
    { id: 'rateLcl', label: 'LCL', field: 'rateLcl' },
    { id: 'rate20ft', label: "20'", field: 'rate20ft' },
    { id: 'rate40ft', label: "40'", field: 'rate40ft' },
    { id: 'rateOthers', label: 'OTHERS', field: 'rateOthers' },
    { id: 'uom', label: 'UOM', field: 'uom' },
    { id: 'remarks', label: 'Remarks', field: 'remarks' },
  ],
};

export const getQuotationRateColumns = (
  rateSections: QuotationRateSections,
  section: QuotationRateSectionKey,
): QuotationRateColumn[] => {
  const savedColumns = rateSections.columns?.[section];
  if (savedColumns) return savedColumns;
  return [
    ...defaultQuotationRateColumns[section],
    ...(rateSections.additionalColumns?.[section] || []),
  ];
};

export const getQuotationRateValues = (
  rateSections: QuotationRateSections,
  section: QuotationRateSectionKey,
  line: QuotationRateLine,
): Array<string | number | null> => getQuotationRateColumns(rateSections, section).flatMap((column) => {
  switch (column.field) {
    case 'rate20ft': return [line.rate20ft];
    case 'rate40ft': return [line.rate40ft];
    case 'rateLcl': return [line.rateLcl];
    case 'rateOthers': return [line.rateOthers];
    case undefined: return [line.additionalRates?.[column.id] ?? null];
    default: return [];
  }
});
