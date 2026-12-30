import { useMemo, useState } from 'react';
import { ArrowUpDown, Download, Search, X } from 'lucide-react';
import type {
  AbcClass,
  FmsClass,
  InventoryPartAnalytics,
  InventoryPriceSegment,
  InventoryReport,
  InventorySettings,
} from '../types';
import {
  formatCompactCurrency,
  formatCurrency,
  formatRate,
  getAbcLabel,
  getFmsLabel,
  getPriceForSegment,
  getPriceSegmentLabel,
} from '../utils/inventoryEngine';
import { escapeCsvCell, formatQty, triggerCsvDownload } from '../utils/reportEngine';

type GapFilter = 'OUT' | 'WH_FIX' | 'ORDER_URGENT' | 'LOW_COVER' | 'ALL_ACTIVE';
type GapSort = 'impact' | 'risk' | 'lines' | 'cover';
type LeftBreakdownTab = 'fms' | 'abc';
type RightBreakdownTab = 'category' | 'model';

interface FillRateViewProps {
  report: InventoryReport;
  inventorySettings: InventorySettings;
  onSelectPart: (part: InventoryPartAnalytics) => void;
  onSwitchToFp?: () => void;
}

interface BucketFillMetrics {
  key: string;
  label: string;
  activeSkus: number;
  inStockSkus: number;
  inStockWithWhSkus: number;
  outSkus: number;
  totalLines: number;
  inStockLines: number;
  inStockWithWhLines: number;
  totalValue: number;
  inStockValue: number;
  monthlyRiskValue: number;
  lineFillPct: number;
  lineFillWithWhPct: number;
  skuFillPct: number;
  valueFillPct: number;
}

function createEmptyBucket(key: string, label: string): BucketFillMetrics {
  return {
    key,
    label,
    activeSkus: 0,
    inStockSkus: 0,
    inStockWithWhSkus: 0,
    outSkus: 0,
    totalLines: 0,
    inStockLines: 0,
    inStockWithWhLines: 0,
    totalValue: 0,
    inStockValue: 0,
    monthlyRiskValue: 0,
    lineFillPct: 0,
    lineFillWithWhPct: 0,
    skuFillPct: 0,
    valueFillPct: 0,
  };
}

function finalizeBucket(b: BucketFillMetrics): BucketFillMetrics {
  return {
    ...b,
    lineFillPct: b.totalLines > 0 ? (b.inStockLines / b.totalLines) * 100 : 0,
    lineFillWithWhPct: b.totalLines > 0 ? (b.inStockWithWhLines / b.totalLines) * 100 : 0,
    skuFillPct: b.activeSkus > 0 ? (b.inStockSkus / b.activeSkus) * 100 : 0,
    valueFillPct: b.totalValue > 0 ? (b.inStockValue / b.totalValue) * 100 : 0,
  };
}

function getFillTone(pct: number, target: number): {
  text: string;
  bar: string;
  label: string;
} {
  if (pct >= target) {
    return { text: 'text-emerald-700', bar: 'bg-emerald-600', label: 'On Target' };
  }
  if (pct >= Math.max(50, target - 15)) {
    return { text: 'text-amber-700', bar: 'bg-amber-500', label: 'Below Target' };
  }
  return { text: 'text-red-700', bar: 'bg-red-600', label: 'Critical Gap' };
}

function formatPct(val: number): string {
  if (!Number.isFinite(val)) return '0.0%';
  return `${val.toFixed(1)}%`;
}

/**
 * Fill Rate strictly covers FP Items (F) only. LP Items (L) are excluded.
 * Trusts the Current Stock F/L column first, then falls back to Issue Report FP/LP label.
 */
export function isFpFillRatePart(p: InventoryPartAnalytics): boolean {
  const fl = (p.fastLocal || '').trim().toLowerCase();
  const isFlFp = fl === 'f' || fl === 'fp' || fl.includes('foreign');
  const isFlLp = fl === 'l' || fl === 'lp' || fl.includes('local');

  if (isFlLp) return false;
  if (isFlFp) return true;

  return (p.purchaseTypeLabel || '').trim() === 'FP Items';
}

export function computeQuickLineFillRate(
  parts: InventoryPartAnalytics[],
  includeAllTypes = false
): {
  lineFillPct: number;
  lineFillWithWhPct: number;
  activeSkus: number;
  inStockSkus: number;
  outSkus: number;
} {
  let totalLines = 0;
  let inStockLines = 0;
  let inStockWithWhLines = 0;
  let activeSkus = 0;
  let inStockSkus = 0;
  let outSkus = 0;

  for (const p of parts) {
    if (p.issuedQtyInWindow <= 0) continue;
    if (!includeAllTypes && !isFpFillRatePart(p)) continue;
    const lines = p.issueLinesInWindow > 0 ? p.issueLinesInWindow : 1;
    activeSkus += 1;
    totalLines += lines;
    const hasWorkshop = p.currentQty > 0;
    const hasAny = hasWorkshop || p.totalWarehouseStock > 0;
    if (hasWorkshop) {
      inStockSkus += 1;
      inStockLines += lines;
    } else {
      outSkus += 1;
    }
    if (hasAny) {
      inStockWithWhLines += lines;
    }
  }

  return {
    lineFillPct: totalLines > 0 ? (inStockLines / totalLines) * 100 : 0,
    lineFillWithWhPct: totalLines > 0 ? (inStockWithWhLines / totalLines) * 100 : 0,
    activeSkus,
    inStockSkus,
    outSkus,
  };
}

function getUnitPriceActive(p: InventoryPartAnalytics, segment: InventoryPriceSegment): number {
  const segPrice = getPriceForSegment(p, segment);
  if (segPrice > 0) return segPrice;
  if (p.issuedQtyInWindow > 0 && p.consumptionValueActive > 0) {
    return p.consumptionValueActive / p.issuedQtyInWindow;
  }
  return 0;
}

export function FillRateView({
  report,
  inventorySettings,
  onSelectPart,
  onSwitchToFp,
}: FillRateViewProps) {
  const [targetPct, setTargetPct] = useState<number>(90);
  const [gapFilter, setGapFilter] = useState<GapFilter>('OUT');
  const [gapSort, setGapSort] = useState<GapSort>('impact');
  const [leftTab, setLeftTab] = useState<LeftBreakdownTab>('fms');
  const [rightTab, setRightTab] = useState<RightBreakdownTab>('category');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBucket, setSelectedBucket] = useState<{
    kind: 'fms' | 'abc' | 'category' | 'model';
    value: string;
    label: string;
  } | null>(null);

  const segment = inventorySettings.priceSegment;
  const priceLabel = getPriceSegmentLabel(segment);
  const isLubricantScope = inventorySettings.itemScope === 'lubricant';

  const analytics = useMemo(() => {
    const allActiveParts = report.parts.filter((p) => p.issuedQtyInWindow > 0);
    const activeParts = isLubricantScope
      ? allActiveParts
      : allActiveParts.filter(isFpFillRatePart);
    const excludedNonFpSkus = isLubricantScope ? 0 : allActiveParts.length - activeParts.length;
    let totalLines = 0;
    let inStockLines = 0;
    let inStockWithWhLines = 0;
    let inStockSkus = 0;
    let inStockWithWhSkus = 0;
    let outSkus = 0;
    let outFixableByWhSkus = 0;
    let outFixableByWhLines = 0;
    let outNoWhSkus = 0;
    let lowCoverSkus = 0;
    let totalValue = 0;
    let inStockValue = 0;
    let totalMonthlyQty = 0;
    let coveredMonthlyQty = 0;
    let coveredMonthlyQtyWithWh = 0;
    let totalMonthlyRiskValue = 0;

    const fmsMap = new Map<string, BucketFillMetrics>();
    const abcMap = new Map<string, BucketFillMetrics>();
    const categoryMap = new Map<string, BucketFillMetrics>();
    const modelMap = new Map<string, BucketFillMetrics>();

    const bumpBucket = (
      map: Map<string, BucketFillMetrics>,
      key: string,
      label: string,
      lines: number,
      hasWs: boolean,
      hasAny: boolean,
      val: number,
      riskVal: number
    ) => {
      let b = map.get(key);
      if (!b) {
        b = createEmptyBucket(key, label);
        map.set(key, b);
      }
      b.activeSkus += 1;
      b.totalLines += lines;
      b.totalValue += val;
      b.monthlyRiskValue += riskVal;
      if (hasWs) {
        b.inStockSkus += 1;
        b.inStockLines += lines;
        b.inStockValue += val;
      } else {
        b.outSkus += 1;
      }
      if (hasAny) {
        b.inStockWithWhSkus += 1;
        b.inStockWithWhLines += lines;
      }
    };

    const enriched: {
      part: InventoryPartAnalytics;
      lines: number;
      unitPrice: number;
      monthlyShortfallQty: number;
      monthlyRiskValue: number;
      lineImpactPct: number;
      isOut: boolean;
      isLowCover: boolean;
      hasWh: boolean;
      actionLabel: string;
      actionTone: string;
    }[] = [];

    for (const p of activeParts) {
      const lines = p.issueLinesInWindow > 0 ? p.issueLinesInWindow : 1;
      const hasWs = p.currentQty > 0;
      const hasWh = p.totalWarehouseStock > 0;
      const hasAny = hasWs || hasWh;
      const unitPrice = getUnitPriceActive(p, segment);
      const val = p.consumptionValueActive;
      const avgMo = Math.max(0, p.avgMonthlyQty);
      const wsPositive = Math.max(0, p.currentQty);
      const combinedPositive = wsPositive + Math.max(0, p.totalWarehouseStock);
      const monthlyShortfallQty = Math.max(0, avgMo - wsPositive);
      const monthlyRiskValue = monthlyShortfallQty * unitPrice;
      const isLowCover =
        hasWs &&
        p.stockCoverDays !== null &&
        p.stockCoverDays <= inventorySettings.reorderCoverDays;

      totalLines += lines;
      totalValue += val;
      totalMonthlyQty += avgMo;
      coveredMonthlyQty += Math.min(wsPositive, avgMo);
      coveredMonthlyQtyWithWh += Math.min(combinedPositive, avgMo);
      totalMonthlyRiskValue += monthlyRiskValue;

      if (hasWs) {
        inStockSkus += 1;
        inStockLines += lines;
        inStockValue += val;
        if (isLowCover) lowCoverSkus += 1;
      } else {
        outSkus += 1;
        if (hasWh) {
          outFixableByWhSkus += 1;
          outFixableByWhLines += lines;
        } else {
          outNoWhSkus += 1;
        }
      }

      if (hasAny) {
        inStockWithWhSkus += 1;
        inStockWithWhLines += lines;
      }

      const fmsKey = p.fmsClass;
      bumpBucket(fmsMap, fmsKey, `${fmsKey} · ${getFmsLabel(fmsKey)}`, lines, hasWs, hasAny, val, monthlyRiskValue);

      const abcKey = p.abcClass;
      bumpBucket(abcMap, abcKey, `${abcKey} · ${getAbcLabel(abcKey)}`, lines, hasWs, hasAny, val, monthlyRiskValue);

      const catKey = (p.cat || p.group || 'Uncategorized').trim() || 'Uncategorized';
      bumpBucket(categoryMap, catKey, catKey, lines, hasWs, hasAny, val, monthlyRiskValue);

      const modelKey = (p.model || 'Unspecified').trim() || 'Unspecified';
      bumpBucket(modelMap, modelKey, modelKey, lines, hasWs, hasAny, val, monthlyRiskValue);

      let actionLabel = 'In Stock';
      let actionTone = 'text-emerald-700';
      if (!hasWs) {
        if (hasWh) {
          actionLabel = 'Transfer from WH';
          actionTone = 'text-[#1e40af] font-medium';
        } else {
          actionLabel = 'Order Now (No WH)';
          actionTone = 'text-red-700 font-semibold';
        }
      } else if (isLowCover) {
        if (hasWh) {
          actionLabel = 'Top Up from WH';
          actionTone = 'text-amber-800 font-medium';
        } else {
          actionLabel = 'Reorder Soon';
          actionTone = 'text-amber-700 font-medium';
        }
      }

      enriched.push({
        part: p,
        lines,
        unitPrice,
        monthlyShortfallQty,
        monthlyRiskValue,
        lineImpactPct: 0, // filled below once totalLines is final
        isOut: !hasWs,
        isLowCover,
        hasWh,
        actionLabel,
        actionTone,
      });
    }

    // Populate exact % lift in Line Fill Rate if each out-of-stock part is restocked
    for (const row of enriched) {
      row.lineImpactPct =
        row.isOut && totalLines > 0 ? (row.lines / totalLines) * 100 : 0;
    }

    const fmsOrder: FmsClass[] = ['F', 'M', 'S', 'N'];
    const abcOrder: AbcClass[] = ['A', 'B', 'C', 'N'];

    const fmsBreakdown = fmsOrder
      .map((k) => fmsMap.get(k))
      .filter((x): x is BucketFillMetrics => Boolean(x))
      .map(finalizeBucket);

    const abcBreakdown = abcOrder
      .map((k) => abcMap.get(k))
      .filter((x): x is BucketFillMetrics => Boolean(x))
      .map(finalizeBucket);

    const categoryBreakdown = Array.from(categoryMap.values())
      .map(finalizeBucket)
      .sort((a, b) => {
        const aGapLines = a.totalLines - a.inStockLines;
        const bGapLines = b.totalLines - b.inStockLines;
        if (bGapLines !== aGapLines) return bGapLines - aGapLines;
        return a.lineFillPct - b.lineFillPct;
      });

    const modelBreakdown = Array.from(modelMap.values())
      .map(finalizeBucket)
      .sort((a, b) => {
        const aGapLines = a.totalLines - a.inStockLines;
        const bGapLines = b.totalLines - b.inStockLines;
        if (bGapLines !== aGapLines) return bGapLines - aGapLines;
        return a.lineFillPct - b.lineFillPct;
      });

    const lineFillPct = totalLines > 0 ? (inStockLines / totalLines) * 100 : 0;
    const lineFillWithWhPct = totalLines > 0 ? (inStockWithWhLines / totalLines) * 100 : 0;
    const skuFillPct = activeParts.length > 0 ? (inStockSkus / activeParts.length) * 100 : 0;
    const skuFillWithWhPct =
      activeParts.length > 0 ? (inStockWithWhSkus / activeParts.length) * 100 : 0;
    const valueFillPct = totalValue > 0 ? (inStockValue / totalValue) * 100 : 0;
    const qtyCoverPct = totalMonthlyQty > 0 ? (coveredMonthlyQty / totalMonthlyQty) * 100 : 0;
    const qtyCoverWithWhPct =
      totalMonthlyQty > 0 ? (coveredMonthlyQtyWithWh / totalMonthlyQty) * 100 : 0;

    return {
      activeSkuCount: activeParts.length,
      excludedNonFpSkus,
      inStockSkus,
      inStockWithWhSkus,
      outSkus,
      outFixableByWhSkus,
      outFixableByWhLines,
      outNoWhSkus,
      lowCoverSkus,
      totalLines,
      inStockLines,
      inStockWithWhLines,
      lineFillPct,
      lineFillWithWhPct,
      whLiftPct: Math.max(0, lineFillWithWhPct - lineFillPct),
      skuFillPct,
      skuFillWithWhPct,
      valueFillPct,
      qtyCoverPct,
      qtyCoverWithWhPct,
      totalMonthlyQty,
      coveredMonthlyQty,
      totalMonthlyRiskValue,
      fmsBreakdown,
      abcBreakdown,
      categoryBreakdown,
      modelBreakdown,
      enriched,
    };
  }, [report.parts, segment, inventorySettings.reorderCoverDays]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = analytics.enriched.filter((row) => {
      const p = row.part;
      if (gapFilter === 'OUT' && !row.isOut) return false;
      if (gapFilter === 'WH_FIX' && !(row.isOut && row.hasWh)) return false;
      if (gapFilter === 'ORDER_URGENT' && !(row.isOut && !row.hasWh)) return false;
      if (gapFilter === 'LOW_COVER' && !row.isLowCover) return false;

      if (selectedBucket) {
        if (selectedBucket.kind === 'fms' && p.fmsClass !== selectedBucket.value) return false;
        if (selectedBucket.kind === 'abc' && p.abcClass !== selectedBucket.value) return false;
        if (
          selectedBucket.kind === 'category' &&
          ((p.cat || p.group || 'Uncategorized').trim() || 'Uncategorized') !== selectedBucket.value
        ) {
          return false;
        }
        if (
          selectedBucket.kind === 'model' &&
          ((p.model || 'Unspecified').trim() || 'Unspecified') !== selectedBucket.value
        ) {
          return false;
        }
      }

      if (q) {
        const hay = `${p.itemCode} ${p.description} ${p.model} ${p.cat} ${p.group} ${p.purchaseTypeLabel} ${p.location}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (gapSort === 'impact') {
        if (b.lineImpactPct !== a.lineImpactPct) return b.lineImpactPct - a.lineImpactPct;
        if (b.lines !== a.lines) return b.lines - a.lines;
        return b.monthlyRiskValue - a.monthlyRiskValue;
      }
      if (gapSort === 'risk') {
        if (b.monthlyRiskValue !== a.monthlyRiskValue) {
          return b.monthlyRiskValue - a.monthlyRiskValue;
        }
        return b.lines - a.lines;
      }
      if (gapSort === 'cover') {
        const aCov = a.part.stockCoverDays ?? Number.MAX_SAFE_INTEGER;
        const bCov = b.part.stockCoverDays ?? Number.MAX_SAFE_INTEGER;
        if (aCov !== bCov) return aCov - bCov;
        return b.lines - a.lines;
      }
      // demand lines
      if (b.lines !== a.lines) return b.lines - a.lines;
      return b.monthlyRiskValue - a.monthlyRiskValue;
    });

    return sorted;
  }, [analytics.enriched, gapFilter, gapSort, searchQuery, selectedBucket]);

  const handleExportCsv = () => {
    const header = [
      'Item Code',
      'Description',
      'FP/LP',
      'FMS',
      'ABC',
      'Category',
      'Model',
      'Demand Lines',
      'Unique JCs',
      'Issued Qty (Window)',
      'Avg Monthly Qty',
      'Workshop Stock',
      'SPD Stock',
      'SPD TR',
      'KP WH',
      'Total WH Stock',
      'Cover Days',
      'Monthly Shortfall Qty',
      `Rate (${priceLabel})`,
      `Monthly Value at Risk (${priceLabel})`,
      'Line Fill Impact %',
      'Recommended Action',
      'Recommended Order Qty',
    ];
    const rows = filteredRows.map((r) => [
      r.part.itemCode,
      r.part.description,
      r.part.purchaseTypeLabel,
      r.part.fmsClass,
      r.part.abcClass,
      r.part.cat || r.part.group,
      r.part.model,
      r.lines,
      r.part.uniqueJobCardsInWindow,
      r.part.issuedQtyInWindow,
      r.part.avgMonthlyQty.toFixed(2),
      r.part.currentQty,
      r.part.spdStock,
      r.part.spdTr,
      r.part.kpWh,
      r.part.totalWarehouseStock,
      r.part.stockCoverDays === null ? '' : Math.round(r.part.stockCoverDays),
      r.monthlyShortfallQty.toFixed(2),
      r.unitPrice.toFixed(2),
      r.monthlyRiskValue.toFixed(2),
      r.lineImpactPct.toFixed(2),
      r.actionLabel,
      r.part.recommendedOrderQty,
    ]);
    const csv = [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    const filename = isLubricantScope
      ? `lubricants-fill-rate-all-${gapFilter.toLowerCase()}.csv`
      : `spare-parts-fill-rate-fp-${gapFilter.toLowerCase()}.csv`;
    triggerCsvDownload(filename, csv);
  };

  if (analytics.activeSkuCount === 0) {
    const isLpFilterActive =
      !isLubricantScope && inventorySettings.purchaseType === 'LP';
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <h3 className="text-base font-semibold text-slate-900">
          {isLpFilterActive
            ? 'Fill Rate Tracks FP Items (F) Only'
            : isLubricantScope
              ? 'No Active Lubricant Demand in Selected Window'
              : 'No Active FP Demand in Selected Window'}
        </h3>
        <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
          {isLpFilterActive
            ? 'LP Items (L) are excluded from Fill Rate calculations. Switch the filter to FP Items or All to view the FP Fill Rate dashboard.'
            : isLubricantScope
              ? 'Switch the Demand Window above to measure Lubricant Fill Rate against your Current Stock.'
              : 'Switch the Demand Window or Group filter above to measure FP Items (F) Fill Rate against your Current Stock.'}
        </p>
        {isLpFilterActive && onSwitchToFp && (
          <button
            type="button"
            onClick={onSwitchToFp}
            className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] cursor-pointer"
          >
            Switch to FP Items
          </button>
        )}
      </section>
    );
  }

  const lineTone = getFillTone(analytics.lineFillPct, targetPct);
  const skuTone = getFillTone(analytics.skuFillPct, targetPct);
  const valueTone = getFillTone(analytics.valueFillPct, targetPct);
  const qtyTone = getFillTone(analytics.qtyCoverPct, targetPct);
  const targetGap = analytics.lineFillPct - targetPct;

  const leftItems =
    leftTab === 'fms' ? analytics.fmsBreakdown : analytics.abcBreakdown;

  const rightItems = (
    rightTab === 'category' ? analytics.categoryBreakdown : analytics.modelBreakdown
  ).slice(0, 8);

  const visibleRows = filteredRows.slice(0, 150);

  return (
    <div className="space-y-4">
      {/* Header & Target Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {isLubricantScope
              ? 'Lubricants Fill Rate (All Purchase Types)'
              : 'Spare Parts Fill Rate (FP Items Only)'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {isLubricantScope ? (
              <>
                Lubricants · All types · {analytics.totalLines.toLocaleString('en-US')} active demand lines across{' '}
                {analytics.activeSkuCount.toLocaleString('en-US')} SKUs vs live Current Stock (
                {report.windowLabel}).
              </>
            ) : (
              <>
                FP Items (F) only · {analytics.totalLines.toLocaleString('en-US')} active demand lines across{' '}
                {analytics.activeSkuCount.toLocaleString('en-US')} FP SKUs vs live Current Stock (
                {report.windowLabel}
                {analytics.excludedNonFpSkus > 0
                  ? ` · ${analytics.excludedNonFpSkus.toLocaleString('en-US')} LP/non-FP SKUs excluded`
                  : ' · LP items excluded'}
                ).
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-600 font-medium whitespace-nowrap">Target</span>
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
              {[85, 90, 95, 98].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setTargetPct(pct)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md tabular-nums transition-colors cursor-pointer ${
                    targetPct === pct
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export Fill Rate CSV
          </button>
        </div>
      </section>

      {/* 4-Column Fill Rate KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Line Fill Rate</span>
            <span className={`text-[11px] font-medium ${lineTone.text}`}>{lineTone.label}</span>
          </div>
          <div className={`text-2xl font-bold font-mono tabular-nums mt-1 ${lineTone.text}`}>
            {formatPct(analytics.lineFillPct)}
          </div>
          <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden mt-2.5">
            <div
              className={`h-full rounded-full ${lineTone.bar}`}
              style={{ width: `${Math.min(100, Math.max(0, analytics.lineFillPct))}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5 font-mono tabular-nums">
            {targetGap >= 0 ? `+${targetGap.toFixed(1)}% vs target` : `${targetGap.toFixed(1)}% vs ${targetPct}% target`}
            {analytics.whLiftPct > 0.05 && ` · WH: ${formatPct(analytics.lineFillWithWhPct)}`}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">SKU Availability</span>
            <span className={`text-[11px] font-medium ${skuTone.text}`}>{skuTone.label}</span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatPct(analytics.skuFillPct)}
          </div>
          <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden mt-2.5">
            <div
              className={`h-full rounded-full ${skuTone.bar}`}
              style={{ width: `${Math.min(100, Math.max(0, analytics.skuFillPct))}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5 font-mono tabular-nums">
            {analytics.inStockSkus} in stock · {analytics.outSkus} out of stock
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Value Fill ({priceLabel})</span>
            <span className={`text-[11px] font-medium ${valueTone.text}`}>{valueTone.label}</span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatPct(analytics.valueFillPct)}
          </div>
          <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden mt-2.5">
            <div
              className={`h-full rounded-full ${valueTone.bar}`}
              style={{ width: `${Math.min(100, Math.max(0, analytics.valueFillPct))}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5 font-mono tabular-nums">
            Risk/mo: {formatCompactCurrency(analytics.totalMonthlyRiskValue)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">1-Month Qty Cover</span>
            <span className={`text-[11px] font-medium ${qtyTone.text}`}>{qtyTone.label}</span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatPct(analytics.qtyCoverPct)}
          </div>
          <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden mt-2.5">
            <div
              className={`h-full rounded-full ${qtyTone.bar}`}
              style={{ width: `${Math.min(100, Math.max(0, analytics.qtyCoverPct))}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5 font-mono tabular-nums">
            {formatQty(Math.round(analytics.coveredMonthlyQty))} / {formatQty(Math.round(analytics.totalMonthlyQty))} pcs/mo
            {analytics.qtyCoverWithWhPct > analytics.qtyCoverPct + 0.1 &&
              ` · WH ${formatPct(analytics.qtyCoverWithWhPct)}`}
          </div>
        </div>
      </div>

      {/* Actionable Warehouse Transfer Opportunity Banner */}
      {analytics.outFixableByWhSkus > 0 && (
        <div className="bg-blue-50/70 border border-blue-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-xs sm:text-sm text-slate-800">
            <strong className="font-semibold text-[#1e40af] tabular-nums">
              {analytics.outFixableByWhSkus} out-of-stock SKUs
            </strong>{' '}
            are available in Warehouse (SPD / TR / KP). Transferring them lifts Line Fill Rate from{' '}
            <strong className="font-mono tabular-nums">{formatPct(analytics.lineFillPct)}</strong>{' '}
            to{' '}
            <strong className="font-mono tabular-nums text-emerald-700">
              {formatPct(analytics.lineFillWithWhPct)}
            </strong>{' '}
            <span className="font-mono tabular-nums text-emerald-700 font-semibold">
              (+{analytics.whLiftPct.toFixed(1)}%)
            </span>
            .
          </div>
          <button
            type="button"
            onClick={() => {
              setGapFilter('WH_FIX');
              setSelectedBucket(null);
            }}
            className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            Show WH Transfer List ({analytics.outFixableByWhSkus})
          </button>
        </div>
      )}

      {/* 2-Column Segment Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        {/* Left: FMS / ABC / FP-LP Fill Rate */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900">Fill Rate by Segment</h3>
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
              {(
                [
                  { id: 'fms', label: 'FMS' },
                  { id: 'abc', label: 'ABC' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLeftTab(t.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    leftTab === t.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100 mt-1">
            {leftItems.map((b) => {
              const tone = getFillTone(b.lineFillPct, targetPct);
              const isActive =
                selectedBucket?.kind === leftTab && selectedBucket.value === b.key;
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() =>
                    setSelectedBucket(
                      isActive ? null : { kind: leftTab, value: b.key, label: b.label }
                    )
                  }
                  className={`w-full text-left py-3 px-2 -mx-2 rounded-lg transition-colors cursor-pointer ${
                    isActive ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-900 truncate">{b.label}</span>
                    <span className={`font-mono font-semibold tabular-nums shrink-0 ${tone.text}`}>
                      {formatPct(b.lineFillPct)}
                    </span>
                  </div>
                  <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden mt-1.5 relative">
                    {b.lineFillWithWhPct > b.lineFillPct && (
                      <div
                        className="absolute inset-y-0 left-0 bg-blue-200 rounded-full"
                        style={{ width: `${Math.min(100, b.lineFillWithWhPct)}%` }}
                      />
                    )}
                    <div
                      className={`relative h-full rounded-full ${tone.bar}`}
                      style={{ width: `${Math.min(100, b.lineFillPct)}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums flex flex-wrap gap-x-2">
                    <span>
                      SKUs {b.inStockSkus}/{b.activeSkus} ({formatPct(b.skuFillPct)})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Out {b.outSkus}</span>
                    <span aria-hidden="true">·</span>
                    <span>Lines {b.inStockLines}/{b.totalLines}</span>
                    {b.lineFillWithWhPct > b.lineFillPct + 0.1 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#1e40af]">
                          w/ WH {formatPct(b.lineFillWithWhPct)}
                        </span>
                      </>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
          <div className="text-[11px] text-slate-400 mt-auto pt-2">
            Light blue bar extension shows potential fill rate with Warehouse transfer. Click any row to filter.
          </div>
        </section>

        {/* Right: Category & Vehicle Model Gaps */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <h3 className="text-sm font-semibold text-slate-900">Biggest Fill-Rate Gaps</h3>
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
              {(
                [
                  { id: 'category', label: 'Category' },
                  { id: 'model', label: 'Vehicle Model' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setRightTab(t.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    rightTab === t.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-slate-100 mt-1">
            {rightItems.map((b) => {
              const tone = getFillTone(b.lineFillPct, targetPct);
              const missingLines = b.totalLines - b.inStockLines;
              const isActive =
                selectedBucket?.kind === rightTab && selectedBucket.value === b.key;
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() =>
                    setSelectedBucket(
                      isActive ? null : { kind: rightTab, value: b.key, label: b.label }
                    )
                  }
                  className={`w-full text-left py-2.5 px-2 -mx-2 rounded-lg transition-colors cursor-pointer ${
                    isActive ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-900 truncate">{b.label}</span>
                    <span className="font-mono tabular-nums shrink-0 flex items-center gap-2">
                      {missingLines > 0 && (
                        <span className="text-[11px] text-slate-500">
                          {missingLines} gap lines
                        </span>
                      )}
                      <span className={`font-semibold ${tone.text}`}>
                        {formatPct(b.lineFillPct)}
                      </span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden mt-1.5">
                    <div
                      className={`h-full rounded-full ${tone.bar}`}
                      style={{ width: `${Math.min(100, b.lineFillPct)}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                    {b.inStockSkus}/{b.activeSkus} SKUs in stock · {b.outSkus} out · Risk/mo{' '}
                    {formatCompactCurrency(b.monthlyRiskValue)}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Gap Parts Table */}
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
                placeholder="Search part code, description, model, or category..."
                className="w-full h-9 pl-9 pr-3 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
              />
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 shrink-0">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <select
                aria-label="Sort fill rate gaps"
                value={gapSort}
                onChange={(e) => setGapSort(e.target.value as GapSort)}
                className="h-9 px-2.5 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
              >
                <option value="impact">Sort: Fill Impact %</option>
                <option value="risk">Sort: Monthly Risk ({priceLabel})</option>
                <option value="lines">Sort: Demand Lines</option>
                <option value="cover">Sort: Lowest Cover Days</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
              {(
                [
                  { id: 'OUT', label: `Out of Stock (${analytics.outSkus})` },
                  { id: 'WH_FIX', label: `WH Transfer (${analytics.outFixableByWhSkus})` },
                  { id: 'ORDER_URGENT', label: `No WH Stock (${analytics.outNoWhSkus})` },
                  { id: 'LOW_COVER', label: `Low Cover (${analytics.lowCoverSkus})` },
                  { id: 'ALL_ACTIVE', label: `All Active (${analytics.activeSkuCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setGapFilter(tab.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    gapFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {selectedBucket && (
              <button
                type="button"
                onClick={() => setSelectedBucket(null)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1e40af] hover:underline cursor-pointer"
              >
                Filtered: {selectedBucket.label}
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs border-collapse min-w-[920px]">
            <thead>
              <tr className="bg-slate-50 text-[11px] font-medium text-slate-500 border-b border-slate-200">
                <th className="text-left py-2.5 px-4">Part Code / Description</th>
                <th className="text-left py-2.5 px-2.5">Segment</th>
                <th className="text-right py-2.5 px-2.5">Demand Lines</th>
                <th className="text-right py-2.5 px-2.5">Avg / Mo</th>
                <th className="text-right py-2.5 px-2.5">Workshop Stk</th>
                <th className="text-right py-2.5 px-2.5">WH Stk</th>
                <th className="text-right py-2.5 px-2.5">Risk / Mo ({priceLabel})</th>
                <th className="text-right py-2.5 px-2.5">Fill Lift</th>
                <th className="text-left py-2.5 px-4">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-sm text-slate-500">
                    No active parts match this filter.
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => {
                  const p = row.part;
                  return (
                    <tr
                      key={p.normalizedCode}
                      onClick={() => onSelectPart(p)}
                      className="hover:bg-blue-50/50 transition-colors cursor-pointer"
                    >
                      <td className="py-2.5 px-4 max-w-[300px]">
                        <div className="font-mono font-semibold text-[#1e40af]">
                          {p.itemCode}
                        </div>
                        <div className="text-slate-700 truncate">
                          {p.description || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 whitespace-nowrap text-slate-600 tabular-nums">
                        <div>{p.purchaseTypeLabel || '—'}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {p.fmsClass} / {p.abcClass}
                          {p.model ? ` · ${p.model.slice(0, 14)}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-900">
                        <div className="font-semibold">{row.lines}</div>
                        <div className="text-[11px] text-slate-500">
                          {p.uniqueJobCardsInWindow} JCs
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700">
                        {formatRate(p.avgMonthlyQty)}
                      </td>
                      <td
                        className={`py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold ${
                          row.isOut
                            ? 'text-red-700'
                            : row.isLowCover
                            ? 'text-amber-700'
                            : 'text-slate-900'
                        }`}
                      >
                        <div>{formatQty(p.currentQty)}</div>
                        <div className="text-[10px] font-normal text-slate-500">
                          {p.stockCoverDays === null
                            ? '—'
                            : `${Math.round(p.stockCoverDays)}d cover`}
                        </div>
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                        <div
                          className={
                            p.totalWarehouseStock > 0
                              ? 'text-[#1e40af] font-semibold'
                              : 'text-slate-400'
                          }
                        >
                          {formatQty(p.totalWarehouseStock)}
                        </div>
                        {p.totalWarehouseStock > 0 && (
                          <div className="text-[10px] text-slate-500">
                            S:{formatQty(p.spdStock)} T:{formatQty(p.spdTr)} K:{formatQty(p.kpWh)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-900">
                        {row.monthlyRiskValue > 0 ? formatCurrency(row.monthlyRiskValue) : '—'}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">
                        {row.lineImpactPct > 0 ? (
                          <span className="font-semibold text-emerald-700">
                            +{row.lineImpactPct.toFixed(2)}%
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className={`py-2.5 px-4 whitespace-nowrap ${row.actionTone}`}>
                        <div>{row.actionLabel}</div>
                        {p.recommendedOrderQty > 0 && (
                          <div className="text-[10px] font-normal text-slate-500 font-mono tabular-nums">
                            Order {formatQty(p.recommendedOrderQty)} pcs
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-slate-100">
          {visibleRows.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              No active parts match this filter.
            </div>
          ) : (
            visibleRows.map((row) => {
              const p = row.part;
              return (
                <button
                  key={p.normalizedCode}
                  type="button"
                  onClick={() => onSelectPart(p)}
                  className="w-full text-left p-4 hover:bg-slate-50 space-y-1.5 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-semibold text-[#1e40af]">
                        {p.itemCode}
                      </div>
                      <div className="text-xs text-slate-800 truncate">{p.description || '—'}</div>
                    </div>
                    {row.lineImpactPct > 0 && (
                      <span className="text-xs font-mono font-semibold text-emerald-700 shrink-0 tabular-nums">
                        +{row.lineImpactPct.toFixed(2)}%
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums flex flex-wrap gap-x-2">
                    <span>{row.lines} lines</span>
                    <span>·</span>
                    <span>WS {formatQty(p.currentQty)}</span>
                    <span>·</span>
                    <span>WH {formatQty(p.totalWarehouseStock)}</span>
                    <span>·</span>
                    <span className={row.actionTone}>{row.actionLabel}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {filteredRows.length > visibleRows.length && (
          <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-500 tabular-nums">
            Showing top {visibleRows.length} of {filteredRows.length} parts. Use search or Export
            Fill Rate CSV for the full list.
          </div>
        )}
      </section>
    </div>
  );
}
