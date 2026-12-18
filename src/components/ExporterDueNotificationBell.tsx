import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Check,
  CheckCircle2,
  Clock,
  FileDown,
  Plane,
  Receipt,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { formatCurrency, formatDate, formatRMB } from '../utils/calculations.ts';
import {
  buildExporterDueNotificationReport,
  ExporterDueNotificationItem,
} from '../utils/exporterDueNotifications.ts';
import { exportExporterDueNotificationPdf } from '../utils/exporterDuePdf.ts';
import { canUserAccessTab } from '../utils/rbacPermissions.ts';

interface ExporterDueNotificationBellProps {
  compact?: boolean;
}

const REVIEWED_STORAGE_KEY = 'zsb_exporter_due_reviewed_keys_v1';

function buildItemFingerprint(item: ExporterDueNotificationItem): string {
  return `${item.id}:${item.dueAmountRMB.toFixed(2)}`;
}

function loadReviewedKeys(): string[] {
  try {
    const raw = localStorage.getItem(REVIEWED_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === 'string')
      : [];
  } catch {
    return [];
  }
}

export const ExporterDueNotificationBell: React.FC<ExporterDueNotificationBellProps> = ({
  compact = false,
}) => {
  const {
    packings,
    payments,
    companyProfile,
    setActiveTab,
    showToast,
    currentUser,
  } = useApp();

  const [isOpen, setIsOpen] = useState(false);
  const [selectedExporter, setSelectedExporter] = useState<string>('ALL');
  const [reviewedKeys, setReviewedKeys] = useState<string[]>(() => loadReviewedKeys());
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const currency = companyProfile.currency || 'TK';

  const report = useMemo(
    () =>
      buildExporterDueNotificationReport({
        packings,
        payments,
        rmbExchangeRate: companyProfile.rmbExchangeRate,
      }),
    [packings, payments, companyProfile.rmbExchangeRate]
  );

  const reviewedSet = useMemo(() => new Set(reviewedKeys), [reviewedKeys]);

  const unreadItems = useMemo(
    () => report.items.filter((item) => !reviewedSet.has(buildItemFingerprint(item))),
    [report.items, reviewedSet]
  );

  const unreadCount = unreadItems.length;
  const hasUnreadCritical = unreadItems.some((item) => item.severity === 'critical');

  const visibleItems = useMemo(() => {
    if (selectedExporter === 'ALL') return report.items;
    return report.items.filter(
      (item) => item.shippingMark.trim().toUpperCase() === selectedExporter
    );
  }, [report.items, selectedExporter]);

  // Keep selected exporter filter valid when data changes
  useEffect(() => {
    if (selectedExporter === 'ALL') return;
    const exists = report.byExporter.some(
      (grp) => grp.shippingMark.trim().toUpperCase() === selectedExporter
    );
    if (!exists) setSelectedExporter('ALL');
  }, [report.byExporter, selectedExporter]);

  // Persist reviewed keys
  useEffect(() => {
    try {
      localStorage.setItem(REVIEWED_STORAGE_KEY, JSON.stringify(reviewedKeys));
    } catch {
      // Ignore storage quota issues
    }
  }, [reviewedKeys]);

  // Close popover on outside click or Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const canOpenExporterPayment = canUserAccessTab(currentUser, 'exporter_payment_form');
  const canOpenPaymentSlip = canUserAccessTab(currentUser, 'exporter_payment_slip');

  const markItemReviewed = (item: ExporterDueNotificationItem) => {
    const key = buildItemFingerprint(item);
    setReviewedKeys((prev) => (prev.includes(key) ? prev : [...prev, key]));
  };

  const handleMarkAllReviewed = () => {
    const allKeys = report.items.map(buildItemFingerprint);
    setReviewedKeys(Array.from(new Set([...reviewedKeys, ...allKeys])));
    showToast('Marked all exporter due payment notifications as reviewed.');
  };

  const handleResetReviewed = () => {
    setReviewedKeys([]);
  };

  const handleCollectPayment = (item?: ExporterDueNotificationItem) => {
    if (item) markItemReviewed(item);
    setIsOpen(false);
    if (canOpenExporterPayment) {
      setActiveTab('exporter_payment_form');
      if (item) {
        showToast(
          `Opened Exporter Payment for ${item.shippingMark} (${item.invoiceNumber}) — Due ${formatRMB(item.dueAmountRMB)}.`
        );
      }
    } else {
      setActiveTab('dashboard');
    }
  };

  const handleOpenPaymentSlip = (item: ExporterDueNotificationItem) => {
    markItemReviewed(item);
    setIsOpen(false);
    if (canOpenPaymentSlip) {
      setActiveTab('exporter_payment_slip');
      showToast(
        `Opened Payment Slip view for ${item.shippingMark} (${item.invoiceNumber}).`
      );
    }
  };

  const handleOpenAlertsCenter = () => {
    setIsOpen(false);
    setActiveTab('dashboard');
    window.setTimeout(() => {
      const el = document.getElementById('dashboard-alerts-widget');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 120);
  };

  const handleDownloadListPdf = async () => {
    if (visibleItems.length === 0 || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const result = await exportExporterDueNotificationPdf({
        items: visibleItems,
        companyProfile,
        selectedExporter,
        overdueThresholdDays: report.overdueThresholdDays,
        rmbExchangeRate: report.rmbExchangeRate,
        referenceDate: report.referenceDate,
      });
      showToast(
        `Downloaded PDF: ${result.filename} (${result.itemCount} due invoice${
          result.itemCount === 1 ? '' : 's'
        }).`
      );
    } catch {
      showToast('Failed to generate Exporter Due Payment PDF. Please try again.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleDownloadItemPdf = async (item: ExporterDueNotificationItem) => {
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
      showToast(`Downloaded due notice PDF: ${result.filename}`);
    } catch {
      showToast('Failed to generate Exporter Due Payment PDF. Please try again.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const badgeCount = unreadCount > 0 ? unreadCount : report.totalDueCount;
  const showBadge = badgeCount > 0;
  const badgeColorClass =
    unreadCount > 0
      ? hasUnreadCritical
        ? 'bg-rose-600 text-white'
        : 'bg-amber-500 text-slate-950'
      : 'bg-slate-600 text-slate-100';

  const triggerLabel =
    report.totalDueCount > 0
      ? `Exporter Due Payment Notifications: ${report.totalDueCount} due (${formatRMB(report.totalDueRMB)})`
      : 'Exporter Due Payment Notifications: All settled';

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        data-mobile-chrome-btn="true"
        data-testid={
          compact
            ? 'mobile-exporter-due-notification-bell'
            : 'exporter-due-notification-bell'
        }
        aria-label={triggerLabel}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        title={triggerLabel}
        onClick={() => setIsOpen((prev) => !prev)}
        className={
          compact
            ? `relative w-11 h-11 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                isOpen
                  ? 'text-amber-300 bg-white/15'
                  : report.overdueCount > 0
                  ? 'text-rose-200 hover:bg-white/10'
                  : 'text-slate-100 hover:bg-white/10'
              }`
            : `relative inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full border text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                isOpen
                  ? 'bg-white/20 border-amber-300/70 text-amber-200'
                  : report.overdueCount > 0
                  ? 'bg-rose-500/20 hover:bg-rose-500/30 border-rose-400/50 text-rose-100'
                  : report.totalDueCount > 0
                  ? 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/50 text-amber-100'
                  : 'bg-white/10 hover:bg-white/20 border-white/15 text-slate-100'
              }`
        }
      >
        <Bell
          className={`${compact ? 'w-5 h-5' : 'w-3.5 h-3.5'} shrink-0 ${
            unreadCount > 0 && hasUnreadCritical ? 'text-rose-300' : ''
          }`}
        />
        {!compact && (
          <span className="hidden xl:inline">
            {report.totalDueCount > 0 ? 'Exporter Due' : 'Due Alerts'}
          </span>
        )}
        {showBadge && (
          <span
            data-testid={
              compact
                ? 'mobile-exporter-due-badge-count'
                : 'exporter-due-badge-count'
            }
            className={`${
              compact
                ? 'absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 text-[10px]'
                : 'min-w-[18px] h-[18px] px-1.5 text-[10px]'
            } rounded-full font-mono font-black leading-none inline-flex items-center justify-center shadow-xs ${badgeColorClass}`}
          >
            {badgeCount > 99 ? '99+' : badgeCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Exporter Due Payment Notifications"
          data-testid="exporter-due-notification-popover"
          className="fixed inset-x-3 top-14 sm:inset-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-[430px] bg-white rounded-xl shadow-2xl border border-[#CBD8E6] overflow-hidden z-[90] text-slate-900"
        >
          {/* Dark Navy Header */}
          <div className="bg-[#273E56] text-white px-4 py-3 border-b border-[#1E3247]">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                    report.overdueCount > 0
                      ? 'bg-rose-500/20 border-rose-400/50 text-rose-300'
                      : report.totalDueCount > 0
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                      : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                  }`}
                >
                  <Plane className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold tracking-wide text-white truncate">
                    Exporter Due Payment Notifications
                  </div>
                  <div className="text-[11px] font-mono text-slate-300 mt-0.5">
                    {report.totalDueCount === 0
                      ? 'All exporter balances settled'
                      : `${report.totalDueCount} Due · ${report.overdueCount} Overdue · ${report.exporterCount} ${
                          report.exporterCount === 1 ? 'Exporter' : 'Exporters'
                        }`}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  data-mobile-chrome-btn="true"
                  aria-label="Close notifications"
                  onClick={() => setIsOpen(false)}
                  className="p-1 rounded-md text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {report.totalDueCount > 0 && (
              <div className="mt-2.5 pt-2.5 border-t border-white/10 space-y-2 text-xs">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                  <span className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider whitespace-nowrap">
                    Total Outstanding Due
                  </span>
                  <div className="text-right font-mono tabular-nums whitespace-nowrap">
                    <span
                      data-testid="exporter-due-popover-total-rmb"
                      className="font-black text-amber-300"
                    >
                      {formatRMB(report.totalDueRMB)}
                    </span>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="text-[11px] font-semibold text-slate-200 whitespace-nowrap">
                      {formatCurrency(report.totalDueBDT, currency)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <button
                    type="button"
                    data-mobile-chrome-btn="true"
                    data-popover-surface="true"
                    data-testid="exporter-due-popover-download-pdf-btn"
                    disabled={visibleItems.length === 0 || isExportingPdf}
                    onClick={handleDownloadListPdf}
                    className="px-2.5 py-1 rounded-md bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/50 text-sky-100 text-[11px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <FileDown className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                    <span>{isExportingPdf ? 'Generating PDF...' : 'Download PDF'}</span>
                  </button>

                  {unreadCount > 0 ? (
                    <button
                      type="button"
                      data-mobile-chrome-btn="true"
                      data-popover-surface="true"
                      data-testid="exporter-due-mark-all-read-btn"
                      onClick={handleMarkAllReviewed}
                      className="px-2.5 py-1 rounded-md bg-white/15 hover:bg-white/25 border border-white/15 text-[11px] font-semibold text-slate-100 transition cursor-pointer whitespace-nowrap"
                    >
                      Mark all read
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-mobile-chrome-btn="true"
                      data-popover-surface="true"
                      onClick={handleResetReviewed}
                      className="px-2.5 py-1 rounded-md bg-white/15 hover:bg-white/25 border border-white/15 text-[11px] font-semibold text-slate-100 transition cursor-pointer whitespace-nowrap"
                    >
                      Restore badge
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Quick Shipping Mark Filter Bar (when multiple exporters have due balances) */}
          {report.byExporter.length > 1 && (
            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto">
              <button
                type="button"
                data-mobile-chrome-btn="true"
                data-popover-surface="true"
                onClick={() => setSelectedExporter('ALL')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 border ${
                  selectedExporter === 'ALL'
                    ? 'bg-[#273E56] text-white border-[#273E56]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                All ({report.totalDueCount})
              </button>
              {report.byExporter.map((grp) => {
                const key = grp.shippingMark.trim().toUpperCase();
                const active = selectedExporter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    data-mobile-chrome-btn="true"
                    data-popover-surface="true"
                    onClick={() => setSelectedExporter(key)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 border ${
                      active
                        ? 'bg-[#273E56] text-white border-[#273E56]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {grp.shippingMark} ({grp.dueCount})
                  </button>
                );
              })}
            </div>
          )}

          {/* Notification Items List */}
          {visibleItems.length === 0 ? (
            <div
              data-testid="exporter-due-popover-empty"
              className="px-5 py-8 text-center space-y-2 bg-white"
            >
              <div className="w-10 h-10 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="text-sm font-bold text-slate-900">
                All Exporter Payments Settled
              </div>
              <p className="text-xs text-slate-500">
                There are no unpaid or overdue exporter receivables right now.
              </p>
            </div>
          ) : (
            <div
              data-testid="exporter-due-popover-list"
              className="divide-y divide-slate-200/90 max-h-[340px] overflow-y-auto"
            >
              {visibleItems.map((item) => {
                const isCritical = item.severity === 'critical';
                const isUnread = !reviewedSet.has(buildItemFingerprint(item));
                return (
                  <div
                    key={item.id}
                    data-testid={`exporter-due-item-${item.id}`}
                    className={`px-4 py-3 transition ${
                      isCritical
                        ? 'bg-rose-50/40 hover:bg-rose-50/70'
                        : 'bg-amber-50/25 hover:bg-amber-50/55'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 border ${
                            isCritical
                              ? 'bg-rose-100 border-rose-200 text-rose-700'
                              : 'bg-amber-100 border-amber-200 text-amber-800'
                          }`}
                        >
                          {isCritical ? (
                            <ShieldAlert className="w-3.5 h-3.5" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          )}
                        </span>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isUnread && (
                              <span
                                aria-label="Unread notification"
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  isCritical ? 'bg-rose-600' : 'bg-amber-500'
                                }`}
                              />
                            )}
                            <span className="text-xs font-extrabold text-slate-900 truncate">
                              {item.shippingMark}
                            </span>
                            <span className="text-[11px] font-mono font-semibold text-slate-600">
                              {item.invoiceNumber}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px]">
                            <span
                              className={`inline-flex items-center gap-1 font-mono font-bold ${
                                isCritical ? 'text-rose-700' : 'text-amber-800'
                              }`}
                            >
                              <Clock className="w-3 h-3 shrink-0" />
                              {item.statusLabel}
                            </span>
                            {item.date && (
                              <>
                                <span className="text-slate-300">·</span>
                                <span className="font-mono text-slate-600">
                                  {formatDate(item.date)}
                                </span>
                              </>
                            )}
                          </div>

                          <p className="text-[11px] text-slate-600 mt-1 line-clamp-2">
                            {item.subtitle}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          className={`text-xs font-black font-mono tabular-nums whitespace-nowrap ${
                            isCritical ? 'text-rose-700' : 'text-slate-900'
                          }`}
                        >
                          {formatRMB(item.dueAmountRMB)}
                        </div>
                        <div className="text-[10px] font-mono font-semibold text-slate-500 tabular-nums whitespace-nowrap">
                          ≈ {formatCurrency(item.dueAmountBDT, currency)}
                        </div>
                      </div>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5">
                      <button
                        type="button"
                        data-mobile-chrome-btn="true"
                        data-popover-surface="true"
                        data-testid={`exporter-due-item-pdf-btn-${item.id}`}
                        disabled={isExportingPdf}
                        onClick={() => handleDownloadItemPdf(item)}
                        aria-label={`Download PDF due notice for ${item.shippingMark} ${item.invoiceNumber}`}
                        title="Download PDF notice for this invoice"
                        className="px-2 py-1 rounded-md bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-50"
                      >
                        <FileDown className="w-3 h-3 text-[#273E56]" />
                        <span>PDF</span>
                      </button>
                      {canOpenPaymentSlip && (
                        <button
                          type="button"
                          data-mobile-chrome-btn="true"
                          data-popover-surface="true"
                          onClick={() => handleOpenPaymentSlip(item)}
                          className="px-2.5 py-1 rounded-md bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer"
                        >
                          <Receipt className="w-3 h-3" />
                          <span>Slip</span>
                        </button>
                      )}
                      {canOpenExporterPayment && (
                        <button
                          type="button"
                          data-mobile-chrome-btn="true"
                          data-popover-surface="true"
                          data-testid={`exporter-due-collect-btn-${item.id}`}
                          onClick={() => handleCollectPayment(item)}
                          className="px-2.5 py-1 rounded-md bg-[#273E56] hover:bg-[#1E3247] text-white text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
                        >
                          <span>Collect Payment</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      )}
                      {isUnread && (
                        <button
                          type="button"
                          data-mobile-chrome-btn="true"
                          data-popover-surface="true"
                          onClick={() => markItemReviewed(item)}
                          title="Mark as reviewed"
                          aria-label={`Mark ${item.invoiceNumber} as reviewed`}
                          className="p-1 rounded-md bg-white border border-slate-300 hover:bg-emerald-50 hover:border-emerald-300 text-slate-500 hover:text-emerald-700 transition cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Footer Navigation */}
          <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
            <button
              type="button"
              data-mobile-chrome-btn="true"
              data-popover-surface="true"
              onClick={handleOpenAlertsCenter}
              className="text-[11px] font-bold text-[#273E56] hover:text-sky-700 inline-flex items-center gap-1 transition cursor-pointer"
            >
              <span>View Alerts Center</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>

            {canOpenExporterPayment && (
              <button
                type="button"
                data-mobile-chrome-btn="true"
                data-popover-surface="true"
                onClick={() => handleCollectPayment()}
                className="px-3 py-1 rounded-lg bg-[#00897b] hover:bg-[#00796b] text-white text-[11px] font-bold transition cursor-pointer"
              >
                Open Exporter Payment
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
