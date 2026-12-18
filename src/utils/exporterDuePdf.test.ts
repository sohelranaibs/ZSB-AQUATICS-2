import test from 'node:test';
import assert from 'node:assert/strict';
import { initialCompanyProfile } from '../context/initialData.ts';
import type { ExporterDueNotificationItem } from './exporterDueNotifications.ts';
import {
  buildExporterDuePdfDocument,
  buildExporterDuePdfPayload,
  formatExporterDuePdfFilename,
} from './exporterDuePdf.ts';

function makeItem(
  idx: number,
  overrides: Partial<ExporterDueNotificationItem> = {}
): ExporterDueNotificationItem {
  const dueRMB = overrides.dueAmountRMB ?? 5000 + idx * 100;
  const rate = 16.5;
  return {
    id: `exporter-due-row-${idx}`,
    packingId: `pkg-${idx}`,
    invoiceNumber: `PKG-2026-10${String(idx).padStart(2, '0')}`,
    shippingMark: idx % 2 === 0 ? 'CHJ-22' : 'OCEAN-88',
    date: '2026-10-15',
    flight: 'CZ-392',
    destination: 'CAN',
    box: 20,
    weightKg: 350,
    reportAmountRMB: dueRMB + 1000,
    paidAmountRMB: 1000,
    dueAmountRMB: dueRMB,
    dueAmountBDT: Math.round(dueRMB * rate * 100) / 100,
    rmbExchangeRate: rate,
    daysPending: idx % 2 === 0 ? 14 : 3,
    severity: idx % 2 === 0 ? 'critical' : 'warning',
    statusLabel: idx % 2 === 0 ? 'Overdue 14d' : 'Pending 3d',
    status: 'UNPAID',
    subtitle: 'Exporter balance pending',
    ...overrides,
  };
}

test('formatExporterDuePdfFilename builds deterministic slugs for all, exporter, and single invoice scopes', () => {
  assert.equal(
    formatExporterDuePdfFilename({ referenceDate: '2026-12-17' }),
    'ZSB_AQUATICS_EXPORTER_DUE_PAYMENT_NOTIFICATION_2026-12-17.pdf'
  );
  assert.equal(
    formatExporterDuePdfFilename({
      selectedExporter: 'CHJ-22',
      referenceDate: '2026-12-17',
    }),
    'ZSB_AQUATICS_EXPORTER_DUE_PAYMENT_NOTIFICATION_CHJ_22_2026-12-17.pdf'
  );
  assert.equal(
    formatExporterDuePdfFilename({
      selectedExporter: 'CHJ-22',
      invoiceNumber: 'PKG-2026-1015',
      referenceDate: '2026-12-17',
    }),
    'ZSB_AQUATICS_EXPORTER_DUE_PAYMENT_NOTIFICATION_CHJ_22_PKG_2026_1015_2026-12-17.pdf'
  );
});

test('buildExporterDuePdfPayload computes exporter grouping, overdue/pending counts, and formatted totals', () => {
  const items = [
    makeItem(1, { shippingMark: 'CHJ-22', dueAmountRMB: 11200, dueAmountBDT: 184800, severity: 'critical', daysPending: 63, statusLabel: 'Overdue 63d' }),
    makeItem(2, { shippingMark: 'OCEAN-88', dueAmountRMB: 4500, dueAmountBDT: 74250, severity: 'warning', daysPending: 4, statusLabel: 'Pending 4d' }),
  ];

  const payload = buildExporterDuePdfPayload({
    items,
    companyProfile: initialCompanyProfile,
    selectedExporter: 'ALL',
    overdueThresholdDays: 7,
    rmbExchangeRate: 16.5,
    referenceDate: '2026-12-17',
  });

  assert.equal(payload.documentTitle, 'EXPORTER DUE PAYMENT NOTIFICATION REPORT');
  assert.equal(payload.exporterScopeLabel, 'ALL EXPORTERS');
  assert.equal(payload.overdueCount, 1);
  assert.equal(payload.pendingCount, 1);
  assert.equal(payload.exporterCount, 2);
  assert.equal(payload.totalDueRMBFormatted, '¥15,700.00');
  assert.equal(payload.byExporter[0].shippingMark, 'CHJ-22');
  assert.equal(payload.byExporter[0].overdueCount, 1);
});

test('buildExporterDuePdfDocument generates single-invoice notice and multi-page paginated A4 Company Pad PDFs', () => {
  const singleItem = makeItem(1, {
    shippingMark: 'CHJ-22',
    invoiceNumber: 'PKG-2026-1015',
    dueAmountRMB: 11200,
    dueAmountBDT: 184800,
    severity: 'critical',
    daysPending: 63,
    statusLabel: 'Overdue 63d',
  });

  const singleDoc = buildExporterDuePdfDocument({
    items: [singleItem],
    companyProfile: initialCompanyProfile,
    selectedExporter: 'CHJ-22',
    invoiceNumber: 'PKG-2026-1015',
    referenceDate: '2026-12-17',
    logoDataUrl: null,
  });

  assert.equal(
    singleDoc.payload.documentTitle,
    'EXPORTER DUE PAYMENT REMINDER NOTICE'
  );
  assert.equal(singleDoc.pdf.getNumberOfPages(), 1);
  assert.ok(singleDoc.pdf.output().length > 1500);

  // 42 items forces pagination across multiple A4 pages
  const manyItems = Array.from({ length: 42 }, (_, idx) => makeItem(idx + 1));
  const multiDoc = buildExporterDuePdfDocument({
    items: manyItems,
    companyProfile: initialCompanyProfile,
    selectedExporter: 'ALL',
    referenceDate: '2026-12-17',
    logoDataUrl: null,
  });

  const totalPages = multiDoc.pdf.getNumberOfPages();
  assert.ok(
    totalPages >= 2,
    `Expected multi-page PDF for 42 items, got ${totalPages} pages`
  );
  const pagesInternal = (multiDoc.pdf.internal as unknown as { pages: string[][] }).pages;
  for (let p = 1; p <= totalPages; p++) {
    const stream = (pagesInternal[p] || []).join('\n');
    assert.ok(stream.includes('OFFICIAL COMPANY PAD'), `Expected Company Pad header on page ${p}`);
    assert.ok(
      stream.includes(`Page ${p} of ${totalPages}`),
      `Expected Company Pad footer Page ${p} of ${totalPages} on page ${p}`
    );
  }
});
