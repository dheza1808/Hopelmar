import { strToU8, zipSync } from 'fflate';

export type BusinessMonitoringCell =
  | string
  | number
  | { f: string; v?: number; s?: number };

export interface ExcelExportOptions {
  title: string;
  sheetName: string;
  fileName: string;
}

const escapeXml = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

const columnName = (number: number) => {
  let current = number;
  let name = '';
  while (current > 0) {
    const remainder = (current - 1) % 26;
    name = `${String.fromCharCode(65 + remainder)}${name}`;
    current = Math.floor((current - 1) / 26);
  }
  return name;
};

const renderCell = (row: number, column: number, value: BusinessMonitoringCell, style?: number) => {
  const reference = `${columnName(column)}${row}`;
  if (value && typeof value === 'object' && 'f' in value) {
    const formulaStyle = value.s ?? style;
    const styleAttribute = formulaStyle === undefined ? '' : ` s="${formulaStyle}"`;
    const cached = typeof value.v === 'number' && Number.isFinite(value.v) ? `<v>${value.v}</v>` : '';
    return `<c r="${reference}"${styleAttribute}><f>${escapeXml(value.f)}</f>${cached}</c>`;
  }
  const styleAttribute = style === undefined ? '' : ` s="${style}"`;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `<c r="${reference}"${styleAttribute} t="n"><v>${value}</v></c>`;
  }
  return `<c r="${reference}"${styleAttribute} t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(value ?? ''))}</t></is></c>`;
};

export const downloadExcel = (
  headers: string[],
  rows: BusinessMonitoringCell[][],
  options: ExcelExportOptions,
) => {
  const columnCount = Math.max(headers.length, 1);
  const lastColumn = columnName(columnCount);
  const lastRow = rows.length + 2;
  const titleRow = `<row r="1">${renderCell(1, 1, options.title, 2)}</row>`;
  const headerRow = `<row r="2">${headers.map((header, index) => renderCell(2, index + 1, header, 1)).join('')}</row>`;
  const dataRows = rows.map((row, rowIndex) => (
    `<row r="${rowIndex + 3}">${headers.map((_, columnIndex) => (
      renderCell(
        rowIndex + 3,
        columnIndex + 1,
        row[columnIndex] ?? '',
        typeof row[columnIndex] === 'number' ? 3 : undefined,
      )
    )).join('')}</row>`
  )).join('');
  const columns = headers.map((header, index) => (
    `<col min="${index + 1}" max="${index + 1}" width="${Math.min(Math.max(header.length + 2, 14), 40)}" customWidth="1"/>`
  )).join('');
  const mergeTitle = columnCount > 1
    ? `<mergeCells count="1"><mergeCell ref="A1:${lastColumn}1"/></mergeCells>`
    : '';
  const worksheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
 <dimension ref="A1:${lastColumn}${lastRow}"/>
 <sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
 <sheetFormatPr defaultRowHeight="15"/>
 <cols>${columns}</cols>
 <sheetData>${titleRow}${headerRow}${dataRows}</sheetData>
 <autoFilter ref="A2:${lastColumn}${lastRow}"/>
 ${mergeTitle}
</worksheet>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
 <numFmts count="2">
  <numFmt numFmtId="164" formatCode="&quot;Rp&quot; #,##0"/>
  <numFmt numFmtId="165" formatCode="0.00&quot;%&quot;"/>
 </numFmts>
 <fonts count="3">
  <font><sz val="11"/><name val="Calibri"/></font>
  <font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font>
  <font><b/><sz val="16"/><name val="Calibri"/></font>
 </fonts>
 <fills count="3">
  <fill><patternFill patternType="none"/></fill>
  <fill><patternFill patternType="gray125"/></fill>
  <fill><patternFill patternType="solid"><fgColor rgb="FF1D4ED8"/><bgColor indexed="64"/></patternFill></fill>
 </fills>
 <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
 <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
 <cellXfs count="5">
  <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
  <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
  <xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
  <xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
 </cellXfs>
 <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
 <bookViews><workbookView/></bookViews>
 <sheets><sheet name="${escapeXml(options.sheetName)}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="xml" ContentType="application/xml"/>
 <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
 <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
 <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
    'xl/workbook.xml': workbook,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
 <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
    'xl/worksheets/sheet1.xml': worksheet,
    'xl/styles.xml': styles,
  };
  const workbookFile = zipSync(
    Object.fromEntries(Object.entries(files).map(([path, content]) => [path, strToU8(content)])),
  );
  const blob = new Blob([workbookFile], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = options.fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const downloadBusinessMonitoringExcel = (
  headers: string[],
  rows: BusinessMonitoringCell[][],
) => {
  // Dynamically locate key columns by header label so formulas match the user's Excel template:
  // Total Cost   = SUM(firstCost:lastCost)       (template: AL = SUM(L:AK))
  // Total Income = SUM(Invoice:Inv Foreign)      (template: AP = SUM(AM:AO))
  // Paid         = Total Income                  (template: AR = AP)
  // GP           = Paid - PPN - Total Cost       (template: AS = AR - AQ - AL)
  // % Margin     = IFERROR(GP / Total Income*100, 0) (template: AU = AS / AP * 100)
  const findColIdx = (label: string) => headers.findIndex(
    (header) => header.trim().toLowerCase() === label.trim().toLowerCase(),
  );
  const pelayaranIdx = findColIdx('Pelayaran');
  const totalCostIdx = findColIdx('Total Cost');
  const invoiceIdx = findColIdx('Invoice');
  const invForeignIdx = findColIdx('Inv Foreign');
  const totalIncomeIdx = findColIdx('Total Income');
  const ppnIdx = findColIdx('PPN');
  const paidIdx = findColIdx('Paid');
  const gpIdx = findColIdx('GP');
  const marginIdx = findColIdx('% Margin');

  const firstCostIdx = pelayaranIdx >= 0 ? pelayaranIdx + 1 : -1;
  const lastCostIdx = totalCostIdx > firstCostIdx ? totalCostIdx - 1 : -1;

  const toNumber = (cell: BusinessMonitoringCell | undefined) => {
    if (typeof cell === 'number' && Number.isFinite(cell)) return cell;
    if (cell && typeof cell === 'object' && 'v' in cell && typeof cell.v === 'number') return cell.v;
    const parsed = Number(String(cell ?? '').replace('%', '').trim());
    return Number.isFinite(parsed) ? parsed : 0;
  };

  const formulaRows: BusinessMonitoringCell[][] = rows.map((row, rowIndex) => {
    const excelRow = rowIndex + 3; // row 1 = title, row 2 = header, row 3+ = data
    const nextRow = [...row];

    if (totalCostIdx >= 0 && firstCostIdx >= 0 && lastCostIdx >= firstCostIdx) {
      nextRow[totalCostIdx] = {
        f: `SUM(${columnName(firstCostIdx + 1)}${excelRow}:${columnName(lastCostIdx + 1)}${excelRow})`,
        v: toNumber(row[totalCostIdx]),
        s: 3,
      };
    }

    if (totalIncomeIdx >= 0 && invoiceIdx >= 0 && invForeignIdx >= invoiceIdx) {
      nextRow[totalIncomeIdx] = {
        f: `SUM(${columnName(invoiceIdx + 1)}${excelRow}:${columnName(invForeignIdx + 1)}${excelRow})`,
        v: toNumber(row[totalIncomeIdx]),
        s: 3,
      };
    }

    if (paidIdx >= 0 && totalIncomeIdx >= 0) {
      nextRow[paidIdx] = {
        f: `${columnName(totalIncomeIdx + 1)}${excelRow}`,
        v: toNumber(row[totalIncomeIdx]),
        s: 3,
      };
    }

    if (gpIdx >= 0 && paidIdx >= 0 && ppnIdx >= 0 && totalCostIdx >= 0) {
      nextRow[gpIdx] = {
        f: `${columnName(paidIdx + 1)}${excelRow}-${columnName(ppnIdx + 1)}${excelRow}-${columnName(totalCostIdx + 1)}${excelRow}`,
        v: toNumber(row[gpIdx]),
        s: 3,
      };
    }

    if (marginIdx >= 0 && gpIdx >= 0 && totalIncomeIdx >= 0) {
      const gpRef = `${columnName(gpIdx + 1)}${excelRow}`;
      const incRef = `${columnName(totalIncomeIdx + 1)}${excelRow}`;
      nextRow[marginIdx] = {
        f: `IFERROR(${gpRef}/${incRef}*100,0)`,
        v: toNumber(row[marginIdx]),
        s: 4,
      };
    }

    return nextRow;
  });

  if (rows.length > 0) {
    const startRow = 3;
    const endRow = rows.length + 2;
    const totalRow: BusinessMonitoringCell[] = headers.map(() => '');
    totalRow[0] = 'TOTAL';

    const sumIndices = [
      ...(firstCostIdx >= 0 && lastCostIdx >= firstCostIdx
        ? Array.from({ length: lastCostIdx - firstCostIdx + 1 }, (_, i) => firstCostIdx + i)
        : []),
      totalCostIdx,
      invoiceIdx,
      findColIdx('Debit Note'),
      invForeignIdx,
      totalIncomeIdx,
      ppnIdx,
      paidIdx,
      gpIdx,
    ].filter((idx) => idx >= 0);

    sumIndices.forEach((idx) => {
      const colLetter = columnName(idx + 1);
      totalRow[idx] = {
        f: `SUM(${colLetter}${startRow}:${colLetter}${endRow})`,
        v: rows.reduce((sum, row) => sum + toNumber(row[idx]), 0),
        s: 3,
      };
    });

    if (marginIdx >= 0 && gpIdx >= 0 && totalIncomeIdx >= 0) {
      const totalExcelRow = endRow + 1;
      const gpRef = `${columnName(gpIdx + 1)}${totalExcelRow}`;
      const incRef = `${columnName(totalIncomeIdx + 1)}${totalExcelRow}`;
      const sumGp = rows.reduce((sum, row) => sum + toNumber(row[gpIdx]), 0);
      const sumInc = rows.reduce((sum, row) => sum + toNumber(row[totalIncomeIdx]), 0);
      totalRow[marginIdx] = {
        f: `IFERROR(${gpRef}/${incRef}*100,0)`,
        v: sumInc !== 0 ? (sumGp / sumInc) * 100 : 0,
        s: 4,
      };
    }

    formulaRows.push(totalRow);
  }

  downloadExcel(headers, formulaRows, {
    title: 'BUSINESS MONITORING',
    sheetName: 'Business Monitoring',
    fileName: `business-monitoring-${new Date().toISOString().slice(0, 10)}.xlsx`,
  });
};
