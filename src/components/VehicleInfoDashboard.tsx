import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  CarFront,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  Search,
  Wrench,
  X,
} from 'lucide-react';
import { useDrawerBackAndSwipe } from '../hooks/useMobileGestures';
import type { InventoryPriceSegment } from '../types';
import type {
  FacetItem,
  VehicleIssuedItem,
  VehicleJobCardRecord,
  VehicleProfile,
  VehicleReport,
} from '../utils/vehicleEngine';
import {
  buildJobCardsWithPartsCsv,
  buildVehiclesCsv,
  formatKm,
  formatMoney,
  getDefaultPriceSegmentForModel,
  getItemPriceForSegment,
} from '../utils/vehicleEngine';
import { formatDisplayDate, formatQty, triggerCsvDownload } from '../utils/reportEngine';
import type { FleetReport } from '../utils/fleetEngine';
import { FleetCustomersView } from './FleetCustomersView';

type PriceSourceFilter = 'ALL' | 'FP' | 'LP';

const PRICE_SEGMENT_LABELS: Record<InventoryPriceSegment, string> = {
  mrp: 'MRP',
  pts: 'PTS Offer',
  otc: 'OTC Offer',
};

function getPriceSourceShortLabel(src: 'mrp' | 'pts' | 'otc' | 'cost'): string {
  if (src === 'mrp') return 'MRP';
  if (src === 'pts') return 'PTS';
  if (src === 'otc') return 'OTC';
  return 'Cost';
}

function getSourceTypeLabel(it: Pick<VehicleIssuedItem, 'itemSourceType' | 'purchaseType'>): string {
  if (it.itemSourceType === 'FP') return 'FP Items';
  if (it.itemSourceType === 'LP') return 'LP Items';
  return it.purchaseType || '—';
}

type SubView = 'vehicles' | 'jobcards' | 'fleet' | 'analytics';
type SearchField = 'all' | 'reg' | 'chassis' | 'customer' | 'jobcard';
type VehicleSort = 'recent' | 'visits' | 'spend' | 'km' | 'parts';
type JobCardSort = 'recent' | 'amount' | 'parts' | 'km' | 'jc';
type DrawerTab = 'history' | 'parts';

const PAGE_SIZE = 80;

interface VehicleInfoDashboardProps {
  report: VehicleReport | null;
  fleetReport?: FleetReport | null;
  isLoadingFleet?: boolean;
  fleetUpdatedAt?: Date | null;
  isSignedIn: boolean;
  isAdmin: boolean;
  isLoading: boolean;
  onSignIn: () => void;
  onOpenSetup?: () => void;
  lastUpdatedAt?: Date | null;
  requestedSubView?: { view: SubView; nonce: number } | null;
}

function getCloseTone(isClosed: boolean, raw: string): string {
  if (!raw) return 'text-slate-500';
  return isClosed ? 'text-emerald-700 font-medium' : 'text-amber-800 font-medium';
}

function getBillTone(isBilled: boolean, raw: string): string {
  if (!raw) return 'text-slate-500';
  return isBilled ? 'text-[#1e40af] font-medium' : 'text-slate-600';
}

function matchesSearch(
  field: SearchField,
  q: string,
  target: {
    vehRegNo: string;
    chassisNo: string;
    engineNo: string;
    customerName: string;
    model: string;
    serviceType: string;
    jobCardNo: string;
    floorGroup: string;
    partsText?: string;
  }
): boolean {
  if (!q) return true;
  if (field === 'reg') return target.vehRegNo.toLowerCase().includes(q);
  if (field === 'chassis') {
    return (
      target.chassisNo.toLowerCase().includes(q) ||
      target.engineNo.toLowerCase().includes(q)
    );
  }
  if (field === 'customer') return target.customerName.toLowerCase().includes(q);
  if (field === 'jobcard') return target.jobCardNo.toLowerCase().includes(q);
  const hay = [
    target.vehRegNo,
    target.chassisNo,
    target.engineNo,
    target.customerName,
    target.model,
    target.serviceType,
    target.jobCardNo,
    target.floorGroup,
    target.partsText ?? '',
  ]
    .join(' ')
    .toLowerCase();
  return hay.includes(q);
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };
  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      title={`Copy ${label}`}
      aria-label={`Copy ${label}`}
      className="inline-flex items-center justify-center p-1 text-slate-400 hover:text-slate-700 rounded transition-colors cursor-pointer"
    >
      {copied ? (
        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
      ) : (
        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
      )}
    </button>
  );
}

function BarBreakdownCard({
  title,
  items,
  total,
  onSelect,
}: {
  title: string;
  items: FacetItem[];
  total: number;
  onSelect?: (value: string) => void;
}) {
  const top = items.slice(0, 8);
  const max = top.reduce((m, it) => Math.max(m, it.count), 1);
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-2 mb-3">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <span className="text-xs font-mono tabular-nums text-slate-500">
          {items.length} {items.length === 1 ? 'group' : 'groups'}
        </span>
      </div>
      <div className="space-y-2.5">
        {top.length === 0 ? (
          <p className="text-xs text-slate-400">No data available.</p>
        ) : (
          top.map((item, idx) => {
            const pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
            const widthPct = Math.max(4, Math.round((item.count / max) * 100));
            return (
              <div key={`${item.value}__${idx}`} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  {onSelect && item.value !== 'Unspecified' ? (
                    <button
                      type="button"
                      onClick={() => onSelect(item.value)}
                      className="text-slate-800 font-medium hover:text-[#1e40af] truncate text-left cursor-pointer"
                    >
                      {item.value}
                    </button>
                  ) : (
                    <span className="text-slate-800 font-medium truncate">{item.value}</span>
                  )}
                  <span className="font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                    {item.count.toLocaleString('en-US')} ({pct}%)
                    {item.amount > 0 ? ` · ${formatMoney(item.amount)}` : ''}
                  </span>
                </div>
                <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#1e40af] rounded-full transition-all"
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function VehicleInfoDashboard({
  report,
  fleetReport,
  isLoadingFleet,
  fleetUpdatedAt,
  isSignedIn,
  isAdmin,
  isLoading,
  onSignIn,
  onOpenSetup,
  lastUpdatedAt,
  requestedSubView,
}: VehicleInfoDashboardProps) {
  const [subView, setSubView] = useState<SubView>(requestedSubView?.view ?? 'vehicles');

  useEffect(() => {
    if (requestedSubView) {
      setSubView(requestedSubView.view);
    }
  }, [requestedSubView]);
  const [searchField, setSearchField] = useState<SearchField>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [modelFilter, setModelFilter] = useState('ALL');
  const [serviceFilter, setServiceFilter] = useState('ALL');
  const [floorFilter, setFloorFilter] = useState('ALL');
  const [closeFilter, setCloseFilter] = useState('ALL');
  const [billFilter, setBillFilter] = useState('ALL');
  const [vehicleSort, setVehicleSort] = useState<VehicleSort>('recent');
  const [jobCardSort, setJobCardSort] = useState<JobCardSort>('recent');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  // Slide-over drawer state
  const [selectedVehicleKey, setSelectedVehicleKey] = useState<string | null>(null);
  const [selectedJobCardId, setSelectedJobCardId] = useState<string | null>(null);
  const { panelRef: detailDrawerRef, swipeHandlers: detailDrawerSwipeHandlers } =
    useDrawerBackAndSwipe(
      Boolean(selectedVehicleKey || selectedJobCardId),
      () => {
        setSelectedVehicleKey(null);
        setSelectedJobCardId(null);
      },
      'vehicle-detail-drawer'
    );
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('history');
  const [expandedJcIds, setExpandedJcIds] = useState<Set<string>>(new Set());
  const [priceSegment, setPriceSegment] = useState<InventoryPriceSegment>('pts');
  const [sourceFilter, setSourceFilter] = useState<PriceSourceFilter>('ALL');

  // Reset pagination when filters change
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [subView, searchField, searchQuery, modelFilter, serviceFilter, floorFilter, closeFilter, billFilter, vehicleSort, jobCardSort]);

  // Escape closes drawer
  useEffect(() => {
    if (!selectedVehicleKey && !selectedJobCardId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedVehicleKey(null);
        setSelectedJobCardId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedVehicleKey, selectedJobCardId]);

  const vehicleByKey = useMemo(() => {
    const map = new Map<string, VehicleProfile>();
    if (!report) return map;
    for (const v of report.vehicles) {
      map.set(v.vehicleKey, v);
    }
    return map;
  }, [report]);

  const jobCardById = useMemo(() => {
    const map = new Map<string, VehicleJobCardRecord>();
    if (!report) return map;
    for (const jc of report.jobCards) {
      map.set(jc.id, jc);
    }
    return map;
  }, [report]);

  const selectedVehicle = selectedVehicleKey ? vehicleByKey.get(selectedVehicleKey) ?? null : null;
  const selectedJobCard = selectedJobCardId ? jobCardById.get(selectedJobCardId) ?? null : null;

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    modelFilter !== 'ALL' ||
    serviceFilter !== 'ALL' ||
    floorFilter !== 'ALL' ||
    closeFilter !== 'ALL' ||
    billFilter !== 'ALL';

  const resetFilters = () => {
    setSearchQuery('');
    setSearchField('all');
    setModelFilter('ALL');
    setServiceFilter('ALL');
    setFloorFilter('ALL');
    setCloseFilter('ALL');
    setBillFilter('ALL');
  };

  const filteredJobCards = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = report.jobCards.filter((jc) => {
      if (modelFilter !== 'ALL' && (jc.model || 'Unspecified') !== modelFilter) return false;
      if (serviceFilter !== 'ALL' && (jc.serviceType || 'Unspecified') !== serviceFilter) return false;
      if (floorFilter !== 'ALL' && (jc.floorGroup || 'Unspecified') !== floorFilter) return false;
      if (closeFilter !== 'ALL') {
        const val = jc.closeStatus || 'Open';
        if (val !== closeFilter) return false;
      }
      if (billFilter !== 'ALL') {
        const val = jc.billStatus || 'Unbilled';
        if (val !== billFilter) return false;
      }
      if (q) {
        const partsText = jc.issuedItems
          .map((it) => `${it.itemCode} ${it.description}`)
          .join(' ');
        return matchesSearch(searchField, q, {
          vehRegNo: jc.vehRegNo,
          chassisNo: jc.chassisNo,
          engineNo: jc.engineNo,
          customerName: jc.customerName,
          model: jc.model,
          serviceType: jc.serviceType,
          jobCardNo: jc.jobCardNo,
          floorGroup: jc.floorGroup,
          partsText,
        });
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (jobCardSort === 'amount') return b.totalJobAmount - a.totalJobAmount;
      if (jobCardSort === 'parts') return b.issuedQtyTotal - a.issuedQtyTotal;
      if (jobCardSort === 'km') return b.km - a.km;
      if (jobCardSort === 'jc') return b.jobCardNo.localeCompare(a.jobCardNo);
      const da = a.isoDate ?? '';
      const db = b.isoDate ?? '';
      if (da !== db) return db.localeCompare(da);
      return b.jobCardNo.localeCompare(a.jobCardNo);
    });
    return sorted;
  }, [report, searchField, searchQuery, modelFilter, serviceFilter, floorFilter, closeFilter, billFilter, jobCardSort]);

  const filteredVehicles = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = report.vehicles.filter((v) => {
      if (modelFilter !== 'ALL' && (v.model || 'Unspecified') !== modelFilter) return false;
      if (serviceFilter !== 'ALL' && !v.serviceTypes.includes(serviceFilter)) return false;
      if (floorFilter !== 'ALL' && !v.floorGroups.includes(floorFilter)) return false;
      if (closeFilter !== 'ALL') {
        const hasMatch = v.jobCards.some((jc) => (jc.closeStatus || 'Open') === closeFilter);
        if (!hasMatch) return false;
      }
      if (billFilter !== 'ALL') {
        const hasMatch = v.jobCards.some((jc) => (jc.billStatus || 'Unbilled') === billFilter);
        if (!hasMatch) return false;
      }
      if (q) {
        const partsText = v.allIssuedParts
          .map((p) => `${p.itemCode} ${p.description}`)
          .join(' ');
        return matchesSearch(searchField, q, {
          vehRegNo: v.vehRegNo,
          chassisNo: v.chassisNo,
          engineNo: v.engineNo,
          customerName: v.allCustomerNames.join(' '),
          model: v.model,
          serviceType: v.serviceTypes.join(' '),
          jobCardNo: v.jobCards.map((c) => c.jobCardNo).join(' '),
          floorGroup: v.floorGroups.join(' '),
          partsText,
        });
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (vehicleSort === 'visits') return b.visitCount - a.visitCount || b.grandTotalAmt - a.grandTotalAmt;
      if (vehicleSort === 'spend') return b.grandTotalAmt - a.grandTotalAmt;
      if (vehicleSort === 'km') return b.latestKm - a.latestKm;
      if (vehicleSort === 'parts') return b.totalIssuedQty - a.totalIssuedQty;
      const da = a.lastVisitIso ?? '';
      const db = b.lastVisitIso ?? '';
      if (da !== db) return db.localeCompare(da);
      return b.visitCount - a.visitCount;
    });
    return sorted;
  }, [report, searchField, searchQuery, modelFilter, serviceFilter, floorFilter, closeFilter, billFilter, vehicleSort]);

  const topSpendVehicles = useMemo(() => {
    if (!report) return [];
    return [...report.vehicles]
      .sort((a, b) => b.grandTotalAmt - a.grandTotalAmt)
      .slice(0, 8);
  }, [report]);

  const openVehicleDrawer = (vehicle: VehicleProfile) => {
    setSelectedJobCardId(null);
    setSelectedVehicleKey(vehicle.vehicleKey);
    setDrawerTab('history');
    const latestJc = vehicle.jobCards[0];
    setPriceSegment(
      getDefaultPriceSegmentForModel(
        latestJc?.model ?? vehicle.model,
        latestJc?.serviceType,
        latestJc?.issuedItems[0]?.issueType
      )
    );
    setExpandedJcIds(new Set(latestJc ? [latestJc.id] : []));
  };

  const openJobCardDrawer = (jc: VehicleJobCardRecord) => {
    setSelectedVehicleKey(null);
    setSelectedJobCardId(jc.id);
    const hasCounterIssue = jc.issuedItems.some((it) =>
      (it.issueType ?? '').toUpperCase().includes('COUNTER SALE')
    );
    setPriceSegment(
      getDefaultPriceSegmentForModel(
        jc.model,
        jc.serviceType,
        hasCounterIssue ? 'Counter Sales' : jc.issuedItems[0]?.issueType
      )
    );
  };

  const toggleExpandJc = (id: string) => {
    setExpandedJcIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleExportCurrent = () => {
    if (subView === 'vehicles') {
      const csv = buildVehiclesCsv(filteredVehicles);
      triggerCsvDownload('vehicle-info-summary.csv', csv);
    } else {
      const csv = buildJobCardsWithPartsCsv(filteredJobCards);
      triggerCsvDownload('jobcards-with-issued-parts.csv', csv);
    }
  };

  const applyFacetAndSwitch = (setter: (v: string) => void, value: string) => {
    setter(value);
    setSubView('jobcards');
  };

  if (isLoading && !report) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-32 bg-white border border-slate-200 rounded-xl" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl" />
          ))}
        </div>
        <div className="h-80 bg-white border border-slate-200 rounded-xl" />
      </div>
    );
  }

  if (!report) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <CarFront className="w-8 h-8 text-slate-400 mx-auto mb-3" aria-hidden="true" />
        <h2 className="text-base font-semibold text-slate-900">
          Connect the All Open JobCard Tab
        </h2>
        <p className="text-sm text-slate-600 mt-1 max-w-lg mx-auto">
          Select your <strong className="font-medium text-slate-800">All Open JobCard</strong>{' '}
          tab in Sheet Setup and refresh your Google Sheet to unlock instant vehicle lookup,
          chassis/engine search, and job card parts history.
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

  const visibleVehicles = filteredVehicles.slice(0, visibleCount);
  const visibleJobCards = filteredJobCards.slice(0, visibleCount);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header & Universal Search Panel */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
              Vehicle Info &amp; Service History
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span>Source: {report.tabName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {report.kpis.totalVehicles.toLocaleString('en-US')} vehicles
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {report.kpis.totalJobCards.toLocaleString('en-US')} job cards
              </span>
              {report.dateBounds.minIso && report.dateBounds.maxIso && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {formatDisplayDate(report.dateBounds.minIso)} –{' '}
                    {formatDisplayDate(report.dateBounds.maxIso)}
                  </span>
                </>
              )}
              {lastUpdatedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Synced {lastUpdatedAt.toLocaleDateString()}{' '}
                    {lastUpdatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportCurrent}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 self-start cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            {subView === 'vehicles' ? 'Export Vehicles CSV' : 'Export Job Cards CSV'}
          </button>
        </div>

        {/* Universal Instant Search Bar */}
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                searchField === 'reg'
                  ? 'Search Veh. Reg. No (e.g. Dhaka Metro...)'
                  : searchField === 'chassis'
                  ? 'Search Chassis No or Engine No...'
                  : searchField === 'customer'
                  ? 'Search Customer Name...'
                  : searchField === 'jobcard'
                  ? 'Search Job Card No...'
                  : 'Search Reg No, Chassis, Engine, Customer, Model, Job Card, or Issued Part...'
              }
              className="w-full h-11 pl-10 pr-9 text-sm bg-slate-50/70 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-[#1e40af] focus:ring-2 focus:ring-blue-100 transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto shrink-0"
            role="group"
            aria-label="Search field"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'reg', label: 'Reg No' },
                { id: 'chassis', label: 'Chassis' },
                { id: 'customer', label: 'Customer' },
                { id: 'jobcard', label: 'Job Card' },
              ] as { id: SearchField; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSearchField(opt.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                  searchField === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Filter Row & View Switcher */}
        <div className="pt-3 border-t border-slate-100 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by model"
              value={modelFilter}
              onChange={(e) => setModelFilter(e.target.value)}
              className="h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af] max-w-[170px]"
            >
              <option value="ALL">All Models</option>
              {report.facets.models.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.value} ({m.count})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by service type"
              value={serviceFilter}
              onChange={(e) => setServiceFilter(e.target.value)}
              className="h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af] max-w-[180px]"
            >
              <option value="ALL">All Service Types</option>
              {report.facets.serviceTypes.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.value} ({s.count})
                </option>
              ))}
            </select>

            {report.facets.floorGroups.length > 1 && (
              <select
                aria-label="Filter by floor group"
                value={floorFilter}
                onChange={(e) => setFloorFilter(e.target.value)}
                className="h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af] max-w-[160px]"
              >
                <option value="ALL">All Floor Groups</option>
                {report.facets.floorGroups.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.value} ({f.count})
                  </option>
                ))}
              </select>
            )}

            <select
              aria-label="Filter by close status"
              value={closeFilter}
              onChange={(e) => setCloseFilter(e.target.value)}
              className="h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af] max-w-[140px]"
            >
              <option value="ALL">All Statuses</option>
              {report.facets.closeStatuses.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.value} ({c.count})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by bill status"
              value={billFilter}
              onChange={(e) => setBillFilter(e.target.value)}
              className="h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af] max-w-[145px]"
            >
              <option value="ALL">All Bill Status</option>
              {report.facets.billStatuses.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.value} ({b.count})
                </option>
              ))}
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="h-9 px-2.5 text-xs font-medium text-[#1e40af] hover:underline cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          <div
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start xl:self-auto shrink-0"
            role="tablist"
            aria-label="Vehicle Info view"
          >
            {(
              [
                { id: 'vehicles', label: `Vehicles (${filteredVehicles.length})` },
                { id: 'jobcards', label: `Job Cards (${filteredJobCards.length})` },
                {
                  id: 'fleet',
                  label:
                    fleetReport && fleetReport.kpis.totalCompanies > 0
                      ? `Fleet Customers (${fleetReport.kpis.totalCompanies})`
                      : 'Fleet Customers',
                },
                { id: 'analytics', label: 'Analytics' },
              ] as { id: SubView; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={subView === tab.id}
                onClick={() => setSubView(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                  subView === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 4-Column KPI Summary Strip (hidden on Fleet tab, which shows Fleet KPIs) */}
      {subView !== 'fleet' && (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Total Vehicles</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {report.kpis.totalVehicles.toLocaleString('en-US')}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Repeat {report.kpis.repeatVehicles.toLocaleString('en-US')} ·{' '}
            {report.kpis.totalVehicles > 0
              ? (report.kpis.totalJobCards / report.kpis.totalVehicles).toFixed(1)
              : '0'}{' '}
            visits avg
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Job Cards</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {report.kpis.totalJobCards.toLocaleString('en-US')}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Open {report.kpis.openCount.toLocaleString('en-US')} · Closed{' '}
            {report.kpis.closedCount.toLocaleString('en-US')}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Parts Issued (Matched)</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatQty(report.kpis.totalIssuedQty)}{' '}
            <span className="text-sm font-medium text-slate-500">pcs</span>
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {report.kpis.matchedJobCards.toLocaleString('en-US')} JCs ·{' '}
            {report.kpis.totalIssuedLines.toLocaleString('en-US')} lines
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Total Service Value</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatMoney(report.kpis.grandTotalAmt)}
          </div>
          <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Labour {formatMoney(report.kpis.totalLabourAmt)} · Spare{' '}
            {formatMoney(report.kpis.totalSpareAmt)}
          </div>
        </div>
      </div>
      )}

      {/* Sub-View: Fleet Customers Dashboard */}
      {subView === 'fleet' && (
        <FleetCustomersView
          fleetReport={fleetReport ?? null}
          isAdmin={isAdmin}
          isLoading={Boolean(isLoadingFleet)}
          onOpenSetup={onOpenSetup}
          onSelectVehicle={openVehicleDrawer}
          lastUpdatedAt={fleetUpdatedAt}
        />
      )}

      {/* Sub-View 1: Grouped Vehicles Registry */}
      {subView === 'vehicles' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-mono tabular-nums">
              Showing {visibleVehicles.length.toLocaleString('en-US')} of{' '}
              {filteredVehicles.length.toLocaleString('en-US')} vehicles
            </span>
            <div className="inline-flex items-center gap-1.5">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <select
                aria-label="Sort vehicles"
                value={vehicleSort}
                onChange={(e) => setVehicleSort(e.target.value as VehicleSort)}
                className="h-8 px-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1e40af]"
              >
                <option value="recent">Sort: Latest Visit</option>
                <option value="visits">Sort: Most Visits</option>
                <option value="spend">Sort: Highest Spend</option>
                <option value="parts">Sort: Most Parts Issued</option>
                <option value="km">Sort: Highest KM</option>
              </select>
            </div>
          </div>

          {filteredVehicles.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No vehicles match your search or filters.
            </div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-4 py-3">Veh. Reg. No / Model</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Chassis / Engine</th>
                      <th className="px-4 py-3 text-right">Visits</th>
                      <th className="px-4 py-3 text-right">Latest KM</th>
                      <th className="px-4 py-3 text-right">Issued Parts</th>
                      <th className="px-4 py-3 text-right">Total Amt</th>
                      <th className="px-4 py-3 text-right">Last Visit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                    {visibleVehicles.map((v) => (
                      <tr
                        key={v.vehicleKey}
                        onClick={() => openVehicleDrawer(v)}
                        className="hover:bg-blue-50/40 cursor-pointer transition-colors"
                      >
                        <td className="px-4 py-3">
                          <div className="font-mono font-semibold text-[#1e40af] whitespace-nowrap">
                            {v.vehRegNo || 'Unregistered'}
                          </div>
                          <div className="text-xs text-slate-500 truncate max-w-[200px]">
                            {v.model || '—'}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-slate-900 font-medium truncate max-w-[200px]">
                            {v.customerName || '—'}
                          </div>
                          {v.allCustomerNames.length > 1 && (
                            <div className="text-[11px] text-slate-500">
                              +{v.allCustomerNames.length - 1} more name(s)
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                          <div className="truncate max-w-[190px]">CH: {v.chassisNo || '—'}</div>
                          <div className="truncate max-w-[190px] text-slate-400">
                            EN: {v.engineNo || '—'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          <div className="font-semibold text-slate-900">{v.visitCount}</div>
                          <div className="text-[11px] text-slate-500">
                            {v.openCount > 0 ? `${v.openCount} open` : 'All closed'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatKm(v.latestKm)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-slate-900">
                            {v.totalIssuedLines > 0 ? `${formatQty(v.totalIssuedQty)} pcs` : '—'}
                          </div>
                          {v.totalIssuedLines > 0 && (
                            <div className="text-[11px] text-slate-500">
                              {v.totalIssuedLines} lines
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          {formatMoney(v.grandTotalAmt)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                          {v.lastVisitIso ? formatDisplayDate(v.lastVisitIso) : v.lastVisitDisplay || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile cards */}
              <div className="md:hidden divide-y divide-slate-100">
                {visibleVehicles.map((v) => (
                  <button
                    key={v.vehicleKey}
                    type="button"
                    onClick={() => openVehicleDrawer(v)}
                    className="w-full text-left p-4 hover:bg-slate-50 active:bg-slate-100 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-sm font-bold text-[#1e40af] truncate">
                          {v.vehRegNo || 'Unregistered'}
                        </div>
                        <div className="text-xs text-slate-600 truncate">
                          {v.model || '—'} · {v.customerName || '—'}
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-500">
                      <span>{v.visitCount} visits</span>
                      <span>{formatKm(v.latestKm)}</span>
                      {v.totalIssuedLines > 0 && <span>{formatQty(v.totalIssuedQty)} pcs</span>}
                      <span className="text-slate-900 font-semibold">
                        {formatMoney(v.grandTotalAmt)}
                      </span>
                    </div>
                    {(v.chassisNo || v.engineNo) && (
                      <div className="text-[11px] font-mono text-slate-400 truncate">
                        CH {v.chassisNo || '—'} · EN {v.engineNo || '—'}
                      </div>
                    )}
                  </button>
                ))}
              </div>

              {filteredVehicles.length > visibleCount && (
                <div className="p-4 border-t border-slate-100 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    Show {Math.min(PAGE_SIZE, filteredVehicles.length - visibleCount)} more vehicles
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Sub-View 2: All Job Cards Registry */}
      {subView === 'jobcards' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-mono tabular-nums">
              Showing {visibleJobCards.length.toLocaleString('en-US')} of{' '}
              {filteredJobCards.length.toLocaleString('en-US')} job cards
            </span>
            <div className="inline-flex items-center gap-1.5">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
              <select
                aria-label="Sort job cards"
                value={jobCardSort}
                onChange={(e) => setJobCardSort(e.target.value as JobCardSort)}
                className="h-8 px-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1e40af]"
              >
                <option value="recent">Sort: Latest Date</option>
                <option value="amount">Sort: Highest Amount</option>
                <option value="parts">Sort: Most Parts Issued</option>
                <option value="km">Sort: Highest KM</option>
                <option value="jc">Sort: Job Card No</option>
              </select>
            </div>
          </div>

          {filteredJobCards.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No job cards match your search or filters.
            </div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="px-3 py-2.5">Job Card / Date</th>
                      <th className="px-3 py-2.5">Vehicle / Model</th>
                      <th className="px-3 py-2.5">Customer</th>
                      <th className="px-3 py-2.5">Service / Floor</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">KM</th>
                      <th className="px-3 py-2.5 text-right">Issued Items</th>
                      <th className="px-3 py-2.5 text-right">Labour / Spare</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                    {visibleJobCards.map((jc) => (
                      <tr
                        key={jc.id}
                        onClick={() => openJobCardDrawer(jc)}
                        className="hover:bg-blue-50/40 cursor-pointer transition-colors"
                      >
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-mono font-semibold text-[#1e40af]">
                            {jc.jobCardNo || '—'}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500">
                            {jc.isoDate ? formatDisplayDate(jc.isoDate) : jc.jobDate || '—'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-mono text-slate-900 font-medium whitespace-nowrap">
                            {jc.vehRegNo || '—'}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[150px]">
                            {jc.model || '—'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="text-slate-900 truncate max-w-[150px]">
                            {jc.customerName || '—'}
                          </div>
                          {jc.chassisNo && (
                            <div className="text-[11px] font-mono text-slate-400 truncate max-w-[150px]">
                              CH: {jc.chassisNo}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="text-slate-800 truncate max-w-[120px]">
                            {jc.serviceType || '—'}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[120px]">
                            {jc.floorGroup || '—'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                          <div className={getCloseTone(jc.isClosed, jc.closeStatus)}>
                            {jc.closeStatus || 'Open'}
                          </div>
                          <div className={getBillTone(jc.isBilled, jc.billStatus)}>
                            {jc.billStatus || 'Unbilled'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                          {formatKm(jc.km)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {jc.issuedLineCount > 0 ? (
                            <>
                              <div className="font-semibold text-slate-900">
                                {jc.issuedLineCount} {jc.issuedLineCount === 1 ? 'item' : 'items'}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {formatQty(jc.issuedQtyTotal)} pcs
                              </div>
                            </>
                          ) : (
                            <span className="text-xs text-slate-400">No items</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900">
                            {formatMoney(jc.totalJobAmount)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            L {formatMoney(jc.labourAmt)} · S {formatMoney(jc.effectiveSpareAmt)}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile cards */}
              <div className="md:hidden divide-y divide-slate-100">
                {visibleJobCards.map((jc) => (
                  <button
                    key={jc.id}
                    type="button"
                    onClick={() => openJobCardDrawer(jc)}
                    className="w-full text-left p-4 hover:bg-slate-50 active:bg-slate-100 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-sm font-bold text-[#1e40af] truncate">
                          {jc.jobCardNo || '—'}
                        </div>
                        <div className="text-xs text-slate-700 truncate">
                          {jc.vehRegNo || '—'} · {jc.model || '—'}
                        </div>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                        {jc.isoDate ? formatDisplayDate(jc.isoDate) : jc.jobDate || '—'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 truncate">
                      {jc.customerName || '—'} · {jc.serviceType || '—'}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono tabular-nums">
                      <span className={getCloseTone(jc.isClosed, jc.closeStatus)}>
                        {jc.closeStatus || 'Open'}
                      </span>
                      <span className={getBillTone(jc.isBilled, jc.billStatus)}>
                        {jc.billStatus || 'Unbilled'}
                      </span>
                      <span className="text-slate-500">{jc.issuedLineCount} items</span>
                      <span className="text-slate-900 font-semibold">
                        {formatMoney(jc.totalJobAmount)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>

              {filteredJobCards.length > visibleCount && (
                <div className="p-4 border-t border-slate-100 text-center">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    Show {Math.min(PAGE_SIZE, filteredJobCards.length - visibleCount)} more job cards
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Sub-View 3: Fleet & Service Breakdown Analytics */}
      {subView === 'analytics' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <BarBreakdownCard
              title="Top Vehicle Models"
              items={report.facets.models}
              total={report.kpis.totalJobCards}
              onSelect={(v) => applyFacetAndSwitch(setModelFilter, v)}
            />
            <BarBreakdownCard
              title="Service Types"
              items={report.facets.serviceTypes}
              total={report.kpis.totalJobCards}
              onSelect={(v) => applyFacetAndSwitch(setServiceFilter, v)}
            />
            <BarBreakdownCard
              title="Floor Groups"
              items={report.facets.floorGroups}
              total={report.kpis.totalJobCards}
              onSelect={(v) => applyFacetAndSwitch(setFloorFilter, v)}
            />
            <BarBreakdownCard
              title="Close & Bill Status"
              items={[
                ...report.facets.closeStatuses.map((c) => ({
                  ...c,
                  value: `Close: ${c.value}`,
                })),
                ...report.facets.billStatuses.map((b) => ({
                  ...b,
                  value: `Bill: ${b.value}`,
                })),
              ]}
              total={report.kpis.totalJobCards}
            />
          </div>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Highest-Spend Vehicles
              </h3>
              <span className="text-xs text-slate-500">Click a vehicle for full history</span>
            </div>
            <div className="divide-y divide-slate-100">
              {topSpendVehicles.map((v, idx) => (
                <button
                  key={v.vehicleKey}
                  type="button"
                  onClick={() => openVehicleDrawer(v)}
                  className="w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-blue-50/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-5 text-xs font-mono tabular-nums text-slate-400 shrink-0">
                      {idx + 1}.
                    </span>
                    <div className="min-w-0">
                      <div className="font-mono text-sm font-semibold text-[#1e40af] truncate">
                        {v.vehRegNo || 'Unregistered'}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {v.model || '—'} · {v.customerName || '—'} · {v.visitCount} visits
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="text-sm font-semibold text-slate-900">
                      {formatMoney(v.grandTotalAmt)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {formatQty(v.totalIssuedQty)} pcs issued
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Interactive Slide-Over Detail Drawer (Vehicle Profile OR Job Card Parts) */}
      {(selectedVehicle || selectedJobCard) && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
          role="dialog"
          aria-modal="true"
          onClick={() => {
            setSelectedVehicleKey(null);
            setSelectedJobCardId(null);
          }}
        >
          <div
            ref={detailDrawerRef}
            {...detailDrawerSwipeHandlers}
            className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            {selectedVehicle && (
              <>
                <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-white">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-lg font-bold font-mono text-slate-900 truncate">
                        {selectedVehicle.vehRegNo || 'Unregistered Vehicle'}
                      </h2>
                      <CopyButton value={selectedVehicle.vehRegNo} label="Registration No" />
                    </div>
                    <div className="mt-1 space-y-0.5 text-xs">
                      <div className="font-medium text-slate-700">
                        {selectedVehicle.model || '—'}
                      </div>
                      <div className="text-slate-500 break-words">
                        {selectedVehicle.customerName || '—'}
                      </div>
                      {fleetReport?.vehicleKeyToFleet.get(selectedVehicle.vehicleKey) && (
                        <div className="text-[#1e40af] font-medium">
                          Fleet: {fleetReport.vehicleKeyToFleet.get(selectedVehicle.vehicleKey)}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        triggerCsvDownload(
                          `vehicle-${(selectedVehicle.vehRegNo || 'record').replace(/[^a-zA-Z0-9_-]+/g, '_')}.csv`,
                          buildJobCardsWithPartsCsv(selectedVehicle.jobCards)
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedVehicleKey(null)}
                      aria-label="Close details"
                      className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                    >
                      <X className="w-5 h-5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-[#f6f8fa]">
                  {/* Vehicle Spec Grid */}
                  <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-xs">
                    <div>
                      <div className="text-slate-400">Chassis No</div>
                      <div className="font-mono text-slate-900 font-medium flex items-center gap-1 mt-0.5 break-all">
                        {selectedVehicle.chassisNo || '—'}
                        <CopyButton value={selectedVehicle.chassisNo} label="Chassis No" />
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Engine No</div>
                      <div className="font-mono text-slate-900 font-medium flex items-center gap-1 mt-0.5 break-all">
                        {selectedVehicle.engineNo || '—'}
                        <CopyButton value={selectedVehicle.engineNo} label="Engine No" />
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Latest / Max KM</div>
                      <div className="font-mono tabular-nums text-slate-900 font-medium mt-0.5">
                        {formatKm(selectedVehicle.latestKm)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Service Visits</div>
                      <div className="font-mono tabular-nums text-slate-900 font-medium mt-0.5">
                        {selectedVehicle.visitCount} total · {selectedVehicle.openCount} open ·{' '}
                        {selectedVehicle.closedCount} closed
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">First → Last Visit</div>
                      <div className="font-mono tabular-nums text-slate-900 font-medium mt-0.5">
                        {selectedVehicle.firstVisitIso
                          ? formatDisplayDate(selectedVehicle.firstVisitIso)
                          : '—'}{' '}
                        →{' '}
                        {selectedVehicle.lastVisitIso
                          ? formatDisplayDate(selectedVehicle.lastVisitIso)
                          : selectedVehicle.lastVisitDisplay || '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Floor Group(s)</div>
                      <div className="text-slate-900 font-medium mt-0.5">
                        {selectedVehicle.floorGroups.join(', ') || '—'}
                      </div>
                    </div>
                  </div>

                  {/* Financial Totals */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-white border border-slate-200 rounded-xl p-3">
                      <div className="text-[11px] text-slate-500">Labour Amt</div>
                      <div className="font-mono tabular-nums text-sm font-bold text-slate-900 mt-0.5">
                        {formatMoney(selectedVehicle.totalLabourAmt)}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-3">
                      <div className="text-[11px] text-slate-500">Spare Amt</div>
                      <div className="font-mono tabular-nums text-sm font-bold text-slate-900 mt-0.5">
                        {formatMoney(selectedVehicle.totalSpareAmt)}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-3">
                      <div className="text-[11px] text-slate-500">Issued Qty</div>
                      <div className="font-mono tabular-nums text-sm font-bold text-slate-900 mt-0.5">
                        {formatQty(selectedVehicle.totalIssuedQty)} pcs
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200 rounded-xl p-3">
                      <div className="text-[11px] text-slate-500">Grand Total</div>
                      <div className="font-mono tabular-nums text-sm font-bold text-[#1e40af] mt-0.5">
                        {formatMoney(selectedVehicle.grandTotalAmt)}
                      </div>
                    </div>
                  </div>

                  {/* Drawer Sub-tabs */}
                  <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
                    <button
                      type="button"
                      onClick={() => setDrawerTab('history')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                        drawerTab === 'history'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Service History ({selectedVehicle.jobCards.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrawerTab('parts')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                        drawerTab === 'parts'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      All Parts Issued ({selectedVehicle.allIssuedParts.length})
                    </button>
                  </div>

                  {drawerTab === 'history' && (
                    <div className="space-y-2.5">
                      {selectedVehicle.jobCards.map((jc) => {
                        const expanded = expandedJcIds.has(jc.id);
                        return (
                          <div
                            key={jc.id}
                            className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => toggleExpandJc(jc.id)}
                              className="w-full px-4 py-3 flex items-start justify-between gap-3 text-left hover:bg-slate-50 cursor-pointer"
                            >
                              <div className="flex items-start gap-2 min-w-0">
                                {expanded ? (
                                  <ChevronDown className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                                ) : (
                                  <ChevronRight className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                                )}
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-x-2 text-xs">
                                    <span className="font-mono font-bold text-[#1e40af]">
                                      {jc.jobCardNo}
                                    </span>
                                    <span className="font-mono tabular-nums text-slate-500">
                                      {jc.isoDate ? formatDisplayDate(jc.isoDate) : jc.jobDate || '—'}
                                    </span>
                                    <span className={getCloseTone(jc.isClosed, jc.closeStatus)}>
                                      {jc.closeStatus || 'Open'}
                                    </span>
                                    <span className={getBillTone(jc.isBilled, jc.billStatus)}>
                                      {jc.billStatus || 'Unbilled'}
                                    </span>
                                  </div>
                                  <div className="text-xs text-slate-600 mt-0.5">
                                    {jc.serviceType || '—'} · {jc.floorGroup || '—'} ·{' '}
                                    {formatKm(jc.km)}
                                  </div>
                                </div>
                              </div>
                              <div className="text-right font-mono tabular-nums shrink-0">
                                <div className="text-xs font-bold text-slate-900">
                                  {formatMoney(jc.totalJobAmount)}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {jc.issuedLineCount} items
                                </div>
                              </div>
                            </button>

                            {expanded && (
                              <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3 space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
                                  <span>
                                    Labour {formatMoney(jc.labourAmt)} · Spare{' '}
                                    {formatMoney(jc.effectiveSpareAmt)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => openJobCardDrawer(jc)}
                                    className="font-sans font-medium text-[#1e40af] hover:underline cursor-pointer"
                                  >
                                    Open full Job Card
                                  </button>
                                </div>

                                {(() => {
                                  const visitItems = jc.issuedItems.filter(
                                    (it) =>
                                      it.qty > 0 &&
                                      (sourceFilter === 'ALL' || it.itemSourceType === sourceFilter)
                                  );
                                  if (visitItems.length === 0) {
                                    return (
                                      <p className="text-xs text-slate-500 py-2">
                                        {jc.issuedItems.length === 0
                                          ? 'No issued items matched this Job Card No in Issue Report.'
                                          : `No ${sourceFilter} Items in this job card.`}
                                      </p>
                                    );
                                  }
                                  const visitSegment = getDefaultPriceSegmentForModel(
                                    jc.model,
                                    jc.serviceType,
                                    visitItems[0]?.issueType
                                  );
                                  return (
                                    <div className="overflow-x-auto bg-white border border-slate-200 rounded-lg">
                                      <table className="w-full text-left text-xs border-collapse">
                                        <thead>
                                          <tr className="border-b border-slate-100 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                            <th className="px-3 py-2">Item</th>
                                            <th className="px-3 py-2">FP / LP</th>
                                            <th className="px-3 py-2 text-right">Qty</th>
                                            <th className="px-3 py-2 text-right">
                                              Amt ({PRICE_SEGMENT_LABELS[visitSegment]})
                                            </th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                          {visitItems.map((it, idx) => {
                                            const itemSeg = getDefaultPriceSegmentForModel(
                                              jc.model,
                                              jc.serviceType,
                                              it.issueType
                                            );
                                            const priced = getItemPriceForSegment(it, itemSeg);
                                            return (
                                              <tr key={`${it.itemCode}_${idx}`}>
                                                <td className="px-3 py-2">
                                                  <div className="font-mono font-medium text-slate-900">
                                                    {it.itemCode}
                                                  </div>
                                                  <div className="text-[11px] text-slate-500 line-clamp-1">
                                                    {it.description || '—'}
                                                  </div>
                                                </td>
                                                <td className="px-3 py-2 text-[11px] whitespace-nowrap">
                                                  <div className="font-medium text-slate-700">
                                                    {getSourceTypeLabel(it)}
                                                  </div>
                                                  {it.issueType && (
                                                    <div className="text-slate-400">{it.issueType}</div>
                                                  )}
                                                </td>
                                                <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                                                  {formatQty(it.qty)}
                                                </td>
                                                <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                                                  <div>{formatMoney(priced.amount)}</div>
                                                  {priced.source !== itemSeg && (
                                                    <div className="text-[10px] text-amber-700">
                                                      {getPriceSourceShortLabel(priced.source)}
                                                    </div>
                                                  )}
                                                </td>
                                              </tr>
                                            );
                                          })}
                                        </tbody>
                                      </table>
                                    </div>
                                  );
                                })()}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {drawerTab === 'parts' && (() => {
                    const visibleParts = selectedVehicle.allIssuedParts.filter(
                      (p) =>
                        p.totalQty > 0 &&
                        (sourceFilter === 'ALL' || p.itemSourceType === sourceFilter)
                    );
                    const getPartAmt = (p: (typeof visibleParts)[number]) =>
                      priceSegment === 'pts'
                        ? p.totalPtsAmount
                        : priceSegment === 'otc'
                        ? p.totalOtcAmount
                        : p.totalMrpAmount;
                    const fpPartsCount = selectedVehicle.allIssuedParts.filter(
                      (p) => p.itemSourceType === 'FP'
                    ).length;
                    const lpPartsCount = selectedVehicle.allIssuedParts.filter(
                      (p) => p.itemSourceType === 'LP'
                    ).length;
                    const sumQty = visibleParts.reduce((s, p) => s + p.totalQty, 0);
                    const sumAmt = visibleParts.reduce((s, p) => s + getPartAmt(p), 0);

                    return (
                      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
                          <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md text-[11px] font-medium">
                            {([
                              { id: 'ALL', label: `All (${selectedVehicle.allIssuedParts.length})` },
                              { id: 'FP', label: `FP (${fpPartsCount})` },
                              { id: 'LP', label: `LP (${lpPartsCount})` },
                            ] as const).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => setSourceFilter(opt.id)}
                                className={`px-2 py-1 rounded transition-colors cursor-pointer whitespace-nowrap ${
                                  sourceFilter === opt.id
                                    ? 'bg-white text-slate-900 shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                          <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-md text-[11px] font-medium">
                            {(['pts', 'mrp', 'otc'] as InventoryPriceSegment[]).map((seg) => (
                              <button
                                key={seg}
                                type="button"
                                onClick={() => setPriceSegment(seg)}
                                className={`px-2 py-1 rounded transition-colors cursor-pointer whitespace-nowrap ${
                                  priceSegment === seg
                                    ? 'bg-white text-[#1e40af] shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                {PRICE_SEGMENT_LABELS[seg]}
                              </button>
                            ))}
                          </div>
                        </div>

                        {visibleParts.length === 0 ? (
                          <div className="p-8 text-center text-xs text-slate-500">
                            <Wrench className="w-6 h-6 text-slate-300 mx-auto mb-2" aria-hidden="true" />
                            {selectedVehicle.allIssuedParts.length === 0
                              ? "No parts matched this vehicle's job cards in Issue Report."
                              : `No ${sourceFilter} Items matched this vehicle.`}
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                              <thead>
                                <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                  <th className="px-3 py-2.5">Item Code / Description</th>
                                  <th className="px-3 py-2.5">Group / FP-LP</th>
                                  <th className="px-3 py-2.5 text-right">Visits</th>
                                  <th className="px-3 py-2.5 text-right">Total Qty</th>
                                  <th className="px-3 py-2.5 text-right">
                                    Amt ({PRICE_SEGMENT_LABELS[priceSegment]})
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {visibleParts.map((p) => (
                                  <tr key={p.normalizedCode || p.itemCode}>
                                    <td className="px-3 py-2.5">
                                      <div className="font-mono font-medium text-slate-900">
                                        {p.itemCode}
                                      </div>
                                      <div className="text-[11px] text-slate-500">
                                        {p.description || '—'}
                                      </div>
                                    </td>
                                    <td className="px-3 py-2.5 text-[11px] whitespace-nowrap">
                                      <div className="text-slate-700 font-medium">
                                        {p.itemSourceType ? `${p.itemSourceType} Items` : p.purchaseType || '—'}
                                      </div>
                                      <div className="text-slate-400">{p.group || '—'}</div>
                                    </td>
                                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">
                                      {p.visitCount}
                                    </td>
                                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                                      {formatQty(p.totalQty)}
                                    </td>
                                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                                      {formatMoney(getPartAmt(p))}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                              <tfoot>
                                <tr className="border-t border-slate-200 bg-slate-50 font-semibold font-mono tabular-nums">
                                  <td colSpan={3} className="px-3 py-2.5 text-slate-700 font-sans">
                                    Total ({PRICE_SEGMENT_LABELS[priceSegment]})
                                  </td>
                                  <td className="px-3 py-2.5 text-right text-slate-900">
                                    {formatQty(sumQty)}
                                  </td>
                                  <td className="px-3 py-2.5 text-right text-[#1e40af]">
                                    {formatMoney(sumAmt)}
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </>
            )}

            {/* Single Job Card Detail Mode */}
            {selectedJobCard && (() => {
              const parentVehicle = vehicleByKey.get(selectedJobCard.vehicleKey);
              return (
                <>
                  <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-white">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h2 className="text-lg font-bold font-mono text-slate-900 truncate">
                          {selectedJobCard.jobCardNo || 'Job Card'}
                        </h2>
                        <CopyButton value={selectedJobCard.jobCardNo} label="Job Card No" />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 mt-0.5">
                        <span className="font-mono tabular-nums">
                          {selectedJobCard.isoDate
                            ? formatDisplayDate(selectedJobCard.isoDate)
                            : selectedJobCard.jobDate || '—'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={getCloseTone(selectedJobCard.isClosed, selectedJobCard.closeStatus)}>
                          {selectedJobCard.closeStatus || 'Open'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={getBillTone(selectedJobCard.isBilled, selectedJobCard.billStatus)}>
                          {selectedJobCard.billStatus || 'Unbilled'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          triggerCsvDownload(
                            `jobcard-${selectedJobCard.jobCardNo.replace(/[^a-zA-Z0-9_-]+/g, '_')}.csv`,
                            buildJobCardsWithPartsCsv([selectedJobCard])
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedJobCardId(null)}
                        aria-label="Close details"
                        className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                      >
                        <X className="w-5 h-5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-[#f6f8fa]">
                    {parentVehicle && (
                      <button
                        type="button"
                        onClick={() => openVehicleDrawer(parentVehicle)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1e40af] hover:underline cursor-pointer"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        View full history for {parentVehicle.vehRegNo || 'this vehicle'} (
                        {parentVehicle.visitCount} {parentVehicle.visitCount === 1 ? 'visit' : 'visits'})
                      </button>
                    )}

                    {/* All 15 Job Card Details */}
                    <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-xs">
                      <div>
                        <div className="text-slate-400">Veh. Reg. No</div>
                        <div className="font-mono font-semibold text-slate-900 flex items-center gap-1 mt-0.5">
                          {selectedJobCard.vehRegNo || '—'}
                          <CopyButton value={selectedJobCard.vehRegNo} label="Veh. Reg. No" />
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Model</div>
                        <div className="font-medium text-slate-900 mt-0.5">
                          {selectedJobCard.model || '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Customer Name</div>
                        <div className="font-medium text-slate-900 mt-0.5">
                          {selectedJobCard.customerName || '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Service Type</div>
                        <div className="font-medium text-slate-900 mt-0.5">
                          {selectedJobCard.serviceType || '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Chassis No</div>
                        <div className="font-mono text-slate-900 flex items-center gap-1 mt-0.5 break-all">
                          {selectedJobCard.chassisNo || '—'}
                          <CopyButton value={selectedJobCard.chassisNo} label="Chassis No" />
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Engine No</div>
                        <div className="font-mono text-slate-900 flex items-center gap-1 mt-0.5 break-all">
                          {selectedJobCard.engineNo || '—'}
                          <CopyButton value={selectedJobCard.engineNo} label="Engine No" />
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">KM Reading</div>
                        <div className="font-mono tabular-nums text-slate-900 mt-0.5">
                          {formatKm(selectedJobCard.km)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Floor Group</div>
                        <div className="text-slate-900 mt-0.5">
                          {selectedJobCard.floorGroup || '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Labour Amt</div>
                        <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                          {formatMoney(selectedJobCard.labourAmt)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Spare Amt</div>
                        <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                          {formatMoney(selectedJobCard.effectiveSpareAmt)}
                          {selectedJobCard.spareAmt === 0 && selectedJobCard.issuedAmountTotal > 0 && (
                            <span className="ml-1 font-normal text-slate-400">(from issues)</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Issued Items Table from Issue Report (Current Stock actual prices + FP/LP separation) */}
                    {(() => {
                      const allPositiveItems = selectedJobCard.issuedItems.filter((it) => it.qty > 0);
                      const fpItems = allPositiveItems.filter((it) => it.itemSourceType === 'FP');
                      const lpItems = allPositiveItems.filter((it) => it.itemSourceType === 'LP');
                      const visibleItems =
                        sourceFilter === 'ALL'
                          ? allPositiveItems
                          : sourceFilter === 'FP'
                          ? fpItems
                          : lpItems;

                      const sumForList = (list: VehicleIssuedItem[]) =>
                        list.reduce(
                          (acc, it) => {
                            const priced = getItemPriceForSegment(it, priceSegment);
                            acc.qty += it.qty;
                            acc.amt += priced.amount;
                            return acc;
                          },
                          { qty: 0, amt: 0 }
                        );

                      const visibleTotals = sumForList(visibleItems);
                      const fpTotals = sumForList(fpItems);
                      const lpTotals = sumForList(lpItems);

                      return (
                        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                          <div className="px-4 py-3 border-b border-slate-100 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                                <FileSpreadsheet className="w-4 h-4 text-[#1e40af]" aria-hidden="true" />
                                Issued Items ({visibleItems.length})
                              </h3>
                              <span className="text-xs font-mono tabular-nums text-slate-500">
                                {formatQty(visibleTotals.qty)} pcs ·{' '}
                                <span className="font-semibold text-slate-800">
                                  {formatMoney(visibleTotals.amt)}
                                </span>
                              </span>
                            </div>

                            {allPositiveItems.length > 0 && (
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md text-[11px] font-medium">
                                  {([
                                    { id: 'ALL', label: `All (${allPositiveItems.length})` },
                                    { id: 'FP', label: `FP Items (${fpItems.length})` },
                                    { id: 'LP', label: `LP Items (${lpItems.length})` },
                                  ] as const).map((opt) => (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => setSourceFilter(opt.id)}
                                      className={`px-2 py-1 rounded transition-colors cursor-pointer whitespace-nowrap ${
                                        sourceFilter === opt.id
                                          ? 'bg-white text-slate-900 shadow-xs'
                                          : 'text-slate-600 hover:text-slate-900'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>

                                <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md text-[11px] font-medium">
                                  {(['pts', 'mrp', 'otc'] as InventoryPriceSegment[]).map((seg) => (
                                    <button
                                      key={seg}
                                      type="button"
                                      onClick={() => setPriceSegment(seg)}
                                      className={`px-2 py-1 rounded transition-colors cursor-pointer whitespace-nowrap ${
                                        priceSegment === seg
                                          ? 'bg-white text-[#1e40af] shadow-xs'
                                          : 'text-slate-600 hover:text-slate-900'
                                      }`}
                                    >
                                      {PRICE_SEGMENT_LABELS[seg]}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>

                          {allPositiveItems.length === 0 ? (
                            <div className="p-6 text-center text-xs text-slate-600 space-y-2.5">
                              <div className="font-medium text-slate-800">
                                No issued items (qty &gt; 0) matched Job Card{' '}
                                <span className="font-mono font-semibold text-slate-900">
                                  {selectedJobCard.jobCardNo}
                                </span>{' '}
                                in {report.issueDiagnostics.issueTabName}.
                              </div>
                              {selectedJobCard.spareAmt > 0 && (
                                <p className="text-slate-500 max-w-md mx-auto leading-relaxed">
                                  All Open JobCard lists Spare Amt{' '}
                                  <span className="font-mono tabular-nums font-semibold text-slate-800">
                                    {formatMoney(selectedJobCard.spareAmt)}
                                  </span>
                                  , which is not yet present in the loaded {report.issueDiagnostics.issueTabName} (
                                  <span className="font-mono tabular-nums">
                                    {report.issueDiagnostics.totalIssueRows.toLocaleString('en-US')}
                                  </span>{' '}
                                  rows ·{' '}
                                  <span className="font-mono tabular-nums">
                                    {report.issueDiagnostics.matchedIssueRows.toLocaleString('en-US')}
                                  </span>{' '}
                                  matched
                                  {report.issueDiagnostics.issueMaxIso
                                    ? ` · latest ${formatDisplayDate(report.issueDiagnostics.issueMaxIso)}`
                                    : ''}
                                  ).
                                  {selectedJobCard.isoDate &&
                                  report.issueDiagnostics.issueMaxIso &&
                                  selectedJobCard.isoDate > report.issueDiagnostics.issueMaxIso
                                    ? ` This job card (${formatDisplayDate(selectedJobCard.isoDate)}) is newer than the latest Issue Report date.`
                                    : ' Refresh your sheet after updating the Issue Report tab to pull these items.'}
                                </p>
                              )}
                              {parentVehicle && parentVehicle.allIssuedParts.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    openVehicleDrawer(parentVehicle);
                                    setDrawerTab('parts');
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1e40af] bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
                                >
                                  <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                                  View {parentVehicle.allIssuedParts.length} issued{' '}
                                  {parentVehicle.allIssuedParts.length === 1 ? 'part' : 'parts'} from{' '}
                                  {parentVehicle.vehRegNo || 'this vehicle'}&apos;s other visits
                                </button>
                              )}
                            </div>
                          ) : visibleItems.length === 0 ? (
                            <div className="p-6 text-center text-xs text-slate-500">
                              No {sourceFilter} Items were issued on this job card.
                            </div>
                          ) : (
                            <div className="overflow-x-auto">
                              <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                  <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                    <th className="px-3 py-2.5">Item Code / Description</th>
                                    <th className="px-3 py-2.5">Group / FP-LP</th>
                                    <th className="px-3 py-2.5 text-right">Qty</th>
                                    <th className="px-3 py-2.5 text-right">
                                      Rate ({PRICE_SEGMENT_LABELS[priceSegment]})
                                    </th>
                                    <th className="px-3 py-2.5 text-right">Amount</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {visibleItems.map((it, idx) => {
                                    const priced = getItemPriceForSegment(it, priceSegment);
                                    return (
                                      <tr key={`${it.itemCode}_${idx}`}>
                                        <td className="px-3 py-2.5">
                                          <div className="flex items-baseline gap-2">
                                            <span className="font-mono font-medium text-slate-900">
                                              {it.itemCode}
                                            </span>
                                            {it.isoDate && (
                                              <span className="text-[10px] font-mono tabular-nums text-slate-400">
                                                {formatDisplayDate(it.isoDate)}
                                              </span>
                                            )}
                                          </div>
                                          <div className="text-[11px] text-slate-500">
                                            {it.description || '—'}
                                          </div>
                                        </td>
                                        <td className="px-3 py-2.5 text-[11px] text-slate-600">
                                          <div className="font-medium text-slate-800">
                                            {getSourceTypeLabel(it)}
                                          </div>
                                          <div className="text-slate-400">
                                            {[it.group, it.issueType].filter(Boolean).join(' · ') || '—'}
                                          </div>
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                                          {formatQty(it.qty)}
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                                          <div>{formatMoney(priced.rate)}</div>
                                          {priced.source !== priceSegment && (
                                            <div className="text-[10px] text-amber-700">
                                              {getPriceSourceShortLabel(priced.source)}
                                            </div>
                                          )}
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                                          {formatMoney(priced.amount)}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                                <tfoot>
                                  {sourceFilter === 'ALL' && fpItems.length > 0 && lpItems.length > 0 && (
                                    <>
                                      <tr className="border-t border-slate-200 bg-slate-50/70 text-[11px] font-mono tabular-nums text-slate-600">
                                        <td colSpan={2} className="px-3 py-1.5 font-sans font-medium">
                                          FP Items Subtotal ({fpItems.length})
                                        </td>
                                        <td className="px-3 py-1.5 text-right">
                                          {formatQty(fpTotals.qty)}
                                        </td>
                                        <td className="px-3 py-1.5" />
                                        <td className="px-3 py-1.5 text-right">
                                          {formatMoney(fpTotals.amt)}
                                        </td>
                                      </tr>
                                      <tr className="bg-slate-50/70 text-[11px] font-mono tabular-nums text-slate-600">
                                        <td colSpan={2} className="px-3 py-1.5 font-sans font-medium">
                                          LP Items Subtotal ({lpItems.length})
                                        </td>
                                        <td className="px-3 py-1.5 text-right">
                                          {formatQty(lpTotals.qty)}
                                        </td>
                                        <td className="px-3 py-1.5" />
                                        <td className="px-3 py-1.5 text-right">
                                          {formatMoney(lpTotals.amt)}
                                        </td>
                                      </tr>
                                    </>
                                  )}
                                  <tr className="border-t border-slate-200 bg-slate-50 font-semibold font-mono tabular-nums">
                                    <td colSpan={2} className="px-3 py-2.5 text-slate-700 font-sans">
                                      Total ({PRICE_SEGMENT_LABELS[priceSegment]})
                                    </td>
                                    <td className="px-3 py-2.5 text-right text-slate-900">
                                      {formatQty(visibleTotals.qty)}
                                    </td>
                                    <td className="px-3 py-2.5" />
                                    <td className="px-3 py-2.5 text-right text-[#1e40af]">
                                      {formatMoney(visibleTotals.amt)}
                                    </td>
                                  </tr>
                                </tfoot>
                              </table>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
