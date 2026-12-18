import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  BellOff,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileDown,
  Plane,
  Receipt,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { formatCurrency, formatDate, formatRMB } from '../utils/calculations.ts';
import {
  addDaysToIsoDate,
  buildExporterDueReminderReport,
  EXPORTER_OVERDUE_PRESET_DAYS,
  ExporterDueReminderItem,
  ExporterReminderFilter,
  ExporterReminderPrefs,
  filterExporterDueReminders,
  formatExporterBulkReminderText,
  formatExporterReminderText,
  loadExporterReminderPrefs,
  saveExporterReminderPrefs,
} from '../utils/exporterDueReminders.ts';
import { exportExporterDueNotificationPdf } from '../utils/exporterDuePdf.ts';
import { canUserAccessTab } from '../utils/rbacPermissions.ts';

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', 'true');
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      textarea.style.top = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      return copied;
    } catch {
      return false;
    }
  }
  return false;
}

export const ExporterDueReminderWidget: React.FC = () => {
  const {
    packings,
    payments,
    companyProfile,
    currentUser,
    setActiveTab,
    showToast,
  } = useApp();

  const [prefs, setPrefs] = useState<ExporterReminderPrefs>(() =>
    loadExporterReminderPrefs()
  );
  const [activeFilter, setActiveFilter] = useState<ExporterReminderFilter>('active');
  const [selectedExporter, setSelectedExporter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showThresholdPanel, setShowThresholdPanel] = useState<boolean>(false);
  const [thresholdDraft, setThresholdDraft] = useState<string>(() =>
    String(loadExporterReminderPrefs().overdueThresholdDays)
  );
  const [thresholdError, setThresholdError] = useState<string>('');
  const [recentlyCopiedId, setRecentlyCopiedId] = useState<string | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);

  const thresholdInputId = useId();
  const searchInputId = useId();

  const currency = companyProfile.currency || 'TK';
  const canOpenExporterPayment = canUserAccessTab(currentUser, 'exporter_payment_form');
  const canOpenPaymentSlip = canUserAccessTab(currentUser, 'exporter_payment_slip');

  useEffect(() => {
    saveExporterReminderPrefs(prefs);
  }, [prefs]);

  const report = useMemo(
    () =>
      buildExporterDueReminderReport({
        packings,
        payments,
        rmbExchangeRate: companyProfile.rmbExchangeRate,
        prefs,
      }),
    [packings, payments, companyProfile.rmbExchangeRate, prefs]
  );

  // Keep selected exporter filter valid when packing/payment records change
  useEffect(() => {
    if (selectedExporter === 'ALL') return;
    const stillExists = report.byExporter.some(
      (grp) => grp.shippingMark.trim().toUpperCase() === selectedExporter
    );
    if (!stillExists) {
      setSelectedExporter('ALL');
    }
  }, [report.byExporter, selectedExporter]);

  const visibleItems = useMemo(
    () =>
      filterExporterDueReminders(report, {
        tab: activeFilter,
        shippingMark: selectedExporter,
        searchQuery,
      }),
    [report, activeFilter, selectedExporter, searchQuery]
  );

  const urgentAmountRMB = useMemo(
    () =>
      Math.round(
        report.activeItems
          .filter((item) => item.isOverdue)
          .reduce((acc, item) => acc + item.dueAmountRMB, 0) * 100
      ) / 100,
    [report.activeItems]
  );

  const pendingAmountRMB = useMemo(
    () =>
      Math.round(
        report.activeItems
          .filter((item) => !item.isOverdue)
          .reduce((acc, item) => acc + item.dueAmountRMB, 0) * 100
      ) / 100,
    [report.activeItems]
  );

  const handleToggleThresholdPanel = () => {
    setThresholdDraft(String(prefs.overdueThresholdDays));
    setThresholdError('');
    setShowThresholdPanel((prev) => !prev);
  };

  const handleApplyThresholdDays = (days: number) => {
    const clean = Math.max(1, Math.min(365, Math.floor(days)));
    setPrefs((prev) => ({
      ...prev,
      overdueThresholdDays: clean,
    }));
    setThresholdDraft(String(clean));
    setThresholdError('');
    setShowThresholdPanel(false);
    showToast(`Exporter overdue reminder threshold set to ${clean} days.`);
  };

  const handleSaveThresholdSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Math.floor(Number(thresholdDraft));
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 365) {
      setThresholdError('Enter a valid threshold between 1 and 365 days.');
      return;
    }
    handleApplyThresholdDays(parsed);
  };

  const handleSnoozeItem = (item: ExporterDueReminderItem, days: number) => {
    const snoozeUntil = addDaysToIsoDate(report.referenceDate, days);
    setPrefs((prev) => ({
      ...prev,
      snoozedUntilById: {
        ...prev.snoozedUntilById,
        [item.id]: snoozeUntil,
      },
    }));
    showToast(
      `Snoozed reminder for ${item.shippingMark} (${item.invoiceNumber}) until ${formatDate(snoozeUntil)}.`
    );
  };

  const handleRestoreItem = (item: ExporterDueReminderItem) => {
    setPrefs((prev) => {
      const nextSnoozed = { ...prev.snoozedUntilById };
      delete nextSnoozed[item.id];
      return {
        ...prev,
        snoozedUntilById: nextSnoozed,
      };
    });
    showToast(`Restored active payment reminder for ${item.shippingMark} (${item.invoiceNumber}).`);
  };

  const handleRestoreAllSnoozed = () => {
    setPrefs((prev) => ({
      ...prev,
      snoozedUntilById: {},
    }));
    setActiveFilter('active');
    showToast('Restored all snoozed exporter payment reminders.');
  };

  const handleCopyReminder = async (item: ExporterDueReminderItem) => {
    const text = formatExporterReminderText(item, {
      companyName: companyProfile.companyName,
      currency,
    });
    const copied = await copyTextWithFallback(text);

    setPrefs((prev) => ({
      ...prev,
      remindedAtById: {
        ...prev.remindedAtById,
        [item.id]: report.referenceDate,
      },
    }));
    setRecentlyCopiedId(item.id);
    window.setTimeout(() => {
      setRecentlyCopiedId((cur) => (cur === item.id ? null : cur));
    }, 2000);

    showToast(
      copied
        ? `Reminder copied for ${item.shippingMark} (${item.invoiceNumber}) — Due ${formatRMB(item.dueAmountRMB)}.`
        : `Marked ${item.shippingMark} (${item.invoiceNumber}) as reminded today.`
    );
  };

  const handleCopySummaryReminder = async () => {
    const targetItems = visibleItems.length > 0 ? visibleItems : report.activeItems;
    if (targetItems.length === 0) return;

    const markLabel =
      selectedExporter !== 'ALL' ? selectedExporter : 'ALL EXPORTERS';
    const text = formatExporterBulkReminderText(targetItems, markLabel, {
      companyName: companyProfile.companyName,
      currency,
    });
    const copied = await copyTextWithFallback(text);

    const nextReminded = { ...prefs.remindedAtById };
    targetItems.forEach((it) => {
      nextReminded[it.id] = report.referenceDate;
    });
    setPrefs((prev) => ({
      ...prev,
      remindedAtById: nextReminded,
    }));

    showToast(
      copied
        ? `Copied consolidated reminder for ${markLabel} (${targetItems.length} invoice${targetItems.length === 1 ? '' : 's'}).`
        : `Marked ${targetItems.length} invoice reminder(s) for ${markLabel} as sent today.`
    );
  };

  const handleCollectPayment = (item?: ExporterDueReminderItem) => {
    if (!canOpenExporterPayment) return;
    setActiveTab('exporter_payment_form');
    if (item) {
      showToast(
        `Opened Exporter Payment for ${item.shippingMark} (${item.invoiceNumber}) — Due ${formatRMB(item.dueAmountRMB)}.`
      );
    }
  };

  const handleOpenSlip = (item: ExporterDueReminderItem) => {
    if (!canOpenPaymentSlip) return;
    setActiveTab('exporter_payment_slip');
    showToast(
      `Opened Exporter Payment Slip for ${item.shippingMark} (${item.invoiceNumber}).`
    );
  };

  const handleDownloadListPdf = async () => {
    const targetItems = visibleItems.length > 0 ? visibleItems : report.activeItems;
    if (targetItems.length === 0 || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const filterTitleMap: Record<ExporterReminderFilter, string> = {
        active: 'Active Due',
        overdue: 'Urgent Overdue',
        pending: 'Pending Window',
        snoozed: 'Snoozed',
        all: 'All Unpaid',
      };
      const result = await exportExporterDueNotificationPdf({
        items: targetItems,
        companyProfile,
        selectedExporter,
        filterLabel: filterTitleMap[activeFilter],
        overdueThresholdDays: report.overdueThresholdDays,
        rmbExchangeRate: report.rmbExchangeRate,
        referenceDate: report.referenceDate,
      });
      showToast(
        `Downloaded PDF: ${result.filename} (${result.itemCount} invoice${
          result.itemCount === 1 ? '' : 's'
        }).`
      );
    } catch {
      showToast('Failed to generate Exporter Due Reminder PDF. Please try again.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleDownloadItemPdf = async (item: ExporterDueReminderItem) => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const result = await exportExporterDueNotificationPdf({
        items: [item],
        companyProfile,
        selectedExporter: item.shippingMark,
        invoiceNumber: item.invoiceNumber,
        overdueThresholdDays: report.overdueThresholdDays,
        rmbExchangeRate: report.rmbExchangeRate,
        referenceDate: report.referenceDate,
      });
      showToast(`Downloaded payment notice PDF: ${result.filename}`);
    } catch {
      showToast('Failed to generate Exporter Due Reminder PDF. Please try again.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const filterTabs: Array<{
    id: ExporterReminderFilter;
    label: string;
    testId: string;
  }> = [
    {
      id: 'active',
      label: `Active Due (${report.activeCount})`,
      testId: 'exporter-reminder-filter-active',
    },
    {
      id: 'overdue',
      label: `Overdue Urgent (${report.urgentOverdueCount})`,
      testId: 'exporter-reminder-filter-overdue',
    },
    {
      id: 'pending',
      label: `Pending (${report.pendingWindowCount})`,
      testId: 'exporter-reminder-filter-pending',
    },
    {
      id: 'snoozed',
      label: `Snoozed (${report.snoozedCount})`,
      testId: 'exporter-reminder-filter-snoozed',
    },
    {
      id: 'all',
      label: `All (${report.totalDueCount})`,
      testId: 'exporter-reminder-filter-all',
    },
  ];

  return (
    <section
      id="dashboard-exporter-due-reminder-widget"
      aria-label="Exporter Due Payment Reminder List"
      data-testid="dashboard-exporter-due-reminder-widget"
      className="bg-white rounded-xl shadow-xs border border-[#CBD8E6] overflow-hidden scroll-mt-20"
    >
      {/* Top Navy Header Bar */}
      <div className="bg-[#273E56] text-white px-5 py-3.5 border-b border-[#1E3247] flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <span
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
              report.urgentOverdueCount > 0
                ? 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                : report.activeCount > 0
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
            }`}
          >
            <CalendarClock className="w-4 h-4" />
          </span>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2 className="text-sm font-bold tracking-wide text-white whitespace-nowrap">
                Exporter Due Payment Reminder List
              </h2>
              <span className="text-slate-400" aria-hidden="true">
                ·
              </span>
              <span
                data-testid="exporter-reminder-header-status"
                className={`text-xs font-mono tabular-nums font-bold ${
                  report.urgentOverdueCount > 0
                    ? 'text-rose-300'
                    : report.activeCount > 0
                    ? 'text-amber-300'
                    : 'text-emerald-300'
                }`}
              >
                {report.totalDueCount === 0
                  ? 'All Settled (0 Due)'
                  : `${report.activeCount} Active (${report.urgentOverdueCount} Overdue ≥ ${report.overdueThresholdDays}d)`}
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-0.5">
              Tracks unpaid export shipments by shipping mark, escalates overdue invoices after {report.overdueThresholdDays} days, and logs reminder follow-ups
            </p>
          </div>
        </div>

        {/* Header Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="exporter-reminder-threshold-btn"
            aria-expanded={showThresholdPanel}
            onClick={handleToggleThresholdPanel}
            className="px-2.5 py-1.5 rounded-lg bg-[#1E3247] hover:bg-white/15 text-slate-100 border border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>Overdue: {prefs.overdueThresholdDays}d</span>
          </button>

          {visibleItems.length > 0 && (
            <>
              <button
                type="button"
                data-testid="exporter-reminder-download-pdf-btn"
                disabled={isExportingPdf}
                onClick={handleDownloadListPdf}
                className="px-2.5 py-1.5 rounded-lg bg-[#1E3247] hover:bg-white/15 text-slate-100 border border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                title="Download A4 Official Company Pad PDF for the filtered reminder list"
              >
                <FileDown className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                <span>{isExportingPdf ? 'Generating PDF...' : 'Download PDF'}</span>
              </button>

              <button
                type="button"
                data-testid="exporter-reminder-copy-summary-btn"
                onClick={handleCopySummaryReminder}
                className="px-2.5 py-1.5 rounded-lg bg-[#1E3247] hover:bg-white/15 text-slate-100 border border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                title="Copy formatted reminder list for WeChat or WhatsApp"
              >
                <Copy className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span>Copy List</span>
              </button>
            </>
          )}

          {canOpenPaymentSlip && (
            <button
              type="button"
              data-testid="exporter-reminder-open-slip-btn"
              onClick={() => setActiveTab('exporter_payment_slip')}
              className="px-2.5 py-1.5 rounded-lg bg-[#1E3247] hover:bg-white/15 text-slate-100 border border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Receipt className="w-3.5 h-3.5 text-teal-300 shrink-0" />
              <span>Payment Slip</span>
            </button>
          )}

          {canOpenExporterPayment && (
            <button
              type="button"
              data-testid="exporter-reminder-open-payment-btn"
              onClick={() => handleCollectPayment()}
              className="px-3 py-1.5 rounded-lg bg-[#00897b] hover:bg-[#00796b] text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Collect Payment</span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          )}
        </div>
      </div>

      {/* Inline Overdue Threshold Config Drawer */}
      {showThresholdPanel && (
        <form
          onSubmit={handleSaveThresholdSubmit}
          data-testid="exporter-reminder-threshold-form"
          className="p-4 sm:px-5 bg-amber-50/60 border-b border-amber-200 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <SlidersHorizontal className="w-4 h-4 text-amber-700" />
              <span>Overdue Escalation Window (Days Since Shipment Date)</span>
            </div>
            <button
              type="button"
              onClick={() => setShowThresholdPanel(false)}
              className="zsb-clear-icon-btn shrink-0 cursor-pointer"
              aria-label="Close overdue threshold settings"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <span className="block text-[11px] font-bold text-slate-700">
                Quick Presets
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {EXPORTER_OVERDUE_PRESET_DAYS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    data-testid={`exporter-reminder-preset-${preset}d`}
                    onClick={() => handleApplyThresholdDays(preset)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold border transition cursor-pointer ${
                      prefs.overdueThresholdDays === preset
                        ? 'bg-[#273E56] text-white border-[#273E56]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {preset}d
                  </button>
                ))}
              </div>
            </div>

            <div className="w-44">
              <label
                htmlFor={thresholdInputId}
                className="block text-[11px] font-bold text-slate-700 mb-1"
              >
                Custom Days (1–365)
              </label>
              <input
                id={thresholdInputId}
                data-testid="exporter-reminder-threshold-input"
                type="number"
                min={1}
                max={365}
                value={thresholdDraft}
                onChange={(e) => setThresholdDraft(e.target.value)}
                className="w-full px-3 py-1.5 text-xs font-mono font-bold border border-slate-300 rounded-lg bg-white text-slate-900"
                required
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                data-testid="exporter-reminder-threshold-save-btn"
                className="px-4 py-1.5 rounded-lg bg-[#273E56] hover:bg-[#1E3247] text-white text-xs font-bold transition cursor-pointer whitespace-nowrap"
              >
                Apply Window
              </button>
              <button
                type="button"
                onClick={() => setShowThresholdPanel(false)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
            </div>
          </div>

          {thresholdError && (
            <p className="text-xs font-semibold text-rose-700">{thresholdError}</p>
          )}
        </form>
      )}

      {/* 4-Column Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/75">
        <div className="p-3.5 px-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Urgent Overdue (≥ {report.overdueThresholdDays}d)
            </div>
            <div
              data-testid="exporter-reminder-kpi-overdue"
              className={`text-lg font-black font-mono tabular-nums mt-0.5 ${
                report.urgentOverdueCount > 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {report.urgentOverdueCount}{' '}
              <span className="text-xs font-semibold text-slate-500">
                {report.urgentOverdueCount === 1 ? 'invoice' : 'invoices'}
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-600 tabular-nums mt-0.5 truncate">
              {urgentAmountRMB > 0 ? `${formatRMB(urgentAmountRMB)} overdue` : 'No overdue invoices'}
            </div>
          </div>
          <ShieldAlert
            className={`w-5 h-5 shrink-0 ${
              report.urgentOverdueCount > 0 ? 'text-rose-600' : 'text-emerald-600'
            }`}
          />
        </div>

        <div className="p-3.5 px-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Pending Within Window
            </div>
            <div
              data-testid="exporter-reminder-kpi-pending"
              className={`text-lg font-black font-mono tabular-nums mt-0.5 ${
                report.pendingWindowCount > 0 ? 'text-amber-700' : 'text-slate-900'
              }`}
            >
              {report.pendingWindowCount}{' '}
              <span className="text-xs font-semibold text-slate-500">
                {report.pendingWindowCount === 1 ? 'invoice' : 'invoices'}
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-600 tabular-nums mt-0.5 truncate">
              {pendingAmountRMB > 0
                ? `${formatRMB(pendingAmountRMB)} awaiting`
                : 'None in pending window'}
            </div>
          </div>
          <Clock
            className={`w-5 h-5 shrink-0 ${
              report.pendingWindowCount > 0 ? 'text-amber-600' : 'text-slate-400'
            }`}
          />
        </div>

        <div className="p-3.5 px-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Active Receivable Due
            </div>
            <div
              data-testid="exporter-reminder-kpi-total-rmb"
              className={`text-lg font-black font-mono tabular-nums mt-0.5 ${
                report.activeDueRMB > 0 ? 'text-slate-900' : 'text-emerald-700'
              }`}
            >
              {formatRMB(report.activeDueRMB)}
            </div>
            <div className="text-[11px] font-mono text-slate-600 tabular-nums mt-0.5 truncate">
              ≈ {formatCurrency(report.activeDueBDT, currency)} (Rate {report.rmbExchangeRate})
            </div>
          </div>
          <Plane
            className={`w-5 h-5 shrink-0 ${
              report.activeDueRMB > 0 ? 'text-sky-700' : 'text-emerald-600'
            }`}
          />
        </div>

        <div className="p-3.5 px-5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Exporters &amp; Snoozed
            </div>
            <div
              data-testid="exporter-reminder-kpi-exporters"
              className="text-lg font-black font-mono tabular-nums text-slate-900 mt-0.5"
            >
              {report.exporterCount}{' '}
              <span className="text-xs font-semibold text-slate-500">
                {report.exporterCount === 1 ? 'exporter' : 'exporters'}
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-600 tabular-nums mt-0.5 truncate">
              {report.snoozedCount > 0
                ? `${report.snoozedCount} snoozed reminder${report.snoozedCount === 1 ? '' : 's'}`
                : '0 snoozed reminders'}
            </div>
          </div>
          <Bell
            className={`w-5 h-5 shrink-0 ${
              report.snoozedCount > 0 ? 'text-indigo-600' : 'text-slate-400'
            }`}
          />
        </div>
      </div>

      {/* Per-Exporter Breakdown Strip */}
      {report.byExporter.length > 0 && (
        <div
          aria-label="Filter reminders by exporter shipping mark"
          className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2"
        >
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap shrink-0">
            By Exporter:
          </span>
          <button
            type="button"
            data-testid="exporter-reminder-mark-all"
            aria-pressed={selectedExporter === 'ALL'}
            onClick={() => setSelectedExporter('ALL')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer whitespace-nowrap shrink-0 ${
              selectedExporter === 'ALL'
                ? 'bg-[#273E56] text-white border-[#273E56]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            All Marks ({report.totalDueCount})
          </button>
          {report.byExporter.map((grp) => {
            const key = grp.shippingMark.trim().toUpperCase();
            const isSelected = selectedExporter === key;
            return (
              <button
                key={key}
                type="button"
                data-testid={`exporter-reminder-mark-${key}`}
                aria-pressed={isSelected}
                onClick={() => setSelectedExporter(key)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-[#273E56] text-white border-[#273E56]'
                    : grp.overdueCount > 0
                    ? 'bg-rose-50 text-rose-900 border-rose-200 hover:bg-rose-100'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span className="font-bold">{grp.shippingMark}</span>
                <span className="font-mono text-[11px] opacity-85">
                  {formatRMB(grp.totalDueRMB)} ({grp.dueCount})
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Filter Tabs + Search Row */}
      <div className="px-5 py-3 bg-white border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter exporter payment reminders"
          className="flex flex-wrap items-center gap-1.5"
        >
          {filterTabs.map((tab) => {
            const isActive = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={tab.testId}
                aria-pressed={isActive}
                onClick={() => setActiveFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 border ${
                  isActive
                    ? 'bg-[#273E56] text-white border-[#273E56] shadow-xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {report.snoozedCount > 0 && activeFilter === 'snoozed' && (
            <button
              type="button"
              data-testid="exporter-reminder-restore-all-btn"
              onClick={handleRestoreAllSnoozed}
              className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restore All</span>
            </button>
          )}

          <div className="relative w-full md:w-60">
            <label htmlFor={searchInputId} className="sr-only">
              Search exporter due reminders by shipping mark, invoice number, or flight
            </label>
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id={searchInputId}
              data-testid="exporter-reminder-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search mark, invoice, flight..."
              className="w-full pl-8 pr-7 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear exporter reminder search"
                onClick={() => setSearchQuery('')}
                className="zsb-clear-icon-btn absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Reminder List Body */}
      {report.totalDueCount === 0 ? (
        <div
          data-testid="exporter-reminder-all-settled"
          className="p-8 text-center space-y-2.5 bg-white"
        >
          <div className="w-10 h-10 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div className="text-sm font-bold text-slate-900">
            All Exporter Payments Settled — No Pending Reminders
          </div>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            Every exporter shipment and voucher has zero outstanding RMB balance. New unpaid export manifests will automatically appear here as payment reminders.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {canOpenExporterPayment && (
              <button
                type="button"
                onClick={() => setActiveTab('exporter_payment_form')}
                className="px-3 py-1.5 rounded-lg bg-[#273E56] hover:bg-[#1E3247] text-white text-xs font-semibold transition cursor-pointer"
              >
                Open Exporter Payment
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('packing_db')}
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer"
            >
              View Packing DB
            </button>
          </div>
        </div>
      ) : visibleItems.length === 0 ? (
        <div
          data-testid="exporter-reminder-filtered-empty"
          className="p-7 text-center space-y-2.5 bg-white"
        >
          <div className="text-sm font-bold text-slate-900">
            {activeFilter === 'snoozed'
              ? 'No Snoozed Exporter Payment Reminders'
              : activeFilter === 'active' && report.snoozedCount > 0
              ? `All ${report.snoozedCount} Active Reminder${report.snoozedCount === 1 ? ' Is' : 's Are'} Currently Snoozed`
              : 'No Exporter Reminders Match Current Filter'}
          </div>
          <p className="text-xs text-slate-500">
            Try switching filter tabs, clearing your shipping mark selection, or resetting the search query.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {report.snoozedCount > 0 && activeFilter !== 'snoozed' && (
              <button
                type="button"
                onClick={() => setActiveFilter('snoozed')}
                className="px-3 py-1.5 rounded-lg bg-[#273E56] hover:bg-[#1E3247] text-white text-xs font-semibold transition cursor-pointer"
              >
                View Snoozed ({report.snoozedCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setActiveFilter('all');
                setSelectedExporter('ALL');
                setSearchQuery('');
              }}
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        </div>
      ) : (
        <div
          data-testid="exporter-reminder-list"
          className="divide-y divide-slate-200/90 max-h-[440px] overflow-y-auto"
        >
          {visibleItems.map((item) => {
            const isUrgent = item.isOverdue;
            const isCopied = recentlyCopiedId === item.id;

            return (
              <div
                key={item.id}
                data-testid={`exporter-reminder-row-${item.id}`}
                className={`px-5 py-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3 transition ${
                  item.isSnoozed
                    ? 'bg-slate-50/80 hover:bg-slate-100/70'
                    : isUrgent
                    ? 'bg-rose-50/35 hover:bg-rose-50/60'
                    : 'bg-amber-50/20 hover:bg-amber-50/45'
                }`}
              >
                {/* Left Details Column */}
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 border ${
                      item.isSnoozed
                        ? 'bg-slate-200/70 border-slate-300 text-slate-600'
                        : isUrgent
                        ? 'bg-rose-100 border-rose-200 text-rose-700'
                        : 'bg-amber-100 border-amber-200 text-amber-800'
                    }`}
                  >
                    {item.isSnoozed ? (
                      <BellOff className="w-4 h-4" />
                    ) : isUrgent ? (
                      <ShieldAlert className="w-4 h-4" />
                    ) : (
                      <AlertTriangle className="w-4 h-4" />
                    )}
                  </span>

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-sm font-extrabold text-slate-900">
                        {item.shippingMark}
                      </span>
                      <span className="font-mono text-xs font-bold text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
                        {item.invoiceNumber}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-mono font-bold tabular-nums ${
                          item.isSnoozed
                            ? 'text-slate-600'
                            : isUrgent
                            ? 'text-rose-700'
                            : 'text-amber-800'
                        }`}
                      >
                        <Clock className="w-3 h-3 shrink-0" />
                        <span>{item.statusLabel}</span>
                      </span>
                      {item.isSnoozed && item.snoozedUntil && (
                        <span
                          data-testid={`exporter-reminder-snoozed-label-${item.id}`}
                          className="text-[11px] font-mono font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded"
                        >
                          Snoozed until {formatDate(item.snoozedUntil)}
                        </span>
                      )}
                      {item.remindedToday ? (
                        <span
                          data-testid={`exporter-reminder-reminded-label-${item.id}`}
                          className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded inline-flex items-center gap-1"
                        >
                          <Check className="w-3 h-3" />
                          <span>Reminded today</span>
                        </span>
                      ) : item.lastRemindedDate ? (
                        <span className="text-[11px] font-mono text-slate-500">
                          Last reminded {formatDate(item.lastRemindedDate)}
                        </span>
                      ) : null}
                    </div>

                    <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      {item.date && (
                        <span className="font-mono font-semibold text-slate-800 whitespace-nowrap">
                          Shipment: {formatDate(item.date)}
                        </span>
                      )}
                      {item.flight && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono">
                            Flight {item.flight}
                            {item.destination ? ` (${item.destination})` : ''}
                          </span>
                        </>
                      )}
                      {(item.box > 0 || item.weightKg > 0) && (
                        <>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono">
                            {item.box} Box · {item.weightKg} KG
                          </span>
                        </>
                      )}
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono">
                        Report {formatRMB(item.reportAmountRMB)} / Paid{' '}
                        {formatRMB(item.paidAmountRMB)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right Balance + Actions Column */}
                <div className="flex flex-wrap items-center justify-between xl:justify-end gap-3 shrink-0 pt-2 xl:pt-0 border-t xl:border-t-0 border-slate-200/70">
                  <div className="text-left xl:text-right">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Due Balance
                    </div>
                    <div
                      className={`text-sm font-black font-mono tabular-nums whitespace-nowrap ${
                        item.isSnoozed
                          ? 'text-slate-700'
                          : isUrgent
                          ? 'text-rose-700'
                          : 'text-slate-900'
                      }`}
                    >
                      {formatRMB(item.dueAmountRMB)}
                    </div>
                    <div className="text-[11px] font-mono font-semibold text-slate-500 tabular-nums whitespace-nowrap">
                      ≈ {formatCurrency(item.dueAmountBDT, currency)}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid={`exporter-reminder-copy-btn-${item.id}`}
                      onClick={() => handleCopyReminder(item)}
                      aria-label={`Copy payment reminder for ${item.shippingMark} ${item.invoiceNumber}`}
                      title="Copy payment reminder message and mark reminded today"
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                        isCopied
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-white border-slate-300 hover:bg-slate-100 text-slate-700'
                      }`}
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                          <span>Copy Reminder</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      data-testid={`exporter-reminder-pdf-btn-${item.id}`}
                      disabled={isExportingPdf}
                      onClick={() => handleDownloadItemPdf(item)}
                      aria-label={`Download PDF payment notice for ${item.shippingMark} ${item.invoiceNumber}`}
                      title="Download A4 Company Pad PDF notice for this shipment"
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      <FileDown className="w-3.5 h-3.5 shrink-0" />
                      <span>PDF</span>
                    </button>

                    {item.isSnoozed ? (
                      <button
                        type="button"
                        data-testid={`exporter-reminder-restore-btn-${item.id}`}
                        onClick={() => handleRestoreItem(item)}
                        aria-label={`Restore active reminder for ${item.shippingMark} ${item.invoiceNumber}`}
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                        <span>Restore</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          data-testid={`exporter-reminder-snooze-1d-btn-${item.id}`}
                          onClick={() => handleSnoozeItem(item, 1)}
                          aria-label={`Snooze reminder 1 day for ${item.shippingMark} ${item.invoiceNumber}`}
                          title="Snooze reminder for 1 day"
                          className="px-2 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                        >
                          <BellOff className="w-3 h-3 shrink-0" />
                          <span>1d</span>
                        </button>
                        <button
                          type="button"
                          data-testid={`exporter-reminder-snooze-3d-btn-${item.id}`}
                          onClick={() => handleSnoozeItem(item, 3)}
                          aria-label={`Snooze reminder 3 days for ${item.shippingMark} ${item.invoiceNumber}`}
                          title="Snooze reminder for 3 days"
                          className="px-2 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                        >
                          <BellOff className="w-3 h-3 shrink-0" />
                          <span>3d</span>
                        </button>
                      </>
                    )}

                    {canOpenPaymentSlip && (
                      <button
                        type="button"
                        data-testid={`exporter-reminder-slip-btn-${item.id}`}
                        onClick={() => handleOpenSlip(item)}
                        aria-label={`Open payment slip for ${item.shippingMark} ${item.invoiceNumber}`}
                        className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                      >
                        <Receipt className="w-3.5 h-3.5 shrink-0" />
                        <span>Slip</span>
                      </button>
                    )}

                    {canOpenExporterPayment && (
                      <button
                        type="button"
                        data-testid={`exporter-reminder-collect-btn-${item.id}`}
                        onClick={() => handleCollectPayment(item)}
                        aria-label={`Collect payment for ${item.shippingMark} ${item.invoiceNumber}`}
                        className="px-3 py-1.5 rounded-lg bg-[#273E56] hover:bg-[#1E3247] text-white text-xs font-bold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                      >
                        <span>Collect</span>
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
