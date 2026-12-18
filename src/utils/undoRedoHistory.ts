/**
 * Global Undo & Redo History Manager
 * Tracks both full ledger snapshots (for database row deletions, batch deletes,
 * edits, additions, and clears) and custom reversible form actions (e.g., deleting
 * or clearing line-item rows in entry workbooks).
 */
import {
  BalanceIncomeRecord,
  BusinessDocumentRecord,
  ExternalDebtRecord,
  MortalityRecord,
  OtherCostRecord,
  PackingRecord,
  PartnerDepositRecord,
  PartnerWithdrawalRecord,
  PaymentRecord,
  ProfitDistributionRecord,
  PurchaseRecord,
  RecurringExpenseRecord,
  SupplierCreditRecord,
} from '../types/index.ts';

export const MAX_UNDO_HISTORY = 50;

export interface LedgerUndoSnapshot {
  purchases: PurchaseRecord[];
  packings: PackingRecord[];
  payments: PaymentRecord[];
  otherCosts: OtherCostRecord[];
  supplierCredits: SupplierCreditRecord[];
  mortalities: MortalityRecord[];
  partnerDeposits: PartnerDepositRecord[];
  partnerWithdrawals: PartnerWithdrawalRecord[];
  profitDistributions: ProfitDistributionRecord[];
  balanceIncomes: BalanceIncomeRecord[];
  recurringExpenses: RecurringExpenseRecord[];
  externalDebts: ExternalDebtRecord[];
  businessDocuments: BusinessDocumentRecord[];
}

export interface LedgerUndoEntry {
  id: string;
  kind: 'ledger';
  label: string;
  timestamp: string;
  before: LedgerUndoSnapshot;
  after?: LedgerUndoSnapshot;
}

export interface CustomUndoEntry {
  id: string;
  kind: 'custom';
  label: string;
  timestamp: string;
  undo: () => void;
  redo: () => void;
}

export type UndoHistoryEntry = LedgerUndoEntry | CustomUndoEntry;

export interface UndoRedoStackState {
  past: UndoHistoryEntry[];
  future: UndoHistoryEntry[];
}

export interface UndoRedoSummary {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  nextUndoLabel: string | null;
  nextRedoLabel: string | null;
}

let entrySeq = 0;

function nextHistoryEntryId(): string {
  entrySeq += 1;
  return `hist-${Date.now()}-${entrySeq}`;
}

export function createEmptyUndoRedoState(): UndoRedoStackState {
  return { past: [], future: [] };
}

export function createLedgerUndoEntry(
  label: string,
  before: LedgerUndoSnapshot
): LedgerUndoEntry {
  return {
    id: nextHistoryEntryId(),
    kind: 'ledger',
    label: (label || 'Ledger Change').trim(),
    timestamp: new Date().toISOString(),
    before: { ...before },
  };
}

export function createCustomUndoEntry(input: {
  label: string;
  undo: () => void;
  redo: () => void;
}): CustomUndoEntry {
  return {
    id: nextHistoryEntryId(),
    kind: 'custom',
    label: (input.label || 'Form Change').trim(),
    timestamp: new Date().toISOString(),
    undo: input.undo,
    redo: input.redo,
  };
}

/**
 * Pushes a new reversible entry onto the Undo stack and clears the Redo stack.
 */
export function pushUndoEntry(
  state: UndoRedoStackState,
  entry: UndoHistoryEntry,
  maxEntries: number = MAX_UNDO_HISTORY
): UndoRedoStackState {
  const safeMax = Math.max(1, Math.floor(maxEntries));
  const nextPast = [...state.past, entry];
  const trimmedPast =
    nextPast.length > safeMax
      ? nextPast.slice(nextPast.length - safeMax)
      : nextPast;
  return {
    past: trimmedPast,
    future: [],
  };
}

/**
 * Pops the most recent entry from `past` and pushes a redoable counterpart to `future`.
 */
export function popUndoEntry(
  state: UndoRedoStackState,
  currentLedgerSnapshot: LedgerUndoSnapshot
): {
  nextState: UndoRedoStackState;
  entry: UndoHistoryEntry | null;
} {
  if (state.past.length === 0) {
    return { nextState: state, entry: null };
  }

  const target = state.past[state.past.length - 1];
  const remainingPast = state.past.slice(0, -1);

  const redoEntry: UndoHistoryEntry =
    target.kind === 'ledger'
      ? {
          ...target,
          after: { ...currentLedgerSnapshot },
        }
      : target;

  return {
    nextState: {
      past: remainingPast,
      future: [...state.future, redoEntry],
    },
    entry: target,
  };
}

/**
 * Pops the most recent entry from `future` and pushes an undoable counterpart back to `past`.
 */
export function popRedoEntry(
  state: UndoRedoStackState,
  currentLedgerSnapshot: LedgerUndoSnapshot
): {
  nextState: UndoRedoStackState;
  entry: UndoHistoryEntry | null;
} {
  if (state.future.length === 0) {
    return { nextState: state, entry: null };
  }

  const target = state.future[state.future.length - 1];
  const remainingFuture = state.future.slice(0, -1);

  const undoEntry: UndoHistoryEntry =
    target.kind === 'ledger'
      ? {
          ...target,
          before: { ...currentLedgerSnapshot },
        }
      : target;

  return {
    nextState: {
      past: [...state.past, undoEntry],
      future: remainingFuture,
    },
    entry: target,
  };
}

export function getUndoRedoSummary(state: UndoRedoStackState): UndoRedoSummary {
  const undoCount = state.past.length;
  const redoCount = state.future.length;
  return {
    canUndo: undoCount > 0,
    canRedo: redoCount > 0,
    undoCount,
    redoCount,
    nextUndoLabel: undoCount > 0 ? state.past[undoCount - 1].label : null,
    nextRedoLabel: redoCount > 0 ? state.future[redoCount - 1].label : null,
  };
}
