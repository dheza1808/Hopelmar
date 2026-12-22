import hopelmarLogo from '../../assets/hopelmar-logo.jpeg';
import type {
  BankAccountKey,
  CustomerAccount,
  DebitNote,
  Invoice,
  InvoiceCategorySection,
  Job,
  PettyCashEntry,
  PnlReport,
  Quotation,
  QuotationRateColumn,
  QuotationRateLine,
} from '../types';
import { getQuotationRateColumns } from './quotationRateColumns';
import {
  PETTY_CASH_CATEGORIES,
  formatDisplayDateId,
  formatShortDmy,
  getBankAccountOption,
  getInvoiceSectionColumns,
  numberToIndonesianWords,
  type SoaAgingSummary,
  type SoaRow,
} from './invoiceHelpers';
import { buildPettyCashReportRows } from './exportPettyCashExcel';

export interface PrintDocumentRow {
  label: string;
  value: string;
}

export interface PrintDocumentTable {
  headers: string[];
  rows: string[][];
}

const escapeHtml = (value: string) => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const openPrintWindow = (title: string, content: string, styles: string) => {
  const printFrame = document.createElement('iframe');
  printFrame.title = title;
  printFrame.setAttribute('aria-hidden', 'true');
  printFrame.tabIndex = -1;
  Object.assign(printFrame.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: '100vw',
    height: '100vh',
    border: '0',
    opacity: '0',
    pointerEvents: 'none',
    zIndex: '-1',
  });
  printFrame.srcdoc = `<!doctype html>
    <html lang="id">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${escapeHtml(title)}</title>
        <link rel="preconnect" href="https://fonts.googleapis.com">
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
        <link href="https://fonts.googleapis.com/css2?family=Carlito:ital,wght@0,400;0,700;1,400;1,700&display=swap" rel="stylesheet">
        <style>
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          ${styles}
        </style>
      </head>
      <body>${content}</body>
    </html>`;

  printFrame.addEventListener('load', () => {
    const printWindow = printFrame.contentWindow;
    const printDocument = printFrame.contentDocument;
    if (!printWindow || !printDocument) {
      printFrame.remove();
      throw new Error('Dokumen cetak tidak dapat dimuat.');
    }

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      printFrame.remove();
    };
    printWindow.addEventListener('afterprint', cleanup, { once: true });

    const triggerPrint = () => {
      window.setTimeout(() => {
        try {
          printWindow.print();
        } finally {
          cleanup();
        }
      }, 120);
    };
    const fontsReady = printDocument.fonts?.ready ?? Promise.resolve();
    Promise.resolve(fontsReady).then(triggerPrint, triggerPrint);
  }, { once: true });
  document.body.appendChild(printFrame);
};

const formatDate = (value: string) => {
  if (!value) return '-';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00`)
    : new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('id-ID');
};

const formatCurrency = (value: number) => `Rp ${value.toLocaleString('id-ID')}`;

const getPrintColumnWidths = (headers: string[]) => {
  const weights = headers.map((header) => {
    const label = header.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (/^(qty|quantity|jumlah|id|date|tanggal|uom)$/.test(label)
      || /^no(?: |$)/.test(label)
      || /(?:^| )(?:date|tanggal)$/.test(label)
      || / no$/.test(label)) return 6;
    if (/currency|tax|status|incoterm|etd|eta|rate/.test(label)) return 9;
    if (/amount|total|price|paid|balance|nominal/.test(label)) return 13;
    if (/description|remarks|detail|reason|address|notes|service/.test(label)) return 23;
    return 14;
  });
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  let allocatedWidth = 0;

  return weights.map((weight, index) => {
    if (index === weights.length - 1) return `${100 - allocatedWidth}%`;
    const width = Math.round((weight / totalWeight) * 10000) / 100;
    allocatedWidth += width;
    return `${width}%`;
  });
};

const renderQuotationRateTable = (
  title: string,
  lines: QuotationRateLine[],
  rateColumns: QuotationRateColumn[],
  firstColLabelOverride?: string,
) => {
  const columns = rateColumns.length
    ? rateColumns
    : [{ id: 'description', label: 'Description', field: 'description' as const }];
  const columnCount = columns.length;
  const headers = columns.map((column, index) => {
    const label = index === 0 && firstColLabelOverride ? firstColLabelOverride : column.label;
    return `<th>${escapeHtml(label)}</th>`;
  }).join('');
  const leadSpan = Math.min(2, columnCount);
  const titleSpan = Math.max(1, columnCount - leadSpan);

  const rows = lines.map((line) => {
    const isMergedOthersRow = (
      line.rate20ft === null
      && line.rate40ft === null
      && line.rateLcl === null
      && Boolean(line.rateOthers)
      && /import tax|other charges/i.test(line.description)
      && columnCount > 2
    );
    if (isMergedOthersRow) {
      const desc = escapeHtml(line.description || '');
      const text = escapeHtml(line.rateOthers || '');
      return `<tr>
        <td>${desc}</td>
        <td colspan="${columnCount - 1}" class="merged-note">${text}</td>
      </tr>`;
    }

    const cells = columns.map((column) => {
      const cell = column.field
        ? line[column.field]
        : line.additionalRates?.[column.id];
      if (cell === null || cell === undefined || cell === '') {
        return '<td></td>';
      }
      const value = typeof cell === 'number' ? cell.toLocaleString('id-ID') : String(cell);
      const isNumeric = column.field === 'rate20ft' || column.field === 'rate40ft' || column.field === 'rateLcl';
      const isCentered = column.field === 'currency' || column.field === 'uom';
      const cls = isNumeric ? ' class="number"' : isCentered ? ' class="ctr"' : '';
      return `<td${cls}>${escapeHtml(value)}</td>`;
    }).join('');
    return `<tr>${cells}</tr>`;
  }).join('');

  const weights = columns.map((column) => {
    if (column.field === 'description') return 2.3;
    if (column.field === 'currency') return 1.05;
    if (column.field === 'uom') return 1.45;
    if (column.field === 'remarks') return 1.9;
    return 1.05;
  });
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const widths = weights.map((weight) => (weight / totalWeight) * 100);

  return `<table class="charges rate-table">
    <colgroup>${widths.map((width) => `<col style="width:${width.toFixed(2)}%">`).join('')}</colgroup>
    <thead>
      <tr class="band-row">
        ${leadSpan > 0 ? `<th colspan="${leadSpan}" class="band-spacer"></th>` : ''}
        <th colspan="${titleSpan}" class="section-title">${escapeHtml(title)}</th>
      </tr>
      <tr class="col-row">${headers}</tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>`;
};

export const printQuotationDocument = (quotation: Quotation, customer?: CustomerAccount) => {
  const lineItems = quotation.lineItems?.length
    ? quotation.lineItems
    : [{
      description: quotation.cargoDescription || quotation.serviceType,
      quantity: 1,
      unitPrice: quotation.totalSellingEst,
      taxRate: 0,
    }];
  const rows = lineItems.map((item) => {
    const subtotal = item.quantity * item.unitPrice;
    const tax = subtotal * item.taxRate / 100;
    return `<tr>
      <td>${escapeHtml(item.description)}</td>
      <td class="number">${escapeHtml(String(item.quantity))}</td>
      <td class="number">${escapeHtml(formatCurrency(item.unitPrice))}</td>
      <td class="number">${escapeHtml(`${item.taxRate}% · ${formatCurrency(tax)}`)}</td>
      <td class="number">${escapeHtml(formatCurrency(subtotal + tax))}</td>
      <td>${escapeHtml(quotation.cargoDescription || quotation.notes || '-')}</td>
    </tr>`;
  }).join('');
  const subtotal = quotation.subtotal ?? lineItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  const taxAmount = quotation.taxAmount ?? lineItems.reduce(
    (sum, item) => sum + item.quantity * item.unitPrice * item.taxRate / 100,
    0,
  );
  const pricingContent = quotation.rateSections
    ? [
        renderQuotationRateTable(
          quotation.rateSections.freightType === 'air' ? 'AIR FREIGHT' : 'OCEAN FREIGHT',
          quotation.rateSections.oceanFreight,
          getQuotationRateColumns(quotation.rateSections, 'oceanFreight'),
        ),
        renderQuotationRateTable(
          quotation.incoterm || 'EXW',
          quotation.rateSections.exw,
          getQuotationRateColumns(quotation.rateSections, 'exw'),
          quotation.origin ? `POL: ${quotation.origin}` : 'POL',
        ),
        renderQuotationRateTable(
          'OCEAN IMPORT HANDLING CHARGES',
          quotation.rateSections.oceanImportHandling,
          getQuotationRateColumns(quotation.rateSections, 'oceanImportHandling'),
        ),
      ].join('')
    : `<table class="charges">
        <colgroup>
          <col style="width:32%">
          <col style="width:6%">
          <col style="width:14%">
          <col style="width:13%">
          <col style="width:16%">
          <col style="width:19%">
        </colgroup>
        <thead>
          <tr class="band-row"><th colspan="6" class="section-title">OFFERED SERVICES</th></tr>
          <tr class="col-row"><th>Description</th><th>Qty</th><th>Unit Price</th><th>Tax</th><th>Amount</th><th>Remarks</th></tr>
        </thead>
        <tbody>${rows}</tbody>
        <tfoot>
          <tr><th colspan="4">Subtotal</th><td class="number">${escapeHtml(formatCurrency(subtotal))}</td><td></td></tr>
          <tr><th colspan="4">Tax</th><td class="number">${escapeHtml(formatCurrency(taxAmount))}</td><td></td></tr>
          <tr class="total"><th colspan="4">TOTAL</th><td class="number">${escapeHtml(formatCurrency(quotation.totalSellingEst))}</td><td></td></tr>
        </tfoot>
      </table>`;
  const toValue = `${escapeHtml(quotation.customerName || '')}${customer?.address ? `<br>${escapeHtml(customer.address)}` : ''}`;
  const content = `
    <main class="quotation">
      <header class="top-header">
        <div class="brand-col">
          <img src="${hopelmarLogo}" alt="Hopelmar Logistics">
          <div class="addr">
            Komplek Perkantoran Permata Executive<br>
            Apartment. Lantai.2 R.5<br>
            Jl. Raya Pos Pengumben,<br>
            Jakarta Barat 11550<br><br>
            Telp. 021.53667775<br>
            Email. <span class="link-text">info@hopelmarlogistics.com</span><br>
            <span class="link-text">www.hopelmarlogistics.com</span>
          </div>
        </div>
        <div class="meta-col">
          <h1 class="q-title">QUOTATION</h1>
          <table class="q-meta">
            <tbody>
              <tr><th>Date</th><td>${escapeHtml(formatDate(quotation.issuedAt || new Date().toISOString()))}</td></tr>
              <tr><th>Quotation No.</th><td>${escapeHtml(quotation.quotationNo || '')}</td></tr>
              <tr><th>RFQ No.</th><td>${escapeHtml(quotation.rfqNo || '')}</td></tr>
              <tr><th>To</th><td>${toValue}</td></tr>
              <tr><th>Attn</th><td>${escapeHtml(customer?.contactPerson || '')}</td></tr>
              <tr><th>Phone</th><td>${escapeHtml(customer?.phone || '')}</td></tr>
              <tr><th>Services</th><td>${escapeHtml(quotation.serviceType || '')}</td></tr>
              <tr><th>Incoterm</th><td>${escapeHtml(quotation.incoterm || '')}</td></tr>
            </tbody>
          </table>
        </div>
      </header>

      <p class="intro">In response to your inquiry, we are pleased to submit our offer as below for your review and perusal :</p>

      ${pricingContent}

      <section class="terms-wrap">
        <div class="terms">
          <strong>Remarks :</strong>
          <ol>
            <li>Above rates are valid for general cargo only</li>
            <li>Above rates are subject to change with prior notice</li>
            <li>Above rates are subject to VAT 1.1% (applicable to freight)</li>
            <li>Above rates are subject to VAT 11% (applicable to customs clearance only)</li>
            <li>Above rates are excluding Marine Insurance (0.18% x TSI) + Adm USD 5 (Min Usd 35)</li>
            <li>We charged based on CBM or Weight (Ton) whichever is bigger</li>
            <li>Every Importer must have : Import License, NPWP (Tax ID), NIK (Customs Identification Number), and others Import Permit (if needed)</li>
            <li>All transactions as refer to ILFA Terms and Conditions</li>
          </ol>
        </div>
        <p class="closing">Should you need further info or assist, please feel free to contact us.</p>
        <footer class="signatures">
          <div><p>Sincerely yours,</p><strong>YUNITA AMALIA</strong></div>
          <div><p>Approved by,</p><span></span></div>
        </footer>
      </section>
    </main>`;
  const styles = `
    @page {
      size: A4 portrait;
      margin: 11mm 12mm 16mm 12mm;
      @bottom-left {
        content: "MKT-QP01-FR01-00";
        font: 8.5px 'Calibri', 'Carlito', Arial, sans-serif;
        color: #111;
      }
      @bottom-right {
        content: "Page | " counter(page);
        font: 8.5px 'Calibri', 'Carlito', Arial, sans-serif;
        color: #111;
      }
    }
    * { box-sizing: border-box; }
    body { margin: 0; color: #111; font: 9.5px/1.3 'Calibri', 'Carlito', 'Segoe UI', Arial, sans-serif; }
    .quotation { width: 100%; }
    .top-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 18px; margin-bottom: 6px; }
    .brand-col { width: 39%; }
    .brand-col img { display: block; width: 170px; height: auto; margin-bottom: 8px; }
    .addr { font-size: 9.5px; line-height: 1.35; color: #111; }
    .link-text { color: #1155cc; text-decoration: underline; }
    .meta-col { width: 58%; }
    .q-title { margin: 0 0 4px; text-align: right; font-size: 26px; line-height: 1.05; font-weight: 700; letter-spacing: .3px; color: #000; }
    .q-meta { width: 100%; border-collapse: collapse; font-size: 9.5px; }
    .q-meta th, .q-meta td { border-top: 1px dotted #666; border-bottom: 1px dotted #666; padding: 3px 6px; text-align: left; vertical-align: top; }
    .q-meta th { width: 28%; font-weight: 400; border-right: 1px solid #888; white-space: nowrap; }
    .q-meta td { width: 72%; }
    .intro { margin: 6px 0 4px; font-size: 9.5px; line-height: 1.35; }
    table.charges { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 8.5px; margin-bottom: 9px; }
    .charges th, .charges td { border: 1px solid #333; padding: 3px 5px; vertical-align: middle; overflow-wrap: break-word; }
    .charges thead { display: table-header-group; }
    .charges thead tr.band-row th { background: #808080; color: #fff; font-weight: 700; font-size: 9px; text-align: center; padding: 3.5px 5px; }
    .charges thead tr.band-row th.band-spacer { background: #808080; }
    .charges thead tr.col-row th { background: #808080; color: #fff; font-weight: 700; font-size: 8.5px; text-align: center; white-space: nowrap; padding: 3.5px 4px; }
    .charges tbody td { min-height: 16px; }
    .charges td.merged-note { text-align: left; padding: 4px 6px; }
    .number { text-align: right; white-space: nowrap; }
    .ctr { text-align: center; }
    .charges tfoot th { text-align: right; background: #f3f4f6; }
    .charges .total { background: #e5e7eb; font-weight: 700; }
    .terms-wrap { margin-top: 10px; page-break-inside: avoid; }
    .terms { font-size: 9px; line-height: 1.4; }
    .terms ol { margin: 3px 0 0; padding-left: 16px; }
    .terms li { margin: 1.5px 0; }
    .closing { margin: 10px 0 0; font-size: 9px; }
    .signatures { display: flex; justify-content: space-between; margin-top: 14px; page-break-inside: avoid; }
    .signatures div { width: 34%; }
    .signatures p { margin: 0 0 38px; font-size: 9px; }
    .signatures strong { font-size: 9px; font-weight: 400; text-transform: uppercase; }
    .signatures span { display: block; height: 14px; }
    @media print { tr, .terms-wrap, .signatures { page-break-inside: avoid; } }
  `;
  openPrintWindow(`Quotation - ${quotation.quotationNo}`, content, styles);
};

export const printJobOrder = (job: Job) => {
  const fields = [
    job.customerName,
    job.shipmentType,
    job.incoterm,
    job.serviceType || job.mode,
    '-',
    job.vesselOrFlight,
    job.pol,
    job.pod,
    job.etd,
    job.eta,
    '-',
    job.blNumber,
    job.jobNo,
  ];
  const headers = [
    'COMPANY NAME',
    'DIRECTION OF TRADE',
    'INCOTERM',
    'LINE OF SERVICES',
    'QUANTITY',
    'CARRIER',
    'POL',
    'POD',
    'ETD',
    'ETA',
    'AJU PIB',
    'NO. BL/AWB',
    'NO. JOB',
  ];
  const content = `
    <header class="heading">
      <img src="${hopelmarLogo}" alt="Hopelmar Logistics">
      <div><h1>JOB ORDER</h1><p>CUSTOMS DECLARATION MANIFEST</p></div>
    </header>
    <p class="date">Tanggal: ${escapeHtml(formatDate(job.date || new Date().toISOString()))}</p>
    <table>
      <colgroup>${[12, 9, 7, 10, 5, 9, 7, 7, 6, 6, 5, 9, 8].map((width) => `<col style="width:${width}%">`).join('')}</colgroup>
      <thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead>
      <tbody><tr>${fields.map((field) => `<td>${escapeHtml(field || '-')}</td>`).join('')}</tr></tbody>
    </table>
    <footer>PT Hopelmar International · ${escapeHtml(job.jobNo)}</footer>`;
  const styles = `
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #222; font: 8px Arial, sans-serif; }
    .heading { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #8a171a; padding-bottom: 8px; }
    .heading img { width: 155px; height: auto; }
    .heading div { text-align: right; }
    h1 { margin: 0; color: #8a171a; font-size: 18px; letter-spacing: 1px; }
    .heading p { margin: 3px 0 0; font-size: 9px; }
    .date { margin: 12px 0 7px; text-align: right; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    th, td { border: 1px solid #555; padding: 6px 3px; text-align: center; vertical-align: middle; overflow-wrap: anywhere; }
    th { background: #eee; font-size: 7px; }
    td { min-height: 36px; font-size: 8px; }
    footer { border-top: 1px solid #777; margin-top: 12px; padding-top: 5px; color: #555; text-align: right; font-size: 7px; }
  `;
  openPrintWindow(`Job Order - ${job.jobNo}`, content, styles);
};

export const printPnlReport = (report: PnlReport) => {
  const content = `
    <main class="report">
      <header class="letterhead">
        <div class="brand">
          <img src="${hopelmarLogo}" alt="Hopelmar Logistics">
          <div>
            <strong>PT HOPELMAR INTERNATIONAL</strong>
            <p>Freight Forwarding &amp; Logistics</p>
            <address>
              Komplek Perkantoran Permata Executive Apartment, Lantai 2 R.5<br>
              Jl. Raya Pos Pengumben, Jakarta Barat 11550<br>
              Telp. 021.53667775 · info@hopelmarlogistics.com · www.hopelmarlogistics.com
            </address>
          </div>
        </div>
        <div class="heading">
          <p class="eyebrow">LAPORAN KEUANGAN</p>
          <h1>Laporan Margin &amp; PNL</h1>
          <p class="report-date">Tanggal laporan: ${escapeHtml(report.createdAt)}</p>
        </div>
      </header>
      <section class="summary" aria-label="Ringkasan PNL">
        <article class="metric jobs">
          <span>Jumlah Job</span>
          <strong>${escapeHtml(String(report.jobCount))}</strong>
          <small>job selesai</small>
        </article>
        <article class="metric">
          <span>Revenue</span>
          <strong>${escapeHtml(formatCurrency(report.totalRevenue))}</strong>
        </article>
        <article class="metric">
          <span>Cost</span>
          <strong>${escapeHtml(formatCurrency(report.totalCost))}</strong>
        </article>
        <article class="metric margin">
          <span>Margin</span>
          <strong>${escapeHtml(formatCurrency(report.margin))}</strong>
          <small>Revenue dikurangi Cost</small>
        </article>
      </section>
      <p class="method">Ringkasan ini berdasarkan snapshot laporan saat dibuat.</p>
      <footer>Dicetak dari Hopelmar Job Tracker · ${escapeHtml(new Date().toLocaleString('id-ID'))}</footer>
    </main>`;
  const styles = `
    @page { size: A4 portrait; margin: 16mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #1f2937; font: 10px Arial, sans-serif; }
    .letterhead { display: flex; justify-content: space-between; align-items: flex-start; gap: 20px; border-bottom: 3px solid #8a171a; padding-bottom: 14px; }
    .brand { display: flex; align-items: flex-start; gap: 14px; max-width: 58%; }
    .brand img { display: block; width: 175px; height: auto; }
    .brand strong { display: block; margin: 2px 0 3px; color: #8a171a; font-size: 9px; letter-spacing: .06em; }
    .brand p { margin: 0 0 5px; color: #4b5563; font-size: 8px; }
    address { color: #6b7280; font-size: 7px; font-style: normal; line-height: 1.5; }
    .heading { max-width: 42%; text-align: right; }
    .eyebrow { margin: 0 0 6px; color: #8a171a; font-size: 8px; font-weight: 700; letter-spacing: .16em; }
    h1 { margin: 0; color: #111827; font-size: 19px; line-height: 1.2; }
    .report-date { margin: 8px 0 0; color: #6b7280; font-size: 9px; }
    .summary { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 24px; }
    .metric { min-height: 92px; padding: 15px 16px; border: 1px solid #e5e7eb; border-radius: 8px; background: #f9fafb; }
    .metric span, .metric small { display: block; color: #6b7280; font-size: 9px; }
    .metric strong { display: block; margin: 10px 0 3px; color: #111827; font-size: 18px; }
    .metric.jobs strong { font-size: 22px; }
    .metric.margin { border-color: #e8c5c6; background: #fbf5f5; }
    .metric.margin strong { color: #8a171a; }
    .method { margin-top: 18px; color: #6b7280; font-size: 8px; }
    footer { margin-top: 36px; border-top: 1px solid #e5e7eb; padding-top: 8px; color: #9ca3af; font-size: 8px; }
    @media print { .metric { break-inside: avoid; } }
  `;
  openPrintWindow(`Laporan Margin & PNL - ${report.createdAt}`, content, styles);
};

export const printDocument = (
  title: string,
  reference: string,
  rows: PrintDocumentRow[],
  table?: PrintDocumentTable,
) => {
  const rowMarkup = rows.map(({ label, value }) => `
    <tr>
      <th>${escapeHtml(label)}</th>
      <td>${escapeHtml(value || '-')}</td>
    </tr>
  `).join('');
  const tableMarkup = table ? `
    <table class="items">
      <colgroup>${getPrintColumnWidths(table.headers).map((width) => `<col style="width:${width}">`).join('')}</colgroup>
      <thead><tr>${table.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead>
      <tbody>${table.rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell || '-')}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>
  ` : '';

  const styles = `
          @page { size: A4 portrait; margin: 14mm 15mm; }
          * { box-sizing: border-box; }
          body { color: #0f172a; font: 12px/1.4 Arial, sans-serif; margin: 0; }
          .document-header { align-items: flex-start; border-bottom: 3px solid #8a171a; display: flex; gap: 18px; justify-content: space-between; margin-bottom: 18px; padding-bottom: 12px; }
          .brand { align-items: flex-start; display: flex; gap: 12px; max-width: 58%; }
          .brand img { display: block; height: auto; width: 155px; }
          .brand .company { color: #8a171a; font-size: 9px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
          .address { color: #6b7280; font-size: 8px; line-height: 1.45; margin-top: 4px; }
          .document-title { max-width: 42%; text-align: right; }
          .document-title h1 { color: #111827; font-size: 18px; margin: 0 0 5px; }
          .document-title .reference { color: #475569; font-size: 10px; overflow-wrap: anywhere; }
          table { border-collapse: collapse; width: 100%; }
          thead { display: table-header-group; }
          th, td { border-bottom: 1px solid #e2e8f0; padding: 8px 10px; text-align: left; vertical-align: top; }
          th { color: #475569; font-size: 11px; font-weight: 600; width: 32%; }
          td { font-size: 11.5px; white-space: pre-wrap; overflow-wrap: anywhere; }
          .items { margin: 16px 0 20px; table-layout: fixed; }
          .items th { background: #8a171a; color: #fff; text-align: center; width: auto; font-size: 10.5px; border: 1px solid #8a171a; padding: 7px 6px; }
          .items td { border: 1px solid #cbd5e1; overflow-wrap: anywhere; font-size: 10.5px; padding: 6px; }
          footer { border-top: 1px solid #cbd5e1; color: #64748b; font-size: 9px; margin-top: 28px; padding-top: 8px; }
          @media print { tr { page-break-inside: avoid; } }
        `;
  const content = `
        <header class="document-header">
          <div class="brand">
            <img src="${hopelmarLogo}" alt="Hopelmar Logistics">
            <div>
              <div class="company">PT HOPELMAR INTERNATIONAL</div>
              <div class="address">Freight Forwarding &amp; Logistics<br>Jakarta Barat 11550 · 021.53667775<br>info@hopelmarlogistics.com</div>
            </div>
          </div>
          <div class="document-title">
            <h1>${escapeHtml(title)}</h1>
            <div class="reference">${escapeHtml(reference)}</div>
          </div>
        </header>
        ${tableMarkup}
        <table><tbody>${rowMarkup}</tbody></table>
        <footer>Dicetak dari Hopelmar Job Tracker · ${escapeHtml(new Date().toLocaleString('id-ID'))}</footer>
      `;
  openPrintWindow(`${title} - ${reference}`, content, styles);
};

const formatAcctNumber = (value: number) => {
  if (!Number.isFinite(value) || value === 0) return '-';
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const formatIdrPlain = (value: number) => {
  if (!Number.isFinite(value) || value === 0) return '';
  return `Rp${Math.round(value).toLocaleString('en-US')}`;
};

const hopelmarAddressHtml = `
  <div class="addr">
    Komplek Perkantoran Apartemen<br>
    Permata Executive Lantai.2 R.5<br>
    Jl. Raya Pos Pengumben,<br>
    Jakarta Barat 11550<br>
    Telp. 021.53667775<br>
    Email. info@hopelmarlogistics.com<br>
    www.hopelmarlogistics.com
  </div>`;

const hopelmarBankBoxHtml = (isSoa = false, bankAccountKey?: BankAccountKey) => {
  const bank = getBankAccountOption(bankAccountKey);
  return `
  <div class="bank-box">
    <div class="bank-intro">Kindly transfer your payment to our Account</div>
    <table class="bank-table">
      <tbody>
        <tr><td class="bk-label">COMPANY NAME</td><td class="bk-colon">:</td><td class="bk-val bold">${escapeHtml(bank.companyName)}</td></tr>
        <tr><td class="bk-label">COMPANY ADDRESS</td><td class="bk-colon">:</td><td class="bk-val">${bank.companyAddress}</td></tr>
        <tr><td class="bk-label">ACCOUNT No</td><td class="bk-colon">:</td><td class="bk-val bold">${escapeHtml(bank.accountNo)}</td></tr>
        <tr><td class="bk-label">BENEFICIARY BANK</td><td class="bk-colon">:</td><td class="bk-val">${escapeHtml(bank.bankName)}</td></tr>
        <tr><td class="bk-label">BENEFICIARY BANK ADDRESS</td><td class="bk-colon">:</td><td class="bk-val">${escapeHtml(bank.bankAddress)}</td></tr>
        <tr><td class="bk-label">SWIFT CODE</td><td class="bk-colon">:</td><td class="bk-val">${escapeHtml(bank.swiftCode)}</td></tr>
      </tbody>
    </table>
    <div class="bank-note">
      ${isSoa
        ? 'Please submit your bank remitance slip to our Finance Department. Every payment by Check / Bilyet Giro is only considered valid after the Check / Bilyet Giro can be cashed or cleared.'
        : 'Please submit your bank remitance slip to our Finance Department. Every payment by Check / Bilyet Giro is only considered valid after the Check / Bilyet Giro can be cashed or cleared. This invoice is considered valid if the money has been received in our account.'}
    </div>
  </div>`;
};

const fmDocumentBaseStyles = `
  @page { size: A4 portrait; margin: 10mm 13mm; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #000; font: 11px/1.25 'Calibri', 'Carlito', 'Segoe UI', Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .doc-wrap { width: 100%; }
  .top-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; margin-bottom: 10px; }
  .brand-col { width: 41%; }
  .brand-col img { display: block; width: 180px; height: auto; margin-bottom: 6px; }
  .addr { font-size: 10.5px; line-height: 1.32; color: #4d4d4d; }
  .meta-col { width: 57%; }
  .doc-title { margin: 14px 0 10px; text-align: right; font-size: 25px; line-height: 1.08; font-weight: 700; letter-spacing: .4px; color: #000; font-family: 'Calibri', 'Carlito', 'Segoe UI', Arial, sans-serif; }
  .meta-table { width: 100%; border-collapse: collapse; font-size: 10.5px; line-height: 1.3; }
  .meta-table td { border-top: 1px solid #595959; border-bottom: 1px solid #595959; padding: 2.5px 4px; vertical-align: top; }
  .meta-table td.m-key { width: 27%; font-weight: 400; white-space: nowrap; }
  .meta-table td.m-sep { width: 3%; text-align: center; font-weight: 400; }
  .meta-table td.m-val { width: 70%; font-weight: 400; overflow-wrap: anywhere; }
  .kurs-row { text-align: right; font-weight: 700; font-size: 10.5px; margin: 6px 2px 4px; }
  .main-table { width: 100%; border-collapse: collapse; border: 1.8px solid #000; font-size: 10px; }
  .main-table thead { display: table-header-group; }
  .main-table th, .main-table td { border: 1px solid #000; padding: 3px 6px; vertical-align: middle; min-height: 18px; }
  .main-table thead th { text-align: center; font-weight: 700; background: #fff; color: #800000; font-size: 10px; border-bottom: 1.5px solid #000; padding: 4px 5px; }
  .banner-row td { background: #808080 !important; color: #fff !important; font-weight: 700; text-align: center; font-size: 9.5px; padding: 3px 6px; letter-spacing: .15px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .cat-row td { font-weight: 700; background: #bfbfbf !important; color: #000; border-left: none; border-right: none; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .cat-row td:first-child { border-left: 1px solid #000; }
  .cat-row td:last-child { border-right: 1px solid #000; }
  .ins-row td { font-weight: 700; background: #a6a6a6 !important; color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .ins-label-flex { display: flex; justify-content: space-between; align-items: center; gap: 12px; width: 100%; }
  .sep-row td { background: #a6a6a6 !important; height: 10px; padding: 0 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .num { text-align: right; white-space: nowrap; }
  .ctr { text-align: center; white-space: nowrap; }
  .in-words-cell { vertical-align: top !important; padding: 4px 8px !important; }
  .in-words-label { font-weight: 400; margin-bottom: 10px; display: block; font-size: 10px; }
  .in-words-text { text-align: center; font-style: italic; font-size: 10px; line-height: 1.35; display: block; padding: 2px 8px; }
  .sum-label { font-weight: 700; text-align: right; padding-right: 6px !important; font-size: 10px; }
  .sum-full { background: #f2f2f2; font-weight: 700; }
  .bank-box { margin-top: 10px; border: 1.5px solid #000; padding: 6px 10px; font-size: 9.5px; page-break-inside: avoid; }
  .bank-intro { font-size: 8.5px; color: #595959; margin-bottom: 4px; }
  .bank-table { width: 100%; border-collapse: collapse; }
  .bank-table td { padding: 1.5px 3px; vertical-align: top; font-size: 9.5px; }
  .bk-label { width: 30%; padding-left: 12px !important; white-space: nowrap; }
  .bk-colon { width: 3%; text-align: center; }
  .bk-val { width: 67%; }
  .bold { font-weight: 700; }
  .bank-note { margin-top: 6px; font-size: 8px; color: #404040; text-align: center; line-height: 1.3; }
  .sig-block { margin-top: 24px; margin-left: 0; width: 190px; text-align: left; page-break-inside: avoid; }
  .sig-block p { margin: 0 0 56px; font-size: 10.5px; font-weight: 700; }
  .sig-block strong { font-size: 10.5px; font-weight: 700; }
  @media print { tr, .bank-box, .sig-block { page-break-inside: avoid; } }
`;

export const printInvoiceDocument = (invoice: Invoice, customer?: CustomerAccount, job?: Job) => {
  const sections: InvoiceCategorySection[] = invoice.sections && invoice.sections.length > 0
    ? invoice.sections
    : [
        {
          id: 'default',
          title: '',
          lines: (invoice.lineItems && invoice.lineItems.length > 0
            ? invoice.lineItems
            : [{ description: 'Freight & Logistics Service', amount: invoice.subtotal }]
          ).map((item) => ({
            description: item.description,
            currency: 'IDR',
            exchangeRate: 1,
            unitPrice: item.amount,
            quantity: 1,
            amountIdr: item.amount,
          })),
        },
      ];

  const allColumns = getInvoiceSectionColumns(sections[0]);
  const standardFieldSet = new Set(['description', 'currency', 'exchangeRate', 'unitPrice', 'quantity', 'amountIdr']);
  const hasCustomColumns = sections.some((sec) => {
    const cols = getInvoiceSectionColumns(sec);
    return cols.some((col) => !col.field || !standardFieldSet.has(col.field));
  });

  const foreignRates = new Map<string, number>();
  Object.entries(invoice.currencyRates || {}).forEach(([code, rate]) => {
    if (code && code.toUpperCase() !== 'IDR' && rate > 0) {
      foreignRates.set(code.toUpperCase(), rate);
    }
  });
  sections.forEach((sec) => {
    sec.lines.forEach((line) => {
      const code = (line.currency || 'IDR').toUpperCase();
      if (code !== 'IDR' && line.exchangeRate > 0 && !foreignRates.has(code)) {
        foreignRates.set(code, line.exchangeRate);
      }
    });
  });

  const kursHtml = Array.from(foreignRates.entries())
    .map(([code, rate]) => `<div class="kurs-row">KURS ${escapeHtml(code)} - IDR : &nbsp;&nbsp; ${escapeHtml(formatAcctNumber(rate))}</div>`)
    .join('');

  const primaryForeignCurrency = Array.from(foreignRates.keys())[0];
  const unitPriceHeaderLabel = primaryForeignCurrency ? `UNIT PRICE (${primaryForeignCurrency})` : 'UNIT PRICE (IDR)';

  // Build table columns
  const displayCols = hasCustomColumns
    ? allColumns
    : [
        { id: 'description', label: 'DESCRIPTION', field: 'description' as const },
        { id: 'unitPrice', label: unitPriceHeaderLabel, field: 'unitPrice' as const },
        { id: 'quantity', label: 'QTY', field: 'quantity' as const },
        { id: 'amountIdr', label: 'AMOUNT (IDR)', field: 'amountIdr' as const },
      ];

  const totalColSpan = 1 + displayCols.length; // No + displayCols
  const labelColSpan = displayCols.length >= 3 ? 2 : 1;
  const leftSummarySpan = Math.max(1, totalColSpan - labelColSpan - 1);

  let bodyRowsHtml = '';
  if (invoice.shipmentHeader) {
    bodyRowsHtml += `<tr class="banner-row"><td colspan="${totalColSpan}">${escapeHtml(invoice.shipmentHeader)}</td></tr>`;
  }

  sections.forEach((sec) => {
    const secHasIdrOnly = sec.lines.length > 0 && sec.lines.every((l) => (l.currency || 'IDR').toUpperCase() === 'IDR');
    const showIdrMarker = Boolean(primaryForeignCurrency) && secHasIdrOnly;
    if (sec.title.trim()) {
      bodyRowsHtml += `<tr class="cat-row"><td colspan="${Math.max(1, totalColSpan - 1)}">${escapeHtml(sec.title.trim())}</td><td class="ctr">${showIdrMarker ? 'IDR' : ''}</td></tr>`;
    }
    let lineIndex = 0;
    sec.lines.forEach((line) => {
      lineIndex += 1;
      const lineCcy = (line.currency || 'IDR').toUpperCase();
      const cells = displayCols.map((col) => {
        if (!col.field) {
          return `<td>${escapeHtml(String(line.additionalFields?.[col.id] ?? ''))}</td>`;
        }
        switch (col.field) {
          case 'description':
            return `<td>${escapeHtml(line.description || '-')}</td>`;
          case 'currency':
            return `<td class="ctr">${escapeHtml(lineCcy)}</td>`;
          case 'exchangeRate':
            return `<td class="num">${escapeHtml(lineCcy === 'IDR' ? '1' : formatAcctNumber(line.exchangeRate))}</td>`;
          case 'unitPrice': {
            const val = line.unitPrice ? formatAcctNumber(line.unitPrice) : '';
            const prefix = !hasCustomColumns && primaryForeignCurrency && lineCcy !== primaryForeignCurrency && val
              ? `${lineCcy} `
              : '';
            return `<td class="num">${escapeHtml(`${prefix}${val}`)}</td>`;
          }
          case 'quantity':
            return `<td class="ctr">${escapeHtml(line.quantity === 1 || line.quantity === '1' ? '' : String(line.quantity ?? ''))}</td>`;
          case 'amountIdr':
            return `<td class="num">${escapeHtml(line.amountIdr > 0 ? formatAcctNumber(line.amountIdr) : '-')}</td>`;
        }
      }).join('');
      bodyRowsHtml += `<tr><td class="ctr">${lineIndex}</td>${cells}</tr>`;
    });
  });

  if (invoice.insurance?.enabled) {
    const ins = invoice.insurance;
    const insCcy = (ins.currency || 'USD').toUpperCase();
    const minSymbol = insCcy === 'USD' ? '$' : `${insCcy} `;
    const insLabel = `INSURANCE MIN ${minSymbol}${formatAcctNumber(ins.minAmount).replace(/\.00$/, '')}`;
    const insLabelHtml = `<div class="ins-label-flex"><span>${escapeHtml(insLabel)}</span><span>IDR</span></div>`;
    if (!hasCustomColumns && displayCols.length === 4) {
      bodyRowsHtml += `<tr class="ins-row"><td colspan="2">${insLabelHtml}</td><td class="num">${escapeHtml(ins.tsiAmount > 0 ? formatAcctNumber(ins.tsiAmount) : '')}</td><td class="ctr">${escapeHtml(`${ins.percentage || 0}%`)}</td><td class="num">${escapeHtml(ins.amountIdr > 0 ? formatAcctNumber(ins.amountIdr) : '-')}</td></tr>`;
    } else {
      const insCells = displayCols.map((col) => {
        switch (col.field) {
          case 'description':
            return `<td>${insLabelHtml}</td>`;
          case 'currency':
            return `<td class="ctr">${escapeHtml(insCcy)}</td>`;
          case 'unitPrice':
            return `<td class="num">${escapeHtml(ins.tsiAmount > 0 ? formatAcctNumber(ins.tsiAmount) : '')}</td>`;
          case 'quantity':
            return `<td class="ctr">${escapeHtml(`${ins.percentage || 0}%`)}</td>`;
          case 'amountIdr':
            return `<td class="num">${escapeHtml(ins.amountIdr > 0 ? formatAcctNumber(ins.amountIdr) : '-')}</td>`;
          default:
            return '<td></td>';
        }
      }).join('');
      bodyRowsHtml += `<tr class="ins-row"><td></td>${insCells}</tr>`;
    }
  }

  const subtotal = invoice.subtotal ?? invoice.totalSelling;
  const vatTaxBase = invoice.vatTaxBase ?? subtotal;
  const taxAmount = invoice.taxAmount ?? 0;
  const stampFee = invoice.stampFee ?? 0;
  const totalSelling = invoice.totalSelling;
  const inWords = invoice.inWords || numberToIndonesianWords(totalSelling);

  const content = `
    <main class="doc-wrap">
      <header class="top-header">
        <div class="brand-col">
          <img src="${hopelmarLogo}" alt="Hopelmar Logistics">
          ${hopelmarAddressHtml}
        </div>
        <div class="meta-col">
          <h1 class="doc-title">INVOICE</h1>
          <table class="meta-table">
            <tbody>
              <tr><td class="m-key">DATE</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(formatDisplayDateId(invoice.issueDate))}</td></tr>
              <tr><td class="m-key">INVOICE No</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(invoice.invoiceNo)}</td></tr>
              <tr><td class="m-key">BILL TO</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(invoice.customerName)}</td></tr>
              <tr><td class="m-key">ATTN</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(invoice.attn || customer?.contactPerson || '-')}</td></tr>
              <tr><td class="m-key">AWB No</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(invoice.awbNo || job?.blNumber || '-')}</td></tr>
              <tr><td class="m-key">No. PENGAJUAN</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(invoice.pengajuanNo || job?.pibAjuNo || '-')}</td></tr>
              ${invoice.referenceNote ? `<tr><td class="m-key">REFERENCE</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(invoice.referenceNote)}</td></tr>` : ''}
            </tbody>
          </table>
        </div>
      </header>

      ${kursHtml}

      <table class="main-table">
        <thead>
          <tr>
            <th style="width:28px;">No</th>
            ${displayCols.map((col) => {
              const colStyle = col.field === 'unitPrice'
                ? ' style="width:110px;"'
                : col.field === 'quantity'
                  ? ' style="width:52px;"'
                  : col.field === 'amountIdr'
                    ? ' style="width:115px;"'
                    : col.field === 'currency'
                      ? ' style="width:56px;"'
                      : col.field === 'exchangeRate'
                        ? ' style="width:76px;"'
                        : '';
              return `<th${colStyle}>${escapeHtml(col.label)}</th>`;
            }).join('')}
          </tr>
        </thead>
        <tbody>
          ${bodyRowsHtml}
          <tr>
            <td colspan="${leftSummarySpan}" rowspan="5" class="in-words-cell">
              <span class="in-words-label">in words :</span>
              <span class="in-words-text">${escapeHtml(inWords)}</span>
            </td>
            <td colspan="${labelColSpan}" class="sum-label">Total Sales</td>
            <td class="num bold">${escapeHtml(formatAcctNumber(subtotal))}</td>
          </tr>
          <tr>
            <td colspan="${labelColSpan}" class="sum-label">VAT Tax Base</td>
            <td class="num">${escapeHtml(formatAcctNumber(vatTaxBase))}</td>
          </tr>
          <tr>
            <td colspan="${labelColSpan}" class="sum-label">VAT</td>
            <td class="num">${escapeHtml(taxAmount > 0 ? formatAcctNumber(taxAmount) : '-')}</td>
          </tr>
          <tr>
            <td colspan="${labelColSpan}" class="sum-label">${escapeHtml(stampFee > 0 && stampFee !== 10000 ? `STAMP ${stampFee}` : 'STAMP 10000')}</td>
            <td class="num">${escapeHtml(stampFee > 0 ? formatAcctNumber(stampFee) : '-')}</td>
          </tr>
          <tr class="sum-full">
            <td colspan="${labelColSpan}" class="sum-label">FULL AMOUNT</td>
            <td class="num bold">${escapeHtml(formatAcctNumber(totalSelling))}</td>
          </tr>
          <tr class="sep-row"><td colspan="${totalColSpan}"></td></tr>
        </tbody>
      </table>

      ${hopelmarBankBoxHtml(false, invoice.bankAccountKey)}

      <div class="sig-block">
        <p>Best Regards,</p>
        <strong>NEDDI ELMAR</strong>
      </div>

    </main>`;

  openPrintWindow(`Invoice - ${invoice.invoiceNo}`, content, fmDocumentBaseStyles);
};

export const printDebitNoteDocument = (
  debitNote: DebitNote,
  invoice?: Invoice,
  customer?: CustomerAccount,
  job?: Job,
) => {
  const dnNo = debitNote.debitNoteNo
    || (debitNote.invoiceNumber.includes('/INV/')
      ? debitNote.invoiceNumber.replace('/INV/', '/DN/')
      : `HOL/DN/${debitNote.jobNumber}`);
  const items = debitNote.items && debitNote.items.length > 0
    ? debitNote.items
    : [{ description: debitNote.reason, unitPrice: debitNote.amount, quantity: 1, amount: debitNote.amount }];
  const minRows = Math.max(10, items.length);
  const stampFee = debitNote.stampFee ?? 0;
  const total = items.reduce((sum, item) => sum + item.amount, 0) || debitNote.amount;
  const fullAmount = total + stampFee;
  const inWords = numberToIndonesianWords(fullAmount);
  const shipmentHeader = debitNote.shipmentHeader
    || invoice?.shipmentHeader
    || (job
      ? `${(job.shipmentType || '').toUpperCase()}-${(job.serviceType || job.mode || '').toUpperCase()} . ${debitNote.customerName.toUpperCase()} . ${(job.origin || '').toUpperCase()} - ${(job.destination || '').toUpperCase()}`
      : '');

  const rowsHtml = Array.from({ length: minRows }, (_, idx) => {
    const item = items[idx];
    if (!item) {
      return `<tr><td class="ctr">&nbsp;</td><td></td><td class="num"></td><td class="ctr"></td><td class="num"></td></tr>`;
    }
    return `<tr>
      <td class="ctr">${idx + 1}</td>
      <td>${escapeHtml(item.description)}</td>
      <td class="num">${escapeHtml(item.unitPrice > 0 ? formatAcctNumber(item.unitPrice) : '')}</td>
      <td class="ctr">${escapeHtml(item.quantity > 1 ? String(item.quantity) : '')}</td>
      <td class="num">${escapeHtml(formatAcctNumber(item.amount))}</td>
    </tr>`;
  }).join('');

  const content = `
    <main class="doc-wrap">
      <header class="top-header">
        <div class="brand-col">
          <img src="${hopelmarLogo}" alt="Hopelmar Logistics">
          ${hopelmarAddressHtml}
        </div>
        <div class="meta-col">
          <h1 class="doc-title">DEBIT NOTE</h1>
          <table class="meta-table">
            <tbody>
              <tr><td class="m-key">DATE</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(formatDisplayDateId(debitNote.createdAt))}</td></tr>
              <tr><td class="m-key">DEBIT NOTE No</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(dnNo)}</td></tr>
              <tr><td class="m-key">BILL TO</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(debitNote.customerName)}</td></tr>
              <tr><td class="m-key">ATTN</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(debitNote.attn || invoice?.attn || customer?.contactPerson || '-')}</td></tr>
              <tr><td class="m-key">AWB No</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(debitNote.awbNo || invoice?.awbNo || job?.blNumber || '-')}</td></tr>
              <tr><td class="m-key">No. PENGAJUAN</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(debitNote.pengajuanNo || invoice?.pengajuanNo || job?.pibAjuNo || '-')}</td></tr>
            </tbody>
          </table>
        </div>
      </header>

      <table class="main-table" style="margin-top: 10px;">
        <thead>
          <tr>
            <th style="width:28px;">No</th>
            <th>DESCRIPTION</th>
            <th style="width:110px;">UNIT PRICE (IDR)</th>
            <th style="width:52px;">QTY</th>
            <th style="width:110px;">AMOUNT (IDR)</th>
          </tr>
        </thead>
        <tbody>
          ${shipmentHeader ? `<tr class="banner-row"><td colspan="5">${escapeHtml(shipmentHeader)}</td></tr>` : ''}
          ${rowsHtml}
          <tr>
            <td colspan="2" rowspan="3" class="in-words-cell">
              <span class="in-words-label">in words :</span>
              <span class="in-words-text">${escapeHtml(inWords)}</span>
            </td>
            <td colspan="2" class="sum-label">Total</td>
            <td class="num bold">${escapeHtml(formatAcctNumber(total))}</td>
          </tr>
          <tr>
            <td colspan="2" class="sum-label">STAMP 10000</td>
            <td class="num">${escapeHtml(stampFee > 0 ? formatAcctNumber(stampFee) : '-')}</td>
          </tr>
          <tr class="sum-full">
            <td colspan="2" class="sum-label">FULL AMOUNT</td>
            <td class="num bold">${escapeHtml(formatAcctNumber(fullAmount))}</td>
          </tr>
        </tbody>
      </table>

      ${hopelmarBankBoxHtml(false, debitNote.bankAccountKey)}

      <div class="sig-block">
        <p>Best Regards,</p>
        <strong>NEDDI ELMAR</strong>
      </div>

    </main>`;

  openPrintWindow(`Debit Note - ${dnNo}`, content, fmDocumentBaseStyles);
};

export const printSoaDocument = (soa: {
  customerName: string;
  attn: string;
  asOfDateIso: string;
  rows: SoaRow[];
  totalInvoiceIdr: number;
  totalDebitNoteIdr: number;
  totalBillingIdr: number;
  totalBalance: number;
  aging: SoaAgingSummary;
}) => {
  const rowsHtml = soa.rows.map((row, idx) => `
    <tr>
      <td class="ctr">${idx + 1}</td>
      <td class="ctr">${escapeHtml(formatShortDmy(row.invoice.issueDate))}</td>
      <td class="ctr">${escapeHtml(row.invoice.invoiceNo)}</td>
      <td class="num">${escapeHtml(formatAcctNumber(row.invoiceAmount))}</td>
      <td class="num">${escapeHtml(row.debitNoteAmount > 0 ? formatAcctNumber(row.debitNoteAmount) : '-')}</td>
      <td class="num">${escapeHtml(formatAcctNumber(row.billingTotal))}</td>
      <td class="ctr">${escapeHtml(formatShortDmy(row.invoice.dueDate))}</td>
      <td class="num">${escapeHtml(row.paidAmount > 0 ? formatAcctNumber(row.balance) : '')}</td>
    </tr>
  `).join('');

  const content = `
    <main class="doc-wrap">
      <header class="top-header">
        <div class="brand-col">
          <img src="${hopelmarLogo}" alt="Hopelmar Logistics">
          ${hopelmarAddressHtml}
        </div>
        <div class="meta-col">
          <h1 class="doc-title" style="font-size:21px;margin-top:16px;margin-bottom:10px;">STATEMENT OF ACCOUNTS</h1>
          <table class="meta-table">
            <tbody>
              <tr><td class="m-key">DATE</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(formatDisplayDateId(soa.asOfDateIso))}</td></tr>
              <tr><td class="m-key">TO</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(soa.customerName)}</td></tr>
              <tr><td class="m-key">ATTN</td><td class="m-sep">:</td><td class="m-val">${escapeHtml(soa.attn || '-')}</td></tr>
              <tr><td class="m-key">CURRENCY</td><td class="m-sep">:</td><td class="m-val">IDR</td></tr>
            </tbody>
          </table>
        </div>
      </header>

      <table class="main-table" style="margin-top:14px;">
        <thead>
          <tr>
            <th style="width:26px;">No</th>
            <th style="width:72px;">DATE</th>
            <th style="width:108px;">INVOICE NO.</th>
            <th>INVOICE<br>IDR</th>
            <th>DEBIT NOTE<br>IDR</th>
            <th>BILLING TOTAL<br>IDR</th>
            <th style="width:72px;">DUE DATE</th>
            <th>BALANCE</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          <tr class="bold">
            <td colspan="3"></td>
            <td class="num">${escapeHtml(formatAcctNumber(soa.totalInvoiceIdr))}</td>
            <td class="num">${escapeHtml(soa.totalDebitNoteIdr > 0 ? formatAcctNumber(soa.totalDebitNoteIdr) : '-')}</td>
            <td class="num">${escapeHtml(formatAcctNumber(soa.totalBillingIdr))}</td>
            <td></td>
            <td class="num">${escapeHtml(soa.totalBalance !== soa.totalBillingIdr ? formatAcctNumber(soa.totalBalance) : '')}</td>
          </tr>
          <tr>
            <td colspan="8" style="height:14px;"></td>
          </tr>
          <tr>
            <td colspan="6" class="sum-label" style="border-left:1.8px solid #000;">CURRENT</td>
            <td class="ctr bold">IDR</td>
            <td class="num">${escapeHtml(soa.aging.current > 0 ? formatAcctNumber(soa.aging.current) : '-')}</td>
          </tr>
          <tr>
            <td colspan="6" class="sum-label" style="border-left:1.8px solid #000;">1 - 15 DAYS PAST DUE</td>
            <td class="ctr bold">IDR</td>
            <td class="num">${escapeHtml(soa.aging.days1To15 > 0 ? formatAcctNumber(soa.aging.days1To15) : '-')}</td>
          </tr>
          <tr>
            <td colspan="6" class="sum-label" style="border-left:1.8px solid #000;">15 - 30 DAYS PAST DUE</td>
            <td class="ctr bold">IDR</td>
            <td class="num">${escapeHtml(soa.aging.days15To30 > 0 ? formatAcctNumber(soa.aging.days15To30) : '-')}</td>
          </tr>
          <tr>
            <td colspan="6" class="sum-label" style="border-left:1.8px solid #000;">OVER 30 DAYS PAST DUE</td>
            <td class="ctr bold">IDR</td>
            <td class="num">${escapeHtml(soa.aging.over30 > 0 ? formatAcctNumber(soa.aging.over30) : '-')}</td>
          </tr>
          <tr style="background:#e5e5e5;" class="bold">
            <td colspan="6" class="sum-label" style="border-left:1.8px solid #000;background:#e5e5e5;">AMOUNT DUE</td>
            <td class="ctr bold" style="background:#e5e5e5;">IDR</td>
            <td class="num bold" style="background:#e5e5e5;">${escapeHtml(formatAcctNumber(soa.aging.amountDue))}</td>
          </tr>
        </tbody>
      </table>

      ${hopelmarBankBoxHtml(true)}

      <div class="sig-block">
        <p>Best Regards,</p>
        <strong>NEDDI ELMAR</strong>
      </div>

    </main>`;

  openPrintWindow(`SOA - ${soa.customerName}`, content, fmDocumentBaseStyles);
};

export const printPettyCashReport = (entries: PettyCashEntry[], periodLabel: string) => {
  const { rows, totals } = buildPettyCashReportRows(entries);
  const categoryLabels: Record<string, string> = {
    Transport: 'Transport',
    Konsumsi: 'Konsumsi',
    ATK: 'ATK',
    Listrik: 'Listrik',
    Parkir: 'Parkir',
    Pantry: 'Pantry',
    'Uang Makan': 'Uang Makan',
    'Lain-lain': 'Lain-lain',
  };

  const rowsHtml = rows.map((row) => `
    <tr>
      <td class="ctr" style="width:28px;">${escapeHtml(row.monthLabel)}</td>
      <td class="ctr" style="width:22px;">${escapeHtml(row.dayNumber)}</td>
      <td>${escapeHtml(row.description)}</td>
      <td class="num">${escapeHtml(formatIdrPlain(row.debit))}</td>
      <td class="num">${escapeHtml(formatIdrPlain(row.kredit))}</td>
      ${PETTY_CASH_CATEGORIES.map((cat) => `<td class="num">${escapeHtml(formatIdrPlain(row.categories[cat]))}</td>`).join('')}
    </tr>
  `).join('');

  const content = `
    <main class="kas-wrap">
      <h1>LAPORAN KAS KECIL</h1>
      <p class="period">${escapeHtml(periodLabel)}</p>
      <table>
        <thead>
          <tr>
            <th colspan="2" rowspan="2">Tanggal</th>
            <th rowspan="2" style="width:26%;">Keterangan</th>
            <th rowspan="2">Debit</th>
            <th rowspan="2">Kredit</th>
            <th colspan="8">Pos Pengeluaran</th>
          </tr>
          <tr>
            ${PETTY_CASH_CATEGORIES.map((cat) => `<th>${escapeHtml(categoryLabels[cat] || cat)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || '<tr><td></td><td></td><td>Belum ada transaksi pada periode ini</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>'}
          <tr class="total-row">
            <td colspan="3" class="ctr bold">TOTAL</td>
            <td class="num bold">${escapeHtml(formatIdrPlain(totals.debit) || 'Rp0')}</td>
            <td class="num bold">${escapeHtml(formatIdrPlain(totals.kredit) || 'Rp0')}</td>
            ${PETTY_CASH_CATEGORIES.map((cat) => `<td class="num bold">${escapeHtml(formatIdrPlain(totals.categories[cat]) || 'Rp0')}</td>`).join('')}
          </tr>
          <tr>
            <td colspan="3" class="bold" style="border:none;">Total Pengeluaran (Kredit)</td>
            <td style="border:none;"></td>
            <td class="num bold" style="border:1px solid #333;background:#f8fafc;">${escapeHtml(formatIdrPlain(totals.kredit) || 'Rp0')}</td>
            <td colspan="8" style="border:none;"></td>
          </tr>
          <tr>
            <td colspan="3" class="bold" style="border:none;">Sisa Saldo</td>
            <td style="border:none;"></td>
            <td class="num bold saldo-cell">${escapeHtml(formatIdrPlain(totals.endingBalance) || 'Rp0')}</td>
            <td colspan="8" style="border:none;"></td>
          </tr>
        </tbody>
      </table>
      <footer class="approval">
        <div>
          <p>Dibuat oleh,</p>
          <span class="line">Admin Invoice</span>
        </div>
        <div>
          <p>Diketahui / Disetujui oleh,</p>
          <span class="line">Atasan / Pimpinan</span>
        </div>
      </footer>
    </main>`;

  const styles = `
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #000; font: 9px 'Calibri', 'Carlito', 'Segoe UI', Arial, sans-serif; }
    h1 { margin: 0; text-align: center; font-size: 14px; font-weight: 700; letter-spacing: .3px; }
    .period { margin: 2px 0 8px; text-align: center; font-size: 10.5px; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    thead { display: table-header-group; }
    th, td { border: 1px solid #333; padding: 3.5px 4.5px; vertical-align: middle; overflow-wrap: anywhere; }
    thead th { background: #f1f5f9; text-align: center; font-weight: 700; font-size: 8px; }
    .ctr { text-align: center; }
    .num { text-align: right; white-space: nowrap; }
    .bold { font-weight: 700; }
    .total-row { background: #f8fafc; }
    .saldo-cell { background: #ffff00; border: 1.5px solid #111; }
    .approval { display: flex; justify-content: space-between; margin-top: 22px; padding: 0 36px; page-break-inside: avoid; }
    .approval div { width: 180px; text-align: center; }
    .approval p { margin: 0 0 38px; font-size: 9px; }
    .approval .line { display: inline-block; border-top: 1px solid #111; padding-top: 3px; min-width: 140px; font-weight: 700; font-size: 9px; }
    @media print { tr, .approval { page-break-inside: avoid; } }
  `;

  openPrintWindow(`Laporan Kas Kecil - ${periodLabel}`, content, styles);
};

