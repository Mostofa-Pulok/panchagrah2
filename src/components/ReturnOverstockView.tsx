import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, Check, Download, RotateCcw, Search, X } from 'lucide-react';
import type {
  InventoryPartAnalytics,
  InventoryPriceSegment,
  InventoryReport,
  InventorySettings,
} from '../types';
import {
  formatCatOb,
  formatCompactCurrency,
  formatCurrency,
  formatRate,
  getPriceForSegment,
  getPriceSegmentLabel,
} from '../utils/inventoryEngine';
import { escapeCsvCell, formatQty, triggerCsvDownload } from '../utils/reportEngine';

export type ReturnOverstockMode = 'never_issued' | 'overstock';
type DecisionValue = 'return' | 'keep';
type DecisionFilter = 'ALL' | 'UNDECIDED' | 'RETURN' | 'KEEP' | 'WH_ZERO' | 'SEVERE' | 'FP' | 'LP';
type NeverIssuedSort = 'value' | 'qty' | 'wh_low' | 'location' | 'code';
type OverstockSort = 'excess_value' | 'months' | 'excess_qty' | 'qty';

interface DecisionEntry {
  decision: DecisionValue;
  updatedAt: string;
}

type DecisionMap = Record<string, DecisionEntry>;

const DECISIONS_STORAGE_KEY = 'nitol_wh_return_decisions_v1';

interface ReturnOverstockViewProps {
  mode: ReturnOverstockMode;
  report: InventoryReport;
  inventorySettings: InventorySettings;
  onSelectPart: (part: InventoryPartAnalytics) => void;
  onSwitchMode: (mode: ReturnOverstockMode) => void;
}

function loadDecisions(): DecisionMap {
  try {
    const raw = window.localStorage.getItem(DECISIONS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as DecisionMap;
  } catch {
    return {};
  }
}

function saveDecisions(map: DecisionMap): void {
  try {
    window.localStorage.setItem(DECISIONS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function getUnitPrice(p: InventoryPartAnalytics, segment: InventoryPriceSegment): number {
  const seg = getPriceForSegment(p, segment);
  if (seg > 0) return seg;
  if (p.issuedQtyInWindow > 0 && p.consumptionValueActive > 0) {
    return p.consumptionValueActive / p.issuedQtyInWindow;
  }
  return 0;
}

function isPartFp(p: InventoryPartAnalytics): boolean {
  const fl = (p.fastLocal || '').trim().toLowerCase();
  if (fl === 'f' || fl === 'fp' || fl.includes('foreign')) return true;
  if (fl === 'l' || fl === 'lp' || fl.includes('local')) return false;
  return (p.purchaseTypeLabel || '').trim() === 'FP Items';
}

function isPartLp(p: InventoryPartAnalytics): boolean {
  const fl = (p.fastLocal || '').trim().toLowerCase();
  if (fl === 'l' || fl === 'lp' || fl.includes('local')) return true;
  if (fl === 'f' || fl === 'fp' || fl.includes('foreign')) return false;
  return (p.purchaseTypeLabel || '').trim() === 'LP Items';
}

function formatMonthsCover(months: number): string {
  if (!Number.isFinite(months) || months <= 0) return '—';
  if (months >= 99) return '99+ mo';
  return `${months.toFixed(1)} mo`;
}

export function computeQuickOverstockCount(
  parts: InventoryPartAnalytics[],
  thresholdMonths = 6,
  keepMonths = 2
): { count: number; excessUnits: number } {
  let count = 0;
  let excessUnits = 0;
  for (const p of parts) {
    if (p.currentQty <= 0 || p.issuedQtyInWindow <= 0 || p.avgMonthlyQty <= 0) continue;
    const monthsCover = p.currentQty / p.avgMonthlyQty;
    if (monthsCover < thresholdMonths) continue;
    const keepQty = Math.ceil(p.avgMonthlyQty * keepMonths);
    const excessQty = Math.max(0, p.currentQty - keepQty);
    if (excessQty <= 0) continue;
    count += 1;
    excessUnits += excessQty;
  }
  return { count, excessUnits };
}

export function ReturnOverstockView({
  mode,
  report,
  inventorySettings,
  onSelectPart,
  onSwitchMode,
}: ReturnOverstockViewProps) {
  const [decisions, setDecisions] = useState<DecisionMap>(() => loadDecisions());
  const [searchQuery, setSearchQuery] = useState('');
  const [decisionFilter, setDecisionFilter] = useState<DecisionFilter>('ALL');

  // Never Issued controls
  const [allTimeOnly, setAllTimeOnly] = useState(true);
  const [onlyInStock, setOnlyInStock] = useState(true);
  const [neverSort, setNeverSort] = useState<NeverIssuedSort>('value');

  // Overstock controls
  const [thresholdMonths, setThresholdMonths] = useState<number>(6);
  const [keepMonths, setKeepMonths] = useState<number>(2);
  const [overSort, setOverSort] = useState<OverstockSort>('excess_value');

  useEffect(() => {
    saveDecisions(decisions);
  }, [decisions]);

  // Reset mode-specific filters if they don't apply
  useEffect(() => {
    if (mode === 'never_issued' && decisionFilter === 'SEVERE') {
      setDecisionFilter('ALL');
    }
  }, [mode, decisionFilter]);

  const effectiveKeepMonths = Math.min(keepMonths, Math.max(1, thresholdMonths - 1));
  const segment = inventorySettings.priceSegment;
  const priceLabel = getPriceSegmentLabel(segment);

  const toggleDecision = (code: string, value: DecisionValue) => {
    setDecisions((prev) => {
      const existing = prev[code];
      if (existing?.decision === value) {
        const next = { ...prev };
        delete next[code];
        return next;
      }
      return {
        ...prev,
        [code]: { decision: value, updatedAt: new Date().toISOString() },
      };
    });
  };

  const clearAllDecisions = () => {
    setDecisions({});
  };

  // Never-issued base list
  const neverIssuedRows = useMemo(() => {
    const list: {
      part: InventoryPartAnalytics;
      unitPrice: number;
      stockValue: number;
      isAllTimeNever: boolean;
      decision: DecisionValue | null;
    }[] = [];

    for (const p of report.parts) {
      if (allTimeOnly ? p.hasEverIssued : p.issuedQtyInWindow > 0) continue;
      if (onlyInStock && p.currentQty <= 0) continue;
      const unitPrice = getUnitPrice(p, segment);
      const stockValue = Math.max(0, p.currentQty) * unitPrice;
      list.push({
        part: p,
        unitPrice,
        stockValue,
        isAllTimeNever: !p.hasEverIssued,
        decision: decisions[p.normalizedCode]?.decision ?? null,
      });
    }
    return list;
  }, [report.parts, allTimeOnly, onlyInStock, segment, decisions]);

  // Overstock base list
  const overstockRows = useMemo(() => {
    const list: {
      part: InventoryPartAnalytics;
      unitPrice: number;
      monthsCover: number;
      keepQty: number;
      excessQty: number;
      excessValue: number;
      totalStockValue: number;
      isSevere: boolean;
      decision: DecisionValue | null;
    }[] = [];

    for (const p of report.parts) {
      if (p.currentQty <= 0 || p.issuedQtyInWindow <= 0 || p.avgMonthlyQty <= 0) continue;
      const monthsCover = p.currentQty / p.avgMonthlyQty;
      if (monthsCover < thresholdMonths) continue;
      const keepQty = Math.ceil(p.avgMonthlyQty * effectiveKeepMonths);
      const excessQty = Math.max(0, p.currentQty - keepQty);
      if (excessQty <= 0) continue;
      const unitPrice = getUnitPrice(p, segment);
      list.push({
        part: p,
        unitPrice,
        monthsCover,
        keepQty,
        excessQty,
        excessValue: excessQty * unitPrice,
        totalStockValue: p.currentQty * unitPrice,
        isSevere: monthsCover >= 12,
        decision: decisions[p.normalizedCode]?.decision ?? null,
      });
    }
    return list;
  }, [report.parts, thresholdMonths, effectiveKeepMonths, segment, decisions]);

  // Combined "Marked Return to WH" summary across BOTH Never Issued & Overstock
  const returnSummary = useMemo(() => {
    const byCode = new Map<
      string,
      {
        part: InventoryPartAnalytics;
        reason: string;
        keepQty: number;
        returnQty: number;
        unitPrice: number;
        returnValue: number;
      }
    >();

    for (const r of neverIssuedRows) {
      if (r.decision !== 'return' || r.part.currentQty <= 0) continue;
      byCode.set(r.part.normalizedCode, {
        part: r.part,
        reason: r.isAllTimeNever ? 'Never Issued (All Time)' : `0 Issued in ${report.windowLabel}`,
        keepQty: 0,
        returnQty: Math.max(0, r.part.currentQty),
        unitPrice: r.unitPrice,
        returnValue: r.stockValue,
      });
    }

    for (const r of overstockRows) {
      if (r.decision !== 'return' || r.excessQty <= 0) continue;
      if (byCode.has(r.part.normalizedCode)) continue;
      byCode.set(r.part.normalizedCode, {
        part: r.part,
        reason: `Overstock (${r.monthsCover.toFixed(1)} mo cover)`,
        keepQty: r.keepQty,
        returnQty: r.excessQty,
        unitPrice: r.unitPrice,
        returnValue: r.excessValue,
      });
    }

    const items = Array.from(byCode.values()).sort((a, b) => b.returnValue - a.returnValue);
    const totalUnits = items.reduce((s, x) => s + x.returnQty, 0);
    const totalValue = items.reduce((s, x) => s + x.returnValue, 0);
    return { items, count: items.length, totalUnits, totalValue };
  }, [neverIssuedRows, overstockRows, report.windowLabel]);

  // Also count all in-stock total SKUs for context percentage
  const totalInStockSkus = useMemo(
    () => report.parts.filter((p) => p.currentQty > 0).length,
    [report.parts]
  );

  // Filtered Never Issued rows
  const filteredNeverRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = neverIssuedRows.filter((r) => {
      const p = r.part;
      if (decisionFilter === 'RETURN' && r.decision !== 'return') return false;
      if (decisionFilter === 'KEEP' && r.decision !== 'keep') return false;
      if (decisionFilter === 'UNDECIDED' && r.decision !== null) return false;
      if (decisionFilter === 'WH_ZERO' && p.totalWarehouseStock > 0) return false;
      if (decisionFilter === 'FP' && !isPartFp(p)) return false;
      if (decisionFilter === 'LP' && !isPartLp(p)) return false;
      if (q) {
        const hay = `${p.itemCode} ${p.alternatorItemCode} ${p.description} ${p.model} ${p.group} ${p.cat} ${p.location} ${p.fastLocal}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (neverSort === 'qty') {
        if (b.part.currentQty !== a.part.currentQty) return b.part.currentQty - a.part.currentQty;
        return b.stockValue - a.stockValue;
      }
      if (neverSort === 'wh_low') {
        if (a.part.totalWarehouseStock !== b.part.totalWarehouseStock) {
          return a.part.totalWarehouseStock - b.part.totalWarehouseStock;
        }
        return b.stockValue - a.stockValue;
      }
      if (neverSort === 'location') {
        return (a.part.location || 'zzz').localeCompare(b.part.location || 'zzz');
      }
      if (neverSort === 'code') {
        return a.part.itemCode.localeCompare(b.part.itemCode);
      }
      if (b.stockValue !== a.stockValue) return b.stockValue - a.stockValue;
      return b.part.currentQty - a.part.currentQty;
    });
    return list;
  }, [neverIssuedRows, searchQuery, decisionFilter, neverSort]);

  // Filtered Overstock rows
  const filteredOverRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = overstockRows.filter((r) => {
      const p = r.part;
      if (decisionFilter === 'RETURN' && r.decision !== 'return') return false;
      if (decisionFilter === 'KEEP' && r.decision !== 'keep') return false;
      if (decisionFilter === 'UNDECIDED' && r.decision !== null) return false;
      if (decisionFilter === 'WH_ZERO' && p.totalWarehouseStock > 0) return false;
      if (decisionFilter === 'SEVERE' && !r.isSevere) return false;
      if (decisionFilter === 'FP' && !isPartFp(p)) return false;
      if (decisionFilter === 'LP' && !isPartLp(p)) return false;
      if (q) {
        const hay = `${p.itemCode} ${p.alternatorItemCode} ${p.description} ${p.model} ${p.group} ${p.cat} ${p.location} ${p.fastLocal}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (overSort === 'months') {
        if (b.monthsCover !== a.monthsCover) return b.monthsCover - a.monthsCover;
        return b.excessValue - a.excessValue;
      }
      if (overSort === 'excess_qty') {
        if (b.excessQty !== a.excessQty) return b.excessQty - a.excessQty;
        return b.excessValue - a.excessValue;
      }
      if (overSort === 'qty') {
        if (b.part.currentQty !== a.part.currentQty) return b.part.currentQty - a.part.currentQty;
        return b.excessValue - a.excessValue;
      }
      if (b.excessValue !== a.excessValue) return b.excessValue - a.excessValue;
      return b.monthsCover - a.monthsCover;
    });
    return list;
  }, [overstockRows, searchQuery, decisionFilter, overSort]);

  // Mode KPI totals
  const neverTotals = useMemo(() => {
    const units = neverIssuedRows.reduce((s, r) => s + Math.max(0, r.part.currentQty), 0);
    const value = neverIssuedRows.reduce((s, r) => s + r.stockValue, 0);
    const whZeroCount = neverIssuedRows.filter((r) => r.part.totalWarehouseStock <= 0).length;
    const markedReturn = neverIssuedRows.filter((r) => r.decision === 'return').length;
    const markedKeep = neverIssuedRows.filter((r) => r.decision === 'keep').length;
    const undecided = neverIssuedRows.filter((r) => r.decision === null).length;
    return { count: neverIssuedRows.length, units, value, whZeroCount, markedReturn, markedKeep, undecided };
  }, [neverIssuedRows]);

  const overTotals = useMemo(() => {
    const excessUnits = overstockRows.reduce((s, r) => s + r.excessQty, 0);
    const excessValue = overstockRows.reduce((s, r) => s + r.excessValue, 0);
    const severeCount = overstockRows.filter((r) => r.isSevere).length;
    const whZeroCount = overstockRows.filter((r) => r.part.totalWarehouseStock <= 0).length;
    const markedReturn = overstockRows.filter((r) => r.decision === 'return').length;
    const markedKeep = overstockRows.filter((r) => r.decision === 'keep').length;
    const undecided = overstockRows.filter((r) => r.decision === null).length;
    return {
      count: overstockRows.length,
      excessUnits,
      excessValue,
      severeCount,
      whZeroCount,
      markedReturn,
      markedKeep,
      undecided,
    };
  }, [overstockRows]);

  const handleExportCurrentCsv = () => {
    if (mode === 'never_issued') {
      const header = [
        'Item Code',
        'Alt Code',
        'Description',
        'Group',
        'F/L',
        'FP/LP',
        'Model',
        'CAT / OB',
        'Location',
        'Current Qty',
        'WH Total',
        'SPD Stock',
        'SPD TR',
        'KP WH',
        `Unit Price (${priceLabel})`,
        `Stock Value (${priceLabel})`,
        'Issue Status',
        'Decision',
      ];
      const rows = filteredNeverRows.map((r) => [
        r.part.itemCode,
        r.part.alternatorItemCode,
        r.part.description,
        r.part.group,
        r.part.fastLocal,
        r.part.purchaseTypeLabel,
        r.part.model,
        formatCatOb(r.part.cat, r.part.ob),
        r.part.location,
        r.part.currentQty,
        r.part.totalWarehouseStock,
        r.part.spdStock,
        r.part.spdTr,
        r.part.kpWh,
        r.unitPrice.toFixed(2),
        r.stockValue.toFixed(2),
        r.isAllTimeNever ? 'Never Issued (All Time)' : `0 Issued in ${report.windowLabel}`,
        r.decision === 'return' ? 'Return to WH' : r.decision === 'keep' ? 'Keep' : 'Undecided',
      ]);
      const csv = [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
      triggerCsvDownload('never-issued-stock-list.csv', csv);
    } else {
      const header = [
        'Item Code',
        'Alt Code',
        'Description',
        'Group',
        'F/L',
        'FP/LP',
        'FMS',
        'ABC',
        'Model',
        'Location',
        'Avg Monthly Qty',
        'Current Qty',
        'Months Cover',
        `Keep Qty (${effectiveKeepMonths} mo)`,
        'Excess / Return Qty',
        `Unit Price (${priceLabel})`,
        `Excess Value (${priceLabel})`,
        'WH Total',
        'SPD Stock',
        'SPD TR',
        'KP WH',
        'Decision',
      ];
      const rows = filteredOverRows.map((r) => [
        r.part.itemCode,
        r.part.alternatorItemCode,
        r.part.description,
        r.part.group,
        r.part.fastLocal,
        r.part.purchaseTypeLabel,
        r.part.fmsClass,
        r.part.abcClass,
        r.part.model,
        r.part.location,
        r.part.avgMonthlyQty.toFixed(2),
        r.part.currentQty,
        r.monthsCover.toFixed(1),
        r.keepQty,
        r.excessQty,
        r.unitPrice.toFixed(2),
        r.excessValue.toFixed(2),
        r.part.totalWarehouseStock,
        r.part.spdStock,
        r.part.spdTr,
        r.part.kpWh,
        r.decision === 'return' ? 'Return to WH' : r.decision === 'keep' ? 'Keep' : 'Undecided',
      ]);
      const csv = [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
      triggerCsvDownload(`overstock-list-${thresholdMonths}m-plus.csv`, csv);
    }
  };

  const handleExportReturnListCsv = () => {
    const header = [
      'Item Code',
      'Alt Code',
      'Description',
      'Group',
      'F/L',
      'FP/LP',
      'Model',
      'Location',
      'Return Reason',
      'Current Qty',
      'Keep Qty',
      'Suggested Return Qty',
      `Unit Price (${priceLabel})`,
      `Return Value (${priceLabel})`,
      'WH Total',
      'SPD Stock',
      'KP WH',
    ];
    const rows = returnSummary.items.map((x) => [
      x.part.itemCode,
      x.part.alternatorItemCode,
      x.part.description,
      x.part.group,
      x.part.fastLocal,
      x.part.purchaseTypeLabel,
      x.part.model,
      x.part.location,
      x.reason,
      x.part.currentQty,
      x.keepQty,
      x.returnQty,
      x.unitPrice.toFixed(2),
      x.returnValue.toFixed(2),
      x.part.totalWarehouseStock,
      x.part.spdStock,
      x.part.kpWh,
    ]);
    const csv = [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    triggerCsvDownload('warehouse-return-list.csv', csv);
  };

  const renderDecisionButtons = (code: string, current: DecisionValue | null) => (
    <div
      className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg shrink-0"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => toggleDecision(code, 'return')}
        className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
          current === 'return'
            ? 'bg-[#1e40af] text-white shadow-sm'
            : 'text-slate-600 hover:text-slate-900'
        }`}
        title="Mark to return to Warehouse"
      >
        <RotateCcw className="w-3 h-3" aria-hidden="true" />
        Return
      </button>
      <button
        type="button"
        onClick={() => toggleDecision(code, 'keep')}
        className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
          current === 'keep'
            ? 'bg-emerald-700 text-white shadow-sm'
            : 'text-slate-600 hover:text-slate-900'
        }`}
        title="Keep in workshop stock"
      >
        <Check className="w-3 h-3" aria-hidden="true" />
        Keep
      </button>
    </div>
  );

  const activeTotalCount = mode === 'never_issued' ? neverTotals.count : overTotals.count;
  const activeWhZero = mode === 'never_issued' ? neverTotals.whZeroCount : overTotals.whZeroCount;
  const activeMarkedReturn =
    mode === 'never_issued' ? neverTotals.markedReturn : overTotals.markedReturn;
  const activeMarkedKeep =
    mode === 'never_issued' ? neverTotals.markedKeep : overTotals.markedKeep;
  const activeUndecided =
    mode === 'never_issued' ? neverTotals.undecided : overTotals.undecided;

  return (
    <div className="space-y-4">
      {/* Header Surface */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-bold text-slate-900">
              {mode === 'never_issued'
                ? 'Never Issued & Return Review'
                : 'Overstock & Excess Return'}
            </h2>
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
              <button
                type="button"
                onClick={() => onSwitchMode('never_issued')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'never_issued'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Never Issued ({neverTotals.count})
              </button>
              <button
                type="button"
                onClick={() => onSwitchMode('overstock')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'overstock'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Overstock ({overTotals.count})
              </button>
            </div>
          </div>
          <p className="text-xs text-slate-500">
            {mode === 'never_issued'
              ? 'Items sitting in workshop stock with zero usage. Mark each item Return or Keep to build your Warehouse Return list.'
              : `Items with stock covering ${thresholdMonths}+ months of normal demand. Suggested return keeps ${effectiveKeepMonths} months on hand.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {mode === 'overstock' && (
            <>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <span className="whitespace-nowrap">Overstock</span>
                <select
                  aria-label="Overstock threshold months"
                  value={thresholdMonths}
                  onChange={(e) => setThresholdMonths(Number(e.target.value))}
                  className="h-8 px-2 text-xs font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  <option value={3}>&ge; 3 mo</option>
                  <option value={4}>&ge; 4 mo</option>
                  <option value={6}>&ge; 6 mo</option>
                  <option value={9}>&ge; 9 mo</option>
                  <option value={12}>&ge; 12 mo</option>
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <span className="whitespace-nowrap">Keep</span>
                <select
                  aria-label="Months of stock to keep"
                  value={effectiveKeepMonths}
                  onChange={(e) => setKeepMonths(Number(e.target.value))}
                  className="h-8 px-2 text-xs font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  {[1, 2, 3, 4, 6]
                    .filter((m) => m < thresholdMonths)
                    .map((m) => (
                      <option key={m} value={m}>
                        {m} mo
                      </option>
                    ))}
                </select>
              </label>
            </>
          )}

          <button
            type="button"
            onClick={handleExportCurrentCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export List CSV
          </button>
        </div>
      </section>

      {/* 4-Column KPI Strip */}
      {mode === 'never_issued' ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Never-Issued SKUs</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {neverTotals.count.toLocaleString('en-US')}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
              {totalInStockSkus > 0
                ? `${((neverTotals.count / totalInStockSkus) * 100).toFixed(1)}% of stocked SKUs`
                : '0% of stocked SKUs'}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Idle Units</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {formatQty(neverTotals.units)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
              {neverTotals.whZeroCount} SKUs have 0 in WH
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Locked Value ({priceLabel})</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-red-700 mt-1">
              {formatCompactCurrency(neverTotals.value)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
              {formatCurrency(neverTotals.value)}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Marked Return (All)</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#1e40af] mt-1">
              {returnSummary.count}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
              {formatQty(returnSummary.totalUnits)} pcs · {formatCompactCurrency(returnSummary.totalValue)}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">
              Overstock SKUs (&ge; {thresholdMonths}m)
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {overTotals.count.toLocaleString('en-US')}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
              {overTotals.severeCount} severe (&ge; 12 mo cover)
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Excess Returnable Qty</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">
              {formatQty(overTotals.excessUnits)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
              Above {effectiveKeepMonths}-mo keep target
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Excess Value ({priceLabel})</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">
              {formatCompactCurrency(overTotals.excessValue)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
              {formatCurrency(overTotals.excessValue)}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Marked Return (All)</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-[#1e40af] mt-1">
              {returnSummary.count}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
              {formatQty(returnSummary.totalUnits)} pcs · {formatCompactCurrency(returnSummary.totalValue)}
            </div>
          </div>
        </div>
      )}

      {/* Combined Warehouse Return List Banner */}
      {returnSummary.count > 0 && (
        <div className="bg-blue-50/70 border border-blue-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-xs sm:text-sm text-slate-800">
            <strong className="font-semibold text-[#1e40af] tabular-nums">
              {returnSummary.count} items
            </strong>{' '}
            marked for Warehouse Return (
            <span className="font-mono tabular-nums font-semibold">
              {formatQty(returnSummary.totalUnits)} pcs
            </span>{' '}
            ·{' '}
            <span className="font-mono tabular-nums font-semibold">
              {formatCurrency(returnSummary.totalValue)}
            </span>{' '}
            {priceLabel}). Saved automatically in this browser.
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportReturnListCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export Return List CSV
            </button>
            <button
              type="button"
              onClick={clearAllDecisions}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
            >
              Clear Decisions
            </button>
          </div>
        </div>
      )}

      {/* Filter & Table Surface */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-col lg:flex-row gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Itemcode, Alt Code, Description, Model, Group, or Location..."
                className="w-full h-9 pl-9 pr-3 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
              />
            </div>

            {mode === 'never_issued' ? (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setAllTimeOnly(true)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      allTimeOnly ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Never (All Time)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllTimeOnly(false)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      !allTimeOnly ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    0 in {report.windowLabel}
                  </button>
                </div>

                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={onlyInStock}
                    onChange={(e) => setOnlyInStock(e.target.checked)}
                    className="rounded border-slate-300 text-[#1e40af]"
                  />
                  In Stock Only
                </label>

                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 shrink-0">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  <select
                    aria-label="Sort never issued items"
                    value={neverSort}
                    onChange={(e) => setNeverSort(e.target.value as NeverIssuedSort)}
                    className="h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  >
                    <option value="value">Sort: Stock Value</option>
                    <option value="qty">Sort: Current Qty</option>
                    <option value="wh_low">Sort: WH Low / 0 First</option>
                    <option value="location">Sort: Location</option>
                    <option value="code">Sort: Item Code</option>
                  </select>
                </label>
              </div>
            ) : (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 shrink-0">
                <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                <select
                  aria-label="Sort overstock items"
                  value={overSort}
                  onChange={(e) => setOverSort(e.target.value as OverstockSort)}
                  className="h-9 px-2.5 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  <option value="excess_value">Sort: Excess Value</option>
                  <option value="months">Sort: Months Cover</option>
                  <option value="excess_qty">Sort: Excess Qty</option>
                  <option value="qty">Sort: Current Qty</option>
                </select>
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
              {(
                [
                  { id: 'ALL', label: `All (${activeTotalCount})` },
                  { id: 'UNDECIDED', label: `Undecided (${activeUndecided})` },
                  { id: 'RETURN', label: `Return (${activeMarkedReturn})` },
                  { id: 'KEEP', label: `Keep (${activeMarkedKeep})` },
                  ...(mode === 'overstock'
                    ? [{ id: 'SEVERE' as const, label: `≥ 12M (${overTotals.severeCount})` }]
                    : []),
                  { id: 'WH_ZERO', label: `WH = 0 (${activeWhZero})` },
                  { id: 'FP', label: 'FP' },
                  { id: 'LP', label: 'LP' },
                ] as { id: DecisionFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDecisionFilter(tab.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    decisionFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Clear search
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Table Content */}
        {mode === 'never_issued' ? (
          <>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse min-w-[960px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="pl-4 pr-2 py-2.5 text-right">#</th>
                    <th className="px-3 py-2.5">Itemcode / Description</th>
                    <th className="px-2.5 py-2.5">Group · F/L</th>
                    <th className="px-2.5 py-2.5">Location</th>
                    <th className="px-2.5 py-2.5 text-right">Current Qty</th>
                    <th className="px-2.5 py-2.5 text-right">WH Stock</th>
                    <th className="px-2.5 py-2.5 text-right">{priceLabel}</th>
                    <th className="px-2.5 py-2.5 text-right">Stock Value</th>
                    <th className="px-2.5 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">WH Return Decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredNeverRows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-sm text-slate-500">
                        No never-issued items match this filter.
                      </td>
                    </tr>
                  ) : (
                    filteredNeverRows.slice(0, 250).map((r, idx) => {
                      const p = r.part;
                      return (
                        <tr
                          key={p.normalizedCode}
                          onClick={() => onSelectPart(p)}
                          className={`hover:bg-slate-50 transition-colors cursor-pointer ${
                            r.decision === 'return'
                              ? 'bg-blue-50/40'
                              : r.decision === 'keep'
                              ? 'bg-emerald-50/30'
                              : ''
                          }`}
                        >
                          <td className="pl-4 pr-2 py-2.5 text-right font-mono tabular-nums text-slate-400">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-2.5 max-w-[260px]">
                            <div className="font-mono tabular-nums font-semibold text-[#1e40af] truncate">
                              {p.itemCode}
                            </div>
                            <div className="text-[11px] text-slate-600 truncate">
                              {p.description || '—'}
                            </div>
                          </td>
                          <td className="px-2.5 py-2.5 whitespace-nowrap text-slate-600">
                            <div>{[p.group, p.fastLocal].filter(Boolean).join(' · ') || '—'}</div>
                            <div className="text-[10px] text-slate-500 font-mono">
                              {formatCatOb(p.cat, p.ob)}
                            </div>
                          </td>
                          <td className="px-2.5 py-2.5 whitespace-nowrap font-mono text-slate-700">
                            {p.location || '—'}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatQty(p.currentQty)}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono tabular-nums">
                            {p.totalWarehouseStock <= 0 ? (
                              <span className="text-amber-700 font-medium">0</span>
                            ) : (
                              <>
                                <div className="text-slate-700">
                                  {formatQty(p.totalWarehouseStock)}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  S:{formatQty(p.spdStock)} T:{formatQty(p.spdTr)} K:{formatQty(p.kpWh)}
                                </div>
                              </>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-slate-700">
                            {r.unitPrice > 0 ? formatCurrency(r.unitPrice) : '—'}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {r.stockValue > 0 ? formatCurrency(r.stockValue) : '—'}
                          </td>
                          <td className="px-2.5 py-2.5 whitespace-nowrap">
                            {r.isAllTimeNever ? (
                              <span className="text-red-700 font-medium">Never Issued</span>
                            ) : (
                              <span className="text-slate-600">0 in {report.windowLabel}</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {renderDecisionButtons(p.normalizedCode, r.decision)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="lg:hidden divide-y divide-slate-100">
              {filteredNeverRows.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500">
                  No never-issued items match this filter.
                </div>
              ) : (
                filteredNeverRows.slice(0, 120).map((r) => {
                  const p = r.part;
                  return (
                    <div
                      key={p.normalizedCode}
                      onClick={() => onSelectPart(p)}
                      className={`p-4 space-y-2 cursor-pointer ${
                        r.decision === 'return'
                          ? 'bg-blue-50/40'
                          : r.decision === 'keep'
                          ? 'bg-emerald-50/30'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-semibold text-[#1e40af]">
                            {p.itemCode}
                          </div>
                          <div className="text-xs text-slate-700 truncate">
                            {p.description || '—'}
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div className="text-xs font-bold text-slate-900">
                            {formatQty(p.currentQty)} pcs
                          </div>
                          <div className="text-[11px] text-slate-600">
                            {r.stockValue > 0 ? formatCurrency(r.stockValue) : '—'}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          WH {formatQty(p.totalWarehouseStock)}
                          {p.fastLocal ? ` · ${p.fastLocal}` : ''}
                          {p.location ? ` · ${p.location}` : ''}
                        </div>
                        {renderDecisionButtons(p.normalizedCode, r.decision)}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {filteredNeverRows.length > 250 && (
              <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-500 tabular-nums">
                Showing top 250 of {filteredNeverRows.length} items. Use search or Export List CSV for the full list.
              </div>
            )}
          </>
        ) : (
          <>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse min-w-[980px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="pl-4 pr-2 py-2.5 text-right">#</th>
                    <th className="px-3 py-2.5">Itemcode / Description</th>
                    <th className="px-2.5 py-2.5">F/L · Class</th>
                    <th className="px-2.5 py-2.5 text-right">Avg / Mo</th>
                    <th className="px-2.5 py-2.5 text-right">Current Qty</th>
                    <th className="px-2.5 py-2.5 text-right">Cover</th>
                    <th className="px-2.5 py-2.5 text-right">Keep ({effectiveKeepMonths}m)</th>
                    <th className="px-2.5 py-2.5 text-right">Excess Qty</th>
                    <th className="px-2.5 py-2.5 text-right">Excess Val ({priceLabel})</th>
                    <th className="px-2.5 py-2.5 text-right">WH Stock</th>
                    <th className="px-4 py-2.5 text-right">WH Return Decision</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOverRows.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-10 text-center text-sm text-slate-500">
                        No overstock items (&ge; {thresholdMonths} months cover) match this filter.
                      </td>
                    </tr>
                  ) : (
                    filteredOverRows.slice(0, 250).map((r, idx) => {
                      const p = r.part;
                      return (
                        <tr
                          key={p.normalizedCode}
                          onClick={() => onSelectPart(p)}
                          className={`hover:bg-slate-50 transition-colors cursor-pointer ${
                            r.decision === 'return'
                              ? 'bg-blue-50/40'
                              : r.decision === 'keep'
                              ? 'bg-emerald-50/30'
                              : ''
                          }`}
                        >
                          <td className="pl-4 pr-2 py-2.5 text-right font-mono tabular-nums text-slate-400">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-2.5 max-w-[260px]">
                            <div className="font-mono tabular-nums font-semibold text-[#1e40af] truncate">
                              {p.itemCode}
                            </div>
                            <div className="text-[11px] text-slate-600 truncate">
                              {p.description || '—'}
                            </div>
                          </td>
                          <td className="px-2.5 py-2.5 whitespace-nowrap text-slate-600 font-mono">
                            <div>
                              {p.fastLocal || p.purchaseTypeLabel || '—'} · {p.fmsClass}/{p.abcClass}
                            </div>
                            {p.location && (
                              <div className="text-[10px] text-slate-400">{p.location}</div>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-slate-700">
                            {formatRate(p.avgMonthlyQty)}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatQty(p.currentQty)}
                          </td>
                          <td
                            className={`px-2.5 py-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                              r.isSevere ? 'text-red-700' : 'text-amber-700'
                            }`}
                          >
                            {formatMonthsCover(r.monthsCover)}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-slate-600">
                            {formatQty(r.keepQty)}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono tabular-nums font-bold text-[#1e40af]">
                            {formatQty(r.excessQty)}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {r.excessValue > 0 ? formatCurrency(r.excessValue) : '—'}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono tabular-nums">
                            {p.totalWarehouseStock <= 0 ? (
                              <span className="text-amber-700 font-medium">0</span>
                            ) : (
                              <>
                                <div className="text-slate-700">
                                  {formatQty(p.totalWarehouseStock)}
                                </div>
                                <div className="text-[10px] text-slate-400">
                                  S:{formatQty(p.spdStock)} T:{formatQty(p.spdTr)} K:{formatQty(p.kpWh)}
                                </div>
                              </>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {renderDecisionButtons(p.normalizedCode, r.decision)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="lg:hidden divide-y divide-slate-100">
              {filteredOverRows.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500">
                  No overstock items (&ge; {thresholdMonths} months cover) match this filter.
                </div>
              ) : (
                filteredOverRows.slice(0, 120).map((r) => {
                  const p = r.part;
                  return (
                    <div
                      key={p.normalizedCode}
                      onClick={() => onSelectPart(p)}
                      className={`p-4 space-y-2 cursor-pointer ${
                        r.decision === 'return'
                          ? 'bg-blue-50/40'
                          : r.decision === 'keep'
                          ? 'bg-emerald-50/30'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-semibold text-[#1e40af]">
                            {p.itemCode}
                          </div>
                          <div className="text-xs text-slate-700 truncate">
                            {p.description || '—'}
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div
                            className={`text-xs font-bold ${
                              r.isSevere ? 'text-red-700' : 'text-amber-700'
                            }`}
                          >
                            {formatMonthsCover(r.monthsCover)}
                          </div>
                          <div className="text-[11px] font-semibold text-[#1e40af]">
                            Excess {formatQty(r.excessQty)} pcs
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          Stk {formatQty(p.currentQty)} · Avg {formatRate(p.avgMonthlyQty)} ·{' '}
                          {r.excessValue > 0 ? formatCompactCurrency(r.excessValue) : '—'}
                        </div>
                        {renderDecisionButtons(p.normalizedCode, r.decision)}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {filteredOverRows.length > 250 && (
              <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-500 tabular-nums">
                Showing top 250 of {filteredOverRows.length} items. Use search or Export List CSV for the full list.
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
