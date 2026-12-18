import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createCustomUndoEntry,
  createEmptyUndoRedoState,
  createLedgerUndoEntry,
  getUndoRedoSummary,
  LedgerUndoSnapshot,
  popRedoEntry,
  popUndoEntry,
  pushUndoEntry,
} from './undoRedoHistory.ts';
import { resolveGlobalKeyboardShortcut } from './keyboardShortcuts.ts';
import { PurchaseRecord } from '../types/index.ts';

function makeEmptySnapshot(purchases: PurchaseRecord[] = []): LedgerUndoSnapshot {
  return {
    purchases,
    packings: [],
    payments: [],
    otherCosts: [],
    supplierCredits: [],
    mortalities: [],
    partnerDeposits: [],
    partnerWithdrawals: [],
    profitDistributions: [],
    balanceIncomes: [],
    recurringExpenses: [],
    externalDebts: [],
    businessDocuments: [],
  };
}

function makePurchase(id: string, invoiceNumber: string): PurchaseRecord {
  return {
    id,
    invoiceNumber,
    date: '2026-06-10',
    description: 'Khulna Crab Depot',
    contactNumber: '01700000000',
    items: [],
    totalQty: 50,
    totalAmount: 25000,
    previousAmount: 0,
    paidAmount: 0,
    balance: 25000,
    createdAt: '2026-06-10T10:00:00Z',
  };
}

describe('undoRedoHistory', () => {
  it('restores deleted ledger rows on undo and re-deletes them on redo', () => {
    const p1 = makePurchase('p1', 'PUR-001');
    const p2 = makePurchase('p2', 'PUR-002');

    let state = createEmptyUndoRedoState();
    let currentLedger = makeEmptySnapshot([p1, p2]);

    // Delete p2
    state = pushUndoEntry(
      state,
      createLedgerUndoEntry('Delete Purchase PUR-002', currentLedger)
    );
    currentLedger = makeEmptySnapshot([p1]);

    const summaryAfterDelete = getUndoRedoSummary(state);
    assert.equal(summaryAfterDelete.canUndo, true);
    assert.equal(summaryAfterDelete.canRedo, false);
    assert.equal(summaryAfterDelete.undoCount, 1);
    assert.equal(summaryAfterDelete.nextUndoLabel, 'Delete Purchase PUR-002');

    // Undo -> restores p2
    const undoRes = popUndoEntry(state, currentLedger);
    assert.ok(undoRes.entry && undoRes.entry.kind === 'ledger');
    state = undoRes.nextState;
    currentLedger = undoRes.entry.before;

    assert.equal(currentLedger.purchases.length, 2);
    assert.equal(currentLedger.purchases[1].invoiceNumber, 'PUR-002');

    const summaryAfterUndo = getUndoRedoSummary(state);
    assert.equal(summaryAfterUndo.canUndo, false);
    assert.equal(summaryAfterUndo.canRedo, true);
    assert.equal(summaryAfterUndo.redoCount, 1);
    assert.equal(summaryAfterUndo.nextRedoLabel, 'Delete Purchase PUR-002');

    // Redo -> removes p2 again
    const redoRes = popRedoEntry(state, currentLedger);
    assert.ok(redoRes.entry && redoRes.entry.kind === 'ledger' && redoRes.entry.after);
    state = redoRes.nextState;
    currentLedger = redoRes.entry.after;

    assert.equal(currentLedger.purchases.length, 1);
    assert.equal(currentLedger.purchases[0].invoiceNumber, 'PUR-001');
  });

  it('clears redo stack when a new action occurs after undo and caps history length', () => {
    let state = createEmptyUndoRedoState();
    const empty = makeEmptySnapshot([]);

    state = pushUndoEntry(state, createLedgerUndoEntry('Action 1', empty), 2);
    state = pushUndoEntry(state, createLedgerUndoEntry('Action 2', empty), 2);
    state = pushUndoEntry(state, createLedgerUndoEntry('Action 3', empty), 2);

    assert.equal(state.past.length, 2);
    assert.equal(state.past[0].label, 'Action 2');
    assert.equal(state.past[1].label, 'Action 3');

    const undone = popUndoEntry(state, empty);
    state = undone.nextState;
    assert.equal(state.future.length, 1);

    // New mutation wipes redo branch
    state = pushUndoEntry(state, createLedgerUndoEntry('Action 4', empty), 2);
    assert.equal(state.future.length, 0);
    assert.equal(state.past[1].label, 'Action 4');
  });

  it('supports custom reversible form row actions', () => {
    let rows = ['Crab', 'Eel'];
    let state = createEmptyUndoRedoState();
    const empty = makeEmptySnapshot([]);

    const removed = rows[1];
    rows = ['Crab'];
    state = pushUndoEntry(
      state,
      createCustomUndoEntry({
        label: `Delete Row ${removed}`,
        undo: () => {
          rows = ['Crab', removed];
        },
        redo: () => {
          rows = ['Crab'];
        },
      })
    );

    const undoRes = popUndoEntry(state, empty);
    state = undoRes.nextState;
    assert.ok(undoRes.entry && undoRes.entry.kind === 'custom');
    undoRes.entry.undo();
    assert.deepEqual(rows, ['Crab', 'Eel']);

    const redoRes = popRedoEntry(state, empty);
    state = redoRes.nextState;
    assert.ok(redoRes.entry && redoRes.entry.kind === 'custom');
    redoRes.entry.redo();
    assert.deepEqual(rows, ['Crab']);
  });

  it('resolves Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z only outside editable inputs', () => {
    const undoShortcut = resolveGlobalKeyboardShortcut({
      key: 'z',
      ctrlKey: true,
      isEditableTarget: false,
    });
    assert.equal(undoShortcut?.action, 'UNDO_LAST_ACTION');

    const redoShortcutY = resolveGlobalKeyboardShortcut({
      key: 'y',
      ctrlKey: true,
      isEditableTarget: false,
    });
    assert.equal(redoShortcutY?.action, 'REDO_LAST_ACTION');

    const redoShortcutShiftZ = resolveGlobalKeyboardShortcut({
      key: 'z',
      ctrlKey: true,
      shiftKey: true,
      isEditableTarget: false,
    });
    assert.equal(redoShortcutShiftZ?.action, 'REDO_LAST_ACTION');

    // Inside text input -> preserve native text undo/redo
    const insideInput = resolveGlobalKeyboardShortcut({
      key: 'z',
      ctrlKey: true,
      isEditableTarget: true,
    });
    assert.equal(insideInput, null);
  });
});
