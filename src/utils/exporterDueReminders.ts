/**
 * Exporter Due Payment Reminder Helper
 * Builds on top of buildExporterDueNotificationReport to provide persistent
 * reminder thresholds, snooze/mute scheduling, reminded tracking, filtering,
 * and ready-to-send reminder messages for the Dashboard Exporter Due Reminder List.
 */
import { PackingRecord, PaymentRecord } from '../types/index.ts';
import { formatCurrency, formatDate, formatRMB } from './calculations.ts';
import { toISODateString } from './dateFilters.ts';
import {
  buildExporterDueNotificationReport,
  DEFAULT_EXPORTER_OVERDUE_DAYS,
  ExporterDueGroupSummary,
  ExporterDueNotificationItem,
} from './exporterDueNotifications.ts';

export const EXPORTER_REMINDER_PREFS_STORAGE_KEY = 'zsb_exporter_due_reminders_v1';

export const EXPORTER_OVERDUE_PRESET_DAYS = [3, 5, 7, 14, 30] as const;

export type ExporterReminderFilter =
  | 'active'
  | 'overdue'
  | 'pending'
  | 'snoozed'
  | 'all';

export interface ExporterReminderPrefs {
  overdueThresholdDays: number;
  snoozedUntilById: Record<string, string>;
  remindedAtById: Record<string, string>;
}

export interface ExporterDueReminderItem extends ExporterDueNotificationItem {
  isOverdue: boolean;
  isSnoozed: boolean;
  snoozedUntil?: string;
  lastRemindedDate?: string;
  remindedToday: boolean;
}

export interface ExporterDueReminderSummaryReport {
  referenceDate: string;
  rmbExchangeRate: number;
  overdueThresholdDays: number;
  items: ExporterDueReminderItem[];
  activeItems: ExporterDueReminderItem[];
  snoozedItems: ExporterDueReminderItem[];
  byExporter: ExporterDueGroupSummary[];
  totalDueCount: number;
  activeCount: number;
  urgentOverdueCount: number;
  pendingWindowCount: number;
  snoozedCount: number;
  exporterCount: number;
  activeDueRMB: number;
  activeDueBDT: number;
  totalDueRMB: number;
  totalDueBDT: number;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function getDefaultExporterReminderPrefs(): ExporterReminderPrefs {
  return {
    overdueThresholdDays: DEFAULT_EXPORTER_OVERDUE_DAYS,
    snoozedUntilById: {},
    remindedAtById: {},
  };
}

export function sanitizeExporterReminderPrefs(
  raw: Partial<ExporterReminderPrefs> | null | undefined
): ExporterReminderPrefs {
  const defaults = getDefaultExporterReminderPrefs();
  if (!raw || typeof raw !== 'object') return defaults;

  const thresholdRaw = Math.floor(Number(raw.overdueThresholdDays));
  const overdueThresholdDays =
    Number.isFinite(thresholdRaw) && thresholdRaw >= 1 && thresholdRaw <= 365
      ? thresholdRaw
      : DEFAULT_EXPORTER_OVERDUE_DAYS;

  const snoozedUntilById: Record<string, string> = {};
  if (raw.snoozedUntilById && typeof raw.snoozedUntilById === 'object') {
    for (const [k, v] of Object.entries(raw.snoozedUntilById)) {
      if (typeof k === 'string' && typeof v === 'string' && ISO_DATE_RE.test(v.slice(0, 10))) {
        snoozedUntilById[k] = v.slice(0, 10);
      }
    }
  }

  const remindedAtById: Record<string, string> = {};
  if (raw.remindedAtById && typeof raw.remindedAtById === 'object') {
    for (const [k, v] of Object.entries(raw.remindedAtById)) {
      if (typeof k === 'string' && typeof v === 'string' && ISO_DATE_RE.test(v.slice(0, 10))) {
        remindedAtById[k] = v.slice(0, 10);
      }
    }
  }

  return {
    overdueThresholdDays,
    snoozedUntilById,
    remindedAtById,
  };
}

export function loadExporterReminderPrefs(): ExporterReminderPrefs {
  try {
    if (typeof localStorage === 'undefined') {
      return getDefaultExporterReminderPrefs();
    }
    const raw = localStorage.getItem(EXPORTER_REMINDER_PREFS_STORAGE_KEY);
    if (!raw) return getDefaultExporterReminderPrefs();
    return sanitizeExporterReminderPrefs(JSON.parse(raw));
  } catch {
    return getDefaultExporterReminderPrefs();
  }
}

export function saveExporterReminderPrefs(prefs: ExporterReminderPrefs): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      EXPORTER_REMINDER_PREFS_STORAGE_KEY,
      JSON.stringify(sanitizeExporterReminderPrefs(prefs))
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const clean = (isoDate || '').slice(0, 10);
  if (!ISO_DATE_RE.test(clean)) {
    const fallback = new Date();
    fallback.setUTCDate(fallback.getUTCDate() + Math.floor(Number(days) || 0));
    return fallback.toISOString().slice(0, 10);
  }
  const [y, m, d] = clean.split('-').map((n) => Number(n));
  const dt = new Date(Date.UTC(y, m - 1, d + Math.floor(Number(days) || 0)));
  return dt.toISOString().slice(0, 10);
}

export function buildExporterDueReminderReport(input: {
  packings: PackingRecord[];
  payments: PaymentRecord[];
  rmbExchangeRate?: number;
  prefs?: Partial<ExporterReminderPrefs>;
  referenceDate?: Date | string;
}): ExporterDueReminderSummaryReport {
  const prefs = sanitizeExporterReminderPrefs(input.prefs);
  const referenceDateStr =
    typeof input.referenceDate === 'string' && ISO_DATE_RE.test(input.referenceDate.slice(0, 10))
      ? input.referenceDate.slice(0, 10)
      : toISODateString(
          input.referenceDate instanceof Date ? input.referenceDate : new Date()
        );

  const baseReport = buildExporterDueNotificationReport({
    packings: input.packings,
    payments: input.payments,
    rmbExchangeRate: input.rmbExchangeRate,
    overdueThresholdDays: prefs.overdueThresholdDays,
    referenceDate: referenceDateStr,
  });

  const items: ExporterDueReminderItem[] = baseReport.items.map((item) => {
    const snoozeTarget = prefs.snoozedUntilById[item.id];
    const isSnoozed = Boolean(snoozeTarget && referenceDateStr < snoozeTarget);
    const lastRemindedDate = prefs.remindedAtById[item.id];
    const remindedToday = Boolean(lastRemindedDate && lastRemindedDate === referenceDateStr);
    const isOverdue = item.severity === 'critical';

    return {
      ...item,
      isOverdue,
      isSnoozed,
      snoozedUntil: isSnoozed ? snoozeTarget : undefined,
      lastRemindedDate,
      remindedToday,
    };
  });

  const activeItems = items.filter((item) => !item.isSnoozed);
  const snoozedItems = items.filter((item) => item.isSnoozed);

  let urgentOverdueCount = 0;
  let pendingWindowCount = 0;
  let activeDueRMB = 0;
  let activeDueBDT = 0;

  for (const item of activeItems) {
    if (item.isOverdue) {
      urgentOverdueCount += 1;
    } else {
      pendingWindowCount += 1;
    }
    activeDueRMB += item.dueAmountRMB;
    activeDueBDT += item.dueAmountBDT;
  }

  return {
    referenceDate: baseReport.referenceDate,
    rmbExchangeRate: baseReport.rmbExchangeRate,
    overdueThresholdDays: baseReport.overdueThresholdDays,
    items,
    activeItems,
    snoozedItems,
    byExporter: baseReport.byExporter,
    totalDueCount: baseReport.totalDueCount,
    activeCount: activeItems.length,
    urgentOverdueCount,
    pendingWindowCount,
    snoozedCount: snoozedItems.length,
    exporterCount: baseReport.exporterCount,
    activeDueRMB: round2(activeDueRMB),
    activeDueBDT: round2(activeDueBDT),
    totalDueRMB: baseReport.totalDueRMB,
    totalDueBDT: baseReport.totalDueBDT,
  };
}

export function filterExporterDueReminders(
  report: ExporterDueReminderSummaryReport,
  options: {
    tab: ExporterReminderFilter;
    shippingMark?: string;
    searchQuery?: string;
  }
): ExporterDueReminderItem[] {
  let base: ExporterDueReminderItem[];
  switch (options.tab) {
    case 'overdue':
      base = report.activeItems.filter((item) => item.isOverdue);
      break;
    case 'pending':
      base = report.activeItems.filter((item) => !item.isOverdue);
      break;
    case 'snoozed':
      base = report.snoozedItems;
      break;
    case 'all':
      base = report.items;
      break;
    case 'active':
    default:
      base = report.activeItems;
      break;
  }

  const markFilter = (options.shippingMark || 'ALL').trim().toUpperCase();
  const query = (options.searchQuery || '').trim().toLowerCase();

  return base.filter((item) => {
    if (markFilter !== 'ALL' && markFilter !== '') {
      if (item.shippingMark.trim().toUpperCase() !== markFilter) {
        return false;
      }
    }
    if (query) {
      const haystack = `${item.shippingMark} ${item.invoiceNumber} ${item.flight} ${item.destination} ${item.date}`.toLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }
    return true;
  });
}

export function formatExporterReminderText(
  item: ExporterDueReminderItem,
  options: {
    companyName?: string;
    currency?: string;
  } = {}
): string {
  const company = (options.companyName || 'ZSB AQUATICS').trim();
  const currency = options.currency || 'TK';
  const lines = [
    `[${company}] Payment Reminder / 付款提醒`,
    `Shipping Mark (唛头): ${item.shippingMark}`,
    `Invoice / Ref: ${item.invoiceNumber}${item.date ? ` · Date: ${formatDate(item.date)}` : ''}`,
    item.flight ? `Flight: ${item.flight}${item.destination ? ` (${item.destination})` : ''}` : '',
    item.box > 0 || item.weightKg > 0 ? `Cargo: ${item.box} Box · ${item.weightKg} KG` : '',
    `Report Total: ${formatRMB(item.reportAmountRMB)} | Paid: ${formatRMB(item.paidAmountRMB)}`,
    `Balance Due (${item.statusLabel}): ${formatRMB(item.dueAmountRMB)} (≈ ${formatCurrency(item.dueAmountBDT, currency)})`,
    `Please arrange remittance at your earliest convenience. Thank you!`,
  ].filter(Boolean);

  return lines.join('\n');
}

export function formatExporterBulkReminderText(
  items: ExporterDueReminderItem[],
  shippingMark: string,
  options: {
    companyName?: string;
    currency?: string;
  } = {}
): string {
  const company = (options.companyName || 'ZSB AQUATICS').trim();
  const currency = options.currency || 'TK';
  const totalRMB = round2(items.reduce((acc, it) => acc + it.dueAmountRMB, 0));
  const totalBDT = round2(items.reduce((acc, it) => acc + it.dueAmountBDT, 0));

  const lines = [
    `[${company}] Exporter Payment Reminder Summary / 付款汇总提醒`,
    `Shipping Mark (唛头): ${shippingMark}`,
    `Unpaid Invoices: ${items.length}`,
    ...items.map(
      (it, idx) =>
        `${idx + 1}. ${it.invoiceNumber} (${it.date || '-'}) · ${it.statusLabel} · Due: ${formatRMB(it.dueAmountRMB)}`
    ),
    `TOTAL DUE: ${formatRMB(totalRMB)} (≈ ${formatCurrency(totalBDT, currency)})`,
    `Please settle the pending balance at your earliest convenience. Thank you!`,
  ];

  return lines.join('\n');
}
