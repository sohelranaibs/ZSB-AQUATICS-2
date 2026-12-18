import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PackingRecord, PaymentRecord } from '../types/index.ts';
import {
  buildExporterDueNotificationReport,
  DEFAULT_EXPORTER_OVERDUE_DAYS,
} from './exporterDueNotifications.ts';
import {
  buildDashboardAlertsReport,
  filterDashboardAlerts,
} from './dashboardAlerts.ts';

function makePacking(overrides: Partial<PackingRecord>): PackingRecord {
  const packingDate = overrides.packingDate || '2026-06-01';
  return {
    id: overrides.id || 'pack-1',
    invoiceNumber: overrides.invoiceNumber || 'PL-2026-001',
    shippingMark: overrides.shippingMark || 'ZSB-CHINA',
    flight: overrides.flight || 'CZ-392',
    destination: overrides.destination || 'Guangzhou',
    shipper: overrides.shipper || 'ZSB AQUATICS',
    packingDate,
    fromDate: overrides.fromDate || packingDate,
    toDate: overrides.toDate || packingDate,
    items: overrides.items || [],
    totalBox: overrides.totalBox ?? 10,
    totalWeight: overrides.totalWeight ?? 250,
    totalAmount: overrides.totalAmount ?? 5000,
    exporterStatus: overrides.exporterStatus ?? 'REPORT',
    paymentStatus: overrides.paymentStatus ?? 'REPORT',
    createdAt: overrides.createdAt || '2026-06-01T10:00:00Z',
    ...overrides,
  };
}

function makePayment(overrides: Partial<PaymentRecord>): PaymentRecord {
  return {
    id: overrides.id || 'pay-1',
    invoiceNumber: overrides.invoiceNumber || 'EP-2026-001',
    date: overrides.date || '2026-06-05',
    description: overrides.description || 'Exporter Settlement',
    contactNumber: overrides.contactNumber || '',
    items: overrides.items || [],
    totalAmount: overrides.totalAmount ?? 0,
    previousAmount: overrides.previousAmount ?? 0,
    paidAmount: overrides.paidAmount ?? 0,
    balance: overrides.balance ?? 0,
    status: overrides.status || 'REPORT',
    returnRMB: overrides.returnRMB ?? 0,
    paymentCategory: 'exporter',
    shippingMark: overrides.shippingMark || 'ZSB-CHINA',
    createdAt: overrides.createdAt || '2026-06-05T10:00:00Z',
    ...overrides,
  };
}

describe('buildExporterDueNotificationReport', () => {
  it('flags unpaid and overdue exporter packing records with accurate RMB/BDT totals and excludes settled ones', () => {
    const packings: PackingRecord[] = [
      // Overdue 10 days (June 1 -> June 11) with partial payment of ¥1,500 out of ¥5,000 -> ¥3,500 due
      makePacking({
        id: 'pack-overdue',
        invoiceNumber: 'PL-100',
        packingDate: '2026-06-01',
        shippingMark: 'DRAGON',
        totalAmount: 5000,
        reportAmount: 5000,
        exporterStatus: 'REPORT',
        paymentStatus: 'REPORT',
      }),
      // Pending 3 days (June 8 -> June 11) unpaid ¥2,000
      makePacking({
        id: 'pack-pending',
        invoiceNumber: 'PL-101',
        packingDate: '2026-06-08',
        shippingMark: 'OCEAN',
        totalAmount: 2000,
        reportAmount: 2000,
        exporterStatus: 'REPORT',
        paymentStatus: 'REPORT',
      }),
      // Fully paid -> excluded
      makePacking({
        id: 'pack-paid',
        invoiceNumber: 'PL-102',
        packingDate: '2026-05-20',
        shippingMark: 'DRAGON',
        totalAmount: 3000,
        reportAmount: 3000,
        creditAmount: 3000,
        balanceAmount: 0,
        exporterStatus: 'PAID',
        paymentStatus: 'PAID',
      }),
      // Zero report amount / NO REPORT -> excluded
      makePacking({
        id: 'pack-no-report',
        invoiceNumber: 'PL-103',
        packingDate: '2026-06-02',
        shippingMark: 'OCEAN',
        totalAmount: 0,
        reportAmount: 0,
        exporterStatus: 'NO REPORT',
        paymentStatus: 'NO REPORT',
      }),
    ];

    const payments: PaymentRecord[] = [
      // Partial payment of ¥1,500 against PL-100 (stored in BDT at rate 17 = 25,500 or returnRMB 1,500)
      makePayment({
        id: 'pay-partial-100',
        invoiceNumber: 'EP-100',
        date: '2026-06-03',
        shippingMark: 'DRAGON',
        exportGoodsRef: 'PL-100',
        reportAmount: 5000,
        returnRMB: 1500,
        paidAmount: 25500,
        balance: 3500,
        status: 'REPORT',
      }),
    ];

    const report = buildExporterDueNotificationReport({
      packings,
      payments,
      rmbExchangeRate: 17,
      overdueThresholdDays: DEFAULT_EXPORTER_OVERDUE_DAYS,
      referenceDate: '2026-06-11',
    });

    assert.equal(report.totalDueCount, 2);
    assert.equal(report.overdueCount, 1);
    assert.equal(report.pendingCount, 1);
    assert.equal(report.exporterCount, 2);
    assert.equal(report.totalDueRMB, 5500);
    assert.equal(report.totalDueBDT, 93500);

    // Critical overdue item sorted first
    assert.equal(report.items[0].invoiceNumber, 'PL-100');
    assert.equal(report.items[0].severity, 'critical');
    assert.equal(report.items[0].daysPending, 10);
    assert.equal(report.items[0].dueAmountRMB, 3500);
    assert.equal(report.items[0].dueAmountBDT, 59500);
    assert.equal(report.items[0].statusLabel, 'Overdue 10d');

    // Warning pending item second
    assert.equal(report.items[1].invoiceNumber, 'PL-101');
    assert.equal(report.items[1].severity, 'warning');
    assert.equal(report.items[1].daysPending, 3);
    assert.equal(report.items[1].dueAmountRMB, 2000);
    assert.equal(report.items[1].statusLabel, 'Pending 3d');

    // Per-exporter breakdown
    assert.equal(report.byExporter[0].shippingMark, 'DRAGON');
    assert.equal(report.byExporter[0].overdueCount, 1);
    assert.equal(report.byExporter[0].totalDueRMB, 3500);
  });

  it('integrates exporter due payment alerts into buildDashboardAlertsReport and supports exporter_due filtering', () => {
    const packings: PackingRecord[] = [
      makePacking({
        id: 'pack-dash-1',
        invoiceNumber: 'PL-200',
        packingDate: '2026-06-01',
        shippingMark: 'BEIJING-LIVE',
        totalAmount: 4000,
        reportAmount: 4000,
        exporterStatus: 'REPORT',
        paymentStatus: 'REPORT',
      }),
    ];

    const dashboardReport = buildDashboardAlertsReport({
      documents: [],
      packings,
      payments: [],
      recurringExpenses: [],
      otherCosts: [],
      externalDebts: [],
      totalBalance: 500000,
      minTotalBalanceThreshold: 100000,
      rmbExchangeRate: 16.5,
      currency: 'TK',
      referenceDate: new Date('2026-06-12T00:00:00Z'),
    });

    assert.equal(dashboardReport.counts.exporterDue, 1);
    assert.equal(dashboardReport.counts.exporterDueTotalRMB, 4000);
    assert.equal(dashboardReport.counts.exporterDueTotalBDT, 66000);
    assert.equal(dashboardReport.counts.critical, 1);

    const exporterOnly = filterDashboardAlerts(dashboardReport.items, 'exporter_due');
    assert.equal(exporterOnly.length, 1);
    assert.equal(exporterOnly[0].category, 'exporter_due');
    assert.equal(exporterOnly[0].amountRMB, 4000);
    assert.equal(exporterOnly[0].amount, 66000);
    assert.equal(exporterOnly[0].exporterShippingMark, 'BEIJING-LIVE');
  });
});
