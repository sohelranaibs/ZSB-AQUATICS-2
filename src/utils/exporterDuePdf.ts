import { jsPDF } from 'jspdf';
import { CompanyProfile } from '../types/index.ts';
import {
  formatCurrency,
  formatDate,
  formatDateImageStyle,
  formatRMB,
} from './calculations.ts';
import {
  DEFAULT_EXPORTER_OVERDUE_DAYS,
  ExporterDueNotificationItem,
} from './exporterDueNotifications.ts';
import {
  ensureCompanyLogoDataUrl,
  getCachedCompanyLogoDataUrl,
} from './pdfGenerator.ts';
import {
  A4_PAGE_WIDTH_MM,
  A4_PAGE_HEIGHT_MM,
  A4_PAD_CONTENT_TOP_Y_MM,
  A4_PAD_CONTENT_BOTTOM_Y_MM,
  drawPdfCompanyPadFrame,
} from './companyPadLayout.ts';

export interface ExporterDuePdfInput {
  items: ExporterDueNotificationItem[];
  companyProfile: CompanyProfile;
  selectedExporter?: string;
  filterLabel?: string;
  invoiceNumber?: string;
  overdueThresholdDays?: number;
  rmbExchangeRate?: number;
  referenceDate?: string;
  logoDataUrl?: string | null;
}

export interface ExporterDuePdfRow {
  sl: string;
  dateFormatted: string;
  shippingMark: string;
  invoiceNumber: string;
  cargoDetails: string;
  statusLabel: string;
  isOverdue: boolean;
  reportRMBFormatted: string;
  paidRMBFormatted: string;
  dueRMBFormatted: string;
  dueBDTFormatted: string;
}

export interface ExporterDuePdfGroupSummary {
  shippingMark: string;
  invoiceCount: number;
  overdueCount: number;
  totalDueRMBFormatted: string;
  totalDueBDTFormatted: string;
}

export interface ExporterDuePdfPayload {
  filename: string;
  documentTitle: string;
  exporterScopeLabel: string;
  referenceDate: string;
  asOfDateFormatted: string;
  windowLabel: string;
  statusSummaryLabel: string;
  totalDueRMBFormatted: string;
  totalDueBDTFormatted: string;
  totalReportRMBFormatted: string;
  totalPaidRMBFormatted: string;
  currency: string;
  rmbExchangeRate: number;
  overdueCount: number;
  pendingCount: number;
  exporterCount: number;
  rows: ExporterDuePdfRow[];
  byExporter: ExporterDuePdfGroupSummary[];
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function sanitizeFilenameSlug(raw: string, maxLen: number = 32): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
}

export function formatExporterDuePdfFilename(options: {
  selectedExporter?: string;
  invoiceNumber?: string;
  referenceDate?: string;
} = {}): string {
  const parts: string[] = ['ZSB_AQUATICS_EXPORTER_DUE_PAYMENT_NOTIFICATION'];
  const mark = (options.selectedExporter || '').trim().toUpperCase();
  if (mark && mark !== 'ALL') {
    const slug = sanitizeFilenameSlug(mark, 24);
    if (slug) parts.push(slug);
  }
  const inv = (options.invoiceNumber || '').trim();
  if (inv) {
    const invSlug = sanitizeFilenameSlug(inv, 24);
    if (invSlug) parts.push(invSlug);
  }
  const dateTag = (options.referenceDate || new Date().toISOString().slice(0, 10))
    .trim()
    .slice(0, 10)
    .replace(/[^0-9-]/g, '');
  parts.push(dateTag || new Date().toISOString().slice(0, 10));
  return `${parts.join('_')}.pdf`;
}

export function buildExporterDuePdfPayload(
  input: ExporterDuePdfInput
): ExporterDuePdfPayload {
  const items = Array.isArray(input.items) ? input.items : [];
  const currency = input.companyProfile.currency || 'TK';
  const rate =
    Number(input.rmbExchangeRate) > 0
      ? Number(input.rmbExchangeRate)
      : Number(input.companyProfile.rmbExchangeRate) > 0
      ? Number(input.companyProfile.rmbExchangeRate)
      : items[0]?.rmbExchangeRate || 16.5;
  const overdueDays = Math.max(
    1,
    Math.floor(Number(input.overdueThresholdDays) || DEFAULT_EXPORTER_OVERDUE_DAYS)
  );
  const referenceDate =
    (input.referenceDate || '').trim().slice(0, 10) ||
    new Date().toISOString().slice(0, 10);

  const selectedMark = (input.selectedExporter || 'ALL').trim().toUpperCase();
  const isSingleInvoice = Boolean(input.invoiceNumber && items.length === 1);
  const exporterScopeLabel = isSingleInvoice
    ? `${items[0].shippingMark} (${items[0].invoiceNumber})`
    : selectedMark && selectedMark !== 'ALL'
    ? `Exporter: ${selectedMark}`
    : 'ALL EXPORTERS';

  let totalReportRMB = 0;
  let totalPaidRMB = 0;
  let totalDueRMB = 0;
  let totalDueBDT = 0;
  let overdueCount = 0;

  const groupMap = new Map<
    string,
    {
      shippingMark: string;
      invoiceCount: number;
      overdueCount: number;
      totalDueRMB: number;
      totalDueBDT: number;
    }
  >();

  const rows: ExporterDuePdfRow[] = items.map((item, idx) => {
    const isOverdue = item.severity === 'critical' || item.daysPending >= overdueDays;
    if (isOverdue) overdueCount += 1;

    totalReportRMB += Number(item.reportAmountRMB) || 0;
    totalPaidRMB += Number(item.paidAmountRMB) || 0;
    totalDueRMB += Number(item.dueAmountRMB) || 0;
    totalDueBDT += Number(item.dueAmountBDT) || 0;

    const markKey = (item.shippingMark || 'EXPORTER').trim().toUpperCase();
    const existing = groupMap.get(markKey);
    if (existing) {
      existing.invoiceCount += 1;
      if (isOverdue) existing.overdueCount += 1;
      existing.totalDueRMB = round2(existing.totalDueRMB + item.dueAmountRMB);
      existing.totalDueBDT = round2(existing.totalDueBDT + item.dueAmountBDT);
    } else {
      groupMap.set(markKey, {
        shippingMark: item.shippingMark || 'EXPORTER',
        invoiceCount: 1,
        overdueCount: isOverdue ? 1 : 0,
        totalDueRMB: round2(item.dueAmountRMB),
        totalDueBDT: round2(item.dueAmountBDT),
      });
    }

    const cargoParts: string[] = [];
    if (item.flight) {
      cargoParts.push(
        item.destination ? `${item.flight} (${item.destination})` : item.flight
      );
    } else if (item.destination) {
      cargoParts.push(item.destination);
    }
    if (item.box > 0 || item.weightKg > 0) {
      cargoParts.push(`${item.box}B / ${item.weightKg}KG`);
    }

    return {
      sl: String(idx + 1).padStart(2, '0'),
      dateFormatted: item.date ? formatDateImageStyle(item.date) : '-',
      shippingMark: (item.shippingMark || 'EXPORTER').trim(),
      invoiceNumber: (item.invoiceNumber || '-').trim(),
      cargoDetails: cargoParts.join(' · ') || '-',
      statusLabel: item.statusLabel,
      isOverdue,
      reportRMBFormatted: formatRMB(item.reportAmountRMB),
      paidRMBFormatted: formatRMB(item.paidAmountRMB),
      dueRMBFormatted: formatRMB(item.dueAmountRMB),
      dueBDTFormatted: formatCurrency(item.dueAmountBDT, currency),
    };
  });

  const byExporter: ExporterDuePdfGroupSummary[] = Array.from(groupMap.values())
    .sort((a, b) => {
      if (a.overdueCount !== b.overdueCount) return b.overdueCount - a.overdueCount;
      return b.totalDueRMB - a.totalDueRMB;
    })
    .map((grp) => ({
      shippingMark: grp.shippingMark,
      invoiceCount: grp.invoiceCount,
      overdueCount: grp.overdueCount,
      totalDueRMBFormatted: formatRMB(grp.totalDueRMB),
      totalDueBDTFormatted: formatCurrency(grp.totalDueBDT, currency),
    }));

  const pendingCount = Math.max(0, items.length - overdueCount);
  const scopeDesc = input.filterLabel ? `${exporterScopeLabel} · ${input.filterLabel}` : exporterScopeLabel;

  return {
    filename: formatExporterDuePdfFilename({
      selectedExporter: input.selectedExporter,
      invoiceNumber: input.invoiceNumber,
      referenceDate,
    }),
    documentTitle: isSingleInvoice
      ? 'EXPORTER DUE PAYMENT REMINDER NOTICE'
      : 'EXPORTER DUE PAYMENT NOTIFICATION REPORT',
    exporterScopeLabel: scopeDesc,
    referenceDate,
    asOfDateFormatted: formatDate(referenceDate),
    windowLabel: `Overdue >= ${overdueDays}d · Rate ${rate}`,
    statusSummaryLabel: `${items.length} Due (${overdueCount} Overdue · ${pendingCount} Pending)`,
    totalDueRMBFormatted: formatRMB(round2(totalDueRMB)),
    totalDueBDTFormatted: formatCurrency(round2(totalDueBDT), currency),
    totalReportRMBFormatted: formatRMB(round2(totalReportRMB)),
    totalPaidRMBFormatted: formatRMB(round2(totalPaidRMB)),
    currency,
    rmbExchangeRate: rate,
    overdueCount,
    pendingCount,
    exporterCount: byExporter.length,
    rows,
    byExporter,
  };
}

function drawTableHeader(
  pdf: jsPDF,
  margin: number,
  y: number,
  colWidths: number[],
  currency: string
): number {
  const headerHeight = 8;
  const totalWidth = colWidths.reduce((sum, w) => sum + w, 0);

  pdf.setFillColor(39, 62, 86); // #273E56
  pdf.rect(margin, y, totalWidth, headerHeight, 'F');

  pdf.setDrawColor(100, 116, 139);
  pdf.setLineWidth(0.2);

  const headers: { label: string; align: 'center' | 'left' | 'right' }[] = [
    { label: 'SL', align: 'center' },
    { label: 'DATE', align: 'center' },
    { label: 'MARK & INVOICE', align: 'left' },
    { label: 'FLIGHT / CARGO', align: 'left' },
    { label: 'STATUS', align: 'center' },
    { label: 'REPORT (RMB)', align: 'right' },
    { label: 'PAID (RMB)', align: 'right' },
    { label: 'DUE (RMB)', align: 'right' },
    { label: `DUE (${currency})`, align: 'right' },
  ];

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(6.6);
  pdf.setTextColor(255, 255, 255);

  let x = margin;
  headers.forEach((h, idx) => {
    const w = colWidths[idx];
    pdf.rect(x, y, w, headerHeight, 'S');
    const textY = y + 5.2;
    if (h.align === 'center') {
      pdf.text(h.label, x + w / 2, textY, { align: 'center' });
    } else if (h.align === 'right') {
      pdf.text(h.label, x + w - 1.5, textY, { align: 'right' });
    } else {
      pdf.text(h.label, x + 1.5, textY, { align: 'left' });
    }
    x += w;
  });

  return y + headerHeight;
}

export function buildExporterDuePdfDocument(input: ExporterDuePdfInput): {
  pdf: jsPDF;
  payload: ExporterDuePdfPayload;
} {
  const payload = buildExporterDuePdfPayload(input);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = A4_PAGE_WIDTH_MM;
  const margin = 10;
  const contentWidth = pageWidth - margin * 2; // 190mm
  const contentTopY = A4_PAD_CONTENT_TOP_Y_MM + 2; // 36mm
  const bottomSafeY = A4_PAD_CONTENT_BOTTOM_Y_MM - 2; // 278.5mm

  // 9 columns summing to exactly 190mm
  const colWidths = [8, 19, 31, 33, 21, 19, 18, 19, 22];

  const logoDataUrl = input.logoDataUrl ?? getCachedCompanyLogoDataUrl();
  let y = contentTopY;

  // Title Banner
  const titleBadgeW = 114;
  const titleBadgeH = 7;
  pdf.setFillColor(39, 62, 86);
  pdf.roundedRect((pageWidth - titleBadgeW) / 2, y, titleBadgeW, titleBadgeH, 1.2, 1.2, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.4);
  pdf.setTextColor(255, 255, 255);
  pdf.text(payload.documentTitle, pageWidth / 2, y + 4.7, { align: 'center' });
  y += titleBadgeH + 3.5;

  // 4-Column Summary Strip
  const metaH = 14;
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(203, 213, 225);
  pdf.setLineWidth(0.25);
  pdf.roundedRect(margin, y, contentWidth, metaH, 1.2, 1.2, 'FD');

  const metaCols = contentWidth / 4;
  const metaItems: { label: string; value: string; subValue?: string; align: 'left' | 'right' }[] = [
    {
      label: 'EXPORTER / SCOPE',
      value: payload.exporterScopeLabel,
      subValue: `${payload.exporterCount} ${payload.exporterCount === 1 ? 'exporter' : 'exporters'}`,
      align: 'left',
    },
    {
      label: 'REPORT DATE & WINDOW',
      value: payload.asOfDateFormatted,
      subValue: payload.windowLabel,
      align: 'left',
    },
    {
      label: 'NOTIFICATION STATUS',
      value: payload.statusSummaryLabel,
      subValue: `Paid: ${payload.totalPaidRMBFormatted}`,
      align: 'left',
    },
    {
      label: 'TOTAL DUE RECEIVABLE',
      value: payload.totalDueRMBFormatted,
      subValue: `Approx. ${payload.totalDueBDTFormatted}`,
      align: 'right',
    },
  ];

  metaItems.forEach((item, idx) => {
    const baseX =
      item.align === 'right' ? margin + contentWidth - 3 : margin + idx * metaCols + 3;
    const maxW = metaCols - 5;

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6);
    pdf.setTextColor(100, 116, 139);
    pdf.text(item.label, baseX, y + 4, { align: item.align });

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.8);
    if (idx === 3) {
      pdf.setTextColor(185, 28, 28);
    } else {
      pdf.setTextColor(15, 23, 42);
    }
    const clippedVal = pdf.splitTextToSize(item.value, maxW)[0] || item.value;
    pdf.text(clippedVal, baseX, y + 8.6, { align: item.align });

    if (item.subValue) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.3);
      pdf.setTextColor(71, 85, 105);
      const clippedSub = pdf.splitTextToSize(item.subValue, maxW)[0] || item.subValue;
      pdf.text(clippedSub, baseX, y + 12.2, { align: item.align });
    }
  });

  y += metaH + 4;

  // Table Header
  y = drawTableHeader(pdf, margin, y, colWidths, payload.currency);

  if (payload.rows.length === 0) {
    const emptyH = 14;
    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.2);
    pdf.rect(margin, y, contentWidth, emptyH, 'S');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(5, 150, 105);
    pdf.text(
      'All Exporter Payments Settled — No Unpaid Due Notifications.',
      pageWidth / 2,
      y + 8.2,
      { align: 'center' }
    );
    y += emptyH;
  } else {
    payload.rows.forEach((row, idx) => {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6.8);
      const markInvLines = pdf.splitTextToSize(
        `${row.shippingMark}\n${row.invoiceNumber}`,
        colWidths[2] - 3
      ) as string[];
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.5);
      const cargoLines = pdf.splitTextToSize(row.cargoDetails, colWidths[3] - 3) as string[];
      const maxLines = Math.max(markInvLines.length, cargoLines.length, 2);
      const rowHeight = Math.max(8.2, maxLines * 3.4 + 2.4);

      if (y + rowHeight > bottomSafeY) {
        pdf.addPage('a4', 'portrait');
        y = contentTopY;
        y = drawTableHeader(pdf, margin, y, colWidths, payload.currency);
      }

      if (row.isOverdue) {
        pdf.setFillColor(254, 242, 242); // subtle rose tint for urgent overdue
        pdf.rect(margin, y, contentWidth, rowHeight, 'F');
      } else if (idx % 2 === 1) {
        pdf.setFillColor(248, 250, 252);
        pdf.rect(margin, y, contentWidth, rowHeight, 'F');
      }

      pdf.setDrawColor(203, 213, 225);
      pdf.setLineWidth(0.18);

      let x = margin;
      const singleY = y + rowHeight / 2 + 1;
      const multiStartY = y + 3.8;

      // SL
      pdf.rect(x, y, colWidths[0], rowHeight, 'S');
      pdf.setFont('courier', 'bold');
      pdf.setFontSize(7);
      pdf.setTextColor(15, 23, 42);
      pdf.text(row.sl, x + colWidths[0] / 2, singleY, { align: 'center' });
      x += colWidths[0];

      // DATE
      pdf.rect(x, y, colWidths[1], rowHeight, 'S');
      pdf.setFont('courier', 'bold');
      pdf.setFontSize(6.8);
      pdf.setTextColor(30, 41, 59);
      pdf.text(row.dateFormatted, x + colWidths[1] / 2, singleY, { align: 'center' });
      x += colWidths[1];

      // MARK & INVOICE
      pdf.rect(x, y, colWidths[2], rowHeight, 'S');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7);
      pdf.setTextColor(15, 23, 42);
      pdf.text(row.shippingMark, x + 1.5, multiStartY, { align: 'left' });
      pdf.setFont('courier', 'bold');
      pdf.setFontSize(6.4);
      pdf.setTextColor(71, 85, 105);
      pdf.text(row.invoiceNumber, x + 1.5, multiStartY + 3.4, { align: 'left' });
      x += colWidths[2];

      // FLIGHT / CARGO
      pdf.rect(x, y, colWidths[3], rowHeight, 'S');
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.4);
      pdf.setTextColor(51, 65, 85);
      pdf.text(cargoLines.slice(0, 2), x + 1.5, multiStartY, { align: 'left' });
      x += colWidths[3];

      // STATUS
      pdf.rect(x, y, colWidths[4], rowHeight, 'S');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(6.7);
      if (row.isOverdue) {
        pdf.setTextColor(185, 28, 28);
      } else {
        pdf.setTextColor(180, 83, 9);
      }
      pdf.text(row.statusLabel, x + colWidths[4] / 2, singleY, { align: 'center' });
      x += colWidths[4];

      // REPORT RMB
      pdf.rect(x, y, colWidths[5], rowHeight, 'S');
      pdf.setFont('courier', 'bold');
      pdf.setFontSize(6.8);
      pdf.setTextColor(30, 41, 59);
      pdf.text(row.reportRMBFormatted, x + colWidths[5] - 1.5, singleY, { align: 'right' });
      x += colWidths[5];

      // PAID RMB
      pdf.rect(x, y, colWidths[6], rowHeight, 'S');
      pdf.setTextColor(5, 150, 105);
      pdf.text(row.paidRMBFormatted, x + colWidths[6] - 1.5, singleY, { align: 'right' });
      x += colWidths[6];

      // DUE RMB
      pdf.rect(x, y, colWidths[7], rowHeight, 'S');
      pdf.setTextColor(row.isOverdue ? 185 : 15, row.isOverdue ? 28 : 23, row.isOverdue ? 28 : 42);
      pdf.text(row.dueRMBFormatted, x + colWidths[7] - 1.5, singleY, { align: 'right' });
      x += colWidths[7];

      // DUE BDT
      pdf.rect(x, y, colWidths[8], rowHeight, 'S');
      pdf.setTextColor(15, 23, 42);
      pdf.text(row.dueBDTFormatted, x + colWidths[8] - 1.5, singleY, { align: 'right' });

      y += rowHeight;
    });

    // Totals Row
    const totalsH = 8.5;
    if (y + totalsH + 18 > bottomSafeY) {
      pdf.addPage('a4', 'portrait');
      y = contentTopY;
      y = drawTableHeader(pdf, margin, y, colWidths, payload.currency);
    }

    pdf.setFillColor(241, 245, 249);
    pdf.rect(margin, y, contentWidth, totalsH, 'F');
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.25);

    const firstFiveW = colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3] + colWidths[4];
    let x = margin;
    const totY = y + 5.5;

    pdf.rect(x, y, firstFiveW, totalsH, 'S');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.4);
    pdf.setTextColor(15, 23, 42);
    pdf.text(
      `TOTAL OUTSTANDING (${payload.rows.length} ${payload.rows.length === 1 ? 'INVOICE' : 'INVOICES'}):`,
      x + firstFiveW - 2,
      totY,
      { align: 'right' }
    );
    x += firstFiveW;

    pdf.rect(x, y, colWidths[5], totalsH, 'S');
    pdf.setFont('courier', 'bold');
    pdf.setFontSize(7);
    pdf.setTextColor(15, 23, 42);
    pdf.text(payload.totalReportRMBFormatted, x + colWidths[5] - 1.5, totY, { align: 'right' });
    x += colWidths[5];

    pdf.rect(x, y, colWidths[6], totalsH, 'S');
    pdf.setTextColor(5, 150, 105);
    pdf.text(payload.totalPaidRMBFormatted, x + colWidths[6] - 1.5, totY, { align: 'right' });
    x += colWidths[6];

    pdf.rect(x, y, colWidths[7], totalsH, 'S');
    pdf.setTextColor(185, 28, 28);
    pdf.text(payload.totalDueRMBFormatted, x + colWidths[7] - 1.5, totY, { align: 'right' });
    x += colWidths[7];

    pdf.rect(x, y, colWidths[8], totalsH, 'S');
    pdf.setTextColor(15, 23, 42);
    pdf.text(payload.totalDueBDTFormatted, x + colWidths[8] - 1.5, totY, { align: 'right' });

    pdf.setDrawColor(51, 65, 85);
    pdf.setLineWidth(0.45);
    pdf.line(margin, y, pageWidth - margin, y);

    y += totalsH;
  }

  // Exporter Breakdown Summary (when more than 1 exporter shipping mark is present)
  if (payload.byExporter.length > 1) {
    const blockNeeded = 12 + payload.byExporter.length * 6.5;
    if (y + blockNeeded > bottomSafeY - 18) {
      pdf.addPage('a4', 'portrait');
      y = contentTopY;
    } else {
      y += 5;
    }

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.6);
    pdf.setTextColor(39, 62, 86);
    pdf.text('SUMMARY BY EXPORTER SHIPPING MARK', margin, y + 3);
    y += 5;

    const grpWidths = [55, 30, 30, 37, 38];
    pdf.setFillColor(39, 62, 86);
    pdf.rect(margin, y, contentWidth, 6.8, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(6.6);
    pdf.setTextColor(255, 255, 255);

    const grpHeaders: { label: string; align: 'left' | 'center' | 'right' }[] = [
      { label: 'SHIPPING MARK', align: 'left' },
      { label: 'DUE INVOICES', align: 'center' },
      { label: 'OVERDUE', align: 'center' },
      { label: 'TOTAL DUE (RMB)', align: 'right' },
      { label: `TOTAL DUE (${payload.currency})`, align: 'right' },
    ];
    let gx = margin;
    grpHeaders.forEach((gh, idx) => {
      const w = grpWidths[idx];
      if (gh.align === 'center') pdf.text(gh.label, gx + w / 2, y + 4.6, { align: 'center' });
      else if (gh.align === 'right') pdf.text(gh.label, gx + w - 2, y + 4.6, { align: 'right' });
      else pdf.text(gh.label, gx + 2, y + 4.6, { align: 'left' });
      gx += w;
    });
    y += 6.8;

    payload.byExporter.forEach((grp, idx) => {
      if (y + 6.5 > bottomSafeY - 16) {
        pdf.addPage('a4', 'portrait');
        y = contentTopY;
      }
      if (idx % 2 === 1) {
        pdf.setFillColor(248, 250, 252);
        pdf.rect(margin, y, contentWidth, 6.5, 'F');
      }
      pdf.setDrawColor(203, 213, 225);
      pdf.setLineWidth(0.18);

      let cx = margin;
      const gy = y + 4.4;

      pdf.rect(cx, y, grpWidths[0], 6.5, 'S');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.2);
      pdf.setTextColor(15, 23, 42);
      pdf.text(grp.shippingMark, cx + 2, gy, { align: 'left' });
      cx += grpWidths[0];

      pdf.rect(cx, y, grpWidths[1], 6.5, 'S');
      pdf.setFont('courier', 'bold');
      pdf.text(String(grp.invoiceCount), cx + grpWidths[1] / 2, gy, { align: 'center' });
      cx += grpWidths[1];

      pdf.rect(cx, y, grpWidths[2], 6.5, 'S');
      pdf.setTextColor(grp.overdueCount > 0 ? 185 : 5, grp.overdueCount > 0 ? 28 : 150, grp.overdueCount > 0 ? 28 : 105);
      pdf.text(String(grp.overdueCount), cx + grpWidths[2] / 2, gy, { align: 'center' });
      cx += grpWidths[2];

      pdf.rect(cx, y, grpWidths[3], 6.5, 'S');
      pdf.setTextColor(15, 23, 42);
      pdf.text(grp.totalDueRMBFormatted, cx + grpWidths[3] - 2, gy, { align: 'right' });
      cx += grpWidths[3];

      pdf.rect(cx, y, grpWidths[4], 6.5, 'S');
      pdf.text(grp.totalDueBDTFormatted, cx + grpWidths[4] - 2, gy, { align: 'right' });

      y += 6.5;
    });
  }

  // Remittance Note & Signature Footer
  if (y + 26 > bottomSafeY) {
    pdf.addPage('a4', 'portrait');
    y = contentTopY + 2;
  }

  pdf.setFont('helvetica', 'italic');
  pdf.setFontSize(7.2);
  pdf.setTextColor(71, 85, 105);
  pdf.text(
    'Note: Please verify invoice balances against signed Exporter Payment Slips and arrange remittance at your earliest convenience.',
    margin,
    y + 6
  );

  const sigY = y + 18;
  const sigColW = (contentWidth - 20) / 3;
  const sigLabels = ['Prepared By', 'Accounts & Audit', 'Managing Director'];
  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.3);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(7.4);
  pdf.setTextColor(51, 65, 85);

  sigLabels.forEach((label, idx) => {
    const startX = margin + idx * (sigColW + 10);
    pdf.line(startX, sigY, startX + sigColW, sigY);
    pdf.text(label.toUpperCase(), startX + sigColW / 2, sigY + 4, { align: 'center' });
  });

  // Stamp Official A4 Company Pad letterhead, frame, watermark & Page X of Y footer on EVERY page
  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p);
    drawPdfCompanyPadFrame(pdf, {
      pageNumber: p,
      totalPages,
      profile: input.companyProfile,
      logoDataUrl,
      documentLabel: 'Exporter Due Payment Notification',
      exportDateIso: payload.referenceDate,
      drawWatermark: true,
    });
  }

  return { pdf, payload };
}

export async function exportExporterDueNotificationPdf(
  input: ExporterDuePdfInput
): Promise<{ ok: boolean; filename: string; pageCount: number; itemCount: number }> {
  const logoDataUrl =
    input.logoDataUrl !== undefined
      ? input.logoDataUrl
      : await ensureCompanyLogoDataUrl().catch(() => getCachedCompanyLogoDataUrl());

  const { pdf, payload } = buildExporterDuePdfDocument({
    ...input,
    logoDataUrl,
  });

  if (typeof window !== 'undefined') {
    (window as unknown as Record<string, unknown>).__LAST_EXPORTED_PDF__ = {
      filename: payload.filename,
      elementId: 'exporter-due-notification-pdf-canvas',
      paperSize: 'A4',
      widthMm: A4_PAGE_WIDTH_MM,
      heightMm: A4_PAGE_HEIGHT_MM,
      companyPadOnEveryPage: true,
      pageCount: pdf.getNumberOfPages(),
      itemCount: payload.rows.length,
      scope: payload.exporterScopeLabel,
      timestamp: new Date().toISOString(),
    };
  }

  pdf.save(payload.filename);
  return {
    ok: true,
    filename: payload.filename,
    pageCount: pdf.getNumberOfPages(),
    itemCount: payload.rows.length,
  };
}
