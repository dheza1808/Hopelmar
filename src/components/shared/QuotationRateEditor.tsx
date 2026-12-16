import React, { useState } from 'react';
import type { QuotationRateColumn, QuotationRateLine, QuotationRateSections } from '../../types';
import { getQuotationRateColumns, type QuotationRateSectionKey } from '../../lib/quotationRateColumns';

const createRateLine = (description = '', uom = '', remarks = ''): QuotationRateLine => ({
  description,
  currency: 'IDR',
  rate20ft: null,
  rate40ft: null,
  rateLcl: null,
  rateOthers: '',
  uom,
  remarks,
});

const currencyOptions: Array<{ code: string; label: string }> = [
  { code: 'IDR', label: 'Indonesian Rupiah' },
  { code: 'USD', label: 'US Dollar' },
  { code: 'EUR', label: 'Euro' },
  { code: 'GBP', label: 'British Pound' },
  { code: 'SGD', label: 'Singapore Dollar' },
  { code: 'CNY', label: 'Chinese Yuan' },
  { code: 'JPY', label: 'Japanese Yen' },
  { code: 'MYR', label: 'Malaysian Ringgit' },
  { code: 'THB', label: 'Thai Baht' },
  { code: 'HKD', label: 'Hong Kong Dollar' },
  { code: 'KRW', label: 'South Korean Won' },
  { code: 'TWD', label: 'Taiwan Dollar' },
  { code: 'VND', label: 'Vietnamese Dong' },
  { code: 'PHP', label: 'Philippine Peso' },
  { code: 'INR', label: 'Indian Rupee' },
  { code: 'AUD', label: 'Australian Dollar' },
  { code: 'NZD', label: 'New Zealand Dollar' },
  { code: 'CAD', label: 'Canadian Dollar' },
  { code: 'CHF', label: 'Swiss Franc' },
  { code: 'AED', label: 'UAE Dirham' },
  { code: 'SAR', label: 'Saudi Riyal' },
  { code: 'QAR', label: 'Qatari Riyal' },
  { code: 'KWD', label: 'Kuwaiti Dinar' },
  { code: 'BHD', label: 'Bahraini Dinar' },
  { code: 'OMR', label: 'Omani Rial' },
  { code: 'BND', label: 'Brunei Dollar' },
  { code: 'PKR', label: 'Pakistani Rupee' },
  { code: 'BDT', label: 'Bangladeshi Taka' },
  { code: 'LKR', label: 'Sri Lankan Rupee' },
  { code: 'NPR', label: 'Nepalese Rupee' },
  { code: 'KHR', label: 'Cambodian Riel' },
  { code: 'LAK', label: 'Lao Kip' },
  { code: 'MMK', label: 'Myanmar Kyat' },
  { code: 'TRY', label: 'Turkish Lira' },
  { code: 'ZAR', label: 'South African Rand' },
  { code: 'BRL', label: 'Brazilian Real' },
  { code: 'MXN', label: 'Mexican Peso' },
  { code: 'SEK', label: 'Swedish Krona' },
  { code: 'NOK', label: 'Norwegian Krone' },
  { code: 'DKK', label: 'Danish Krone' },
  { code: 'PLN', label: 'Polish Zloty' },
  { code: 'CZK', label: 'Czech Koruna' },
  { code: 'HUF', label: 'Hungarian Forint' },
  { code: 'RON', label: 'Romanian Leu' },
  { code: 'BGN', label: 'Bulgarian Lev' },
  { code: 'RUB', label: 'Russian Ruble' },
  { code: 'UAH', label: 'Ukrainian Hryvnia' },
  { code: 'ILS', label: 'Israeli New Shekel' },
  { code: 'EGP', label: 'Egyptian Pound' },
  { code: 'NGN', label: 'Nigerian Naira' },
  { code: 'GHS', label: 'Ghanaian Cedi' },
  { code: 'KES', label: 'Kenyan Shilling' },
  { code: 'ARS', label: 'Argentine Peso' },
  { code: 'CLP', label: 'Chilean Peso' },
  { code: 'COP', label: 'Colombian Peso' },
  { code: 'PEN', label: 'Peruvian Sol' },
];

const uomOptions = [
  'Per Shipment',
  'Per Container',
  'Per 20ft Container',
  'Per 40ft Container',
  'Per B/L',
  'Per AWB',
  'Per HAWB',
  'Per CBM',
  'Per KG',
  'Per Ton',
  'Per Chargeable Weight',
  'Per Pallet',
  'Per Package',
  'Per Piece',
  'Per Item',
  'Per Truck',
  'Per TEU',
  'Per Document',
  'Per Doc',
  'Per Set',
  'Per Hour',
  'Per Day',
  'CBM/ Container',
  'Next/Item',
];
const otherUomValue = '__other_uom__';

export const createDefaultQuotationRateSections = (): QuotationRateSections => ({
  freightType: 'ocean',
  oceanFreight: [createRateLine('Ocean Freight Ningbo')],
  exw: [
    createRateLine('BOOKING CHARGES', 'Per container'),
    createRateLine('THC', 'Per container'),
    createRateLine('ISPL, SEAL', 'Per container'),
    createRateLine('HANDLING', 'Per B/L'),
    createRateLine('CUS', 'Per B/L'),
    createRateLine('DOC', 'Per B/L'),
    createRateLine('VGM', 'Per B/L'),
    createRateLine('MANIFEST', 'Per Container'),
    createRateLine('Trucking', 'Per Container', 'From Ningbo'),
    createRateLine('AGENCY FEE', 'Per Shipment'),
  ],
  oceanImportHandling: [
    createRateLine('Handling', 'CBM/ Container'),
    createRateLine('Inland Trucking', 'Per Container'),
    createRateLine('Red Line Inspection', 'Per Container'),
    createRateLine('EDI', 'Per Doc'),
    createRateLine('Additional Item', 'Next/Item'),
    createRateLine('Document Fee', 'Per Doc'),
    createRateLine('Admin Fee', 'Per Doc'),
    createRateLine('Agency Fee', 'Per Shipment'),
    {
      ...createRateLine('Import Tax and Duty'),
      rateOthers: 'At Cost/PIB, paid by importer',
    },
    {
      ...createRateLine('Other Charges (if any)'),
      rateOthers: 'At Cost (D/O, CFS, THC, storage, mechanic, lift on/off, demurrage, stamp fee, extra cost, etc)',
    },
  ],
});

interface QuotationRateEditorProps {
  value: QuotationRateSections;
  incoterm?: string;
  onChange: (value: QuotationRateSections) => void;
}

const sections: Array<{ key: QuotationRateSectionKey; title: string }> = [
  { key: 'oceanFreight', title: 'OCEAN FREIGHT' },
  { key: 'exw', title: 'EXW' },
  { key: 'oceanImportHandling', title: 'OCEAN IMPORT HANDLING CHARGES' },
];

export const QuotationRateEditor: React.FC<QuotationRateEditorProps> = ({ value, incoterm, onChange }) => {
  const [draggedColumn, setDraggedColumn] = useState<{ section: QuotationRateSectionKey; id: string } | null>(null);
  const [dragOverColumnId, setDragOverColumnId] = useState<string | null>(null);
  const [customUomRows, setCustomUomRows] = useState<Set<string>>(() => new Set());

  const updateLine = (
    section: QuotationRateSectionKey,
    lineIndex: number,
    update: (line: QuotationRateLine) => QuotationRateLine,
  ) => {
    onChange({
      ...value,
      [section]: value[section].map((line, index) => (
        index === lineIndex ? update(line) : line
      )),
    });
  };

  const addColumn = (section: QuotationRateSectionKey) => {
    const sectionColumns = getQuotationRateColumns(value, section);
    const column: QuotationRateColumn = {
      id: `rate-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      label: `Kolom ${sectionColumns.filter((item) => !item.field).length + 1}`,
    };
    onChange({
      ...value,
      columns: {
        ...value.columns,
        [section]: [...sectionColumns, column],
      },
    });
  };

  const updateColumnLabel = (
    section: QuotationRateSectionKey,
    columnId: string,
    label: string,
  ) => {
    onChange({
      ...value,
      columns: {
        ...value.columns,
        [section]: getQuotationRateColumns(value, section).map((column) => (
          column.id === columnId ? { ...column, label } : column
        )),
      },
    });
  };

  const moveColumn = (section: QuotationRateSectionKey, columnId: string, targetColumnId: string) => {
    const columns = [...getQuotationRateColumns(value, section)];
    const sourceIndex = columns.findIndex((column) => column.id === columnId);
    const targetIndex = columns.findIndex((column) => column.id === targetColumnId);
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return;
    const [column] = columns.splice(sourceIndex, 1);
    columns.splice(targetIndex, 0, column);
    onChange({
      ...value,
      columns: { ...value.columns, [section]: columns },
    });
  };

  const removeColumn = (section: QuotationRateSectionKey, columnId: string) => {
    onChange({
      ...value,
      [section]: value[section].map((line) => {
        const column = getQuotationRateColumns(value, section).find((item) => item.id === columnId);
        if (column?.field) return line;
        const additionalRates = { ...line.additionalRates };
        delete additionalRates[columnId];
        return { ...line, additionalRates };
      }),
      columns: {
        ...value.columns,
        [section]: getQuotationRateColumns(value, section).filter((column) => column.id !== columnId),
      },
    });
  };

  const updateColumnValue = (
    line: QuotationRateLine,
    column: QuotationRateColumn,
    text: string,
  ): QuotationRateLine => {
    if (!column.field) {
      return {
        ...line,
        additionalRates: { ...line.additionalRates, [column.id]: text || null },
      };
    }

    switch (column.field) {
      case 'description': return { ...line, description: text };
      case 'currency': return { ...line, currency: text };
      case 'rate20ft': return { ...line, rate20ft: text || null };
      case 'rate40ft': return { ...line, rate40ft: text || null };
      case 'rateLcl': return { ...line, rateLcl: text || null };
      case 'rateOthers': return { ...line, rateOthers: text };
      case 'uom': return { ...line, uom: text };
      case 'remarks': return { ...line, remarks: text };
    }
  };

  const getColumnValue = (line: QuotationRateLine, column: QuotationRateColumn): string => {
    const cell = column.field ? line[column.field] : line.additionalRates?.[column.id];
    return cell == null ? '' : String(cell);
  };

  return (
    <div className="space-y-5">
      {sections.map(({ key, title }) => {
        const columns = getQuotationRateColumns(value, key);
        const sectionTitle = key === 'exw' ? incoterm || title : title;
        return (
        <section key={key} className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            {key === 'oceanFreight' ? (
              <label className="flex items-center gap-2 text-xs font-black tracking-wide text-slate-800">
                <span>Jenis freight</span>
                <select
                  aria-label="Jenis freight"
                  value={value.freightType || 'ocean'}
                  onChange={(event) => onChange({
                    ...value,
                    freightType: event.target.value === 'air' ? 'air' : 'ocean',
                  })}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-bold tracking-normal"
                >
                  <option value="ocean">Ocean Freight</option>
                  <option value="air">Air Freight</option>
                </select>
              </label>
            ) : (
              <h4 className="text-xs font-black tracking-wide text-slate-800">{sectionTitle}</h4>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const additionalRates = Object.fromEntries(
                    columns.filter((column) => !column.field).map((column) => [column.id, null]),
                  );
                  onChange({
                    ...value,
                    [key]: [...value[key], { ...createRateLine(), additionalRates }],
                  });
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
              >
                + Tambah baris
              </button>
              <button
                type="button"
                onClick={() => addColumn(key)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
              >
                + Tambah kolom
              </button>
            </div>
          </div>
          {key === 'exw' && (
            <p className="text-[11px] text-slate-500">POL: diisi dari kolom Asal di bagian informasi quotation.</p>
          )}
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table
              className="w-full text-left text-[11px]"
              style={{ minWidth: `${Math.max(980, columns.length * 128 + 80)}px` }}
            >
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  {columns.map((column) => (
                    <th
                      key={column.id}
                      className={`w-24 px-2 py-2 ${dragOverColumnId === column.id ? 'bg-blue-100' : ''}`}
                      onDragOver={(event) => {
                        event.preventDefault();
                        event.dataTransfer.dropEffect = 'move';
                        setDragOverColumnId(column.id);
                      }}
                      onDragLeave={() => setDragOverColumnId(null)}
                      onDrop={(event) => {
                        event.preventDefault();
                        if (draggedColumn?.section === key) moveColumn(key, draggedColumn.id, column.id);
                        setDraggedColumn(null);
                        setDragOverColumnId(null);
                      }}
                    >
                      <div className="flex min-w-24 flex-col gap-1">
                        <div className="flex items-center gap-1">
                          <span
                            draggable
                            role="button"
                            aria-label={`Tarik kolom ${column.label} untuk memindahkan`}
                            title="Tarik untuk memindahkan kolom"
                            onDragStart={(event) => {
                              event.dataTransfer.effectAllowed = 'move';
                              event.dataTransfer.setData('text/plain', column.id);
                              setDraggedColumn({ section: key, id: column.id });
                            }}
                            onDragEnd={() => {
                              setDraggedColumn(null);
                              setDragOverColumnId(null);
                            }}
                            className="cursor-grab select-none px-1 text-slate-500 active:cursor-grabbing"
                          >
                            ⠿
                          </span>
                          <input
                            aria-label={`Nama kolom ${title} ${column.label}`}
                            value={column.label}
                            onChange={(event) => updateColumnLabel(key, column.id, event.target.value)}
                            className="w-full min-w-16 rounded border border-transparent bg-transparent px-1 py-0.5 font-bold focus:border-slate-300 focus:bg-white focus:outline-none"
                          />
                          <button
                            type="button"
                            aria-label={`Hapus kolom ${column.label}`}
                            onClick={() => removeColumn(key, column.id)}
                            className="rounded px-1 font-bold text-red-700 hover:bg-red-50"
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    </th>
                  ))}
                  <th className="w-12 px-2 py-2" aria-label="Aksi" />
                </tr>
              </thead>
              <tbody>
                {value[key].map((line, lineIndex) => (
                  <tr key={`${key}-${lineIndex}`} className="border-t border-slate-200">
                    {columns.map((column) => (
                      <td key={column.id} className="p-1.5">
                        {column.field === 'currency' ? (
                          <select
                            aria-label={`${title} currency ${lineIndex + 1}`}
                            value={getColumnValue(line, column)}
                            onChange={(event) => updateLine(
                              key,
                              lineIndex,
                              (currentLine) => updateColumnValue(currentLine, column, event.target.value),
                            )}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                          >
                            {!currencyOptions.some((currency) => currency.code === getColumnValue(line, column))
                              && getColumnValue(line, column)
                              && <option value={getColumnValue(line, column)}>{getColumnValue(line, column)}</option>}
                            {currencyOptions.map((currency) => (
                              <option key={currency.code} value={currency.code}>
                                {currency.code} — {currency.label}
                              </option>
                            ))}
                          </select>
                        ) : column.field === 'uom' ? (
                          (() => {
                            const uom = getColumnValue(line, column);
                            const knownUom = uomOptions.find((option) => (
                              option.toLowerCase() === uom.toLowerCase()
                            ));
                            const rowKey = `${key}:${lineIndex}`;
                            const isCustomUom = customUomRows.has(rowKey) || (Boolean(uom) && !knownUom);

                            return (
                              <div className="space-y-1">
                                <select
                                  aria-label={`${title} UOM ${lineIndex + 1}`}
                                  value={isCustomUom ? otherUomValue : knownUom || ''}
                                  onChange={(event) => {
                                    const selectedUom = event.target.value;
                                    if (selectedUom === otherUomValue) {
                                      setCustomUomRows((rows) => new Set(rows).add(rowKey));
                                      updateLine(key, lineIndex, (currentLine) => (
                                        updateColumnValue(currentLine, column, '')
                                      ));
                                      return;
                                    }

                                    setCustomUomRows((rows) => {
                                      const nextRows = new Set(rows);
                                      nextRows.delete(rowKey);
                                      return nextRows;
                                    });
                                    updateLine(key, lineIndex, (currentLine) => (
                                      updateColumnValue(currentLine, column, selectedUom)
                                    ));
                                  }}
                                  className="w-full rounded border border-slate-300 bg-white px-2 py-1.5"
                                >
                                  <option value="" />
                                  {uomOptions.map((option) => (
                                    <option key={option} value={option}>{option}</option>
                                  ))}
                                  <option value={otherUomValue}>Lainnya</option>
                                </select>
                                {isCustomUom && (
                                  <input
                                    aria-label={`${title} UOM lainnya ${lineIndex + 1}`}
                                    type="text"
                                    autoFocus
                                    value={uom}
                                    onChange={(event) => updateLine(
                                      key,
                                      lineIndex,
                                      (currentLine) => updateColumnValue(currentLine, column, event.target.value),
                                    )}
                                    className="w-full rounded border border-slate-300 px-2 py-1.5"
                                  />
                                )}
                              </div>
                            );
                          })()
                        ) : (
                          <input
                            aria-label={`${title} ${column.label} ${lineIndex + 1}`}
                            type="text"
                            value={getColumnValue(line, column)}
                            onChange={(event) => updateLine(
                              key,
                              lineIndex,
                              (currentLine) => updateColumnValue(currentLine, column, event.target.value),
                            )}
                            className="w-full rounded border border-slate-300 px-2 py-1.5"
                          />
                        )}
                      </td>
                    ))}
                    <td className="p-1.5">
                      <button
                        type="button"
                        aria-label={`Hapus ${title} baris ${lineIndex + 1}`}
                        onClick={() => {
                          onChange({
                            ...value,
                            [key]: value[key].filter((_, index) => index !== lineIndex),
                          });
                          setCustomUomRows((rows) => {
                            const nextRows = new Set<string>();
                            rows.forEach((row) => {
                              const [section, index] = row.split(':');
                              const rowIndex = Number(index);
                              if (section !== key) nextRows.add(row);
                              else if (rowIndex < lineIndex) nextRows.add(row);
                              else if (rowIndex > lineIndex) nextRows.add(`${section}:${rowIndex - 1}`);
                            });
                            return nextRows;
                          });
                        }}
                        className="rounded px-2 py-1 font-bold text-red-700 hover:bg-red-50"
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
  );
};
