import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  CompanyProfile,
  DropdownOptions,
  PurchaseRecord,
  PurchaseItemRow,
  PackingRecord,
  PackingFormDraft,
  PackingItemRow,
  PaymentRecord,
  OtherCostRecord,
  SupplierCreditRecord,
  MortalityRecord,
  AuditLogRecord,
  AuthUser,
  ActiveTab,
  PrivateImportDraft,
  ExporterStatus,
  PartnerDepositRecord,
  PartnerWithdrawalRecord,
  ProfitDistributionRecord,
  PartnerNotificationLogRecord,
  BalanceIncomeRecord,
  RecurringExpenseRecord,
  ExternalDebtRecord,
  ExternalDebtRepayment,
  BusinessDocumentRecord,
} from '../types/index.ts';
import { computeExternalDebtTotalObligation } from '../utils/externalDebts.ts';
import {
  buildRecurringCostDeductionRecord,
  getDueRecurringExpenseCycles,
  hasRecurringDeductionForMonth,
} from '../utils/recurringExpenses.ts';
import {
  buildBatchStatusUpdateForPurchase,
  buildBatchStatusUpdateForPacking,
  buildBatchStatusUpdateForPayment,
  filterRecordsAfterBatchDelete,
} from '../utils/batchDatabaseUpdate.ts';
import {
  initialCompanyProfile,
  initialDropdownOptions,
  initialPurchases,
  initialPackings,
  initialPayments,
  initialOtherCosts,
  initialSupplierCredits,
  initialMortalities,
  samplePurchases,
  samplePackings,
  samplePayments,
  COMPANY_LOGO_URL,
} from './initialData.ts';
import { generateRecordId, deduplicateRecords } from '../utils/idGenerator.ts';
import {
  ensurePackingSerialNumbers,
  getNextPackingSerialNumber,
  isValidPackingSerialNumber,
} from '../utils/packingSerialNumber.ts';
import {
  generateInvoiceNumber,
  calculatePurchaseTotals,
  calculatePackingTotals,
} from '../utils/calculations.ts';
import { yieldForDomFrame } from '../utils/pdfExportStyles.ts';
import {
  mergePurchaseRecordsBySupplierAndDate,
  mergePackingRecordsByShipmentGroup,
} from '../utils/csvParser.ts';
import {
  upsertPurchasesInPlace,
  upsertPackingsInPlace,
  upsertPaymentsInPlace,
  upsertOtherCostsInPlace,
} from '../utils/importUpsert.ts';
import {
  createSupplierCreditRecord,
  applySupplierCreditNote,
  applyCreditAmountAcrossSupplierNotes,
} from '../utils/supplierCredits.ts';
import {
  buildPartnerDirectory,
  calculateTotalBalanceSummary,
  validateAddPartnerName,
  addPartnerToCompanyList,
  removePartnerFromCompanyList,
} from '../utils/totalBalance.ts';
import {
  buildPartnerAlertEmailContent,
  collectValidPartnerRecipients,
  PartnerAlertEmailPayload,
  resolvePartnerEmailDirectory,
  setPartnerEmailInMap,
  validatePartnerEmailAddress,
} from '../utils/partnerNotifications.ts';
import {
  DEFAULT_SUPER_ADMIN_PASSWORD,
  ClearRecordsScope,
  PendingSingleDeleteRequest,
  verifySuperAdminPassword,
  verifySuperAdminForSingleDelete,
  validateSuperAdminPasswordChange,
} from '../utils/superAdminAuth.ts';
import {
  DatabaseSnapshot,
  SnapshotTrigger,
  SnapshotValidationResult,
  SnapshotCleanupResult,
  createDatabaseSnapshot,
  serializeSnapshotToJSON,
  validateAndParseSnapshotJSON,
  appendSnapshotWithRetention,
  cleanupExpiredSnapshots,
  formatStorageBytes,
} from '../utils/snapshotManager.ts';
import { emitPaymentSyncTrigger } from '../utils/paymentSync.ts';
import {
  SyncStatusState,
  SLOW_SYNC_THRESHOLD_MS,
  formatSyncTimestamp,
} from '../utils/syncStatus.ts';
import {
  parseShipmentDeepLink,
  buildShipmentDetailUrl,
} from '../utils/shipmentQrCode.ts';
import {
  GlobalViewTableReport,
  buildGlobalViewTableReport,
  extractLiveDomTablesFromContainer,
} from '../utils/globalViewPdfExport.ts';
import { exportElementToPdf } from '../utils/pdfGenerator.ts';
import { setActiveCompanyPadProfile } from '../utils/companyPadLayout.ts';
import {
  authenticateUser,
  AuthVerificationResult,
  createAuditLogEntry,
  CreateAuditLogInput,
  DEFAULT_ADMIN_ACCOUNTS,
} from '../utils/auditLogger.ts';
import {
  RegisteredAccountMatch,
  validatePasswordResetNewPassword,
  applyResetPasswordToTeamMembers,
} from '../utils/passwordReset.ts';
import {
  loadInitialTeamMembers,
  TEAM_MEMBERS_STORAGE_KEY,
} from '../utils/administration.ts';
import { indexedStorageDriver, DB_STORE_NAMES, DbStoreName } from '../utils/indexedStorage.ts';
import {
  WIPE_MIGRATION_FLAG_KEY,
  getOverflowMarkerKey,
  ensureWipeMigrationFlag,
  hasCollectionOverflowMarker,
  persistCollectionDual,
  persistCollectionLocalSync,
  clearCollectionDual,
  resolveHydratedCollection,
} from '../utils/persistentCollectionStorage.ts';
import {
  publishToastMessage,
  getToastSnapshot,
  updateSyncTelemetry,
  triggerDebouncedAutoSaveIndicator,
} from './VolatileFeedbackStore.ts';
import {
  OfflineSyncAction,
  applyQueuedActionsToCollections,
  createOfflineSyncAction,
} from '../utils/backgroundSyncQueue.ts';
import {
  BackgroundSyncStatus,
  acknowledgeSyncedActions,
  clearQueuedSyncActions,
  enqueueOfflineAction,
  getBackgroundSyncStatus,
  getPendingSyncActions,
  registerBackgroundSyncServiceWorker,
  removeQueuedSyncAction,
  requestBackgroundSyncFlush,
  subscribeToBackgroundSyncEvents,
} from '../utils/backgroundSyncService.ts';
import {
  PrintAllSequenceState,
  advancePrintAllSequence,
  buildWorkbookSheets,
  createIdlePrintAllState,
  jumpPrintAllSequence,
  markPrintAllStepTriggered,
  resolvePrintableActiveSheets,
  setPrintAllAutoPlay,
  startPrintAllSequence,
  stepBackPrintAllSequence,
  stopPrintAllSequence,
} from '../utils/printAllSheets.ts';
import { canUserAccessTab } from '../utils/rbacPermissions.ts';
import {
  SupplierPortalCredential,
  SupplierPortalAuthResult,
  SUPPLIER_PORTAL_CREDENTIALS_STORAGE_KEY,
  loadSupplierPortalCredentials,
  validateSupplierPortalPasswordInput,
  upsertSupplierPortalCredential,
  toggleSupplierPortalCredentialStatus,
  removeSupplierPortalCredential,
} from '../utils/supplierPortal.ts';
import {
  flushPendingServerWrites,
  getInitialPublicBranding,
  getInitialServerUser,
  loginSupplierOnServer,
  loginWithServer,
  logoutFromServer,
  serverStorage,
  signupWithServer,
  type StaffSignupPayload,
} from '../utils/serverStorage.ts';
import {
  createCustomUndoEntry,
  createEmptyUndoRedoState,
  createLedgerUndoEntry,
  getUndoRedoSummary,
  LedgerUndoSnapshot,
  popRedoEntry,
  popUndoEntry,
  pushUndoEntry,
  UndoRedoStackState,
} from '../utils/undoRedoHistory.ts';

const createEmptyPackingDraftRows = (): PackingItemRow[] =>
  ['1', '2', '3', '4', '5'].map((id) => ({
    id,
    item: '',
    box: 0,
    weight: 0,
    reportWeight: 0,
    totalWeight: 0,
    unit: 'KG',
    rate: 0,
    amount: 0,
  }));

export const createInitialPackingDraft = (packingCount: number = 0): PackingFormDraft => ({
  invoiceNumber: generateInvoiceNumber('PKG', packingCount),
  packingDate: new Date().toISOString().slice(0, 10),
  shippingMark: '',
  flight: '',
  destination: '',
  shipper: '',
  documentsHolder: '',
  paymentStatus: 'UNPAID',
  customRmbAmount: '',
  remarks: '',
  rows: createEmptyPackingDraftRows(),
});

export interface PrintModalData {
  isOpen: boolean;
  type:
    | 'purchase'
    | 'packing'
    | 'air_way_bill'
    | 'payment'
    | 'exporter_payment_slip'
    | 'monthly_statement'
    | 'batch_print'
    | 'batch_payment_slips'
    | 'profit_loss'
    | 'global_view_table'
    | 'mortality_report';
  title: string;
  data: any;
  items?: any[];
  selectedIds?: string[];
}

export interface DataCenterModalConfig {
  isOpen: boolean;
  initialTab: 'import' | 'export';
  initialDataset: 'purchase' | 'packing' | 'payment' | 'other_cost' | 'all';
}

export interface SuperAdminClearModalConfig {
  isOpen: boolean;
  initialScope: ClearRecordsScope;
}

interface AppContextType {
  isAuthenticated: boolean;
  currentUser: AuthUser | null;
  login: (usernameOrEmail: string, password: string) => Promise<AuthVerificationResult>;
  signup: (input: StaffSignupPayload) => Promise<AuthVerificationResult>;
  logout: () => void;

  auditLogs: AuditLogRecord[];
  addAuditLog: (input: CreateAuditLogInput) => AuditLogRecord;
  clearAuditLogs: () => void;

  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  companyProfile: CompanyProfile;
  updateCompanyProfile: (profile: Partial<CompanyProfile>) => void;
  addCompanyPartner: (
    name: string,
    email?: string
  ) => { valid: boolean; error?: string; cleanName?: string };
  removeCompanyPartner: (name: string, options?: { purgeEntries?: boolean }) => void;
  setPartnerEmail: (partnerName: string, email: string) => { valid: boolean; error?: string };
  setPartnerAlertsEnabled: (enabled: boolean) => void;
  dropdownOptions: DropdownOptions;
  addDropdownItem: (category: keyof DropdownOptions, item: string) => void;
  editDropdownItem: (category: keyof DropdownOptions, oldItem: string, newItem: string) => void;
  deleteDropdownItem: (category: keyof DropdownOptions, item: string) => void;
  resetDropdowns: () => void;

  purchases: PurchaseRecord[];
  addPurchase: (record: Omit<PurchaseRecord, 'id' | 'createdAt'>) => string;
  updatePurchase: (id: string, record: Partial<PurchaseRecord>) => void;
  deletePurchase: (id: string) => void;
  batchDeletePurchases: (ids: string[]) => number;
  batchUpdatePurchasesStatus: (ids: string[], status: ExporterStatus) => number;
  bulkImportPurchases: (
    records: Omit<PurchaseRecord, 'id' | 'createdAt'>[],
    mode?: 'append' | 'replace'
  ) => number;
  editingPurchaseId: string | null;
  setEditingPurchaseId: (id: string | null) => void;

  packings: PackingRecord[];
  addPacking: (record: Omit<PackingRecord, 'id' | 'createdAt'>) => string;
  updatePacking: (id: string, record: Partial<PackingRecord>, silent?: boolean) => void;
  deletePacking: (id: string) => void;
  batchDeletePackings: (ids: string[]) => number;
  batchUpdatePackingsStatus: (ids: string[], status: ExporterStatus) => number;
  bulkImportPackings: (
    records: Omit<PackingRecord, 'id' | 'createdAt'>[],
    mode?: 'append' | 'replace'
  ) => number;
  editingPackingId: string | null;
  setEditingPackingId: (id: string | null) => void;
  packingDraft: PackingFormDraft;
  setPackingDraft: React.Dispatch<React.SetStateAction<PackingFormDraft>>;
  resetPackingDraft: (nextPackingCount?: number) => void;

  payments: PaymentRecord[];
  addPayment: (record: Omit<PaymentRecord, 'id' | 'createdAt'>) => string;
  updatePayment: (id: string, record: Partial<PaymentRecord>) => void;
  deletePayment: (id: string) => void;
  batchDeletePayments: (ids: string[]) => number;
  batchUpdatePaymentsStatus: (ids: string[], status: ExporterStatus) => number;
  bulkImportPayments: (
    records: Omit<PaymentRecord, 'id' | 'createdAt'>[],
    mode?: 'append' | 'replace'
  ) => number;
  editingPaymentId: string | null;
  setEditingPaymentId: (id: string | null) => void;

  otherCosts: OtherCostRecord[];
  addOtherCost: (record: Omit<OtherCostRecord, 'id' | 'createdAt'>) => string;
  updateOtherCost: (id: string, record: Partial<OtherCostRecord>) => void;
  deleteOtherCost: (id: string) => void;
  bulkImportOtherCosts: (
    records: Omit<OtherCostRecord, 'id' | 'createdAt'>[],
    mode?: 'append' | 'replace'
  ) => number;

  partnerDeposits: PartnerDepositRecord[];
  addPartnerDeposit: (record: Omit<PartnerDepositRecord, 'id' | 'createdAt'>) => string;
  updatePartnerDeposit: (id: string, record: Partial<PartnerDepositRecord>) => void;
  deletePartnerDeposit: (id: string) => void;

  partnerWithdrawals: PartnerWithdrawalRecord[];
  addPartnerWithdrawal: (record: Omit<PartnerWithdrawalRecord, 'id' | 'createdAt'>) => string;
  deletePartnerWithdrawal: (id: string) => void;

  profitDistributions: ProfitDistributionRecord[];
  issueProfitDistribution: (record: Omit<ProfitDistributionRecord, 'id' | 'createdAt'>) => string;
  deleteProfitDistribution: (id: string) => void;

  partnerNotifications: PartnerNotificationLogRecord[];
  clearPartnerNotifications: () => void;

  balanceIncomes: BalanceIncomeRecord[];
  addBalanceIncome: (record: Omit<BalanceIncomeRecord, 'id' | 'createdAt'>) => string;
  deleteBalanceIncome: (id: string) => void;

  recurringExpenses: RecurringExpenseRecord[];
  addRecurringExpense: (
    record: Omit<RecurringExpenseRecord, 'id' | 'createdAt' | 'lastProcessedYearMonth'>
  ) => { id: string; autoDeductedCount: number };
  toggleRecurringExpenseAutoDeduct: (ruleId: string) => void;
  deleteRecurringExpense: (ruleId: string) => void;
  runDueRecurringExpensesNow: (silent?: boolean) => number;
  deductRecurringExpenseNow: (ruleId: string) => boolean;

  externalDebts: ExternalDebtRecord[];
  addExternalDebt: (
    record: Omit<ExternalDebtRecord, 'id' | 'createdAt' | 'repayments'>
  ) => string;
  recordExternalDebtRepayment: (
    debtId: string,
    repayment: Omit<ExternalDebtRepayment, 'id' | 'createdAt'>
  ) => string;
  deleteExternalDebtRepayment: (debtId: string, repaymentId: string) => void;
  deleteExternalDebt: (debtId: string) => void;

  supplierCredits: SupplierCreditRecord[];
  addSupplierCredit: (input: {
    creditNoteNumber?: string;
    date: string;
    supplierName: string;
    refPurchaseInvoice?: string;
    reason?: string;
    amount: number;
    remarks?: string;
  }) => SupplierCreditRecord;
  applySupplierCredit: (
    creditId: string,
    application: {
      amount: number;
      date?: string;
      targetPaymentInvoice?: string;
      targetPurchaseInvoice?: string;
      notes?: string;
    }
  ) => number;
  applySupplierCreditsForPayment: (
    supplierName: string,
    amountToApply: number,
    meta?: {
      date?: string;
      targetPaymentInvoice?: string;
      targetPurchaseInvoice?: string;
      notes?: string;
      specificCreditId?: string;
    }
  ) => { totalApplied: number; affectedCreditNotes: string[] };
  updateSupplierCredit: (id: string, record: Partial<SupplierCreditRecord>) => void;
  deleteSupplierCredit: (id: string) => void;
  batchDeleteSupplierCredits: (ids: string[]) => number;

  mortalities: MortalityRecord[];
  addMortality: (record: Omit<MortalityRecord, 'id' | 'createdAt'>) => string;
  updateMortality: (id: string, record: Partial<MortalityRecord>) => void;
  deleteMortality: (id: string) => void;

  businessDocuments: BusinessDocumentRecord[];
  addBusinessDocument: (record: Omit<BusinessDocumentRecord, 'id' | 'createdAt'>) => string;
  updateBusinessDocument: (id: string, record: Partial<BusinessDocumentRecord>) => void;
  deleteBusinessDocument: (id: string) => void;

  // Print & PDF modal state + Global View PDF Export + Print All Active Sheets Sequence
  printModalData: PrintModalData;
  openPrintModal: (modal: Omit<PrintModalData, 'isOpen'>) => void;
  closePrintModal: () => void;
  globalViewReport: GlobalViewTableReport | null;
  isExportingGlobalPdf: boolean;
  lastExportedPdfFilename: string | null;
  exportCurrentViewToPdf: (options?: { openPreviewOnly?: boolean }) => Promise<boolean>;
  printAllSequence: PrintAllSequenceState;
  startPrintAllActiveSheets: (options?: { autoPlay?: boolean; autoDelayMs?: number }) => void;
  nextPrintAllSheet: () => void;
  prevPrintAllSheet: () => void;
  jumpToPrintAllSheet: (index: number) => void;
  togglePrintAllAutoPlay: (autoPlay?: boolean) => void;
  stopPrintAllActiveSheets: (options?: {
    restoreOriginTab?: boolean;
    closeModal?: boolean;
    reason?: 'stopped' | 'completed';
  }) => void;

  // Excel & CSV Import/Export Data Center modal state + Private Import Draft
  dataCenterModal: DataCenterModalConfig;
  openDataCenterModal: (
    initialTab?: 'import' | 'export',
    initialDataset?: 'purchase' | 'packing' | 'payment' | 'other_cost' | 'all'
  ) => void;
  closeDataCenterModal: () => void;
  privateImportDraft: PrivateImportDraft | null;
  savePrivateImportDraft: (draft: Omit<PrivateImportDraft, 'id' | 'ownerUsername' | 'savedAt'>) => PrivateImportDraft;
  clearPrivateImportDraft: () => void;

  // Super Admin Password & Clear / Single Delete Modals
  superAdminPassword: string;
  updateSuperAdminPassword: (
    currentPasswordInput: string,
    newPassword: string,
    confirmPassword: string
  ) => { valid: boolean; error?: string };
  resetAccountPasswordViaEmail: (
    account: RegisteredAccountMatch,
    newPassword: string,
    confirmPassword: string
  ) => { valid: boolean; error?: string };
  resetSuperAdminPasswordToDefault: () => void;
  superAdminClearModal: SuperAdminClearModalConfig;
  openSuperAdminClearModal: (scope?: ClearRecordsScope) => void;
  closeSuperAdminClearModal: () => void;
  clearRecordsWithSuperAdmin: (
    passwordInput: string,
    scope?: ClearRecordsScope
  ) => { valid: boolean; error?: string };
  pendingSingleDelete: PendingSingleDeleteRequest | null;
  requestSuperAdminSingleDelete: (
    request: PendingSingleDeleteRequest,
    onConfirm: () => void
  ) => void;
  confirmSingleDeleteWithSuperAdmin: (
    passwordInput: string
  ) => { valid: boolean; error?: string };
  cancelSingleDelete: () => void;

  // Database management & Snapshots
  clearAllDatabaseRecords: (scope?: ClearRecordsScope) => void;
  resetAllData: () => void;
  exportDatabaseJSON: () => void;
  importDatabaseJSON: (jsonStr: string) => boolean;

  snapshots: DatabaseSnapshot[];
  snapshotModalOpen: boolean;
  openSnapshotModal: () => void;
  closeSnapshotModal: () => void;
  createSnapshot: (
    label?: string,
    notes?: string,
    trigger?: SnapshotTrigger
  ) => DatabaseSnapshot;
  restoreSnapshot: (
    snapshotId: string,
    options?: { includeSettings?: boolean; createPreRestoreBackup?: boolean }
  ) => boolean;
  deleteSnapshot: (snapshotId: string) => void;
  cleanupOldSnapshots: (options?: {
    maxAgeDays?: number;
    minRetainedCount?: number;
    silent?: boolean;
  }) => SnapshotCleanupResult;
  downloadSnapshotJSON: (snapshotId?: string) => void;
  importSnapshotFromJSON: (
    jsonStr: string,
    autoRestore?: boolean
  ) => SnapshotValidationResult;

  // Local Database Persistence Sync Status & Live Sync
  triggerManualSync: (entityLabel?: string) => void;
  forceSyncNow: (entityLabel?: string) => Promise<boolean>;
  isLiveSyncEnabled: boolean;
  toggleLiveSync: (enabled?: boolean) => void;

  // Notification toast
  showToast: (msg: string) => void;

  // Global Undo & Redo History (Restores accidentally deleted/modified rows & forms)
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  nextUndoLabel: string | null;
  nextRedoLabel: string | null;
  undoLastAction: () => boolean;
  redoLastAction: () => boolean;
  registerUndoableAction: (input: {
    label: string;
    undo: () => void;
    redo: () => void;
  }) => void;

  // Shipment QR Code Deep-Link Focus
  focusedShipmentInvoice: string | null;
  openShipmentDetails: (invoiceNumber: string, shippingMark?: string) => void;
  clearFocusedShipment: () => void;

  // Service Worker Offline Background Sync Queue
  offlineSyncQueue: OfflineSyncAction[];
  isFlushingOfflineQueue: boolean;
  backgroundSyncStatus: BackgroundSyncStatus;
  lastBackgroundSyncAt: string | null;
  flushOfflineSyncQueue: (source?: string) => Promise<number>;
  discardOfflineSyncItem: (actionId: string) => Promise<void>;
  clearOfflineSyncQueue: () => Promise<void>;

  // Supplier Self-Service Ledger Statement & Invoice Portal Credentials
  supplierPortalCredentials: SupplierPortalCredential[];
  setSupplierPortalPassword: (
    supplierName: string,
    password: string,
    confirmPassword?: string
  ) => Promise<{ valid: boolean; error?: string; isUpdate?: boolean }>;
  toggleSupplierPortalAccess: (credentialId: string) => { valid: boolean; error?: string };
  deleteSupplierPortalAccess: (credentialId: string) => { valid: boolean; error?: string };
  verifySupplierPortalLogin: (
    supplierName: string,
    password: string
  ) => Promise<
    SupplierPortalAuthResult & {
      scopedData?: {
        purchases: PurchaseRecord[];
        payments: PaymentRecord[];
        supplierCredits: SupplierCreditRecord[];
        companyProfile?: Partial<CompanyProfile>;
      };
    }
  >;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const STORAGE_KEYS = {
  PROFILE: 'zsb_company_profile_v1',
  DROPDOWNS: 'zsb_dropdown_options_v1',
  PURCHASES: 'zsb_purchases_v8',
  PACKINGS: 'zsb_packings_v8',
  PACKING_DRAFT: 'zsb_packing_draft_v8',
  PAYMENTS: 'zsb_payments_v8',
  OTHER_COSTS: 'zsb_other_costs_v8',
  PARTNER_DEPOSITS: 'zsb_partner_deposits_v1',
  PARTNER_WITHDRAWALS: 'zsb_partner_withdrawals_v1',
  PROFIT_DISTRIBUTIONS: 'zsb_profit_distributions_v1',
  PARTNER_NOTIFICATIONS: 'zsb_partner_notifications_v1',
  BALANCE_INCOMES: 'zsb_balance_incomes_v1',
  RECURRING_EXPENSES: 'zsb_recurring_expenses_v1',
  EXTERNAL_DEBTS: 'zsb_external_debts_v1',
  SUPPLIER_CREDITS: 'zsb_supplier_credits_v6',
  MORTALITIES: 'zsb_mortalities_v6',
  BUSINESS_DOCUMENTS: 'zsb_business_documents_v1',
  SUPER_ADMIN_PASSWORD: 'zsb_super_admin_password_v1',
  SNAPSHOTS: 'zsb_database_snapshots_v2',
  AUTH_USER: 'zsb_auth_user_v2',
  AUDIT_LOGS: 'zsb_audit_logs_v2',
  LIVE_SYNC: 'zsb_live_sync_enabled_v1',
  LAST_BACKUP_AT: 'zsb_last_backup_at_v1',
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialDeepLink =
    typeof window !== 'undefined' ? parseShipmentDeepLink(window.location.search) : null;

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => getInitialServerUser());

  const isAuthenticated = Boolean(currentUser);

  const privateDraftStorageKey = currentUser?.username
    ? `zsb_private_import_draft_v1_${currentUser.username}`
    : 'zsb_private_import_draft_v1_anonymous';

  const [privateImportDraft, setPrivateImportDraft] = useState<PrivateImportDraft | null>(null);

  useEffect(() => {
    try {
      const saved = serverStorage.getItem(privateDraftStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.ownerUsername === (currentUser?.username || 'anonymous')) {
          setPrivateImportDraft(parsed as PrivateImportDraft);
          return;
        }
      }
      setPrivateImportDraft(null);
    } catch {
      setPrivateImportDraft(null);
    }
  }, [privateDraftStorageKey, currentUser?.username]);

  const savePrivateImportDraft = (
    draftInput: Omit<PrivateImportDraft, 'id' | 'ownerUsername' | 'savedAt'>
  ): PrivateImportDraft => {
    const nextDraft: PrivateImportDraft = {
      ...draftInput,
      id: generateRecordId('draft'),
      ownerUsername: currentUser?.username || 'anonymous',
      savedAt: new Date().toISOString(),
    };
    setPrivateImportDraft(nextDraft);
    try {
      serverStorage.setItem(privateDraftStorageKey, JSON.stringify(nextDraft));
    } catch (e) {
      console.error('Failed to save private import draft:', e);
    }
    return nextDraft;
  };

  const clearPrivateImportDraft = () => {
    setPrivateImportDraft(null);
    try {
      serverStorage.removeItem(privateDraftStorageKey);
    } catch {
      // ignore
    }
  };

  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.AUDIT_LOGS);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const isSeedRequested =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('seed') === '1';

  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      const tabParam = searchParams.get('tab') as ActiveTab | null;
      const validTabs: ActiveTab[] = [
        'dashboard',
        'purchase_form',
        'packing_form',
        'air_way_bill',
        'payment_form',
        'exporter_payment_form',
        'exporter_payment_slip',
        'profit_loss',
        'total_balance',
        'daily_expense',
        'purchase_db',
        'packing_db',
        'payment_db',
        'search_reports',
        'audit_logs',
        'settings',
        'administration',
        'forget_password',
      ];
      if (tabParam && validTabs.includes(tabParam)) {
        return tabParam;
      }
      if (searchParams.get('reset_token')) {
        return 'forget_password';
      }
      if (searchParams.get('wechat_tx') || searchParams.get('wechat_tmp_token')) {
        return 'exporter_payment_form';
      }
    }
    return initialDeepLink?.isShipmentLink ? 'packing_db' : 'dashboard';
  });
  const [focusedShipmentInvoice, setFocusedShipmentInvoice] = useState<string | null>(() => {
    if (initialDeepLink?.isShipmentLink) {
      return initialDeepLink.invoiceNumber || initialDeepLink.shippingMark || null;
    }
    return null;
  });
  const [editingPackingId, setEditingPackingId] = useState<string | null>(null);
  const [editingPurchaseId, setEditingPurchaseId] = useState<string | null>(null);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);

  const [companyProfile, setCompanyProfile] = useState<CompanyProfile>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.PROFILE);
      if (!saved) {
        const branding = getInitialPublicBranding();
        if (branding) {
          return {
            ...initialCompanyProfile,
            ...branding,
            logoUrl:
              typeof branding.logoUrl === 'string' && branding.logoUrl.startsWith('data:image/')
                ? branding.logoUrl
                : initialCompanyProfile.logoUrl,
          };
        }
        return initialCompanyProfile;
      }
      const parsed = JSON.parse(saved);
      const merged: CompanyProfile = {
        ...initialCompanyProfile,
        ...parsed,
        email:
          parsed.email && parsed.email !== 'www.zsbaquatics.com'
            ? parsed.email
            : 'zsbaquatics@gmail.com',
        website: parsed.website || 'www.zsbaquatics.com',
        logoUrl:
          typeof parsed.logoUrl === 'string' && parsed.logoUrl.startsWith('data:image/')
            ? parsed.logoUrl
            : COMPANY_LOGO_URL,
        minInventoryThresholdKg:
          parsed.minInventoryThresholdKg !== undefined
            ? Number(parsed.minInventoryThresholdKg)
            : initialCompanyProfile.minInventoryThresholdKg,
        approachingThresholdPercent:
          parsed.approachingThresholdPercent !== undefined
            ? Number(parsed.approachingThresholdPercent)
            : initialCompanyProfile.approachingThresholdPercent,
        minTotalBalanceThreshold:
          parsed.minTotalBalanceThreshold !== undefined
            ? Number(parsed.minTotalBalanceThreshold)
            : initialCompanyProfile.minTotalBalanceThreshold,
        documentAlertWindowDays:
          parsed.documentAlertWindowDays !== undefined
            ? Number(parsed.documentAlertWindowDays)
            : initialCompanyProfile.documentAlertWindowDays,
      };
      if (parsed.partner === 'Md. Faisal Ahmed' || parsed.managingPartner === 'Md. Sohel Rana') {
        merged.managingPartner = 'Md. Mizanur Rahman';
        merged.partner = 'Md. Sohel Rana';
      }
      merged.partners = buildPartnerDirectory(merged, []);
      return merged;
    } catch {
      return initialCompanyProfile;
    }
  });

  useEffect(() => {
    setActiveCompanyPadProfile(companyProfile);
  }, [companyProfile]);

  const [dropdownOptions, setDropdownOptions] = useState<DropdownOptions>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.DROPDOWNS);
      if (!saved) return initialDropdownOptions;
      const parsed = JSON.parse(saved);
      if (
        !parsed.paymentDescriptions ||
        !parsed.paymentDescriptions.includes('CASH') ||
        parsed.paymentDescriptions.includes('ABDULLAH VAI')
      ) {
        parsed.paymentDescriptions = initialDropdownOptions.paymentDescriptions;
      }
      if (
        !parsed.paymentStatuses ||
        parsed.paymentStatuses.includes('NO REPORT') ||
        parsed.paymentStatuses.includes('REPORT') ||
        !parsed.paymentStatuses.includes('UNPAID')
      ) {
        parsed.paymentStatuses = initialDropdownOptions.paymentStatuses;
      }
      if (!Array.isArray(parsed.documentsHolders)) {
        parsed.documentsHolders = initialDropdownOptions.documentsHolders;
      }
      return { ...initialDropdownOptions, ...parsed };
    } catch {
      return initialDropdownOptions;
    }
  });

  const [purchases, setPurchases] = useState<PurchaseRecord[]>(() => {
    try {
      if (isSeedRequested) {
        serverStorage.setItem('zsb_db_wipe_all_v12', '1');
        serverStorage.setItem(STORAGE_KEYS.PURCHASES, JSON.stringify(samplePurchases));
        return samplePurchases;
      }
      const saved = serverStorage.getItem(STORAGE_KEYS.PURCHASES);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? deduplicateRecords(parsed, 'pur') : [];
    } catch {
      return [];
    }
  });

  const [packings, setPackings] = useState<PackingRecord[]>(() => {
    try {
      if (isSeedRequested) {
        const seededWithSerials = ensurePackingSerialNumbers(samplePackings);
        serverStorage.setItem('zsb_db_wipe_all_v12', '1');
        serverStorage.setItem(STORAGE_KEYS.PACKINGS, JSON.stringify(seededWithSerials));
        return seededWithSerials;
      }
      const saved = serverStorage.getItem(STORAGE_KEYS.PACKINGS);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed)
        ? ensurePackingSerialNumbers(deduplicateRecords(parsed, 'pkg'))
        : [];
    } catch {
      return [];
    }
  });

  const [packingDraft, setPackingDraft] = useState<PackingFormDraft>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.PACKING_DRAFT);
      if (!saved) return createInitialPackingDraft(0);
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.rows)) {
        return {
          ...createInitialPackingDraft(0),
          ...parsed,
        };
      }
      return createInitialPackingDraft(0);
    } catch {
      return createInitialPackingDraft(0);
    }
  });

  const resetPackingDraft = (nextPackingCount?: number) => {
    const count = nextPackingCount !== undefined ? nextPackingCount : packings.length;
    setPackingDraft(createInitialPackingDraft(count));
  };

  const [payments, setPayments] = useState<PaymentRecord[]>(() => {
    try {
      if (isSeedRequested) {
        serverStorage.setItem('zsb_db_wipe_all_v12', '1');
        serverStorage.setItem(STORAGE_KEYS.PAYMENTS, JSON.stringify(samplePayments));
        return samplePayments;
      }
      const saved = serverStorage.getItem(STORAGE_KEYS.PAYMENTS);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      const deduped = Array.isArray(parsed) ? deduplicateRecords(parsed, 'pay') : [];
      return deduped.map((pm: PaymentRecord) => {
        if (pm.paymentCategory === 'exporter') return pm;
        const rowDebit = Array.isArray(pm.items)
          ? pm.items.reduce((s, r) => s + (Number(r.debitAmount) || 0), 0)
          : 0;
        const rowCredit = Array.isArray(pm.items)
          ? pm.items.reduce((s, r) => s + (Number(r.creditAmount) || 0), 0)
          : 0;
        const nextTotal = Math.round((Number(pm.totalAmount) || rowDebit || 0) * 100) / 100;
        const nextPaid = Math.round((Number(pm.paidAmount) || rowCredit || 0) * 100) / 100;
        const nextBal =
          Number(pm.paidAmount) === 0 && (rowCredit !== 0 || rowDebit > 0)
            ? Math.round((nextTotal - nextPaid) * 100) / 100
            : Number(pm.balance) || Math.round((nextTotal - nextPaid) * 100) / 100;
        return {
          ...pm,
          totalAmount: nextTotal,
          paidAmount: nextPaid,
          balance: nextBal,
        };
      });
    } catch {
      return [];
    }
  });

  const [otherCosts, setOtherCosts] = useState<OtherCostRecord[]>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.OTHER_COSTS);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? deduplicateRecords(parsed, 'cost') : [];
    } catch {
      return [];
    }
  });

  const [supplierCredits, setSupplierCredits] = useState<SupplierCreditRecord[]>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.SUPPLIER_CREDITS);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? deduplicateRecords(parsed, 'cn') : [];
    } catch {
      return [];
    }
  });

  const [mortalities, setMortalities] = useState<MortalityRecord[]>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.MORTALITIES);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? deduplicateRecords(parsed, 'mort') : [];
    } catch {
      return [];
    }
  });

  const [partnerDeposits, setPartnerDeposits] = useState<PartnerDepositRecord[]>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.PARTNER_DEPOSITS);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? deduplicateRecords(parsed, 'pdep') : [];
    } catch {
      return [];
    }
  });

  const [partnerWithdrawals, setPartnerWithdrawals] = useState<PartnerWithdrawalRecord[]>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.PARTNER_WITHDRAWALS);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? deduplicateRecords(parsed, 'pwdr') : [];
    } catch {
      return [];
    }
  });

  const [profitDistributions, setProfitDistributions] = useState<ProfitDistributionRecord[]>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.PROFIT_DISTRIBUTIONS);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? deduplicateRecords(parsed, 'pdist') : [];
    } catch {
      return [];
    }
  });

  const [balanceIncomes, setBalanceIncomes] = useState<BalanceIncomeRecord[]>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.BALANCE_INCOMES);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? deduplicateRecords(parsed, 'binc') : [];
    } catch {
      return [];
    }
  });

  const [recurringExpenses, setRecurringExpenses] = useState<RecurringExpenseRecord[]>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.RECURRING_EXPENSES);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? deduplicateRecords(parsed, 'rexp') : [];
    } catch {
      return [];
    }
  });

  const [externalDebts, setExternalDebts] = useState<ExternalDebtRecord[]>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.EXTERNAL_DEBTS);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? deduplicateRecords(parsed, 'edebt') : [];
    } catch {
      return [];
    }
  });

  const [businessDocuments, setBusinessDocuments] = useState<BusinessDocumentRecord[]>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.BUSINESS_DOCUMENTS);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) ? deduplicateRecords(parsed, 'bdoc') : [];
    } catch {
      return [];
    }
  });

  const [partnerNotifications, setPartnerNotifications] = useState<PartnerNotificationLogRecord[]>(
    () => {
      try {
        const saved = serverStorage.getItem(STORAGE_KEYS.PARTNER_NOTIFICATIONS);
        if (!saved) return [];
        const parsed = JSON.parse(saved);
        return Array.isArray(parsed) ? parsed.slice(0, 100) : [];
      } catch {
        return [];
      }
    }
  );

  const [printModalData, setPrintModalData] = useState<PrintModalData>({
    isOpen: false,
    type: 'purchase',
    title: '',
    data: null,
  });

  const [dataCenterModal, setDataCenterModal] = useState<DataCenterModalConfig>({
    isOpen: false,
    initialTab: 'import',
    initialDataset: 'purchase',
  });

  const [superAdminPassword, setSuperAdminPassword] = useState<string>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.SUPER_ADMIN_PASSWORD);
      if (saved && saved.trim().length > 0) {
        return saved.trim();
      }
      return DEFAULT_SUPER_ADMIN_PASSWORD;
    } catch {
      return DEFAULT_SUPER_ADMIN_PASSWORD;
    }
  });

  const [supplierPortalCredentials, setSupplierPortalCredentials] = useState<
    SupplierPortalCredential[]
  >(() =>
    loadSupplierPortalCredentials(typeof window !== 'undefined' ? serverStorage : null)
  );

  useEffect(() => {
    if (!isAuthenticated) return;
    try {
      serverStorage.setItem(
        SUPPLIER_PORTAL_CREDENTIALS_STORAGE_KEY,
        JSON.stringify(supplierPortalCredentials)
      );
    } catch {
      // Ignore storage errors
    }
  }, [supplierPortalCredentials, isAuthenticated]);

  const [superAdminClearModal, setSuperAdminClearModal] = useState<SuperAdminClearModalConfig>({
    isOpen: false,
    initialScope: 'all',
  });

  const [pendingSingleDeleteState, setPendingSingleDeleteState] = useState<
    (PendingSingleDeleteRequest & { onConfirm: () => void }) | null
  >(null);

  const openSuperAdminClearModal = useCallback((scope: ClearRecordsScope = 'all') => {
    setSuperAdminClearModal({
      isOpen: true,
      initialScope: scope,
    });
  }, []);

  const closeSuperAdminClearModal = useCallback(() => {
    setSuperAdminClearModal((prev) => ({ ...prev, isOpen: false }));
  }, []);

  const requestSuperAdminSingleDelete = useCallback((
    request: PendingSingleDeleteRequest,
    onConfirm: () => void
  ) => {
    setPendingSingleDeleteState({
      ...request,
      onConfirm,
    });
  }, []);

  const cancelSingleDelete = useCallback(() => {
    setPendingSingleDeleteState(null);
  }, []);

  const confirmSingleDeleteWithSuperAdmin = (
    passwordInput: string
  ): { valid: boolean; error?: string } => {
    const verification = verifySuperAdminForSingleDelete(
      passwordInput,
      superAdminPassword
    );
    if (!verification.valid) {
      return { valid: false, error: verification.error };
    }
    if (pendingSingleDeleteState) {
      const action = pendingSingleDeleteState.onConfirm;
      setPendingSingleDeleteState(null);
      action();
    }
    return { valid: true };
  };

  const openDataCenterModal = useCallback((
    initialTab: 'import' | 'export' = 'import',
    initialDataset: 'purchase' | 'packing' | 'payment' | 'other_cost' | 'all' = 'purchase'
  ) => {
    setDataCenterModal({
      isOpen: true,
      initialTab,
      initialDataset,
    });
  }, []);

  const closeDataCenterModal = useCallback(() => {
    setDataCenterModal((prev) => ({ ...prev, isOpen: false }));
  }, []);

  const [snapshotModalOpen, setSnapshotModalOpen] = useState<boolean>(false);

  const openSnapshotModal = useCallback(() => {
    setSnapshotModalOpen(true);
  }, []);

  const closeSnapshotModal = useCallback(() => {
    setSnapshotModalOpen(false);
  }, []);

  const [snapshots, setSnapshots] = useState<DatabaseSnapshot[]>(() => {
    try {
      const saved = serverStorage.getItem(STORAGE_KEYS.SNAPSHOTS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed;
        }
      }
      return [];
    } catch {
      return [];
    }
  });

  // Server Database Persistence Sync Status state
  const [isLiveSyncEnabled, setIsLiveSyncEnabled] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined') {
        const saved = serverStorage.getItem(STORAGE_KEYS.LIVE_SYNC);
        if (saved !== null) {
          return saved === 'true';
        }
      }
      return true;
    } catch {
      return true;
    }
  });

  const isLiveSyncEnabledRef = useRef<boolean>(isLiveSyncEnabled);
  isLiveSyncEnabledRef.current = isLiveSyncEnabled;

  const initialBackupIsoRef = useRef<string | null>(null);
  if (initialBackupIsoRef.current === null) {
    let resolvedBackupIso = '';
    try {
      if (typeof window !== 'undefined') {
        const stored = serverStorage.getItem(STORAGE_KEYS.LAST_BACKUP_AT);
        if (stored && !isNaN(new Date(stored).getTime())) {
          resolvedBackupIso = stored;
        }
      }
    } catch {
      // ignore storage read error
    }
    initialBackupIsoRef.current = resolvedBackupIso || new Date().toISOString();
  }

  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const slowSyncWatchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isInitialMountRef = useRef<boolean>(true);
  const idbHydrationCompleteRef = useRef<boolean>(false);
  const isHydratingFromIdbRef = useRef<boolean>(false);
  const quotaToastShownRef = useRef<boolean>(false);
  const mutatedCollectionsRef = useRef<{
    purchases: boolean;
    packings: boolean;
    payments: boolean;
    otherCosts: boolean;
  }>({
    purchases: false,
    packings: false,
    payments: false,
    otherCosts: false,
  });
  const debouncedSaveTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const lastWrittenRefMap = useRef<Map<string, unknown>>(new Map());

  const writeJsonIfChanged = (key: string, value: unknown): boolean => {
    if (lastWrittenRefMap.current.get(key) === value) {
      return true;
    }
    try {
      serverStorage.setItem(key, JSON.stringify(value));
      lastWrittenRefMap.current.set(key, value);
      return true;
    } catch (err) {
      console.error(`Failed to persist ${key} to server storage:`, err);
      return false;
    }
  };

  const evaluateNavigatorSlowConnection = () => {
    try {
      if (typeof navigator === 'undefined') return false;
      if (navigator.onLine === false) return true;
      const conn = (navigator as Navigator & {
        connection?: { effectiveType?: string; downlink?: number };
      }).connection;
      if (!conn) return false;
      return (
        conn.effectiveType === 'slow-2g' ||
        conn.effectiveType === '2g' ||
        (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 0.7)
      );
    } catch {
      return false;
    }
  };

  useEffect(() => {
    updateSyncTelemetry({
      syncStatus: isLiveSyncEnabledRef.current ? 'synced' : 'paused',
      lastSyncedAt: initialBackupIsoRef.current!,
      lastBackupAt: initialBackupIsoRef.current!,
      lastSyncedEntity: 'All Ledgers',
      syncStartedAtMs: null,
      isSlowConnection: evaluateNavigatorSlowConnection(),
      isForcingSync: false,
      hasUnsyncedChanges: false,
    });
  }, []);

  // Service Worker Offline Background Sync Queue State
  const [offlineSyncQueue, setOfflineSyncQueue] = useState<OfflineSyncAction[]>([]);
  const [isFlushingOfflineQueue, setIsFlushingOfflineQueue] = useState<boolean>(false);
  const [lastBackgroundSyncAt, setLastBackgroundSyncAt] = useState<string | null>(null);
  const [backgroundSyncStatus, setBackgroundSyncStatus] = useState<BackgroundSyncStatus>({
    supported: typeof window !== 'undefined' && 'serviceWorker' in navigator,
    swActive: false,
    syncApiSupported: false,
    registrationScope: null,
  });

  const purchasesRef = useRef(purchases);
  purchasesRef.current = purchases;
  const packingsRef = useRef(packings);
  packingsRef.current = packings;
  const paymentsRef = useRef(payments);
  paymentsRef.current = payments;
  const otherCostsRef = useRef(otherCosts);
  otherCostsRef.current = otherCosts;
  const mortalitiesRef = useRef(mortalities);
  mortalitiesRef.current = mortalities;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const isFlushingOfflineQueueRef = useRef(false);

  const isClientOffline = () =>
    typeof navigator !== 'undefined' && navigator.onLine === false;

  const queueOfflineDataAction = (action: OfflineSyncAction) => {
    setOfflineSyncQueue((prev) => {
      if (prev.some((item) => item.id === action.id)) return prev;
      return [...prev, action];
    });
    void enqueueOfflineAction(action).then((updatedItems) => {
      setOfflineSyncQueue(updatedItems);
    });
  };

  const applyOfflineSyncBatchToLocalStorage = useCallback(
    async (items: OfflineSyncAction[], source: string = 'sw-sync'): Promise<number> => {
      if (!Array.isArray(items) || items.length === 0) return 0;
      if (isClientOffline()) return 0;
      if (isFlushingOfflineQueueRef.current) return 0;

      isFlushingOfflineQueueRef.current = true;
      setIsFlushingOfflineQueue(true);

      try {
        const result = applyQueuedActionsToCollections(
          {
            purchases: purchasesRef.current,
            packings: packingsRef.current,
            payments: paymentsRef.current,
            otherCosts: otherCostsRef.current,
            mortalities: mortalitiesRef.current,
          },
          items
        );

        if (result.appliedCount === 0) {
          return 0;
        }

        // Atomically push synced collections into serverStorage + React state
        const storage = typeof window !== 'undefined' ? serverStorage : null;
        if (result.countsByEntity.purchase > 0) {
          mutatedCollectionsRef.current.purchases = true;
          purchasesRef.current = result.collections.purchases;
          lastWrittenRefMap.current.set(STORAGE_KEYS.PURCHASES, result.collections.purchases);
          void persistCollectionDual({
            storageKey: STORAGE_KEYS.PURCHASES,
            storeName: DB_STORE_NAMES.PURCHASES,
            records: result.collections.purchases,
            storage,
            saveToIndexedDb: (store, recs) => indexedStorageDriver.saveCollection(store, recs),
          });
          setPurchases(result.collections.purchases);
        }

        if (result.countsByEntity.packing > 0) {
          mutatedCollectionsRef.current.packings = true;
          const normalizedPackings = ensurePackingSerialNumbers(result.collections.packings);
          packingsRef.current = normalizedPackings;
          lastWrittenRefMap.current.set(STORAGE_KEYS.PACKINGS, normalizedPackings);
          void persistCollectionDual({
            storageKey: STORAGE_KEYS.PACKINGS,
            storeName: DB_STORE_NAMES.PACKINGS,
            records: normalizedPackings,
            storage,
            saveToIndexedDb: (store, recs) => indexedStorageDriver.saveCollection(store, recs),
          });
          setPackings(normalizedPackings);
        }

        if (result.countsByEntity.payment > 0) {
          mutatedCollectionsRef.current.payments = true;
          paymentsRef.current = result.collections.payments;
          lastWrittenRefMap.current.set(STORAGE_KEYS.PAYMENTS, result.collections.payments);
          void persistCollectionDual({
            storageKey: STORAGE_KEYS.PAYMENTS,
            storeName: DB_STORE_NAMES.PAYMENTS,
            records: result.collections.payments,
            storage,
            saveToIndexedDb: (store, recs) => indexedStorageDriver.saveCollection(store, recs),
          });
          setPayments(result.collections.payments);
        }

        if (result.countsByEntity.other_cost > 0) {
          mutatedCollectionsRef.current.otherCosts = true;
          otherCostsRef.current = result.collections.otherCosts;
          lastWrittenRefMap.current.set(STORAGE_KEYS.OTHER_COSTS, result.collections.otherCosts);
          void persistCollectionDual({
            storageKey: STORAGE_KEYS.OTHER_COSTS,
            storeName: DB_STORE_NAMES.OTHER_COSTS,
            records: result.collections.otherCosts,
            storage,
            saveToIndexedDb: (store, recs) => indexedStorageDriver.saveCollection(store, recs),
          });
          setOtherCosts(result.collections.otherCosts);
        }

        if (result.countsByEntity.mortality > 0) {
          serverStorage.setItem(
            STORAGE_KEYS.MORTALITIES,
            JSON.stringify(result.collections.mortalities)
          );
          mortalitiesRef.current = result.collections.mortalities;
          setMortalities(result.collections.mortalities);
        }

        const remaining = await acknowledgeSyncedActions(result.appliedIds);
        setOfflineSyncQueue(remaining);

        const nowIso = new Date().toISOString();
        setLastBackgroundSyncAt(nowIso);
        serverStorage.setItem(STORAGE_KEYS.LAST_BACKUP_AT, nowIso);
        await flushPendingServerWrites(false);
        updateSyncTelemetry({
          syncStatus: 'synced',
          lastSyncedAt: nowIso,
          lastBackupAt: nowIso,
          lastSyncedEntity: `Background Sync (${result.appliedCount})`,
          hasUnsyncedChanges: false,
        });

        setAuditLogs((prev) => [
          createAuditLogEntry({
            action: 'UPDATE',
            module: 'Database',
            entityId: `BG-SYNC-${result.appliedCount}`,
            summary: `Service Worker Background Sync pushed ${result.appliedCount} offline data ${
              result.appliedCount === 1 ? 'action' : 'actions'
            } to local storage`,
            details: `Trigger: ${source} · Purchases: ${result.countsByEntity.purchase}, Packings: ${result.countsByEntity.packing}, Payments: ${result.countsByEntity.payment}, Costs: ${result.countsByEntity.other_cost}, Mortality: ${result.countsByEntity.mortality}`,
            actor: currentUserRef.current
              ? `${currentUserRef.current.displayName} (${currentUserRef.current.role})`
              : 'Service Worker Background Sync',
          }),
          ...prev,
        ]);

        publishToastMessage(
          `Background Sync pushed ${result.appliedCount} queued offline ${
            result.appliedCount === 1 ? 'action' : 'actions'
          } to local storage!`
        );

        return result.appliedCount;
      } finally {
        isFlushingOfflineQueueRef.current = false;
        setIsFlushingOfflineQueue(false);
      }
    },
    []
  );

  const flushOfflineSyncQueue = useCallback(
    async (source: string = 'manual-trigger'): Promise<number> => {
      if (isClientOffline()) return 0;
      const items = await requestBackgroundSyncFlush(source);
      if (items.length === 0) {
        setOfflineSyncQueue([]);
        return 0;
      }
      return applyOfflineSyncBatchToLocalStorage(items, source);
    },
    [applyOfflineSyncBatchToLocalStorage]
  );

  const discardOfflineSyncItem = useCallback(async (actionId: string) => {
    const remaining = await removeQueuedSyncAction(actionId);
    setOfflineSyncQueue(remaining);
    publishToastMessage('Removed queued offline action from Background Sync.');
  }, []);

  const clearOfflineSyncQueue = useCallback(async () => {
    await clearQueuedSyncActions();
    setOfflineSyncQueue([]);
    publishToastMessage('Cleared all pending offline actions from Background Sync queue.');
  }, []);

  // Register dedicated Background Sync Service Worker & hydrate queue on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;

    const initWorkerAndQueue = async () => {
      await registerBackgroundSyncServiceWorker();
      const status = await getBackgroundSyncStatus();
      if (active) {
        setBackgroundSyncStatus(status);
      }
      const pending = await getPendingSyncActions();
      if (!active) return;
      setOfflineSyncQueue(pending);

      if (pending.length > 0 && navigator.onLine !== false) {
        await applyOfflineSyncBatchToLocalStorage(pending, 'boot-reconnect');
      }
    };

    void initWorkerAndQueue();

    const unsubscribe = subscribeToBackgroundSyncEvents((event) => {
      if (!active) return;
      if (event.type === 'BG_SYNC_QUEUE_UPDATED') {
        setOfflineSyncQueue(event.items);
      } else if (event.type === 'BG_SYNC_FLUSH_BATCH') {
        if (navigator.onLine !== false && event.items.length > 0) {
          void applyOfflineSyncBatchToLocalStorage(
            event.items,
            event.source || 'sw-sync-event'
          );
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [applyOfflineSyncBatchToLocalStorage]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleNetworkChange = () => {
      updateSyncTelemetry({ isSlowConnection: evaluateNavigatorSlowConnection() });
      if (navigator.onLine !== false) {
        void flushOfflineSyncQueue('connectivity-restored');
      }
    };
    window.addEventListener('online', handleNetworkChange);
    window.addEventListener('offline', handleNetworkChange);
    const conn = (navigator as Navigator & {
      connection?: { addEventListener?: (t: string, cb: () => void) => void; removeEventListener?: (t: string, cb: () => void) => void };
    }).connection;
    conn?.addEventListener?.('change', handleNetworkChange);
    return () => {
      window.removeEventListener('online', handleNetworkChange);
      window.removeEventListener('offline', handleNetworkChange);
      conn?.removeEventListener?.('change', handleNetworkChange);
    };
  }, [flushOfflineSyncQueue]);

  const recordCompletedBackupTimestamp = (isoTimestamp: string) => {
    updateSyncTelemetry({
      lastSyncedAt: isoTimestamp,
      lastBackupAt: isoTimestamp,
    });
    try {
      serverStorage.setItem(STORAGE_KEYS.LAST_BACKUP_AT, isoTimestamp);
    } catch (e) {
      console.error(e);
    }
  };

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((msg: string) => {
    publishToastMessage(msg);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      if (getToastSnapshot() === msg) {
        publishToastMessage(null);
      }
    }, 3500);
  }, []);

  const persistCoreCollection = useCallback(
    async <T extends { id: string }>(
      collectionKey: 'purchases' | 'packings' | 'payments' | 'otherCosts',
      storageKey: string,
      storeName: DbStoreName,
      records: T[],
      options?: { markMutated?: boolean; notifyOnQuotaFallback?: boolean }
    ) => {
      if (options?.markMutated) {
        mutatedCollectionsRef.current[collectionKey] = true;
      }
      const storage = typeof window !== 'undefined' ? serverStorage : null;
      const res = await persistCollectionDual({
        storageKey,
        storeName,
        records,
        storage,
        saveToIndexedDb: (targetStore, recs) =>
          indexedStorageDriver.saveCollection(targetStore, recs),
      });
      if (res.savedToLocalStorage || res.savedToIndexedDb) {
        lastWrittenRefMap.current.set(storageKey, records);
      }
      return res;
    },
    []
  );

  const flushAllStoresNow = async (
    entityLabel: string = 'All Ledgers (Force Sync)',
    options?: { targetStatus?: SyncStatusState; silent?: boolean }
  ): Promise<boolean> => {
    // Cancel any queued debounced timers immediately so a forced sync supersedes slow queues
    debouncedSaveTimersRef.current.forEach((timer) => clearTimeout(timer));
    debouncedSaveTimersRef.current.clear();
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    if (slowSyncWatchTimerRef.current) {
      clearTimeout(slowSyncWatchTimerRef.current);
      slowSyncWatchTimerRef.current = null;
    }

    const startMs = Date.now();
    updateSyncTelemetry({
      isForcingSync: true,
      syncStatus: 'saving',
      syncStartedAtMs: startMs,
      lastSyncedEntity: entityLabel,
    });

    // Yield one animation frame so header spinners/labels paint immediately before synchronous serialization
    await yieldForDomFrame();

    try {
      const latestPurchases = purchasesRef.current;
      const latestPackings = packingsRef.current;
      const latestPayments = paymentsRef.current;
      const latestOtherCosts = otherCostsRef.current;

      const coreSavePromises: Promise<unknown>[] = [
        persistCoreCollection(
          'purchases',
          STORAGE_KEYS.PURCHASES,
          DB_STORE_NAMES.PURCHASES,
          latestPurchases,
          { notifyOnQuotaFallback: false }
        ),
        persistCoreCollection(
          'packings',
          STORAGE_KEYS.PACKINGS,
          DB_STORE_NAMES.PACKINGS,
          latestPackings,
          { notifyOnQuotaFallback: false }
        ),
        persistCoreCollection(
          'payments',
          STORAGE_KEYS.PAYMENTS,
          DB_STORE_NAMES.PAYMENTS,
          latestPayments,
          { notifyOnQuotaFallback: false }
        ),
        persistCoreCollection(
          'otherCosts',
          STORAGE_KEYS.OTHER_COSTS,
          DB_STORE_NAMES.OTHER_COSTS,
          latestOtherCosts,
          { notifyOnQuotaFallback: false }
        ),
      ];

      writeJsonIfChanged(STORAGE_KEYS.PROFILE, companyProfile);
      writeJsonIfChanged(STORAGE_KEYS.DROPDOWNS, dropdownOptions);
      writeJsonIfChanged(STORAGE_KEYS.PACKING_DRAFT, packingDraft);
      writeJsonIfChanged(STORAGE_KEYS.PARTNER_DEPOSITS, partnerDeposits);
      writeJsonIfChanged(STORAGE_KEYS.PARTNER_WITHDRAWALS, partnerWithdrawals);
      writeJsonIfChanged(STORAGE_KEYS.PROFIT_DISTRIBUTIONS, profitDistributions);
      writeJsonIfChanged(STORAGE_KEYS.BALANCE_INCOMES, balanceIncomes);
      writeJsonIfChanged(STORAGE_KEYS.RECURRING_EXPENSES, recurringExpenses);
      writeJsonIfChanged(STORAGE_KEYS.EXTERNAL_DEBTS, externalDebts);
      writeJsonIfChanged(STORAGE_KEYS.SUPPLIER_CREDITS, supplierCredits);
      writeJsonIfChanged(STORAGE_KEYS.MORTALITIES, mortalities);
      writeJsonIfChanged(STORAGE_KEYS.BUSINESS_DOCUMENTS, businessDocuments);
      writeJsonIfChanged(STORAGE_KEYS.SNAPSHOTS, snapshots);

      await Promise.race([
        Promise.all(coreSavePromises),
        new Promise<void>((resolve) => {
          setTimeout(resolve, 3500);
        }),
      ]);

      const completedAt = new Date().toISOString();
      try {
        serverStorage.setItem(STORAGE_KEYS.LAST_BACKUP_AT, completedAt);
      } catch (e) {
        console.error(e);
      }
      await flushPendingServerWrites(false);

      const finalStatus =
        options?.targetStatus !== undefined
          ? options.targetStatus
          : isLiveSyncEnabledRef.current
          ? 'synced'
          : 'paused';

      updateSyncTelemetry({
        hasUnsyncedChanges: false,
        syncStartedAtMs: null,
        isSlowConnection: evaluateNavigatorSlowConnection(),
        lastSyncedAt: completedAt,
        lastBackupAt: completedAt,
        syncStatus: finalStatus,
        isForcingSync: false,
      });

      if (!options?.silent) {
        const recordTotal =
          purchases.length + packings.length + payments.length + otherCosts.length;
        showToast(
          `Force Sync complete: ${recordTotal} ledger records saved to server at ${formatSyncTimestamp(
            completedAt
          )}.`
        );
      }
      return true;
    } catch (e) {
      console.error(e);
      updateSyncTelemetry({
        syncStatus: 'error',
        syncStartedAtMs: null,
        isForcingSync: false,
      });
      if (!options?.silent) {
        showToast('Force Sync encountered a server storage write error.');
      }
      return false;
    }
  };

  const flushAllStoresNowRef = useRef(flushAllStoresNow);
  flushAllStoresNowRef.current = flushAllStoresNow;

  const triggerManualSync = useCallback(
    (entityLabel: string = 'All Ledgers', targetStatus?: SyncStatusState) => {
      void flushAllStoresNowRef.current(entityLabel, {
        targetStatus,
        silent: entityLabel.includes('Live Sync Restored'),
      });
    },
    []
  );

  const forceSyncNow = useCallback((entityLabel: string = 'All Ledgers (Force Sync)') => {
    return flushAllStoresNowRef.current(entityLabel, { silent: false });
  }, []);

  const toggleLiveSync = useCallback(
    (forcedValue?: boolean) => {
      const nextValue =
        forcedValue !== undefined ? forcedValue : !isLiveSyncEnabledRef.current;
      isLiveSyncEnabledRef.current = nextValue;
      setIsLiveSyncEnabled(nextValue);
      try {
        serverStorage.setItem(STORAGE_KEYS.LIVE_SYNC, String(nextValue));
      } catch (e) {
        console.error(e);
      }
      if (nextValue) {
        // When turning Live Sync on, immediately flush all state to storage and show Synced
        void flushAllStoresNowRef.current('All Ledgers (Live Sync Restored)', {
          targetStatus: 'synced',
          silent: true,
        });
        updateSyncTelemetry({ hasUnsyncedChanges: false });
        showToast('Live Sync enabled: Auto-saving database changes in the background.');
      } else {
        if (syncTimerRef.current) {
          clearTimeout(syncTimerRef.current);
        }
        if (slowSyncWatchTimerRef.current) {
          clearTimeout(slowSyncWatchTimerRef.current);
        }
        updateSyncTelemetry({
          syncStartedAtMs: null,
          syncStatus: 'paused',
        });
        showToast(
          'Live Sync paused: Background auto-saving disabled. Use "Force Sync" (Ctrl+S) to back up now.'
        );
      }
    },
    [showToast]
  );

  const persistWithSyncIndicator = (
    entityLabel: string,
    writeFn: () => void | Promise<unknown>
  ) => {
    try {
      if (!isLiveSyncEnabledRef.current) {
        if (!isInitialMountRef.current) {
          updateSyncTelemetry({
            hasUnsyncedChanges: true,
            syncStatus: 'paused',
            lastSyncedEntity: entityLabel,
          });
        }
        return;
      }

      if (isInitialMountRef.current) {
        return;
      }

      updateSyncTelemetry((prev) => ({
        hasUnsyncedChanges: false,
        syncStatus: 'saving',
        syncStartedAtMs: prev.syncStartedAtMs ?? Date.now(),
        lastSyncedEntity: entityLabel,
      }));

      if (!slowSyncWatchTimerRef.current) {
        slowSyncWatchTimerRef.current = setTimeout(() => {
          slowSyncWatchTimerRef.current = null;
          updateSyncTelemetry({ isSlowConnection: true });
        }, SLOW_SYNC_THRESHOLD_MS);
      }

      const existingTimer = debouncedSaveTimersRef.current.get(entityLabel);
      if (existingTimer) {
        clearTimeout(existingTimer);
      }

      const timer = setTimeout(async () => {
        debouncedSaveTimersRef.current.delete(entityLabel);
        try {
          await writeFn();
          await flushPendingServerWrites(false);
          triggerDebouncedAutoSaveIndicator(entityLabel);
          if (syncTimerRef.current) {
            clearTimeout(syncTimerRef.current);
          }
          syncTimerRef.current = setTimeout(() => {
            if (debouncedSaveTimersRef.current.size > 0) return;
            if (slowSyncWatchTimerRef.current) {
              clearTimeout(slowSyncWatchTimerRef.current);
              slowSyncWatchTimerRef.current = null;
            }
            const completedAt = new Date().toISOString();
            updateSyncTelemetry({
              syncStartedAtMs: null,
              isSlowConnection: evaluateNavigatorSlowConnection(),
              syncStatus: 'synced',
            });
            recordCompletedBackupTimestamp(completedAt);
          }, 50);
        } catch (e) {
          console.error(e);
          if (slowSyncWatchTimerRef.current) {
            clearTimeout(slowSyncWatchTimerRef.current);
            slowSyncWatchTimerRef.current = null;
          }
          updateSyncTelemetry({
            syncStartedAtMs: null,
            isAutoSaving: false,
            syncStatus: 'error',
          });
        }
      }, 80);

      debouncedSaveTimersRef.current.set(entityLabel, timer);
    } catch (e) {
      console.error(e);
      updateSyncTelemetry({
        syncStartedAtMs: null,
        syncStatus: 'error',
      });
    }
  };

  // Sync to serverStorage
  useEffect(() => {
    persistWithSyncIndicator('Company Profile', () => {
      serverStorage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(companyProfile));
    });
  }, [companyProfile]);

  useEffect(() => {
    persistWithSyncIndicator('Master Lists', () => {
      serverStorage.setItem(STORAGE_KEYS.DROPDOWNS, JSON.stringify(dropdownOptions));
    });
  }, [dropdownOptions]);

  useEffect(() => {
    if (isInitialMountRef.current || isHydratingFromIdbRef.current) return;
    if (lastWrittenRefMap.current.get(STORAGE_KEYS.PURCHASES) === purchases) return;
    mutatedCollectionsRef.current.purchases = true;
    persistWithSyncIndicator('Purchase DB', async () => {
      await persistCoreCollection(
        'purchases',
        STORAGE_KEYS.PURCHASES,
        DB_STORE_NAMES.PURCHASES,
        purchases,
        { markMutated: true }
      );
    });
  }, [purchases]);

  useEffect(() => {
    if (isInitialMountRef.current || isHydratingFromIdbRef.current) return;
    if (lastWrittenRefMap.current.get(STORAGE_KEYS.PACKINGS) === packings) return;
    mutatedCollectionsRef.current.packings = true;
    persistWithSyncIndicator('Packing DB', async () => {
      await persistCoreCollection(
        'packings',
        STORAGE_KEYS.PACKINGS,
        DB_STORE_NAMES.PACKINGS,
        packings,
        { markMutated: true }
      );
    });
  }, [packings]);

  useEffect(() => {
    persistWithSyncIndicator('Packing Draft', () => {
      serverStorage.setItem(STORAGE_KEYS.PACKING_DRAFT, JSON.stringify(packingDraft));
    });
  }, [packingDraft]);

  useEffect(() => {
    if (isInitialMountRef.current || isHydratingFromIdbRef.current) return;
    if (lastWrittenRefMap.current.get(STORAGE_KEYS.PAYMENTS) === payments) return;
    mutatedCollectionsRef.current.payments = true;
    persistWithSyncIndicator('Payment DB', async () => {
      await persistCoreCollection(
        'payments',
        STORAGE_KEYS.PAYMENTS,
        DB_STORE_NAMES.PAYMENTS,
        payments,
        { markMutated: true }
      );
    });
  }, [payments]);

  useEffect(() => {
    if (isInitialMountRef.current || isHydratingFromIdbRef.current) return;
    if (lastWrittenRefMap.current.get(STORAGE_KEYS.OTHER_COSTS) === otherCosts) return;
    mutatedCollectionsRef.current.otherCosts = true;
    persistWithSyncIndicator('Costing DB', async () => {
      await persistCoreCollection(
        'otherCosts',
        STORAGE_KEYS.OTHER_COSTS,
        DB_STORE_NAMES.OTHER_COSTS,
        otherCosts,
        { markMutated: true }
      );
    });
  }, [otherCosts]);

  useEffect(() => {
    persistWithSyncIndicator('Supplier Credits', () => {
      serverStorage.setItem(
        STORAGE_KEYS.SUPPLIER_CREDITS,
        JSON.stringify(supplierCredits)
      );
    });
  }, [supplierCredits]);

  useEffect(() => {
    persistWithSyncIndicator('Mortality Log', () => {
      serverStorage.setItem(STORAGE_KEYS.MORTALITIES, JSON.stringify(mortalities));
    });
  }, [mortalities]);

  useEffect(() => {
    persistWithSyncIndicator('Partner Deposit Shares', () => {
      serverStorage.setItem(STORAGE_KEYS.PARTNER_DEPOSITS, JSON.stringify(partnerDeposits));
    });
  }, [partnerDeposits]);

  useEffect(() => {
    persistWithSyncIndicator('Partner Withdrawals', () => {
      serverStorage.setItem(STORAGE_KEYS.PARTNER_WITHDRAWALS, JSON.stringify(partnerWithdrawals));
    });
  }, [partnerWithdrawals]);

  useEffect(() => {
    persistWithSyncIndicator('Profit Distributions', () => {
      serverStorage.setItem(STORAGE_KEYS.PROFIT_DISTRIBUTIONS, JSON.stringify(profitDistributions));
    });
  }, [profitDistributions]);

  useEffect(() => {
    persistWithSyncIndicator('Balance Income Ledger', () => {
      serverStorage.setItem(STORAGE_KEYS.BALANCE_INCOMES, JSON.stringify(balanceIncomes));
    });
  }, [balanceIncomes]);

  useEffect(() => {
    persistWithSyncIndicator('Recurring Expenses', () => {
      serverStorage.setItem(STORAGE_KEYS.RECURRING_EXPENSES, JSON.stringify(recurringExpenses));
    });
  }, [recurringExpenses]);

  useEffect(() => {
    persistWithSyncIndicator('External Debts', () => {
      serverStorage.setItem(STORAGE_KEYS.EXTERNAL_DEBTS, JSON.stringify(externalDebts));
    });
  }, [externalDebts]);

  useEffect(() => {
    persistWithSyncIndicator('Business Documents', () => {
      serverStorage.setItem(STORAGE_KEYS.BUSINESS_DOCUMENTS, JSON.stringify(businessDocuments));
    });
  }, [businessDocuments]);

  // Automated Monthly Recurring Expense Deduction Engine (idempotent per ruleId + YYYY-MM)
  useEffect(() => {
    if (recurringExpenses.length === 0) return;
    const todayStr = new Date().toISOString().slice(0, 10);
    const dueCycles = getDueRecurringExpenseCycles(recurringExpenses, otherCosts, todayStr);
    if (dueCycles.length === 0) return;

    const nowIso = new Date().toISOString();
    const generatedCosts: OtherCostRecord[] = [];
    const latestMonthByRule = new Map<string, string>();

    for (const cycle of dueCycles) {
      const existsInBatch = generatedCosts.some(
        (c) =>
          c.recurringExpenseId === cycle.rule.id &&
          c.recurringYearMonth === cycle.yearMonth
      );
      if (existsInBatch) continue;

      generatedCosts.push({
        ...buildRecurringCostDeductionRecord(cycle.rule, cycle.yearMonth),
        id: generateRecordId('cost'),
        createdAt: nowIso,
      });

      const prevLatest = latestMonthByRule.get(cycle.rule.id);
      if (!prevLatest || cycle.yearMonth > prevLatest) {
        latestMonthByRule.set(cycle.rule.id, cycle.yearMonth);
      }
    }

    if (generatedCosts.length === 0) return;

    setOtherCosts((prev) => [...generatedCosts.reverse(), ...prev]);
    setRecurringExpenses((prev) =>
      prev.map((rule) => {
        const processedYm = latestMonthByRule.get(rule.id);
        if (!processedYm) return rule;
        if (rule.lastProcessedYearMonth && rule.lastProcessedYearMonth >= processedYm) {
          return rule;
        }
        return { ...rule, lastProcessedYearMonth: processedYm };
      })
    );
    const totalAutoAmount = generatedCosts.reduce((sum, c) => sum + c.amount, 0);
    addAuditLog({
      action: 'CREATE',
      module: 'RecurringExpense',
      entityId: generatedCosts[0]?.id,
      summary: `Auto-deducted ${generatedCosts.length} scheduled monthly recurring expense(s) from Total Balance`,
      details: `Total Deducted: ${companyProfile.currency} ${totalAutoAmount.toLocaleString()}`,
    });
  }, [recurringExpenses, otherCosts]);

  useEffect(() => {
    if (isInitialMountRef.current) return undefined;
    const timer = setTimeout(() => {
      try {
        serverStorage.setItem(
          STORAGE_KEYS.PARTNER_NOTIFICATIONS,
          JSON.stringify(partnerNotifications.slice(0, 100))
        );
      } catch (e) {
        console.error(e);
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [partnerNotifications]);

  useEffect(() => {
    persistWithSyncIndicator('Security Config', () => {
      serverStorage.setItem(STORAGE_KEYS.SUPER_ADMIN_PASSWORD, superAdminPassword);
    });
  }, [superAdminPassword]);

  useEffect(() => {
    persistWithSyncIndicator('Snapshot Archive', () => {
      serverStorage.setItem(STORAGE_KEYS.SNAPSHOTS, JSON.stringify(snapshots));
    });
  }, [snapshots]);

  useEffect(() => {
    if (isInitialMountRef.current) return undefined;
    const timer = setTimeout(() => {
      try {
        serverStorage.setItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify(auditLogs));
      } catch (e) {
        console.error(e);
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [auditLogs]);

  useEffect(() => {
    isInitialMountRef.current = false;
    if (currentUserRef.current) {
      try {
        const existingBackup = serverStorage.getItem(STORAGE_KEYS.LAST_BACKUP_AT);
        if (!existingBackup || isNaN(new Date(existingBackup).getTime())) {
          serverStorage.setItem(STORAGE_KEYS.LAST_BACKUP_AT, initialBackupIsoRef.current!);
        }
      } catch {
        // ignore storage error
      }
    }

    const handleBeforeUnloadFlush = () => {
      if (!currentUserRef.current) return;
      if (debouncedSaveTimersRef.current.size === 0) return;
      const storage = typeof window !== 'undefined' ? serverStorage : null;
      if (mutatedCollectionsRef.current.purchases) {
        persistCollectionLocalSync(STORAGE_KEYS.PURCHASES, purchasesRef.current, storage);
      }
      if (mutatedCollectionsRef.current.packings) {
        persistCollectionLocalSync(STORAGE_KEYS.PACKINGS, packingsRef.current, storage);
      }
      if (mutatedCollectionsRef.current.payments) {
        persistCollectionLocalSync(STORAGE_KEYS.PAYMENTS, paymentsRef.current, storage);
      }
      if (mutatedCollectionsRef.current.otherCosts) {
        persistCollectionLocalSync(STORAGE_KEYS.OTHER_COSTS, otherCostsRef.current, storage);
      }
      void flushPendingServerWrites(true);
    };

    window.addEventListener('beforeunload', handleBeforeUnloadFlush);
    window.addEventListener('pagehide', handleBeforeUnloadFlush);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnloadFlush);
      window.removeEventListener('pagehide', handleBeforeUnloadFlush);
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
      }
      if (slowSyncWatchTimerRef.current) {
        clearTimeout(slowSyncWatchTimerRef.current);
      }
      debouncedSaveTimersRef.current.forEach((t) => clearTimeout(t));
    };
  }, []);

  // One-time cleanup of obsolete storage versions on server store
  useEffect(() => {
    if (!currentUserRef.current) {
      idbHydrationCompleteRef.current = true;
      return;
    }
    let cancelled = false;

    const runStartupCleanupAndHydration = async () => {
      const storage = typeof window !== 'undefined' ? serverStorage : null;
      try {
        const legacyKeys = [
          'zsb_purchases_v1',
          'zsb_purchases_v2',
          'zsb_purchases_v3',
          'zsb_purchases_v4',
          'zsb_purchases_v5',
          'zsb_purchases_v6',
          'zsb_packings_v1',
          'zsb_packings_v2',
          'zsb_packings_v3',
          'zsb_packings_v4',
          'zsb_packings_v5',
          'zsb_packings_v6',
          'zsb_packing_draft_v1',
          'zsb_packing_draft_v2',
          'zsb_packing_draft_v3',
          'zsb_packing_draft_v4',
          'zsb_packing_draft_v5',
          'zsb_packing_draft_v6',
          'zsb_payments_v1',
          'zsb_payments_v2',
          'zsb_payments_v3',
          'zsb_payments_v4',
          'zsb_payments_v5',
          'zsb_payments_v6',
          'zsb_other_costs_v1',
          'zsb_other_costs_v2',
          'zsb_other_costs_v3',
          'zsb_other_costs_v4',
          'zsb_other_costs_v5',
          'zsb_other_costs_v6',
          'zsb_supplier_credits_v1',
          'zsb_supplier_credits_v2',
          'zsb_supplier_credits_v3',
          'zsb_supplier_credits_v4',
          'zsb_mortalities_v1',
          'zsb_mortalities_v2',
          'zsb_mortalities_v3',
          'zsb_mortalities_v4',
          'zsb_database_snapshots_v1',
          'zsb_audit_logs_v1',
          'zsb_awb_row_overrides_v1',
          'zsb_exporter_slip_custom_rows_v1',
          'zsb_exporter_slip_custom_rows_v2',
          'zsb_exporter_slip_custom_rows_v3',
        ];
        legacyKeys.forEach((k) => {
          storage?.removeItem(k);
        });
        ensureWipeMigrationFlag(storage);

        const [idbPurchases, idbPackings, idbPayments, idbOtherCosts] = await Promise.all([
          indexedStorageDriver.loadCollection<PurchaseRecord>(DB_STORE_NAMES.PURCHASES),
          indexedStorageDriver.loadCollection<PackingRecord>(DB_STORE_NAMES.PACKINGS),
          indexedStorageDriver.loadCollection<PaymentRecord>(DB_STORE_NAMES.PAYMENTS),
          indexedStorageDriver.loadCollection<OtherCostRecord>(DB_STORE_NAMES.OTHER_COSTS),
        ]);

        if (cancelled) return;

        isHydratingFromIdbRef.current = true;
        try {
          const resolvedPurchases = resolveHydratedCollection({
            localRecords: purchasesRef.current,
            idbRecords: idbPurchases,
            hasOverflowMarker: hasCollectionOverflowMarker(storage, STORAGE_KEYS.PURCHASES),
            hasUserMutated: mutatedCollectionsRef.current.purchases,
            deduplicate: (recs) => deduplicateRecords(recs, 'pur'),
          });
          if (resolvedPurchases.shouldHydrate) {
            purchasesRef.current = resolvedPurchases.records;
            lastWrittenRefMap.current.set(STORAGE_KEYS.PURCHASES, resolvedPurchases.records);
            setPurchases(resolvedPurchases.records);
          } else if (
            purchasesRef.current.length > 0 &&
            (!idbPurchases || idbPurchases.length === 0)
          ) {
            void indexedStorageDriver.saveCollection(
              DB_STORE_NAMES.PURCHASES,
              purchasesRef.current
            );
          }

          const resolvedPackings = resolveHydratedCollection({
            localRecords: packingsRef.current,
            idbRecords: idbPackings,
            hasOverflowMarker: hasCollectionOverflowMarker(storage, STORAGE_KEYS.PACKINGS),
            hasUserMutated: mutatedCollectionsRef.current.packings,
            deduplicate: (recs) => ensurePackingSerialNumbers(deduplicateRecords(recs, 'pkg')),
          });
          if (resolvedPackings.shouldHydrate) {
            packingsRef.current = resolvedPackings.records;
            lastWrittenRefMap.current.set(STORAGE_KEYS.PACKINGS, resolvedPackings.records);
            setPackings(resolvedPackings.records);
          } else if (
            packingsRef.current.length > 0 &&
            (!idbPackings || idbPackings.length === 0)
          ) {
            void indexedStorageDriver.saveCollection(
              DB_STORE_NAMES.PACKINGS,
              packingsRef.current
            );
          }

          const resolvedPayments = resolveHydratedCollection({
            localRecords: paymentsRef.current,
            idbRecords: idbPayments,
            hasOverflowMarker: hasCollectionOverflowMarker(storage, STORAGE_KEYS.PAYMENTS),
            hasUserMutated: mutatedCollectionsRef.current.payments,
            deduplicate: (recs) => deduplicateRecords(recs, 'pay'),
          });
          if (resolvedPayments.shouldHydrate) {
            paymentsRef.current = resolvedPayments.records;
            lastWrittenRefMap.current.set(STORAGE_KEYS.PAYMENTS, resolvedPayments.records);
            setPayments(resolvedPayments.records);
          } else if (
            paymentsRef.current.length > 0 &&
            (!idbPayments || idbPayments.length === 0)
          ) {
            void indexedStorageDriver.saveCollection(
              DB_STORE_NAMES.PAYMENTS,
              paymentsRef.current
            );
          }

          const resolvedOtherCosts = resolveHydratedCollection({
            localRecords: otherCostsRef.current,
            idbRecords: idbOtherCosts,
            hasOverflowMarker: hasCollectionOverflowMarker(storage, STORAGE_KEYS.OTHER_COSTS),
            hasUserMutated: mutatedCollectionsRef.current.otherCosts,
            deduplicate: (recs) => deduplicateRecords(recs, 'cost'),
          });
          if (resolvedOtherCosts.shouldHydrate) {
            otherCostsRef.current = resolvedOtherCosts.records;
            lastWrittenRefMap.current.set(STORAGE_KEYS.OTHER_COSTS, resolvedOtherCosts.records);
            setOtherCosts(resolvedOtherCosts.records);
          } else if (
            otherCostsRef.current.length > 0 &&
            (!idbOtherCosts || idbOtherCosts.length === 0)
          ) {
            void indexedStorageDriver.saveCollection(
              DB_STORE_NAMES.OTHER_COSTS,
              otherCostsRef.current
            );
          }
        } finally {
          setTimeout(() => {
            isHydratingFromIdbRef.current = false;
          }, 0);
        }
      } catch {
        // ignore startup hydration error
      } finally {
        idbHydrationCompleteRef.current = true;
      }
    };

    void runStartupCleanupAndHydration();
    return () => {
      cancelled = true;
    };
  }, []);

  const addAuditLog = (input: CreateAuditLogInput): AuditLogRecord => {
    const entry = createAuditLogEntry({
      ...input,
      actor:
        input.actor ||
        (currentUser
          ? `${currentUser.displayName} (${currentUser.role})`
          : 'Md. Sohel Rana (Partner & Administrator)'),
    });
    setAuditLogs((prev) => [entry, ...prev].slice(0, 500));
    return entry;
  };

  const clearAuditLogs = () => {
    requestSuperAdminSingleDelete(
      {
        recordType: 'audit_log',
        recordId: 'AUDIT-TRAIL',
        recordTitle: 'System Audit Logs',
        recordSubtitle: `${auditLogs.length} audit entry record(s)`,
      },
      () => {
        setAuditLogs([]);
        try {
          serverStorage.setItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify([]));
        } catch (e) {
          console.error(e);
        }
        showToast('Super Admin verified: System audit trail cleared.');
      }
    );
  };

  // =========================================================================
  // GLOBAL UNDO / REDO HISTORY MANAGER (Recover accidentally deleted rows)
  // =========================================================================
  const [undoHistoryState, setUndoHistoryState] = useState<UndoRedoStackState>(() =>
    createEmptyUndoRedoState()
  );
  const undoHistoryRef = useRef<UndoRedoStackState>(undoHistoryState);
  undoHistoryRef.current = undoHistoryState;

  const latestLedgerSnapshotRef = useRef<LedgerUndoSnapshot>({
    purchases,
    packings,
    payments,
    otherCosts,
    supplierCredits,
    mortalities,
    partnerDeposits,
    partnerWithdrawals,
    profitDistributions,
    balanceIncomes,
    recurringExpenses,
    externalDebts,
    businessDocuments,
  });
  latestLedgerSnapshotRef.current = {
    purchases,
    packings,
    payments,
    otherCosts,
    supplierCredits,
    mortalities,
    partnerDeposits,
    partnerWithdrawals,
    profitDistributions,
    balanceIncomes,
    recurringExpenses,
    externalDebts,
    businessDocuments,
  };

  const captureLedgerUndoCheckpoint = useCallback((label: string) => {
    const entry = createLedgerUndoEntry(label, latestLedgerSnapshotRef.current);
    const nextState = pushUndoEntry(undoHistoryRef.current, entry);
    undoHistoryRef.current = nextState;
    setUndoHistoryState(nextState);
  }, []);

  const registerUndoableAction = useCallback(
    (input: { label: string; undo: () => void; redo: () => void }) => {
      const entry = createCustomUndoEntry(input);
      const nextState = pushUndoEntry(undoHistoryRef.current, entry);
      undoHistoryRef.current = nextState;
      setUndoHistoryState(nextState);
    },
    []
  );

  const applyLedgerUndoSnapshot = useCallback(
    (snapshot: LedgerUndoSnapshot) => {
      latestLedgerSnapshotRef.current = { ...snapshot };
      mutatedCollectionsRef.current = {
        purchases: true,
        packings: true,
        payments: true,
        otherCosts: true,
      };
      purchasesRef.current = snapshot.purchases;
      packingsRef.current = snapshot.packings;
      paymentsRef.current = snapshot.payments;
      otherCostsRef.current = snapshot.otherCosts;
      lastWrittenRefMap.current.set(STORAGE_KEYS.PURCHASES, snapshot.purchases);
      lastWrittenRefMap.current.set(STORAGE_KEYS.PACKINGS, snapshot.packings);
      lastWrittenRefMap.current.set(STORAGE_KEYS.PAYMENTS, snapshot.payments);
      lastWrittenRefMap.current.set(STORAGE_KEYS.OTHER_COSTS, snapshot.otherCosts);

      setPurchases(snapshot.purchases);
      setPackings(snapshot.packings);
      setPayments(snapshot.payments);
      setOtherCosts(snapshot.otherCosts);
      setSupplierCredits(snapshot.supplierCredits);
      setMortalities(snapshot.mortalities);
      setPartnerDeposits(snapshot.partnerDeposits);
      setPartnerWithdrawals(snapshot.partnerWithdrawals);
      setProfitDistributions(snapshot.profitDistributions);
      setBalanceIncomes(snapshot.balanceIncomes);
      setRecurringExpenses(snapshot.recurringExpenses);
      setExternalDebts(snapshot.externalDebts);
      setBusinessDocuments(snapshot.businessDocuments);

      void persistCoreCollection(
        'purchases',
        STORAGE_KEYS.PURCHASES,
        DB_STORE_NAMES.PURCHASES,
        snapshot.purchases,
        { markMutated: true }
      );
      void persistCoreCollection(
        'packings',
        STORAGE_KEYS.PACKINGS,
        DB_STORE_NAMES.PACKINGS,
        snapshot.packings,
        { markMutated: true }
      );
      void persistCoreCollection(
        'payments',
        STORAGE_KEYS.PAYMENTS,
        DB_STORE_NAMES.PAYMENTS,
        snapshot.payments,
        { markMutated: true }
      );
      void persistCoreCollection(
        'otherCosts',
        STORAGE_KEYS.OTHER_COSTS,
        DB_STORE_NAMES.OTHER_COSTS,
        snapshot.otherCosts,
        { markMutated: true }
      );
      try {
        serverStorage.setItem(STORAGE_KEYS.SUPPLIER_CREDITS, JSON.stringify(snapshot.supplierCredits));
        serverStorage.setItem(STORAGE_KEYS.MORTALITIES, JSON.stringify(snapshot.mortalities));
        serverStorage.setItem(STORAGE_KEYS.PARTNER_DEPOSITS, JSON.stringify(snapshot.partnerDeposits));
        serverStorage.setItem(STORAGE_KEYS.PARTNER_WITHDRAWALS, JSON.stringify(snapshot.partnerWithdrawals));
        serverStorage.setItem(STORAGE_KEYS.PROFIT_DISTRIBUTIONS, JSON.stringify(snapshot.profitDistributions));
        serverStorage.setItem(STORAGE_KEYS.BALANCE_INCOMES, JSON.stringify(snapshot.balanceIncomes));
        serverStorage.setItem(STORAGE_KEYS.RECURRING_EXPENSES, JSON.stringify(snapshot.recurringExpenses));
        serverStorage.setItem(STORAGE_KEYS.EXTERNAL_DEBTS, JSON.stringify(snapshot.externalDebts));
        serverStorage.setItem(STORAGE_KEYS.BUSINESS_DOCUMENTS, JSON.stringify(snapshot.businessDocuments));
      } catch (e) {
        console.error('Undo/Redo persistence error:', e);
      }
      emitPaymentSyncTrigger({
        category: 'supplier',
        action: 'update',
        invoiceNumber: 'UNDO-REDO-SYNC',
      });
      void flushPendingServerWrites(false);
    },
    [persistCoreCollection]
  );

  const undoLastAction = useCallback((): boolean => {
    const { nextState, entry } = popUndoEntry(
      undoHistoryRef.current,
      latestLedgerSnapshotRef.current
    );
    if (!entry) {
      showToast('Nothing to undo.');
      return false;
    }

    undoHistoryRef.current = nextState;
    setUndoHistoryState(nextState);

    if (entry.kind === 'ledger') {
      applyLedgerUndoSnapshot(entry.before);
    } else {
      entry.undo();
    }

    addAuditLog({
      action: 'UPDATE',
      module: 'Database',
      entityId: entry.id,
      summary: `Undo executed: ${entry.label}`,
    });
    showToast(`Undone: ${entry.label}`);
    return true;
  }, [applyLedgerUndoSnapshot, showToast]);

  const redoLastAction = useCallback((): boolean => {
    const { nextState, entry } = popRedoEntry(
      undoHistoryRef.current,
      latestLedgerSnapshotRef.current
    );
    if (!entry) {
      showToast('Nothing to redo.');
      return false;
    }

    undoHistoryRef.current = nextState;
    setUndoHistoryState(nextState);

    if (entry.kind === 'ledger' && entry.after) {
      applyLedgerUndoSnapshot(entry.after);
    } else if (entry.kind === 'custom') {
      entry.redo();
    }

    addAuditLog({
      action: 'UPDATE',
      module: 'Database',
      entityId: entry.id,
      summary: `Redo executed: ${entry.label}`,
    });
    showToast(`Redone: ${entry.label}`);
    return true;
  }, [applyLedgerUndoSnapshot, showToast]);

  const undoRedoSummary = useMemo(
    () => getUndoRedoSummary(undoHistoryState),
    [undoHistoryState]
  );

  const login = async (
    usernameOrEmail: string,
    password: string
  ): Promise<AuthVerificationResult> => {
    const verification = await loginWithServer(usernameOrEmail, password);
    if (!verification.valid || !verification.user) {
      return verification;
    }
    const entry = createAuditLogEntry({
      action: 'AUTH',
      module: 'Authentication',
      entityId: 'AUTH-LOGIN',
      summary: `Administrator "${verification.user.displayName}" (${verification.user.role}) signed in to ZSB Aquatics Trade Ledger`,
      details: `Email: ${verification.user.email} · Verified Server Session`,
      actor: `${verification.user.displayName} (${verification.user.role})`,
    });
    try {
      const existingRaw = serverStorage.getItem(STORAGE_KEYS.AUDIT_LOGS);
      const existing = existingRaw ? JSON.parse(existingRaw) : [];
      const nextLogs = [entry, ...(Array.isArray(existing) ? existing : [])].slice(0, 500);
      serverStorage.setItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify(nextLogs));
    } catch {
      // ignore audit log write error
    }
    setCurrentUser(verification.user);
    showToast(`Welcome back, ${verification.user.displayName}!`);
    return verification;
  };

  const signup = async (
    input: StaffSignupPayload
  ): Promise<AuthVerificationResult> => {
    const result = await signupWithServer(input);
    if (!result.valid || !result.user) {
      return result;
    }
    setCurrentUser(result.user);
    showToast(`Account created! Welcome, ${result.user.displayName}.`);
    return result;
  };

  const logout = () => {
    if (currentUser) {
      const entry = createAuditLogEntry({
        action: 'AUTH',
        module: 'Authentication',
        entityId: 'AUTH-LOGOUT',
        summary: `Administrator "${currentUser.displayName}" signed out of the session`,
        details: `Account: ${currentUser.email}`,
        actor: `${currentUser.displayName} (${currentUser.role})`,
      });
      try {
        const nextLogs = [entry, ...auditLogs].slice(0, 500);
        serverStorage.setItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify(nextLogs));
      } catch {
        // ignore
      }
    }
    setPendingPrintAllTarget(null);
    setPrintAllSequence(createIdlePrintAllState());
    setPrintModalData((prev) => ({ ...prev, isOpen: false }));
    setCurrentUser(null);
    void logoutFromServer();
    showToast('Signed out of ZSB Aquatics Control Center.');
  };

  const updateCompanyProfile = (profile: Partial<CompanyProfile>) => {
    setCompanyProfile((prev) => {
      const merged = { ...prev, ...profile };
      merged.partners = buildPartnerDirectory(merged, []);
      return merged;
    });
    addAuditLog({
      action: 'UPDATE',
      module: 'Settings',
      entityId: 'CFG-PROFILE',
      summary: 'Updated company profile and system configuration settings',
      details: `Company: ${profile.companyName || companyProfile.companyName}`,
    });
    showToast('Company profile updated successfully.');
  };

  const addCompanyPartner = (
    name: string,
    email?: string
  ): { valid: boolean; error?: string; cleanName?: string } => {
    const existing = buildPartnerDirectory(companyProfile, []);
    const check = validateAddPartnerName(name, existing);
    if (!check.valid || !check.cleanName) {
      return check;
    }
    const emailCheck = validatePartnerEmailAddress(email || '');
    if (!emailCheck.valid) {
      return { valid: false, error: emailCheck.error };
    }
    const nextList = addPartnerToCompanyList(companyProfile, check.cleanName);
    setCompanyProfile((prev) => ({
      ...prev,
      partners: addPartnerToCompanyList(prev, check.cleanName!),
      partnerEmails: emailCheck.cleanEmail
        ? setPartnerEmailInMap(prev.partnerEmails, check.cleanName!, emailCheck.cleanEmail)
        : prev.partnerEmails,
    }));
    addAuditLog({
      action: 'CREATE',
      module: 'Settings',
      entityId: 'CFG-PARTNER',
      summary: `Added company partner "${check.cleanName}" (${nextList.length} registered partners)`,
      details: emailCheck.cleanEmail
        ? `Partners: ${nextList.join(', ')} · Alert Email: ${emailCheck.cleanEmail}`
        : `Partners: ${nextList.join(', ')}`,
    });
    showToast(`Added partner "${check.cleanName}" to company partners.`);
    return check;
  };

  const setPartnerEmail = (
    partnerName: string,
    email: string
  ): { valid: boolean; error?: string } => {
    const cleanName = (partnerName || '').trim();
    if (!cleanName) {
      return { valid: false, error: 'Partner name is required.' };
    }
    const check = validatePartnerEmailAddress(email);
    if (!check.valid) {
      return { valid: false, error: check.error };
    }
    setCompanyProfile((prev) => ({
      ...prev,
      partnerEmails: setPartnerEmailInMap(prev.partnerEmails, cleanName, check.cleanEmail),
    }));
    addAuditLog({
      action: 'UPDATE',
      module: 'PartnerNotification',
      entityId: 'PARTNER-EMAIL',
      summary: check.cleanEmail
        ? `Updated notification email for "${cleanName}" to ${check.cleanEmail}`
        : `Cleared custom notification email for "${cleanName}"`,
    });
    showToast(
      check.cleanEmail
        ? `Saved alert email for ${cleanName}: ${check.cleanEmail}`
        : `Cleared custom email for ${cleanName}.`
    );
    return { valid: true };
  };

  const setPartnerAlertsEnabled = (enabled: boolean) => {
    setCompanyProfile((prev) => ({
      ...prev,
      partnerAlertsEnabled: enabled,
    }));
    addAuditLog({
      action: 'UPDATE',
      module: 'PartnerNotification',
      entityId: 'AUTO-ALERTS',
      summary: enabled
        ? 'Enabled automated Resend partner email alerts for Withdrawals & Profit Distributions'
        : 'Paused automated Resend partner email alerts',
    });
    showToast(
      enabled
        ? 'Automated partner email alerts enabled.'
        : 'Automated partner email alerts paused.'
    );
  };

  const clearPartnerNotifications = () => {
    setPartnerNotifications([]);
    showToast('Partner email notification history cleared.');
  };

  const removeCompanyPartner = (name: string, options?: { purgeEntries?: boolean }) => {
    const cleanTarget = (name || '').trim();
    if (!cleanTarget) return;
    const targetKey = cleanTarget.toLowerCase();
    setCompanyProfile((prev) => ({
      ...prev,
      partners: removePartnerFromCompanyList(prev, cleanTarget),
    }));
    if (options?.purgeEntries) {
      setPartnerDeposits((prev) =>
        prev.filter((d) => (d.partnerName || '').trim().toLowerCase() !== targetKey)
      );
      setPartnerWithdrawals((prev) =>
        prev.filter((w) => (w.partnerName || '').trim().toLowerCase() !== targetKey)
      );
    }
    addAuditLog({
      action: 'DELETE',
      module: 'Settings',
      entityId: 'CFG-PARTNER',
      summary: options?.purgeEntries
        ? `Deleted partner "${cleanTarget}" and removed associated deposit/withdrawal entries`
        : `Deleted partner "${cleanTarget}" from company list`,
    });
    showToast(`Deleted partner "${cleanTarget}" successfully.`);
  };

  const addDropdownItem = (category: keyof DropdownOptions, item: string) => {
    const trimmed = item.trim();
    if (!trimmed) return;
    setDropdownOptions((prev) => {
      const current = Array.isArray(prev[category]) ? prev[category] : [];
      if (current.includes(trimmed)) return prev;
      return {
        ...prev,
        [category]: [...current, trimmed],
      };
    });
    const label = category === 'documentsHolders' ? 'Documents Holder' : category;
    showToast(`Added "${trimmed}" to ${label}.`);
  };

  const editDropdownItem = (category: keyof DropdownOptions, oldItem: string, newItem: string) => {
    const trimmed = newItem.trim();
    if (!trimmed) return;
    setDropdownOptions((prev) => ({
      ...prev,
      [category]: (Array.isArray(prev[category]) ? prev[category] : []).map((it) =>
        it === oldItem ? trimmed : it
      ),
    }));
    showToast(`Updated "${oldItem}" to "${trimmed}".`);
  };

  const deleteDropdownItem = (category: keyof DropdownOptions, item: string) => {
    requestSuperAdminSingleDelete(
      {
        recordType: 'dropdown_item',
        recordId: `${String(category)}:${item}`,
        recordTitle: `${item} (${String(category)})`,
        recordSubtitle: `Master list option in ${String(category)}`,
      },
      () => {
        setDropdownOptions((prev) => ({
          ...prev,
          [category]: (Array.isArray(prev[category]) ? prev[category] : []).filter(
            (it) => it !== item
          ),
        }));
        addAuditLog({
          action: 'DELETE',
          module: 'Settings',
          entityId: `${String(category)}:${item}`,
          summary: `Super Admin verified & deleted master option "${item}" from ${String(category)}`,
        });
        showToast(`Super Admin verified: Removed "${item}" from ${category}.`);
      }
    );
  };

  const resetDropdowns = () => {
    setDropdownOptions(initialDropdownOptions);
    showToast('Dropdown options reset to system defaults.');
  };

  // Purchases CRUD
  const addPurchase = (record: Omit<PurchaseRecord, 'id' | 'createdAt'>) => {
    const id = generateRecordId('pur');
    const newRecord: PurchaseRecord = {
      ...record,
      id,
      createdAt: new Date().toISOString(),
    };

    if (isClientOffline()) {
      queueOfflineDataAction(
        createOfflineSyncAction({
          entity: 'purchase',
          operation: 'create',
          recordId: id,
          label: newRecord.invoiceNumber,
          summary: `${newRecord.description || 'Supplier'} · ${companyProfile.currency} ${newRecord.totalAmount.toLocaleString()}`,
          payload: newRecord,
        })
      );
      showToast(
        `Offline: Purchase ${newRecord.invoiceNumber} queued in Service Worker Background Sync — will push to local storage when online.`
      );
      return id;
    }

    setPurchases((prev) => [newRecord, ...prev]);
    emitPaymentSyncTrigger({
      category: 'supplier',
      action: 'confirm',
      invoiceNumber: newRecord.invoiceNumber,
      partyName: newRecord.description,
      debitAmount: newRecord.totalAmount,
      creditAmount: newRecord.paidAmount,
      runningBalance: newRecord.balance,
    });
    addAuditLog({
      action: 'CREATE',
      module: 'Purchase',
      entityId: newRecord.invoiceNumber,
      summary: `Created purchase challan ${newRecord.invoiceNumber} for supplier ${newRecord.description}`,
      details: `Subtotal: ${companyProfile.currency} ${newRecord.totalAmount.toLocaleString()} · Paid: ${companyProfile.currency} ${newRecord.paidAmount.toLocaleString()}`,
    });
    showToast(`Purchase invoice ${newRecord.invoiceNumber} saved to database!`);
    return id;
  };

  const updatePurchase = (id: string, record: Partial<PurchaseRecord>) => {
    const target = purchases.find((p) => p.id === id);

    if (isClientOffline()) {
      const label = record.invoiceNumber || target?.invoiceNumber || id;
      queueOfflineDataAction(
        createOfflineSyncAction({
          entity: 'purchase',
          operation: 'update',
          recordId: id,
          label,
          summary: `Update ${record.description || target?.description || 'Purchase'} · ${companyProfile.currency} ${(record.totalAmount ?? target?.totalAmount ?? 0).toLocaleString()}`,
          payload: record,
        })
      );
      showToast(
        `Offline: Update to ${label} queued in Service Worker Background Sync.`
      );
      return;
    }

    captureLedgerUndoCheckpoint(
      `Update Purchase ${record.invoiceNumber || target?.invoiceNumber || id}`
    );
    setPurchases((prev) => prev.map((p) => (p.id === id ? { ...p, ...record } : p)));
    emitPaymentSyncTrigger({
      category: 'supplier',
      action: 'update',
      invoiceNumber: record.invoiceNumber || target?.invoiceNumber || id,
      partyName: record.description || target?.description,
      debitAmount: record.totalAmount ?? target?.totalAmount,
      creditAmount: record.paidAmount ?? target?.paidAmount,
      runningBalance: record.balance ?? target?.balance,
    });
    addAuditLog({
      action: 'UPDATE',
      module: 'Purchase',
      entityId: record.invoiceNumber || target?.invoiceNumber || id,
      summary: `Modified purchase challan ${record.invoiceNumber || target?.invoiceNumber || id}`,
      details: `Supplier: ${record.description || target?.description || '-'} · Subtotal: ${companyProfile.currency} ${(record.totalAmount ?? target?.totalAmount ?? 0).toLocaleString()}`,
    });
    showToast(`Purchase invoice updated.`);
  };

  const deletePurchase = (id: string) => {
    const target = purchases.find((p) => p.id === id);
    requestSuperAdminSingleDelete(
      {
        recordType: 'purchase',
        recordId: id,
        recordTitle: target
          ? `${target.invoiceNumber} — ${target.description}`
          : id,
        recordSubtitle: target
          ? `Date: ${target.date} · Total: ${companyProfile.currency} ${(target.totalAmount ?? 0).toLocaleString()}`
          : undefined,
      },
      () => {
        captureLedgerUndoCheckpoint(
          `Delete Purchase ${target?.invoiceNumber || id}`
        );
        setPurchases((prev) => prev.filter((p) => p.id !== id));
        if (editingPurchaseId === id) {
          setEditingPurchaseId(null);
        }
        emitPaymentSyncTrigger({
          category: 'supplier',
          action: 'delete',
          invoiceNumber: target?.invoiceNumber || id,
          partyName: target?.description,
        });
        addAuditLog({
          action: 'DELETE',
          module: 'Purchase',
          entityId: target?.invoiceNumber || id,
          summary: `Super Admin verified & deleted purchase challan ${target?.invoiceNumber || id} (${target?.description || 'Unknown Supplier'})`,
          details: `Deleted Amount: ${companyProfile.currency} ${(target?.totalAmount ?? 0).toLocaleString()}`,
        });
        showToast(`Deleted Purchase ${target?.invoiceNumber || ''}. Click Undo to restore.`);
      }
    );
  };

  const batchDeletePurchases = (ids: string[]): number => {
    if (!ids || ids.length === 0) return 0;
    const { remaining, deleted, deletedCount } = filterRecordsAfterBatchDelete(purchases, ids);
    if (deletedCount === 0) return 0;

    captureLedgerUndoCheckpoint(`Delete ${deletedCount} Purchase row(s)`);
    setPurchases(remaining);
    if (editingPurchaseId && ids.includes(editingPurchaseId)) {
      setEditingPurchaseId(null);
    }
    emitPaymentSyncTrigger({
      category: 'supplier',
      action: 'delete',
      invoiceNumber: deleted.map((d) => d.invoiceNumber).slice(0, 3).join(', '),
      partyName: deleted[0]?.description,
    });
    addAuditLog({
      action: 'DELETE',
      module: 'Purchase',
      entityId: `BATCH-PUR-DEL-${deletedCount}`,
      summary: `Batch deleted ${deletedCount} purchase challan record(s)`,
      details: `Invoices: ${deleted.map((d) => d.invoiceNumber).slice(0, 6).join(', ')}`,
    });
    showToast(`Deleted ${deletedCount} selected purchase record(s) from database.`);
    return deletedCount;
  };

  const batchUpdatePurchasesStatus = (ids: string[], status: ExporterStatus): number => {
    if (!ids || ids.length === 0 || !status) return 0;
    const targetSet = new Set(ids);
    const cleanStatus = status.trim().toUpperCase();
    let updatedCount = 0;

    setPurchases((prev) =>
      prev.map((p) => {
        if (!targetSet.has(p.id)) return p;
        updatedCount++;
        return {
          ...p,
          ...buildBatchStatusUpdateForPurchase(p, cleanStatus),
        };
      })
    );

    if (updatedCount > 0) {
      emitPaymentSyncTrigger({
        category: 'supplier',
        action: 'update',
        invoiceNumber: `BATCH-${updatedCount}`,
      });
      addAuditLog({
        action: 'UPDATE',
        module: 'Purchase',
        entityId: `BATCH-PUR-STATUS-${updatedCount}`,
        summary: `Batch updated status to ${cleanStatus} for ${updatedCount} purchase record(s)`,
      });
      showToast(`Updated status to ${cleanStatus} for ${updatedCount} selected purchase record(s).`);
    }
    return updatedCount;
  };

  const bulkImportPurchases = (
    records: Omit<PurchaseRecord, 'id' | 'createdAt'>[],
    mode: 'append' | 'replace' = 'append'
  ): number => {
    if (!records || records.length === 0) return 0;
    const now = new Date().toISOString();
    const currentPurchases = purchasesRef.current;
    const mergedIncoming = mergePurchaseRecordsBySupplierAndDate(
      records,
      mode === 'replace' ? 0 : currentPurchases.length
    );

    const persistImportedPurchases = (nextPurchases: PurchaseRecord[]) => {
      mutatedCollectionsRef.current.purchases = true;
      purchasesRef.current = nextPurchases;
      lastWrittenRefMap.current.set(STORAGE_KEYS.PURCHASES, nextPurchases);
      setPurchases(nextPurchases);
      // Persist immediately (localStorage synchronously + IndexedDB asynchronously),
      // bypassing debounce delays and saving even if Live Sync is paused.
      void persistCoreCollection(
        'purchases',
        STORAGE_KEYS.PURCHASES,
        DB_STORE_NAMES.PURCHASES,
        nextPurchases,
        { markMutated: true, notifyOnQuotaFallback: true }
      ).then((res) => {
        if (res.savedToLocalStorage || res.savedToIndexedDb) {
          const completedAt = new Date().toISOString();
          updateSyncTelemetry({
            hasUnsyncedChanges: false,
            lastSyncedEntity: 'Purchase DB (Excel Import)',
            syncStatus: isLiveSyncEnabledRef.current ? 'synced' : 'paused',
          });
          recordCompletedBackupTimestamp(completedAt);
        }
      });
    };

    if (mode === 'replace') {
      const hydrated: PurchaseRecord[] = mergedIncoming.map((rec, idx) => ({
        ...rec,
        invoiceNumber: rec.invoiceNumber || generateInvoiceNumber('INV', idx),
        id: generateRecordId('pur'),
        createdAt: now,
      }));
      persistImportedPurchases(hydrated);
      addAuditLog({
        action: 'IMPORT',
        module: 'Purchase',
        entityId: `BULK-PUR-${hydrated.length}`,
        summary: `Bulk imported ${hydrated.length} merged purchase challan record(s) (replace mode)`,
      });
      return hydrated.length;
    }

    const upsertResult = upsertPurchasesInPlace(
      currentPurchases,
      mergedIncoming,
      generateRecordId,
      now
    );
    persistImportedPurchases(upsertResult.records);

    addAuditLog({
      action: 'IMPORT',
      module: 'Purchase',
      entityId: `BULK-PUR-${mergedIncoming.length}`,
      summary: `Imported Purchases: ${upsertResult.insertedCount} added, ${upsertResult.updatedCount} updated in place, ${upsertResult.unchangedCount} identical unchanged`,
    });
    return upsertResult.insertedCount + upsertResult.updatedCount;
  };

  // Packings CRUD
  const addPacking = (record: Omit<PackingRecord, 'id' | 'createdAt'>) => {
    const id = generateRecordId('pkg');
    const resolvedSerialNumber = isValidPackingSerialNumber(record.serialNumber)
      ? record.serialNumber
      : getNextPackingSerialNumber(packingsRef.current || packings);
    const newRecord: PackingRecord = {
      ...record,
      id,
      serialNumber: resolvedSerialNumber,
      createdAt: new Date().toISOString(),
    };

    if (isClientOffline()) {
      queueOfflineDataAction(
        createOfflineSyncAction({
          entity: 'packing',
          operation: 'create',
          recordId: id,
          label: newRecord.invoiceNumber,
          summary: `${newRecord.shippingMark || 'Buyer'} · ${newRecord.totalWeight} KG · RMB ${newRecord.totalAmount.toLocaleString()}`,
          payload: newRecord,
        })
      );
      showToast(
        `Offline: Packing list ${newRecord.invoiceNumber} queued in Service Worker Background Sync — will push to local storage when online.`
      );
      return id;
    }

    setPackings((prev) => {
      const nextSerial = isValidPackingSerialNumber(record.serialNumber)
        ? record.serialNumber
        : getNextPackingSerialNumber(prev);
      return [{ ...newRecord, serialNumber: nextSerial }, ...prev];
    });
    addAuditLog({
      action: 'CREATE',
      module: 'Packing',
      entityId: newRecord.invoiceNumber,
      summary: `Created export packing list ${newRecord.invoiceNumber} (${newRecord.shippingMark} · ${newRecord.totalWeight} KG)`,
      details: `Total Boxes: ${newRecord.totalBox} · Value: RMB ${newRecord.totalAmount.toLocaleString()}`,
    });
    showToast(`Packing list ${newRecord.invoiceNumber} saved to database!`);
    return id;
  };

  const updatePacking = (id: string, record: Partial<PackingRecord>, silent: boolean = false) => {
    const target = packings.find((p) => p.id === id);

    if (isClientOffline()) {
      const label = record.invoiceNumber || target?.invoiceNumber || id;
      queueOfflineDataAction(
        createOfflineSyncAction({
          entity: 'packing',
          operation: 'update',
          recordId: id,
          label,
          summary: `Update ${record.shippingMark || target?.shippingMark || 'Packing'} · RMB ${(record.totalAmount ?? target?.totalAmount ?? 0).toLocaleString()}`,
          payload: record,
        })
      );
      if (!silent) {
        showToast(`Offline: Update to ${label} queued in Service Worker Background Sync.`);
      }
      return;
    }

    captureLedgerUndoCheckpoint(
      `Update Packing ${record.invoiceNumber || target?.invoiceNumber || id}`
    );
    setPackings((prev) =>
      prev.map((p) =>
        p.id === id
          ? {
              ...p,
              ...record,
              serialNumber: isValidPackingSerialNumber(record.serialNumber)
                ? record.serialNumber
                : p.serialNumber,
            }
          : p
      )
    );
    if (!silent) {
      addAuditLog({
        action: 'UPDATE',
        module: 'Packing',
        entityId: record.invoiceNumber || target?.invoiceNumber || id,
        summary: `Updated export packing list ${record.invoiceNumber || target?.invoiceNumber || id}`,
        details: `Mark: ${record.shippingMark || target?.shippingMark || '-'} · Value: RMB ${(record.totalAmount ?? target?.totalAmount ?? 0).toLocaleString()}`,
      });
      showToast(`Packing list updated.`);
    }
  };

  const deletePacking = (id: string) => {
    const target = packings.find((p) => p.id === id);
    requestSuperAdminSingleDelete(
      {
        recordType: 'packing',
        recordId: id,
        recordTitle: target
          ? `${target.invoiceNumber} (${target.shippingMark})`
          : id,
        recordSubtitle: target
          ? `Shipment Date: ${target.packingDate} · ${target.totalBox} Box · ${target.totalWeight} KG · RMB ${(target.totalAmount ?? 0).toLocaleString()}`
          : undefined,
      },
      () => {
        captureLedgerUndoCheckpoint(
          `Delete Packing ${target?.invoiceNumber || id}`
        );
        setPackings((prev) => prev.filter((p) => p.id !== id));
        if (editingPackingId === id) {
          setEditingPackingId(null);
        }
        addAuditLog({
          action: 'DELETE',
          module: 'Packing',
          entityId: target?.invoiceNumber || id,
          summary: `Super Admin verified & deleted export packing list ${target?.invoiceNumber || id} (${target?.shippingMark || 'Unknown Mark'})`,
          details: `Weight: ${target?.totalWeight ?? 0} KG · Value: RMB ${(target?.totalAmount ?? 0).toLocaleString()}`,
        });
        showToast(`Deleted Packing ${target?.invoiceNumber || ''}. Click Undo to restore.`);
      }
    );
  };

  const batchDeletePackings = (ids: string[]): number => {
    if (!ids || ids.length === 0) return 0;
    const { remaining, deleted, deletedCount } = filterRecordsAfterBatchDelete(packings, ids);
    if (deletedCount === 0) return 0;

    captureLedgerUndoCheckpoint(`Delete ${deletedCount} Packing row(s)`);
    setPackings(remaining);
    if (editingPackingId && ids.includes(editingPackingId)) {
      setEditingPackingId(null);
    }
    addAuditLog({
      action: 'DELETE',
      module: 'Packing',
      entityId: `BATCH-PKG-DEL-${deletedCount}`,
      summary: `Batch deleted ${deletedCount} export packing list record(s)`,
      details: `Manifests: ${deleted.map((d) => d.invoiceNumber).slice(0, 6).join(', ')}`,
    });
    showToast(`Deleted ${deletedCount} selected packing list record(s) from database.`);
    return deletedCount;
  };

  const batchUpdatePackingsStatus = (ids: string[], status: ExporterStatus): number => {
    if (!ids || ids.length === 0 || !status) return 0;
    const targetSet = new Set(ids);
    const cleanStatus = status.trim().toUpperCase();
    let updatedCount = 0;

    setPackings((prev) =>
      prev.map((pkg) => {
        if (!targetSet.has(pkg.id)) return pkg;
        updatedCount++;
        return {
          ...pkg,
          ...buildBatchStatusUpdateForPacking(pkg, cleanStatus),
        };
      })
    );

    if (updatedCount > 0) {
      addAuditLog({
        action: 'UPDATE',
        module: 'Packing',
        entityId: `BATCH-PKG-STATUS-${updatedCount}`,
        summary: `Batch updated status to ${cleanStatus} for ${updatedCount} packing list record(s)`,
      });
      showToast(`Updated status to ${cleanStatus} for ${updatedCount} selected packing record(s).`);
    }
    return updatedCount;
  };

  const bulkImportPackings = (
    records: Omit<PackingRecord, 'id' | 'createdAt'>[],
    mode: 'append' | 'replace' = 'append'
  ): number => {
    if (!records || records.length === 0) return 0;
    const now = new Date().toISOString();
    const currentPackings = packingsRef.current;
    const mergedIncoming = mergePackingRecordsByShipmentGroup(
      records,
      mode === 'replace' ? 0 : currentPackings.length
    );

    const persistImportedPackings = (nextPackings: PackingRecord[]) => {
      mutatedCollectionsRef.current.packings = true;
      packingsRef.current = nextPackings;
      lastWrittenRefMap.current.set(STORAGE_KEYS.PACKINGS, nextPackings);
      setPackings(nextPackings);
      void persistCoreCollection(
        'packings',
        STORAGE_KEYS.PACKINGS,
        DB_STORE_NAMES.PACKINGS,
        nextPackings,
        { markMutated: true, notifyOnQuotaFallback: true }
      ).then((res) => {
        if (res.savedToLocalStorage || res.savedToIndexedDb) {
          const completedAt = new Date().toISOString();
          updateSyncTelemetry({
            hasUnsyncedChanges: false,
            lastSyncedEntity: 'Packing DB (Excel Import)',
            syncStatus: isLiveSyncEnabledRef.current ? 'synced' : 'paused',
          });
          recordCompletedBackupTimestamp(completedAt);
        }
      });
    };

    if (mode === 'replace') {
      const hydrated: PackingRecord[] = ensurePackingSerialNumbers(
        mergedIncoming.map((rec) => ({
          ...rec,
          id: generateRecordId('pkg'),
          createdAt: now,
        }))
      );
      persistImportedPackings(hydrated);
      addAuditLog({
        action: 'IMPORT',
        module: 'Packing',
        entityId: `BULK-PKG-${hydrated.length}`,
        summary: `Bulk imported ${hydrated.length} merged packing list manifest(s) (replace mode)`,
      });
      return hydrated.length;
    }

    const upsertResult = upsertPackingsInPlace(
      currentPackings,
      mergedIncoming,
      generateRecordId,
      now
    );
    persistImportedPackings(ensurePackingSerialNumbers(upsertResult.records));

    addAuditLog({
      action: 'IMPORT',
      module: 'Packing',
      entityId: `BULK-PKG-${mergedIncoming.length}`,
      summary: `Imported Packings: ${upsertResult.insertedCount} added, ${upsertResult.updatedCount} updated in place, ${upsertResult.unchangedCount} identical unchanged`,
    });
    return upsertResult.insertedCount + upsertResult.updatedCount;
  };

  // Payments CRUD
  const addPayment = (record: Omit<PaymentRecord, 'id' | 'createdAt'>) => {
    const id = generateRecordId('pay');
    const rowDebit = Array.isArray(record.items)
      ? record.items.reduce((s, r) => s + (Number(r.debitAmount) || 0), 0)
      : 0;
    const rowCredit = Array.isArray(record.items)
      ? record.items.reduce((s, r) => s + (Number(r.creditAmount) || 0), 0)
      : 0;
    const isSupplier = record.paymentCategory !== 'exporter';
    const normalizedTotal = isSupplier
      ? Math.round((Number(record.totalAmount) || rowDebit || 0) * 100) / 100
      : record.totalAmount;
    const normalizedPaid = isSupplier
      ? Math.round((Number(record.paidAmount) || rowCredit || 0) * 100) / 100
      : record.paidAmount;
    const normalizedBalance =
      isSupplier && Number(record.paidAmount) === 0 && (rowCredit !== 0 || rowDebit > 0)
        ? Math.round((normalizedTotal - normalizedPaid) * 100) / 100
        : record.balance;

    const newRecord: PaymentRecord = {
      ...record,
      totalAmount: normalizedTotal,
      paidAmount: normalizedPaid,
      balance: normalizedBalance,
      id,
      createdAt: new Date().toISOString(),
    };

    if (isClientOffline()) {
      queueOfflineDataAction(
        createOfflineSyncAction({
          entity: 'payment',
          operation: 'create',
          recordId: id,
          label: newRecord.invoiceNumber,
          summary: `${newRecord.description || 'Voucher'} · Paid ${companyProfile.currency} ${newRecord.paidAmount.toLocaleString()}`,
          payload: newRecord,
        })
      );
      showToast(
        `Offline: Payment voucher ${newRecord.invoiceNumber} queued in Service Worker Background Sync.`
      );
      return id;
    }

    setPayments((prev) => [newRecord, ...prev]);
    emitPaymentSyncTrigger({
      category: newRecord.paymentCategory === 'exporter' ? 'exporter' : 'supplier',
      action: 'confirm',
      invoiceNumber: newRecord.invoiceNumber,
      partyName: newRecord.description,
      debitAmount: newRecord.totalAmount,
      creditAmount: newRecord.paidAmount,
      runningBalance: newRecord.balance,
    });
    addAuditLog({
      action: 'CREATE',
      module: 'Payment',
      entityId: newRecord.invoiceNumber,
      summary: `Recorded ${newRecord.paymentCategory === 'exporter' ? 'exporter' : 'supplier'} payment voucher ${newRecord.invoiceNumber} (${newRecord.description})`,
      details: `Debit: ${companyProfile.currency} ${newRecord.totalAmount.toLocaleString()} · Credit: ${companyProfile.currency} ${newRecord.paidAmount.toLocaleString()} · Balance: ${companyProfile.currency} ${newRecord.balance.toLocaleString()} · Status: ${newRecord.status}`,
    });
    showToast(`Payment voucher ${newRecord.invoiceNumber} saved to database!`);
    return id;
  };

  const updatePayment = (id: string, record: Partial<PaymentRecord>) => {
    const target = payments.find((p) => p.id === id);

    if (isClientOffline()) {
      const label = record.invoiceNumber || target?.invoiceNumber || id;
      queueOfflineDataAction(
        createOfflineSyncAction({
          entity: 'payment',
          operation: 'update',
          recordId: id,
          label,
          summary: `Update ${record.description || target?.description || 'Voucher'}`,
          payload: record,
        })
      );
      showToast(`Offline: Update to ${label} queued in Service Worker Background Sync.`);
      return;
    }

    captureLedgerUndoCheckpoint(
      `Update Payment ${record.invoiceNumber || target?.invoiceNumber || id}`
    );
    setPayments((prev) => prev.map((p) => (p.id === id ? { ...p, ...record } : p)));
    emitPaymentSyncTrigger({
      category:
        (record.paymentCategory || target?.paymentCategory) === 'exporter'
          ? 'exporter'
          : 'supplier',
      action: 'update',
      invoiceNumber: record.invoiceNumber || target?.invoiceNumber || id,
      partyName: record.description || target?.description,
      debitAmount: record.totalAmount ?? target?.totalAmount,
      creditAmount: record.paidAmount ?? target?.paidAmount,
      runningBalance: record.balance ?? target?.balance,
    });
    addAuditLog({
      action: 'UPDATE',
      module: 'Payment',
      entityId: record.invoiceNumber || target?.invoiceNumber || id,
      summary: `Edited payment voucher ${record.invoiceNumber || target?.invoiceNumber || id}`,
      details: `Party: ${record.description || target?.description || '-'} · Total: ${companyProfile.currency} ${(record.totalAmount ?? target?.totalAmount ?? 0).toLocaleString()}`,
    });
    showToast(`Payment voucher updated.`);
  };

  const deletePayment = (id: string) => {
    const target = payments.find((p) => p.id === id);
    requestSuperAdminSingleDelete(
      {
        recordType: 'payment',
        recordId: id,
        recordTitle: target
          ? `${target.invoiceNumber} — ${target.description}`
          : id,
        recordSubtitle: target
          ? `Date: ${target.date} · Paid: ${companyProfile.currency} ${(target.paidAmount ?? 0).toLocaleString()}`
          : undefined,
      },
      () => {
        captureLedgerUndoCheckpoint(
          `Delete Payment ${target?.invoiceNumber || id}`
        );
        setPayments((prev) => prev.filter((p) => p.id !== id));
        if (editingPaymentId === id) {
          setEditingPaymentId(null);
        }
        emitPaymentSyncTrigger({
          category: target?.paymentCategory === 'exporter' ? 'exporter' : 'supplier',
          action: 'delete',
          invoiceNumber: target?.invoiceNumber || id,
          partyName: target?.description,
        });
        addAuditLog({
          action: 'DELETE',
          module: 'Payment',
          entityId: target?.invoiceNumber || id,
          summary: `Super Admin verified & deleted payment voucher ${target?.invoiceNumber || id} (${target?.description || 'Unknown Party'})`,
          details: `Amount: ${companyProfile.currency} ${(target?.totalAmount ?? 0).toLocaleString()}`,
        });
        showToast(`Deleted Payment ${target?.invoiceNumber || ''}. Click Undo to restore.`);
      }
    );
  };

  const batchDeletePayments = (ids: string[]): number => {
    if (!ids || ids.length === 0) return 0;
    const { remaining, deleted, deletedCount } = filterRecordsAfterBatchDelete(payments, ids);
    if (deletedCount === 0) return 0;

    captureLedgerUndoCheckpoint(`Delete ${deletedCount} Payment row(s)`);
    setPayments(remaining);
    if (editingPaymentId && ids.includes(editingPaymentId)) {
      setEditingPaymentId(null);
    }
    emitPaymentSyncTrigger({
      category: deleted[0]?.paymentCategory === 'exporter' ? 'exporter' : 'supplier',
      action: 'delete',
      invoiceNumber: deleted.map((d) => d.invoiceNumber).slice(0, 3).join(', '),
      partyName: deleted[0]?.description,
    });
    addAuditLog({
      action: 'DELETE',
      module: 'Payment',
      entityId: `BATCH-PAY-DEL-${deletedCount}`,
      summary: `Batch deleted ${deletedCount} payment voucher record(s)`,
      details: `Vouchers: ${deleted.map((d) => d.invoiceNumber).slice(0, 6).join(', ')}`,
    });
    showToast(`Deleted ${deletedCount} selected payment voucher(s) from database.`);
    return deletedCount;
  };

  const batchUpdatePaymentsStatus = (ids: string[], status: ExporterStatus): number => {
    if (!ids || ids.length === 0 || !status) return 0;
    const targetSet = new Set(ids);
    const cleanStatus = status.trim().toUpperCase();
    let updatedCount = 0;

    setPayments((prev) =>
      prev.map((pm) => {
        if (!targetSet.has(pm.id)) return pm;
        updatedCount++;
        return {
          ...pm,
          ...buildBatchStatusUpdateForPayment(pm, cleanStatus),
        };
      })
    );

    if (updatedCount > 0) {
      emitPaymentSyncTrigger({
        category: 'supplier',
        action: 'update',
        invoiceNumber: `BATCH-${updatedCount}`,
      });
      addAuditLog({
        action: 'UPDATE',
        module: 'Payment',
        entityId: `BATCH-PAY-STATUS-${updatedCount}`,
        summary: `Batch updated status to ${cleanStatus} for ${updatedCount} payment voucher(s)`,
      });
      showToast(`Updated status to ${cleanStatus} for ${updatedCount} selected payment record(s).`);
    }
    return updatedCount;
  };

  const bulkImportPayments = (
    records: Omit<PaymentRecord, 'id' | 'createdAt'>[],
    mode: 'append' | 'replace' = 'append'
  ): number => {
    if (!records || records.length === 0) return 0;
    const now = new Date().toISOString();
    const currentPayments = paymentsRef.current;

    const persistImportedPayments = (nextPayments: PaymentRecord[]) => {
      mutatedCollectionsRef.current.payments = true;
      paymentsRef.current = nextPayments;
      lastWrittenRefMap.current.set(STORAGE_KEYS.PAYMENTS, nextPayments);
      setPayments(nextPayments);
      void persistCoreCollection(
        'payments',
        STORAGE_KEYS.PAYMENTS,
        DB_STORE_NAMES.PAYMENTS,
        nextPayments,
        { markMutated: true, notifyOnQuotaFallback: true }
      ).then((res) => {
        if (res.savedToLocalStorage || res.savedToIndexedDb) {
          const completedAt = new Date().toISOString();
          updateSyncTelemetry({
            hasUnsyncedChanges: false,
            lastSyncedEntity: 'Payment DB (Excel Import)',
            syncStatus: isLiveSyncEnabledRef.current ? 'synced' : 'paused',
          });
          recordCompletedBackupTimestamp(completedAt);
        }
      });
    };

    if (mode === 'replace') {
      const hydrated: PaymentRecord[] = records.map((rec) => ({
        ...rec,
        id: generateRecordId('pay'),
        createdAt: now,
      }));
      persistImportedPayments(hydrated);
      addAuditLog({
        action: 'IMPORT',
        module: 'Payment',
        entityId: `BULK-PAY-${hydrated.length}`,
        summary: `Bulk imported ${hydrated.length} payment voucher(s) (replace mode)`,
      });
      return hydrated.length;
    }

    const upsertResult = upsertPaymentsInPlace(
      currentPayments,
      records,
      generateRecordId,
      now
    );
    persistImportedPayments(upsertResult.records);
    addAuditLog({
      action: 'IMPORT',
      module: 'Payment',
      entityId: `BULK-PAY-${records.length}`,
      summary: `Imported Payments: ${upsertResult.insertedCount} added, ${upsertResult.updatedCount} updated in place, ${upsertResult.unchangedCount} identical unchanged`,
    });
    return upsertResult.insertedCount + upsertResult.updatedCount;
  };

  // Other Costs CRUD
  const addOtherCost = (record: Omit<OtherCostRecord, 'id' | 'createdAt'>) => {
    const id = generateRecordId('cost');
    const newRecord: OtherCostRecord = {
      ...record,
      id,
      createdAt: new Date().toISOString(),
    };

    if (isClientOffline()) {
      queueOfflineDataAction(
        createOfflineSyncAction({
          entity: 'other_cost',
          operation: 'create',
          recordId: id,
          label: newRecord.category,
          summary: `${newRecord.description || 'Operating Cost'} · ${companyProfile.currency} ${newRecord.amount.toLocaleString()}`,
          payload: newRecord,
        })
      );
      showToast(
        `Offline: Operating cost "${newRecord.category}" queued in Service Worker Background Sync.`
      );
      return id;
    }

    setOtherCosts((prev) => [newRecord, ...prev]);
    addAuditLog({
      action: 'CREATE',
      module: 'OtherCost',
      entityId: id,
      summary: `Recorded operating expense "${newRecord.category}" (${newRecord.description || 'General Cost'})`,
      details: `Amount: ${companyProfile.currency} ${newRecord.amount.toLocaleString()}`,
    });
    showToast(`Expense recorded (${newRecord.category}).`);
    return id;
  };

  const updateOtherCost = (id: string, patch: Partial<OtherCostRecord>) => {
    const existing = otherCosts.find((c) => c.id === id);
    if (!existing) return;

    const updatedRecord: OtherCostRecord = {
      ...existing,
      ...patch,
      id: existing.id,
      createdAt: existing.createdAt,
    };

    if (isClientOffline()) {
      queueOfflineDataAction(
        createOfflineSyncAction({
          entity: 'other_cost',
          operation: 'update',
          recordId: id,
          label: updatedRecord.category,
          summary: `Edit: ${updatedRecord.description || 'Daily Expense'} · ${companyProfile.currency} ${(updatedRecord.amount ?? 0).toLocaleString()}`,
          payload: patch,
        })
      );
      showToast(
        `Offline: Expense edit "${updatedRecord.category}" queued in Service Worker Background Sync.`
      );
      return;
    }

    captureLedgerUndoCheckpoint(`Update Expense "${updatedRecord.category}"`);
    setOtherCosts((prev) => prev.map((c) => (c.id === id ? updatedRecord : c)));
    addAuditLog({
      action: 'UPDATE',
      module: 'OtherCost',
      entityId: id,
      summary: `Updated company expense "${updatedRecord.category}" (${updatedRecord.description || 'General Cost'})`,
      details: `Date: ${updatedRecord.date} · Amount: ${companyProfile.currency} ${(updatedRecord.amount ?? 0).toLocaleString()}`,
    });
    showToast(`Daily expense updated (${updatedRecord.category}).`);
  };

  const deleteOtherCost = (id: string) => {
    const target = otherCosts.find((c) => c.id === id);
    requestSuperAdminSingleDelete(
      {
        recordType: 'other_cost',
        recordId: id,
        recordTitle: target
          ? `${target.category}${target.description ? ` — ${target.description}` : ''}`
          : id,
        recordSubtitle: target
          ? `Date: ${target.date} · Amount: ${companyProfile.currency} ${(target.amount ?? 0).toLocaleString()}`
          : undefined,
      },
      () => {
        captureLedgerUndoCheckpoint(`Delete Expense "${target?.category || id}"`);
        setOtherCosts((prev) => prev.filter((c) => c.id !== id));
        addAuditLog({
          action: 'DELETE',
          module: 'OtherCost',
          entityId: id,
          summary: `Super Admin verified & deleted operating expense "${target?.category || id}"`,
          details: `Amount: ${companyProfile.currency} ${(target?.amount ?? 0).toLocaleString()}`,
        });
        showToast(`Deleted Expense "${target?.category || ''}". Click Undo to restore.`);
      }
    );
  };

  const bulkImportOtherCosts = (
    records: Omit<OtherCostRecord, 'id' | 'createdAt'>[],
    mode: 'append' | 'replace' = 'append'
  ): number => {
    if (!records || records.length === 0) return 0;
    const now = new Date().toISOString();
    const currentOtherCosts = otherCostsRef.current;

    const persistImportedOtherCosts = (nextOtherCosts: OtherCostRecord[]) => {
      mutatedCollectionsRef.current.otherCosts = true;
      otherCostsRef.current = nextOtherCosts;
      lastWrittenRefMap.current.set(STORAGE_KEYS.OTHER_COSTS, nextOtherCosts);
      setOtherCosts(nextOtherCosts);
      void persistCoreCollection(
        'otherCosts',
        STORAGE_KEYS.OTHER_COSTS,
        DB_STORE_NAMES.OTHER_COSTS,
        nextOtherCosts,
        { markMutated: true, notifyOnQuotaFallback: true }
      ).then((res) => {
        if (res.savedToLocalStorage || res.savedToIndexedDb) {
          const completedAt = new Date().toISOString();
          updateSyncTelemetry({
            hasUnsyncedChanges: false,
            lastSyncedEntity: 'Costing DB (Excel Import)',
            syncStatus: isLiveSyncEnabledRef.current ? 'synced' : 'paused',
          });
          recordCompletedBackupTimestamp(completedAt);
        }
      });
    };

    if (mode === 'replace') {
      const hydrated: OtherCostRecord[] = records.map((rec) => ({
        ...rec,
        id: generateRecordId('cost'),
        createdAt: now,
      }));
      persistImportedOtherCosts(hydrated);
      addAuditLog({
        action: 'IMPORT',
        module: 'OtherCost',
        entityId: `BULK-COST-${hydrated.length}`,
        summary: `Bulk imported ${hydrated.length} operating expense record(s) (replace mode)`,
      });
      return hydrated.length;
    }

    const upsertResult = upsertOtherCostsInPlace(
      currentOtherCosts,
      records,
      generateRecordId,
      now
    );
    persistImportedOtherCosts(upsertResult.records);
    addAuditLog({
      action: 'IMPORT',
      module: 'OtherCost',
      entityId: `BULK-COST-${records.length}`,
      summary: `Imported Other Costs: ${upsertResult.insertedCount} added, ${upsertResult.updatedCount} updated in place, ${upsertResult.unchangedCount} identical unchanged`,
    });
    return upsertResult.insertedCount + upsertResult.updatedCount;
  };

  // Partner Deposit Share CRUD (Total Balance Capital)
  const addPartnerDeposit = (
    record: Omit<PartnerDepositRecord, 'id' | 'createdAt'>
  ): string => {
    const id = generateRecordId('pdep');
    const newRecord: PartnerDepositRecord = {
      ...record,
      id,
      createdAt: new Date().toISOString(),
    };
    setPartnerDeposits((prev) => [newRecord, ...prev]);
    addAuditLog({
      action: 'CREATE',
      module: 'PartnerDeposit',
      entityId: id,
      summary: `Recorded Partner Deposit Share for "${newRecord.partnerName}"`,
      details: `Date: ${newRecord.date} · Amount: ${companyProfile.currency} ${newRecord.amount.toLocaleString()}`,
    });
    showToast(
      `Partner deposit share (${companyProfile.currency} ${newRecord.amount.toLocaleString()}) added to Total Balance.`
    );
    return id;
  };

  const updatePartnerDeposit = (id: string, record: Partial<PartnerDepositRecord>) => {
    const target = partnerDeposits.find((d) => d.id === id);
    setPartnerDeposits((prev) =>
      prev.map((d) => (d.id === id ? { ...d, ...record } : d))
    );
    addAuditLog({
      action: 'UPDATE',
      module: 'PartnerDeposit',
      entityId: id,
      summary: `Updated partner deposit for "${record.partnerName || target?.partnerName || id}"`,
      details: `Amount: ${companyProfile.currency} ${(record.amount ?? target?.amount ?? 0).toLocaleString()}`,
    });
    showToast('Partner deposit share entry updated.');
  };

  const deletePartnerDeposit = (id: string) => {
    const target = partnerDeposits.find((d) => d.id === id);
    requestSuperAdminSingleDelete(
      {
        recordType: 'partner_deposit',
        recordId: id,
        recordTitle: target
          ? `${target.partnerName} (${companyProfile.currency} ${(target.amount ?? 0).toLocaleString()})`
          : id,
        recordSubtitle: target
          ? `Date: ${target.date}${target.paymentMethod ? ` · ${target.paymentMethod}` : ''}`
          : undefined,
      },
      () => {
        captureLedgerUndoCheckpoint(`Delete Partner Deposit (${target?.partnerName || id})`);
        setPartnerDeposits((prev) => prev.filter((d) => d.id !== id));
        addAuditLog({
          action: 'DELETE',
          module: 'PartnerDeposit',
          entityId: id,
          summary: `Super Admin verified & deleted partner deposit for "${target?.partnerName || id}"`,
          details: `Amount: ${companyProfile.currency} ${(target?.amount ?? 0).toLocaleString()}`,
        });
        showToast('Partner deposit deleted. Click Undo to restore.');
      }
    );
  };

  const triggerAutomatedPartnerAlert = async (input: {
    eventType: 'partner_withdrawal' | 'profit_distribution';
    eventId: string;
    amount: number;
    withdrawal?: PartnerAlertEmailPayload['withdrawal'];
    profitDistribution?: PartnerAlertEmailPayload['profitDistribution'];
    nextWithdrawals?: PartnerWithdrawalRecord[];
  }) => {
    if (companyProfile.partnerAlertsEnabled === false) {
      return;
    }

    const activeWithdrawals = input.nextWithdrawals ?? partnerWithdrawals;
    const directory = buildPartnerDirectory(
      companyProfile,
      partnerDeposits,
      activeWithdrawals
    );
    const resolvedEntries = resolvePartnerEmailDirectory(
      directory,
      companyProfile.partnerEmails,
      loadInitialTeamMembers()
    );
    const recipients = collectValidPartnerRecipients(resolvedEntries);

    const payload: PartnerAlertEmailPayload = {
      eventType: input.eventType,
      companyName: companyProfile.companyName || 'ZSB AQUATICS',
      currency: companyProfile.currency || 'TK',
      triggeredBy: currentUser
        ? `${currentUser.displayName} (${currentUser.role})`
        : 'Md. Sohel Rana (Partner & Administrator)',
      recipients,
      withdrawal: input.withdrawal,
      profitDistribution: input.profitDistribution,
    };

    const preview = buildPartnerAlertEmailContent(payload);
    const logId = generateRecordId('palert');
    const triggeredAt = new Date().toISOString();

    if (recipients.length === 0) {
      const noRecipientLog: PartnerNotificationLogRecord = {
        id: logId,
        eventType: input.eventType,
        eventId: input.eventId,
        triggeredAt,
        subject: preview.subject,
        recipients: [],
        status: 'failed',
        mode: 'client_error',
        errorDetail: 'No partner email addresses configured in Total Balance alerts.',
        amount: input.amount,
        currency: companyProfile.currency || 'TK',
        summaryLine: preview.summaryLine,
        previewHtml: preview.html,
        previewText: preview.text,
      };
      setPartnerNotifications((prev) => [noRecipientLog, ...prev].slice(0, 100));
      addAuditLog({
        action: 'UPDATE',
        module: 'PartnerNotification',
        entityId: input.eventId,
        summary: `Skipped partner email alert (${input.eventType}): no partner email recipients configured`,
      });
      return;
    }

    const pendingLog: PartnerNotificationLogRecord = {
      id: logId,
      eventType: input.eventType,
      eventId: input.eventId,
      triggeredAt,
      subject: preview.subject,
      recipients,
      status: 'sending',
      mode: 'local_dispatch',
      amount: input.amount,
      currency: companyProfile.currency || 'TK',
      summaryLine: preview.summaryLine,
      previewHtml: preview.html,
      previewText: preview.text,
    };
    setPartnerNotifications((prev) => [pendingLog, ...prev].slice(0, 100));

    try {
      const response = await fetch('/api/notifications/partner-alert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        mode?: 'resend_email' | 'local_dispatch' | 'resend_error_fallback';
        messageId?: string;
        errorDetail?: string;
        error?: string;
      };

      const ok = response.ok && Boolean(data.ok);
      const resolvedMode =
        data.mode === 'resend_email'
          ? 'resend_email'
          : data.mode === 'resend_error_fallback'
            ? 'resend_error_fallback'
            : ok
              ? 'local_dispatch'
              : 'client_error';

      const status: PartnerNotificationLogRecord['status'] =
        resolvedMode === 'resend_email'
          ? 'sent_resend'
          : ok && resolvedMode !== 'resend_error_fallback'
            ? 'local_dispatch'
            : 'failed';

      setPartnerNotifications((prev) =>
        prev.map((item) =>
          item.id === logId
            ? {
                ...item,
                status,
                mode: resolvedMode,
                messageId: data.messageId || item.messageId,
                errorDetail: data.errorDetail || (!ok ? data.error || `HTTP ${response.status}` : undefined),
              }
            : item
        )
      );

      addAuditLog({
        action: 'CREATE',
        module: 'PartnerNotification',
        entityId: data.messageId || logId,
        summary:
          status === 'sent_resend'
            ? `Sent Resend email alert to ${recipients.length} partner(s): ${preview.subject}`
            : status === 'local_dispatch'
              ? `Dispatched partner alert locally (${recipients.length} recipient(s), RESEND_API_KEY not configured): ${preview.subject}`
              : `Partner email alert fallback (${data.errorDetail || data.error || 'Dispatch error'})`,
        details: `To: ${recipients.map((r) => r.email).join(', ')}`,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Network error sending alert';
      setPartnerNotifications((prev) =>
        prev.map((item) =>
          item.id === logId
            ? {
                ...item,
                status: 'failed',
                mode: 'client_error',
                errorDetail: errMsg,
              }
            : item
        )
      );
      addAuditLog({
        action: 'UPDATE',
        module: 'PartnerNotification',
        entityId: logId,
        summary: `Failed to dispatch partner email alert: ${errMsg}`,
      });
    }
  };

  // Partner Withdrawal CRUD (Deducted from Total Balance & Partner Equity)
  const addPartnerWithdrawal = (
    record: Omit<PartnerWithdrawalRecord, 'id' | 'createdAt'>
  ): string => {
    const id = generateRecordId('pwdr');
    const newRecord: PartnerWithdrawalRecord = {
      ...record,
      id,
      createdAt: new Date().toISOString(),
    };
    const nextWithdrawals = [newRecord, ...partnerWithdrawals];
    setPartnerWithdrawals(nextWithdrawals);
    addAuditLog({
      action: 'CREATE',
      module: 'PartnerWithdrawal',
      entityId: id,
      summary: `Logged Partner Withdrawal for "${newRecord.partnerName}"`,
      details: `Date: ${newRecord.date} · Amount: ${companyProfile.currency} ${newRecord.amount.toLocaleString()}`,
    });

    const updatedSummary = calculateTotalBalanceSummary({
      partnerDeposits,
      partnerWithdrawals: nextWithdrawals,
      profitDistributions,
      balanceIncomes,
      purchases,
      packings,
      otherCosts,
    });

    void triggerAutomatedPartnerAlert({
      eventType: 'partner_withdrawal',
      eventId: id,
      amount: newRecord.amount,
      nextWithdrawals,
      withdrawal: {
        id,
        date: newRecord.date,
        partnerName: newRecord.partnerName,
        amount: newRecord.amount,
        paymentMethod: newRecord.paymentMethod,
        referenceNo: newRecord.referenceNo,
        notes: newRecord.notes,
        updatedTotalBalance: updatedSummary.totalBalance,
        partnerShares: updatedSummary.partnerShares.map((s) => ({
          partnerName: s.partnerName,
          equityPercent: s.sharePercent,
          netCapital: s.netContribution,
        })),
      },
    });

    const recipientCount = collectValidPartnerRecipients(
      resolvePartnerEmailDirectory(
        buildPartnerDirectory(companyProfile, partnerDeposits, nextWithdrawals),
        companyProfile.partnerEmails,
        loadInitialTeamMembers()
      )
    ).length;

    showToast(
      companyProfile.partnerAlertsEnabled !== false && recipientCount > 0
        ? `Partner withdrawal (${companyProfile.currency} ${newRecord.amount.toLocaleString()}) deducted & email alert triggered for ${recipientCount} partner(s).`
        : `Partner withdrawal (${companyProfile.currency} ${newRecord.amount.toLocaleString()}) deducted from Total Balance.`
    );
    return id;
  };

  const deletePartnerWithdrawal = (id: string) => {
    const target = partnerWithdrawals.find((w) => w.id === id);
    requestSuperAdminSingleDelete(
      {
        recordType: 'partner_withdrawal',
        recordId: id,
        recordTitle: target
          ? `${target.partnerName} (${companyProfile.currency} ${(target.amount ?? 0).toLocaleString()})`
          : id,
        recordSubtitle: target
          ? `Date: ${target.date}${target.paymentMethod ? ` · ${target.paymentMethod}` : ''}`
          : undefined,
      },
      () => {
        captureLedgerUndoCheckpoint(`Delete Partner Withdrawal (${target?.partnerName || id})`);
        setPartnerWithdrawals((prev) => prev.filter((w) => w.id !== id));
        addAuditLog({
          action: 'DELETE',
          module: 'PartnerWithdrawal',
          entityId: id,
          summary: `Super Admin verified & deleted partner withdrawal for "${target?.partnerName || id}"`,
          details: `Amount: ${companyProfile.currency} ${(target?.amount ?? 0).toLocaleString()}`,
        });
        showToast('Partner withdrawal deleted. Click Undo to restore.');
      }
    );
  };

  // Monthly Profit Distribution & Partner Payout CRUD
  const issueProfitDistribution = (
    record: Omit<ProfitDistributionRecord, 'id' | 'createdAt'>
  ): string => {
    const id = generateRecordId('pdist');
    const newRecord: ProfitDistributionRecord = {
      ...record,
      id,
      createdAt: new Date().toISOString(),
    };
    const nextDistributions = [newRecord, ...profitDistributions];
    setProfitDistributions(nextDistributions);
    const splitSummary = (newRecord.allocations || [])
      .filter((a) => Number(a.payoutAmount) > 0)
      .map((a) => `${a.partnerName}: ${companyProfile.currency} ${a.payoutAmount.toLocaleString()} (${a.equityPercent.toFixed(2)}%)`)
      .join(' · ');
    addAuditLog({
      action: 'CREATE',
      module: 'ProfitDistribution',
      entityId: id,
      summary: `Issued profit distribution payout for ${newRecord.targetYearMonth} (${companyProfile.currency} ${newRecord.distributedAmount.toLocaleString()})`,
      details: splitSummary || `Payout Date: ${newRecord.payoutDate}`,
    });

    const updatedSummary = calculateTotalBalanceSummary({
      partnerDeposits,
      partnerWithdrawals,
      profitDistributions: nextDistributions,
      balanceIncomes,
      purchases,
      packings,
      otherCosts,
    });

    void triggerAutomatedPartnerAlert({
      eventType: 'profit_distribution',
      eventId: id,
      amount: newRecord.distributedAmount,
      profitDistribution: {
        id,
        targetYearMonth: newRecord.targetYearMonth,
        payoutDate: newRecord.payoutDate,
        calculatedNetProfit: newRecord.calculatedNetProfit,
        distributedAmount: newRecord.distributedAmount,
        retainedAmount: newRecord.retainedAmount,
        paymentMethod: newRecord.paymentMethod,
        referenceNo: newRecord.referenceNo,
        notes: newRecord.notes,
        updatedTotalBalance: updatedSummary.totalBalance,
        allocations: newRecord.allocations,
      },
    });

    const recipientCount = collectValidPartnerRecipients(
      resolvePartnerEmailDirectory(
        buildPartnerDirectory(companyProfile, partnerDeposits, partnerWithdrawals),
        companyProfile.partnerEmails,
        loadInitialTeamMembers()
      )
    ).length;

    showToast(
      companyProfile.partnerAlertsEnabled !== false && recipientCount > 0
        ? `Profit payout (${companyProfile.currency} ${newRecord.distributedAmount.toLocaleString()}) issued & email alert triggered for ${recipientCount} partner(s).`
        : `Profit payout (${companyProfile.currency} ${newRecord.distributedAmount.toLocaleString()}) issued for ${newRecord.targetYearMonth} and deducted from Total Balance.`
    );
    return id;
  };

  const deleteProfitDistribution = (id: string) => {
    const target = profitDistributions.find((d) => d.id === id);
    requestSuperAdminSingleDelete(
      {
        recordType: 'profit_distribution',
        recordId: id,
        recordTitle: target
          ? `${target.targetYearMonth} Profit Payout (${companyProfile.currency} ${(target.distributedAmount ?? 0).toLocaleString()})`
          : id,
        recordSubtitle: target
          ? `Payout Date: ${target.payoutDate} · ${(target.allocations || []).filter((a) => a.payoutAmount > 0).length} partner(s)`
          : undefined,
      },
      () => {
        captureLedgerUndoCheckpoint(`Delete Profit Payout (${target?.targetYearMonth || id})`);
        setProfitDistributions((prev) => prev.filter((d) => d.id !== id));
        addAuditLog({
          action: 'DELETE',
          module: 'ProfitDistribution',
          entityId: id,
          summary: `Super Admin verified & deleted profit distribution payout (${target?.targetYearMonth || id})`,
          details: `Amount: ${companyProfile.currency} ${(target?.distributedAmount ?? 0).toLocaleString()}`,
        });
        showToast('Profit distribution payout deleted. Click Undo to restore.');
      }
    );
  };

  // Direct Income CRUD (Total Balance Income)
  const addBalanceIncome = (
    record: Omit<BalanceIncomeRecord, 'id' | 'createdAt'>
  ): string => {
    const id = generateRecordId('binc');
    const newRecord: BalanceIncomeRecord = {
      ...record,
      id,
      createdAt: new Date().toISOString(),
    };
    setBalanceIncomes((prev) => [newRecord, ...prev]);
    addAuditLog({
      action: 'CREATE',
      module: 'BalanceIncome',
      entityId: id,
      summary: `Added income "${newRecord.source}" to Total Balance`,
      details: `Date: ${newRecord.date} · Amount: ${companyProfile.currency} ${newRecord.amount.toLocaleString()}`,
    });
    showToast(
      `Income (${companyProfile.currency} ${newRecord.amount.toLocaleString()}) added to Total Balance.`
    );
    return id;
  };

  // Recurring Monthly Fixed Expenses CRUD & Automation
  const addRecurringExpense = (
    record: Omit<RecurringExpenseRecord, 'id' | 'createdAt' | 'lastProcessedYearMonth'>
  ): { id: string; autoDeductedCount: number } => {
    const id = generateRecordId('rexp');
    const nowIso = new Date().toISOString();
    const todayStr = nowIso.slice(0, 10);

    const baseRule: RecurringExpenseRecord = {
      ...record,
      id,
      createdAt: nowIso,
    };

    const dueCycles = baseRule.autoDeduct
      ? getDueRecurringExpenseCycles([baseRule], otherCosts, todayStr)
      : [];

    let lastProcessedYearMonth: string | undefined;
    const generatedCosts: OtherCostRecord[] = dueCycles.map((cycle) => {
      if (!lastProcessedYearMonth || cycle.yearMonth > lastProcessedYearMonth) {
        lastProcessedYearMonth = cycle.yearMonth;
      }
      return {
        ...buildRecurringCostDeductionRecord(baseRule, cycle.yearMonth),
        id: generateRecordId('cost'),
        createdAt: nowIso,
      };
    });

    const finalRule: RecurringExpenseRecord = lastProcessedYearMonth
      ? { ...baseRule, lastProcessedYearMonth }
      : baseRule;

    setRecurringExpenses((prev) => [finalRule, ...prev]);
    if (generatedCosts.length > 0) {
      setOtherCosts((prev) => [...generatedCosts.reverse(), ...prev]);
    }

    const autoSum = generatedCosts.reduce((s, c) => s + c.amount, 0);
    addAuditLog({
      action: 'CREATE',
      module: 'RecurringExpense',
      entityId: id,
      summary: `Created monthly recurring expense "${finalRule.title}" (${companyProfile.currency} ${finalRule.amount.toLocaleString()}/mo, Day ${finalRule.billingDay})`,
      details:
        generatedCosts.length > 0
          ? `Auto-deducted ${generatedCosts.length} due cycle(s) totaling ${companyProfile.currency} ${autoSum.toLocaleString()} from Total Balance`
          : `Auto-Deduct: ${finalRule.autoDeduct ? 'ON' : 'PAUSED'} · Start: ${finalRule.startYearMonth}`,
    });

    showToast(
      generatedCosts.length > 0
        ? `Saved "${finalRule.title}" & auto-deducted ${generatedCosts.length} due payment(s) (${companyProfile.currency} ${autoSum.toLocaleString()}) from Total Balance.`
        : `Recurring fixed expense "${finalRule.title}" scheduled (Day ${finalRule.billingDay} monthly).`
    );

    return { id, autoDeductedCount: generatedCosts.length };
  };

  const toggleRecurringExpenseAutoDeduct = (ruleId: string) => {
    const target = recurringExpenses.find((r) => r.id === ruleId);
    if (!target) return;
    const nextAuto = !target.autoDeduct;
    setRecurringExpenses((prev) =>
      prev.map((r) => (r.id === ruleId ? { ...r, autoDeduct: nextAuto } : r))
    );
    addAuditLog({
      action: 'UPDATE',
      module: 'RecurringExpense',
      entityId: ruleId,
      summary: `${nextAuto ? 'Resumed' : 'Paused'} auto-deduction for "${target.title}"`,
    });
    showToast(
      nextAuto
        ? `Auto-deduction resumed for "${target.title}".`
        : `Auto-deduction paused for "${target.title}".`
    );
  };

  const deleteRecurringExpense = (ruleId: string) => {
    const target = recurringExpenses.find((r) => r.id === ruleId);
    if (!target) return;
    captureLedgerUndoCheckpoint(`Delete Recurring Expense "${target.title}"`);
    setRecurringExpenses((prev) => prev.filter((r) => r.id !== ruleId));
    addAuditLog({
      action: 'DELETE',
      module: 'RecurringExpense',
      entityId: ruleId,
      summary: `Deleted recurring expense rule "${target.title}"`,
      details: `Monthly Fixed Cost was ${companyProfile.currency} ${target.amount.toLocaleString()}`,
    });
    showToast(`Deleted recurring expense "${target.title}". Click Undo to restore.`);
  };

  const runDueRecurringExpensesNow = (silent: boolean = false): number => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const dueCycles = getDueRecurringExpenseCycles(recurringExpenses, otherCosts, todayStr);
    if (dueCycles.length === 0) {
      if (!silent) {
        showToast('All active monthly recurring expenses are already deducted through today.');
      }
      return 0;
    }

    const nowIso = new Date().toISOString();
    const generatedCosts: OtherCostRecord[] = [];
    const latestMonthByRule = new Map<string, string>();

    for (const cycle of dueCycles) {
      const dup = generatedCosts.some(
        (c) =>
          c.recurringExpenseId === cycle.rule.id &&
          c.recurringYearMonth === cycle.yearMonth
      );
      if (dup) continue;

      generatedCosts.push({
        ...buildRecurringCostDeductionRecord(cycle.rule, cycle.yearMonth),
        id: generateRecordId('cost'),
        createdAt: nowIso,
      });

      const prevLatest = latestMonthByRule.get(cycle.rule.id);
      if (!prevLatest || cycle.yearMonth > prevLatest) {
        latestMonthByRule.set(cycle.rule.id, cycle.yearMonth);
      }
    }

    if (generatedCosts.length === 0) return 0;

    setOtherCosts((prev) => [...generatedCosts.reverse(), ...prev]);
    setRecurringExpenses((prev) =>
      prev.map((rule) => {
        const processedYm = latestMonthByRule.get(rule.id);
        if (!processedYm) return rule;
        if (rule.lastProcessedYearMonth && rule.lastProcessedYearMonth >= processedYm) {
          return rule;
        }
        return { ...rule, lastProcessedYearMonth: processedYm };
      })
    );

    const totalDeducted = generatedCosts.reduce((sum, c) => sum + c.amount, 0);
    addAuditLog({
      action: 'CREATE',
      module: 'RecurringExpense',
      entityId: generatedCosts[0]?.id,
      summary: `Processed ${generatedCosts.length} scheduled recurring expense deduction(s)`,
      details: `Total Deducted: ${companyProfile.currency} ${totalDeducted.toLocaleString()}`,
    });
    if (!silent) {
      showToast(
        `Deducted ${generatedCosts.length} due recurring expense(s) totaling ${companyProfile.currency} ${totalDeducted.toLocaleString()} from Total Balance.`
      );
    }
    return generatedCosts.length;
  };

  const deductRecurringExpenseNow = (ruleId: string): boolean => {
    const rule = recurringExpenses.find((r) => r.id === ruleId);
    if (!rule) return false;

    const todayStr = new Date().toISOString().slice(0, 10);
    const currentYearMonth = todayStr.slice(0, 7);

    if (hasRecurringDeductionForMonth(otherCosts, rule.id, currentYearMonth)) {
      showToast(`"${rule.title}" has already been deducted for ${currentYearMonth}.`);
      return false;
    }

    const nowIso = new Date().toISOString();
    const newCost: OtherCostRecord = {
      ...buildRecurringCostDeductionRecord(rule, currentYearMonth, todayStr),
      id: generateRecordId('cost'),
      createdAt: nowIso,
    };

    setOtherCosts((prev) => [newCost, ...prev]);
    setRecurringExpenses((prev) =>
      prev.map((r) =>
        r.id === rule.id
          ? {
              ...r,
              lastProcessedYearMonth:
                r.lastProcessedYearMonth && r.lastProcessedYearMonth >= currentYearMonth
                  ? r.lastProcessedYearMonth
                  : currentYearMonth,
            }
          : r
      )
    );

    addAuditLog({
      action: 'CREATE',
      module: 'RecurringExpense',
      entityId: newCost.id,
      summary: `Manually deducted monthly fixed expense "${rule.title}" for ${currentYearMonth}`,
      details: `Amount: ${companyProfile.currency} ${rule.amount.toLocaleString()}`,
    });
    showToast(
      `Deducted "${rule.title}" (${companyProfile.currency} ${rule.amount.toLocaleString()}) for ${currentYearMonth} from Total Balance.`
    );
    return true;
  };

  const addExternalDebt = (
    record: Omit<ExternalDebtRecord, 'id' | 'createdAt' | 'repayments'>
  ): string => {
    const id = generateRecordId('edebt');
    const createdAt = new Date().toISOString();
    const newDebt: ExternalDebtRecord = {
      ...record,
      id,
      repayments: [],
      createdAt,
    };
    const totalObligation = computeExternalDebtTotalObligation(newDebt);
    setExternalDebts((prev) => [newDebt, ...prev]);

    addAuditLog({
      action: 'CREATE',
      module: 'ExternalDebt',
      entityId: id,
      summary: `Recorded External Debt "${newDebt.title}" (${newDebt.lenderName}) — ${companyProfile.currency} ${totalObligation.toLocaleString()} automatically deducted from Total Balance`,
      details: `Principal: ${companyProfile.currency} ${newDebt.principalAmount.toLocaleString()} · Interest/Fee: ${companyProfile.currency} ${newDebt.interestAmount.toLocaleString()} · Schedule: ${newDebt.installmentCount}x (${newDebt.frequency}) starting ${newDebt.firstDueDate}`,
    });
    showToast(
      `External Debt "${newDebt.title}" added (${companyProfile.currency} ${totalObligation.toLocaleString()} deducted from Total Balance).`
    );
    return id;
  };

  const recordExternalDebtRepayment = (
    debtId: string,
    repayment: Omit<ExternalDebtRepayment, 'id' | 'createdAt'>
  ): string => {
    const target = externalDebts.find((d) => d.id === debtId);
    const id = generateRecordId('erep');
    const newRepayment: ExternalDebtRepayment = {
      ...repayment,
      id,
      createdAt: new Date().toISOString(),
    };
    setExternalDebts((prev) =>
      prev.map((debt) =>
        debt.id === debtId
          ? { ...debt, repayments: [newRepayment, ...(debt.repayments || [])] }
          : debt
      )
    );
    addAuditLog({
      action: 'UPDATE',
      module: 'ExternalDebt',
      entityId: debtId,
      summary: `Recorded repayment of ${companyProfile.currency} ${newRepayment.amount.toLocaleString()} toward "${target?.title || debtId}"`,
      details: `Date: ${newRepayment.date} · Method: ${newRepayment.paymentMethod || 'Bank Transfer'}${newRepayment.referenceNo ? ` · Ref: ${newRepayment.referenceNo}` : ''}`,
    });
    showToast(
      `Recorded ${companyProfile.currency} ${newRepayment.amount.toLocaleString()} repayment for "${target?.title || 'External Debt'}".`
    );
    return id;
  };

  const deleteExternalDebtRepayment = (debtId: string, repaymentId: string) => {
    const targetDebt = externalDebts.find((d) => d.id === debtId);
    const targetRep = targetDebt?.repayments?.find((r) => r.id === repaymentId);
    captureLedgerUndoCheckpoint(`Delete Debt Repayment (${targetDebt?.title || debtId})`);
    setExternalDebts((prev) =>
      prev.map((debt) =>
        debt.id === debtId
          ? {
              ...debt,
              repayments: (debt.repayments || []).filter((r) => r.id !== repaymentId),
            }
          : debt
      )
    );
    addAuditLog({
      action: 'DELETE',
      module: 'ExternalDebt',
      entityId: repaymentId,
      summary: `Removed repayment (${companyProfile.currency} ${(targetRep?.amount ?? 0).toLocaleString()}) from "${targetDebt?.title || debtId}"`,
    });
    showToast('External debt repayment removed. Click Undo to restore.');
  };

  const deleteExternalDebt = (debtId: string) => {
    const target = externalDebts.find((d) => d.id === debtId);
    const obligation = target ? computeExternalDebtTotalObligation(target) : 0;
    requestSuperAdminSingleDelete(
      {
        recordType: 'other_cost',
        recordId: debtId,
        recordTitle: target
          ? `${target.title} (${target.lenderName}) — ${companyProfile.currency} ${obligation.toLocaleString()}`
          : debtId,
        recordSubtitle: target
          ? `Originated: ${target.originationDate} · ${target.installmentCount} installment(s)`
          : undefined,
      },
      () => {
        captureLedgerUndoCheckpoint(`Delete External Debt "${target?.title || debtId}"`);
        setExternalDebts((prev) => prev.filter((d) => d.id !== debtId));
        addAuditLog({
          action: 'DELETE',
          module: 'ExternalDebt',
          entityId: debtId,
          summary: `Super Admin verified & deleted External Debt "${target?.title || debtId}"`,
          details: `Restored ${companyProfile.currency} ${obligation.toLocaleString()} back to Total Balance`,
        });
        showToast('External Debt deleted. Click Undo to restore.');
      }
    );
  };

  const deleteBalanceIncome = (id: string) => {
    const target = balanceIncomes.find((inc) => inc.id === id);
    requestSuperAdminSingleDelete(
      {
        recordType: 'balance_income',
        recordId: id,
        recordTitle: target
          ? `${target.source} (${companyProfile.currency} ${(target.amount ?? 0).toLocaleString()})`
          : id,
        recordSubtitle: target
          ? `Date: ${target.date}${target.description ? ` · ${target.description}` : ''}`
          : undefined,
      },
      () => {
        captureLedgerUndoCheckpoint(`Delete Income "${target?.source || id}"`);
        setBalanceIncomes((prev) => prev.filter((inc) => inc.id !== id));
        addAuditLog({
          action: 'DELETE',
          module: 'BalanceIncome',
          entityId: id,
          summary: `Super Admin verified & deleted Total Balance income "${target?.source || id}"`,
          details: `Amount: ${companyProfile.currency} ${(target?.amount ?? 0).toLocaleString()}`,
        });
        showToast('Income entry deleted. Click Undo to restore.');
      }
    );
  };

  // Supplier Credits CRUD & Application
  const addSupplierCredit = (input: {
    creditNoteNumber?: string;
    date: string;
    supplierName: string;
    refPurchaseInvoice?: string;
    reason?: string;
    amount: number;
    remarks?: string;
  }): SupplierCreditRecord => {
    const newCredit = createSupplierCreditRecord(input, supplierCredits.length);
    setSupplierCredits((prev) => [newCredit, ...prev]);
    addAuditLog({
      action: 'CREATE',
      module: 'SupplierCredit',
      entityId: newCredit.creditNoteNumber,
      summary: `Issued Supplier Credit Note ${newCredit.creditNoteNumber} for ${newCredit.supplierName}`,
      details: `Amount: ${companyProfile.currency} ${newCredit.amount.toLocaleString()} · Reason: ${newCredit.reason}`,
    });
    showToast(
      `Supplier Credit Note ${newCredit.creditNoteNumber} (${newCredit.supplierName}) recorded.`
    );
    return newCredit;
  };

  const applySupplierCredit = (
    creditId: string,
    application: {
      amount: number;
      date?: string;
      targetPaymentInvoice?: string;
      targetPurchaseInvoice?: string;
      notes?: string;
    }
  ): number => {
    let appliedDeltaResult = 0;
    let targetNoteNo = '';
    setSupplierCredits((prev) =>
      prev.map((cn) => {
        if (cn.id !== creditId) return cn;
        const { updatedCredit, appliedDelta } = applySupplierCreditNote(
          cn,
          application
        );
        appliedDeltaResult = appliedDelta;
        targetNoteNo = updatedCredit.creditNoteNumber;
        return updatedCredit;
      })
    );
    if (appliedDeltaResult > 0) {
      addAuditLog({
        action: 'UPDATE',
        module: 'SupplierCredit',
        entityId: targetNoteNo,
        summary: `Applied credit note ${targetNoteNo} towards supplier balance`,
        details: `Applied Amount: ${companyProfile.currency} ${appliedDeltaResult.toLocaleString()}`,
      });
      showToast(
        `Applied ${companyProfile.currency} ${appliedDeltaResult.toLocaleString()} from credit note ${targetNoteNo}.`
      );
    }
    return appliedDeltaResult;
  };

  const applySupplierCreditsForPayment = (
    supplierName: string,
    amountToApply: number,
    meta: {
      date?: string;
      targetPaymentInvoice?: string;
      targetPurchaseInvoice?: string;
      notes?: string;
      specificCreditId?: string;
    } = {}
  ): { totalApplied: number; affectedCreditNotes: string[] } => {
    const res = applyCreditAmountAcrossSupplierNotes(
      supplierCredits,
      supplierName,
      amountToApply,
      meta
    );
    if (res.totalApplied > 0) {
      setSupplierCredits(res.updatedCredits);
      showToast(
        `Applied ${companyProfile.currency} ${res.totalApplied.toLocaleString()} credit (${res.affectedCreditNotes.join(', ')}) to payment.`
      );
    }
    return {
      totalApplied: res.totalApplied,
      affectedCreditNotes: res.affectedCreditNotes,
    };
  };

  const updateSupplierCredit = (
    id: string,
    record: Partial<SupplierCreditRecord>
  ) => {
    const target = supplierCredits.find((cn) => cn.id === id);
    setSupplierCredits((prev) =>
      prev.map((cn) => (cn.id === id ? { ...cn, ...record } : cn))
    );
    addAuditLog({
      action: 'UPDATE',
      module: 'SupplierCredit',
      entityId: record.creditNoteNumber || target?.creditNoteNumber || id,
      summary: `Edited supplier credit note ${record.creditNoteNumber || target?.creditNoteNumber || id}`,
      details: `Supplier: ${record.supplierName || target?.supplierName || '-'} · Amount: ${companyProfile.currency} ${(record.amount ?? target?.amount ?? 0).toLocaleString()}`,
    });
    showToast(
      `Supplier Credit Note ${record.creditNoteNumber || target?.creditNoteNumber || ''} updated.`
    );
  };

  const deleteSupplierCredit = (id: string) => {
    const target = supplierCredits.find((cn) => cn.id === id);
    requestSuperAdminSingleDelete(
      {
        recordType: 'supplier_credit',
        recordId: id,
        recordTitle: target
          ? `${target.creditNoteNumber} — ${target.supplierName}`
          : id,
        recordSubtitle: target
          ? `Date: ${target.date} · Credit: ${companyProfile.currency} ${(target.amount ?? 0).toLocaleString()}`
          : undefined,
      },
      () => {
        captureLedgerUndoCheckpoint(
          `Delete Credit Note ${target?.creditNoteNumber || id}`
        );
        setSupplierCredits((prev) => prev.filter((cn) => cn.id !== id));
        addAuditLog({
          action: 'DELETE',
          module: 'SupplierCredit',
          entityId: target?.creditNoteNumber || id,
          summary: `Super Admin verified & deleted supplier credit note ${target?.creditNoteNumber || id}`,
          details: `Supplier: ${target?.supplierName || '-'} · Amount: ${companyProfile.currency} ${(target?.amount ?? 0).toLocaleString()}`,
        });
        showToast('Supplier credit note deleted. Click Undo to restore.');
      }
    );
  };

  const batchDeleteSupplierCredits = (ids: string[]): number => {
    if (!ids || ids.length === 0) return 0;
    const { remaining, deleted, deletedCount } = filterRecordsAfterBatchDelete(
      supplierCredits,
      ids
    );
    if (deletedCount === 0) return 0;

    captureLedgerUndoCheckpoint(`Delete ${deletedCount} Credit Note(s)`);
    setSupplierCredits(remaining);
    addAuditLog({
      action: 'DELETE',
      module: 'SupplierCredit',
      entityId: `BATCH-CN-DEL-${deletedCount}`,
      summary: `Batch deleted ${deletedCount} supplier credit note(s)`,
      details: `Credit Notes: ${deleted.map((d) => d.creditNoteNumber).slice(0, 6).join(', ')}`,
    });
    showToast(`Deleted ${deletedCount} supplier credit note(s). Click Undo to restore.`);
    return deletedCount;
  };

  const addMortality = (record: Omit<MortalityRecord, 'id' | 'createdAt'>): string => {
    const newId = generateRecordId('mort');
    const newRecord: MortalityRecord = {
      ...record,
      id: newId,
      createdAt: new Date().toISOString(),
    };

    if (isClientOffline()) {
      queueOfflineDataAction(
        createOfflineSyncAction({
          entity: 'mortality',
          operation: 'create',
          recordId: newId,
          label: newRecord.species,
          summary: `${newRecord.quantityKg} KG · ${newRecord.cause || 'Mortality Log'}`,
          payload: newRecord,
        })
      );
      showToast(
        `Offline: Mortality log (${newRecord.quantityKg} KG ${newRecord.species}) queued in Service Worker Background Sync.`
      );
      return newId;
    }

    setMortalities((prev) => [newRecord, ...prev]);
    addAuditLog({
      action: 'CREATE',
      module: 'Mortality',
      entityId: newId,
      summary: `Logged mortality of ${newRecord.quantityKg} KG for ${newRecord.species}`,
      details: `Cause: ${newRecord.cause || 'Unspecified'} · Date: ${newRecord.date}`,
    });
    showToast(
      `Recorded mortality of ${newRecord.quantityKg} KG for ${newRecord.species}. Stock adjustment applied.`
    );
    return newId;
  };

  const updateMortality = (id: string, record: Partial<MortalityRecord>) => {
    const target = mortalities.find((m) => m.id === id);
    setMortalities((prev) =>
      prev.map((m) => (m.id === id ? { ...m, ...record } : m))
    );
    addAuditLog({
      action: 'UPDATE',
      module: 'Mortality',
      entityId: id,
      summary: `Updated mortality log for ${record.species || target?.species || id}`,
      details: `Quantity: ${record.quantityKg ?? target?.quantityKg ?? 0} KG`,
    });
    showToast('Updated mortality record and recalculated inventory stock.');
  };

  const deleteMortality = (id: string) => {
    const target = mortalities.find((m) => m.id === id);
    requestSuperAdminSingleDelete(
      {
        recordType: 'mortality',
        recordId: id,
        recordTitle: target
          ? `${target.species} (${target.quantityKg} KG)`
          : id,
        recordSubtitle: target
          ? `Date: ${target.date} · Cause: ${target.cause || 'Unspecified'}`
          : undefined,
      },
      () => {
        captureLedgerUndoCheckpoint(
          `Delete Mortality Log (${target?.species || id})`
        );
        setMortalities((prev) => prev.filter((m) => m.id !== id));
        addAuditLog({
          action: 'DELETE',
          module: 'Mortality',
          entityId: id,
          summary: `Super Admin verified & deleted mortality record (${target?.quantityKg || 0} KG · ${target?.species || id})`,
        });
        showToast('Deleted mortality record. Click Undo to restore.');
      }
    );
  };

  const addBusinessDocument = (
    record: Omit<BusinessDocumentRecord, 'id' | 'createdAt'>
  ): string => {
    const newId = generateRecordId('bdoc');
    const newDoc: BusinessDocumentRecord = {
      ...record,
      id: newId,
      createdAt: new Date().toISOString(),
    };
    setBusinessDocuments((prev) => [newDoc, ...prev]);
    addAuditLog({
      action: 'CREATE',
      module: 'BusinessDocument',
      entityId: newId,
      summary: `Tracked compliance document "${newDoc.title}" (${newDoc.category}) expiring ${newDoc.expiryDate}`,
      details: newDoc.referenceNumber ? `Ref: ${newDoc.referenceNumber}` : undefined,
    });
    showToast(`Added "${newDoc.title}" (Expires ${newDoc.expiryDate}) to document expiry monitor.`);
    return newId;
  };

  const updateBusinessDocument = (
    id: string,
    record: Partial<BusinessDocumentRecord>
  ) => {
    const target = businessDocuments.find((d) => d.id === id);
    setBusinessDocuments((prev) =>
      prev.map((d) => (d.id === id ? { ...d, ...record } : d))
    );
    addAuditLog({
      action: 'UPDATE',
      module: 'BusinessDocument',
      entityId: id,
      summary: `Updated compliance document "${record.title || target?.title || id}"`,
      details: record.expiryDate ? `New Expiry Date: ${record.expiryDate}` : undefined,
    });
    showToast(
      record.expiryDate
        ? `Updated expiry for "${record.title || target?.title || 'Document'}" to ${record.expiryDate}.`
        : 'Updated tracked document details.'
    );
  };

  const deleteBusinessDocument = (id: string) => {
    const target = businessDocuments.find((d) => d.id === id);
    captureLedgerUndoCheckpoint(`Delete Document "${target?.title || id}"`);
    setBusinessDocuments((prev) => prev.filter((d) => d.id !== id));
    addAuditLog({
      action: 'DELETE',
      module: 'BusinessDocument',
      entityId: id,
      summary: `Removed tracked compliance document "${target?.title || id}"`,
    });
    showToast(`Removed "${target?.title || 'Document'}". Click Undo to restore.`);
  };

  // Print modal & Global View Table PDF Export (lazy on-demand report generation)
  const [isExportingGlobalPdf, setIsExportingGlobalPdf] = useState<boolean>(false);
  const [lastExportedPdfFilename, setLastExportedPdfFilename] = useState<string | null>(null);
  const [globalExportReportSnapshot, setGlobalExportReportSnapshot] =
    useState<GlobalViewTableReport | null>(null);

  // Sequential Print All Active Sheets state & pending DOM-settled trigger
  const [printAllSequence, setPrintAllSequence] = useState<PrintAllSequenceState>(() =>
    createIdlePrintAllState()
  );
  const [pendingPrintAllTarget, setPendingPrintAllTarget] = useState<{
    stepIndex: number;
    tabId: ActiveTab;
  } | null>(null);
  const printAllSequenceRef = useRef(printAllSequence);
  printAllSequenceRef.current = printAllSequence;

  const latestReportInputsRef = useRef({
    companyProfile,
    purchases,
    packings,
    payments,
    otherCosts,
    partnerDeposits,
    partnerWithdrawals,
    profitDistributions,
    balanceIncomes,
    supplierCredits,
    packingDraft,
    dropdownOptions,
  });
  latestReportInputsRef.current = {
    companyProfile,
    purchases,
    packings,
    payments,
    otherCosts,
    partnerDeposits,
    partnerWithdrawals,
    profitDistributions,
    balanceIncomes,
    supplierCredits,
    packingDraft,
    dropdownOptions,
  };

  const openPrintModal = useCallback((modal: Omit<PrintModalData, 'isOpen'>) => {
    setPrintModalData({
      ...modal,
      isOpen: true,
    });
  }, []);

  const stopPrintAllActiveSheets = useCallback(
    (options?: {
      restoreOriginTab?: boolean;
      closeModal?: boolean;
      reason?: 'stopped' | 'completed';
    }) => {
      const prevSeq = printAllSequenceRef.current;
      const idleState = stopPrintAllSequence(prevSeq);
      printAllSequenceRef.current = idleState;
      setPendingPrintAllTarget(null);
      setPrintAllSequence(idleState);

      if (options?.closeModal !== false) {
        setPrintModalData((prev) => ({ ...prev, isOpen: false }));
      }

      if (
        options?.restoreOriginTab !== false &&
        prevSeq.originTab &&
        canUserAccessTab(currentUserRef.current, prevSeq.originTab)
      ) {
        setActiveTab(prevSeq.originTab);
      }

      if (prevSeq.isActive) {
        const triggered = prevSeq.triggeredSheetIds.length;
        const total = prevSeq.queue.length;
        if (options?.reason === 'completed' || prevSeq.completedAll) {
          showToast(`Print All Active Sheets completed (${triggered}/${total} sheets previewed).`);
        } else {
          showToast(
            `Print All sequence stopped after previewing ${triggered} of ${total} active sheet(s).`
          );
        }
      }
    },
    []
  );

  const closePrintModal = useCallback(() => {
    if (printAllSequenceRef.current.isActive) {
      stopPrintAllActiveSheets({
        closeModal: true,
        restoreOriginTab: true,
        reason: printAllSequenceRef.current.completedAll ? 'completed' : 'stopped',
      });
      return;
    }
    setPrintModalData((prev) => ({ ...prev, isOpen: false }));
  }, [stopPrintAllActiveSheets]);

  const openPreviewModalForSettledTab = useCallback(
    (targetTab: ActiveTab) => {
      const inputs = latestReportInputsRef.current;
      const mainEl =
        typeof document !== 'undefined'
          ? (document.querySelector('main') as HTMLElement | null)
          : null;
      const extractedDomTables = extractLiveDomTablesFromContainer(mainEl);

      const freshReport = buildGlobalViewTableReport({
        activeTab: targetTab,
        companyProfile: inputs.companyProfile,
        purchases: inputs.purchases,
        packings: inputs.packings,
        payments: inputs.payments,
        otherCosts: inputs.otherCosts,
        partnerDeposits: inputs.partnerDeposits,
        partnerWithdrawals: inputs.partnerWithdrawals,
        profitDistributions: inputs.profitDistributions,
        balanceIncomes: inputs.balanceIncomes,
        supplierCredits: inputs.supplierCredits,
        packingDraft: inputs.packingDraft,
        dropdownOptions: inputs.dropdownOptions,
        domTables: extractedDomTables,
      });

      if (targetTab === 'exporter_payment_slip' && freshReport.exporterSlipPayload) {
        openPrintModal({
          type: 'exporter_payment_slip',
          title: freshReport.documentTitle,
          data: freshReport.exporterSlipPayload,
          items: freshReport.exporterSlipPayload.rows,
        });
      } else {
        openPrintModal({
          type: 'global_view_table',
          title: freshReport.documentTitle,
          data: freshReport,
        });
      }
    },
    [openPrintModal]
  );

  const startPrintAllActiveSheets = useCallback(
    (options?: { autoPlay?: boolean; autoDelayMs?: number }) => {
      if (printAllSequenceRef.current.isActive) {
        return;
      }
      const allSheets = buildWorkbookSheets({
        purchasesCount: purchasesRef.current.length,
        packingsCount: packingsRef.current.length,
        paymentsCount: paymentsRef.current.length,
        auditLogsCount: auditLogs.length,
      });
      const visibleSheets = resolvePrintableActiveSheets(allSheets, (tabId) =>
        canUserAccessTab(currentUserRef.current, tabId)
      );

      if (visibleSheets.length === 0) {
        showToast('No visible workbook sheets are available to preview in this session.');
        return;
      }

      const nextSequence = startPrintAllSequence(visibleSheets, activeTab, options);
      printAllSequenceRef.current = nextSequence;
      setPrintAllSequence(nextSequence);
      const firstSheet = nextSequence.queue[0];
      setPendingPrintAllTarget({ stepIndex: 0, tabId: firstSheet.id });
      setActiveTab(firstSheet.id);
      showToast(
        `Starting Print All Active Sheets (${visibleSheets.length} visible sheet${
          visibleSheets.length === 1 ? '' : 's'
        } in session)...`
      );
    },
    [activeTab, auditLogs.length]
  );

  const nextPrintAllSheet = useCallback(() => {
    const currentSeq = printAllSequenceRef.current;
    if (!currentSeq.isActive) return;

    const { nextState, reachedEnd } = advancePrintAllSequence(currentSeq);
    if (reachedEnd) {
      stopPrintAllActiveSheets({
        closeModal: true,
        restoreOriginTab: true,
        reason: 'completed',
      });
      return;
    }

    const nextSheet = nextState.queue[nextState.currentIndex];
    setPrintAllSequence(nextState);
    setPendingPrintAllTarget({
      stepIndex: nextState.currentIndex,
      tabId: nextSheet.id,
    });
    setActiveTab(nextSheet.id);
  }, [stopPrintAllActiveSheets]);

  const prevPrintAllSheet = useCallback(() => {
    const currentSeq = printAllSequenceRef.current;
    if (!currentSeq.isActive || currentSeq.currentIndex <= 0) return;

    const prevState = stepBackPrintAllSequence(currentSeq);
    const prevSheet = prevState.queue[prevState.currentIndex];
    setPrintAllSequence(prevState);
    setPendingPrintAllTarget({
      stepIndex: prevState.currentIndex,
      tabId: prevSheet.id,
    });
    setActiveTab(prevSheet.id);
  }, []);

  const jumpToPrintAllSheet = useCallback((targetIndex: number) => {
    const currentSeq = printAllSequenceRef.current;
    if (!currentSeq.isActive) return;

    const nextState = jumpPrintAllSequence(currentSeq, targetIndex);
    const targetSheet = nextState.queue[nextState.currentIndex];
    if (!targetSheet) return;
    setPrintAllSequence(nextState);
    setPendingPrintAllTarget({
      stepIndex: nextState.currentIndex,
      tabId: targetSheet.id,
    });
    setActiveTab(targetSheet.id);
  }, []);

  const togglePrintAllAutoPlay = useCallback((explicitAutoPlay?: boolean) => {
    setPrintAllSequence((prev) => {
      if (!prev.isActive) return prev;
      const desired =
        typeof explicitAutoPlay === 'boolean' ? explicitAutoPlay : !prev.isAutoPlaying;
      return setPrintAllAutoPlay(prev, desired);
    });
  }, []);

  // Trigger print preview for the target active sheet once React renders <main> for activeTab
  useEffect(() => {
    if (!pendingPrintAllTarget) return;
    if (activeTab !== pendingPrintAllTarget.tabId) return;

    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;
    const { stepIndex, tabId } = pendingPrintAllTarget;

    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (cancelled) return;
        openPreviewModalForSettledTab(tabId);
        setPrintAllSequence((prev) => markPrintAllStepTriggered(prev, stepIndex));
        setPendingPrintAllTarget(null);
      });
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [activeTab, openPreviewModalForSettledTab, pendingPrintAllTarget]);

  // Sequential Auto-Advance timer when Auto-Play is active during Print All Active Sheets
  useEffect(() => {
    if (
      !printAllSequence.isActive ||
      !printAllSequence.isAutoPlaying ||
      !printModalData.isOpen ||
      pendingPrintAllTarget !== null
    ) {
      return;
    }

    const isAtFinalSheet =
      printAllSequence.currentIndex >= printAllSequence.queue.length - 1;

    if (isAtFinalSheet) {
      setPrintAllSequence((prev) =>
        prev.isActive
          ? { ...prev, isAutoPlaying: false, completedAll: true }
          : prev
      );
      showToast(
        `Sequential preview complete: all ${printAllSequence.queue.length} visible sheets triggered.`
      );
      return;
    }

    const timer = window.setTimeout(() => {
      nextPrintAllSheet();
    }, printAllSequence.autoDelayMs);

    return () => window.clearTimeout(timer);
  }, [
    printAllSequence.isActive,
    printAllSequence.isAutoPlaying,
    printAllSequence.currentIndex,
    printAllSequence.queue.length,
    printAllSequence.autoDelayMs,
    printModalData.isOpen,
    pendingPrintAllTarget,
    nextPrintAllSheet,
  ]);

  const exportCurrentViewToPdf = async (options?: {
    openPreviewOnly?: boolean;
  }): Promise<boolean> => {
    const mainEl =
      typeof document !== 'undefined'
        ? (document.querySelector('main') as HTMLElement | null)
        : null;
    const extractedDomTables = extractLiveDomTablesFromContainer(mainEl);

    const freshReport = buildGlobalViewTableReport({
      activeTab,
      companyProfile,
      purchases,
      packings,
      payments,
      otherCosts,
      partnerDeposits,
      partnerWithdrawals,
      profitDistributions,
      balanceIncomes,
      supplierCredits,
      packingDraft,
      dropdownOptions,
      domTables: extractedDomTables,
    });

    if (options?.openPreviewOnly) {
      if (activeTab === 'exporter_payment_slip' && freshReport.exporterSlipPayload) {
        openPrintModal({
          type: 'exporter_payment_slip',
          title: freshReport.documentTitle,
          data: freshReport.exporterSlipPayload,
          items: freshReport.exporterSlipPayload.rows,
        });
      } else {
        openPrintModal({
          type: 'global_view_table',
          title: freshReport.documentTitle,
          data: freshReport,
        });
      }
      return true;
    }

    setGlobalExportReportSnapshot(freshReport);
    setIsExportingGlobalPdf(true);
    try {
      // Yield a single animation frame so #global-printable-document paints cleanly without fixed delay
      await yieldForDomFrame();
      const targetElementId = printModalData.isOpen
        ? 'printable-document'
        : 'global-printable-document';
      const success = await exportElementToPdf(targetElementId, freshReport.filename);
      if (success) {
        setLastExportedPdfFilename(freshReport.filename);
        showToast(`PDF downloaded: ${freshReport.filename}`);
        return true;
      } else {
        showToast('Error generating PDF for current view.');
        return false;
      }
    } catch (err) {
      console.error('Global PDF export failed:', err);
      showToast('Error generating PDF for current view.');
      return false;
    } finally {
      setIsExportingGlobalPdf(false);
      setGlobalExportReportSnapshot(null);
    }
  };

  // Super Admin Password & Protected Clear Operations
  const updateSuperAdminPassword = (
    currentPasswordInput: string,
    newPassword: string,
    confirmPassword: string
  ): { valid: boolean; error?: string } => {
    const check = validateSuperAdminPasswordChange(
      currentPasswordInput,
      newPassword,
      confirmPassword,
      superAdminPassword
    );
    if (!check.valid || !check.normalizedNewPassword) {
      return { valid: false, error: check.error };
    }
    setSuperAdminPassword(check.normalizedNewPassword);
    try {
      serverStorage.setItem(STORAGE_KEYS.SUPER_ADMIN_PASSWORD, check.normalizedNewPassword);
      const members = loadInitialTeamMembers();
      const updatedMembers = members.map((m) =>
        m.isRoot || m.role === 'Super Admin'
          ? { ...m, password: check.normalizedNewPassword }
          : m
      );
      serverStorage.setItem(TEAM_MEMBERS_STORAGE_KEY, JSON.stringify(updatedMembers));
      void flushPendingServerWrites(false);
    } catch {
      // Ignore storage error
    }
    showToast('Super Admin password updated successfully.');
    return { valid: true };
  };

  const resetAccountPasswordViaEmail = (
    account: RegisteredAccountMatch,
    newPassword: string,
    confirmPassword: string
  ): { valid: boolean; error?: string } => {
    const check = validatePasswordResetNewPassword(newPassword, confirmPassword);
    if (!check.valid || !check.normalizedPassword) {
      return { valid: false, error: check.error };
    }

    const currentMembers = loadInitialTeamMembers();
    const applied = applyResetPasswordToTeamMembers(
      currentMembers,
      account,
      check.normalizedPassword
    );

    try {
      serverStorage.setItem(TEAM_MEMBERS_STORAGE_KEY, JSON.stringify(applied.updatedMembers));
      if (applied.shouldUpdateSuperAdminPassword) {
        setSuperAdminPassword(check.normalizedPassword);
        serverStorage.setItem(STORAGE_KEYS.SUPER_ADMIN_PASSWORD, check.normalizedPassword);
      }
      void flushPendingServerWrites(false);
    } catch {
      // Ignore storage error
    }

    addAuditLog({
      action: 'AUTH',
      module: 'Authentication',
      entityId: 'FORGET-PASSWORD-RESET',
      summary: `Password reset via Email Confirmation for "${account.displayName}" (${account.email})`,
      details: `Account: @${account.username} · Verified email confirmation`,
      actor: `${account.displayName} (${account.role})`,
    });

    showToast(`Password reset successfully for ${account.email}.`);
    return { valid: true };
  };

  const resetSuperAdminPasswordToDefault = () => {
    setSuperAdminPassword(DEFAULT_SUPER_ADMIN_PASSWORD);
    try {
      serverStorage.setItem(STORAGE_KEYS.SUPER_ADMIN_PASSWORD, DEFAULT_SUPER_ADMIN_PASSWORD);
      void flushPendingServerWrites(false);
    } catch {
      // Ignore storage error
    }
    addAuditLog({
      action: 'UPDATE',
      module: 'Settings',
      entityId: 'SUPER-ADMIN-PASSWORD',
      summary:
        'Admin login & Super Admin password reset to default (admin123) via Forgot Password recovery.',
    });
    showToast('Password reset to default: admin123');
  };

  const executeUnconditionalClearAll = () => {
    mutatedCollectionsRef.current = {
      purchases: true,
      packings: true,
      payments: true,
      otherCosts: true,
    };
    purchasesRef.current = [];
    packingsRef.current = [];
    paymentsRef.current = [];
    otherCostsRef.current = [];
    setPurchases([]);
    setPackings([]);
    setPayments([]);
    setOtherCosts([]);
    setPartnerDeposits([]);
    setPartnerWithdrawals([]);
    setProfitDistributions([]);
    setPartnerNotifications([]);
    setBalanceIncomes([]);
    setRecurringExpenses([]);
    setSupplierCredits([]);
    setMortalities([]);
    setEditingPackingId(null);
    setEditingPurchaseId(null);
    const freshDraft = createInitialPackingDraft(0);
    setPackingDraft(freshDraft);
    try {
      ensureWipeMigrationFlag(serverStorage);
      serverStorage.removeItem(getOverflowMarkerKey(STORAGE_KEYS.PURCHASES));
      serverStorage.removeItem(getOverflowMarkerKey(STORAGE_KEYS.PACKINGS));
      serverStorage.removeItem(getOverflowMarkerKey(STORAGE_KEYS.PAYMENTS));
      serverStorage.removeItem(getOverflowMarkerKey(STORAGE_KEYS.OTHER_COSTS));
      serverStorage.setItem(STORAGE_KEYS.PURCHASES, JSON.stringify([]));
      serverStorage.setItem(STORAGE_KEYS.PACKINGS, JSON.stringify([]));
      serverStorage.setItem(STORAGE_KEYS.PAYMENTS, JSON.stringify([]));
      serverStorage.setItem(STORAGE_KEYS.OTHER_COSTS, JSON.stringify([]));
      serverStorage.setItem(STORAGE_KEYS.PARTNER_DEPOSITS, JSON.stringify([]));
      serverStorage.setItem(STORAGE_KEYS.PARTNER_WITHDRAWALS, JSON.stringify([]));
      serverStorage.setItem(STORAGE_KEYS.PROFIT_DISTRIBUTIONS, JSON.stringify([]));
      serverStorage.setItem(STORAGE_KEYS.PARTNER_NOTIFICATIONS, JSON.stringify([]));
      serverStorage.setItem(STORAGE_KEYS.BALANCE_INCOMES, JSON.stringify([]));
      serverStorage.setItem(STORAGE_KEYS.RECURRING_EXPENSES, JSON.stringify([]));
      serverStorage.setItem(STORAGE_KEYS.SUPPLIER_CREDITS, JSON.stringify([]));
      serverStorage.setItem(STORAGE_KEYS.MORTALITIES, JSON.stringify([]));
      serverStorage.setItem(STORAGE_KEYS.PACKING_DRAFT, JSON.stringify(freshDraft));
      const keysToClear = [
        'zsb_purchases_v1',
        'zsb_purchases_v2',
        'zsb_purchases_v3',
        'zsb_purchases_v4',
        'zsb_purchases_v5',
        'zsb_purchases_v6',
        'zsb_packings_v1',
        'zsb_packings_v2',
        'zsb_packings_v3',
        'zsb_packings_v4',
        'zsb_packings_v5',
        'zsb_packings_v6',
        'zsb_packing_draft_v1',
        'zsb_packing_draft_v2',
        'zsb_packing_draft_v3',
        'zsb_packing_draft_v4',
        'zsb_packing_draft_v5',
        'zsb_packing_draft_v6',
        'zsb_payments_v1',
        'zsb_payments_v2',
        'zsb_payments_v3',
        'zsb_payments_v4',
        'zsb_payments_v5',
        'zsb_payments_v6',
        'zsb_other_costs_v1',
        'zsb_other_costs_v2',
        'zsb_other_costs_v3',
        'zsb_other_costs_v4',
        'zsb_other_costs_v5',
        'zsb_other_costs_v6',
        'zsb_supplier_credits_v1',
        'zsb_supplier_credits_v2',
        'zsb_supplier_credits_v3',
        'zsb_supplier_credits_v4',
        'zsb_mortalities_v1',
        'zsb_mortalities_v2',
        'zsb_mortalities_v3',
        'zsb_mortalities_v4',
        'zsb_awb_row_overrides_v1',
        'zsb_awb_custom_rows_v1',
        'zsb_frb_row_overrides_v1',
        'zsb_frb_custom_rows_v1',
        'zsb_exporter_slip_custom_rows_v1',
        'zsb_exporter_slip_custom_rows_v2',
        'zsb_exporter_slip_custom_rows_v3',
      ];
      keysToClear.forEach((k) => serverStorage.removeItem(k));
      void flushPendingServerWrites(false);
      window.dispatchEvent(new CustomEvent('zsb-clear-all-db'));
    } catch (e) {
      console.error(e);
    }
  };

  const createSnapshot = (
    label?: string,
    notes?: string,
    trigger: SnapshotTrigger = 'manual'
  ): DatabaseSnapshot => {
    const newSnap = createDatabaseSnapshot(
      {
        purchases,
        packings,
        payments,
        otherCosts,
        partnerDeposits,
        partnerWithdrawals,
        profitDistributions,
        balanceIncomes,
        companyProfile,
        dropdownOptions,
        packingDraft,
      },
      {
        label,
        notes,
        trigger,
      }
    );
    setSnapshots((prev) => {
      const updated = appendSnapshotWithRetention(prev, newSnap);
      try {
        serverStorage.setItem(STORAGE_KEYS.SNAPSHOTS, JSON.stringify(updated));
      } catch (e) {
        console.error(e);
      }
      return updated;
    });
    if (trigger === 'manual') {
      showToast(
        `Database Snapshot "${newSnap.label}" saved (${newSnap.recordCounts.totalRecords} records).`
      );
    }
    return newSnap;
  };

  const applySnapshotPayloadToState = (
    snap: DatabaseSnapshot,
    includeSettings: boolean = true
  ) => {
    const p = snap.payload;
    const nextPurchases = deduplicateRecords(p.purchases || [], 'pur');
    const nextPackings = ensurePackingSerialNumbers(deduplicateRecords(p.packings || [], 'pkg'));
    const nextPayments = deduplicateRecords(p.payments || [], 'pay');
    const nextOtherCosts = deduplicateRecords(p.otherCosts || [], 'cost');
    const nextDraft = p.packingDraft || createInitialPackingDraft(nextPackings.length);

    setPurchases(nextPurchases);
    setPackings(nextPackings);
    setPayments(nextPayments);
    setOtherCosts(nextOtherCosts);
    if (Array.isArray(p.partnerDeposits)) {
      const nextPartnerDeposits = deduplicateRecords(p.partnerDeposits, 'pdep');
      setPartnerDeposits(nextPartnerDeposits);
      try {
        serverStorage.setItem(STORAGE_KEYS.PARTNER_DEPOSITS, JSON.stringify(nextPartnerDeposits));
      } catch (e) {
        console.error(e);
      }
    }
    if (Array.isArray(p.partnerWithdrawals)) {
      const nextPartnerWithdrawals = deduplicateRecords(p.partnerWithdrawals, 'pwdr');
      setPartnerWithdrawals(nextPartnerWithdrawals);
      try {
        serverStorage.setItem(
          STORAGE_KEYS.PARTNER_WITHDRAWALS,
          JSON.stringify(nextPartnerWithdrawals)
        );
      } catch (e) {
        console.error(e);
      }
    }
    if (Array.isArray(p.profitDistributions)) {
      const nextProfitDistributions = deduplicateRecords(p.profitDistributions, 'pdist');
      setProfitDistributions(nextProfitDistributions);
      try {
        serverStorage.setItem(
          STORAGE_KEYS.PROFIT_DISTRIBUTIONS,
          JSON.stringify(nextProfitDistributions)
        );
      } catch (e) {
        console.error(e);
      }
    }
    if (Array.isArray(p.balanceIncomes)) {
      const nextBalanceIncomes = deduplicateRecords(p.balanceIncomes, 'inc');
      setBalanceIncomes(nextBalanceIncomes);
      try {
        serverStorage.setItem(STORAGE_KEYS.BALANCE_INCOMES, JSON.stringify(nextBalanceIncomes));
      } catch (e) {
        console.error(e);
      }
    }
    setPackingDraft(nextDraft);
    setEditingPurchaseId(null);
    setEditingPackingId(null);

    mutatedCollectionsRef.current = {
      purchases: true,
      packings: true,
      payments: true,
      otherCosts: true,
    };
    purchasesRef.current = nextPurchases;
    packingsRef.current = nextPackings;
    paymentsRef.current = nextPayments;
    otherCostsRef.current = nextOtherCosts;
    lastWrittenRefMap.current.set(STORAGE_KEYS.PURCHASES, nextPurchases);
    lastWrittenRefMap.current.set(STORAGE_KEYS.PACKINGS, nextPackings);
    lastWrittenRefMap.current.set(STORAGE_KEYS.PAYMENTS, nextPayments);
    lastWrittenRefMap.current.set(STORAGE_KEYS.OTHER_COSTS, nextOtherCosts);

    void persistCoreCollection(
      'purchases',
      STORAGE_KEYS.PURCHASES,
      DB_STORE_NAMES.PURCHASES,
      nextPurchases,
      { markMutated: true }
    );
    void persistCoreCollection(
      'packings',
      STORAGE_KEYS.PACKINGS,
      DB_STORE_NAMES.PACKINGS,
      nextPackings,
      { markMutated: true }
    );
    void persistCoreCollection(
      'payments',
      STORAGE_KEYS.PAYMENTS,
      DB_STORE_NAMES.PAYMENTS,
      nextPayments,
      { markMutated: true }
    );
    void persistCoreCollection(
      'otherCosts',
      STORAGE_KEYS.OTHER_COSTS,
      DB_STORE_NAMES.OTHER_COSTS,
      nextOtherCosts,
      { markMutated: true }
    );
    try {
      serverStorage.setItem(STORAGE_KEYS.PACKING_DRAFT, JSON.stringify(nextDraft));
    } catch (e) {
      console.error(e);
    }

    if (includeSettings) {
      if (p.companyProfile) {
        setCompanyProfile(p.companyProfile);
        try {
          serverStorage.setItem(STORAGE_KEYS.PROFILE, JSON.stringify(p.companyProfile));
        } catch (e) {
          console.error(e);
        }
      }
      if (p.dropdownOptions) {
        const mergedDropdowns: DropdownOptions = {
          ...initialDropdownOptions,
          ...p.dropdownOptions,
          documentsHolders: Array.isArray(p.dropdownOptions.documentsHolders)
            ? p.dropdownOptions.documentsHolders
            : initialDropdownOptions.documentsHolders,
        };
        setDropdownOptions(mergedDropdowns);
        try {
          serverStorage.setItem(STORAGE_KEYS.DROPDOWNS, JSON.stringify(mergedDropdowns));
        } catch (e) {
          console.error(e);
        }
      }
    }
    void flushPendingServerWrites(false);
  };

  const restoreSnapshot = (
    snapshotId: string,
    options?: { includeSettings?: boolean; createPreRestoreBackup?: boolean }
  ): boolean => {
    const target = snapshots.find((s) => s.id === snapshotId);
    if (!target) {
      showToast('Snapshot not found in server archive.');
      return false;
    }

    const currentTotal =
      purchases.length + packings.length + payments.length + otherCosts.length;
    if (options?.createPreRestoreBackup && currentTotal > 0) {
      createSnapshot(
        `Auto Backup Before Restoring "${target.label}"`,
        `Automatically captured ${currentTotal} records before restoring snapshot ${target.id}.`,
        'auto_pre_restore'
      );
    }

    applySnapshotPayloadToState(target, options?.includeSettings ?? true);
    showToast(
      `Restored "${target.label}" (${target.recordCounts.totalRecords} records recovered).`
    );
    return true;
  };

  const deleteSnapshot = (snapshotId: string) => {
    const target = snapshots.find((s) => s.id === snapshotId);
    requestSuperAdminSingleDelete(
      {
        recordType: 'snapshot',
        recordId: snapshotId,
        recordTitle: target ? target.label : snapshotId,
        recordSubtitle: target
          ? `Created: ${target.createdAt.slice(0, 10)} · ${target.recordCounts.totalRecords} records`
          : undefined,
      },
      () => {
        setSnapshots((prev) => {
          const updated = prev.filter((s) => s.id !== snapshotId);
          try {
            serverStorage.setItem(STORAGE_KEYS.SNAPSHOTS, JSON.stringify(updated));
          } catch (e) {
            console.error(e);
          }
          return updated;
        });
        showToast('Super Admin verified: Snapshot removed from server archive.');
      }
    );
  };

  const cleanupOldSnapshots = useCallback(
    (options?: {
      maxAgeDays?: number;
      minRetainedCount?: number;
      silent?: boolean;
    }): SnapshotCleanupResult => {
      const result = cleanupExpiredSnapshots(snapshots, {
        maxAgeDays: options?.maxAgeDays,
        minRetainedCount: options?.minRetainedCount,
      });

      if (result.deletedCount > 0) {
        setSnapshots(result.retainedSnapshots);
        try {
          serverStorage.setItem(
            STORAGE_KEYS.SNAPSHOTS,
            JSON.stringify(result.retainedSnapshots)
          );
        } catch (e) {
          console.error(e);
        }

        addAuditLog({
          action: 'DELETE',
          module: 'Database',
          summary: `Snapshot Cleanup Utility purged ${result.deletedCount} snapshot(s) older than ${result.maxAgeDays} days`,
          details: `Freed ${formatStorageBytes(result.reclaimedBytes)} · Retained ${result.retainedCount} recent snapshot(s)`,
        });

        if (!options?.silent) {
          showToast(
            `Snapshot Cleanup: Deleted ${result.deletedCount} snapshot(s) older than ${result.maxAgeDays} days (${formatStorageBytes(result.reclaimedBytes)} freed · ${result.retainedCount} retained).`
          );
        }
      } else if (!options?.silent) {
        showToast(
          result.protectedExpiredCount > 0
            ? `No snapshots deleted: Kept the most recent snapshot (${result.retainedCount} total) to preserve at least 1 recovery checkpoint.`
            : `Storage already optimal: No snapshots older than ${result.maxAgeDays} days found (${result.retainedCount} retained).`
        );
      }

      return result;
    },
    [snapshots, showToast]
  );

  const downloadSnapshotJSON = (snapshotId?: string) => {
    let target = snapshotId ? snapshots.find((s) => s.id === snapshotId) : undefined;
    if (!target) {
      target = createSnapshot(
        `Exported JSON Snapshot (${new Date().toISOString().slice(0, 10)})`,
        'Created via JSON Archive Download',
        'manual'
      );
    }
    const jsonString = serializeSnapshotToJSON(target);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeDate = target.createdAt.slice(0, 10);
    a.download = `ZSB_AQUATICS_SNAPSHOT_${safeDate}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Snapshot JSON archive downloaded (${target.recordCounts.totalRecords} records).`);
  };

  const importSnapshotFromJSON = (
    jsonStr: string,
    autoRestore: boolean = true
  ): SnapshotValidationResult => {
    const validation = validateAndParseSnapshotJSON(jsonStr);
    if (!validation.valid || !validation.snapshot) {
      showToast(validation.error || 'Invalid or corrupted JSON archive.');
      return validation;
    }

    const importedSnap = validation.snapshot;
    setSnapshots((prev) => {
      const updated = appendSnapshotWithRetention(prev, importedSnap);
      try {
        serverStorage.setItem(STORAGE_KEYS.SNAPSHOTS, JSON.stringify(updated));
      } catch (e) {
        console.error(e);
      }
      return updated;
    });

    if (autoRestore) {
      applySnapshotPayloadToState(importedSnap, true);
      showToast(
        `Restored ${importedSnap.recordCounts.totalRecords} records from JSON archive & saved snapshot!`
      );
    } else {
      showToast(
        `Imported snapshot "${importedSnap.label}" (${importedSnap.recordCounts.totalRecords} records) to server archive.`
      );
    }

    return validation;
  };

  const clearRecordsWithSuperAdmin = (
    passwordInput: string,
    scope: ClearRecordsScope = 'all'
  ): { valid: boolean; error?: string } => {
    const verification = verifySuperAdminPassword(passwordInput, superAdminPassword);
    if (!verification.valid) {
      return { valid: false, error: verification.error };
    }

    // Automatically create a safety snapshot before clearing any non-empty records
    const currentTotal =
      purchases.length + packings.length + payments.length + otherCosts.length;
    captureLedgerUndoCheckpoint(`Clear Database (${scope.toUpperCase()})`);
    if (currentTotal > 0) {
      createSnapshot(
        `Auto Safety Snapshot (Before Clear ${scope.toUpperCase()})`,
        `Automatic pre-clear backup of ${currentTotal} records before Super Admin clear (${scope}).`,
        'auto_pre_clear'
      );
    }

    const storage = typeof window !== 'undefined' ? serverStorage : null;
    if (scope === 'purchase') {
      mutatedCollectionsRef.current.purchases = true;
      purchasesRef.current = [];
      lastWrittenRefMap.current.set(STORAGE_KEYS.PURCHASES, []);
      setPurchases([]);
      setEditingPurchaseId(null);
      void clearCollectionDual({
        storageKey: STORAGE_KEYS.PURCHASES,
        storeName: DB_STORE_NAMES.PURCHASES,
        storage,
        saveToIndexedDb: (store, recs) => indexedStorageDriver.saveCollection(store, recs),
      });
      showToast('Super Admin verified: Purchase DB cleared (Safety Snapshot saved).');
    } else if (scope === 'packing') {
      mutatedCollectionsRef.current.packings = true;
      packingsRef.current = [];
      lastWrittenRefMap.current.set(STORAGE_KEYS.PACKINGS, []);
      setPackings([]);
      setEditingPackingId(null);
      const freshDraft = createInitialPackingDraft(0);
      setPackingDraft(freshDraft);
      void clearCollectionDual({
        storageKey: STORAGE_KEYS.PACKINGS,
        storeName: DB_STORE_NAMES.PACKINGS,
        storage,
        saveToIndexedDb: (store, recs) => indexedStorageDriver.saveCollection(store, recs),
      });
      try {
        serverStorage.setItem(STORAGE_KEYS.PACKING_DRAFT, JSON.stringify(freshDraft));
      } catch (e) {
        console.error(e);
      }
      showToast('Super Admin verified: Packing DB cleared (Safety Snapshot saved).');
    } else if (scope === 'payment') {
      mutatedCollectionsRef.current.payments = true;
      paymentsRef.current = [];
      lastWrittenRefMap.current.set(STORAGE_KEYS.PAYMENTS, []);
      setPayments([]);
      void clearCollectionDual({
        storageKey: STORAGE_KEYS.PAYMENTS,
        storeName: DB_STORE_NAMES.PAYMENTS,
        storage,
        saveToIndexedDb: (store, recs) => indexedStorageDriver.saveCollection(store, recs),
      });
      showToast('Super Admin verified: Payment DB cleared (Safety Snapshot saved).');
    } else if (scope === 'other_cost') {
      mutatedCollectionsRef.current.otherCosts = true;
      otherCostsRef.current = [];
      lastWrittenRefMap.current.set(STORAGE_KEYS.OTHER_COSTS, []);
      setOtherCosts([]);
      void clearCollectionDual({
        storageKey: STORAGE_KEYS.OTHER_COSTS,
        storeName: DB_STORE_NAMES.OTHER_COSTS,
        storage,
        saveToIndexedDb: (store, recs) => indexedStorageDriver.saveCollection(store, recs),
      });
      showToast('Super Admin verified: Costing DB cleared (Safety Snapshot saved).');
    } else {
      executeUnconditionalClearAll();
      showToast(
        'Super Admin verified: All database records cleared. A local Safety Snapshot was saved for recovery.'
      );
    }

    addAuditLog({
      action: 'CLEAR',
      module: 'Database',
      entityId: `CLEAR-${scope.toUpperCase()}`,
      summary: `Super Admin cleared database records (scope: ${scope.toUpperCase()})`,
    });

    window.dispatchEvent(new CustomEvent('zsb-records-cleared', { detail: { scope } }));
    return { valid: true };
  };

  // Opens Super Admin password confirmation modal before clearing records
  const clearAllDatabaseRecords = (scope: ClearRecordsScope = 'all') => {
    openSuperAdminClearModal(scope);
  };

  const resetAllData = () => {
    openSuperAdminClearModal('all');
  };

  const exportDatabaseJSON = () => {
    downloadSnapshotJSON();
  };

  const importDatabaseJSON = (jsonStr: string): boolean => {
    const res = importSnapshotFromJSON(jsonStr, true);
    return res.valid;
  };

  const openShipmentDetails = (invoiceNumber: string, shippingMark?: string) => {
    const cleanInv = (invoiceNumber || '').trim();
    const cleanMark = (shippingMark || '').trim();
    const targetRef = cleanInv || cleanMark;
    if (!targetRef) return;

    setFocusedShipmentInvoice(targetRef);
    setPrintModalData((prev) => ({ ...prev, isOpen: false }));
    setActiveTab('packing_db');

    try {
      if (typeof window !== 'undefined' && window.history?.replaceState) {
        const matched = packings.find(
          (p) =>
            p.invoiceNumber.toLowerCase() === cleanInv.toLowerCase() ||
            (cleanMark && p.shippingMark.toLowerCase() === cleanMark.toLowerCase())
        );
        const url = buildShipmentDetailUrl(window.location.origin, {
          id: matched?.id,
          invoiceNumber: cleanInv || matched?.invoiceNumber || '',
          shippingMark: cleanMark || matched?.shippingMark || '',
          packingDate: matched?.packingDate || '',
        });
        const parsedUrl = new URL(url);
        window.history.replaceState({}, '', `${parsedUrl.pathname}${parsedUrl.search}`);
      }
    } catch {
      // ignore URL state update errors
    }

    showToast(`Opened shipment details for ${targetRef} in Packing DB.`);
  };

  const clearFocusedShipment = useCallback(() => {
    setFocusedShipmentInvoice(null);
    try {
      if (typeof window !== 'undefined' && window.history?.replaceState) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch {
      // ignore
    }
  }, []);

  const setSupplierPortalPassword = useCallback(
    async (
      supplierName: string,
      password: string,
      confirmPassword?: string
    ): Promise<{ valid: boolean; error?: string; isUpdate?: boolean }> => {
      if (!currentUser || !canUserAccessTab(currentUser, 'settings')) {
        return {
          valid: false,
          error: 'Only authorized administrators can manage supplier portal passwords.',
        };
      }
      const validation = validateSupplierPortalPasswordInput(supplierName, password);
      if (!validation.valid) {
        return validation;
      }
      if (confirmPassword !== undefined && confirmPassword.trim() !== password.trim()) {
        return {
          valid: false,
          error: 'Password and confirm password do not match.',
        };
      }

      const actorName = currentUser.displayName || currentUser.username || 'Admin';
      const { updatedList, credential, isUpdate } = await upsertSupplierPortalCredential(
        supplierPortalCredentials,
        {
          supplierName,
          password,
          updatedBy: actorName,
          active: true,
        }
      );

      setSupplierPortalCredentials(updatedList);
      addAuditLog({
        action: isUpdate ? 'UPDATE' : 'CREATE',
        module: 'Authentication',
        entityId: credential.supplierName,
        summary: isUpdate
          ? `Updated supplier portal password for ${credential.supplierName}`
          : `Created supplier portal access for ${credential.supplierName}`,
      });
      showToast(
        isUpdate
          ? `Supplier portal password updated for ${credential.supplierName}.`
          : `Supplier portal access enabled for ${credential.supplierName}.`
      );
      return { valid: true, isUpdate };
    },
    [currentUser, supplierPortalCredentials, addAuditLog, showToast]
  );

  const toggleSupplierPortalAccess = useCallback(
    (credentialId: string): { valid: boolean; error?: string } => {
      if (!currentUser || !canUserAccessTab(currentUser, 'settings')) {
        return {
          valid: false,
          error: 'Only authorized administrators can change supplier portal status.',
        };
      }
      const target = supplierPortalCredentials.find((c) => c.id === credentialId);
      if (!target) {
        return { valid: false, error: 'Supplier portal account not found.' };
      }
      const actorName = currentUser.displayName || currentUser.username || 'Admin';
      const nextList = toggleSupplierPortalCredentialStatus(
        supplierPortalCredentials,
        credentialId,
        actorName
      );
      setSupplierPortalCredentials(nextList);
      addAuditLog({
        action: 'UPDATE',
        module: 'Authentication',
        entityId: target.supplierName,
        summary: target.active
          ? `Disabled supplier portal access for ${target.supplierName}`
          : `Enabled supplier portal access for ${target.supplierName}`,
      });
      showToast(
        target.active
          ? `Supplier portal access disabled for ${target.supplierName}.`
          : `Supplier portal access re-enabled for ${target.supplierName}.`
      );
      return { valid: true };
    },
    [currentUser, supplierPortalCredentials, addAuditLog, showToast]
  );

  const deleteSupplierPortalAccess = useCallback(
    (credentialId: string): { valid: boolean; error?: string } => {
      if (!currentUser || !canUserAccessTab(currentUser, 'settings')) {
        return {
          valid: false,
          error: 'Only authorized administrators can remove supplier portal access.',
        };
      }
      const target = supplierPortalCredentials.find((c) => c.id === credentialId);
      if (!target) {
        return { valid: false, error: 'Supplier portal account not found.' };
      }
      const nextList = removeSupplierPortalCredential(supplierPortalCredentials, credentialId);
      setSupplierPortalCredentials(nextList);
      addAuditLog({
        action: 'DELETE',
        module: 'Authentication',
        entityId: target.supplierName,
        summary: `Removed supplier portal credentials for ${target.supplierName}`,
      });
      showToast(`Removed supplier portal access for ${target.supplierName}.`);
      return { valid: true };
    },
    [currentUser, supplierPortalCredentials, addAuditLog, showToast]
  );

  const verifySupplierPortalLogin = useCallback(
    async (
      supplierName: string,
      password: string
    ): Promise<
      SupplierPortalAuthResult & {
        scopedData?: {
          purchases: PurchaseRecord[];
          payments: PaymentRecord[];
          supplierCredits: SupplierCreditRecord[];
          companyProfile?: Partial<CompanyProfile>;
        };
      }
    > => {
      const res = await loginSupplierOnServer(supplierName, password);
      if (!res.valid || !res.session) {
        return {
          valid: false,
          error: res.error || 'Invalid supplier name or password.',
        };
      }
      return {
        valid: true,
        session: res.session,
        scopedData: {
          purchases: Array.isArray(res.purchases) ? res.purchases : [],
          payments: Array.isArray(res.payments) ? res.payments : [],
          supplierCredits: Array.isArray(res.supplierCredits) ? res.supplierCredits : [],
          companyProfile: res.companyProfile,
        },
      };
    },
    []
  );

  const contextValue = useMemo<AppContextType>(
    () => ({
      isAuthenticated,
      currentUser,
      login,
      signup,
      logout,
      auditLogs,
      addAuditLog,
      clearAuditLogs,
      activeTab,
      setActiveTab,
      companyProfile,
      updateCompanyProfile,
      addCompanyPartner,
      removeCompanyPartner,
      setPartnerEmail,
      setPartnerAlertsEnabled,
      dropdownOptions,
      addDropdownItem,
      editDropdownItem,
      deleteDropdownItem,
      resetDropdowns,
      purchases,
      addPurchase,
      updatePurchase,
      deletePurchase,
      batchDeletePurchases,
      batchUpdatePurchasesStatus,
      bulkImportPurchases,
      editingPurchaseId,
      setEditingPurchaseId,
      packings,
      addPacking,
      updatePacking,
      deletePacking,
      batchDeletePackings,
      batchUpdatePackingsStatus,
      bulkImportPackings,
      editingPackingId,
      setEditingPackingId,
      packingDraft,
      setPackingDraft,
      resetPackingDraft,
      payments,
      addPayment,
      updatePayment,
      deletePayment,
      batchDeletePayments,
      batchUpdatePaymentsStatus,
      bulkImportPayments,
      editingPaymentId,
      setEditingPaymentId,
      otherCosts,
      addOtherCost,
      updateOtherCost,
      deleteOtherCost,
      bulkImportOtherCosts,
      partnerDeposits,
      addPartnerDeposit,
      updatePartnerDeposit,
      deletePartnerDeposit,
      partnerWithdrawals,
      addPartnerWithdrawal,
      deletePartnerWithdrawal,
      profitDistributions,
      issueProfitDistribution,
      deleteProfitDistribution,
      partnerNotifications,
      clearPartnerNotifications,
      balanceIncomes,
      addBalanceIncome,
      deleteBalanceIncome,
      recurringExpenses,
      addRecurringExpense,
      toggleRecurringExpenseAutoDeduct,
      deleteRecurringExpense,
      runDueRecurringExpensesNow,
      deductRecurringExpenseNow,
      externalDebts,
      addExternalDebt,
      recordExternalDebtRepayment,
      deleteExternalDebtRepayment,
      deleteExternalDebt,
      supplierCredits,
      addSupplierCredit,
      applySupplierCredit,
      applySupplierCreditsForPayment,
      updateSupplierCredit,
      deleteSupplierCredit,
      batchDeleteSupplierCredits,
      mortalities,
      addMortality,
      updateMortality,
      deleteMortality,
      businessDocuments,
      addBusinessDocument,
      updateBusinessDocument,
      deleteBusinessDocument,
      printModalData,
      openPrintModal,
      closePrintModal,
      globalViewReport: globalExportReportSnapshot,
      isExportingGlobalPdf,
      lastExportedPdfFilename,
      exportCurrentViewToPdf,
      printAllSequence,
      startPrintAllActiveSheets,
      nextPrintAllSheet,
      prevPrintAllSheet,
      jumpToPrintAllSheet,
      togglePrintAllAutoPlay,
      stopPrintAllActiveSheets,
      dataCenterModal,
      openDataCenterModal,
      closeDataCenterModal,
      privateImportDraft,
      savePrivateImportDraft,
      clearPrivateImportDraft,
      superAdminPassword,
      updateSuperAdminPassword,
      resetAccountPasswordViaEmail,
      resetSuperAdminPasswordToDefault,
      superAdminClearModal,
      openSuperAdminClearModal,
      closeSuperAdminClearModal,
      clearRecordsWithSuperAdmin,
      pendingSingleDelete: pendingSingleDeleteState
        ? {
            recordType: pendingSingleDeleteState.recordType,
            recordId: pendingSingleDeleteState.recordId,
            recordTitle: pendingSingleDeleteState.recordTitle,
            recordSubtitle: pendingSingleDeleteState.recordSubtitle,
          }
        : null,
      requestSuperAdminSingleDelete,
      confirmSingleDeleteWithSuperAdmin,
      cancelSingleDelete,
      clearAllDatabaseRecords,
      resetAllData,
      exportDatabaseJSON,
      importDatabaseJSON,
      snapshots,
      snapshotModalOpen,
      openSnapshotModal,
      closeSnapshotModal,
      createSnapshot,
      restoreSnapshot,
      deleteSnapshot,
      cleanupOldSnapshots,
      downloadSnapshotJSON,
      importSnapshotFromJSON,
      triggerManualSync,
      forceSyncNow,
      isLiveSyncEnabled,
      toggleLiveSync,
      showToast,
      canUndo: undoRedoSummary.canUndo,
      canRedo: undoRedoSummary.canRedo,
      undoCount: undoRedoSummary.undoCount,
      redoCount: undoRedoSummary.redoCount,
      nextUndoLabel: undoRedoSummary.nextUndoLabel,
      nextRedoLabel: undoRedoSummary.nextRedoLabel,
      undoLastAction,
      redoLastAction,
      registerUndoableAction,
      focusedShipmentInvoice,
      openShipmentDetails,
      clearFocusedShipment,
      offlineSyncQueue,
      isFlushingOfflineQueue,
      backgroundSyncStatus,
      lastBackgroundSyncAt,
      flushOfflineSyncQueue,
      discardOfflineSyncItem,
      clearOfflineSyncQueue,
      supplierPortalCredentials,
      setSupplierPortalPassword,
      toggleSupplierPortalAccess,
      deleteSupplierPortalAccess,
      verifySupplierPortalLogin,
    }),
    [
      isAuthenticated,
      currentUser,
      auditLogs,
      activeTab,
      companyProfile,
      dropdownOptions,
      purchases,
      editingPurchaseId,
      packings,
      editingPackingId,
      packingDraft,
      payments,
      editingPaymentId,
      otherCosts,
      partnerDeposits,
      partnerWithdrawals,
      profitDistributions,
      partnerNotifications,
      balanceIncomes,
      recurringExpenses,
      externalDebts,
      supplierCredits,
      mortalities,
      businessDocuments,
      printModalData,
      printAllSequence,
      globalExportReportSnapshot,
      isExportingGlobalPdf,
      lastExportedPdfFilename,
      dataCenterModal,
      privateImportDraft,
      superAdminPassword,
      superAdminClearModal,
      pendingSingleDeleteState,
      snapshots,
      snapshotModalOpen,
      isLiveSyncEnabled,
      undoRedoSummary,
      undoLastAction,
      redoLastAction,
      registerUndoableAction,
      focusedShipmentInvoice,
      offlineSyncQueue,
      isFlushingOfflineQueue,
      backgroundSyncStatus,
      lastBackgroundSyncAt,
      flushOfflineSyncQueue,
      discardOfflineSyncItem,
      clearOfflineSyncQueue,
      supplierPortalCredentials,
      setSupplierPortalPassword,
      toggleSupplierPortalAccess,
      deleteSupplierPortalAccess,
      verifySupplierPortalLogin,
    ]
  );

  return (
    <AppContext.Provider value={contextValue}>
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
