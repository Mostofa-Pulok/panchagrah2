import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Download,
  PackageOpen,
  Search,
  X,
} from 'lucide-react';
import { useDrawerBackAndSwipe } from '../hooks/useMobileGestures';
import type {
  AbcClass,
  FmsClass,
  InventoryItemScope,
  InventoryPartAnalytics,
  InventoryPriceSegment,
  InventoryPurchaseTypeFilter,
  InventoryReport,
  InventorySettings,
  InventoryStatus,
  InventoryWindow,
} from '../types';
import {
  buildInventoryCsv,
  formatCatOb,
  formatCompactCurrency,
  formatCurrency,
  formatRate,
  getAbcLabel,
  getAbcTone,
  getFmsLabel,
  getFmsTone,
  getInventoryStatusLabel,
  getInventoryStatusTone,
  getItemScopeLabel,
  getPriceForSegment,
  getPriceSegmentLabel,
  getPurchaseTypeLabel,
} from '../utils/inventoryEngine';
import { formatDisplayDate, formatQty, triggerCsvDownload } from '../utils/reportEngine';
import { computeQuickLineFillRate, FillRateView } from './FillRateView';
import { computeQuickOverstockCount, ReturnOverstockView } from './ReturnOverstockView';

type SubView = 'forecast' | 'fill_rate' | 'never_issued' | 'overstock' | 'matrix' | 'trend' | 'catalog';
type StatusFilter =
  | 'ALL'
  | 'ALERTS'
  | 'OUT'
  | 'FAST'
  | 'WH_AVAILABLE'
  | 'DEAD';
type SortKey = 'priority' | 'demand' | 'value' | 'urgency' | 'order_qty' | 'stock_qty' | 'stock_value';

interface InventoryDashboardProps {
  report: InventoryReport | null;
  hasCurrentStock: boolean;
  inventorySettings: InventorySettings;
  onUpdateSettings: (updates: Partial<InventorySettings>) => void;
  onOpenSetup?: () => void;
  requestedSubView?: { view: SubView; nonce: number } | null;
}

const WINDOW_OPTIONS: { id: InventoryWindow; label: string }[] = [
  { id: '12m', label: '12M' },
  { id: '6m', label: '6M' },
  { id: '3m', label: '3M' },
  { id: '30d', label: '30D' },
  { id: 'all', label: 'All' },
];

const PRICE_OPTIONS: { id: InventoryPriceSegment; label: string }[] = [
  { id: 'mrp', label: 'MRP' },
  { id: 'pts', label: 'PTS Offer' },
  { id: 'otc', label: 'OTC' },
];

const PURCHASE_TYPE_OPTIONS: { id: InventoryPurchaseTypeFilter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'FP', label: 'FP Items' },
  { id: 'LP', label: 'LP Items' },
];

const SCOPE_OPTIONS: { id: InventoryItemScope; label: string }[] = [
  { id: 'parts', label: 'Parts' },
  { id: 'lubricant', label: 'Lubricants' },
  { id: 'all', label: 'All' },
];

const FMS_ORDER: FmsClass[] = ['F', 'M', 'S', 'N'];
const ABC_ORDER: AbcClass[] = ['A', 'B', 'C', 'N'];

function isAlertStatus(status: InventoryStatus): boolean {
  return status === 'out_of_stock' || status === 'critical' || status === 'reorder';
}

function getPriorityReasonTone(reason: string): string {
  if (reason === 'WH Available') return 'text-emerald-800 font-medium';
  if (reason === 'LP Stock Out') return 'text-red-700 font-semibold';
  if (reason === 'LP Urgent') return 'text-amber-800 font-medium';
  if (reason === 'No WH Stock') return 'text-slate-500';
  return 'text-slate-400';
}

export function InventoryDashboard({
  report,
  hasCurrentStock,
  inventorySettings,
  onUpdateSettings,
  onOpenSetup,
  requestedSubView,
}: InventoryDashboardProps) {
  const [subView, setSubView] = useState<SubView>('forecast');
  useEffect(() => {
    if (requestedSubView) {
      setSubView(requestedSubView.view);
    }
  }, [requestedSubView?.nonce, requestedSubView?.view]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [fmsFilter, setFmsFilter] = useState<FmsClass | 'ALL'>('ALL');
  const [abcFilter, setAbcFilter] = useState<AbcClass | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCat, setSelectedCat] = useState('ALL');
  const [sortBy, setSortBy] = useState<SortKey>('priority');
  const [selectedPart, setSelectedPart] = useState<InventoryPartAnalytics | null>(null);
  const { panelRef: partDrawerRef, swipeHandlers: partDrawerSwipeHandlers } = useDrawerBackAndSwipe(
    Boolean(selectedPart),
    () => setSelectedPart(null),
    'inventory-part-drawer'
  );
  const [hoveredMonthKey, setHoveredMonthKey] = useState<string | null>(null);

  const segment = inventorySettings.priceSegment;
  const priceLabel = getPriceSegmentLabel(segment);
  const isLubricantScope = inventorySettings.itemScope === 'lubricant';
  const itemScopeLabel = getItemScopeLabel(inventorySettings.itemScope);
  const purchaseTypeLabel = getPurchaseTypeLabel(
    isLubricantScope ? 'ALL' : inventorySettings.purchaseType
  );

  const categoryOptions = useMemo(() => {
    if (!report) return [];
    return report.categoryBreakdown
      .map((c) => c.name)
      .filter((n) => n && n !== 'Uncategorized')
      .slice(0, 40);
  }, [report]);

  const quickFill = useMemo(
    () => (report ? computeQuickLineFillRate(report.parts, isLubricantScope) : null),
    [report, isLubricantScope]
  );

  const quickOverstock = useMemo(
    () => (report ? computeQuickOverstockCount(report.parts, 6, 2) : null),
    [report]
  );

  const filteredParts = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();

    const list = report.parts.filter((p) => {
      if (subView === 'catalog' && !p.inStockSheet) return false;
      if (subView === 'forecast') {
        if (statusFilter === 'ALERTS' && !isAlertStatus(p.status)) return false;
        if (statusFilter === 'OUT' && p.status !== 'out_of_stock') return false;
        if (statusFilter === 'FAST' && p.issuedQtyInWindow <= 0) return false;
        if (
          statusFilter === 'WH_AVAILABLE' &&
          (!isAlertStatus(p.status) || p.totalWarehouseStock <= 0)
        ) {
          return false;
        }
        if (statusFilter === 'DEAD' && p.status !== 'dead') return false;
        if (fmsFilter !== 'ALL' && p.fmsClass !== fmsFilter) return false;
        if (abcFilter !== 'ALL' && p.abcClass !== abcFilter) return false;
      }

      if (selectedCat !== 'ALL') {
        const catVal = p.cat || p.type || 'Uncategorized';
        if (catVal !== selectedCat) return false;
      }

      if (q) {
        const hay = `${p.itemCode} ${p.alternatorItemCode} ${p.description} ${p.group} ${p.cat} ${p.ob} ${p.location} ${p.purchaseTypeLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'priority') {
        return a.priorityRank - b.priorityRank;
      }
      if (sortBy === 'value') {
        if (b.consumptionValueActive !== a.consumptionValueActive) {
          return b.consumptionValueActive - a.consumptionValueActive;
        }
        return b.issuedQtyInWindow - a.issuedQtyInWindow;
      }
      if (sortBy === 'urgency') {
        const aCover = a.stockCoverDays === null ? Number.MAX_SAFE_INTEGER : a.stockCoverDays;
        const bCover = b.stockCoverDays === null ? Number.MAX_SAFE_INTEGER : b.stockCoverDays;
        if (aCover !== bCover) return aCover - bCover;
        return b.issuedQtyInWindow - a.issuedQtyInWindow;
      }
      if (sortBy === 'order_qty') {
        if (b.recommendedOrderQty !== a.recommendedOrderQty) {
          return b.recommendedOrderQty - a.recommendedOrderQty;
        }
        return b.issuedQtyInWindow - a.issuedQtyInWindow;
      }
      if (sortBy === 'stock_qty') {
        return b.currentQty - a.currentQty;
      }
      if (sortBy === 'stock_value') {
        const aVal = Math.max(0, a.currentQty) * getPriceForSegment(a, segment);
        const bVal = Math.max(0, b.currentQty) * getPriceForSegment(b, segment);
        return bVal - aVal;
      }
      // Fastest moving (FMS)
      if (b.issuedQtyInWindow !== a.issuedQtyInWindow) {
        return b.issuedQtyInWindow - a.issuedQtyInWindow;
      }
      return b.currentQty - a.currentQty;
    });

    return sorted;
  }, [
    report,
    subView,
    statusFilter,
    fmsFilter,
    abcFilter,
    selectedCat,
    searchQuery,
    sortBy,
    segment,
  ]);

  if (!hasCurrentStock && (!report || report.parts.length === 0)) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <PackageOpen className="w-8 h-8 text-slate-400 mx-auto mb-3" aria-hidden="true" />
        <h2 className="text-base font-semibold text-slate-900">
          Connect the Current Stock Tab
        </h2>
        <p className="text-sm text-slate-600 mt-1 max-w-lg mx-auto">
          Add your <strong className="font-medium text-slate-800">Current Stock</strong> tab
          (header in row 2, update dates in D1 &amp; Q1) to your Google Sheet, then select it
          in Sheet Setup to unlock 12-month consumption averages, daily demand, and reorder
          alerts.
        </p>
        {onOpenSetup && (
          <button
            type="button"
            onClick={onOpenSetup}
            className="mt-5 px-4 py-2 text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] cursor-pointer"
          >
            Open Sheet Setup
          </button>
        )}
      </section>
    );
  }

  if (!report) return null;

  const activeStockValue =
    segment === 'pts'
      ? report.kpis.totalStockValuePts
      : segment === 'otc'
      ? report.kpis.totalStockValueOtc
      : report.kpis.totalStockValueMrp;

  const activeWarehouseValue =
    segment === 'pts'
      ? report.kpis.totalWarehouseValuePts
      : segment === 'otc'
      ? report.kpis.totalWarehouseValueOtc
      : report.kpis.totalWarehouseValueMrp;

  const activeOrderBudget =
    segment === 'pts'
      ? report.kpis.orderBudgetPts
      : segment === 'otc'
      ? report.kpis.orderBudgetOtc
      : report.kpis.orderBudgetMrp;

  const hasFilters =
    statusFilter !== 'ALL' ||
    fmsFilter !== 'ALL' ||
    abcFilter !== 'ALL' ||
    selectedCat !== 'ALL' ||
    searchQuery.trim() !== '';

  const resetFilters = () => {
    setStatusFilter('ALL');
    setFmsFilter('ALL');
    setAbcFilter('ALL');
    setSelectedCat('ALL');
    setSearchQuery('');
  };

  const handleExportReorderCsv = () => {
    const reorderItems = report.parts.filter(
      (p) => p.recommendedOrderQty > 0 || isAlertStatus(p.status)
    );
    const csv = buildInventoryCsv(
      reorderItems,
      segment,
      `Nitol Motors Service — ${itemScopeLabel} Priority Reorder List`,
      `${itemScopeLabel} | ${report.windowLabel} | Purchase Type: ${purchaseTypeLabel} | Reorder Cover: ${inventorySettings.reorderCoverDays} days | Target Stock: ${inventorySettings.targetStockMonths} mo | Price Basis: ${priceLabel}`
    );
    triggerCsvDownload(`${inventorySettings.itemScope}-reorder-list-${inventorySettings.window}.csv`, csv);
  };

  const handleExportAllCsv = () => {
    const csv = buildInventoryCsv(
      filteredParts,
      segment,
      `Nitol Motors Service — ${itemScopeLabel} Inventory & Forecast`,
      `${itemScopeLabel} | ${report.windowLabel} | Purchase Type: ${purchaseTypeLabel} | Price Basis: ${priceLabel} | Stock Updated (D1): ${report.stockUpdatedAt || '-'} | Warehouse Updated (Q1): ${report.warehouseUpdatedAt || '-'}`
    );
    triggerCsvDownload(`${inventorySettings.itemScope}-inventory-${inventorySettings.window}.csv`, csv);
  };

  const maxMonthlyQty = Math.max(...report.monthlyTotals.map((m) => m.qty), 1);
  const topFastParts = report.parts.filter((p) => p.issuedQtyInWindow > 0).slice(0, 15);
  const maxTopPartQty = Math.max(...topFastParts.map((p) => p.issuedQtyInWindow), 1);

  return (
    <div className="space-y-5">
      {/* Header & Controls Surface */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900">
              {itemScopeLabel} Inventory &amp; Demand Forecast
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span>
                Window:{' '}
                <strong className="font-medium text-slate-700">{report.windowLabel}</strong>
                {report.windowStartIso && report.windowEndIso && (
                  <span className="font-mono tabular-nums ml-1">
                    ({formatDisplayDate(report.windowStartIso)} –{' '}
                    {formatDisplayDate(report.windowEndIso)})
                  </span>
                )}
              </span>
              {report.stockUpdatedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Stock (D1): <strong className="font-medium text-slate-700">{report.stockUpdatedAt}</strong>
                  </span>
                </>
              )}
              {report.warehouseUpdatedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    WH (Q1): <strong className="font-medium text-slate-700">{report.warehouseUpdatedAt}</strong>
                  </span>
                </>
              )}
              {report.kpis.excludedTransferRows > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {report.kpis.excludedTransferRows} stock transfer{' '}
                    {report.kpis.excludedTransferRows === 1 ? 'row' : 'rows'} (
                    {formatQty(report.kpis.excludedTransferQty)} pcs) excluded
                  </span>
                </>
              )}
            </div>
            {!hasCurrentStock && (
              <p className="mt-2 text-xs text-amber-800">
                {onOpenSetup ? (
                  <>
                    Current Stock tab is not selected yet — showing movement from Issue Report only.
                    Select your Current Stock tab in{' '}
                    <button
                      type="button"
                      onClick={onOpenSetup}
                      className="underline font-semibold cursor-pointer"
                    >
                      Sheet Setup
                    </button>{' '}
                    for live quantities, prices, and warehouse stocks.
                  </>
                ) : (
                  'Current Stock tab is not loaded yet — showing movement from Issue Report only.'
                )}
              </p>
            )}
            {report.actualMonthsInSheet < 11.5 && inventorySettings.window === '12m' && (
              <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
                Issue Report currently spans {report.actualMonthsInSheet.toFixed(1)} months — averages
                are divided by actual elapsed time ({report.daysInWindow} days) for accuracy.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportAllCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export View CSV
            </button>
            <button
              type="button"
              onClick={handleExportReorderCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Reorder List ({report.kpis.skusToOrderCount})
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Item Group Separation: Parts vs Lubricants */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-600 whitespace-nowrap">Group</span>
              <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
                {SCOPE_OPTIONS.map((opt) => {
                  const count =
                    opt.id === 'parts'
                      ? report.kpis.partsSkuCount
                      : opt.id === 'lubricant'
                      ? report.kpis.lubricantSkuCount
                      : report.kpis.partsSkuCount + report.kpis.lubricantSkuCount;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ itemScope: opt.id })}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        inventorySettings.itemScope === opt.id
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                      <span className="ml-1 font-mono tabular-nums text-[10px] text-slate-400">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Rolling Demand Window */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-600 whitespace-nowrap">Window</span>
              <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
                {WINDOW_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ window: opt.id })}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      inventorySettings.window === opt.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Price Segment */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-600 whitespace-nowrap">Price Basis</span>
              <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
                {PRICE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ priceSegment: opt.id })}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      inventorySettings.priceSegment === opt.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Purchase Type (combined automatically for Lubricants) */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-600 whitespace-nowrap">Purchase Type</span>
              {isLubricantScope ? (
                <span className="text-xs font-medium text-slate-600 bg-slate-100 px-2.5 py-1.5 rounded-lg whitespace-nowrap">
                  FP + LP Combined
                </span>
              ) : (
                <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
                  {PURCHASE_TYPE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ purchaseType: opt.id })}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        inventorySettings.purchaseType === opt.id
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Reorder & Target Cover Parameters */}
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-2 text-slate-600">
              <span className="whitespace-nowrap">Reorder Alert ≤</span>
              <input
                type="number"
                min={1}
                max={180}
                value={inventorySettings.reorderCoverDays}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 1) {
                    onUpdateSettings({ reorderCoverDays: Math.min(180, Math.round(val)) });
                  }
                }}
                className="w-16 h-9 px-2 text-right font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
              />
              <span className="text-slate-500">days</span>
            </label>

            <label className="inline-flex items-center gap-2 text-slate-600">
              <span className="whitespace-nowrap">Target Stock</span>
              <input
                type="number"
                min={0.1}
                max={12}
                step={0.1}
                value={inventorySettings.targetStockMonths}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 0.1) {
                    const rounded = Math.round(val * 10) / 10;
                    onUpdateSettings({ targetStockMonths: Math.min(12, rounded) });
                  }
                }}
                className="w-16 h-9 px-2 text-right font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
              />
              <span className="text-slate-500">mo</span>
            </label>
          </div>
        </div>
      </section>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => {
            setSubView('forecast');
            setStatusFilter('ALERTS');
          }}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-4 sm:p-5 transition-colors cursor-pointer"
        >
          <div className="text-xs font-medium text-slate-500">Reorder Alerts</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-red-700 mt-1">
            {report.kpis.totalAlertCount.toLocaleString('en-US')}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Out {report.kpis.outOfStockCount} · Crit {report.kpis.criticalCount} · Low{' '}
            {report.kpis.reorderCount}
          </div>
        </button>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Avg Monthly Demand</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatRate(report.kpis.totalAvgMonthlyUnits)}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {formatRate(report.kpis.totalAvgDailyUnits)} /day · {report.kpis.activeSkus} active SKUs
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">
            Workshop Stock ({priceLabel})
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatCompactCurrency(activeStockValue)}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {formatQty(report.kpis.totalStockUnits)} pcs · WH {formatCompactCurrency(activeWarehouseValue)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">
            Est. Order Budget ({priceLabel})
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatCompactCurrency(activeOrderBudget)}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {report.kpis.skusToOrderCount} SKUs · {formatQty(report.kpis.totalRecommendedOrderUnits)} pcs
          </div>
        </div>
      </div>

      {/* Sub-view Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="inline-flex items-center bg-slate-200/70 p-1 rounded-lg self-start overflow-x-auto max-w-full">
          {(
            [
              { id: 'forecast', label: 'Reorder & Forecast' },
              {
                id: 'fill_rate',
                label:
                  quickFill && quickFill.activeSkus > 0
                    ? `Fill Rate (${quickFill.lineFillPct.toFixed(1)}%)`
                    : inventorySettings.purchaseType === 'LP' && !isLubricantScope
                    ? 'Fill Rate (FP only)'
                    : 'Fill Rate',
              },
              { id: 'never_issued', label: `Never Issued (${report.kpis.neverIssuedInStockCount})` },
              {
                id: 'overstock',
                label:
                  quickOverstock && quickOverstock.count > 0
                    ? `Overstock (${quickOverstock.count})`
                    : 'Overstock',
              },
              { id: 'matrix', label: 'FMS & ABC' },
              { id: 'trend', label: '12-Month Trend' },
              { id: 'catalog', label: 'Stock & Warehouses' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubView(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subView === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="text-xs text-slate-500 font-mono tabular-nums">
          FP {formatQty(report.kpis.fpIssuedQty)} · LP {formatQty(report.kpis.lpIssuedQty)} ·{' '}
          {report.kpis.totalSkus} items ·{' '}
          <button
            type="button"
            onClick={() => setSubView('never_issued')}
            className="text-slate-700 hover:text-[#1e40af] underline cursor-pointer"
          >
            {report.kpis.neverIssuedInStockCount} never issued in stock
          </button>
        </div>
      </div>

      {/* VIEW 1 & CATALOG: Search / Filter Bar + Table/Cards */}
      {(subView === 'forecast' || subView === 'catalog') && (
        <section className="bg-white border border-slate-200 rounded-xl">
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
                  placeholder="Search Itemcode, Alt Code, Description, Group, Cat, or Location..."
                  className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {categoryOptions.length > 0 && (
                  <select
                    aria-label="Filter by category"
                    value={selectedCat}
                    onChange={(e) => setSelectedCat(e.target.value)}
                    className="h-10 px-3 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  >
                    <option value="ALL">All Categories</option>
                    {categoryOptions.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                )}

                {subView === 'forecast' && (
                  <>
                    <select
                      aria-label="Filter by FMS class"
                      value={fmsFilter}
                      onChange={(e) => setFmsFilter(e.target.value as FmsClass | 'ALL')}
                      className="h-10 px-2.5 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                    >
                      <option value="ALL">All FMS</option>
                      <option value="F">F · Fast ({report.kpis.fCount})</option>
                      <option value="M">M · Medium ({report.kpis.mCount})</option>
                      <option value="S">S · Slow ({report.kpis.sCount})</option>
                      <option value="N">N · Non-Moving</option>
                    </select>

                    <select
                      aria-label="Filter by ABC class"
                      value={abcFilter}
                      onChange={(e) => setAbcFilter(e.target.value as AbcClass | 'ALL')}
                      className="h-10 px-2.5 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                    >
                      <option value="ALL">All ABC</option>
                      <option value="A">A · High Value ({report.kpis.aCount})</option>
                      <option value="B">B · Mid Value ({report.kpis.bCount})</option>
                      <option value="C">C · Low Value ({report.kpis.cCount})</option>
                      <option value="N">— · No Sales</option>
                    </select>
                  </>
                )}

                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  <select
                    aria-label="Sort parts"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortKey)}
                    className="h-10 px-2.5 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  >
                    <option value="priority">Order Priority (Serial)</option>
                    <option value="demand">Fastest Moving (FMS)</option>
                    <option value="value">Highest Value (ABC)</option>
                    <option value="urgency">Most Urgent (Days Left)</option>
                    <option value="order_qty">Highest Order Qty</option>
                    <option value="stock_qty">Highest Stock Qty</option>
                    <option value="stock_value">Highest Stock Value</option>
                  </select>
                </label>
              </div>
            </div>

            {subView === 'forecast' && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'ALL', label: `All (${report.parts.length})` },
                      { id: 'ALERTS', label: `Needs Reorder (${report.kpis.totalAlertCount})` },
                      { id: 'OUT', label: `Out of Stock (${report.kpis.outOfStockCount})` },
                      { id: 'FAST', label: `Active Moving (${report.kpis.activeSkus})` },
                      { id: 'WH_AVAILABLE', label: 'Alert + In WH' },
                      { id: 'DEAD', label: `Dead Stock (${report.kpis.deadStockCount})` },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setStatusFilter(opt.id)}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        statusFilter === opt.id
                          ? 'bg-[#1e40af] text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {hasFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1e40af] hover:underline cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                    Reset
                  </button>
                )}
              </div>
            )}
          </div>

          {filteredParts.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-slate-900">No matching spare parts found</p>
              <p className="text-xs text-slate-500 mt-1">
                Try changing the status filter, category, FMS/ABC class, or search text.
              </p>
              {hasFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] cursor-pointer"
                >
                  Show All Parts
                </button>
              )}
            </div>
          ) : subView === 'forecast' ? (
            <>
              {/* Desktop Forecast Table */}
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="pl-4 pr-2 py-3 font-semibold text-right whitespace-nowrap">#</th>
                      <th className="px-3 py-3 font-semibold whitespace-nowrap">Part / Description</th>
                      <th className="px-3 py-3 font-semibold whitespace-nowrap">FMS / ABC</th>
                      <th className="px-3 py-3 font-semibold whitespace-nowrap">Location · CAT / OB</th>
                      <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Current Qty</th>
                      <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Issued</th>
                      <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Avg / Day</th>
                      <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Avg / Mo</th>
                      <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Days Left</th>
                      <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Order Qty</th>
                      <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">WH Stock</th>
                      <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">{priceLabel}</th>
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Status · Priority</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredParts.slice(0, 250).map((p, idx) => {
                      const unitPrice = getPriceForSegment(p, segment);
                      const catOb = formatCatOb(p.cat, p.ob);
                      return (
                        <tr
                          key={p.normalizedCode}
                          onClick={() => setSelectedPart(p)}
                          className="hover:bg-slate-50 transition-colors cursor-pointer"
                        >
                          <td className="pl-4 pr-2 py-2.5 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-2.5 max-w-[270px]">
                            <div className="flex items-baseline gap-1.5 min-w-0">
                              <span className="font-mono tabular-nums font-semibold text-slate-900 truncate">
                                {p.itemCode}
                              </span>
                              {p.purchaseTypeLabel && (
                                <span className="text-[10px] font-medium text-slate-500 whitespace-nowrap shrink-0">
                                  · {p.purchaseTypeLabel.replace(' Items', '')}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-600 truncate">
                              {p.description || '(No description)'}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap font-mono tabular-nums">
                            <span className={getFmsTone(p.fmsClass)}>{p.fmsClass}</span>
                            <span className="text-slate-300 mx-1">/</span>
                            <span className={getAbcTone(p.abcClass)}>
                              {p.abcClass === 'N' ? '—' : p.abcClass}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <div className="font-mono text-slate-800">{p.location || '-'}</div>
                            <div className="text-[11px] font-mono text-slate-500">
                              {catOb !== '-' ? catOb : p.group || '-'}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {formatQty(p.currentQty)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatQty(p.issuedQtyInWindow)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatRate(p.avgDailyQty)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                            {formatRate(p.avgMonthlyQty)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                            {p.stockCoverDays === null ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              <span
                                className={
                                  p.stockCoverDays <= Math.max(7, inventorySettings.reorderCoverDays * 0.5)
                                    ? 'text-red-700 font-semibold'
                                    : p.stockCoverDays <= inventorySettings.reorderCoverDays
                                    ? 'text-amber-800 font-medium'
                                    : 'text-slate-700'
                                }
                              >
                                {Math.round(p.stockCoverDays)}d
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                            {p.recommendedOrderQty > 0 ? (
                              <span className="text-[#1e40af]">
                                +{formatQty(p.recommendedOrderQty)}
                              </span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className={p.totalWarehouseStock > 0 ? 'text-slate-900' : 'text-slate-400'}>
                              {formatQty(p.totalWarehouseStock)}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {unitPrice > 0 ? formatCurrency(unitPrice) : '-'}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <div className={getInventoryStatusTone(p.status)}>
                              {getInventoryStatusLabel(p.status)}
                            </div>
                            {p.priorityTier <= 2 && (
                              <div className={`text-[10px] ${getPriorityReasonTone(p.priorityReason)}`}>
                                {p.priorityReason}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile & Tablet Forecast Cards */}
              <div className="lg:hidden divide-y divide-slate-200">
                {filteredParts.slice(0, 120).map((p, idx) => {
                  const unitPrice = getPriceForSegment(p, segment);
                  const catOb = formatCatOb(p.cat, p.ob);
                  return (
                    <button
                      key={p.normalizedCode}
                      type="button"
                      onClick={() => setSelectedPart(p)}
                      className="w-full text-left px-4 py-3.5 hover:bg-slate-50 transition-colors space-y-2 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-baseline gap-1.5 min-w-0">
                            <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                              #{idx + 1}
                            </span>
                            <span className="font-mono tabular-nums text-sm font-semibold text-slate-900 truncate">
                              {p.itemCode}
                            </span>
                          </div>
                          <div className="text-xs text-slate-600 truncate">
                            {p.description || '(No description)'}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5">
                            <span className={`font-mono ${getFmsTone(p.fmsClass)}`}>
                              FMS {p.fmsClass}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className={`font-mono ${getAbcTone(p.abcClass)}`}>
                              ABC {p.abcClass === 'N' ? '—' : p.abcClass}
                            </span>
                            {p.purchaseTypeLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-slate-600">{p.purchaseTypeLabel}</span>
                              </>
                            )}
                            {(p.location || catOb !== '-') && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">
                                  {[p.location ? `Loc ${p.location}` : '', catOb !== '-' ? catOb : '']
                                    .filter(Boolean)
                                    .join(' · ')}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className={`text-xs ${getInventoryStatusTone(p.status)}`}>
                            {getInventoryStatusLabel(p.status)}
                          </div>
                          {p.priorityTier <= 2 && (
                            <div className={`text-[10px] mt-0.5 ${getPriorityReasonTone(p.priorityReason)}`}>
                              {p.priorityReason}
                            </div>
                          )}
                          {p.recommendedOrderQty > 0 && (
                            <div className="text-xs font-mono tabular-nums font-bold text-[#1e40af] mt-0.5">
                              Buy +{formatQty(p.recommendedOrderQty)}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-2 text-[11px] pt-1">
                        <div>
                          <div className="text-slate-400">Stock</div>
                          <div className="font-mono tabular-nums font-semibold text-slate-900">
                            {formatQty(p.currentQty)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400">Avg/Day</div>
                          <div className="font-mono tabular-nums text-slate-800">
                            {formatRate(p.avgDailyQty)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400">Avg/Mo</div>
                          <div className="font-mono tabular-nums text-slate-800">
                            {formatRate(p.avgMonthlyQty)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400">WH</div>
                          <div className="font-mono tabular-nums text-slate-800">
                            {formatQty(p.totalWarehouseStock)}
                          </div>
                        </div>
                      </div>

                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {p.stockCoverDays === null ? 'No recent sales' : `${Math.round(p.stockCoverDays)}d cover`}
                        {' · '}
                        Issued {formatQty(p.issuedQtyInWindow)}
                        {unitPrice > 0 ? ` · ${priceLabel} ${formatCurrency(unitPrice)}` : ''}
                      </div>
                    </button>
                  );
                })}
              </div>

              {filteredParts.length > 250 && (
                <div className="px-4 py-3 text-xs text-slate-500 border-t border-slate-200">
                  Showing top 250 of {filteredParts.length} parts. Use Search, Category, FMS/ABC, or
                  Export View CSV for the full list.
                </div>
              )}
            </>
          ) : (
            /* Stock & Warehouses Catalog Table */
            <>
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Itemcode / Alt</th>
                      <th className="px-3 py-3 font-semibold">Description</th>
                      <th className="px-3 py-3 font-semibold whitespace-nowrap">F/L · Group</th>
                      <th className="px-3 py-3 font-semibold whitespace-nowrap">CAT / OB</th>
                      <th className="px-3 py-3 font-semibold whitespace-nowrap">Location</th>
                      <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">MRP</th>
                      <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">PTS Offer</th>
                      <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">OTC Offer</th>
                      <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">Qty</th>
                      <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">SPD Stock</th>
                      <th className="px-3 py-3 font-semibold text-right whitespace-nowrap">SPD TR</th>
                      <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">KP WH</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredParts.slice(0, 250).map((p) => (
                      <tr
                        key={p.normalizedCode}
                        onClick={() => setSelectedPart(p)}
                        className="hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900">{p.itemCode}</div>
                          {p.alternatorItemCode && (
                            <div className="text-[11px] text-slate-500">{p.alternatorItemCode}</div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-slate-800 max-w-[240px] truncate">
                          {p.description || '-'}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">
                          {[p.fastLocal, p.group].filter(Boolean).join(' · ') || '-'}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono text-slate-700">
                          {formatCatOb(p.cat, p.ob)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono text-slate-700">
                          {p.location || '-'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                          {p.mrp > 0 ? formatCurrency(p.mrp) : '-'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {p.ptsOfferPrice > 0 ? formatCurrency(p.ptsOfferPrice) : '-'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {p.otcOfferPrice > 0 ? formatCurrency(p.otcOfferPrice) : '-'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {formatQty(p.currentQty)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatQty(p.spdStock)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatQty(p.spdTr)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatQty(p.kpWh)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="lg:hidden divide-y divide-slate-200">
                {filteredParts.slice(0, 120).map((p) => (
                  <button
                    key={p.normalizedCode}
                    type="button"
                    onClick={() => setSelectedPart(p)}
                    className="w-full text-left px-4 py-3.5 hover:bg-slate-50 space-y-1.5 cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 truncate">
                          {p.itemCode}
                        </div>
                        <div className="text-xs text-slate-600 truncate">
                          {p.description || '-'}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div className="text-sm font-bold text-slate-900">
                          {formatQty(p.currentQty)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          WH {formatQty(p.totalWarehouseStock)}
                        </div>
                      </div>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-600">
                      MRP {formatCurrency(p.mrp)} · PTS {formatCurrency(p.ptsOfferPrice)} · OTC{' '}
                      {formatCurrency(p.otcOfferPrice)}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {formatCatOb(p.cat, p.ob)} · SPD Stock {formatQty(p.spdStock)} · SPD TR{' '}
                      {formatQty(p.spdTr)} · KP WH {formatQty(p.kpWh)}
                      {p.location ? ` · Loc ${p.location}` : ''}
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* VIEW: Never Issued & Overstock (Warehouse Return Review) */}
      {(subView === 'never_issued' || subView === 'overstock') && (
        <ReturnOverstockView
          mode={subView}
          report={report}
          inventorySettings={inventorySettings}
          onSelectPart={setSelectedPart}
          onSwitchMode={(nextMode) => setSubView(nextMode)}
        />
      )}

      {/* VIEW: Spare Parts Fill Rate */}
      {subView === 'fill_rate' && (
        <FillRateView
          report={report}
          inventorySettings={inventorySettings}
          onSelectPart={setSelectedPart}
          onSwitchToFp={() => onUpdateSettings({ purchaseType: 'FP' })}
        />
      )}

      {/* VIEW 2: FMS, ABC & Purchase Type Matrix */}
      {subView === 'matrix' && (
        <div className="space-y-4">
          {/* Interactive FMS × ABC Priority Matrix */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1.5 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  FMS × ABC Priority Matrix ({purchaseTypeLabel})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Click any cell to open those parts in Reorder &amp; Forecast. Top-left (F × A) parts drive the highest movement and {priceLabel} value.
                </p>
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                Pareto: 70% / 20% / 10%
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse min-w-[460px]">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3 text-left font-semibold">FMS \ ABC</th>
                    {ABC_ORDER.map((abc) => (
                      <th key={abc} className="py-2.5 px-3 text-center font-semibold">
                        <span className={getAbcTone(abc)}>{getAbcLabel(abc)}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {FMS_ORDER.map((fms) => (
                    <tr key={fms}>
                      <th className="py-2.5 px-3 text-left font-medium whitespace-nowrap bg-slate-50">
                        <span className={getFmsTone(fms)}>{getFmsLabel(fms)}</span>
                      </th>
                      {ABC_ORDER.map((abc) => {
                        const count = report.fmsAbcMatrix[fms]?.[abc] ?? 0;
                        const isPriority = fms === 'F' && abc === 'A';
                        const isStrong =
                          (fms === 'F' && abc === 'B') || (fms === 'M' && abc === 'A');
                        return (
                          <td key={abc} className="p-1.5">
                            <button
                              type="button"
                              disabled={count === 0}
                              onClick={() => {
                                setFmsFilter(fms);
                                setAbcFilter(abc);
                                setStatusFilter('ALL');
                                setSubView('forecast');
                              }}
                              className={`w-full py-3 px-2 rounded-lg text-center font-mono tabular-nums transition-colors ${
                                count === 0
                                  ? 'text-slate-300 cursor-default bg-slate-50/50'
                                  : isPriority
                                  ? 'bg-red-50 hover:bg-red-100 text-red-800 font-bold cursor-pointer'
                                  : isStrong
                                  ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold cursor-pointer'
                                  : 'bg-slate-50 hover:bg-slate-100 text-slate-900 font-medium cursor-pointer'
                              }`}
                            >
                              {count}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            {/* FMS Summary Table */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="px-4 sm:px-5 py-4 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900">
                  FMS Classification (Issued Qty)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  F = top 70% qty · M = next 20% · S = last 10% · N = zero issued
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-4 py-2.5 text-left font-semibold">Class</th>
                      <th className="px-2.5 py-2.5 text-right font-semibold">SKUs</th>
                      <th className="px-2.5 py-2.5 text-right font-semibold">Issued</th>
                      <th className="px-2.5 py-2.5 text-right font-semibold">Share</th>
                      <th className="px-2.5 py-2.5 text-right font-semibold">Stock</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Alerts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {report.fmsSummary.map((row) => {
                      const pct =
                        report.kpis.totalIssuedUnits > 0
                          ? (row.issuedQty / report.kpis.totalIssuedUnits) * 100
                          : 0;
                      const fmsKey = row.key as FmsClass;
                      return (
                        <tr
                          key={row.key}
                          onClick={() => {
                            setFmsFilter(fmsKey);
                            setAbcFilter('ALL');
                            setStatusFilter('ALL');
                            setSubView('forecast');
                          }}
                          className="hover:bg-slate-50 cursor-pointer transition-colors"
                        >
                          <td className={`px-4 py-3 whitespace-nowrap ${getFmsTone(fmsKey)}`}>
                            {row.label}
                          </td>
                          <td className="px-2.5 py-3 text-right font-mono tabular-nums text-slate-800">
                            {row.skuCount}
                          </td>
                          <td className="px-2.5 py-3 text-right font-mono tabular-nums text-slate-900 font-medium">
                            {formatQty(row.issuedQty)}
                          </td>
                          <td className="px-2.5 py-3 text-right font-mono tabular-nums text-slate-600">
                            {pct.toFixed(1)}%
                          </td>
                          <td className="px-2.5 py-3 text-right font-mono tabular-nums text-slate-700">
                            {formatQty(row.stockQty)}
                          </td>
                          <td
                            className={`px-4 py-3 text-right font-mono tabular-nums ${
                              row.reorderCount > 0 ? 'text-red-700 font-semibold' : 'text-slate-400'
                            }`}
                          >
                            {row.reorderCount}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* ABC Summary Table */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="px-4 sm:px-5 py-4 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900">
                  ABC Classification ({priceLabel} Value)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  A = top 70% value · B = next 20% · C = last 10% · — = no sales value
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-4 py-2.5 text-left font-semibold">Class</th>
                      <th className="px-2.5 py-2.5 text-right font-semibold">SKUs</th>
                      <th className="px-2.5 py-2.5 text-right font-semibold">Value</th>
                      <th className="px-2.5 py-2.5 text-right font-semibold">Share</th>
                      <th className="px-2.5 py-2.5 text-right font-semibold">Stock Val</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Alerts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {(() => {
                      const totalConsumptionVal = report.abcSummary.reduce(
                        (s, r) => s + r.consumptionValue,
                        0
                      );
                      return report.abcSummary.map((row) => {
                        const pct =
                          totalConsumptionVal > 0
                            ? (row.consumptionValue / totalConsumptionVal) * 100
                            : 0;
                        const abcKey = row.key as AbcClass;
                        return (
                          <tr
                            key={row.key}
                            onClick={() => {
                              setAbcFilter(abcKey);
                              setFmsFilter('ALL');
                              setStatusFilter('ALL');
                              setSubView('forecast');
                            }}
                            className="hover:bg-slate-50 cursor-pointer transition-colors"
                          >
                            <td className={`px-4 py-3 whitespace-nowrap ${getAbcTone(abcKey)}`}>
                              {row.label}
                            </td>
                            <td className="px-2.5 py-3 text-right font-mono tabular-nums text-slate-800">
                              {row.skuCount}
                            </td>
                            <td className="px-2.5 py-3 text-right font-mono tabular-nums text-slate-900 font-medium">
                              {formatCompactCurrency(row.consumptionValue)}
                            </td>
                            <td className="px-2.5 py-3 text-right font-mono tabular-nums text-slate-600">
                              {pct.toFixed(1)}%
                            </td>
                            <td className="px-2.5 py-3 text-right font-mono tabular-nums text-slate-700">
                              {formatCompactCurrency(row.stockValue)}
                            </td>
                            <td
                              className={`px-4 py-3 text-right font-mono tabular-nums ${
                                row.reorderCount > 0 ? 'text-red-700 font-semibold' : 'text-slate-400'
                              }`}
                            >
                              {row.reorderCount}
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* Purchase Type Summary: FP Items vs LP Items */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                Purchase Type Breakdown (Issue Report)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Compares FP Items and LP Items using Issue Report&apos;s Purchase Type column
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-2.5 text-left font-semibold">Purchase Type</th>
                    <th className="px-3 py-2.5 text-right font-semibold">SKUs</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Issued Qty</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Consumption ({priceLabel})</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Stock Qty</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Stock Value</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Reorder Alerts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {report.purchaseTypeSummary.map((row) => (
                    <tr key={row.key} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                        {row.label}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-800">
                        {row.skuCount}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-900 font-medium">
                        {formatQty(row.issuedQty)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-800">
                        {formatCompactCurrency(row.consumptionValue)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                        {formatQty(row.stockQty)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                        {formatCompactCurrency(row.stockValue)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono tabular-nums ${
                          row.reorderCount > 0 ? 'text-red-700 font-semibold' : 'text-slate-400'
                        }`}
                      >
                        {row.reorderCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* VIEW 3: 12-Month Trend & Breakdowns */}
      {subView === 'trend' && (
        <div className="space-y-4">
          {/* Monthly Consumption Bar Chart */}
          <section className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2 mb-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Monthly Parts Issue Trend ({report.windowLabel})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Total units issued from Issue Report each month
                </p>
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-700">
                Total {formatQty(report.kpis.totalIssuedUnits)} pcs
                {report.kpis.totalIssuedAmount > 0 && (
                  <> · Value {formatCompactCurrency(report.kpis.totalIssuedAmount)}</>
                )}
              </div>
            </div>

            {report.monthlyTotals.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                No dated issue records found in this window.
              </p>
            ) : (
              <div className="overflow-x-auto pb-2">
                <div className="min-w-[560px] flex items-end gap-2 h-52 pt-6 border-b border-slate-200">
                  {report.monthlyTotals.map((m) => {
                    const heightPct = maxMonthlyQty > 0 ? Math.max((m.qty / maxMonthlyQty) * 100, m.qty > 0 ? 3 : 0) : 0;
                    const active = hoveredMonthKey === m.monthKey;
                    return (
                      <div
                        key={m.monthKey}
                        onMouseEnter={() => setHoveredMonthKey(m.monthKey)}
                        onMouseLeave={() => setHoveredMonthKey(null)}
                        className="flex-1 h-full flex flex-col items-center justify-end gap-1"
                        title={`${m.label}: ${formatQty(m.qty)} pcs · ${m.uniqueJobCards} job cards`}
                      >
                        <div className="text-[10px] font-mono tabular-nums text-slate-600 h-4 flex items-end">
                          {m.qty > 0 ? formatQty(m.qty) : ''}
                        </div>
                        <div
                          className={`w-full rounded-t-sm transition-colors duration-150 ${
                            active ? 'bg-[#1e3a8a]' : 'bg-[#1e40af]'
                          }`}
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="min-w-[560px] flex items-center gap-2 pt-2">
                  {report.monthlyTotals.map((m) => (
                    <div
                      key={m.monthKey}
                      className="flex-1 text-center text-[10px] font-mono text-slate-500 whitespace-nowrap"
                    >
                      {m.label}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            {/* Top 15 Fast-Moving Parts */}
            <section className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="mb-4">
                <h3 className="text-sm font-semibold text-slate-900">Top 15 Fast-Moving Parts</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Click any item to see monthly demand and warehouse stock
                </p>
              </div>
              {topFastParts.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No issue movement yet.</p>
              ) : (
                <div className="space-y-3">
                  {topFastParts.map((p) => {
                    const w = (p.issuedQtyInWindow / maxTopPartQty) * 100;
                    return (
                      <button
                        key={p.normalizedCode}
                        type="button"
                        onClick={() => setSelectedPart(p)}
                        className="w-full text-left group cursor-pointer"
                      >
                        <div className="flex items-baseline justify-between gap-2 text-xs mb-1">
                          <span className="truncate text-slate-800 group-hover:text-[#1e40af]">
                            <span className="font-mono font-semibold">{p.itemCode}</span>
                            {p.description ? ` · ${p.description}` : ''}
                          </span>
                          <span className="font-mono tabular-nums text-slate-700 shrink-0">
                            {formatQty(p.issuedQtyInWindow)} ({formatRate(p.avgMonthlyQty)}/mo)
                          </span>
                        </div>
                        <div className="h-2.5 w-full bg-slate-100 rounded-sm overflow-hidden">
                          <div
                            className={`h-full ${
                              isAlertStatus(p.status) ? 'bg-amber-600' : 'bg-[#1e40af]'
                            }`}
                            style={{ width: `${w}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Category Summary (Model intentionally shown inside item detail drawer only) */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Demand by Category</h3>
              <div className="divide-y divide-slate-100 text-xs overflow-y-auto flex-1 max-h-[540px]">
                {report.categoryBreakdown.slice(0, 20).map((c) => (
                  <div key={c.name} className="py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">{c.name}</div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {c.skuCount} SKUs · Alerts {c.reorderCount}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="font-semibold text-slate-900">
                        {formatQty(c.issuedQty)} issued
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {formatQty(c.stockQty)} in stock
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Part Detail Drawer */}
      {selectedPart && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
          role="dialog"
          aria-modal="true"
          aria-label={`Details for ${selectedPart.itemCode}`}
          onClick={() => setSelectedPart(null)}
        >
          <div
            ref={partDrawerRef}
            {...partDrawerSwipeHandlers}
            className="w-full max-w-md bg-white h-full overflow-y-auto p-5 sm:p-6 shadow-xl flex flex-col gap-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
              <div className="min-w-0">
                <div className="font-mono tabular-nums text-base font-bold text-slate-900">
                  {selectedPart.itemCode}
                </div>
                <div className="text-sm text-slate-700 mt-0.5">
                  {selectedPart.description || '(No description)'}
                </div>
                <div className="text-xs mt-1 flex flex-wrap items-center gap-x-1.5">
                  <span className={getInventoryStatusTone(selectedPart.status)}>
                    {getInventoryStatusLabel(selectedPart.status)}
                  </span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className={getFmsTone(selectedPart.fmsClass)}>
                    {getFmsLabel(selectedPart.fmsClass)}
                  </span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <span className={getAbcTone(selectedPart.abcClass)}>
                    {getAbcLabel(selectedPart.abcClass)}
                  </span>
                  {selectedPart.purchaseTypeLabel && (
                    <>
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="text-slate-600 font-medium">
                        {selectedPart.purchaseTypeLabel}
                      </span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPart(null)}
                aria-label="Close detail panel"
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Key Forecast Summary */}
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="border border-slate-200 rounded-lg p-3">
                <div className="text-slate-500">Current Stock</div>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {formatQty(selectedPart.currentQty)}
                </div>
              </div>
              <div className="border border-slate-200 rounded-lg p-3">
                <div className="text-slate-500">Suggested Order Qty</div>
                <div className="text-lg font-bold font-mono tabular-nums text-[#1e40af] mt-0.5">
                  {selectedPart.recommendedOrderQty > 0
                    ? `+${formatQty(selectedPart.recommendedOrderQty)}`
                    : '0'}
                </div>
              </div>
              <div className="border border-slate-200 rounded-lg p-3">
                <div className="text-slate-500">Avg Daily Need</div>
                <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                  {formatRate(selectedPart.avgDailyQty)} /day
                </div>
              </div>
              <div className="border border-slate-200 rounded-lg p-3">
                <div className="text-slate-500">Avg Monthly Need</div>
                <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                  {formatRate(selectedPart.avgMonthlyQty)} /mo
                </div>
              </div>
            </div>

            {/* Price Segments */}
            <div className="border-t border-slate-200 pt-4">
              <h4 className="text-xs font-semibold text-slate-900 mb-2.5">Price Segments</h4>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <div className="text-slate-500">MRP</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {selectedPart.mrp > 0 ? formatCurrency(selectedPart.mrp) : '-'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">PTS Offer</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {selectedPart.ptsOfferPrice > 0 ? formatCurrency(selectedPart.ptsOfferPrice) : '-'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Regular OTC</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {selectedPart.otcOfferPrice > 0 ? formatCurrency(selectedPart.otcOfferPrice) : '-'}
                  </div>
                </div>
              </div>
            </div>

            {/* Warehouse Stock Breakdown */}
            <div className="border-t border-slate-200 pt-4">
              <h4 className="text-xs font-semibold text-slate-900 mb-2.5">
                Warehouse Stock
                {report.warehouseUpdatedAt && (
                  <span className="font-normal text-slate-500 ml-1.5">
                    (Updated: {report.warehouseUpdatedAt})
                  </span>
                )}
              </h4>
              <div className="grid grid-cols-4 gap-2 text-xs">
                <div>
                  <div className="text-slate-500">SPD Stock</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {formatQty(selectedPart.spdStock)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">SPD TR</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {formatQty(selectedPart.spdTr)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">KP WH</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {formatQty(selectedPart.kpWh)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Total WH</div>
                  <div className="font-mono tabular-nums font-bold text-[#1e40af] mt-0.5">
                    {formatQty(selectedPart.totalWarehouseStock)}
                  </div>
                </div>
              </div>
            </div>

            {/* Item Mini Monthly Chart */}
            {selectedPart.monthlySeries.length > 0 && (
              <div className="border-t border-slate-200 pt-4">
                <h4 className="text-xs font-semibold text-slate-900 mb-3">
                  Monthly Consumption ({report.windowLabel})
                </h4>
                {(() => {
                  const maxPartMonth = Math.max(...selectedPart.monthlySeries.map((m) => m.qty), 1);
                  return (
                    <div>
                      <div className="flex items-end gap-1.5 h-28 border-b border-slate-200">
                        {selectedPart.monthlySeries.map((m) => {
                          const h =
                            maxPartMonth > 0
                              ? Math.max((m.qty / maxPartMonth) * 100, m.qty > 0 ? 5 : 0)
                              : 0;
                          return (
                            <div
                              key={m.monthKey}
                              className="flex-1 h-full flex flex-col items-center justify-end"
                              title={`${m.label}: ${formatQty(m.qty)} pcs`}
                            >
                              {m.qty > 0 && (
                                <span className="text-[9px] font-mono tabular-nums text-slate-600 mb-0.5">
                                  {formatQty(m.qty)}
                                </span>
                              )}
                              <div
                                className="w-full bg-[#1e40af] rounded-t-xs"
                                style={{ height: `${h}%` }}
                              />
                            </div>
                          );
                        })}
                      </div>
                      <div className="flex items-center gap-1.5 pt-1.5">
                        {selectedPart.monthlySeries.map((m) => (
                          <div
                            key={m.monthKey}
                            className="flex-1 text-center text-[9px] font-mono text-slate-500 truncate"
                          >
                            {m.label.split(' ')[0]}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Metadata List */}
            <div className="border-t border-slate-200 pt-4 text-xs divide-y divide-slate-100">
              {[
                ['Order Priority', `#${selectedPart.priorityRank} · ${selectedPart.priorityReason}`],
                ['Purchase Type', selectedPart.purchaseTypeLabel || '-'],
                [
                  'FMS Class (Qty Share)',
                  `${getFmsLabel(selectedPart.fmsClass)} (${selectedPart.qtySharePct.toFixed(2)}%)`,
                ],
                [
                  'ABC Class (Value Share)',
                  `${getAbcLabel(selectedPart.abcClass)} (${selectedPart.valueSharePct.toFixed(2)}%)`,
                ],
                ['Alternator Code', selectedPart.alternatorItemCode || '-'],
                ['Model', selectedPart.model || '-'],
                ['Location', selectedPart.location || '-'],
                ['Type / F/L', [selectedPart.type, selectedPart.fastLocal].filter(Boolean).join(' · ') || '-'],
                ['Group', selectedPart.group || '-'],
                ['CAT / OB', formatCatOb(selectedPart.cat, selectedPart.ob)],
                ['O2', selectedPart.o2 || '-'],
                ['Ever Issued in Workshop', selectedPart.hasEverIssued ? `Yes (${formatQty(selectedPart.everIssuedQty)} pcs total)` : 'Never Issued'],
                ['Issued in Window', `${formatQty(selectedPart.issuedQtyInWindow)} pcs (${selectedPart.uniqueJobCardsInWindow} job cards)`],
                ['Last Issued Date', selectedPart.lastIssuedIso ? formatDisplayDate(selectedPart.lastIssuedIso) : '-'],
                ['Days Cover Left', selectedPart.stockCoverDays === null ? 'No sales' : `${Math.round(selectedPart.stockCoverDays)} days`],
                ['Reorder Point', `${formatQty(selectedPart.reorderLevelQty)} pcs (${inventorySettings.reorderCoverDays}d)`],
              ].map(([k, v]) => (
                <div key={k} className="py-2 flex items-center justify-between gap-3">
                  <span className="text-slate-500">{k}</span>
                  <span className="font-mono tabular-nums text-slate-900 text-right">{v}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
