/**
 * Exporter Due Payment Notification Engine
 * Scans Packing List records and Exporter Payment vouchers via the authoritative
 * Exporter Record History builder to detect unpaid / overdue exporter balances
 * in RMB and converted BDT.
 */
import { PackingRecord, PaymentRecord } from '../types/index.ts';
import { toISODateString } from './dateFilters.ts';
import { diffDaysBetweenIso } from './externalDebts.ts';
import {
  buildExporterRecordHistory,
  normalizeExporterStatus,
} from './exporterHistory.ts';

export const DEFAULT_EXPORTER_OVERDUE_DAYS = 7;

export type ExporterDueSeverity = 'critical' | 'warning';

export interface ExporterDueNotificationItem {
  id: string;
  packingId?: string;
  paymentId?: string;
  invoiceNumber: string;
  shippingMark: string;
  date: string;
  flight: string;
  destination: string;
  box: number;
  weightKg: number;
  reportAmountRMB: number;
  paidAmountRMB: number;
  dueAmountRMB: number;
  dueAmountBDT: number;
  rmbExchangeRate: number;
  daysPending: number;
  severity: ExporterDueSeverity;
  statusLabel: string;
  status: string;
  subtitle: string;
}

export interface ExporterDueGroupSummary {
  shippingMark: string;
  dueCount: number;
  overdueCount: number;
  totalDueRMB: number;
  totalDueBDT: number;
  oldestPendingDays: number;
}

export interface ExporterDueNotificationReport {
  referenceDate: string;
  rmbExchangeRate: number;
  overdueThresholdDays: number;
  items: ExporterDueNotificationItem[];
  byExporter: ExporterDueGroupSummary[];
  totalDueCount: number;
  overdueCount: number;
  pendingCount: number;
  exporterCount: number;
  totalDueRMB: number;
  totalDueBDT: number;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function formatExporterPendingLabel(daysPending: number, overdueDays: number): string {
  if (daysPending >= overdueDays) {
    return `Overdue ${daysPending}d`;
  }
  if (daysPending <= 0) {
    return 'Due Today';
  }
  if (daysPending === 1) {
    return 'Pending 1d';
  }
  return `Pending ${daysPending}d`;
}

export function buildExporterDueNotificationReport(input: {
  packings: PackingRecord[];
  payments: PaymentRecord[];
  rmbExchangeRate?: number;
  overdueThresholdDays?: number;
  referenceDate?: Date | string;
}): ExporterDueNotificationReport {
  const rate =
    Number(input.rmbExchangeRate) > 0 ? Number(input.rmbExchangeRate) : 16.5;
  const overdueDays = Math.max(
    1,
    Math.floor(Number(input.overdueThresholdDays) || DEFAULT_EXPORTER_OVERDUE_DAYS)
  );
  const referenceDateStr =
    typeof input.referenceDate === 'string' && ISO_DATE_RE.test(input.referenceDate.slice(0, 10))
      ? input.referenceDate.slice(0, 10)
      : toISODateString(
          input.referenceDate instanceof Date ? input.referenceDate : new Date()
        );

  const historyRows = buildExporterRecordHistory(
    input.packings || [],
    input.payments || [],
    { rmbExchangeRate: rate }
  );

  const items: ExporterDueNotificationItem[] = [];

  for (const row of historyRows) {
    const status = normalizeExporterStatus(row.status);
    const dueAmountRMB = round2(row.balance);

    // Only flag records with an active positive unpaid exporter balance
    if (status === 'PAID' || dueAmountRMB <= 0.01) {
      continue;
    }

    const rowDate = (row.date || '').trim().slice(0, 10);
    const rawDays = ISO_DATE_RE.test(rowDate)
      ? diffDaysBetweenIso(rowDate, referenceDateStr)
      : 0;
    const daysPending = Math.max(0, rawDays);
    const severity: ExporterDueSeverity =
      daysPending >= overdueDays ? 'critical' : 'warning';
    const dueAmountBDT = round2(dueAmountRMB * rate);

    const routeParts: string[] = [];
    if (row.flight) routeParts.push(`Flight ${row.flight}`);
    if (row.destination) routeParts.push(row.destination);
    if (row.box > 0 || row.weightKg > 0) {
      routeParts.push(`${row.box} Box · ${row.weightKg} KG`);
    }
    if (row.creditAmount > 0) {
      routeParts.push(`Paid ¥${row.creditAmount.toLocaleString()} of ¥${row.reportAmount.toLocaleString()}`);
    }

    const subtitle =
      routeParts.length > 0
        ? `Exporter ${row.shippingMark} · ${routeParts.join(' · ')}`
        : `Exporter ${row.shippingMark} · Unpaid balance ¥${dueAmountRMB.toLocaleString()}`;

    items.push({
      id: `exporter-due-${row.id}`,
      packingId: row.packingId,
      paymentId: row.paymentId,
      invoiceNumber: row.invoiceNumber,
      shippingMark: row.shippingMark || 'EXPORTER',
      date: rowDate,
      flight: row.flight || '',
      destination: row.destination || '',
      box: Number(row.box) || 0,
      weightKg: Number(row.weightKg) || 0,
      reportAmountRMB: round2(row.reportAmount),
      paidAmountRMB: round2(row.creditAmount),
      dueAmountRMB,
      dueAmountBDT,
      rmbExchangeRate: rate,
      daysPending,
      severity,
      statusLabel: formatExporterPendingLabel(daysPending, overdueDays),
      status,
      subtitle,
    });
  }

  // Sort: Critical overdue first, then oldest pending days, then largest RMB due
  items.sort((a, b) => {
    if (a.severity !== b.severity) {
      return a.severity === 'critical' ? -1 : 1;
    }
    if (a.daysPending !== b.daysPending) {
      return b.daysPending - a.daysPending;
    }
    return b.dueAmountRMB - a.dueAmountRMB;
  });

  // Group by exporter shipping mark
  const groupMap = new Map<string, ExporterDueGroupSummary>();
  let overdueCount = 0;
  let totalDueRMB = 0;
  let totalDueBDT = 0;

  for (const item of items) {
    if (item.severity === 'critical') overdueCount += 1;
    totalDueRMB += item.dueAmountRMB;
    totalDueBDT += item.dueAmountBDT;

    const key = item.shippingMark.trim().toUpperCase() || 'EXPORTER';
    const existing = groupMap.get(key);
    if (existing) {
      existing.dueCount += 1;
      if (item.severity === 'critical') existing.overdueCount += 1;
      existing.totalDueRMB = round2(existing.totalDueRMB + item.dueAmountRMB);
      existing.totalDueBDT = round2(existing.totalDueBDT + item.dueAmountBDT);
      if (item.daysPending > existing.oldestPendingDays) {
        existing.oldestPendingDays = item.daysPending;
      }
    } else {
      groupMap.set(key, {
        shippingMark: item.shippingMark,
        dueCount: 1,
        overdueCount: item.severity === 'critical' ? 1 : 0,
        totalDueRMB: item.dueAmountRMB,
        totalDueBDT: item.dueAmountBDT,
        oldestPendingDays: item.daysPending,
      });
    }
  }

  const byExporter = Array.from(groupMap.values()).sort((a, b) => {
    if (a.overdueCount !== b.overdueCount) return b.overdueCount - a.overdueCount;
    return b.totalDueRMB - a.totalDueRMB;
  });

  return {
    referenceDate: referenceDateStr,
    rmbExchangeRate: rate,
    overdueThresholdDays: overdueDays,
    items,
    byExporter,
    totalDueCount: items.length,
    overdueCount,
    pendingCount: items.length - overdueCount,
    exporterCount: byExporter.length,
    totalDueRMB: round2(totalDueRMB),
    totalDueBDT: round2(totalDueBDT),
  };
}
