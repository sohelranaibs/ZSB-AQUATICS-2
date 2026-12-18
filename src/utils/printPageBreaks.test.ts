import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultPageBreaks,
  syncPageBreaksWithItems,
  hasPageBreakBefore,
  togglePageBreakForKey,
  setAllPageBreaks,
  countActivePageBreaks,
  computeCollectionPageNumbers,
  buildBreakBeforeFlags,
} from './printPageBreaks';

test('buildDefaultPageBreaks enables breaks for index >= 1 only', () => {
  const keys = ['slip-1', 'slip-2', 'slip-3'];
  const breaks = buildDefaultPageBreaks(keys);

  assert.equal(hasPageBreakBefore(keys, breaks, 0), false);
  assert.equal(hasPageBreakBefore(keys, breaks, 1), true);
  assert.equal(hasPageBreakBefore(keys, breaks, 2), true);
  assert.equal(countActivePageBreaks(keys, breaks), 2);
  assert.deepEqual(computeCollectionPageNumbers(keys, breaks), [1, 2, 3]);
});

test('togglePageBreakForKey updates only target boundary and recalculates page numbers', () => {
  const keys = ['slip-1', 'slip-2', 'slip-3', 'slip-4'];
  let breaks = buildDefaultPageBreaks(keys);

  // Turn OFF break before slip-3 -> slip-2 and slip-3 share page 2
  breaks = togglePageBreakForKey(keys, breaks, 'slip-3');
  assert.equal(hasPageBreakBefore(keys, breaks, 1), true);
  assert.equal(hasPageBreakBefore(keys, breaks, 2), false);
  assert.equal(hasPageBreakBefore(keys, breaks, 3), true);
  assert.equal(countActivePageBreaks(keys, breaks), 2);
  assert.deepEqual(computeCollectionPageNumbers(keys, breaks), [1, 2, 2, 3]);
  assert.deepEqual(buildBreakBeforeFlags(keys, breaks), [false, true, false, true]);

  // Toggling first item key is a safe no-op
  const unchanged = togglePageBreakForKey(keys, breaks, 'slip-1');
  assert.deepEqual(unchanged, breaks);
});

test('setAllPageBreaks switches cleanly between continuous and per-page modes', () => {
  const keys = ['sec-a', 'sec-b', 'sec-c'];
  const continuous = setAllPageBreaks(keys, false);
  assert.equal(countActivePageBreaks(keys, continuous), 0);
  assert.deepEqual(computeCollectionPageNumbers(keys, continuous), [1, 1, 1]);
  assert.deepEqual(buildBreakBeforeFlags(keys, continuous), [false, false, false]);

  const perPage = setAllPageBreaks(keys, true);
  assert.equal(countActivePageBreaks(keys, perPage), 2);
  assert.deepEqual(computeCollectionPageNumbers(keys, perPage), [1, 2, 3]);
});

test('syncPageBreaksWithItems preserves existing user toggles when collection changes', () => {
  const initialKeys = ['slip-1', 'slip-2', 'slip-3'];
  const customized = togglePageBreakForKey(initialKeys, buildDefaultPageBreaks(initialKeys), 'slip-2');

  const nextKeys = ['slip-1', 'slip-2', 'slip-3', 'slip-4'];
  const synced = syncPageBreaksWithItems(nextKeys, customized);

  assert.equal(synced['slip-2'], false);
  assert.equal(synced['slip-3'], true);
  assert.equal(synced['slip-4'], true);
});

test('handles empty and single-item collections safely', () => {
  assert.deepEqual(computeCollectionPageNumbers([], {}), []);
  assert.deepEqual(computeCollectionPageNumbers(['only'], {}), [1]);
  assert.equal(countActivePageBreaks(['only'], {}), 0);
  assert.deepEqual(buildBreakBeforeFlags(['only'], {}), [false]);
});
