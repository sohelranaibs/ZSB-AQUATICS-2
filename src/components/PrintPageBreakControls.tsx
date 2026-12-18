import React from 'react';
import { Check, Layers, Minus, Plus } from 'lucide-react';

interface PrintPageBreakToolbarButtonProps {
  totalItems: number;
  activeBreaks: number;
  estimatedPages: number;
  isCustomizing: boolean;
  onToggleCustomize: () => void;
  onSetAllBreaks: (enabled: boolean) => void;
}

/**
 * Small, unobtrusive screen-only button inside `.zsb-print-paper` allowing users
 * to visually toggle and customize page-break placement between documents in a
 * collection before printing or saving to PDF.
 */
export const PrintPageBreakToolbarButton: React.FC<PrintPageBreakToolbarButtonProps> = ({
  totalItems,
  activeBreaks,
  estimatedPages,
  isCustomizing,
  onToggleCustomize,
  onSetAllBreaks,
}) => {
  if (totalItems < 2) return null;

  const totalBoundaries = totalItems - 1;
  const allBreaksEnabled = activeBreaks === totalBoundaries;
  const noBreaksEnabled = activeBreaks === 0;

  return (
    <div
      data-export-ignore="true"
      data-testid="print-page-break-toolbar"
      className="zsb-print-break-ui print:hidden flex items-center justify-end gap-1.5 flex-wrap"
    >
      {isCustomizing && (
        <div
          data-testid="page-break-customize-actions"
          className="inline-flex items-center gap-1 rounded-md border border-indigo-200/90 bg-indigo-50/75 px-1.5 py-0.5 text-[10px] text-slate-600"
        >
          <span className="px-1 font-mono font-semibold text-indigo-800">
            {estimatedPages} {estimatedPages === 1 ? 'pg' : 'pgs'}
          </span>
          <span className="text-indigo-200" aria-hidden="true">|</span>
          <button
            type="button"
            data-print-break-control="true"
            data-print-break-variant={allBreaksEnabled ? 'active' : 'ghost'}
            data-testid="page-breaks-enable-all"
            onClick={() => onSetAllBreaks(true)}
            title="Start every document on a fresh page"
          >
            <span>All Breaks</span>
          </button>
          <button
            type="button"
            data-print-break-control="true"
            data-print-break-variant={noBreaksEnabled ? 'active' : 'ghost'}
            data-testid="page-breaks-disable-all"
            onClick={() => onSetAllBreaks(false)}
            title="Flow documents continuously without forced page breaks"
          >
            <span>Continuous</span>
          </button>
          <button
            type="button"
            data-print-break-control="true"
            data-print-break-variant="done"
            data-testid="page-breaks-done-btn"
            onClick={onToggleCustomize}
            title="Finish customizing page breaks"
          >
            <Check className="w-3 h-3" />
            <span>Done</span>
          </button>
        </div>
      )}

      <button
        type="button"
        data-print-break-control="true"
        data-print-break-variant={isCustomizing ? 'active' : 'subtle'}
        data-testid="toggle-page-break-editor"
        aria-expanded={isCustomizing}
        onClick={onToggleCustomize}
        title="Customize page breaks between documents before printing or exporting PDF"
      >
        <Layers className="w-3 h-3" />
        <span>Page Breaks</span>
        <span className="zsb-pb-count font-mono">
          {activeBreaks}/{totalBoundaries}
        </span>
      </button>
    </div>
  );
};

interface PrintPageBreakDividerProps {
  index: number;
  hasBreak: boolean;
  pageNumber: number;
  isCustomizing: boolean;
  onToggle: () => void;
}

/**
 * Interactive hairline divider rendered between consecutive documents inside
 * `.zsb-print-paper` so users can visually inspect and toggle individual page
 * breaks on or off before printing or exporting PDF.
 */
export const PrintPageBreakDivider: React.FC<PrintPageBreakDividerProps> = ({
  index,
  hasBreak,
  pageNumber,
  isCustomizing,
  onToggle,
}) => {
  return (
    <div
      data-export-ignore="true"
      data-testid={`page-break-divider-${index}`}
      data-break-active={hasBreak ? 'true' : 'false'}
      className={`zsb-print-break-ui print:hidden relative flex items-center select-none transition-all duration-150 ${
        isCustomizing ? 'py-2.5 opacity-100' : 'py-1 opacity-80 hover:opacity-100'
      }`}
    >
      <div
        aria-hidden="true"
        className={`flex-1 border-t transition-colors ${
          hasBreak
            ? isCustomizing
              ? 'border-dashed border-indigo-400'
              : 'border-dashed border-indigo-300/80'
            : isCustomizing
            ? 'border-dotted border-slate-400'
            : 'border-dotted border-slate-300/75'
        }`}
      />

      <button
        type="button"
        data-print-break-control="true"
        data-print-break-variant={hasBreak ? 'divider-on' : 'divider-off'}
        data-testid={`page-break-toggle-${index}`}
        aria-pressed={hasBreak}
        onClick={onToggle}
        title={
          hasBreak
            ? `Page break active before item ${index + 1} (starts Page ${pageNumber}). Click to keep on same page.`
            : `No forced page break before item ${index + 1} (stays on Page ${pageNumber}). Click to insert page break.`
        }
      >
        {hasBreak ? <Minus className="w-2.5 h-2.5" /> : <Plus className="w-2.5 h-2.5" />}
        <span>
          {hasBreak
            ? `Page Break · P.${pageNumber}`
            : isCustomizing
            ? `Insert Break · P.${pageNumber}`
            : `Same Page · P.${pageNumber}`}
        </span>
      </button>

      <div
        aria-hidden="true"
        className={`flex-1 border-t transition-colors ${
          hasBreak
            ? isCustomizing
              ? 'border-dashed border-indigo-400'
              : 'border-dashed border-indigo-300/80'
            : isCustomizing
            ? 'border-dotted border-slate-400'
            : 'border-dotted border-slate-300/75'
        }`}
      />
    </div>
  );
};
