import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PackingRecord, PaymentRecord } from '../types/index.ts';
import {
  addDaysToIsoDate,
  buildExporterDueReminderReport,
  filterExporterDueReminders,
  formatExporterBulkReminderText,
  formatExporterReminderText,
  sanitizeExporterReminderPrefs,
} from './exporterDueReminders.ts';

function makePacking(overrides: Partial<PackingRecord>): PackingRecord {
  const packingDate = overrides.packingDate || '2026-06-01';
  return {
    id: overrides.id || 'pack-1',
    invoiceNumber: overrides.invoiceNumber || 'PL-2026-001',
    shippingMark: overrides.shippingMark || 'DRAGON',
    flight: overrides.flight || 'CZ-392',
    destination: overrides.destination || 'Guangzhou',
    shipper: overrides.shipper || 'ZSB AQUATICS',
    packingDate,
    fromDate: overrides.fromDate || packingDate,
    toDate: overrides.toDate || packingDate,
    items: overrides.items || [],
    totalBox: overrides.totalBox ?? 12,
    totalWeight: overrides.totalWeight ?? 280,
    totalAmount: overrides.totalAmount ?? 5000,
    exporterStatus: overrides.exporterStatus ?? 'REPORT',
    paymentStatus: overrides.paymentStatus ?? 'REPORT',
    createdAt: overrides.createdAt || '2026-06-01T10:00:00Z',
    ...overrides,
  };
}

describe('exporterDueReminders', () => {
  const samplePackings: PackingRecord[] = [
    makePacking({
      id: 'pkg-10d',
      invoiceNumber: 'PL-101',
      shippingMark: 'DRAGON',
      packingDate: '2026-06-01',
      flight: 'CZ-392',
      totalAmount: 5000,
      reportAmount: 5000,
    }),
    makePacking({
      id: 'pkg-4d',
      invoiceNumber: 'PL-102',
      shippingMark: 'OCEAN',
      packingDate: '2026-06-07',
      flight: 'BS-325',
      totalAmount: 2400,
      reportAmount: 2400,
    }),
    makePacking({
      id: 'pkg-paid',
      invoiceNumber: 'PL-103',
      shippingMark: 'DRAGON',
      packingDate: '2026-05-25',
      totalAmount: 1800,
      reportAmount: 1800,
      creditAmount: 1800,
      exporterStatus: 'PAID',
      paymentStatus: 'PAID',
    }),
  ];

  const emptyPayments: PaymentRecord[] = [];

  it('escalates items from pending to urgent overdue when threshold changes', () => {
    const at7d = buildExporterDueReminderReport({
      packings: samplePackings,
      payments: emptyPayments,
      rmbExchangeRate: 17,
      prefs: { overdueThresholdDays: 7 },
      referenceDate: '2026-06-11',
    });

    assert.equal(at7d.totalDueCount, 2);
    assert.equal(at7d.urgentOverdueCount, 1);
    assert.equal(at7d.pendingWindowCount, 1);
    assert.equal(at7d.activeDueRMB, 7400);
    assert.equal(at7d.activeDueBDT, 125800);

    const at3d = buildExporterDueReminderReport({
      packings: samplePackings,
      payments: emptyPayments,
      rmbExchangeRate: 17,
      prefs: { overdueThresholdDays: 3 },
      referenceDate: '2026-06-11',
    });

    assert.equal(at3d.urgentOverdueCount, 2);
    assert.equal(at3d.pendingWindowCount, 0);
  });

  it('handles snooze until date, reminded today marker, and automatic wake-up', () => {
    const snoozedUntil = addDaysToIsoDate('2026-06-11', 2); // 2026-06-13
    assert.equal(snoozedUntil, '2026-06-13');

    const reportOnJun11 = buildExporterDueReminderReport({
      packings: samplePackings,
      payments: emptyPayments,
      rmbExchangeRate: 16.5,
      prefs: {
        overdueThresholdDays: 7,
        snoozedUntilById: { 'exporter-due-hist-pkg-pkg-10d': snoozedUntil },
        remindedAtById: { 'exporter-due-hist-pkg-pkg-4d': '2026-06-11' },
      },
      referenceDate: '2026-06-11',
    });

    assert.equal(reportOnJun11.totalDueCount, 2);
    assert.equal(reportOnJun11.activeCount, 1);
    assert.equal(reportOnJun11.snoozedCount, 1);
    assert.equal(reportOnJun11.urgentOverdueCount, 0);
    assert.equal(reportOnJun11.pendingWindowCount, 1);
    assert.equal(reportOnJun11.activeDueRMB, 2400);
    assert.equal(reportOnJun11.activeItems[0].remindedToday, true);
    assert.equal(reportOnJun11.snoozedItems[0].isSnoozed, true);
    assert.equal(reportOnJun11.snoozedItems[0].snoozedUntil, '2026-06-13');

    // On 2026-06-13, the snooze expires automatically
    const reportOnJun13 = buildExporterDueReminderReport({
      packings: samplePackings,
      payments: emptyPayments,
      rmbExchangeRate: 16.5,
      prefs: {
        overdueThresholdDays: 7,
        snoozedUntilById: { 'exporter-due-hist-pkg-pkg-10d': snoozedUntil },
        remindedAtById: { 'exporter-due-hist-pkg-pkg-4d': '2026-06-11' },
      },
      referenceDate: '2026-06-13',
    });

    assert.equal(reportOnJun13.activeCount, 2);
    assert.equal(reportOnJun13.snoozedCount, 0);
    assert.equal(reportOnJun13.urgentOverdueCount, 1);
  });

  it('filters reminders by tab, shipping mark, and search query', () => {
    const report = buildExporterDueReminderReport({
      packings: samplePackings,
      payments: emptyPayments,
      rmbExchangeRate: 16.5,
      prefs: {
        overdueThresholdDays: 7,
        snoozedUntilById: { 'exporter-due-hist-pkg-pkg-4d': '2026-06-15' },
      },
      referenceDate: '2026-06-11',
    });

    assert.equal(filterExporterDueReminders(report, { tab: 'active' }).length, 1);
    assert.equal(filterExporterDueReminders(report, { tab: 'overdue' }).length, 1);
    assert.equal(filterExporterDueReminders(report, { tab: 'pending' }).length, 0);
    assert.equal(filterExporterDueReminders(report, { tab: 'snoozed' }).length, 1);
    assert.equal(filterExporterDueReminders(report, { tab: 'all' }).length, 2);
    assert.equal(
      filterExporterDueReminders(report, { tab: 'all', shippingMark: 'OCEAN' }).length,
      1
    );
    assert.equal(
      filterExporterDueReminders(report, { tab: 'all', searchQuery: 'cz-392' }).length,
      1
    );
  });

  it('formats single and bulk reminder messages cleanly and sanitizes prefs', () => {
    const clean = sanitizeExporterReminderPrefs({
      overdueThresholdDays: 999,
      snoozedUntilById: { valid: '2026-06-20', bad: 'not-a-date' },
      remindedAtById: { ok: '2026-06-11T10:00:00Z' },
    });
    assert.equal(clean.overdueThresholdDays, 7);
    assert.deepEqual(clean.snoozedUntilById, { valid: '2026-06-20' });
    assert.deepEqual(clean.remindedAtById, { ok: '2026-06-11' });

    const report = buildExporterDueReminderReport({
      packings: samplePackings,
      payments: emptyPayments,
      rmbExchangeRate: 16.5,
      referenceDate: '2026-06-11',
    });

    const singleText = formatExporterReminderText(report.activeItems[0], {
      companyName: 'ZSB AQUATICS',
      currency: 'TK',
    });
    assert.match(singleText, /ZSB AQUATICS/);
    assert.match(singleText, /PL-101/);
    assert.match(singleText, /5,000/);

    const bulkText = formatExporterBulkReminderText(report.activeItems, 'ALL EXPORTERS', {
      companyName: 'ZSB AQUATICS',
      currency: 'TK',
    });
    assert.match(bulkText, /Unpaid Invoices: 2/);
    assert.match(bulkText, /7,400/);
  });
});
