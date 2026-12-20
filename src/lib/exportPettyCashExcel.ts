import * as XLSX from 'xlsx';
import type { PettyCashCategory, PettyCashEntry } from '../types';
import { PETTY_CASH_CATEGORIES, parseFlexibleDate } from './invoiceHelpers';

export interface PettyCashReportRow {
  monthLabel: string;
  dayNumber: string;
  description: string;
  debit: number;
  kredit: number;
  categories: Record<PettyCashCategory, number>;
}

export const buildPettyCashReportRows = (entries: PettyCashEntry[]): {
  rows: PettyCashReportRow[];
  totals: {
    debit: number;
    kredit: number;
    categories: Record<PettyCashCategory, number>;
    endingBalance: number;
  };
} => {
  const sorted = [...entries].sort((a, b) => {
    const da = parseFlexibleDate(a.expenseDate || a.createdAt)?.getTime() ?? 0;
    const db = parseFlexibleDate(b.expenseDate || b.createdAt)?.getTime() ?? 0;
    if (da !== db) return da - db;
    // Put debit/saldo entries earlier on the same day
    if ((a.entryType || 'kredit') !== (b.entryType || 'kredit')) {
      return (a.entryType || 'kredit') === 'debit' ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });

  const zeroCategories = (): Record<PettyCashCategory, number> => ({
    Transport: 0,
    Konsumsi: 0,
    ATK: 0,
    Listrik: 0,
    Parkir: 0,
    Pantry: 0,
    'Uang Makan': 0,
    'Lain-lain': 0,
  });

  let previousMonth = '';
  const rows: PettyCashReportRow[] = sorted.map((entry) => {
    const parsedDate = parseFlexibleDate(entry.expenseDate || entry.createdAt);
    const monthName = parsedDate
      ? parsedDate.toLocaleDateString('id-ID', { month: 'short' })
      : '';
    const dayNumber = parsedDate ? String(parsedDate.getDate()) : '';
    const showMonth = monthName && monthName !== previousMonth ? monthName : '';
    if (monthName) previousMonth = monthName;

    const isDebit = entry.entryType === 'debit';
    const categories = zeroCategories();
    if (!isDebit) {
      if (entry.items && entry.items.length > 0) {
        entry.items.forEach((item) => {
          const cat: PettyCashCategory = item.category && PETTY_CASH_CATEGORIES.includes(item.category)
            ? item.category
            : entry.category && PETTY_CASH_CATEGORIES.includes(entry.category)
              ? entry.category
              : 'Lain-lain';
          categories[cat] += item.quantity * item.unitPrice;
        });
      } else {
        const cat: PettyCashCategory = entry.category && PETTY_CASH_CATEGORIES.includes(entry.category)
          ? entry.category
          : 'Lain-lain';
        categories[cat] += entry.amount;
      }
    }

    return {
      monthLabel: showMonth,
      dayNumber,
      description: entry.description,
      debit: isDebit ? entry.amount : 0,
      kredit: isDebit ? 0 : entry.amount,
      categories,
    };
  });

  const totalsCategories = zeroCategories();
  let totalDebit = 0;
  let totalKredit = 0;
  rows.forEach((row) => {
    totalDebit += row.debit;
    totalKredit += row.kredit;
    PETTY_CASH_CATEGORIES.forEach((cat) => {
      totalsCategories[cat] += row.categories[cat];
    });
  });

  return {
    rows,
    totals: {
      debit: totalDebit,
      kredit: totalKredit,
      categories: totalsCategories,
      endingBalance: totalDebit - totalKredit,
    },
  };
};

const RP_FORMAT = '"Rp"#,##0_);[Red]("Rp"#,##0)';

export const downloadPettyCashExcel = (
  entries: PettyCashEntry[],
  periodLabel: string,
  sheetName = 'Kas Kecil',
) => {
  const { rows, totals } = buildPettyCashReportRows(entries);

  const aoa: Array<Array<string | number | null>> = [
    ['LAPORAN KAS KECIL', null, null, null, null, null, null, null, null, null, null, null, null],
    [periodLabel, null, null, null, null, null, null, null, null, null, null, null, null],
    ['Tanggal', null, 'Keterangan', 'Debit', 'Kredit', 'Pos Pengeluaran', null, null, null, null, null, null, null],
    [null, null, null, null, null, 'Transport', 'Konsumsi', 'ATK', 'Listrik', 'Parkir', 'Pantry', 'Uang Makan', 'Lain-lain'],
  ];

  const dataStartRowIdx = 4; // 0-based (Excel row 5)
  if (rows.length === 0) {
    aoa.push(['', '', 'Belum ada transaksi pada periode ini', 0, 0, null, null, null, null, null, null, null, null]);
  } else {
    rows.forEach((row) => {
      aoa.push([
        row.monthLabel,
        row.dayNumber ? Number(row.dayNumber) || row.dayNumber : '',
        row.description,
        row.debit > 0 ? row.debit : null,
        row.kredit > 0 ? row.kredit : null,
        ...PETTY_CASH_CATEGORIES.map((cat) => (row.categories[cat] > 0 ? row.categories[cat] : null)),
      ]);
    });
  }

  const dataEndExcelRow = dataStartRowIdx + Math.max(rows.length, 1); // 1-based Excel row
  const totalExcelRow = dataEndExcelRow + 1;

  // TOTAL row
  aoa.push([
    'TOTAL',
    null,
    null,
    totals.debit,
    totals.kredit,
    ...PETTY_CASH_CATEGORIES.map((cat) => totals.categories[cat]),
  ]);

  // Total Pengeluaran & Sisa Saldo summary rows at the bottom
  aoa.push(['', '', 'Total Pengeluaran (Kredit)', null, totals.kredit]);
  aoa.push(['', '', 'Sisa Saldo', null, totals.endingBalance]);

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Set Excel formulas + number format for TOTAL & summary rows
  const setFormulaNumberCell = (colIndex: number, row1Based: number, formula: string, value: number) => {
    const addr = XLSX.utils.encode_cell({ c: colIndex, r: row1Based - 1 });
    ws[addr] = { t: 'n', v: value, f: formula, z: RP_FORMAT };
  };

  // Format data rows currency cells
  for (let r = dataStartRowIdx; r < dataEndExcelRow; r += 1) {
    for (let c = 3; c <= 12; c += 1) {
      const addr = XLSX.utils.encode_cell({ c, r });
      const cell = ws[addr];
      if (cell && cell.t === 'n') {
        cell.z = RP_FORMAT;
      }
    }
  }

  // TOTAL row formulas (columns D..M => indices 3..12)
  setFormulaNumberCell(3, totalExcelRow, `SUM(D${dataStartRowIdx + 1}:D${dataEndExcelRow})`, totals.debit);
  setFormulaNumberCell(4, totalExcelRow, `SUM(E${dataStartRowIdx + 1}:E${dataEndExcelRow})`, totals.kredit);
  PETTY_CASH_CATEGORIES.forEach((cat, idx) => {
    const colIdx = 5 + idx;
    const colLetter = XLSX.utils.encode_col(colIdx);
    setFormulaNumberCell(
      colIdx,
      totalExcelRow,
      `SUM(${colLetter}${dataStartRowIdx + 1}:${colLetter}${dataEndExcelRow})`,
      totals.categories[cat],
    );
  });

  // Total Pengeluaran & Sisa Saldo bottom rows
  const totalExpenseExcelRow = totalExcelRow + 1;
  const balanceExcelRow = totalExcelRow + 2;
  setFormulaNumberCell(4, totalExpenseExcelRow, `E${totalExcelRow}`, totals.kredit);
  setFormulaNumberCell(4, balanceExcelRow, `D${totalExcelRow}-E${totalExcelRow}`, totals.endingBalance);

  // Merged cells matching the template structure
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 12 } }, // A1:M1 Title
    { s: { r: 1, c: 0 }, e: { r: 1, c: 12 } }, // A2:M2 Period
    { s: { r: 2, c: 0 }, e: { r: 3, c: 1 } },  // A3:B4 Tanggal
    { s: { r: 2, c: 2 }, e: { r: 3, c: 2 } },  // C3:C4 Keterangan
    { s: { r: 2, c: 3 }, e: { r: 3, c: 3 } },  // D3:D4 Debit
    { s: { r: 2, c: 4 }, e: { r: 3, c: 4 } },  // E3:E4 Kredit
    { s: { r: 2, c: 5 }, e: { r: 2, c: 12 } }, // F3:M3 Pos Pengeluaran
    { s: { r: totalExcelRow - 1, c: 0 }, e: { r: totalExcelRow - 1, c: 2 } }, // TOTAL label A..C
  ];

  // Column widths
  ws['!cols'] = [
    { wch: 7 },   // Bulan
    { wch: 5 },   // Hari
    { wch: 44 },  // Keterangan
    { wch: 16 },  // Debit
    { wch: 16 },  // Kredit
    { wch: 14 },  // Transport
    { wch: 14 },  // Konsumsi
    { wch: 14 },  // ATK
    { wch: 14 },  // Listrik
    { wch: 14 },  // Parkir
    { wch: 14 },  // Pantry
    { wch: 14 },  // Uang Makan
    { wch: 14 },  // Lain-lain
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  const safeSlug = periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'kas-kecil';
  XLSX.writeFile(wb, `laporan-kas-kecil-${safeSlug}.xlsx`);
};
