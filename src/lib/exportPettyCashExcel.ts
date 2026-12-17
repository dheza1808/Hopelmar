import type { PettyCashCategory, PettyCashEntry } from '../types';
import { PETTY_CASH_CATEGORIES, parseFlexibleDate } from './invoiceHelpers';

const escapeXml = (value: string | number) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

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

export const downloadPettyCashExcel = (
  entries: PettyCashEntry[],
  periodLabel: string,
  sheetName = 'Kas Kecil',
) => {
  const { rows } = buildPettyCashReportRows(entries);
  const startDataRow = 5;
  const endDataRow = Math.max(startDataRow, startDataRow + rows.length - 1);
  const totalRowIndex = endDataRow + 1;

  const dataRowsXml = rows.map((row) => {
    const catCells = PETTY_CASH_CATEGORIES.map((cat) => {
      const val = row.categories[cat];
      return val > 0
        ? `<Cell ss:StyleID="rpAlt"><Data ss:Type="Number">${val}</Data></Cell>`
        : '<Cell ss:StyleID="rpAlt"><Data ss:Type="String"></Data></Cell>';
    }).join('');
    return `
      <Row>
        <Cell ss:StyleID="cellCenter"><Data ss:Type="String">${escapeXml(row.monthLabel)}</Data></Cell>
        <Cell ss:StyleID="cellCenter"><Data ss:Type="String">${escapeXml(row.dayNumber)}</Data></Cell>
        <Cell ss:StyleID="cellLeft"><Data ss:Type="String">${escapeXml(row.description)}</Data></Cell>
        ${row.debit > 0 ? `<Cell ss:StyleID="rp"><Data ss:Type="Number">${row.debit}</Data></Cell>` : '<Cell ss:StyleID="rp"><Data ss:Type="String"></Data></Cell>'}
        ${row.kredit > 0 ? `<Cell ss:StyleID="rp"><Data ss:Type="Number">${row.kredit}</Data></Cell>` : '<Cell ss:StyleID="rp"><Data ss:Type="String"></Data></Cell>'}
        ${catCells}
      </Row>`;
  }).join('');

  const categorySumCells = PETTY_CASH_CATEGORIES.map((_, idx) => {
    const colLetter = String.fromCharCode(70 + idx); // F..M
    return `<Cell ss:StyleID="totalRp" ss:Formula="=SUM(${colLetter}${startDataRow}:${colLetter}${endDataRow})"><Data ss:Type="Number">0</Data></Cell>`;
  }).join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal"><Font ss:FontName="Calibri" ss:Size="10"/></Style>
  <Style ss:ID="title"><Font ss:FontName="Calibri" ss:Bold="1" ss:Size="14"/><Alignment ss:Horizontal="Center" ss:Vertical="Center"/></Style>
  <Style ss:ID="subtitle"><Font ss:FontName="Calibri" ss:Bold="1" ss:Size="11"/><Alignment ss:Horizontal="Center" ss:Vertical="Center"/></Style>
  <Style ss:ID="header"><Font ss:FontName="Calibri" ss:Bold="1" ss:Size="10"/><Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/><Interior ss:Color="#F1F5F9" ss:Pattern="Solid"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
  <Style ss:ID="cellCenter"><Font ss:FontName="Calibri" ss:Size="10"/><Alignment ss:Horizontal="Center" ss:Vertical="Center"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
  <Style ss:ID="cellLeft"><Font ss:FontName="Calibri" ss:Size="10"/><Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:WrapText="1"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
  <Style ss:ID="rp"><Font ss:FontName="Calibri" ss:Size="10"/><NumberFormat ss:Format="&quot;Rp&quot;#,##0_);[Red]\(&quot;Rp&quot;#,##0\)"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
  <Style ss:ID="rpAlt"><Font ss:FontName="Calibri" ss:Size="10"/><NumberFormat ss:Format="[$Rp-421]#,##0;-[$Rp-421]#,##0"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
  <Style ss:ID="totalLabel"><Font ss:FontName="Calibri" ss:Bold="1" ss:Size="10"/><Alignment ss:Horizontal="Center" ss:Vertical="Center"/><Interior ss:Color="#F8FAFC" ss:Pattern="Solid"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
  <Style ss:ID="totalRp"><Font ss:FontName="Calibri" ss:Bold="1" ss:Size="10"/><NumberFormat ss:Format="&quot;Rp&quot;#,##0_);[Red]\(&quot;Rp&quot;#,##0\)"/><Interior ss:Color="#F8FAFC" ss:Pattern="Solid"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
  <Style ss:ID="saldoYellow"><Font ss:FontName="Calibri" ss:Bold="1" ss:Size="10"/><NumberFormat ss:Format="_-&quot;Rp&quot;* #,##0_-;-&quot;Rp&quot;* #,##0_-;_-&quot;Rp&quot;* &quot;-&quot;??_-;_-@_-"/><Interior ss:Color="#FFFF00" ss:Pattern="Solid"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/></Borders></Style>
 </Styles>
 <Worksheet ss:Name="${escapeXml(sheetName.slice(0, 31))}">
  <Table>
   <Column ss:Width="42"/>
   <Column ss:Width="34"/>
   <Column ss:Width="260"/>
   <Column ss:Width="95"/>
   <Column ss:Width="95"/>
   <Column ss:Width="85"/>
   <Column ss:Width="85"/>
   <Column ss:Width="85"/>
   <Column ss:Width="85"/>
   <Column ss:Width="85"/>
   <Column ss:Width="85"/>
   <Column ss:Width="85"/>
   <Column ss:Width="85"/>
   <Row ss:Height="24"><Cell ss:MergeAcross="12" ss:StyleID="title"><Data ss:Type="String">LAPORAN KAS KECIL</Data></Cell></Row>
   <Row ss:Height="20"><Cell ss:MergeAcross="12" ss:StyleID="subtitle"><Data ss:Type="String">${escapeXml(periodLabel)}</Data></Cell></Row>
   <Row ss:Height="20">
    <Cell ss:MergeAcross="1" ss:MergeDown="1" ss:StyleID="header"><Data ss:Type="String">Tanggal</Data></Cell>
    <Cell ss:MergeDown="1" ss:StyleID="header"><Data ss:Type="String">Keterangan</Data></Cell>
    <Cell ss:MergeDown="1" ss:StyleID="header"><Data ss:Type="String">Debit</Data></Cell>
    <Cell ss:MergeDown="1" ss:StyleID="header"><Data ss:Type="String">Kredit</Data></Cell>
    <Cell ss:MergeAcross="7" ss:StyleID="header"><Data ss:Type="String">Pos Pengeluaran</Data></Cell>
   </Row>
   <Row ss:Height="20">
    <Cell ss:Index="6" ss:StyleID="header"><Data ss:Type="String">Transport</Data></Cell>
    <Cell ss:StyleID="header"><Data ss:Type="String">konsumsi</Data></Cell>
    <Cell ss:StyleID="header"><Data ss:Type="String">ATK</Data></Cell>
    <Cell ss:StyleID="header"><Data ss:Type="String">Listrik</Data></Cell>
    <Cell ss:StyleID="header"><Data ss:Type="String">Parkir</Data></Cell>
    <Cell ss:StyleID="header"><Data ss:Type="String">Pantry</Data></Cell>
    <Cell ss:StyleID="header"><Data ss:Type="String">uang makan</Data></Cell>
    <Cell ss:StyleID="header"><Data ss:Type="String">Lain-lain</Data></Cell>
   </Row>
   ${dataRowsXml || '<Row><Cell ss:StyleID="cellCenter"><Data ss:Type="String"></Data></Cell><Cell ss:StyleID="cellCenter"><Data ss:Type="String"></Data></Cell><Cell ss:StyleID="cellLeft"><Data ss:Type="String">-</Data></Cell><Cell ss:StyleID="rp"><Data ss:Type="Number">0</Data></Cell><Cell ss:StyleID="rp"><Data ss:Type="Number">0</Data></Cell><Cell ss:StyleID="rpAlt"><Data ss:Type="String"></Data></Cell><Cell ss:StyleID="rpAlt"><Data ss:Type="String"></Data></Cell><Cell ss:StyleID="rpAlt"><Data ss:Type="String"></Data></Cell><Cell ss:StyleID="rpAlt"><Data ss:Type="String"></Data></Cell><Cell ss:StyleID="rpAlt"><Data ss:Type="String"></Data></Cell><Cell ss:StyleID="rpAlt"><Data ss:Type="String"></Data></Cell><Cell ss:StyleID="rpAlt"><Data ss:Type="String"></Data></Cell><Cell ss:StyleID="rpAlt"><Data ss:Type="String"></Data></Cell></Row>'}
   <Row>
    <Cell ss:MergeAcross="2" ss:StyleID="totalLabel"><Data ss:Type="String">TOTAL</Data></Cell>
    <Cell ss:StyleID="totalRp" ss:Formula="=SUM(D${startDataRow}:D${endDataRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="totalRp" ss:Formula="=SUM(E${startDataRow}:E${endDataRow})"><Data ss:Type="Number">0</Data></Cell>
    ${categorySumCells}
   </Row>
   <Row>
    <Cell ss:Index="3" ss:StyleID="cellLeft"><Data ss:Type="String">Sisa Saldo</Data></Cell>
    <Cell ss:Index="5" ss:StyleID="saldoYellow" ss:Formula="=D${totalRowIndex}-E${totalRowIndex}"><Data ss:Type="Number">0</Data></Cell>
   </Row>
  </Table>
 </Worksheet>
</Workbook>`;

  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `laporan-kas-kecil-${periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.xls`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
