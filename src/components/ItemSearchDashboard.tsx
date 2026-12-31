import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowUpRight,
  Boxes,
  Calendar,
  Check,
  ChevronRight,
  Copy,
  Layers,
  MapPin,
  Package,
  Search,
  SlidersHorizontal,
  Truck,
  X,
} from 'lucide-react';
import type { CurrentStockEntry } from '../types';
import type { ParsedCurrentStock } from '../utils/inventoryEngine';
import {
  compactJobCardKey,
  formatDisplayDate,
  formatQty,
  normalizeCode,
  type ParsedIssueReport,
  type ParsedOpenJobCards,
} from '../utils/reportEngine';
import { useDrawerBackAndSwipe } from '../hooks/useMobileGestures';

interface ItemSearchDashboardProps {
  parsedCurrentStock: ParsedCurrentStock | null;
  parsedIssues: ParsedIssueReport | null;
  parsedOpenJobCards: ParsedOpenJobCards | null;
  parsedTongiStock: ParsedCurrentStock | null;
  parsedTongiIssues: ParsedIssueReport | null;
  parsedTongiOpenJobCards: ParsedOpenJobCards | null;
  currentStockTabName?: string;
  tongiStockTabName?: string;
  issueReportTabName?: string;
  openJobCardTabName?: string;
  tongiIssueReportTabName?: string;
  tongiOpenJobCardTabName?: string;
  isLoading: boolean;
  onOpenSetup: () => void;
}

type StockSourceKey = 'current' | 'tongi';
type QtyFilter = 'ALL' | 'IN_STOCK' | 'OUT_OF_STOCK';

interface MatchResult {
  entry: CurrentStockEntry;
  score: number;
  matchHint: string;
  usageCount: number;
  distinctModels: number;
}

interface ItemUsageEvent {
  id: string;
  isoDate: string | null;
  rawDate: string;
  jobCardNo: string;
  model: string;
  vehRegNo: string;
  customerName: string;
  serviceType: string;
  issueType: string;
  qty: number;
}

interface ModelUsageSummary {
  model: string;
  jobCount: number;
  totalQty: number;
  lastIsoDate: string | null;
  lastRawDate: string;
}

const MODEL_BAR_COLORS = [
  'bg-blue-600',
  'bg-teal-600',
  'bg-indigo-600',
  'bg-amber-500',
  'bg-emerald-600',
  'bg-rose-500',
  'bg-cyan-600',
  'bg-violet-600',
];

function fmtBdt(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  const rounded = Math.round(value * 100) / 100;
  return `৳${rounded.toLocaleString('en-US', {
    minimumFractionDigits: rounded % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function getStockColor(qty: number): string {
  if (qty <= 0) return 'text-rose-600';
  if (qty <= 2) return 'text-amber-600';
  return 'text-emerald-700';
}

function getFlColor(fl: string): string {
  const s = fl.trim().toUpperCase();
  if (s === 'F' || s === 'FP' || s.startsWith('FAST') || s.startsWith('FOREIGN')) {
    return 'text-blue-700';
  }
  if (s === 'L' || s === 'LP' || s.startsWith('LOCAL')) {
    return 'text-teal-700';
  }
  return 'text-slate-600';
}

/**
 * Splits a search query into clean fragments supporting spaces and wildcards (*).
 * Example: "2527*0145" or "2527 0145" -> ["2527", "0145"]
 */
function tokenizeQuery(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/[\s*]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * Highlights every matching substring token cleanly inside Item Code or Description.
 */
function highlightFragments(text: string, tokens: string[]): ReactNode {
  if (!text || tokens.length === 0) return text;
  const escaped = tokens
    .filter((t) => t.length >= 1)
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (escaped.length === 0) return text;
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);
  const lowerSet = new Set(tokens.map((t) => t.toLowerCase()));
  return parts.map((part, idx) =>
    lowerSet.has(part.toLowerCase()) ? (
      <mark
        key={`${idx}-${part}`}
        className="bg-amber-200 text-slate-950 rounded-[3px] px-0.5 font-semibold"
      >
        {part}
      </mark>
    ) : (
      <span key={`${idx}-${part}`}>{part}</span>
    )
  );
}

function getDisplayFl(raw: string): string {
  const s = raw.trim();
  return s || 'Unspecified';
}

function isTransferLike(issueType: string, purchaseType: string): boolean {
  const it = issueType.toLowerCase();
  const pt = purchaseType.toLowerCase();
  return it.includes('stock transfer') || pt.includes('stock transfer');
}

export function ItemSearchDashboard({
  parsedCurrentStock,
  parsedIssues,
  parsedOpenJobCards,
  parsedTongiStock,
  parsedTongiIssues,
  parsedTongiOpenJobCards,
  currentStockTabName = 'Current Stock',
  tongiStockTabName = 'Tongi_Stock',
  issueReportTabName = 'Issue Report',
  openJobCardTabName = 'All Open JobCard',
  tongiIssueReportTabName = 'Issue Report (Tongi)',
  tongiOpenJobCardTabName = 'All Open JobCard (Tongi)',
  isLoading,
  onOpenSetup,
}: ItemSearchDashboardProps) {
  const [stockSource, setStockSource] = useState<StockSourceKey>('current');
  const [codeQuery, setCodeQuery] = useState('');
  const [descQuery, setDescQuery] = useState('');
  const [flFilter, setFlFilter] = useState<string>('ALL');
  const [qtyFilter, setQtyFilter] = useState<QtyFilter>('ALL');
  const [locationFilter, setLocationFilter] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const [showExtraFilters, setShowExtraFilters] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(60);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [selectedItem, setSelectedItem] = useState<CurrentStockEntry | null>(null);
  const [drawerModelFilter, setDrawerModelFilter] = useState<string>('ALL');

  const activeStock = stockSource === 'tongi' ? parsedTongiStock : parsedCurrentStock;
  const activeIssues = stockSource === 'tongi' ? parsedTongiIssues : parsedIssues;
  const activeOpenJobCards =
    stockSource === 'tongi' ? parsedTongiOpenJobCards : parsedOpenJobCards;
  const activeStockLabel = stockSource === 'tongi' ? tongiStockTabName : currentStockTabName;
  const activeIssueLabel = stockSource === 'tongi' ? tongiIssueReportTabName : issueReportTabName;
  const activeJobCardLabel =
    stockSource === 'tongi' ? tongiOpenJobCardTabName : openJobCardTabName;

  const handleSwitchStockSource = (next: StockSourceKey) => {
    if (next === stockSource) return;
    setStockSource(next);
    setFlFilter('ALL');
    setSelectedItem(null);
    setDrawerModelFilter('ALL');
    setVisibleLimit(60);
  };
  const { panelRef: drawerPanelRef, swipeHandlers: drawerSwipeHandlers } = useDrawerBackAndSwipe(
    Boolean(selectedItem),
    () => setSelectedItem(null),
    'item-search-drawer'
  );

  // Close drawer on Escape
  useEffect(() => {
    if (!selectedItem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedItem(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedItem]);

  // Reset pagination when filters or source tab change
  useEffect(() => {
    setVisibleLimit(60);
  }, [stockSource, codeQuery, descQuery, flFilter, qtyFilter, locationFilter, modelFilter]);

  // Reset drawer model filter whenever switching items
  useEffect(() => {
    setDrawerModelFilter('ALL');
  }, [selectedItem?.normalizedCode, stockSource]);

  // Build fast index of Active Issue Report -> Active Open JobCard -> Model usage per normalized item code
  const usageIndex = useMemo(() => {
    const byCode = new Map<string, ItemUsageEvent[]>();
    if (!activeIssues) return byCode;

    for (let i = 0; i < activeIssues.rawRows.length; i++) {
      const row = activeIssues.rawRows[i];
      if (!row.normalizedCode) continue;
      if (isTransferLike(row.issueType, row.purchaseType)) continue;

      const compactKey = compactJobCardKey(row.jobCardNo);
      const jcLookup =
        activeOpenJobCards?.byJobCard.get(row.normalizedJobCard) ??
        (compactKey ? activeOpenJobCards?.byCompactJobCard.get(compactKey) : undefined);

      const resolvedModel = (jcLookup?.model || row.model || '').trim() || 'Unknown Model';

      const event: ItemUsageEvent = {
        id: row.id || `${row.normalizedCode}-${i}`,
        isoDate: row.isoDate ?? jcLookup?.isoDate ?? null,
        rawDate: row.rawIssueDate || jcLookup?.jobDate || '',
        jobCardNo: row.jobCardNo || jcLookup?.jobCardNo || '—',
        model: resolvedModel,
        vehRegNo: jcLookup?.vehRegNo ?? '',
        customerName: jcLookup?.customerName ?? '',
        serviceType: jcLookup?.serviceType ?? '',
        issueType: row.issueType || '',
        qty: row.rawQty,
      };

      const list = byCode.get(row.normalizedCode);
      if (list) list.push(event);
      else byCode.set(row.normalizedCode, [event]);
    }

    // Sort each item's usage newest first
    for (const list of byCode.values()) {
      list.sort((a, b) => {
        if (a.isoDate && b.isoDate && a.isoDate !== b.isoDate) {
          return b.isoDate.localeCompare(a.isoDate);
        }
        if (a.isoDate && !b.isoDate) return -1;
        if (!a.isoDate && b.isoDate) return 1;
        return b.jobCardNo.localeCompare(a.jobCardNo);
      });
    }

    return byCode;
  }, [activeIssues, activeOpenJobCards]);

  // Fast summary count (usage count & distinct model count) for list rows
  const usageStatsMap = useMemo(() => {
    const map = new Map<string, { usageCount: number; distinctModels: number }>();
    for (const [code, events] of usageIndex.entries()) {
      const models = new Set<string>();
      for (const ev of events) {
        if (ev.model && ev.model !== 'Unknown Model') models.add(ev.model.toUpperCase());
      }
      map.set(code, {
        usageCount: events.length,
        distinctModels: models.size || (events.length > 0 ? 1 : 0),
      });
    }
    return map;
  }, [usageIndex]);

  // Dynamically discover all F/L values in the active stock tab
  const flOptions = useMemo(() => {
    const counts = new Map<string, number>();
    const entries = activeStock?.entries ?? [];
    for (const e of entries) {
      const key = e.fastLocal.trim().toUpperCase() || '__EMPTY__';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([key, count]) => ({
        key,
        label: key === '__EMPTY__' ? 'Blank' : key,
        count,
      }))
      .sort((a, b) => {
        if (a.key === '__EMPTY__') return 1;
        if (b.key === '__EMPTY__') return -1;
        return b.count - a.count || a.label.localeCompare(b.label);
      });
  }, [activeStock]);

  const codeTokens = useMemo(() => tokenizeQuery(codeQuery), [codeQuery]);
  const descTokens = useMemo(() => tokenizeQuery(descQuery), [descQuery]);
  const locTokens = useMemo(() => tokenizeQuery(locationFilter), [locationFilter]);
  const modelTokens = useMemo(() => tokenizeQuery(modelFilter), [modelFilter]);
  const hasTextSearch = codeTokens.length > 0 || descTokens.length > 0;

  // Dedicated independent filtering & scoring for Item Code (start/middle/end + multi-fragment) and Description
  const results = useMemo<MatchResult[]>(() => {
    const entries = activeStock?.entries ?? [];
    if (entries.length === 0) return [];

    const locQ = locationFilter.trim().toLowerCase();
    const modelQ = modelFilter.trim().toLowerCase();
    const compactCodeQuery = codeQuery.trim().toLowerCase().replace(/[\s*]+/g, '');
    const cleanDescQuery = descQuery.trim().toLowerCase();

    const out: MatchResult[] = [];

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];

      // F/L filter (default: ALL)
      if (flFilter !== 'ALL') {
        const entryFl = entry.fastLocal.trim().toUpperCase() || '__EMPTY__';
        if (entryFl !== flFilter) continue;
      }

      // Qty filter (default: ALL — zero stock included)
      if (qtyFilter === 'IN_STOCK' && entry.qty <= 0) continue;
      if (qtyFilter === 'OUT_OF_STOCK' && entry.qty > 0) continue;

      // Secondary Location filter
      if (locQ && !entry.location.toLowerCase().includes(locQ)) continue;

      // Secondary Model filter
      if (modelQ && !entry.model.toLowerCase().includes(modelQ)) continue;

      let score = 0;
      const hints: string[] = [];

      // Dedicated Item Code matching (supports start / middle / end & multi-fragment + Alt Code)
      if (codeTokens.length > 0) {
        const codeLower = entry.itemCode.toLowerCase();
        const codeNorm = entry.normalizedCode.toLowerCase();
        const altLower = entry.alternatorItemCode.toLowerCase();
        const combinedCode = `${codeLower} ${codeNorm} ${altLower}`;

        let allCodeMatched = true;
        for (const tok of codeTokens) {
          if (!combinedCode.includes(tok)) {
            allCodeMatched = false;
            break;
          }
        }
        if (!allCodeMatched) continue;

        if (compactCodeQuery && codeNorm === compactCodeQuery) {
          score += 1000;
          hints.push('Exact code');
        } else if (compactCodeQuery && codeNorm.startsWith(compactCodeQuery)) {
          score += 700;
          hints.push('Code starts with');
        } else if (compactCodeQuery && codeNorm.endsWith(compactCodeQuery)) {
          score += 620;
          hints.push('Code ends with');
        } else if (codeTokens.every((tok) => codeNorm.includes(tok) || codeLower.includes(tok))) {
          score += 520;
          hints.push(codeTokens.length > 1 ? 'Code multi-match' : 'Code contains');
        } else {
          score += 420;
          hints.push('Alt code match');
        }
      }

      // Dedicated Description matching (all tokens must appear in Description)
      if (descTokens.length > 0) {
        const descLower = entry.description.toLowerCase();

        let allDescMatched = true;
        for (const tok of descTokens) {
          if (!descLower.includes(tok)) {
            allDescMatched = false;
            break;
          }
        }
        if (!allDescMatched) continue;

        if (cleanDescQuery && descLower.startsWith(cleanDescQuery)) {
          score += 420;
          hints.push('Desc starts with');
        } else if (cleanDescQuery && descLower.includes(cleanDescQuery)) {
          score += 360;
          hints.push('Desc match');
        } else {
          score += 300;
          hints.push('Desc multi-match');
        }
      }

      if (hasTextSearch) {
        if (entry.qty > 0) score += 15;
      } else {
        // Default ordering when no search query: keep in-stock slightly ahead of zero-stock
        score = entry.qty > 0 ? 10 : 0;
      }

      const altNorm = entry.alternatorItemCode ? normalizeCode(entry.alternatorItemCode) : '';
      const primaryStats = usageStatsMap.get(entry.normalizedCode);
      const altStats =
        altNorm && altNorm !== entry.normalizedCode ? usageStatsMap.get(altNorm) : undefined;

      out.push({
        entry,
        score,
        matchHint: hints.join(' · '),
        usageCount: (primaryStats?.usageCount ?? 0) + (altStats?.usageCount ?? 0),
        distinctModels: Math.max(primaryStats?.distinctModels ?? 0, altStats?.distinctModels ?? 0),
      });
    }

    if (hasTextSearch) {
      out.sort(
        (a, b) =>
          b.score - a.score ||
          b.entry.qty - a.entry.qty ||
          a.entry.itemCode.localeCompare(b.entry.itemCode)
      );
    } else {
      out.sort(
        (a, b) =>
          b.usageCount - a.usageCount ||
          b.entry.qty - a.entry.qty ||
          a.entry.itemCode.localeCompare(b.entry.itemCode)
      );
    }

    return out;
  }, [
    activeStock,
    flFilter,
    qtyFilter,
    locationFilter,
    modelFilter,
    codeQuery,
    descQuery,
    codeTokens,
    descTokens,
    hasTextSearch,
    usageStatsMap,
  ]);

  const resultStats = useMemo(() => {
    let inStock = 0;
    let outOfStock = 0;
    let totalUnits = 0;
    for (const r of results) {
      if (r.entry.qty > 0) {
        inStock += 1;
        totalUnits += r.entry.qty;
      } else {
        outOfStock += 1;
      }
    }
    return { total: results.length, inStock, outOfStock, totalUnits };
  }, [results]);

  // Compute full Model Usage History when an item is clicked
  const selectedUsage = useMemo(() => {
    if (!selectedItem) return null;
    const altNorm = selectedItem.alternatorItemCode
      ? normalizeCode(selectedItem.alternatorItemCode)
      : '';

    const primaryEvents = usageIndex.get(selectedItem.normalizedCode) ?? [];
    const altEvents =
      altNorm && altNorm !== selectedItem.normalizedCode ? usageIndex.get(altNorm) ?? [] : [];

    // Deduplicate in case an event somehow overlaps
    const seen = new Set<string>();
    const events: ItemUsageEvent[] = [];
    for (const ev of [...primaryEvents, ...altEvents]) {
      if (seen.has(ev.id)) continue;
      seen.add(ev.id);
      events.push(ev);
    }

    events.sort((a, b) => {
      if (a.isoDate && b.isoDate && a.isoDate !== b.isoDate) {
        return b.isoDate.localeCompare(a.isoDate);
      }
      if (a.isoDate && !b.isoDate) return -1;
      if (!a.isoDate && b.isoDate) return 1;
      return b.jobCardNo.localeCompare(a.jobCardNo);
    });

    const modelMap = new Map<string, ModelUsageSummary>();
    let totalQtyIssued = 0;

    for (const ev of events) {
      totalQtyIssued += ev.qty;
      const existing = modelMap.get(ev.model);
      if (existing) {
        existing.jobCount += 1;
        existing.totalQty += ev.qty;
        if (ev.isoDate && (!existing.lastIsoDate || ev.isoDate > existing.lastIsoDate)) {
          existing.lastIsoDate = ev.isoDate;
          existing.lastRawDate = ev.rawDate;
        }
      } else {
        modelMap.set(ev.model, {
          model: ev.model,
          jobCount: 1,
          totalQty: ev.qty,
          lastIsoDate: ev.isoDate,
          lastRawDate: ev.rawDate,
        });
      }
    }

    const models = Array.from(modelMap.values()).sort(
      (a, b) => b.jobCount - a.jobCount || b.totalQty - a.totalQty || a.model.localeCompare(b.model)
    );

    const lastIssued = events[0] ?? null;

    return {
      events,
      models,
      totalQtyIssued,
      totalIssues: events.length,
      lastIssuedText: lastIssued
        ? lastIssued.isoDate
          ? formatDisplayDate(lastIssued.isoDate)
          : lastIssued.rawDate || '—'
        : 'Never',
    };
  }, [selectedItem, usageIndex]);

  const filteredDrawerEvents = useMemo(() => {
    if (!selectedUsage) return [];
    if (drawerModelFilter === 'ALL') return selectedUsage.events;
    return selectedUsage.events.filter((ev) => ev.model === drawerModelFilter);
  }, [selectedUsage, drawerModelFilter]);

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const resetAllFilters = () => {
    setCodeQuery('');
    setDescQuery('');
    setFlFilter('ALL');
    setQtyFilter('ALL');
    setLocationFilter('');
    setModelFilter('');
  };

  const hasAnyFilter = Boolean(
    codeQuery.trim() ||
      descQuery.trim() ||
      flFilter !== 'ALL' ||
      qtyFilter !== 'ALL' ||
      locationFilter.trim() ||
      modelFilter.trim()
  );

  const shownResults = results.slice(0, visibleLimit);
  const maxModelCount = Math.max(1, selectedUsage?.models[0]?.jobCount ?? 1);

  const handleSearchSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const active = document.activeElement;
    if (active instanceof HTMLElement) {
      active.blur();
    }
  };

  if (!parsedCurrentStock && !parsedTongiStock && !isLoading) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <div className="mx-auto w-12 h-12 rounded-xl bg-blue-50 text-[#1e40af] flex items-center justify-center mb-3">
          <Package className="w-6 h-6" aria-hidden="true" />
        </div>
        <h2 className="text-base font-semibold text-slate-900">Stock Tabs Not Loaded</h2>
        <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
          Connect your Google Sheet or verify <strong className="font-mono">Current Stock</strong>{' '}
          / <strong className="font-mono">Tongi_Stock</strong> in Sheet Setup to search spare
          parts instantly.
        </p>
        <button
          type="button"
          onClick={onOpenSetup}
          className="mt-5 px-4 py-2 text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] cursor-pointer"
        >
          Open Sheet Setup
        </button>
      </section>
    );
  }

  return (
    <>
      <div className="space-y-2.5 sm:space-y-5">
        {/* Vibrant Focal Search Console */}
        <section className="rounded-xl sm:rounded-2xl bg-gradient-to-br from-[#0f2964] via-[#1d4ed8] to-[#0e7490] p-3 sm:p-6 text-white shadow-sm">
          <div className="mb-2 sm:mb-4 space-y-1 sm:space-y-0">
            <div className="flex items-center sm:items-end justify-between gap-2">
              <div className="min-w-0">
                <h1 className="text-base sm:text-2xl font-bold tracking-tight leading-tight">
                  Item Search
                </h1>
                <p className="hidden sm:block text-xs sm:text-sm text-blue-100 mt-0.5">
                  Search separately by <span className="text-white font-medium">Item Code</span> (first,
                  middle, or last digits like <span className="font-mono text-white">2527 0145</span>)
                  and <span className="text-white font-medium">Description</span> — or use both together.
                </p>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <div
                  role="group"
                  aria-label="Select stock source tab"
                  className="inline-flex items-center bg-white/15 backdrop-blur-sm p-0.5 rounded-lg"
                >
                  {(
                    [
                      { id: 'current', label: currentStockTabName || 'Current Stock' },
                      { id: 'tongi', label: tongiStockTabName || 'Tongi_Stock' },
                    ] as { id: StockSourceKey; label: string }[]
                  ).map((opt) => {
                    const active = stockSource === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSwitchStockSource(opt.id)}
                        className={`px-2 sm:px-2.5 py-0.5 sm:py-1 text-[10.5px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-white text-[#0f2964] shadow-sm'
                            : 'text-blue-50 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <div className="hidden sm:block text-xs text-blue-100 font-mono tabular-nums whitespace-nowrap">
                  {(activeStock?.entries.length ?? 0).toLocaleString('en-US')} total SKUs
                  {activeStock?.stockUpdatedAt ? ` · ${activeStock.stockUpdatedAt}` : ''}
                </div>
              </div>
            </div>
            <div className="sm:hidden text-right text-[10.5px] text-blue-100 font-mono tabular-nums truncate">
              {(activeStock?.entries.length ?? 0).toLocaleString('en-US')} SKUs
              {activeStock?.stockUpdatedAt ? ` · ${activeStock.stockUpdatedAt}` : ''}
            </div>
          </div>

          <form onSubmit={handleSearchSubmit} noValidate>
            <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />

            <div className="grid grid-cols-2 gap-2 sm:gap-3">
              {/* Item Code Search Bar */}
              <div>
                <label
                  htmlFor="item-code-search"
                  className="sr-only sm:not-sr-only sm:block text-[11px] font-semibold uppercase tracking-wide text-blue-100 mb-1"
                >
                  Item Code
                </label>
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-slate-400 absolute left-2.5 sm:left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="item-code-search"
                    type="text"
                    enterKeyHint="search"
                    value={codeQuery}
                    onChange={(e) => setCodeQuery(e.target.value)}
                    placeholder="Code (2527 0145)"
                    aria-label="Search by item code"
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full h-9 sm:h-13 pl-8 sm:pl-11 pr-7 sm:pr-10 text-xs sm:text-base font-mono font-medium bg-white text-slate-900 placeholder:font-sans placeholder:text-slate-400 rounded-lg sm:rounded-xl border-0 shadow-sm focus:outline-none focus:ring-2 sm:focus:ring-4 focus:ring-cyan-300/40"
                  />
                  {codeQuery && (
                    <button
                      type="button"
                      onClick={() => setCodeQuery('')}
                      aria-label="Clear item code search"
                      className="absolute right-1 sm:right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 sm:w-7 sm:h-7 rounded-md sm:rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* Description Search Bar */}
              <div>
                <label
                  htmlFor="item-desc-search"
                  className="sr-only sm:not-sr-only sm:block text-[11px] font-semibold uppercase tracking-wide text-blue-100 mb-1"
                >
                  Description
                </label>
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-slate-400 absolute left-2.5 sm:left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="item-desc-search"
                    type="text"
                    enterKeyHint="search"
                    value={descQuery}
                    onChange={(e) => setDescQuery(e.target.value)}
                    placeholder="Description / part"
                    aria-label="Search by description"
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full h-9 sm:h-13 pl-8 sm:pl-11 pr-7 sm:pr-10 text-xs sm:text-base font-medium bg-white text-slate-900 placeholder:text-slate-400 rounded-lg sm:rounded-xl border-0 shadow-sm focus:outline-none focus:ring-2 sm:focus:ring-4 focus:ring-cyan-300/40"
                  />
                  {descQuery && (
                    <button
                      type="button"
                      onClick={() => setDescQuery('')}
                      aria-label="Clear description search"
                      className="absolute right-1 sm:right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 sm:w-7 sm:h-7 rounded-md sm:rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Interactive Compact Filter Row — single scrollable line on mobile */}
            <div className="mt-2 sm:mt-4 flex flex-nowrap sm:flex-wrap lg:items-center justify-between gap-1.5 sm:gap-3 overflow-x-auto sm:overflow-visible [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <div className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
                {/* Qty Toggle — Default ALL (includes zero stock) */}
                <div
                  role="group"
                  aria-label="Stock quantity filter"
                  className="inline-flex items-center bg-white/15 backdrop-blur-sm p-0.5 sm:p-1 rounded-lg shrink-0"
                >
                  {(
                    [
                      { id: 'ALL', label: 'All Stock', shortLabel: 'All' },
                      { id: 'IN_STOCK', label: 'In Stock (> 0)', shortLabel: '>0' },
                      { id: 'OUT_OF_STOCK', label: 'Zero Stock', shortLabel: '0' },
                    ] as { id: QtyFilter; label: string; shortLabel: string }[]
                  ).map((opt) => {
                    const active = qtyFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setQtyFilter(opt.id)}
                        className={`px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-white text-[#0f2964] shadow-sm'
                            : 'text-blue-50 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        <span className="sm:hidden">{opt.shortLabel}</span>
                        <span className="hidden sm:inline">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* F/L Segmented Buttons — Default ALL */}
                <div
                  role="group"
                  aria-label="F/L filter"
                  className="inline-flex flex-nowrap sm:flex-wrap items-center bg-white/15 backdrop-blur-sm p-0.5 sm:p-1 rounded-lg shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => setFlFilter('ALL')}
                    className={`px-2 sm:px-2.5 py-1 sm:py-1.5 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      flFilter === 'ALL'
                        ? 'bg-white text-[#0f2964] shadow-sm'
                        : 'text-blue-50 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <span className="sm:hidden">All</span>
                    <span className="hidden sm:inline">All F/L</span>
                  </button>
                  {flOptions.map((opt) => {
                    const active = flFilter === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setFlFilter(opt.key)}
                        className={`px-2 sm:px-2.5 py-1 sm:py-1.5 text-[11px] sm:text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-white text-[#0f2964] shadow-sm'
                            : 'text-blue-50 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowExtraFilters((prev) => !prev)}
                  aria-label="Location and Model filters"
                  className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    showExtraFilters || locationFilter || modelFilter
                      ? 'bg-white text-[#0f2964] border-white'
                      : 'bg-white/10 text-white border-white/25 hover:bg-white/20'
                  }`}
                >
                  <SlidersHorizontal className="w-3 h-3 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
                  <span className="sm:hidden">Loc/Mod</span>
                  <span className="hidden sm:inline">Location / Model</span>
                </button>

                {hasAnyFilter && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="px-1.5 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-semibold text-cyan-100 hover:text-white underline cursor-pointer whitespace-nowrap"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* Optional Location & Model secondary filters */}
            {(showExtraFilters || locationFilter || modelFilter) && (
              <div className="mt-2 sm:mt-3 pt-2 sm:pt-3 border-t border-white/20 grid grid-cols-2 gap-2 sm:gap-2.5">
                <label className="relative block">
                  <MapPin
                    className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    enterKeyHint="search"
                    value={locationFilter}
                    onChange={(e) => setLocationFilter(e.target.value)}
                    placeholder="Location (102-02)"
                    className="w-full h-9 sm:h-10 pl-8 sm:pl-9 pr-2.5 sm:pr-3 text-xs sm:text-sm bg-white text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-300/60"
                  />
                </label>

                <label className="relative block">
                  <Truck
                    className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400 absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    enterKeyHint="search"
                    value={modelFilter}
                    onChange={(e) => setModelFilter(e.target.value)}
                    placeholder="Model (1618, ACE)"
                    className="w-full h-9 sm:h-10 pl-8 sm:pl-9 pr-2.5 sm:pr-3 text-xs sm:text-sm bg-white text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-300/60"
                  />
                </label>
              </div>
            )}
          </form>
        </section>

        {/* Clean Unboxed Summary Strip */}
        <section className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 px-0.5 sm:px-1 text-[11px] sm:text-sm text-slate-600">
          <div className="flex flex-wrap items-center gap-x-2 sm:gap-x-2.5 gap-y-0.5 sm:gap-y-1">
            <span className="font-semibold text-slate-900 font-mono tabular-nums">
              {resultStats.total.toLocaleString('en-US')}
            </span>
            <span>matching</span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-emerald-700 font-medium font-mono tabular-nums">
              {resultStats.inStock.toLocaleString('en-US')} in stock
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-rose-600 font-medium font-mono tabular-nums">
              {resultStats.outOfStock.toLocaleString('en-US')} zero qty
            </span>
            {resultStats.totalUnits > 0 && (
              <>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="font-mono tabular-nums text-slate-700">
                  {formatQty(resultStats.totalUnits)} units
                </span>
              </>
            )}
          </div>
          <div className="hidden sm:block text-xs text-slate-500">
            Click any item to see which models used it
          </div>
        </section>

        {/* Selected Stock Tab Not Loaded State */}
        {!activeStock && !isLoading ? (
          <section className="bg-white border border-slate-200 rounded-xl p-8 text-center">
            <div className="mx-auto w-11 h-11 rounded-xl bg-blue-50 text-[#1e40af] flex items-center justify-center mb-3">
              <Package className="w-5 h-5" aria-hidden="true" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              {activeStockLabel} Tab Not Loaded
            </h2>
            <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
              Verify <strong className="font-mono">{activeStockLabel}</strong> (along with{' '}
              <strong className="font-mono">{activeIssueLabel}</strong> and{' '}
              <strong className="font-mono">{activeJobCardLabel}</strong>) in Sheet Setup.
            </p>
            <button
              type="button"
              onClick={onOpenSetup}
              className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] cursor-pointer"
            >
              Open Sheet Setup
            </button>
          </section>
        ) : results.length === 0 ? (
          <section className="bg-white border border-slate-200 rounded-xl p-10 text-center">
            <div className="mx-auto w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mb-3">
              <Search className="w-5 h-5" aria-hidden="true" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">No Matching Parts Found</h2>
            <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
              Try fewer digits from the Item Code, check the spelling, or switch Stock / F/L filters
              back to All.
            </p>
            {hasAnyFilter && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] cursor-pointer"
              >
                Show All Items
              </button>
            )}
          </section>
        ) : (
          <>
            {/* Desktop Table Layout */}
            <section className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <th className="py-3 px-3.5 font-semibold whitespace-nowrap">Item Code</th>
                      <th className="py-3 px-3.5 font-semibold">Description</th>
                      <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">MRP</th>
                      <th className="py-3 px-3 font-semibold whitespace-nowrap">F/L</th>
                      <th className="py-3 px-3.5 font-semibold text-right whitespace-nowrap">
                        Stock Qty
                      </th>
                      <th className="py-3 px-3 font-semibold whitespace-nowrap">Location</th>
                      <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">
                        WH (S/T/K)
                      </th>
                      <th className="py-3 px-3 font-semibold whitespace-nowrap">Model</th>
                      <th className="py-3 px-3.5 font-semibold text-right whitespace-nowrap">
                        Usage
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {shownResults.map(({ entry, matchHint, usageCount, distinctModels }) => (
                      <tr
                        key={entry.normalizedCode || entry.sl}
                        onClick={() => setSelectedItem(entry)}
                        className="hover:bg-blue-50/55 transition-colors cursor-pointer group"
                      >
                        <td className="py-3 px-3.5 align-top whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-[13px] text-slate-900">
                              {highlightFragments(entry.itemCode, codeTokens)}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleCopyCode(entry.itemCode);
                              }}
                              aria-label={`Copy item code ${entry.itemCode}`}
                              title="Copy item code"
                              className="p-1 rounded text-slate-400 hover:text-[#1e40af] hover:bg-blue-100/70 opacity-70 group-hover:opacity-100 cursor-pointer"
                            >
                              {copiedCode === entry.itemCode ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                          {entry.alternatorItemCode && (
                            <div className="text-[11px] font-mono text-indigo-700 mt-0.5">
                              Alt: {highlightFragments(entry.alternatorItemCode, codeTokens)}
                            </div>
                          )}
                          {matchHint && (
                            <div className="text-[10.5px] text-slate-500 mt-0.5">{matchHint}</div>
                          )}
                        </td>

                        <td className="py-3 px-3.5 align-top min-w-[220px] max-w-[340px]">
                          <div className="text-[13px] font-medium text-slate-900 leading-snug">
                            {highlightFragments(entry.description || '—', descTokens)}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {[entry.group, entry.cat, entry.ob ? `OB ${entry.ob}` : '']
                              .filter(Boolean)
                              .join(' · ') || '—'}
                          </div>
                        </td>

                        <td className="py-3 px-3 align-top text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900">{fmtBdt(entry.mrp)}</div>
                          {entry.ptsOfferPrice > 0 && (
                            <div className="text-[10.5px] text-slate-500">
                              PTS {fmtBdt(entry.ptsOfferPrice)}
                            </div>
                          )}
                          {entry.otcOfferPrice > 0 && (
                            <div className="text-[10.5px] text-teal-700">
                              OTC {fmtBdt(entry.otcOfferPrice)}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <span className={`font-mono font-semibold ${getFlColor(entry.fastLocal)}`}>
                            {entry.fastLocal || '—'}
                          </span>
                        </td>

                        <td className="py-3 px-3.5 align-top text-right font-mono tabular-nums whitespace-nowrap">
                          <div className={`text-base font-bold ${getStockColor(entry.qty)}`}>
                            {formatQty(entry.qty)}
                          </div>
                          <div className="text-[10.5px] text-slate-500 font-sans">
                            {entry.qty <= 0 ? 'Out' : entry.qty <= 2 ? 'Low' : 'Available'}
                          </div>
                        </td>

                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          {entry.location ? (
                            <span className="inline-flex items-center gap-1 font-mono font-semibold text-[#0e7490]">
                              <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              {highlightFragments(entry.location, locTokens)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        <td className="py-3 px-3 align-top text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {entry.totalWarehouseStock > 0 ? (
                            <>
                              <div className="font-semibold text-indigo-700">
                                {formatQty(entry.totalWarehouseStock)}
                              </div>
                              <div className="text-[10.5px] text-slate-500">
                                {formatQty(entry.spdStock)}/{formatQty(entry.spdTr)}/
                                {formatQty(entry.kpWh)}
                              </div>
                            </>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>

                        <td className="py-3 px-3 align-top max-w-[160px]">
                          <span className="text-slate-700 line-clamp-2">
                            {entry.model ? highlightFragments(entry.model, modelTokens) : '—'}
                          </span>
                        </td>

                        <td className="py-3 px-3.5 align-top text-right whitespace-nowrap">
                          {usageCount > 0 ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1e40af] group-hover:underline">
                              {distinctModels} model{distinctModels === 1 ? '' : 's'}
                              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </span>
                          ) : (
                            <span className="text-slate-400">Details</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Mobile Card Layout — crisp, colorful, zero horizontal overflow */}
            <section className="md:hidden space-y-2.5">
              {shownResults.map(({ entry, usageCount, distinctModels }) => (
                <article
                  key={entry.normalizedCode || entry.sl}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedItem(entry)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedItem(entry);
                    }
                  }}
                  className="bg-white border border-slate-200 rounded-xl p-4 active:bg-blue-50/60 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-sm text-slate-900 break-all">
                          {highlightFragments(entry.itemCode, codeTokens)}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleCopyCode(entry.itemCode);
                          }}
                          aria-label={`Copy ${entry.itemCode}`}
                          className="p-1 text-slate-400 hover:text-[#1e40af] shrink-0"
                        >
                          {copiedCode === entry.itemCode ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      {entry.alternatorItemCode && (
                        <div className="text-[11px] font-mono text-indigo-700 mt-0.5 break-all">
                          Alt: {highlightFragments(entry.alternatorItemCode, codeTokens)}
                        </div>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className={`text-lg font-bold font-mono tabular-nums leading-none ${getStockColor(
                          entry.qty
                        )}`}
                      >
                        {formatQty(entry.qty)}
                      </div>
                      <div className="text-[10.5px] text-slate-500 mt-0.5">
                        {entry.qty <= 0 ? 'Out of stock' : entry.qty <= 2 ? 'Low qty' : 'In stock'}
                      </div>
                    </div>
                  </div>

                  <p className="text-sm font-medium text-slate-800 mt-2 leading-snug">
                    {highlightFragments(entry.description || '—', descTokens)}
                  </p>

                  <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600">
                    {entry.location && (
                      <span className="inline-flex items-center gap-1 font-mono font-semibold text-[#0e7490]">
                        <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                        {highlightFragments(entry.location, locTokens)}
                      </span>
                    )}
                    {entry.fastLocal && (
                      <span className={`font-mono font-semibold ${getFlColor(entry.fastLocal)}`}>
                        F/L: {entry.fastLocal}
                      </span>
                    )}
                    {entry.mrp > 0 && (
                      <span className="font-mono font-semibold text-slate-800">
                        MRP {fmtBdt(entry.mrp)}
                      </span>
                    )}
                    {entry.ptsOfferPrice > 0 && (
                      <span className="font-mono text-slate-600">
                        PTS {fmtBdt(entry.ptsOfferPrice)}
                      </span>
                    )}
                    {entry.otcOfferPrice > 0 && (
                      <span className="font-mono font-medium text-teal-700">
                        OTC {fmtBdt(entry.otcOfferPrice)}
                      </span>
                    )}
                  </div>

                  <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 truncate">
                      {entry.model ? `Model: ${entry.model}` : entry.group || 'View item details'}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold text-[#1e40af] shrink-0">
                      {usageCount > 0
                        ? `${distinctModels} model${distinctModels === 1 ? '' : 's'} used`
                        : 'Usage history'}
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                  </div>
                </article>
              ))}
            </section>

            {/* Show More pagination */}
            {results.length > visibleLimit && (
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 80)}
                  className="px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#1e40af] bg-white border border-blue-200 rounded-xl hover:bg-blue-50 cursor-pointer"
                >
                  Show More ({results.length - visibleLimit} remaining)
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Click-to-Open Item Detail & Model Usage History Dashboard Drawer */}
      {selectedItem && selectedUsage && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label={`Model usage history for ${selectedItem.itemCode}`}
          onClick={() => setSelectedItem(null)}
        >
          <div
            ref={drawerPanelRef}
            {...drawerSwipeHandlers}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-[#f6f8fa] h-full overflow-y-auto shadow-2xl flex flex-col"
          >
            {/* Colorful Drawer Header */}
            <div className="sticky top-0 z-10 bg-gradient-to-r from-[#0f2964] via-[#1d4ed8] to-[#0e7490] text-white px-5 py-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-base sm:text-lg font-bold tracking-tight break-all">
                    {selectedItem.itemCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyCode(selectedItem.itemCode)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-white/15 hover:bg-white/25 rounded text-white cursor-pointer"
                  >
                    {copiedCode === selectedItem.itemCode ? (
                      <>
                        <Check className="w-3 h-3" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <p className="text-xs sm:text-sm text-blue-100 mt-1 leading-snug">
                  {selectedItem.description || 'No description'}
                </p>
                {selectedItem.alternatorItemCode && (
                  <p className="text-[11px] font-mono text-cyan-100 mt-1">
                    Alt Code: {selectedItem.alternatorItemCode}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                aria-label="Close item details"
                className="w-9 h-9 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-5 flex-1">
              {/* Stock & Pricing Snapshot */}
              <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1">
                    <Boxes className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    {activeStockLabel}
                  </div>
                  <div
                    className={`text-2xl font-bold font-mono tabular-nums mt-1 ${getStockColor(
                      selectedItem.qty
                    )}`}
                  >
                    {formatQty(selectedItem.qty)}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] font-medium text-slate-500 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#0e7490]" aria-hidden="true" />
                    Bin Location
                  </div>
                  <div className="text-sm font-bold font-mono text-[#0e7490] mt-2 break-all">
                    {selectedItem.location || '—'}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">MRP Price</div>
                  <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1.5">
                    {fmtBdt(selectedItem.mrp)}
                  </div>
                  {selectedItem.ptsOfferPrice > 0 && (
                    <div className="text-[10.5px] font-mono text-slate-500">
                      PTS {fmtBdt(selectedItem.ptsOfferPrice)}
                    </div>
                  )}
                  {selectedItem.otcOfferPrice > 0 && (
                    <div className="text-[10.5px] font-mono font-medium text-teal-700">
                      OTC {fmtBdt(selectedItem.otcOfferPrice)}
                    </div>
                  )}
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">WH Stock</div>
                  <div className="text-base font-bold font-mono tabular-nums text-indigo-700 mt-1.5">
                    {formatQty(selectedItem.totalWarehouseStock)}
                  </div>
                  <div className="text-[10.5px] font-mono text-slate-500">
                    S:{formatQty(selectedItem.spdStock)} T:{formatQty(selectedItem.spdTr)} K:
                    {formatQty(selectedItem.kpWh)}
                  </div>
                </div>
              </section>

              {/* Metadata line */}
              <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600">
                <span>
                  F/L:{' '}
                  <strong className={`font-mono ${getFlColor(selectedItem.fastLocal)}`}>
                    {getDisplayFl(selectedItem.fastLocal)}
                  </strong>
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span>
                  Catalog Model: <strong className="text-slate-900">{selectedItem.model || '—'}</strong>
                </span>
                {selectedItem.group && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span>
                      Group: <strong className="text-slate-900">{selectedItem.group}</strong>
                    </span>
                  </>
                )}
                {selectedItem.otcOfferPrice > 0 && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="font-mono">
                      OTC: <strong className="text-slate-900">{fmtBdt(selectedItem.otcOfferPrice)}</strong>
                    </span>
                  </>
                )}
                {selectedItem.ob && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="font-mono">
                      OB: <strong className="text-slate-900">{selectedItem.ob}</strong>
                    </span>
                  </>
                )}
              </div>

              {/* Model Usage History Dashboard */}
              <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                      <Layers className="w-4 h-4 text-[#1e40af]" aria-hidden="true" />
                      Model Usage Dashboard
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Matched from {activeIssueLabel} → Job Card No → {activeJobCardLabel} → Vehicle
                      Model
                    </p>
                  </div>
                </div>

                {/* 4 Usage Mini KPIs */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-lg bg-blue-50/70 p-3">
                    <div className="text-[11px] font-medium text-blue-800">Times Issued</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-[#0f2964] mt-0.5">
                      {selectedUsage.totalIssues}
                    </div>
                  </div>
                  <div className="rounded-lg bg-teal-50/80 p-3">
                    <div className="text-[11px] font-medium text-teal-800">Total Qty Issued</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-teal-950 mt-0.5">
                      {formatQty(selectedUsage.totalQtyIssued)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-indigo-50/80 p-3">
                    <div className="text-[11px] font-medium text-indigo-800">Models Used In</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-indigo-950 mt-0.5">
                      {selectedUsage.models.length}
                    </div>
                  </div>
                  <div className="rounded-lg bg-amber-50/80 p-3">
                    <div className="text-[11px] font-medium text-amber-800 flex items-center gap-1">
                      <Calendar className="w-3 h-3" aria-hidden="true" />
                      Last Issued
                    </div>
                    <div className="text-sm font-bold font-mono tabular-nums text-amber-950 mt-1.5">
                      {selectedUsage.lastIssuedText}
                    </div>
                  </div>
                </div>

                {selectedUsage.models.length === 0 ? (
                  <div className="rounded-lg bg-slate-50 border border-dashed border-slate-200 p-6 text-center text-xs text-slate-600">
                    No issue history found for <strong className="font-mono">{selectedItem.itemCode}</strong>
                    {!activeIssues
                      ? ` — ${activeIssueLabel} tab is not loaded yet.`
                      : ` in ${activeIssueLabel}.`}
                  </div>
                ) : (
                  <>
                    {/* Model Distribution Bars (click any model to filter job cards below) */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700">
                          Which models used this part
                        </span>
                        {drawerModelFilter !== 'ALL' && (
                          <button
                            type="button"
                            onClick={() => setDrawerModelFilter('ALL')}
                            className="text-[#1e40af] font-medium underline cursor-pointer"
                          >
                            Show all models
                          </button>
                        )}
                      </div>

                      <div className="space-y-2">
                        {selectedUsage.models.map((m, idx) => {
                          const pct = Math.max(6, Math.round((m.jobCount / maxModelCount) * 100));
                          const active = drawerModelFilter === m.model;
                          const lastText = m.lastIsoDate
                            ? formatDisplayDate(m.lastIsoDate)
                            : m.lastRawDate || '—';
                          return (
                            <button
                              key={m.model}
                              type="button"
                              onClick={() =>
                                setDrawerModelFilter((prev) =>
                                  prev === m.model ? 'ALL' : m.model
                                )
                              }
                              className={`w-full text-left rounded-lg p-2.5 border transition-colors cursor-pointer ${
                                active
                                  ? 'border-[#1e40af] bg-blue-50/70'
                                  : 'border-slate-100 hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-semibold text-slate-900 truncate">
                                  {m.model}
                                </span>
                                <span className="font-mono tabular-nums text-slate-600 shrink-0">
                                  {m.jobCount} JC{m.jobCount === 1 ? '' : 's'} ·{' '}
                                  <strong className="text-slate-900">
                                    {formatQty(m.totalQty)}
                                  </strong>{' '}
                                  qty · {lastText}
                                </span>
                              </div>
                              <div className="mt-1.5 h-2 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    MODEL_BAR_COLORS[idx % MODEL_BAR_COLORS.length]
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Recent Job Cards Using This Part */}
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <div className="text-xs font-semibold text-slate-700">
                        Recent Job Cards ({filteredDrawerEvents.length})
                      </div>
                      <div className="overflow-x-auto border border-slate-200 rounded-lg">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                              <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Date</th>
                              <th className="py-2 px-2.5 font-semibold whitespace-nowrap">
                                Job Card
                              </th>
                              <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Model</th>
                              <th className="py-2 px-2.5 font-semibold">Reg / Customer</th>
                              <th className="py-2 px-2.5 font-semibold text-right whitespace-nowrap">
                                Qty
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {filteredDrawerEvents.slice(0, 60).map((ev) => (
                              <tr key={ev.id} className="hover:bg-slate-50/70">
                                <td className="py-2 px-2.5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                                  {ev.isoDate ? formatDisplayDate(ev.isoDate) : ev.rawDate || '—'}
                                </td>
                                <td className="py-2 px-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                                  {ev.jobCardNo}
                                </td>
                                <td className="py-2 px-2.5 font-medium text-[#1e40af] whitespace-nowrap">
                                  {ev.model}
                                </td>
                                <td className="py-2 px-2.5 text-slate-600 min-w-[140px]">
                                  <div className="truncate max-w-[200px]">
                                    {ev.vehRegNo || ev.customerName || ev.serviceType || '—'}
                                  </div>
                                  {ev.vehRegNo && ev.customerName && (
                                    <div className="text-[10.5px] text-slate-400 truncate max-w-[200px]">
                                      {ev.customerName}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                                  {formatQty(ev.qty)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </section>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
