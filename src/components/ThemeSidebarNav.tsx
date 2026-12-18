import React, { useMemo } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { ActiveTab } from '../types/index.ts';
import { canUserAccessTab } from '../utils/rbacPermissions.ts';
import {
  buildWorkbookSheets,
  WorkbookSheetNavItem,
} from '../utils/printAllSheets.ts';
export { buildWorkbookSheets };
export type { WorkbookSheetNavItem };
import {
  ChevronRight,
  ChevronLeft,
  LogOut,
  LayoutDashboard,
  FilePlus2,
  PackageCheck,
  ArrowRightLeft,
  CreditCard,
  Plane,
  Receipt,
  TrendingUp,
  Database,
  Search,
  Settings,
  ShieldCheck,
  KeyRound,
  Scale,
  ReceiptText,
  History,
} from 'lucide-react';

type SidebarBadgeTone = 'sky' | 'mint' | 'lavender' | 'amber' | 'sage';

interface SidebarItemConfig {
  id: ActiveTab;
  displayLabel: string;
  badgeTone?: SidebarBadgeTone;
}

interface SidebarSectionConfig {
  key: string;
  heading?: string;
  hasDividerBefore?: boolean;
  items: SidebarItemConfig[];
}

const SIDEBAR_SECTIONS: SidebarSectionConfig[] = [
  {
    key: 'overview',
    heading: 'Overview & Analytics',
    items: [
      { id: 'dashboard', displayLabel: 'Executive Dashboard' },
      { id: 'profit_loss', displayLabel: 'P&L & Summary' },
      { id: 'total_balance', displayLabel: 'Total Balance' },
      { id: 'daily_expense', displayLabel: 'Daily Expense', badgeTone: 'amber' },
    ],
  },
  {
    key: 'entry_workbooks',
    heading: 'Entry Workbooks',
    items: [
      { id: 'purchase_form', displayLabel: 'Purchase Form' },
      { id: 'packing_form', displayLabel: 'Packing List' },
      { id: 'payment_form', displayLabel: 'Payments Form' },
      { id: 'exporter_payment_form', displayLabel: 'Exporter Payment' },
      { id: 'air_way_bill', displayLabel: 'Flight Return Bill' },
      { id: 'exporter_payment_slip', displayLabel: 'Payment Slip' },
    ],
  },
  {
    key: 'database_ledgers',
    heading: 'Database Ledgers',
    items: [
      { id: 'purchase_db', displayLabel: 'Purchase DB', badgeTone: 'sky' },
      { id: 'packing_db', displayLabel: 'Packing DB', badgeTone: 'mint' },
      { id: 'payment_db', displayLabel: 'Payment DB', badgeTone: 'lavender' },
      { id: 'search_reports', displayLabel: 'Search & Reports' },
    ],
  },
  {
    key: 'system_admin',
    hasDividerBefore: true,
    items: [
      { id: 'administration', displayLabel: 'Administration' },
      { id: 'settings', displayLabel: 'Settings & Lists' },
      { id: 'audit_logs', displayLabel: 'Audit Logs', badgeTone: 'sage' },
      { id: 'forget_password', displayLabel: 'Forget Password' },
    ],
  },
];

function renderSheetIcon(id: ActiveTab) {
  const cls = 'w-[18px] h-[18px] shrink-0';
  switch (id) {
    case 'dashboard':
      return <LayoutDashboard className={cls} strokeWidth={1.85} />;
    case 'purchase_form':
      return <FilePlus2 className={cls} strokeWidth={1.85} />;
    case 'packing_form':
      return <PackageCheck className={cls} strokeWidth={1.85} />;
    case 'exporter_payment_form':
      return <ArrowRightLeft className={cls} strokeWidth={1.85} />;
    case 'payment_form':
      return <CreditCard className={cls} strokeWidth={1.85} />;
    case 'air_way_bill':
      return <Plane className={cls} strokeWidth={1.85} />;
    case 'exporter_payment_slip':
      return <Receipt className={cls} strokeWidth={1.85} />;
    case 'profit_loss':
      return <TrendingUp className={cls} strokeWidth={1.85} />;
    case 'total_balance':
      return <Scale className={cls} strokeWidth={1.85} />;
    case 'daily_expense':
      return <ReceiptText className={cls} strokeWidth={1.85} />;
    case 'purchase_db':
    case 'packing_db':
    case 'payment_db':
      return <Database className={cls} strokeWidth={1.85} />;
    case 'search_reports':
      return <Search className={cls} strokeWidth={1.85} />;
    case 'settings':
      return <Settings className={cls} strokeWidth={1.85} />;
    case 'audit_logs':
      return <History className={cls} strokeWidth={1.85} />;
    case 'administration':
      return <ShieldCheck className={cls} strokeWidth={1.85} />;
    case 'forget_password':
      return <KeyRound className={cls} strokeWidth={1.85} />;
  }
}

interface ThemeSidebarNavProps {
  sheets: WorkbookSheetNavItem[];
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  isMobileDrawerOpen?: boolean;
  onCloseMobileDrawer?: () => void;
}

export const ThemeSidebarNav: React.FC<ThemeSidebarNavProps> = React.memo(({
  sheets,
  isCollapsed,
  onToggleCollapse,
  isMobileDrawerOpen = false,
  onCloseMobileDrawer,
}) => {
  const { activeTab, setActiveTab, companyProfile, currentUser, logout } = useApp();

  const visibleSheets = useMemo(
    () => sheets.filter((s) => canUserAccessTab(currentUser, s.id)),
    [sheets, currentUser]
  );

  const groupedSections = useMemo(() => {
    const byId = new Map<ActiveTab, WorkbookSheetNavItem>();
    for (const sheet of visibleSheets) {
      byId.set(sheet.id, sheet);
    }

    type ResolvedSidebarItem = {
      sheet: WorkbookSheetNavItem;
      displayLabel: string;
      badgeTone?: SidebarBadgeTone;
    };

    const assigned = new Set<ActiveTab>();
    const sections = SIDEBAR_SECTIONS.map((sec) => {
      const items: ResolvedSidebarItem[] = [];
      for (const cfg of sec.items) {
        const sheet = byId.get(cfg.id);
        if (!sheet) continue;
        assigned.add(cfg.id);
        items.push({
          sheet,
          displayLabel: cfg.displayLabel,
          badgeTone: cfg.badgeTone,
        });
      }
      return {
        key: sec.key,
        heading: sec.heading,
        hasDividerBefore: sec.hasDividerBefore,
        items,
      };
    }).filter((sec) => sec.items.length > 0);

    const remaining = visibleSheets.filter((s) => !assigned.has(s.id));
    if (remaining.length > 0) {
      sections.push({
        key: 'other',
        heading: 'Additional Sheets',
        hasDividerBefore: true,
        items: remaining.map((sheet) => ({
          sheet,
          displayLabel: sheet.shortLabel || sheet.label,
          badgeTone: 'sage' as SidebarBadgeTone,
        })),
      });
    }

    return sections;
  }, [visibleSheets]);

  React.useEffect(() => {
    if (!isMobileDrawerOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onCloseMobileDrawer) {
        onCloseMobileDrawer();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isMobileDrawerOpen, onCloseMobileDrawer]);

  const handleSelectSheet = (id: ActiveTab) => {
    setActiveTab(id);
    if (onCloseMobileDrawer) {
      onCloseMobileDrawer();
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const renderNavSections = (isMobile: boolean) => (
    <div className="space-y-1">
      {groupedSections.map((section, sectionIdx) => (
        <div
          key={section.key}
          className={sectionIdx > 0 ? (section.hasDividerBefore ? 'pt-2.5 mt-2.5 border-t border-[#2f4761]' : 'pt-3.5') : ''}
        >
          {section.heading && (
            <div className="zsb-sidebar-section-title px-3.5 pb-1.5 text-[11px] font-bold uppercase tracking-[0.075em] text-[#8fa8c2] select-none">
              {section.heading}
            </div>
          )}

          <div className="space-y-0.5">
            {section.items.map(({ sheet, displayLabel, badgeTone }) => {
              const isActive = activeTab === sheet.id;
              return (
                <button
                  key={sheet.id}
                  type="button"
                  data-sidebar-nav-btn="true"
                  data-testid={isMobile ? `mobile-sidebar-nav-${sheet.id}` : `sidebar-nav-${sheet.id}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => (isMobile ? handleSelectSheet(sheet.id) : setActiveTab(sheet.id))}
                  title={`Sheet #${sheet.num} · ${sheet.label}`}
                  className={`w-full flex items-center justify-between gap-2.5 text-left transition-all cursor-pointer ${
                    isMobile ? 'min-h-[44px]' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {renderSheetIcon(sheet.id)}
                    <span className="truncate leading-tight">{displayLabel}</span>
                  </div>

                  {sheet.badge !== undefined && (
                    <span
                      data-sidebar-badge={badgeTone || 'sage'}
                      className="shrink-0 tabular-nums"
                    >
                      {sheet.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  const renderDesktopSidebar = () => {
    if (isCollapsed) {
      return (
        <aside
          data-sidebar-theme="navy-slate"
          data-testid="theme-sidebar-collapsed"
          className="hidden md:flex flex-col items-center py-3 px-2 w-[68px] shrink-0 md:sticky md:top-0 md:h-screen self-start bg-[#1f3348] text-[#dce6f1] border-r border-[#2f4761] print:hidden select-none z-30"
        >
          <button
            type="button"
            data-sidebar-chrome-btn="true"
            onClick={onToggleCollapse}
            data-testid="sidebar-expand-btn"
            title="Expand ZSB AQUATICS Export Ledger Bar"
            className="w-9 h-9 rounded-full flex items-center justify-center mb-2 transition cursor-pointer shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <div className="w-full py-2 mb-2 border-b border-[#2f4761] flex flex-col items-center text-center">
            <div className="w-9 h-9 rounded-full bg-white p-0.5 border border-[#3a5572] shadow-2xs flex items-center justify-center overflow-hidden mb-1">
              <img
                src={companyProfile.logoUrl || '/assets/aistudio/Image_20260915140835_5_211_5a70ba77.jpg'}
                alt={companyProfile.companyName}
                className="w-full h-full object-contain rounded-full"
              />
            </div>
            <span className="text-[9px] font-extrabold text-[#e2ebf4] tracking-wider leading-none uppercase">
              ZSB
            </span>
          </div>

          <div className="flex-1 w-full space-y-1 py-1 overflow-y-auto zsb-sidebar-scroll">
            {groupedSections.flatMap((sec) => sec.items).map(({ sheet, displayLabel }) => {
              const isActive = activeTab === sheet.id;
              return (
                <button
                  key={sheet.id}
                  type="button"
                  data-sidebar-mini-btn="true"
                  data-testid={`sidebar-mini-${sheet.id}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => handleSelectSheet(sheet.id)}
                  title={`${displayLabel} (Sheet #${sheet.num})`}
                  className="w-full h-9 rounded-full flex items-center justify-center transition cursor-pointer"
                >
                  {renderSheetIcon(sheet.id)}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-sidebar-chrome-btn="true"
            data-sidebar-logout="true"
            onClick={logout}
            title="Logout"
            className="mt-2 w-9 h-9 rounded-full flex items-center justify-center transition cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </aside>
      );
    }

    return (
      <aside
        data-sidebar-theme="navy-slate"
        aria-label="Workbook Sheet Sidebar Navigation"
        data-testid="theme-sidebar-nav"
        className="hidden md:flex flex-col w-60 lg:w-[252px] xl:w-[264px] shrink-0 md:sticky md:top-0 md:h-screen self-start bg-[#1f3348] text-[#dce6f1] border-r border-[#2f4761] print:hidden select-none z-30"
      >
        {/* Deep Slate-Navy Brand Header */}
        <div className="px-4 py-3.5 flex items-center justify-between gap-2.5 border-b border-[#2f4761] shrink-0">
          <button
            type="button"
            data-sidebar-brand-btn="true"
            onClick={() => setActiveTab('dashboard')}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
          >
            <div className="w-9 h-9 rounded-full bg-white p-0.5 border border-[#3a5572] shadow-2xs flex items-center justify-center overflow-hidden shrink-0">
              <img
                src={companyProfile.logoUrl || '/assets/aistudio/Image_20260915140835_5_211_5a70ba77.jpg'}
                alt={companyProfile.companyName}
                className="w-full h-full object-contain rounded-full"
              />
            </div>
            <div className="min-w-0">
              <div className="text-[14px] font-extrabold tracking-tight text-[#f8fafc] leading-tight truncate">
                {companyProfile.companyName}
              </div>
              <div className="text-[11px] font-medium text-[#9fb5cc] leading-tight truncate">
                Export Ledger
              </div>
            </div>
          </button>

          <button
            type="button"
            data-sidebar-chrome-btn="true"
            onClick={onToggleCollapse}
            data-testid="sidebar-collapse-btn"
            title="Collapse Sidebar for Wider Sheet View"
            className="w-7 h-7 rounded-full flex items-center justify-center transition cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>

        {/* Grouped Sheet Navigation List */}
        <nav
          aria-label="Workbook Sheets Menu"
          className="flex-1 overflow-y-auto py-3 px-2.5 zsb-sidebar-scroll"
        >
          {renderNavSections(false)}
        </nav>

        {/* Bottom Logout Row */}
        <div className="border-t border-[#2f4761] shrink-0 px-2.5 py-2.5">
          <button
            type="button"
            data-sidebar-nav-btn="true"
            data-sidebar-logout="true"
            data-testid="sidebar-logout-btn"
            onClick={logout}
            className="w-full flex items-center gap-3 text-left transition-all cursor-pointer"
          >
            <LogOut className="w-[18px] h-[18px] shrink-0" strokeWidth={1.85} />
            <span>Logout</span>
          </button>
        </div>
      </aside>
    );
  };

  return (
    <>
      {renderDesktopSidebar()}

      {/* Mobile Slide-Over ZSB AQUATICS Export Ledger Drawer (< md) */}
      {isMobileDrawerOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex print:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="ZSB AQUATICS Export Ledger Navigation"
        >
          <div
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-2xs"
            onClick={onCloseMobileDrawer}
          />
          <aside
            data-sidebar-theme="navy-slate"
            data-testid="theme-sidebar-mobile-drawer"
            className="relative z-10 flex flex-col w-72 max-w-[85vw] h-full bg-[#1f3348] text-[#dce6f1] border-r border-[#2f4761] shadow-2xl select-none"
          >
            <div className="px-4 py-3.5 flex items-center justify-between gap-2.5 border-b border-[#2f4761] shrink-0 pt-safe">
              <button
                type="button"
                data-sidebar-brand-btn="true"
                data-mobile-chrome-btn="true"
                onClick={() => handleSelectSheet('dashboard')}
                className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer min-h-[44px]"
              >
                <div className="w-9 h-9 rounded-full bg-white p-0.5 border border-[#3a5572] shadow-2xs flex items-center justify-center overflow-hidden shrink-0">
                  <img
                    src={companyProfile.logoUrl || '/assets/aistudio/Image_20260915140835_5_211_5a70ba77.jpg'}
                    alt={companyProfile.companyName}
                    className="w-full h-full object-contain rounded-full"
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-[14px] font-extrabold tracking-tight text-[#f8fafc] leading-tight truncate">
                    {companyProfile.companyName}
                  </div>
                  <div className="text-[11px] font-medium text-[#9fb5cc] leading-tight truncate">
                    Export Ledger
                  </div>
                </div>
              </button>

              <button
                type="button"
                data-sidebar-chrome-btn="true"
                data-mobile-chrome-btn="true"
                onClick={onCloseMobileDrawer}
                aria-label="Close Export Ledger Menu"
                className="w-10 h-10 rounded-full flex items-center justify-center transition cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            </div>

            <nav aria-label="Mobile Workbook Sheets Menu" className="flex-1 overflow-y-auto py-3 px-2.5 zsb-sidebar-scroll">
              {renderNavSections(true)}
            </nav>

            <div className="border-t border-[#2f4761] shrink-0 pb-safe px-2.5 py-2.5">
              <button
                type="button"
                data-sidebar-nav-btn="true"
                data-sidebar-logout="true"
                onClick={logout}
                className="w-full min-h-[44px] flex items-center gap-3 text-left transition-all cursor-pointer"
              >
                <LogOut className="w-[18px] h-[18px] shrink-0" strokeWidth={1.85} />
                <span>Logout</span>
              </button>
            </div>
          </aside>
        </div>
      )}
    </>
  );
});
