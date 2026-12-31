import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Loader2,
  Printer,
  RefreshCw,
} from 'lucide-react';
import type { GoodwillGroupKey } from '../types';
import type { ParsedAceMapping, ParsedOpenJobCards } from '../utils/reportEngine';
import {
  buildGoodwillReport,
  deriveBranchName,
  exportGoodwillWorkbookXlsx,
  formatGoodwillAmount,
  formatGoodwillPeriodLabel,
  getMonthDateBounds,
  GOODWILL_GROUPS,
  loadGoodwillAdjustments,
  saveGoodwillAdjustments,
  shiftMonthStr,
  type GoodwillGroupReport,
  type GoodwillModelGroupEntry,
  type GoodwillPeriodMode,
  type ParsedRevenueReport,
} from '../utils/goodwillEngine';
import { printWithFilename } from '../utils/printHelper';

interface SalesGoodwillViewProps {
  parsedRevenue: ParsedRevenueReport | null;
  openJobCards: ParsedOpenJobCards | null;
  aceMapping: ParsedAceMapping | null;
  storedModelGroups: GoodwillModelGroupEntry[];
  workshopName: string;
  isAdmin: boolean;
  isLoading: boolean;
  lastUpdatedAt: Date | null;
  onOpenSetup?: () => void;
  onRefreshData?: () => void;
}

const BRANCH_STORAGE_KEY = 'nitol_goodwill_branch_name_v1';
const PRINT_PAGE_BODY_BUDGET_PX = 810;
const GRAND_TOTAL_HEIGHT_PX = 28;

function estimateWrappedLines(text: string, charsPerLine: number): number {
  const cleaned = (text || '').trim();
  if (!cleaned) return 1;
  const words = cleaned.split(/\s+/);
  let lines = 1;
  let lineLen = 0;
  for (const w of words) {
    if (lineLen === 0) {
      if (w.length > charsPerLine) {
        lines += Math.floor((w.length - 1) / charsPerLine);
        lineLen = w.length % charsPerLine || charsPerLine;
      } else {
        lineLen = w.length;
      }
    } else if (lineLen + 1 + w.length <= charsPerLine) {
      lineLen += 1 + w.length;
    } else {
      lines += 1;
      if (w.length > charsPerLine) {
        lines += Math.floor((w.length - 1) / charsPerLine);
        lineLen = w.length % charsPerLine || charsPerLine;
      } else {
        lineLen = w.length;
      }
    }
  }
  return lines;
}

function estimateGoodwillRowHeight(row: {
  customerName: string;
  model: string;
  vehRegNo: string;
}): number {
  const custLines = estimateWrappedLines(row.customerName, 22);
  const modelLines = estimateWrappedLines(row.model, 18);
  const regLines = estimateWrappedLines(row.vehRegNo, 16);
  const maxLines = Math.max(1, custLines, modelLines, regLines);
  return 8.5 + maxLines * 11.4;
}

function paginateGoodwillRows<
  T extends { customerName: string; model: string; vehRegNo: string },
>(items: T[]): { rows: T[]; startSl: number }[] {
  if (items.length === 0) return [{ rows: [], startSl: 0 }];

  const pages: { rows: T[]; startSl: number }[] = [];
  let currentRows: T[] = [];
  let currentStartSl = 0;
  let usedHeight = 0;

  for (let i = 0; i < items.length; i++) {
    const row = items[i];
    const rowH = estimateGoodwillRowHeight(row);
    const isLastItem = i === items.length - 1;
    const neededForGrandTotal = isLastItem ? GRAND_TOTAL_HEIGHT_PX : 0;

    if (
      currentRows.length > 0 &&
      usedHeight + rowH + neededForGrandTotal > PRINT_PAGE_BODY_BUDGET_PX
    ) {
      pages.push({ rows: currentRows, startSl: currentStartSl });
      currentRows = [row];
      currentStartSl = i;
      usedHeight = rowH;
    } else {
      currentRows.push(row);
      usedHeight += rowH;
    }
  }

  if (currentRows.length > 0) {
    pages.push({ rows: currentRows, startSl: currentStartSl });
  }

  return pages;
}

function getDefaultPreviousMonth(): string {
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
}

function loadSavedBranchName(fallback: string): string {
  try {
    const saved = localStorage.getItem(BRANCH_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export function SalesGoodwillView({
  parsedRevenue,
  openJobCards,
  aceMapping,
  storedModelGroups,
  workshopName,
  isAdmin,
  isLoading,
  lastUpdatedAt,
  onOpenSetup,
  onRefreshData,
}: SalesGoodwillViewProps) {
  const derivedBranch = useMemo(() => deriveBranchName(workshopName), [workshopName]);
  const [branchName, setBranchName] = useState<string>(() => loadSavedBranchName(derivedBranch));
  const [periodMode, setPeriodMode] = useState<GoodwillPeriodMode>('month');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getDefaultPreviousMonth());
  const [monthInitializedFromData, setMonthInitializedFromData] = useState(false);
  const [customStart, setCustomStart] = useState<string>(
    () => getMonthDateBounds(getDefaultPreviousMonth()).startDate
  );
  const [customEnd, setCustomEnd] = useState<string>(
    () => getMonthDateBounds(getDefaultPreviousMonth()).endDate
  );
  const [selectedGroup, setSelectedGroup] = useState<'ALL' | GoodwillGroupKey>('ALL');
  const [adjustments, setAdjustments] = useState<Record<string, string>>(() =>
    loadGoodwillAdjustments()
  );
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [printingGroup, setPrintingGroup] = useState<GoodwillGroupKey | null>(null);

  useEffect(() => {
    const handleAfterPrint = () => setPrintingGroup(null);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  // Sync default branch name if user hasn't customized it
  useEffect(() => {
    try {
      const saved = localStorage.getItem(BRANCH_STORAGE_KEY);
      if (!saved || !saved.trim()) {
        setBranchName(derivedBranch);
      }
    } catch {
      setBranchName(derivedBranch);
    }
  }, [derivedBranch]);

  const handleBranchChange = (value: string) => {
    setBranchName(value);
    try {
      localStorage.setItem(BRANCH_STORAGE_KEY, value);
    } catch {
      // ignore storage errors
    }
  };

  // Discover all available months in the synced Revenue Report (unfiltered)
  const availableMonths = useMemo(() => {
    const unfiltered = buildGoodwillReport({
      parsedRevenue,
      openJobCards,
      aceMapping,
      storedModelGroups,
      startDate: '',
      endDate: '',
      adjustments: {},
    });
    return unfiltered?.availableMonths ?? [];
  }, [parsedRevenue, openJobCards, aceMapping, storedModelGroups]);

  // Snap initial month once to the latest month present in the sheet data
  useEffect(() => {
    if (monthInitializedFromData || availableMonths.length === 0) return;
    const latest = availableMonths[0];
    setSelectedMonth(latest);
    const bounds = getMonthDateBounds(latest);
    setCustomStart(bounds.startDate);
    setCustomEnd(bounds.endDate);
    setMonthInitializedFromData(true);
  }, [availableMonths, monthInitializedFromData]);

  const effectiveBounds = useMemo(() => {
    if (periodMode === 'month') {
      return getMonthDateBounds(selectedMonth);
    }
    return { startDate: customStart, endDate: customEnd };
  }, [periodMode, selectedMonth, customStart, customEnd]);

  const periodLabel = useMemo(
    () =>
      formatGoodwillPeriodLabel(
        periodMode,
        selectedMonth,
        effectiveBounds.startDate,
        effectiveBounds.endDate
      ),
    [periodMode, selectedMonth, effectiveBounds.startDate, effectiveBounds.endDate]
  );

  const report = useMemo(
    () =>
      buildGoodwillReport({
        parsedRevenue,
        openJobCards,
        aceMapping,
        storedModelGroups,
        startDate: effectiveBounds.startDate,
        endDate: effectiveBounds.endDate,
        adjustments,
      }),
    [
      parsedRevenue,
      openJobCards,
      aceMapping,
      storedModelGroups,
      effectiveBounds.startDate,
      effectiveBounds.endDate,
      adjustments,
    ]
  );

  const visibleGroups: GoodwillGroupReport[] = useMemo(() => {
    if (!report) return [];
    if (selectedGroup === 'ALL') return report.groups;
    return report.groups.filter((g) => g.def.key === selectedGroup);
  }, [report, selectedGroup]);

  const handleAdjustmentChange = (jobNo: string, value: string) => {
    setAdjustments((prev) => {
      const next = { ...prev };
      if (!value.trim()) {
        delete next[jobNo];
      } else {
        next[jobNo] = value;
      }
      saveGoodwillAdjustments(next);
      return next;
    });
  };

  const handleExportExcel = () => {
    if (!report || visibleGroups.length === 0) return;
    exportGoodwillWorkbookXlsx({
      groups: visibleGroups,
      branchName: branchName.trim() || derivedBranch,
      periodLabel,
    });
  };

  const handlePrintSingleGroup = (groupKey: GoodwillGroupKey) => {
    setPrintingGroup(groupKey);
    const groupObj = report?.groups.find((g) => g.def.key === groupKey);
    const groupLabel = (groupObj?.def.sheetTabName ?? groupKey).replace(/\s+/g, '-');
    const safePeriod = periodLabel.replace(/[^a-zA-Z0-9_-]+/g, '-');
    const safeBranch = displayBranch.replace(/[^a-zA-Z0-9_-]+/g, '-');
    printWithFilename(`Sales-GoodWill-${groupLabel}-${safeBranch}-${safePeriod}`, 60);
  };

  const handlePrintAllVisible = () => {
    setPrintingGroup(null);
    const groupLabel =
      selectedGroup === 'ALL'
        ? 'All-Sheets'
        : (visibleGroups[0]?.def.sheetTabName ?? selectedGroup).replace(/\s+/g, '-');
    const safePeriod = periodLabel.replace(/[^a-zA-Z0-9_-]+/g, '-');
    const safeBranch = displayBranch.replace(/[^a-zA-Z0-9_-]+/g, '-');
    printWithFilename(`Sales-GoodWill-${groupLabel}-${safeBranch}-${safePeriod}`, 40);
  };

  const handleStepMonth = (delta: number) => {
    const next = shiftMonthStr(selectedMonth, delta);
    setSelectedMonth(next);
    const bounds = getMonthDateBounds(next);
    setCustomStart(bounds.startDate);
    setCustomEnd(bounds.endDate);
  };

  const handleSelectMode = (nextMode: GoodwillPeriodMode) => {
    if (nextMode === 'range' && periodMode === 'month') {
      const bounds = getMonthDateBounds(selectedMonth);
      setCustomStart(bounds.startDate);
      setCustomEnd(bounds.endDate);
    }
    setPeriodMode(nextMode);
  };

  const hasRevenueData = Boolean(parsedRevenue && parsedRevenue.entries.length > 0);
  const displayBranch = branchName.trim() || derivedBranch;

  // Loading state
  if (isLoading && !hasRevenueData) {
    return (
      <div className="space-y-4">
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <div className="inline-flex items-center gap-2 text-sm text-slate-600">
            <Loader2 className="w-4 h-4 animate-spin text-[#1e40af]" aria-hidden="true" />
            Loading Sales GoodWill report...
          </div>
        </div>
      </div>
    );
  }

  // Empty state before Revenue Report tab is synced
  if (!hasRevenueData) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10 text-center space-y-3">
        <div className="w-11 h-11 rounded-full bg-blue-50 text-[#1e40af] flex items-center justify-center mx-auto">
          <FileSpreadsheet className="w-5 h-5" aria-hidden="true" />
        </div>
        <h2 className="text-base font-semibold text-slate-900">
          Revenue Report Not Synced Yet
        </h2>
        <p className="text-sm text-slate-600 max-w-lg mx-auto">
          To generate the 6 Sales GoodWill summary sheets (ACE, TATA Intra, 207 &amp; XENON, NON
          ACE 407 TO 1109, NON ACE Above 1109, and BUS), connect your Google Sheet with the{' '}
          <strong className="font-medium text-slate-800">Revenue Report</strong> tab,{' '}
          <strong className="font-medium text-slate-800">All Open JobCard</strong> tab, and Column
          F group mapping in{' '}
          <strong className="font-medium text-slate-800">ACE or Non ACE</strong>.
        </p>
        <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
          {onRefreshData && isAdmin && (
            <button
              type="button"
              onClick={onRefreshData}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              Refresh Data
            </button>
          )}
          {onOpenSetup && isAdmin && (
            <button
              type="button"
              onClick={onOpenSetup}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Open Sheet Setup
            </button>
          )}
        </div>
      </section>
    );
  }

  const unmatchedJcCount = report?.unmatchedJobCards.length ?? 0;
  const unassignedCount = report?.unassignedRows.length ?? 0;
  const hasDiagnostics = unmatchedJcCount > 0 || unassignedCount > 0;

  return (
    <div className="space-y-5">
      {/* Controls Bar (hidden on print) */}
      <section className="no-print bg-white border border-slate-200 rounded-xl p-4 sm:px-5 sm:py-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          {/* Period selector */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <Calendar className="w-3.5 h-3.5 text-[#1e40af]" aria-hidden="true" />
              <span className="font-medium text-slate-700">Goodwill Period</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-700">{periodLabel}</span>
              {lastUpdatedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Updated {lastUpdatedAt.toLocaleDateString()}{' '}
                    {lastUpdatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Monthly vs Custom Range switch */}
              <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
                <button
                  type="button"
                  onClick={() => handleSelectMode('month')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    periodMode === 'month'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMode('range')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    periodMode === 'range'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Custom Range
                </button>
              </div>

              {periodMode === 'month' ? (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleStepMonth(-1)}
                    aria-label="Previous month"
                    className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <input
                    type="month"
                    aria-label="Select month"
                    value={selectedMonth}
                    onChange={(e) => {
                      if (e.target.value) setSelectedMonth(e.target.value);
                    }}
                    className="h-9 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  />
                  <button
                    type="button"
                    onClick={() => handleStepMonth(1)}
                    aria-label="Next month"
                    className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                    <span className="font-medium">From</span>
                    <input
                      type="date"
                      value={customStart}
                      max={customEnd || undefined}
                      onChange={(e) => setCustomStart(e.target.value)}
                      className="h-9 px-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                    <span className="font-medium">To</span>
                    <input
                      type="date"
                      value={customEnd}
                      min={customStart || undefined}
                      onChange={(e) => setCustomEnd(e.target.value)}
                      className="h-9 px-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                    />
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* Branch Name + Actions */}
          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label
                htmlFor="goodwill-branch-input"
                className="block text-[11px] font-medium text-slate-500 mb-1"
              >
                Branch Name
              </label>
              <input
                id="goodwill-branch-input"
                type="text"
                value={branchName}
                onChange={(e) => handleBranchChange(e.target.value)}
                placeholder="Panchagarh"
                className="h-9 w-36 sm:w-40 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
              />
            </div>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={!report || visibleGroups.length === 0}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export Excel
            </button>

            <button
              type="button"
              onClick={handlePrintAllVisible}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              {selectedGroup === 'ALL' ? 'Print All 6' : 'Print Report'}
            </button>
          </div>
        </div>

        {/* Group filter tabs + Quick month shortcuts */}
        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedGroup('ALL')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                selectedGroup === 'ALL'
                  ? 'bg-[#1e40af] text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              All 6 Sheets
            </button>
            {GOODWILL_GROUPS.map((def) => {
              const count = report?.groups.find((g) => g.def.key === def.key)?.rows.length ?? 0;
              const active = selectedGroup === def.key;
              const hasJobs = count > 0;
              return (
                <button
                  key={def.key}
                  type="button"
                  onClick={() => setSelectedGroup(def.key)}
                  className={`px-3 py-1.5 text-xs rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    hasJobs ? 'font-bold' : 'font-normal'
                  } ${
                    active
                      ? 'bg-[#1e40af] text-white'
                      : hasJobs
                      ? 'bg-slate-100 text-slate-900 hover:bg-slate-200'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                >
                  {def.shortLabel}{' '}
                  <span
                    className={`ml-1 font-mono tabular-nums ${
                      active
                        ? 'text-blue-100'
                        : hasJobs
                        ? 'text-slate-900 font-bold'
                        : 'text-slate-400 font-normal'
                    }`}
                  >
                    ({count})
                  </span>
                </button>
              );
            })}
          </div>

          {availableMonths.length > 0 && periodMode === 'month' && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-400">Available:</span>
              {availableMonths.slice(0, 4).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSelectedMonth(m)}
                  className={`px-2 py-0.5 rounded font-mono tabular-nums cursor-pointer transition-colors ${
                    selectedMonth === m
                      ? 'bg-blue-50 text-[#1e40af] font-semibold'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 4-column KPI strip (hidden on print) */}
      {report && (
        <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Credit Jobs (C_)</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {report.totals.jobCount.toLocaleString('en-US')}
            </div>
            <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
              {unassignedCount > 0
                ? `+${unassignedCount} unassigned`
                : `${parsedRevenue?.laborCreditCount ?? 0} Lbr · ${parsedRevenue?.partsCreditCount ?? 0} Parts`}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Total Spare Parts &amp; Oil</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {formatGoodwillAmount(report.totals.parts)}
            </div>
            <div className="text-xs text-slate-500 mt-1">From Revenue Col U (ref N)</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Total Labor</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {formatGoodwillAmount(report.totals.labor)}
            </div>
            <div className="text-xs text-slate-500 mt-1">From Revenue Col H (ref D)</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Total Claim Amount</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#1e40af] mt-1">
              {formatGoodwillAmount(report.totals.claim)}
            </div>
            <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
              Bill {formatGoodwillAmount(report.totals.bill)}
            </div>
          </div>
        </div>
      )}

      {/* Official Printable Sheets (1 or all 6) */}
      {visibleGroups.map((group, sheetIdx) => {
        const displayRows = group.rows;
        const rowSpanCount = Math.max(displayRows.length, 1);
        const printChunks = paginateGoodwillRows(displayRows);
        const isSkippedForPrint = printingGroup !== null && printingGroup !== group.def.key;
        const shouldBreakBefore = printingGroup === null && sheetIdx > 0;

        const renderHeaderBlock = (extraClass = '') => (
          <div className={`goodwill-print-header px-4 sm:px-6 pt-6 pb-4 text-center ${extraClass}`}>
            <h3 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 print:text-black">
              NITOL MOTORS LTD. (SERVICE DIVISION)
            </h3>
            <p className="text-sm font-bold text-slate-900 mt-0.5 print:text-black">
              BRANCH NAME- {displayBranch}
            </p>
            <p className="goodwill-header-gap text-xs sm:text-sm font-bold text-slate-900 mt-3 print:text-black">
              {group.def.reportTitle}
            </p>
            <p className="goodwill-header-gap text-xs sm:text-sm font-bold text-slate-800 mt-3 print:text-black">
              FOR THE PERIOD OF {periodLabel}
            </p>
          </div>
        );

        const renderColGroup = () => (
          <colgroup>
            <col className="gw-col-sl" />
            <col className="gw-col-branch" />
            <col className="gw-col-job" />
            <col className="gw-col-customer" />
            <col className="gw-col-model" />
            <col className="gw-col-reg" />
            <col className="gw-col-parts" />
            <col className="gw-col-labor" />
            <col className="gw-col-total" />
            <col className="gw-col-paid" />
            <col className="gw-col-claim" />
            <col className="gw-col-date" />
          </colgroup>
        );

        const renderTableHead = () => (
          <thead className="bg-slate-50 text-slate-900">
            <tr>
              <th className="px-2 py-2.5 font-bold text-center w-10">Sl</th>
              <th className="px-2 py-2.5 font-bold text-center w-24 leading-tight">
                Branch Name
              </th>
              <th className="px-2 py-2.5 font-bold text-center w-16 leading-tight">
                Job No
              </th>
              <th className="px-2.5 py-2.5 font-bold text-center min-w-[190px]">
                Customer Name
              </th>
              <th className="px-2.5 py-2.5 font-bold text-center min-w-[160px]">Model</th>
              <th className="px-2.5 py-2.5 font-bold text-center min-w-[155px] leading-tight">
                Vehicle Reg./Chassis no.
              </th>
              <th className="px-2 py-2.5 font-bold text-center w-24 leading-tight">
                Spare Parts &amp; Oil
              </th>
              <th className="px-2 py-2.5 font-bold text-center w-20">Labor</th>
              <th className="px-2 py-2.5 font-bold text-center w-24 leading-tight">
                Total Bill Amount
              </th>
              <th className="px-2 py-2.5 font-bold text-center w-28 leading-tight">
                Customer Paid/
                <br />
                Warranty Claim
              </th>
              <th className="px-2 py-2.5 font-bold text-center w-24 leading-tight">
                Claim Amount
              </th>
              <th className="px-2 py-2.5 font-bold text-center w-24">Date</th>
            </tr>
          </thead>
        );

        return (
          <section
            key={group.def.key}
            className={`bg-white border border-slate-200 rounded-xl goodwill-print-sheet ${
              isSkippedForPrint ? 'goodwill-skip-print' : ''
            } ${shouldBreakBefore ? 'print:break-before-page' : ''}`}
          >
            {/* Per-report action bar (hidden on print) */}
            <div className="no-print flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3 border-b border-slate-200 bg-slate-50/60 rounded-t-xl">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <span>{group.def.shortLabel}</span>
                <span className="font-mono tabular-nums font-normal text-slate-500">
                  ({displayRows.length} job{displayRows.length === 1 ? '' : 's'})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportGoodwillWorkbookXlsx({
                      groups: [group],
                      branchName: displayBranch,
                      periodLabel,
                      fileName: `Sales-GoodWill-${group.def.sheetTabName.replace(/\s+/g, '-')}-${periodLabel.replace(/[^a-zA-Z0-9_-]+/g, '-')}.xlsx`,
                    })
                  }
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Excel
                </button>
                <button
                  type="button"
                  onClick={() => handlePrintSingleGroup(group.def.key)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                  Print
                </button>
              </div>
            </div>

            {/* Screen-only continuous view for easy scrolling & editing */}
            <div className="print:hidden">
              {renderHeaderBlock()}

              <div className="goodwill-table-scroll px-4 sm:px-6 pb-6 overflow-x-auto">
                <table className="goodwill-print-table min-w-[1040px] text-xs text-slate-900">
                  {renderColGroup()}
                  {renderTableHead()}

                  <tbody>
                    {displayRows.length === 0 ? (
                      <tr>
                        <td className="px-2 py-3 text-center font-mono tabular-nums text-slate-400">
                          1
                        </td>
                        <td className="px-2 py-3 text-center font-medium text-slate-900 align-middle">
                          {displayBranch}
                        </td>
                        <td
                          colSpan={10}
                          className="px-3 py-3 text-center text-slate-400 italic"
                        >
                          No credit (C_) goodwill bills in this group for {periodLabel}
                        </td>
                      </tr>
                    ) : (
                      displayRows.map((row, idx) => {
                        const rawAdj = adjustments[row.jobNo] ?? '';
                        return (
                          <tr
                            key={`${group.def.key}-${row.jobNo}-${idx}`}
                            className="hover:bg-slate-50/70 transition-colors"
                          >
                            <td className="px-2 py-2 text-center font-mono tabular-nums gw-num-cell">
                              {idx + 1}
                            </td>
                            {idx === 0 && (
                              <td
                                rowSpan={rowSpanCount}
                                className="px-2 py-2 text-center font-medium align-middle bg-white"
                              >
                                {displayBranch}
                              </td>
                            )}
                            <td className="px-2 py-2 text-center font-mono tabular-nums font-medium gw-num-cell">
                              {row.jobNo}
                            </td>
                            <td className="px-2.5 py-2 text-left leading-snug">
                              {row.customerName || (
                                <span className="text-amber-700 italic">Not in Open JC</span>
                              )}
                            </td>
                            <td className="px-2.5 py-2 text-left leading-snug">
                              {row.model || '—'}
                            </td>
                            <td className="px-2.5 py-2 text-left font-mono text-[11px] leading-snug gw-reg-cell">
                              {row.vehRegNo || '—'}
                            </td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums gw-num-cell">
                              {row.partsAmount > 0 ? formatGoodwillAmount(row.partsAmount) : '-'}
                            </td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums gw-num-cell">
                              {row.laborAmount > 0 ? formatGoodwillAmount(row.laborAmount) : '-'}
                            </td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums font-medium gw-num-cell">
                              {formatGoodwillAmount(row.totalBillAmount)}
                            </td>
                            <td className="px-1.5 py-1.5 text-right font-mono tabular-nums gw-num-cell">
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`Customer Paid or Warranty Claim for Job No ${row.jobNo}`}
                                value={rawAdj}
                                onChange={(e) => handleAdjustmentChange(row.jobNo, e.target.value)}
                                placeholder=""
                                className="w-full px-1.5 py-1 text-xs text-right font-mono tabular-nums border border-transparent hover:border-slate-300 focus:border-[#1e40af] focus:outline-none rounded bg-transparent"
                              />
                            </td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums font-medium gw-num-cell">
                              {formatGoodwillAmount(row.claimAmount)}
                            </td>
                            <td className="px-2 py-2 text-center font-mono tabular-nums whitespace-nowrap gw-date-cell">
                              {row.dateDisplay || '—'}
                            </td>
                          </tr>
                        );
                      })
                    )}

                    {/* Grand Total Row */}
                    <tr className="bg-slate-50/70 font-bold">
                      <td colSpan={6} className="px-3 py-2.5 text-right">
                        Grand Total
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums gw-num-cell">
                        {formatGoodwillAmount(group.totalParts)}
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums gw-num-cell">
                        {formatGoodwillAmount(group.totalLabor)}
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums gw-num-cell">
                        {formatGoodwillAmount(group.totalBill)}
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums gw-num-cell">
                        {formatGoodwillAmount(group.totalCustomerPaid)}
                      </td>
                      <td className="px-2 py-2.5 text-right font-mono tabular-nums gw-num-cell">
                        {formatGoodwillAmount(group.totalClaim)}
                      </td>
                      <td className="px-2 py-2.5" />
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Print-only paginated view: repeats exact title block & centered Branch Name on every page */}
            <div className="hidden print:block">
              {printChunks.map((page, chunkIdx) => {
                const chunk = page.rows;
                const startSl = page.startSl;
                const isLastChunk = chunkIdx === printChunks.length - 1;
                const chunkRowSpan = Math.max(chunk.length, 1);

                return (
                  <div
                    key={`${group.def.key}-print-page-${chunkIdx}`}
                    className={`goodwill-print-page ${chunkIdx > 0 ? 'print:break-before-page' : ''}`}
                  >
                    {renderHeaderBlock()}

                    <div className="goodwill-table-scroll">
                      <table className="goodwill-print-table text-xs text-black">
                        {renderColGroup()}
                        {renderTableHead()}

                        <tbody>
                          {chunk.length === 0 ? (
                            <tr>
                              <td className="px-2 py-3 text-center font-mono tabular-nums">1</td>
                              <td className="px-2 py-3 text-center font-medium align-middle">
                                {displayBranch}
                              </td>
                              <td colSpan={10} className="px-3 py-3 text-center italic text-black">
                                No credit (C_) goodwill bills in this group for {periodLabel}
                              </td>
                            </tr>
                          ) : (
                            chunk.map((row, rowIdx) => (
                              <tr key={`${group.def.key}-p${chunkIdx}-${row.jobNo}-${rowIdx}`}>
                                <td className="px-2 py-2 text-center font-mono tabular-nums gw-num-cell">
                                  {startSl + rowIdx + 1}
                                </td>
                                {rowIdx === 0 && (
                                  <td
                                    rowSpan={chunkRowSpan}
                                    className="px-2 py-2 text-center font-semibold align-middle bg-white"
                                  >
                                    {displayBranch}
                                  </td>
                                )}
                                <td className="px-2 py-2 text-center font-mono tabular-nums font-medium gw-num-cell">
                                  {row.jobNo}
                                </td>
                                <td className="px-2.5 py-2 text-left leading-snug">
                                  {row.customerName || 'Not in Open JC'}
                                </td>
                                <td className="px-2.5 py-2 text-left leading-snug">
                                  {row.model || '—'}
                                </td>
                                <td className="px-2.5 py-2 text-left font-mono leading-snug gw-reg-cell">
                                  {row.vehRegNo || '—'}
                                </td>
                                <td className="px-2 py-2 text-right font-mono tabular-nums gw-num-cell">
                                  {row.partsAmount > 0 ? formatGoodwillAmount(row.partsAmount) : '-'}
                                </td>
                                <td className="px-2 py-2 text-right font-mono tabular-nums gw-num-cell">
                                  {row.laborAmount > 0 ? formatGoodwillAmount(row.laborAmount) : '-'}
                                </td>
                                <td className="px-2 py-2 text-right font-mono tabular-nums font-medium gw-num-cell">
                                  {formatGoodwillAmount(row.totalBillAmount)}
                                </td>
                                <td className="px-1.5 py-1.5 text-right font-mono tabular-nums gw-num-cell">
                                  {row.customerPaid > 0
                                    ? formatGoodwillAmount(row.customerPaid)
                                    : ''}
                                </td>
                                <td className="px-2 py-2 text-right font-mono tabular-nums font-medium gw-num-cell">
                                  {formatGoodwillAmount(row.claimAmount)}
                                </td>
                                <td className="px-2 py-2 text-center font-mono tabular-nums whitespace-nowrap gw-date-cell">
                                  {row.dateDisplay || '—'}
                                </td>
                              </tr>
                            ))
                          )}

                          {isLastChunk && (
                            <tr className="font-bold">
                              <td colSpan={6} className="px-3 py-2.5 text-right">
                                Grand Total
                              </td>
                              <td className="px-2 py-2.5 text-right font-mono tabular-nums gw-num-cell">
                                {formatGoodwillAmount(group.totalParts)}
                              </td>
                              <td className="px-2 py-2.5 text-right font-mono tabular-nums gw-num-cell">
                                {formatGoodwillAmount(group.totalLabor)}
                              </td>
                              <td className="px-2 py-2.5 text-right font-mono tabular-nums gw-num-cell">
                                {formatGoodwillAmount(group.totalBill)}
                              </td>
                              <td className="px-2 py-2.5 text-right font-mono tabular-nums gw-num-cell">
                                {formatGoodwillAmount(group.totalCustomerPaid)}
                              </td>
                              <td className="px-2 py-2.5 text-right font-mono tabular-nums gw-num-cell">
                                {formatGoodwillAmount(group.totalClaim)}
                              </td>
                              <td className="px-2 py-2.5" />
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="goodwill-print-page-footer">
                      Page {chunkIdx + 1} of {printChunks.length}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      {/* Collapsible Diagnostics for Unmatched Job Cards or Missing Column F Groups */}
      {hasDiagnostics && (
        <section className="no-print bg-white border border-amber-200 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowDiagnostics((v) => !v)}
            className="w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-3 bg-amber-50/70 hover:bg-amber-50 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2 text-xs sm:text-sm text-amber-900 font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                Lookup Audit:{' '}
                {unassignedCount > 0 && (
                  <span>
                    {unassignedCount} job{unassignedCount === 1 ? '' : 's'} missing Goodwill Group in
                    Col F
                  </span>
                )}
                {unassignedCount > 0 && unmatchedJcCount > 0 && <span> · </span>}
                {unmatchedJcCount > 0 && (
                  <span>
                    {unmatchedJcCount} job card{unmatchedJcCount === 1 ? '' : 's'} not found in All
                    Open JobCard
                  </span>
                )}
              </span>
            </div>
            {showDiagnostics ? (
              <ChevronUp className="w-4 h-4 text-amber-800 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4 text-amber-800 shrink-0" aria-hidden="true" />
            )}
          </button>

          {showDiagnostics && report && (
            <div className="p-4 sm:p-5 space-y-4 text-xs">
              {report.unmatchedModels.length > 0 && (
                <div>
                  <h4 className="font-semibold text-slate-900 mb-1.5">
                    Models missing Group in &ldquo;ACE or Non ACE&rdquo; Column F
                  </h4>
                  <div className="flex flex-wrap gap-2">
                    {report.unmatchedModels.map((item) => (
                      <span
                        key={item.model}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 text-slate-800 font-mono"
                      >
                        {item.model}
                        <span className="text-slate-500">({item.count})</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {report.unmatchedJobCards.length > 0 && (
                <div>
                  <h4 className="font-semibold text-slate-900 mb-1.5">
                    Credit Job Nos missing in &ldquo;All Open JobCard&rdquo;
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {report.unmatchedJobCards.map((jc) => (
                      <span
                        key={jc}
                        className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 font-mono text-amber-900"
                      >
                        {jc}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {report.unassignedRows.length > 0 && (
                <div className="overflow-x-auto">
                  <h4 className="font-semibold text-slate-900 mb-1.5">
                    Unassigned Credit Bills ({report.unassignedRows.length})
                  </h4>
                  <table className="w-full border border-slate-200 text-xs">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="px-2.5 py-1.5 text-left border-b border-slate-200">
                          Job No
                        </th>
                        <th className="px-2.5 py-1.5 text-left border-b border-slate-200">
                          Customer Name
                        </th>
                        <th className="px-2.5 py-1.5 text-left border-b border-slate-200">
                          Model
                        </th>
                        <th className="px-2.5 py-1.5 text-right border-b border-slate-200">
                          Spare Parts &amp; Oil
                        </th>
                        <th className="px-2.5 py-1.5 text-right border-b border-slate-200">
                          Labor
                        </th>
                        <th className="px-2.5 py-1.5 text-right border-b border-slate-200">
                          Total Bill
                        </th>
                        <th className="px-2.5 py-1.5 text-center border-b border-slate-200">
                          Date
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {report.unassignedRows.map((row) => (
                        <tr key={`unassigned-${row.jobNo}`}>
                          <td className="px-2.5 py-1.5 font-mono">{row.jobNo}</td>
                          <td className="px-2.5 py-1.5">{row.customerName || '—'}</td>
                          <td className="px-2.5 py-1.5">{row.model || '—'}</td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                            {formatGoodwillAmount(row.partsAmount)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                            {formatGoodwillAmount(row.laborAmount)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums font-medium">
                            {formatGoodwillAmount(row.totalBillAmount)}
                          </td>
                          <td className="px-2.5 py-1.5 text-center font-mono tabular-nums">
                            {row.dateDisplay || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
