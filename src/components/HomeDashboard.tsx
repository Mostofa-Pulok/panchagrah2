import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  FileSpreadsheet,
  Gauge,
  Package,
  Truck,
  Wrench,
} from 'lucide-react';
import type { ComputedReport, InventoryReport } from '../types';
import type { VehicleReport } from '../utils/vehicleEngine';
import { isBilledJobStatus } from '../utils/vehicleEngine';
import type { FleetReport } from '../utils/fleetEngine';
import type { GoodwillReport } from '../utils/goodwillEngine';
import type { ServicingDataset, ServicingModelKit } from '../utils/servicingEngine';
import type { ParsedIssueReport, ParsedOpenJobCards } from '../utils/reportEngine';
import { formatAmount, formatDisplayDate, formatQty } from '../utils/reportEngine';
import {
  classifyPurchaseType,
  isLubricantGroup,
  isStockTransferRow,
} from '../utils/inventoryEngine';
import { computeQuickLineFillRate } from './FillRateView';

export type HomeNavTarget =
  | 'dashboard'
  | 'salesgoodwill'
  | 'inventory'
  | 'stock_alerts_parts'
  | 'stock_alerts_lubricants'
  | 'fill_rate'
  | 'fill_rate_lubricants'
  | 'vehicles'
  | 'fleet'
  | 'servicing'
  | 'records'
  | 'jobcards'
  | 'catalog'
  | 'setup';

interface HomeDashboardProps {
  workshopName: string;
  startDate: string;
  endDate: string;
  scrapReport: ComputedReport | null;
  /** Always filtered strictly to Parts + FP Items (purchaseType: 'FP'). */
  fpInventoryReport: InventoryReport | null;
  /** Always filtered strictly to Lubricants + All purchase types. */
  lubricantInventoryReport: InventoryReport | null;
  parsedIssues: ParsedIssueReport | null;
  parsedOpenJobCards: ParsedOpenJobCards | null;
  vehicleReport: VehicleReport | null;
  fleetReport: FleetReport | null;
  goodwillReport: GoodwillReport | null;
  goodwillPeriodShort: string;
  servicingDataset: ServicingDataset;
  savedServicingKits: Record<string, ServicingModelKit>;
  onNavigate: (tab: HomeNavTarget) => void;
}

type ActionPriority = 'urgent' | 'action' | 'review' | 'ready';

interface ActionQueueItem {
  id: string;
  priority: ActionPriority;
  statusLabel: string;
  title: string;
  detail: string;
  metric: string;
  metricSub: string;
  target: HomeNavTarget;
  cta: string;
}

interface MonthlySalesBucket {
  key: string; // YYYY-MM
  shortLabel: string; // e.g. Dec 26
  label: string; // e.g. December 2026
  jobCount: number;
  billedCount: number;
  pendingCount: number;
  labourAmt: number;
  spareAmt: number;
  totalAmt: number;
  byServiceType: Map<
    string,
    { label: string; jobCount: number; labourAmt: number; spareAmt: number; totalAmt: number }
  >;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function formatMonthKey(key: string): { shortLabel: string; label: string } {
  const m = key.match(/^(\d{4})-(\d{2})$/);
  if (!m) return { shortLabel: key, label: key };
  const year = m[1];
  const idx = Number(m[2]) - 1;
  if (idx < 0 || idx > 11) return { shortLabel: key, label: key };
  return {
    shortLabel: `${SHORT_MONTHS[idx]} ${year.slice(2)}`,
    label: `${FULL_MONTHS[idx]} ${year}`,
  };
}

const PRIORITY_STYLE: Record<ActionPriority, { labelClass: string; rowClass: string }> = {
  urgent: {
    labelClass: 'text-red-700 font-semibold',
    rowClass: 'hover:bg-red-50/40',
  },
  action: {
    labelClass: 'text-amber-700 font-semibold',
    rowClass: 'hover:bg-amber-50/40',
  },
  review: {
    labelClass: 'text-[#1e40af] font-semibold',
    rowClass: 'hover:bg-blue-50/40',
  },
  ready: {
    labelClass: 'text-emerald-700 font-semibold',
    rowClass: 'hover:bg-emerald-50/40',
  },
};

function fmtBdt(amount: number): string {
  if (!Number.isFinite(amount) || amount === 0) return '৳0';
  return `৳${Math.round(amount).toLocaleString('en-US')}`;
}

export function HomeDashboard({
  workshopName,
  startDate,
  endDate,
  scrapReport,
  fpInventoryReport,
  lubricantInventoryReport,
  parsedIssues,
  parsedOpenJobCards,
  vehicleReport,
  fleetReport,
  goodwillReport,
  goodwillPeriodShort,
  servicingDataset,
  savedServicingKits,
  onNavigate,
}: HomeDashboardProps) {
  // Build monthly workshop sales, bill status (Col M), Labour (Col N), Spare (Col O), and Service Type (Col C) directly from All Open JobCard
  const salesAnalytics = useMemo(() => {
    const map = new Map<string, MonthlySalesBucket>();
    const allServiceTypes = new Map<
      string,
      { label: string; jobCount: number; labourAmt: number; spareAmt: number; totalAmt: number }
    >();
    let totalJobs = 0;
    let totalBilled = 0;
    let totalPending = 0;
    let totalLabour = 0;
    let totalSpare = 0;

    const entries = parsedOpenJobCards?.entries ?? [];
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const labour = typeof e.labourAmt === 'number' && Number.isFinite(e.labourAmt) ? e.labourAmt : 0;
      const spare = typeof e.spareAmt === 'number' && Number.isFinite(e.spareAmt) ? e.spareAmt : 0;
      const combined = labour + spare;
      const billed = isBilledJobStatus(e.billStatus ?? '');
      const serviceLabel = (e.serviceType ?? '').trim() || 'Unspecified';
      const serviceKey = serviceLabel.toLowerCase();

      totalJobs++;
      if (billed) totalBilled++;
      else totalPending++;
      totalLabour += labour;
      totalSpare += spare;

      const allSvc = allServiceTypes.get(serviceKey) ?? {
        label: serviceLabel,
        jobCount: 0,
        labourAmt: 0,
        spareAmt: 0,
        totalAmt: 0,
      };
      allSvc.jobCount++;
      allSvc.labourAmt += labour;
      allSvc.spareAmt += spare;
      allSvc.totalAmt += combined;
      allServiceTypes.set(serviceKey, allSvc);

      if (!e.isoDate || e.isoDate.length < 7) continue;
      const monthKey = e.isoDate.slice(0, 7);
      let bucket = map.get(monthKey);
      if (!bucket) {
        const names = formatMonthKey(monthKey);
        bucket = {
          key: monthKey,
          shortLabel: names.shortLabel,
          label: names.label,
          jobCount: 0,
          billedCount: 0,
          pendingCount: 0,
          labourAmt: 0,
          spareAmt: 0,
          totalAmt: 0,
          byServiceType: new Map(),
        };
        map.set(monthKey, bucket);
      }
      bucket.jobCount++;
      if (billed) bucket.billedCount++;
      else bucket.pendingCount++;
      bucket.labourAmt += labour;
      bucket.spareAmt += spare;
      bucket.totalAmt += combined;

      const svc = bucket.byServiceType.get(serviceKey) ?? {
        label: serviceLabel,
        jobCount: 0,
        labourAmt: 0,
        spareAmt: 0,
        totalAmt: 0,
      };
      svc.jobCount++;
      svc.labourAmt += labour;
      svc.spareAmt += spare;
      svc.totalAmt += combined;
      bucket.byServiceType.set(serviceKey, svc);
    }

    const months = Array.from(map.values()).sort((a, b) => b.key.localeCompare(a.key));
    const latestMonthKey = months[0]?.key ?? 'ALL';

    return {
      months,
      latestMonthKey,
      allMonths: {
        key: 'ALL',
        shortLabel: 'All',
        label: 'All Loaded Months',
        jobCount: totalJobs,
        billedCount: totalBilled,
        pendingCount: totalPending,
        labourAmt: totalLabour,
        spareAmt: totalSpare,
        totalAmt: totalLabour + totalSpare,
        byServiceType: allServiceTypes,
      },
    };
  }, [parsedOpenJobCards]);

  const [selectedSalesMonth, setSelectedSalesMonth] = useState<string>('LATEST');
  const effectiveSalesKey =
    selectedSalesMonth === 'LATEST'
      ? salesAnalytics.latestMonthKey
      : selectedSalesMonth === 'ALL'
        ? 'ALL'
        : salesAnalytics.months.some((m) => m.key === selectedSalesMonth)
          ? selectedSalesMonth
          : salesAnalytics.latestMonthKey;

  const activeSalesBucket: MonthlySalesBucket =
    effectiveSalesKey === 'ALL'
      ? salesAnalytics.allMonths
      : salesAnalytics.months.find((m) => m.key === effectiveSalesKey) ?? salesAnalytics.allMonths;

  const serviceBreakdown = useMemo(
    () =>
      Array.from(activeSalesBucket.byServiceType.values()).sort(
        (a, b) => b.totalAmt - a.totalAmt || b.jobCount - a.jobCount
      ),
    [activeSalesBucket]
  );
  const maxServiceAmt = Math.max(1, serviceBreakdown[0]?.totalAmt ?? 1);

  // Recent 6 months for visual trend bars (newest month first at the top)
  const trendMonths = useMemo(
    () => salesAnalytics.months.slice(0, 6),
    [salesAnalytics.months]
  );
  const maxTrendAmt = Math.max(1, ...trendMonths.map((m) => m.totalAmt));

  // Issue Report Spare Parts (Cost Price) — synced with the selected month above.
  // Lubricants (from Current Stock OR Issue Report group) are pulled out of FP & LP into their own bucket.
  const issuePartsSales = useMemo(() => {
    const empty = {
      totalAmt: 0,
      totalQty: 0,
      lineCount: 0,
      excludedTransfers: 0,
      fp: { amt: 0, qty: 0, lines: 0 },
      lp: { amt: 0, qty: 0, lines: 0 },
      lube: { amt: 0, qty: 0, lines: 0, fpAmt: 0, lpAmt: 0, otherAmt: 0 },
      other: { amt: 0, qty: 0, lines: 0 },
      byIssueType: [] as { label: string; amt: number; qty: number; lines: number; jobCards: number }[],
    };
    const rows = parsedIssues?.rawRows;
    if (!rows || rows.length === 0) return null;

    const lubricantCodeSet = new Set<string>();
    if (lubricantInventoryReport) {
      for (const p of lubricantInventoryReport.parts) {
        if (p.normalizedCode) lubricantCodeSet.add(p.normalizedCode);
      }
    }

    let totalAmt = 0;
    let totalQty = 0;
    let lineCount = 0;
    let excludedTransfers = 0;
    const fp = { amt: 0, qty: 0, lines: 0 };
    const lp = { amt: 0, qty: 0, lines: 0 };
    const lube = { amt: 0, qty: 0, lines: 0, fpAmt: 0, lpAmt: 0, otherAmt: 0 };
    const other = { amt: 0, qty: 0, lines: 0 };
    const issueTypeMap = new Map<
      string,
      { label: string; amt: number; qty: number; lines: number; jobCardSet: Set<string> }
    >();

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (effectiveSalesKey !== 'ALL') {
        if (!r.isoDate || r.isoDate.slice(0, 7) !== effectiveSalesKey) continue;
      }
      if (isStockTransferRow(r)) {
        excludedTransfers += 1;
        continue;
      }
      const amt = typeof r.amount === 'number' && Number.isFinite(r.amount) ? r.amount : 0;
      const qty = typeof r.rawQty === 'number' && Number.isFinite(r.rawQty) ? r.rawQty : 0;

      totalAmt += amt;
      totalQty += qty;
      lineCount += 1;

      const pt = classifyPurchaseType(r.purchaseType);
      const isLub =
        isLubricantGroup(r.group || '') ||
        (r.normalizedCode ? lubricantCodeSet.has(r.normalizedCode) : false);

      if (isLub) {
        lube.amt += amt;
        lube.qty += qty;
        lube.lines += 1;
        if (pt === 'FP') lube.fpAmt += amt;
        else if (pt === 'LP') lube.lpAmt += amt;
        else lube.otherAmt += amt;
      } else if (pt === 'FP') {
        fp.amt += amt;
        fp.qty += qty;
        fp.lines += 1;
      } else if (pt === 'LP') {
        lp.amt += amt;
        lp.qty += qty;
        lp.lines += 1;
      } else {
        other.amt += amt;
        other.qty += qty;
        other.lines += 1;
      }

      const itLabel = (r.issueType || '').trim() || 'Unspecified';
      const itKey = itLabel.toLowerCase();
      const itEntry = issueTypeMap.get(itKey) ?? {
        label: itLabel,
        amt: 0,
        qty: 0,
        lines: 0,
        jobCardSet: new Set<string>(),
      };
      itEntry.amt += amt;
      itEntry.qty += qty;
      itEntry.lines += 1;
      const jcKey = (r.normalizedJobCard || '').trim();
      if (jcKey && jcKey !== '-') {
        itEntry.jobCardSet.add(jcKey);
      }
      issueTypeMap.set(itKey, itEntry);
    }

    if (lineCount === 0 && excludedTransfers === 0) return empty;

    return {
      totalAmt,
      totalQty,
      lineCount,
      excludedTransfers,
      fp,
      lp,
      lube,
      other,
      byIssueType: Array.from(issueTypeMap.values())
        .map(({ jobCardSet, ...rest }) => ({ ...rest, jobCards: jobCardSet.size }))
        .sort((a, b) => b.amt - a.amt || b.lines - a.lines),
    };
  }, [parsedIssues, effectiveSalesKey, lubricantInventoryReport]);

  // Build real, prioritized action queue so the user immediately knows what needs attention
  const actionQueue = useMemo<ActionQueueItem[]>(() => {
    const items: ActionQueueItem[] = [];

    if (fpInventoryReport) {
      const { outOfStockCount, criticalCount, reorderCount, orderBudgetMrp, skusToOrderCount } =
        fpInventoryReport.kpis;
      if (outOfStockCount > 0 || criticalCount > 0) {
        items.push({
          id: 'inv-critical',
          priority: 'urgent',
          statusLabel: 'Urgent',
          title: 'Order out-of-stock & critical FP parts',
          detail: `${outOfStockCount} out of stock and ${criticalCount} critical FP SKUs (${reorderCount} more at reorder level).`,
          metric: `${skusToOrderCount} SKUs`,
          metricSub: orderBudgetMrp > 0 ? `Est. ${fmtBdt(orderBudgetMrp)}` : 'Check stock',
          target: 'inventory',
          cta: 'Open Inventory',
        });
      } else if (reorderCount > 0) {
        items.push({
          id: 'inv-reorder',
          priority: 'action',
          statusLabel: 'Action',
          title: 'Review upcoming FP parts reorder list',
          detail: `${reorderCount} FP SKUs are approaching minimum cover days.`,
          metric: `${reorderCount} SKUs`,
          metricSub: orderBudgetMrp > 0 ? `Est. ${fmtBdt(orderBudgetMrp)}` : 'Plan order',
          target: 'inventory',
          cta: 'Open Inventory',
        });
      }
    }

    if (vehicleReport) {
      const { openCount, unbilledCount } = vehicleReport.kpis;
      if (openCount > 0 || unbilledCount > 0) {
        items.push({
          id: 'jc-open',
          priority: openCount >= 10 || unbilledCount >= 10 ? 'urgent' : 'action',
          statusLabel: openCount >= 10 || unbilledCount >= 10 ? 'Urgent' : 'Action',
          title: 'Close open job cards & pending bills',
          detail: `${openCount} job cards are open and ${unbilledCount} have PENDING bill status.`,
          metric: `${unbilledCount} pending`,
          metricSub: `${openCount} open`,
          target: 'vehicles',
          cta: 'View Jobs',
        });
      }
    }

    if (goodwillReport) {
      const { jobCount, claim } = goodwillReport.totals;
      const unmatchedModelsCount = goodwillReport.unmatchedModels.length;
      const unassignedCount = goodwillReport.unassignedRows.length;
      if (jobCount > 0 || unmatchedModelsCount > 0 || unassignedCount > 0) {
        items.push({
          id: 'goodwill-ready',
          priority: unmatchedModelsCount > 0 || unassignedCount > 0 ? 'review' : 'action',
          statusLabel: unmatchedModelsCount > 0 || unassignedCount > 0 ? 'Check' : 'Submit',
          title:
            unmatchedModelsCount > 0 || unassignedCount > 0
              ? 'Verify unmapped goodwill models & submit claims'
              : `Finalize ${goodwillPeriodShort || 'latest'} Goodwill claim summary`,
          detail:
            unmatchedModelsCount > 0 || unassignedCount > 0
              ? `${unassignedCount} rows need a model group (${unmatchedModelsCount} unmapped model names).`
              : `${jobCount} goodwill bills ready across 6 Sales Division formats.`,
          metric: fmtBdt(claim),
          metricSub: `${jobCount} bills`,
          target: 'salesgoodwill',
          cta: 'Open GoodWill',
        });
      }
    }

    if (scrapReport) {
      const unmatchedCodes = scrapReport.kpis.unmatchedIssueCodes;
      const unmatchedJc = scrapReport.lookupDiagnostics.unmatchedJobCards.length;
      const unmatchedMod = scrapReport.lookupDiagnostics.unmatchedModels.length;
      if (unmatchedCodes > 0 || unmatchedJc > 0 || unmatchedMod > 0) {
        items.push({
          id: 'scrap-check',
          priority: 'review',
          statusLabel: 'Check',
          title: 'Resolve Scrap Declaration mapping gaps',
          detail: `${unmatchedCodes} unmatched item codes, ${unmatchedJc} job cards missing model, ${unmatchedMod} models missing ACE/Non-ACE.`,
          metric: `${unmatchedCodes + unmatchedJc + unmatchedMod}`,
          metricSub: 'items to verify',
          target: unmatchedCodes > 0 ? 'catalog' : 'dashboard',
          cta: unmatchedCodes > 0 ? 'Item Codes' : 'Scrap Count',
        });
      } else {
        items.push({
          id: 'scrap-ok',
          priority: 'ready',
          statusLabel: 'Ready',
          title: 'Scrap disposal declaration ready to print',
          detail: `${scrapReport.kpis.uniqueJobCards} job cards (Free ${scrapReport.kpis.freeJobCards}, Chg ${scrapReport.kpis.chargeableJobCards}) and ${formatQty(scrapReport.kpis.totalOilLiters)} Ltr oil matched.`,
          metric: `${scrapReport.kpis.uniqueJobCards} JCs`,
          metricSub: `${formatQty(scrapReport.kpis.totalOilLiters)} Ltr oil`,
          target: 'dashboard',
          cta: 'Scrap Count',
        });
      }
    }

    if (fpInventoryReport && fpInventoryReport.kpis.neverIssuedInStockCount > 0) {
      items.push({
        id: 'inv-dead',
        priority: 'review',
        statusLabel: 'Review',
        title: 'Inspect slow & never-issued FP stock capital',
        detail: `${fpInventoryReport.kpis.deadStockCount} dead-stock FP SKUs and ${fpInventoryReport.kpis.neverIssuedInStockCount} FP items in stock with zero issues.`,
        metric: fmtBdt(fpInventoryReport.kpis.neverIssuedInStockValueMrp),
        metricSub: `${fpInventoryReport.kpis.neverIssuedInStockUnits.toLocaleString('en-US')} units idle`,
        target: 'inventory',
        cta: 'Review Stock',
      });
    }

    const totalActiveModels = servicingDataset.models.length;
    const savedKitCount = Object.keys(savedServicingKits).length;
    if (totalActiveModels > 0 && savedKitCount < totalActiveModels) {
      items.push({
        id: 'servicing-kits',
        priority: 'review',
        statusLabel: 'Optional',
        title: 'Complete saved servicing estimate kits',
        detail: `${savedKitCount} of ${totalActiveModels} active vehicle models have saved servicing kits ready for quick quotes.`,
        metric: `${savedKitCount}/${totalActiveModels}`,
        metricSub: 'models configured',
        target: 'servicing',
        cta: 'Servicing',
      });
    }

    const rank: Record<ActionPriority, number> = { urgent: 0, action: 1, review: 2, ready: 3 };
    return items.sort((a, b) => rank[a.priority] - rank[b.priority]);
  }, [
    fpInventoryReport,
    vehicleReport,
    goodwillReport,
    goodwillPeriodShort,
    scrapReport,
    servicingDataset,
    savedServicingKits,
  ]);

  // Top urgent FP parts needing reorder
  const urgentParts = useMemo(() => {
    if (!fpInventoryReport) return [];
    const statusWeight: Record<string, number> = {
      out_of_stock: 0,
      critical: 1,
      reorder: 2,
    };
    return fpInventoryReport.parts
      .filter((p) => p.status in statusWeight)
      .sort((a, b) => {
        const wa = statusWeight[a.status] ?? 9;
        const wb = statusWeight[b.status] ?? 9;
        if (wa !== wb) return wa - wb;
        return (a.stockCoverDays ?? 9999) - (b.stockCoverDays ?? 9999);
      })
      .slice(0, 7);
  }, [fpInventoryReport]);

  // Top 5 models by job card count
  const topModels = useMemo(() => {
    if (!vehicleReport) return [];
    return vehicleReport.facets.models.slice(0, 5);
  }, [vehicleReport]);
  const maxModelCount = topModels[0]?.count || 1;

  const urgentActionCount = actionQueue.filter(
    (a) => a.priority === 'urgent' || a.priority === 'action'
  ).length;

  return (
    <div className="space-y-5">
      {/* Executive Command Header */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Workshop Overview
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
            <span className="font-medium text-slate-700">{workshopName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Scrap window {formatDisplayDate(startDate)} – {formatDisplayDate(endDate)}
            </span>
            {vehicleReport && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {vehicleReport.kpis.totalVehicles.toLocaleString('en-US')} vehicles
                </span>
              </>
            )}
            {fpInventoryReport && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {fpInventoryReport.kpis.totalSkus.toLocaleString('en-US')} FP SKUs
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="px-4 py-2 text-xs sm:text-sm font-medium text-white bg-[#1e40af] hover:bg-[#1e3a8a] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open Scrap Count
          </button>
          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Order Inventory
          </button>
        </div>
      </section>

      {/* 6-KPI Cross-Workshop Snapshot */}
      <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-4 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Scrap Job Cards</span>
            <FileSpreadsheet className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
            {scrapReport ? scrapReport.kpis.uniqueJobCards.toLocaleString('en-US') : '—'}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {scrapReport
              ? `Free ${scrapReport.kpis.freeJobCards} · Chg ${scrapReport.kpis.chargeableJobCards}`
              : 'No issue data'}
          </div>
          {scrapReport && (
            <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
              {formatQty(scrapReport.kpis.totalOilLiters)} Ltr oil
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={() => onNavigate('salesgoodwill')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-4 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Goodwill Claims</span>
            <ClipboardList className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
            {goodwillReport ? fmtBdt(goodwillReport.totals.claim) : '—'}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums whitespace-nowrap">
            {goodwillReport
              ? `${goodwillReport.totals.jobCount} bills · ${goodwillPeriodShort}`
              : 'No revenue data'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('vehicles')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-4 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Open Job Cards</span>
            <Wrench className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
            {vehicleReport ? vehicleReport.kpis.openCount.toLocaleString('en-US') : '—'}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {vehicleReport
              ? `${vehicleReport.kpis.unbilledCount} pending · ${vehicleReport.kpis.totalJobCards} total`
              : 'No job card data'}
          </div>
          {vehicleReport && (
            <div className="text-[11px] text-emerald-700 mt-0.5 font-mono tabular-nums">
              {vehicleReport.kpis.billedCount.toLocaleString('en-US')} completed
            </div>
          )}
        </button>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 px-0.5">
            <span>Stock Alerts</span>
            <Package className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          </div>

          <div className="flex flex-col divide-y divide-slate-100">
            <button
              type="button"
              onClick={() => onNavigate('stock_alerts_parts')}
              className="w-full text-left py-1 px-1 -mx-1 rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="flex items-baseline justify-between gap-1.5">
                <span className="text-[11px] font-medium text-slate-600 whitespace-nowrap">
                  Parts (FP)
                </span>
                <span
                  className={`text-sm font-bold font-mono tabular-nums ${
                    !fpInventoryReport
                      ? 'text-slate-400'
                      : fpInventoryReport.kpis.outOfStockCount > 0
                        ? 'text-red-700'
                        : 'text-slate-900'
                  }`}
                >
                  {fpInventoryReport
                    ? fpInventoryReport.kpis.totalAlertCount.toLocaleString('en-US')
                    : '—'}
                </span>
              </div>
              <div className="text-[10.5px] text-slate-400 font-mono tabular-nums">
                {fpInventoryReport
                  ? `${fpInventoryReport.kpis.outOfStockCount} out · ${fpInventoryReport.kpis.skusToOrderCount} order`
                  : 'No data'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('stock_alerts_lubricants')}
              className="w-full text-left pt-1.5 pb-0.5 px-1 -mx-1 rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <div className="flex items-baseline justify-between gap-1.5">
                <span className="text-[11px] font-medium text-slate-600 whitespace-nowrap">
                  Lubricants
                </span>
                <span
                  className={`text-sm font-bold font-mono tabular-nums ${
                    !lubricantInventoryReport
                      ? 'text-slate-400'
                      : lubricantInventoryReport.kpis.outOfStockCount > 0
                        ? 'text-red-700'
                        : 'text-slate-900'
                  }`}
                >
                  {lubricantInventoryReport
                    ? lubricantInventoryReport.kpis.totalAlertCount.toLocaleString('en-US')
                    : '—'}
                </span>
              </div>
              <div className="text-[10.5px] text-slate-400 font-mono tabular-nums">
                {lubricantInventoryReport
                  ? `${lubricantInventoryReport.kpis.outOfStockCount} out · ${lubricantInventoryReport.kpis.skusToOrderCount} order · All`
                  : 'No data'}
              </div>
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 px-0.5">
            <span>Fill Rate</span>
            <Gauge className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          </div>

          {(() => {
            const partsFill = fpInventoryReport
              ? computeQuickLineFillRate(fpInventoryReport.parts, false)
              : null;
            const lubeFill = lubricantInventoryReport
              ? computeQuickLineFillRate(lubricantInventoryReport.parts, true)
              : null;

            const getTone = (hasData: boolean, pct: number) =>
              !hasData
                ? 'text-slate-400'
                : pct >= 85
                  ? 'text-emerald-700'
                  : pct >= 65
                    ? 'text-amber-600'
                    : 'text-red-700';

            const partsHas = Boolean(partsFill && partsFill.activeSkus > 0);
            const lubeHas = Boolean(lubeFill && lubeFill.activeSkus > 0);

            return (
              <div className="flex flex-col divide-y divide-slate-100">
                <button
                  type="button"
                  onClick={() => onNavigate('fill_rate')}
                  className="w-full text-left py-1 px-1 -mx-1 rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-baseline justify-between gap-1.5">
                    <span className="text-[11px] font-medium text-slate-600 whitespace-nowrap">
                      Parts (FP)
                    </span>
                    <span
                      className={`text-sm font-bold font-mono tabular-nums ${getTone(
                        partsHas,
                        partsFill?.lineFillPct ?? 0
                      )}`}
                    >
                      {partsHas && partsFill ? `${partsFill.lineFillPct.toFixed(1)}%` : '—'}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-slate-400 font-mono tabular-nums">
                    {partsHas && partsFill
                      ? `${partsFill.inStockSkus}/${partsFill.activeSkus} ready`
                      : 'No demand'}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('fill_rate_lubricants')}
                  className="w-full text-left pt-1.5 pb-0.5 px-1 -mx-1 rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-baseline justify-between gap-1.5">
                    <span className="text-[11px] font-medium text-slate-600 whitespace-nowrap">
                      Lubricants
                    </span>
                    <span
                      className={`text-sm font-bold font-mono tabular-nums ${getTone(
                        lubeHas,
                        lubeFill?.lineFillPct ?? 0
                      )}`}
                    >
                      {lubeHas && lubeFill ? `${lubeFill.lineFillPct.toFixed(1)}%` : '—'}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-slate-400 font-mono tabular-nums">
                    {lubeHas && lubeFill
                      ? `${lubeFill.inStockSkus}/${lubeFill.activeSkus} ready · All`
                      : 'No demand'}
                  </div>
                </button>
              </div>
            );
          })()}
        </div>

        <button
          type="button"
          onClick={() => onNavigate('fleet')}
          className="text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-4 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Fleet Coverage</span>
            <Truck className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
            {fleetReport
              ? `${fleetReport.kpis.visitedCompanies}/${fleetReport.kpis.totalCompanies}`
              : vehicleReport
                ? vehicleReport.kpis.totalVehicles.toLocaleString('en-US')
                : '—'}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {fleetReport
              ? `${fleetReport.kpis.totalOpenJobCards} fleet JCs open`
              : vehicleReport
                ? `${vehicleReport.kpis.repeatVehicles} repeat vehicles`
                : 'No fleet data'}
          </div>
        </button>
      </section>

      {/* Monthly Workshop Sales & Service Type Breakdown (from All Open JobCard Col C, M, N, O) */}
      {parsedOpenJobCards && parsedOpenJobCards.entries.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Monthly Workshop Sales & Service Type
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {activeSalesBucket.label} · Labour, Spare Parts & Job Card volume
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="home-sales-month" className="text-xs text-slate-500">
                Month
              </label>
              <select
                id="home-sales-month"
                value={effectiveSalesKey}
                onChange={(e) => setSelectedSalesMonth(e.target.value)}
                className="h-9 px-3 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af] cursor-pointer"
              >
                {salesAnalytics.months.map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.label} ({m.jobCount} JCs)
                  </option>
                ))}
                <option value="ALL">
                  All Months ({salesAnalytics.allMonths.jobCount} JCs)
                </option>
              </select>
            </div>
          </div>

          <div className="p-5 space-y-5">
            {/* 4 Monthly Sales Mini-KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <div className="p-3.5 bg-slate-50 rounded-lg">
                <div className="text-xs text-slate-500">Total Sales</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {fmtBdt(activeSalesBucket.totalAmt)}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  {activeSalesBucket.jobCount > 0
                    ? `Avg ${fmtBdt(activeSalesBucket.totalAmt / activeSalesBucket.jobCount)} / JC`
                    : '—'}
                </div>
              </div>
              <div className="p-3.5 bg-slate-50 rounded-lg">
                <div className="text-xs text-slate-500">Labour Amount</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {fmtBdt(activeSalesBucket.labourAmt)}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  {activeSalesBucket.totalAmt > 0
                    ? `${Math.round((activeSalesBucket.labourAmt / activeSalesBucket.totalAmt) * 100)}% of sales`
                    : '0%'}
                </div>
              </div>
              <div className="p-3.5 bg-slate-50 rounded-lg">
                <div className="text-xs text-slate-500">Spare Parts Amount</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {fmtBdt(activeSalesBucket.spareAmt)}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  {activeSalesBucket.totalAmt > 0
                    ? `${Math.round((activeSalesBucket.spareAmt / activeSalesBucket.totalAmt) * 100)}% of sales`
                    : '0%'}
                </div>
              </div>
              <div className="p-3.5 bg-slate-50 rounded-lg">
                <div className="text-xs text-slate-500">Job Cards Opened</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {activeSalesBucket.jobCount.toLocaleString('en-US')}
                </div>
                <div className="text-[11px] mt-0.5 font-mono tabular-nums">
                  <span className="text-emerald-700 font-medium">
                    {activeSalesBucket.billedCount} completed
                  </span>
                  <span className="text-slate-400"> · </span>
                  <span className={activeSalesBucket.pendingCount > 0 ? 'text-amber-700 font-medium' : 'text-slate-500'}>
                    {activeSalesBucket.pendingCount} pending
                  </span>
                </div>
              </div>
            </div>

            {/* Service Type Breakdown + Recent 6-Month Sales Bars */}
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
              {/* Left 3 cols: Service Type Breakdown table */}
              <div className="lg:col-span-3 overflow-x-auto border border-slate-100 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                    <tr>
                      <th className="text-left font-medium px-3.5 py-2.5">Service Type</th>
                      <th className="text-right font-medium px-2.5 py-2.5">JCs</th>
                      <th className="text-right font-medium px-2.5 py-2.5">Labour</th>
                      <th className="text-right font-medium px-2.5 py-2.5">Spare</th>
                      <th className="text-right font-medium px-2.5 py-2.5">Total</th>
                      <th className="text-right font-medium px-3.5 py-2.5 whitespace-nowrap">Share %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {serviceBreakdown.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                          No job cards found for this period.
                        </td>
                      </tr>
                    ) : (
                      serviceBreakdown.map((row) => {
                        const barPct = Math.max(2, Math.round((row.totalAmt / maxServiceAmt) * 100));
                        const sharePct =
                          activeSalesBucket.totalAmt > 0
                            ? (row.totalAmt / activeSalesBucket.totalAmt) * 100
                            : 0;
                        return (
                          <tr key={row.label} className="hover:bg-slate-50">
                            <td className="px-3.5 py-2.5 min-w-[140px]">
                              <div className="font-medium text-slate-900">{row.label}</div>
                              <div className="mt-1 w-full h-1 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-[#1e40af] rounded-full"
                                  style={{ width: `${barPct}%` }}
                                />
                              </div>
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {row.jobCount}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {fmtBdt(row.labourAmt)}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {fmtBdt(row.spareAmt)}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                              {fmtBdt(row.totalAmt)}
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-mono tabular-nums font-semibold text-[#1e40af] whitespace-nowrap">
                              {sharePct.toFixed(1)}%
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Right 2 cols: Clickable 6-month trend */}
              <div className="lg:col-span-2 flex flex-col justify-between p-4 bg-slate-50 rounded-lg">
                <div className="text-xs font-semibold text-slate-700 mb-3">
                  Recent Monthly Sales Trend
                </div>
                <div className="space-y-2.5 flex-1">
                  {trendMonths.map((m) => {
                    const pct = Math.max(4, Math.round((m.totalAmt / maxTrendAmt) * 100));
                    const isActive = effectiveSalesKey === m.key;
                    return (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => setSelectedSalesMonth(m.key)}
                        className={`w-full text-left rounded-md px-2 py-1.5 transition-colors cursor-pointer ${
                          isActive ? 'bg-white ring-1 ring-[#1e40af]/30' : 'hover:bg-white/70'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs gap-2">
                          <span className={isActive ? 'font-bold text-[#1e40af]' : 'font-medium text-slate-700'}>
                            {m.shortLabel}
                          </span>
                          <span className="font-mono tabular-nums text-slate-900 font-semibold">
                            {fmtBdt(m.totalAmt)}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <div className="flex-1 h-1.5 bg-slate-200/80 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${isActive ? 'bg-[#1e40af]' : 'bg-slate-400'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-[10px] font-mono tabular-nums text-slate-500 w-12 text-right shrink-0">
                            {m.jobCount} JCs
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Issue Report Spare Parts (Cost Price) — directly below Monthly Workshop Sales */}
      {issuePartsSales && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Issue Report Spare Parts (Cost Price)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {activeSalesBucket.label} · From Issue Report (Cost price
                {issuePartsSales.excludedTransfers > 0
                  ? ` · ${issuePartsSales.excludedTransfers} stock transfer rows excluded`
                  : ''}
                )
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('records')}
              className="text-xs font-medium text-[#1e40af] hover:underline whitespace-nowrap self-start sm:self-auto cursor-pointer"
            >
              View Issue Records
            </button>
          </div>

          {issuePartsSales.lineCount === 0 ? (
            <div className="p-6 text-sm text-slate-500 text-center">
              No Issue Report sales records found for {activeSalesBucket.label}.
            </div>
          ) : (
            <div className="p-5 space-y-5">
              {/* 5 Mini KPIs: Total Cost Price, FP Parts, LP Parts, Lubricants (FP+LP), vs Job Card Spare */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
                <div className="p-3.5 bg-slate-50 rounded-lg">
                  <div className="text-xs text-slate-500">Total Cost Price</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {fmtBdt(issuePartsSales.totalAmt)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                    {issuePartsSales.lineCount.toLocaleString('en-US')} lines ·{' '}
                    {formatQty(issuePartsSales.totalQty)} qty
                  </div>
                </div>

                <div className="p-3.5 bg-blue-50/60 border border-blue-100 rounded-lg">
                  <div className="text-xs text-blue-800 font-medium">FP Items (Parts)</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-[#1e40af] mt-1">
                    {fmtBdt(issuePartsSales.fp.amt)}
                  </div>
                  <div className="text-[11px] text-blue-700 mt-0.5 font-mono tabular-nums">
                    {issuePartsSales.totalAmt > 0
                      ? `${((issuePartsSales.fp.amt / issuePartsSales.totalAmt) * 100).toFixed(1)}% of cost`
                      : '0.0%'}{' '}
                    · {issuePartsSales.fp.lines} lines
                  </div>
                </div>

                <div className="p-3.5 bg-teal-50/60 border border-teal-100 rounded-lg">
                  <div className="text-xs text-teal-800 font-medium">LP Items (Parts)</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-[#0e7490] mt-1">
                    {fmtBdt(issuePartsSales.lp.amt)}
                  </div>
                  <div className="text-[11px] text-teal-700 mt-0.5 font-mono tabular-nums">
                    {issuePartsSales.totalAmt > 0
                      ? `${((issuePartsSales.lp.amt / issuePartsSales.totalAmt) * 100).toFixed(1)}% of cost`
                      : '0.0%'}{' '}
                    · {issuePartsSales.lp.lines} lines
                  </div>
                </div>

                <div className="p-3.5 bg-amber-50/70 border border-amber-200/80 rounded-lg">
                  <div className="text-xs text-amber-900 font-medium">Lubricants (FP + LP)</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-amber-800 mt-1">
                    {fmtBdt(issuePartsSales.lube.amt)}
                  </div>
                  <div className="text-[11px] text-amber-800 mt-0.5 font-mono tabular-nums">
                    {issuePartsSales.totalAmt > 0
                      ? `${((issuePartsSales.lube.amt / issuePartsSales.totalAmt) * 100).toFixed(1)}% of cost`
                      : '0.0%'}{' '}
                    · {issuePartsSales.lube.lines} lines
                  </div>
                </div>

                <div className="col-span-2 lg:col-span-1 p-3.5 bg-slate-50 rounded-lg">
                  <div className="text-xs text-slate-500">Job Card Spare (Incl. VAT)</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                    {fmtBdt(activeSalesBucket.spareAmt)}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                    {activeSalesBucket.spareAmt > 0 && issuePartsSales.totalAmt > 0
                      ? (() => {
                          const diff = activeSalesBucket.spareAmt - issuePartsSales.totalAmt;
                          const diffPct = (diff / issuePartsSales.totalAmt) * 100;
                          return `Diff ${diff >= 0 ? '+' : ''}${fmtBdt(diff)} (${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(1)}%)`;
                        })()
                      : 'From All Open JobCard'}
                  </div>
                </div>
              </div>

              {/* Two-Column Breakdown: Category (FP Parts / LP Parts / Lubricants) & Issue Type */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Left: By Category (Parts FP, Parts LP, Lubricants) */}
                <div className="border border-slate-100 rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-700">
                      By Type (Cost Price)
                    </h3>
                    <span className="text-[11px] text-slate-500">
                      Lubricants separated from FP & LP
                    </span>
                  </div>

                  <div className="space-y-3">
                    {[
                      {
                        label: 'FP Items (Parts)',
                        amt: issuePartsSales.fp.amt,
                        qty: issuePartsSales.fp.qty,
                        lines: issuePartsSales.fp.lines,
                        note: '',
                        barClass: 'bg-[#1e40af]',
                        pctClass: 'text-[#1e40af]',
                      },
                      {
                        label: 'LP Items (Parts)',
                        amt: issuePartsSales.lp.amt,
                        qty: issuePartsSales.lp.qty,
                        lines: issuePartsSales.lp.lines,
                        note: '',
                        barClass: 'bg-[#0e7490]',
                        pctClass: 'text-[#0e7490]',
                      },
                      {
                        label: 'Lubricants (FP + LP)',
                        amt: issuePartsSales.lube.amt,
                        qty: issuePartsSales.lube.qty,
                        lines: issuePartsSales.lube.lines,
                        note:
                          issuePartsSales.lube.fpAmt > 0 || issuePartsSales.lube.lpAmt > 0
                            ? `FP ${fmtBdt(issuePartsSales.lube.fpAmt)} · LP ${fmtBdt(issuePartsSales.lube.lpAmt)}`
                            : '',
                        barClass: 'bg-amber-500',
                        pctClass: 'text-amber-700',
                      },
                      ...(issuePartsSales.other.lines > 0
                        ? [
                            {
                              label: 'Other / Unassigned',
                              amt: issuePartsSales.other.amt,
                              qty: issuePartsSales.other.qty,
                              lines: issuePartsSales.other.lines,
                              note: '',
                              barClass: 'bg-slate-400',
                              pctClass: 'text-slate-600',
                            },
                          ]
                        : []),
                    ].map((row) => {
                      const pct =
                        issuePartsSales.totalAmt > 0
                          ? (row.amt / issuePartsSales.totalAmt) * 100
                          : 0;
                      return (
                        <div key={row.label} className="space-y-1">
                          <div className="flex items-baseline justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-900">{row.label}</span>
                            <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                              <span className="font-semibold text-slate-900">
                                {fmtBdt(row.amt)}
                              </span>
                              <span className={`font-bold w-12 text-right ${row.pctClass}`}>
                                {pct.toFixed(1)}%
                              </span>
                            </div>
                          </div>
                          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${row.barClass}`}
                              style={{ width: `${Math.max(row.amt > 0 ? 2 : 0, Math.round(pct))}%` }}
                            />
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                            {row.lines.toLocaleString('en-US')} lines · {formatQty(row.qty)} qty
                            {row.note ? ` · ${row.note}` : ''}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Right: By Issue Type */}
                <div className="border border-slate-100 rounded-lg overflow-hidden">
                  <div className="bg-slate-50 px-3.5 py-2.5 border-b border-slate-100 text-xs font-semibold text-slate-700">
                    By Issue Type (Cost Price)
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-white text-slate-500 border-b border-slate-100">
                        <tr>
                          <th className="text-left font-medium px-3.5 py-2">Issue Type</th>
                          <th className="text-right font-medium px-2.5 py-2 whitespace-nowrap">
                            Job Cards
                          </th>
                          <th className="text-right font-medium px-2.5 py-2">Lines</th>
                          <th className="text-right font-medium px-2.5 py-2">Amount</th>
                          <th className="text-right font-medium px-3.5 py-2 whitespace-nowrap">
                            Share %
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {issuePartsSales.byIssueType.map((row) => {
                          const sharePct =
                            issuePartsSales.totalAmt > 0
                              ? (row.amt / issuePartsSales.totalAmt) * 100
                              : 0;
                          return (
                            <tr key={row.label} className="hover:bg-slate-50">
                              <td className="px-3.5 py-2 min-w-[130px]">
                                <div className="font-medium text-slate-900">{row.label}</div>
                                <div className="mt-1 w-full h-1 bg-slate-100 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-[#1e40af] rounded-full"
                                    style={{
                                      width: `${Math.max(row.amt > 0 ? 2 : 0, Math.round(sharePct))}%`,
                                    }}
                                  />
                                </div>
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono tabular-nums font-medium text-slate-800 whitespace-nowrap">
                                {row.jobCards}
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                                {row.lines}
                              </td>
                              <td className="px-2.5 py-2 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                                {fmtBdt(row.amt)}
                              </td>
                              <td className="px-3.5 py-2 text-right font-mono tabular-nums font-semibold text-[#1e40af] whitespace-nowrap">
                                {sharePct.toFixed(1)}%
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Action Required Priority Queue */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
          <div className="flex items-center gap-2">
            {urgentActionCount > 0 ? (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
            )}
            <h2 className="text-base font-semibold text-slate-900">Action Priorities</h2>
          </div>
          <span className="text-xs text-slate-500">
            {urgentActionCount > 0
              ? `${urgentActionCount} priority ${urgentActionCount === 1 ? 'task' : 'tasks'} need attention right now`
              : 'Everything looks on track across loaded tabs'}
          </span>
        </div>

        {actionQueue.length === 0 ? (
          <div className="p-6 text-sm text-slate-500 text-center">
            No live worksheet data available yet to generate priorities.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {actionQueue.map((item) => {
              const style = PRIORITY_STYLE[item.priority];
              return (
                <div
                  key={item.id}
                  className={`px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 transition-colors ${style.rowClass}`}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                      <span className={`text-xs uppercase tracking-wide ${style.labelClass}`}>
                        {item.statusLabel}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-semibold text-slate-900">{item.title}</span>
                    </div>
                    <p className="text-xs text-slate-600">{item.detail}</p>
                  </div>

                  <div className="flex items-center justify-between md:justify-end gap-4 shrink-0">
                    <div className="text-left md:text-right">
                      <div className="text-sm font-bold font-mono tabular-nums text-slate-900">
                        {item.metric}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500">
                        {item.metricSub}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate(item.target)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1e40af] bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>{item.cta}</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Two-Column Operational Radar: Urgent FP Parts + Goodwill 6-Format Summary */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        {/* Left: Top Urgent FP Parts to Order */}
        <div className="bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Top FP Parts to Order</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {fpInventoryReport
                  ? `${fpInventoryReport.kpis.skusToOrderCount} FP SKUs need replenishment`
                  : 'Connect Current Stock tab to track reorders'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-[#1e40af] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              View all
            </button>
          </div>

          <div className="flex-1 overflow-x-auto">
            {urgentParts.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">
                {fpInventoryReport
                  ? 'No FP parts are currently out of stock or below reorder cover.'
                  : 'Inventory data is not loaded yet.'}
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="text-left font-medium px-4 py-2.5">Part / Code</th>
                    <th className="text-right font-medium px-3 py-2.5">Stock</th>
                    <th className="text-right font-medium px-3 py-2.5">Order</th>
                    <th className="text-right font-medium px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {urgentParts.map((part) => (
                    <tr key={part.normalizedCode} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 min-w-0 max-w-[230px]">
                        <div className="font-medium text-slate-900 truncate">
                          {part.description || part.itemCode}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 truncate">
                          {part.itemCode}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatQty(part.currentQty)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatQty(part.recommendedOrderQty)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-medium whitespace-nowrap ${
                          part.status === 'out_of_stock'
                            ? 'text-red-700'
                            : part.status === 'critical'
                              ? 'text-amber-700'
                              : 'text-[#1e40af]'
                        }`}
                      >
                        {part.status === 'out_of_stock'
                          ? 'Out'
                          : part.status === 'critical'
                            ? 'Critical'
                            : 'Reorder'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Right: Sales GoodWill 6-Format Summary */}
        <div className="bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Sales GoodWill Summary (6 Formats)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {goodwillPeriodShort || 'Latest available Revenue Report month'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('salesgoodwill')}
              className="text-xs font-medium text-[#1e40af] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open bills
            </button>
          </div>

          <div className="flex-1 overflow-x-auto">
            {!goodwillReport ? (
              <div className="p-6 text-xs text-slate-500 text-center">
                No Revenue Report entries found yet.
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="text-left font-medium px-4 py-2.5">Format Group</th>
                    <th className="text-right font-medium px-3 py-2.5">Jobs</th>
                    <th className="text-right font-medium px-3 py-2.5">Bill</th>
                    <th className="text-right font-medium px-4 py-2.5">Claim</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {goodwillReport.groups.map((grp) => {
                    const hasJobs = grp.rows.length > 0;
                    return (
                      <tr key={grp.def.key} className="hover:bg-slate-50">
                        <td
                          className={`px-4 py-2.5 whitespace-nowrap ${
                            hasJobs ? 'font-bold text-slate-900' : 'text-slate-400'
                          }`}
                        >
                          {grp.def.shortLabel}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                            hasJobs ? 'font-bold text-slate-900' : 'text-slate-400'
                          }`}
                        >
                          {grp.rows.length}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                            hasJobs ? 'text-slate-700' : 'text-slate-400'
                          }`}
                        >
                          {fmtBdt(grp.totalBill)}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                            hasJobs ? 'font-semibold text-slate-900' : 'text-slate-400'
                          }`}
                        >
                          {fmtBdt(grp.totalClaim)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-900">
                  <tr>
                    <td className="px-4 py-2.5">Total</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {goodwillReport.totals.jobCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {fmtBdt(goodwillReport.totals.bill)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {fmtBdt(goodwillReport.totals.claim)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            )}
          </div>
        </div>
      </section>

      {/* Bottom Strip: Top Vehicle Models */}
      <section>
        {/* Top Models & Workshop Load */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Top Vehicle Models</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {vehicleReport
                  ? `${vehicleReport.kpis.totalJobCards} job cards across ${vehicleReport.facets.models.length} models`
                  : 'Connect All Open JobCard tab for model load'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('servicing')}
              className="text-xs font-medium text-[#1e40af] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Servicing
            </button>
          </div>

          {topModels.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              Vehicle job card data is not loaded yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5">
              {topModels.map((m) => {
                const pct = Math.max(4, Math.round((m.count / maxModelCount) * 100));
                return (
                  <div key={m.value} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-slate-700 truncate">
                        {m.value || 'Unspecified'}
                      </span>
                      <span className="font-mono tabular-nums text-slate-900 font-semibold shrink-0">
                        {m.count} JCs
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#1e40af] rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
