import { useEffect, useMemo, useState } from 'react';
import { Calendar, Download, FileSpreadsheet, Search, X } from 'lucide-react';
import type {
  AceCategory,
  CanonicalItemName,
  IssueRecord,
  ServiceBucket,
} from '../types';
import {
  CANONICAL_ITEMS,
  escapeCsvCell,
  formatAmount,
  formatDisplayDate,
  formatQty,
  triggerCsvDownload,
  type ParsedIssueReport,
} from '../utils/reportEngine';
import {
  classifyPurchaseType,
  isLubricantGroup,
  isStockTransferRow,
  type ParsedCurrentStock,
} from '../utils/inventoryEngine';

type CategoryFilter = 'ALL' | 'FP' | 'LP' | 'LUBE' | 'OTHER';
type RawIssueRow = ParsedIssueReport['rawRows'][number];

interface IssueRecordsViewProps {
  parsedIssues: ParsedIssueReport | null;
  parsedCurrentStock: ParsedCurrentStock | null;
  matchedIssues?: IssueRecord[];
  itemFilter: CanonicalItemName | 'ALL';
  bucketFilter: ServiceBucket | 'ALL';
  aceFilter: AceCategory | 'ALL';
  onChangeItemFilter: (val: CanonicalItemName | 'ALL') => void;
  onChangeBucketFilter: (val: ServiceBucket | 'ALL') => void;
  onChangeAceFilter: (val: AceCategory | 'ALL') => void;
  onOpenSetup?: () => void;
}

const MONTH_NAMES = [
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

function formatMonthLabel(yyyyMm: string): string {
  const m = yyyyMm.match(/^(\d{4})-(\d{2})$/);
  if (!m) return yyyyMm;
  const idx = Number.parseInt(m[2], 10) - 1;
  return `${MONTH_NAMES[idx] ?? m[2]} ${m[1]}`;
}

function fmtBdt(value: number): string {
  const rounded = Math.round(value);
  return `৳${rounded.toLocaleString('en-US')}`;
}

function isFreeLikeIssueType(issueType: string): boolean {
  const s = issueType.trim().toLowerCase();
  return (
    s.includes('free') ||
    s.includes('warranty') ||
    s.includes('goodwill') ||
    s.includes('pdi') ||
    s.includes('campaign')
  );
}

export function IssueRecordsView({
  parsedIssues,
  parsedCurrentStock,
  matchedIssues,
  itemFilter,
  bucketFilter,
  aceFilter,
  onChangeItemFilter,
  onChangeBucketFilter,
  onChangeAceFilter,
  onOpenSetup,
}: IssueRecordsViewProps) {
  const canonicalById = useMemo(() => {
    const map = new Map<string, CanonicalItemName>();
    if (matchedIssues) {
      for (const m of matchedIssues) {
        if (m.id && m.canonicalName) map.set(m.id, m.canonicalName);
      }
    }
    return map;
  }, [matchedIssues]);
  const [selectedMonth, setSelectedMonth] = useState<string>('LATEST');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('ALL');
  const [issueTypeFilter, setIssueTypeFilter] = useState<string>('ALL');
  const [showTransfersOnly, setShowTransfersOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(100);

  // Build lubricant code lookup from Current Stock + Issue Report groups
  const lubricantCodeSet = useMemo(() => {
    const set = new Set<string>();
    if (parsedCurrentStock) {
      for (const e of parsedCurrentStock.entries) {
        if (e.normalizedCode && isLubricantGroup(e.group || '')) {
          set.add(e.normalizedCode);
        }
      }
    }
    if (parsedIssues) {
      for (const r of parsedIssues.rawRows) {
        if (r.normalizedCode && isLubricantGroup(r.group || '')) {
          set.add(r.normalizedCode);
        }
      }
    }
    return set;
  }, [parsedCurrentStock, parsedIssues]);

  const classifyCategory = (r: RawIssueRow): 'FP' | 'LP' | 'LUBE' | 'OTHER' => {
    const isLub =
      isLubricantGroup(r.group || '') ||
      (r.normalizedCode ? lubricantCodeSet.has(r.normalizedCode) : false);
    if (isLub) return 'LUBE';
    const pt = classifyPurchaseType(r.purchaseType);
    if (pt === 'FP') return 'FP';
    if (pt === 'LP') return 'LP';
    return 'OTHER';
  };

  // Discover all available months (newest first) from Issue Report
  const monthOptions = useMemo(() => {
    const rows = parsedIssues?.rawRows ?? [];
    const counts = new Map<string, number>();
    for (let i = 0; i < rows.length; i++) {
      const iso = rows[i].isoDate;
      if (!iso || iso.length < 7) continue;
      const key = iso.slice(0, 7);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([key, count]) => ({
        key,
        label: formatMonthLabel(key),
        count,
      }));
  }, [parsedIssues]);

  const latestMonthKey = monthOptions[0]?.key ?? 'ALL';
  const effectiveMonthKey =
    selectedMonth === 'LATEST'
      ? latestMonthKey
      : selectedMonth === 'ALL'
        ? 'ALL'
        : monthOptions.some((m) => m.key === selectedMonth)
          ? selectedMonth
          : latestMonthKey;

  const activeMonthLabel =
    effectiveMonthKey === 'ALL' ? 'All Loaded Months' : formatMonthLabel(effectiveMonthKey);

  // Reset pagination whenever filters change
  useEffect(() => {
    setVisibleLimit(100);
  }, [
    effectiveMonthKey,
    categoryFilter,
    issueTypeFilter,
    showTransfersOnly,
    itemFilter,
    bucketFilter,
    aceFilter,
    searchQuery,
  ]);

  // All rows for the selected month (default: ALL data in that month, split into sales vs transfers)
  const monthData = useMemo(() => {
    const rows = parsedIssues?.rawRows ?? [];
    const salesRows: RawIssueRow[] = [];
    const transferRows: RawIssueRow[] = [];

    let totalAmt = 0;
    let totalQty = 0;
    const allJcSet = new Set<string>();
    const freeJcSet = new Set<string>();
    const chgJcSet = new Set<string>();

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
      if (effectiveMonthKey !== 'ALL') {
        if (!r.isoDate || r.isoDate.slice(0, 7) !== effectiveMonthKey) continue;
      }

      if (isStockTransferRow(r)) {
        transferRows.push(r);
        continue;
      }

      salesRows.push(r);
      const amt = typeof r.amount === 'number' && Number.isFinite(r.amount) ? r.amount : 0;
      const qty = typeof r.rawQty === 'number' && Number.isFinite(r.rawQty) ? r.rawQty : 0;

      totalAmt += amt;
      totalQty += qty;

      if (r.normalizedJobCard) {
        allJcSet.add(r.normalizedJobCard);
        if (r.serviceBucket === 'free' || isFreeLikeIssueType(r.issueType)) {
          freeJcSet.add(r.normalizedJobCard);
        } else {
          chgJcSet.add(r.normalizedJobCard);
        }
      }

      const cat = classifyCategory(r);
      const pt = classifyPurchaseType(r.purchaseType);
      if (cat === 'LUBE') {
        lube.amt += amt;
        lube.qty += qty;
        lube.lines += 1;
        if (pt === 'FP') lube.fpAmt += amt;
        else if (pt === 'LP') lube.lpAmt += amt;
        else lube.otherAmt += amt;
      } else if (cat === 'FP') {
        fp.amt += amt;
        fp.qty += qty;
        fp.lines += 1;
      } else if (cat === 'LP') {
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

    // Sort newest first
    const byDateDesc = (a: RawIssueRow, b: RawIssueRow) => {
      if (a.isoDate && b.isoDate && a.isoDate !== b.isoDate) {
        return b.isoDate.localeCompare(a.isoDate);
      }
      if (a.isoDate && !b.isoDate) return -1;
      if (!a.isoDate && b.isoDate) return 1;
      return b.jobCardNo.localeCompare(a.jobCardNo);
    };
    salesRows.sort(byDateDesc);
    transferRows.sort(byDateDesc);

    return {
      salesRows,
      transferRows,
      totalAmt,
      totalQty,
      uniqueJcs: allJcSet.size,
      freeJcs: freeJcSet.size,
      chgJcs: chgJcSet.size,
      fp,
      lp,
      lube,
      other,
      byIssueType: Array.from(issueTypeMap.values())
        .map(({ jobCardSet, ...rest }) => ({ ...rest, jobCards: jobCardSet.size }))
        .sort((a, b) => b.amt - a.amt || b.lines - a.lines),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsedIssues, effectiveMonthKey, lubricantCodeSet]);

  // Filtered detailed records shown in the table below
  const filteredRecords = useMemo(() => {
    const base = showTransfersOnly ? monthData.transferRows : monthData.salesRows;
    const q = searchQuery.trim().toLowerCase();

    return base.filter((r) => {
      if (!showTransfersOnly && categoryFilter !== 'ALL') {
        if (classifyCategory(r) !== categoryFilter) return false;
      }
      if (!showTransfersOnly && issueTypeFilter !== 'ALL') {
        const itLabel = (r.issueType || '').trim() || 'Unspecified';
        if (itLabel.toLowerCase() !== issueTypeFilter.toLowerCase()) return false;
      }
      if (itemFilter !== 'ALL' && canonicalById.get(r.id) !== itemFilter) return false;
      if (bucketFilter !== 'ALL' && r.serviceBucket !== bucketFilter) return false;
      if (aceFilter !== 'ALL' && r.aceCategory !== aceFilter) return false;
      if (q) {
        const hay = `${r.jobCardNo} ${r.itemCode} ${r.description} ${r.model} ${r.issueType} ${r.purchaseType} ${r.group} ${canonicalById.get(r.id) ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    monthData,
    showTransfersOnly,
    categoryFilter,
    issueTypeFilter,
    itemFilter,
    bucketFilter,
    aceFilter,
    searchQuery,
    lubricantCodeSet,
    canonicalById,
  ]);

  const filteredSummary = useMemo(() => {
    let totalQty = 0;
    let totalAmt = 0;
    const jcs = new Set<string>();
    for (let i = 0; i < filteredRecords.length; i++) {
      const r = filteredRecords[i];
      totalQty += typeof r.rawQty === 'number' && Number.isFinite(r.rawQty) ? r.rawQty : 0;
      totalAmt += typeof r.amount === 'number' && Number.isFinite(r.amount) ? r.amount : 0;
      if (r.normalizedJobCard) jcs.add(r.normalizedJobCard);
    }
    return { totalQty, totalAmt, uniqueJcCount: jcs.size };
  }, [filteredRecords]);

  const hasActiveFilters =
    categoryFilter !== 'ALL' ||
    issueTypeFilter !== 'ALL' ||
    showTransfersOnly ||
    itemFilter !== 'ALL' ||
    bucketFilter !== 'ALL' ||
    aceFilter !== 'ALL' ||
    searchQuery.trim() !== '';

  const clearFilters = () => {
    setCategoryFilter('ALL');
    setIssueTypeFilter('ALL');
    setShowTransfersOnly(false);
    onChangeItemFilter('ALL');
    onChangeBucketFilter('ALL');
    onChangeAceFilter('ALL');
    setSearchQuery('');
  };

  const toggleCategory = (next: CategoryFilter) => {
    setShowTransfersOnly(false);
    setCategoryFilter((prev) => (prev === next && next !== 'ALL' ? 'ALL' : next));
  };

  const toggleIssueType = (label: string) => {
    setShowTransfersOnly(false);
    setIssueTypeFilter((prev) =>
      prev.toLowerCase() === label.toLowerCase() ? 'ALL' : label
    );
  };

  const handleExportCsv = () => {
    const header = [
      'Issue Date',
      'Job Card No',
      'Item Code',
      'Description',
      'Category',
      'Purchase Type',
      'Group',
      'Issue Type',
      'Model',
      'Qty',
      'Cost Price',
    ];
    const rows = filteredRecords.map((r) => {
      const cat = isStockTransferRow(r) ? 'Stock Transfer' : classifyCategory(r);
      const catLabel =
        cat === 'FP'
          ? 'FP Items (Parts)'
          : cat === 'LP'
            ? 'LP Items (Parts)'
            : cat === 'LUBE'
              ? 'Lubricants'
              : cat;
      return [
        r.isoDate ? formatDisplayDate(r.isoDate) : r.rawIssueDate,
        r.jobCardNo,
        r.itemCode,
        r.description,
        catLabel,
        r.purchaseType,
        r.group,
        r.issueType,
        r.model,
        r.rawQty,
        r.amount,
      ];
    });
    const csv = [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
    const tag = effectiveMonthKey === 'ALL' ? 'all-months' : effectiveMonthKey;
    triggerCsvDownload(`issue-report-${tag}.csv`, csv);
  };

  if (!parsedIssues || parsedIssues.rawRows.length === 0) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <div className="mx-auto w-12 h-12 rounded-xl bg-blue-50 text-[#1e40af] flex items-center justify-center mb-3">
          <FileSpreadsheet className="w-6 h-6" aria-hidden="true" />
        </div>
        <h2 className="text-base font-semibold text-slate-900">No Issue Report Data Loaded</h2>
        <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
          Connect your Google Sheet or verify the <strong className="font-mono">Issue Report</strong>{' '}
          tab in Sheet Setup.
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

  const shownRows = filteredRecords.slice(0, visibleLimit);

  const categoryRows = [
    {
      id: 'FP' as const,
      label: 'FP Items (Parts)',
      amt: monthData.fp.amt,
      qty: monthData.fp.qty,
      lines: monthData.fp.lines,
      note: '',
      barClass: 'bg-[#1e40af]',
      pctClass: 'text-[#1e40af]',
      ringClass: 'ring-[#1e40af] bg-blue-50/70',
    },
    {
      id: 'LP' as const,
      label: 'LP Items (Parts)',
      amt: monthData.lp.amt,
      qty: monthData.lp.qty,
      lines: monthData.lp.lines,
      note: '',
      barClass: 'bg-[#0e7490]',
      pctClass: 'text-[#0e7490]',
      ringClass: 'ring-[#0e7490] bg-teal-50/70',
    },
    {
      id: 'LUBE' as const,
      label: 'Lubricants (FP + LP)',
      amt: monthData.lube.amt,
      qty: monthData.lube.qty,
      lines: monthData.lube.lines,
      note:
        monthData.lube.fpAmt > 0 || monthData.lube.lpAmt > 0
          ? `FP ${fmtBdt(monthData.lube.fpAmt)} · LP ${fmtBdt(monthData.lube.lpAmt)}`
          : '',
      barClass: 'bg-amber-500',
      pctClass: 'text-amber-700',
      ringClass: 'ring-amber-500 bg-amber-50/80',
    },
    ...(monthData.other.lines > 0
      ? [
          {
            id: 'OTHER' as const,
            label: 'Other / Unassigned',
            amt: monthData.other.amt,
            qty: monthData.other.qty,
            lines: monthData.other.lines,
            note: '',
            barClass: 'bg-slate-400',
            pctClass: 'text-slate-600',
            ringClass: 'ring-slate-400 bg-slate-50',
          },
        ]
      : []),
  ];

  const getCategoryBadge = (r: RawIssueRow) => {
    if (isStockTransferRow(r)) {
      return { label: 'Transfer', cls: 'text-slate-600 bg-slate-100' };
    }
    const cat = classifyCategory(r);
    if (cat === 'LUBE') return { label: 'Lubricant', cls: 'text-amber-800 bg-amber-50' };
    if (cat === 'FP') return { label: 'FP Parts', cls: 'text-[#1e40af] bg-blue-50' };
    if (cat === 'LP') return { label: 'LP Parts', cls: 'text-[#0e7490] bg-teal-50' };
    return { label: 'Other', cls: 'text-slate-600 bg-slate-100' };
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Month Control Header — no Scrap Count lots */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#1e40af]" aria-hidden="true" />
            <h1 className="text-base sm:text-lg font-bold text-slate-900">Issue Report</h1>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {activeMonthLabel} · All issued parts &amp; lubricants (Cost price
            {monthData.transferRows.length > 0
              ? ` · ${monthData.transferRows.length} stock transfers separated`
              : ''}
            ) — click any card or row below to filter details
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600">
            <span>Month</span>
            <select
              value={effectiveMonthKey}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="h-9 px-3 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af] cursor-pointer"
            >
              {monthOptions.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label} ({m.count} rows)
                </option>
              ))}
              <option value="ALL">
                All Months ({parsedIssues.rawRows.length.toLocaleString('en-US')} rows)
              </option>
            </select>
          </label>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredRecords.length === 0}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export CSV
          </button>
        </div>
      </section>

      {/* Interactive Issue Report Dashboard (Click any KPI or Breakdown row to filter details below) */}
      <section className="space-y-4">
        {/* 5 Clickable KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => toggleCategory('ALL')}
            className={`text-left bg-white border rounded-xl p-4 transition-all cursor-pointer ${
              !showTransfersOnly && categoryFilter === 'ALL' && issueTypeFilter === 'ALL'
                ? 'border-[#1e40af] ring-1 ring-[#1e40af]/25'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="text-xs text-slate-500 font-medium">All Issued (Cost Price)</div>
            <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {fmtBdt(monthData.totalAmt)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
              {monthData.salesRows.length.toLocaleString('en-US')} lines ·{' '}
              {formatQty(monthData.totalQty)} qty
            </div>
          </button>

          <button
            type="button"
            onClick={() => toggleCategory('FP')}
            className={`text-left border rounded-xl p-4 transition-all cursor-pointer ${
              !showTransfersOnly && categoryFilter === 'FP'
                ? 'bg-blue-50/70 border-[#1e40af] ring-1 ring-[#1e40af]'
                : 'bg-white border-slate-200 hover:border-blue-300'
            }`}
          >
            <div className="text-xs text-blue-800 font-medium">FP Items (Parts)</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#1e40af] mt-1">
              {fmtBdt(monthData.fp.amt)}
            </div>
            <div className="text-[11px] text-blue-700 mt-0.5 font-mono tabular-nums">
              {monthData.totalAmt > 0
                ? `${((monthData.fp.amt / monthData.totalAmt) * 100).toFixed(1)}%`
                : '0.0%'}{' '}
              · {monthData.fp.lines} lines
            </div>
          </button>

          <button
            type="button"
            onClick={() => toggleCategory('LP')}
            className={`text-left border rounded-xl p-4 transition-all cursor-pointer ${
              !showTransfersOnly && categoryFilter === 'LP'
                ? 'bg-teal-50/70 border-[#0e7490] ring-1 ring-[#0e7490]'
                : 'bg-white border-slate-200 hover:border-teal-300'
            }`}
          >
            <div className="text-xs text-teal-800 font-medium">LP Items (Parts)</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#0e7490] mt-1">
              {fmtBdt(monthData.lp.amt)}
            </div>
            <div className="text-[11px] text-teal-700 mt-0.5 font-mono tabular-nums">
              {monthData.totalAmt > 0
                ? `${((monthData.lp.amt / monthData.totalAmt) * 100).toFixed(1)}%`
                : '0.0%'}{' '}
              · {monthData.lp.lines} lines
            </div>
          </button>

          <button
            type="button"
            onClick={() => toggleCategory('LUBE')}
            className={`text-left border rounded-xl p-4 transition-all cursor-pointer ${
              !showTransfersOnly && categoryFilter === 'LUBE'
                ? 'bg-amber-50/80 border-amber-500 ring-1 ring-amber-500'
                : 'bg-white border-slate-200 hover:border-amber-300'
            }`}
          >
            <div className="text-xs text-amber-900 font-medium">Lubricants (FP + LP)</div>
            <div className="text-xl font-bold font-mono tabular-nums text-amber-800 mt-1">
              {fmtBdt(monthData.lube.amt)}
            </div>
            <div className="text-[11px] text-amber-800 mt-0.5 font-mono tabular-nums">
              {monthData.totalAmt > 0
                ? `${((monthData.lube.amt / monthData.totalAmt) * 100).toFixed(1)}%`
                : '0.0%'}{' '}
              · {monthData.lube.lines} lines
            </div>
          </button>

          <div className="col-span-2 lg:col-span-1 bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between">
            <div>
              <div className="text-xs text-slate-500 font-medium">Unique Job Cards</div>
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {monthData.uniqueJcs.toLocaleString('en-US')}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                Free {monthData.freeJcs} · Chg {monthData.chgJcs}
              </div>
            </div>
            {monthData.transferRows.length > 0 && (
              <button
                type="button"
                onClick={() => setShowTransfersOnly((prev) => !prev)}
                className={`mt-2 self-start px-2 py-0.5 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                  showTransfersOnly
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {showTransfersOnly
                  ? `Showing ${monthData.transferRows.length} transfers`
                  : `View ${monthData.transferRows.length} transfers`}
              </button>
            )}
          </div>
        </div>

        {/* Two Clickable Breakdown Panels */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Left: Clickable By Type (FP Parts / LP Parts / Lubricants) */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                By Type (Cost Price)
              </h2>
              <span className="text-[11px] text-slate-500">Click a row to filter below</span>
            </div>

            <div className="space-y-2.5">
              {categoryRows.map((row) => {
                const pct = monthData.totalAmt > 0 ? (row.amt / monthData.totalAmt) * 100 : 0;
                const isActive = !showTransfersOnly && categoryFilter === row.id;
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => toggleCategory(row.id)}
                    className={`w-full text-left rounded-lg p-2.5 transition-all cursor-pointer ${
                      isActive ? `ring-1 ${row.ringClass}` : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900">{row.label}</span>
                      <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                        <span className="font-semibold text-slate-900">{fmtBdt(row.amt)}</span>
                        <span className={`font-bold w-12 text-right ${row.pctClass}`}>
                          {pct.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                    <div className="mt-1.5 w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${row.barClass}`}
                        style={{ width: `${Math.max(row.amt > 0 ? 2 : 0, Math.round(pct))}%` }}
                      />
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                      {row.lines.toLocaleString('en-US')} lines · {formatQty(row.qty)} qty
                      {row.note ? ` · ${row.note}` : ''}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Clickable By Issue Type */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="px-4 sm:px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                By Issue Type (Cost Price)
              </h2>
              <span className="text-[11px] text-slate-500">Click to filter details</span>
            </div>
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-100">
                  <tr>
                    <th className="text-left font-medium px-4 py-2">Issue Type</th>
                    <th className="text-right font-medium px-2.5 py-2 whitespace-nowrap">
                      Job Cards
                    </th>
                    <th className="text-right font-medium px-2.5 py-2">Lines</th>
                    <th className="text-right font-medium px-2.5 py-2">Amount</th>
                    <th className="text-right font-medium px-4 py-2 whitespace-nowrap">Share %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthData.byIssueType.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                        No sales rows in {activeMonthLabel}.
                      </td>
                    </tr>
                  ) : (
                    monthData.byIssueType.map((row) => {
                      const sharePct =
                        monthData.totalAmt > 0 ? (row.amt / monthData.totalAmt) * 100 : 0;
                      const isActive =
                        !showTransfersOnly &&
                        issueTypeFilter.toLowerCase() === row.label.toLowerCase();
                      return (
                        <tr
                          key={row.label}
                          onClick={() => toggleIssueType(row.label)}
                          className={`cursor-pointer transition-colors ${
                            isActive ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="px-4 py-2 min-w-[140px]">
                            <div
                              className={`font-medium ${isActive ? 'text-[#1e40af] font-semibold' : 'text-slate-900'}`}
                            >
                              {row.label}
                            </div>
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
                          <td className="px-4 py-2 text-right font-mono tabular-nums font-semibold text-[#1e40af] whitespace-nowrap">
                            {sharePct.toFixed(1)}%
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* Detailed Records Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                {showTransfersOnly ? 'Stock Transfer Records' : 'Detailed Issue Records'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                {filteredRecords.length.toLocaleString('en-US')} lines ·{' '}
                {filteredSummary.uniqueJcCount.toLocaleString('en-US')} job cards · Qty{' '}
                {formatQty(filteredSummary.totalQty)} · Total {fmtBdt(filteredSummary.totalAmt)}
              </p>
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 self-start sm:self-auto px-2.5 py-1 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-md cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                Clear filters
              </button>
            )}
          </div>

          {/* Search & secondary filters */}
          <div className="flex flex-col lg:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Job Card, Item Code, Description, Model, or Issue Type..."
                className="w-full h-10 pl-9 pr-9 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={itemFilter}
                onChange={(e) => onChangeItemFilter(e.target.value as CanonicalItemName | 'ALL')}
                className="h-10 px-3 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
              >
                <option value="ALL">All Items</option>
                {CANONICAL_ITEMS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>

              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'free', label: 'Free/War' },
                    { id: 'chargeable', label: 'Chg' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeBucketFilter(opt.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      bucketFilter === opt.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'ACE', label: 'ACE' },
                    { id: 'Non ACE', label: 'Non ACE' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeAceFilter(opt.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      aceFilter === opt.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Active dashboard filter chips */}
          {(categoryFilter !== 'ALL' || issueTypeFilter !== 'ALL' || showTransfersOnly) && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500">Active filter:</span>
              {showTransfersOnly && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 text-white font-medium">
                  Stock Transfers
                  <button
                    type="button"
                    onClick={() => setShowTransfersOnly(false)}
                    className="cursor-pointer"
                    aria-label="Remove transfer filter"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {categoryFilter !== 'ALL' && !showTransfersOnly && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 text-[#1e40af] border border-blue-200 font-medium">
                  {categoryFilter === 'FP'
                    ? 'FP Items (Parts)'
                    : categoryFilter === 'LP'
                      ? 'LP Items (Parts)'
                      : categoryFilter === 'LUBE'
                        ? 'Lubricants (FP + LP)'
                        : 'Other'}
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('ALL')}
                    className="cursor-pointer"
                    aria-label="Remove category filter"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {issueTypeFilter !== 'ALL' && !showTransfersOnly && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 font-medium">
                  {issueTypeFilter}
                  <button
                    type="button"
                    onClick={() => setIssueTypeFilter('ALL')}
                    className="cursor-pointer"
                    aria-label="Remove issue type filter"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-3.5 font-semibold whitespace-nowrap">Issue Date</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Job Card</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Item Code</th>
                <th className="py-2.5 px-3 font-semibold">Description</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Category</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Issue Type</th>
                <th className="py-2.5 px-3 font-semibold">Model</th>
                <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Qty</th>
                <th className="py-2.5 px-3.5 font-semibold text-right whitespace-nowrap">
                  Cost Price
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shownRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    No issue records match the current filters.
                  </td>
                </tr>
              ) : (
                shownRows.map((r) => {
                  const badge = getCategoryBadge(r);
                  return (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3.5 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {r.isoDate ? formatDisplayDate(r.isoDate) : r.rawIssueDate || '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {r.jobCardNo || '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                        {r.itemCode || '—'}
                      </td>
                      <td className="py-2.5 px-3 max-w-[280px]">
                        <div className="text-slate-900 font-medium truncate" title={r.description}>
                          {r.description || canonicalById.get(r.id) || '—'}
                        </div>
                        {r.group && (
                          <div className="text-[11px] text-slate-500 truncate">{r.group}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                        {r.issueType || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 max-w-[160px] truncate" title={r.model}>
                        {r.model || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatQty(r.rawQty)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {r.amount > 0 ? formatAmount(r.amount) : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Card List */}
        <div className="md:hidden divide-y divide-slate-100">
          {shownRows.length === 0 ? (
            <div className="py-8 px-4 text-center text-sm text-slate-500">
              No issue records match the current filters.
            </div>
          ) : (
            shownRows.map((r) => {
              const badge = getCategoryBadge(r);
              return (
                <article key={r.id} className="p-4 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-mono font-bold text-slate-900">
                          JC #{r.jobCardNo || '—'}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 text-[10.5px] font-medium rounded ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                        {r.isoDate ? formatDisplayDate(r.isoDate) : r.rawIssueDate || '—'} ·{' '}
                        {r.itemCode || '—'}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-bold font-mono tabular-nums text-slate-900">
                        {r.amount > 0 ? formatAmount(r.amount) : '—'}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        Qty {formatQty(r.rawQty)}
                      </div>
                    </div>
                  </div>
                  <div className="text-xs font-medium text-slate-800 leading-snug">
                    {r.description || canonicalById.get(r.id) || '—'}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                    <span>{r.issueType || '—'}</span>
                    {r.model && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{r.model}</span>
                      </>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Show More Pagination */}
        {filteredRecords.length > visibleLimit && (
          <div className="px-4 py-3 border-t border-slate-100 text-center">
            <button
              type="button"
              onClick={() => setVisibleLimit((prev) => prev + 100)}
              className="px-4 py-2 text-xs font-semibold text-[#1e40af] bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
            >
              Show More ({(filteredRecords.length - visibleLimit).toLocaleString('en-US')} remaining)
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
