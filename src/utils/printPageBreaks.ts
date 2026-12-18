/**
 * Pure utilities for managing customizable page-break placement between
 * documents/sections inside `.zsb-print-paper` collections.
 */

export type PageBreakMap = Record<string, boolean>;

/**
 * Builds the default page-break map for a collection of logical items.
 * Every boundary after the first item (index >= 1) defaults to `true`
 * so each subsequent document starts on a fresh page.
 */
export function buildDefaultPageBreaks(
  itemKeys: string[],
  defaultEnabled: boolean = true
): PageBreakMap {
  const map: PageBreakMap = {};
  for (let i = 1; i < itemKeys.length; i++) {
    map[itemKeys[i]] = defaultEnabled;
  }
  return map;
}

/**
 * Reconciles an existing break map against a new ordered list of item keys,
 * preserving user toggles for matching keys and defaulting newly added keys.
 */
export function syncPageBreaksWithItems(
  itemKeys: string[],
  existing: PageBreakMap,
  defaultEnabled: boolean = true
): PageBreakMap {
  const next: PageBreakMap = {};
  for (let i = 1; i < itemKeys.length; i++) {
    const key = itemKeys[i];
    next[key] = typeof existing[key] === 'boolean' ? existing[key] : defaultEnabled;
  }
  return next;
}

/**
 * Returns whether a page break is active immediately before the item at `index`.
 * Index 0 never has a leading page break.
 */
export function hasPageBreakBefore(
  itemKeys: string[],
  breaks: PageBreakMap,
  index: number,
  defaultEnabled: boolean = true
): boolean {
  if (index <= 0 || index >= itemKeys.length) return false;
  const key = itemKeys[index];
  return typeof breaks[key] === 'boolean' ? breaks[key] : defaultEnabled;
}

/**
 * Immutably toggles a page break at a specific item key.
 */
export function togglePageBreakForKey(
  itemKeys: string[],
  breaks: PageBreakMap,
  targetKey: string,
  defaultEnabled: boolean = true
): PageBreakMap {
  const synced = syncPageBreaksWithItems(itemKeys, breaks, defaultEnabled);
  if (!(targetKey in synced)) {
    return synced;
  }
  return {
    ...synced,
    [targetKey]: !synced[targetKey],
  };
}

/**
 * Sets all collection boundaries (index >= 1) to enabled or disabled.
 */
export function setAllPageBreaks(itemKeys: string[], enabled: boolean): PageBreakMap {
  return buildDefaultPageBreaks(itemKeys, enabled);
}

/**
 * Counts how many active page breaks exist between documents in the collection.
 */
export function countActivePageBreaks(
  itemKeys: string[],
  breaks: PageBreakMap,
  defaultEnabled: boolean = true
): number {
  let count = 0;
  for (let i = 1; i < itemKeys.length; i++) {
    if (hasPageBreakBefore(itemKeys, breaks, i, defaultEnabled)) {
      count++;
    }
  }
  return count;
}

/**
 * Computes the 1-based starting page number for each document/section based on
 * active page breaks (e.g., `[1, 2, 2, 3]` when break before item 2 is disabled).
 */
export function computeCollectionPageNumbers(
  itemKeys: string[],
  breaks: PageBreakMap,
  defaultEnabled: boolean = true
): number[] {
  if (itemKeys.length === 0) return [];
  const pages: number[] = [1];
  let currentPage = 1;
  for (let i = 1; i < itemKeys.length; i++) {
    if (hasPageBreakBefore(itemKeys, breaks, i, defaultEnabled)) {
      currentPage += 1;
    }
    pages.push(currentPage);
  }
  return pages;
}

/**
 * Builds the boolean array of `breakBefore` flags matching `itemKeys` length,
 * suitable for passing directly to multi-element PDF export.
 */
export function buildBreakBeforeFlags(
  itemKeys: string[],
  breaks: PageBreakMap,
  defaultEnabled: boolean = true
): boolean[] {
  return itemKeys.map((_, idx) => hasPageBreakBefore(itemKeys, breaks, idx, defaultEnabled));
}
