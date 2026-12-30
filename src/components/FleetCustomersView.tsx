import { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Building2,
  Check,
  Copy,
  Download,
  Mail,
  MapPin,
  Phone,
  Search,
  User,
  X,
} from 'lucide-react';
import { useDrawerBackAndSwipe } from '../hooks/useMobileGestures';
import type {
  FleetCompanySummary,
  FleetReport,
} from '../utils/fleetEngine';
import { buildFleetCsv } from '../utils/fleetEngine';
import type { VehicleProfile } from '../utils/vehicleEngine';
import { formatMoney } from '../utils/vehicleEngine';
import { formatDisplayDate, triggerCsvDownload } from '../utils/reportEngine';

type FleetDisplayMode = 'companies' | 'rows';
type ActivityFilter = 'ALL' | 'VISITED' | 'OPEN_JC' | 'NOT_VISITED';
type FleetSort = 'spend' | 'visits' | 'size' | 'recent' | 'name';

interface FleetCustomersViewProps {
  fleetReport: FleetReport | null;
  isAdmin: boolean;
  isLoading: boolean;
  onOpenSetup?: () => void;
  onSelectVehicle: (vehicle: VehicleProfile) => void;
  lastUpdatedAt?: Date | null;
}

function CopyIconButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;
  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };
  return (
    <button
      type="button"
      onClick={(e) => void handleCopy(e)}
      aria-label={`Copy ${label}`}
      title={`Copy ${label}`}
      className="inline-flex items-center justify-center p-0.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
    >
      {copied ? (
        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
      ) : (
        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
      )}
    </button>
  );
}

function getStatusTone(status: string): string {
  const s = status.trim().toLowerCase();
  if (!s) return 'text-slate-500';
  if (s.includes('inactive') || s.includes('hold') || s.includes('block') || s.includes('closed') || s.includes('suspend')) {
    return 'text-red-700 font-medium';
  }
  if (s.includes('pending') || s.includes('trial') || s.includes('expir')) {
    return 'text-amber-800 font-medium';
  }
  return 'text-emerald-700 font-medium';
}

export function FleetCustomersView({
  fleetReport,
  isAdmin,
  isLoading,
  onOpenSetup,
  onSelectVehicle,
  lastUpdatedAt,
}: FleetCustomersViewProps) {
  const [displayMode, setDisplayMode] = useState<FleetDisplayMode>('companies');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('ALL');
  const [sortBy, setSortBy] = useState<FleetSort>('spend');
  const [selectedCompanyKey, setSelectedCompanyKey] = useState<string | null>(null);

  const selectedCompany = useMemo(() => {
    if (!fleetReport || !selectedCompanyKey) return null;
    return fleetReport.companies.find((c) => c.key === selectedCompanyKey) ?? null;
  }, [fleetReport, selectedCompanyKey]);

  const setSelectedCompany = (company: FleetCompanySummary | null) => {
    setSelectedCompanyKey(company ? company.key : null);
  };
  const { panelRef: fleetDrawerRef, swipeHandlers: fleetDrawerSwipeHandlers } =
    useDrawerBackAndSwipe(
      Boolean(selectedCompanyKey),
      () => setSelectedCompanyKey(null),
      'fleet-company-drawer'
    );

  const filteredCompanies = useMemo(() => {
    if (!fleetReport) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = fleetReport.companies.filter((c) => {
      if (categoryFilter !== 'ALL' && (c.category || 'Uncategorized') !== categoryFilter) {
        return false;
      }
      if (statusFilter !== 'ALL' && (c.status || 'Active') !== statusFilter) {
        return false;
      }
      if (activityFilter === 'VISITED' && c.totalVisits <= 0) return false;
      if (activityFilter === 'OPEN_JC' && c.openJobCards <= 0) return false;
      if (activityFilter === 'NOT_VISITED' && c.totalVisits > 0) return false;

      if (q) {
        const extraVals = Object.values(c.extra).join(' ');
        const regVals = c.rows.map((r) => `${r.vehRegNo} ${r.chassisNo} ${r.model}`).join(' ');
        const matchedVals = c.matchedVehicles
          .map((v) => `${v.vehRegNo} ${v.chassisNo} ${v.model}`)
          .join(' ');
        const hay = `${c.customerName} ${c.contactPerson} ${c.phone} ${c.email} ${c.address} ${c.category} ${c.status} ${c.notes} ${extraVals} ${regVals} ${matchedVals}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'visits') {
        if (b.totalVisits !== a.totalVisits) return b.totalVisits - a.totalVisits;
        return b.totalSpendAmt - a.totalSpendAmt;
      }
      if (sortBy === 'size') {
        if (b.declaredFleetSize !== a.declaredFleetSize) {
          return b.declaredFleetSize - a.declaredFleetSize;
        }
        return b.totalVisits - a.totalVisits;
      }
      if (sortBy === 'recent') {
        return (b.lastVisitIso || '').localeCompare(a.lastVisitIso || '');
      }
      if (sortBy === 'name') {
        return a.customerName.localeCompare(b.customerName);
      }
      if (b.totalSpendAmt !== a.totalSpendAmt) return b.totalSpendAmt - a.totalSpendAmt;
      if (b.totalVisits !== a.totalVisits) return b.totalVisits - a.totalVisits;
      return b.declaredFleetSize - a.declaredFleetSize;
    });
    return sorted;
  }, [fleetReport, searchQuery, categoryFilter, statusFilter, activityFilter, sortBy]);

  const filteredRows = useMemo(() => {
    if (!fleetReport) return [];
    const q = searchQuery.trim().toLowerCase();
    return fleetReport.rows.filter((r) => {
      if (categoryFilter !== 'ALL' && (r.category || 'Uncategorized') !== categoryFilter) {
        return false;
      }
      if (statusFilter !== 'ALL' && (r.status || 'Active') !== statusFilter) {
        return false;
      }
      const matchedVehicle = fleetReport.rowToMatchedVehicle.get(r.id);
      if (activityFilter === 'VISITED' && !matchedVehicle) return false;
      if (
        activityFilter === 'OPEN_JC' &&
        (!matchedVehicle || matchedVehicle.openCount <= 0)
      ) {
        return false;
      }
      if (activityFilter === 'NOT_VISITED' && matchedVehicle) return false;
      if (q) {
        const extraVals = Object.values(r.extra).join(' ');
        const hay = `${r.customerName} ${r.vehRegNo} ${r.chassisNo} ${r.engineNo} ${r.model} ${r.contactPerson} ${r.phone} ${r.email} ${r.address} ${r.category} ${r.status} ${r.notes} ${extraVals}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [fleetReport, searchQuery, categoryFilter, statusFilter, activityFilter]);

  const topBySpend = useMemo(() => {
    if (!fleetReport) return [];
    return [...fleetReport.companies]
      .sort((a, b) => {
        if (b.totalSpendAmt !== a.totalSpendAmt) return b.totalSpendAmt - a.totalSpendAmt;
        if (b.totalVisits !== a.totalVisits) return b.totalVisits - a.totalVisits;
        return b.declaredFleetSize - a.declaredFleetSize;
      })
      .slice(0, 6);
  }, [fleetReport]);

  const maxBarMetric = useMemo(() => {
    if (topBySpend.length === 0) return 1;
    const anySpend = topBySpend.some((c) => c.totalSpendAmt > 0);
    if (anySpend) return Math.max(...topBySpend.map((c) => c.totalSpendAmt), 1);
    return Math.max(...topBySpend.map((c) => Math.max(c.totalVisits, c.declaredFleetSize)), 1);
  }, [topBySpend]);

  const handleExportCsv = () => {
    if (!fleetReport) return;
    const csv = buildFleetCsv(filteredCompanies, fleetReport.extraHeaders);
    triggerCsvDownload('fleet-customers.csv', csv);
  };

  if (isLoading && !fleetReport) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
        Loading Fleet Customer directory...
      </section>
    );
  }

  if (!fleetReport || fleetReport.rows.length === 0) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <Building2 className="w-8 h-8 text-slate-400 mx-auto mb-3" aria-hidden="true" />
        <h2 className="text-base font-semibold text-slate-900">
          {isAdmin ? 'Sync the Fleet Customer Tab' : 'Fleet Customer List Not Synced Yet'}
        </h2>
        <p className="text-sm text-slate-600 mt-1 max-w-lg mx-auto">
          {isAdmin ? (
            <>
              Keep your fleet customer directory in the{' '}
              <strong className="font-medium text-slate-800">Fleet Customer</strong> tab of your
              Google Sheet and click Refresh Data. All new customers or vehicles you add to that
              sheet will sync automatically and link to workshop Job Cards.
            </>
          ) : (
            'The workshop administrator has not synced the Fleet Customer tab from Google Sheets yet. Once synced, all fleet customers, contacts, and service history will appear here.'
          )}
        </p>
        {onOpenSetup && (
          <button
            type="button"
            onClick={onOpenSetup}
            className="mt-5 px-4 py-2 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] cursor-pointer"
          >
            Open Sheet Setup
          </button>
        )}
      </section>
    );
  }

  const anySpend = topBySpend.some((c) => c.totalSpendAmt > 0);
  const activeCustomCols = fleetReport.extraHeaders.slice(0, 4);

  return (
    <div className="space-y-4">
      {/* Header Surface */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Fleet Customer Directory</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            Synced from Google Sheet tab <strong className="text-slate-700">{fleetReport.tabName}</strong>
            {' · '}add or edit customers directly in that sheet and refresh.
            {lastUpdatedAt && (
              <>
                {' · '}Updated {lastUpdatedAt.toLocaleDateString()}{' '}
                {lastUpdatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
            <button
              type="button"
              onClick={() => setDisplayMode('companies')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                displayMode === 'companies'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Companies ({filteredCompanies.length})
            </button>
            <button
              type="button"
              onClick={() => setDisplayMode('rows')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                displayMode === 'rows'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sheet Rows ({filteredRows.length})
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export Fleet CSV
          </button>
        </div>
      </section>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Fleet Customers</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {fleetReport.kpis.totalCompanies.toLocaleString('en-US')}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
            {fleetReport.kpis.visitedCompanies} visited workshop · {fleetReport.kpis.totalRows} rows
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Fleet Vehicles</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {fleetReport.kpis.totalDeclaredVehicles.toLocaleString('en-US')}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
            {fleetReport.kpis.totalMatchedVehicles} matched in Job Cards
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Fleet Job Cards</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {fleetReport.kpis.totalJobCards.toLocaleString('en-US')}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
            {fleetReport.kpis.totalOpenJobCards > 0 ? (
              <span className="text-amber-700 font-medium">
                {fleetReport.kpis.totalOpenJobCards} open now
              </span>
            ) : (
              '0 open now'
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">Total Service Value</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#1e40af] mt-1">
            {formatMoney(fleetReport.kpis.totalSpendAmt)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
            Linked workshop spend
          </div>
        </div>
      </div>

      {/* Top Fleet Breakdown Strip */}
      {topBySpend.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-2 mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              {anySpend ? 'Top Fleet Customers by Service Value' : 'Largest Fleet Customers'}
            </h3>
            <span className="text-[11px] text-slate-500">Click any fleet to open details</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5">
            {topBySpend.map((c) => {
              const metricVal = anySpend
                ? c.totalSpendAmt
                : Math.max(c.totalVisits, c.declaredFleetSize);
              const pct = Math.max(4, Math.min(100, (metricVal / maxBarMetric) * 100));
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setSelectedCompany(c)}
                  className="text-left group cursor-pointer"
                >
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-800 group-hover:text-[#1e40af] truncate">
                      {c.customerName}
                    </span>
                    <span className="font-mono tabular-nums text-slate-700 shrink-0">
                      {anySpend
                        ? `${formatMoney(c.totalSpendAmt)} · ${c.totalVisits} JCs`
                        : `${c.declaredFleetSize} veh · ${c.totalVisits} JCs`}
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden mt-1">
                    <div
                      className="h-full bg-[#1e40af] rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Search, Filter & Table Surface */}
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
                placeholder="Search fleet name, contact, phone, reg no, chassis, model, or address..."
                className="w-full h-9 pl-9 pr-3 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {fleetReport.facets.categories.length > 1 && (
                <select
                  aria-label="Filter by fleet category"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  <option value="ALL">All Categories</option>
                  {fleetReport.facets.categories.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.value} ({f.count})
                    </option>
                  ))}
                </select>
              )}

              {fleetReport.facets.statuses.length > 1 && (
                <select
                  aria-label="Filter by fleet status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                >
                  <option value="ALL">All Status</option>
                  {fleetReport.facets.statuses.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.value} ({s.count})
                    </option>
                  ))}
                </select>
              )}

              {displayMode === 'companies' && (
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  <select
                    aria-label="Sort fleet customers"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as FleetSort)}
                    className="h-9 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  >
                    <option value="spend">Sort: Service Value</option>
                    <option value="visits">Sort: Job Cards</option>
                    <option value="size">Sort: Fleet Size</option>
                    <option value="recent">Sort: Latest Visit</option>
                    <option value="name">Sort: Name (A–Z)</option>
                  </select>
                </label>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg flex-wrap">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'VISITED', label: 'Visited Workshop' },
                  { id: 'OPEN_JC', label: 'Open JC' },
                  { id: 'NOT_VISITED', label: 'Not Yet Visited' },
                ] as { id: ActivityFilter; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActivityFilter(t.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    activityFilter === t.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {(searchQuery || categoryFilter !== 'ALL' || statusFilter !== 'ALL' || activityFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setCategoryFilter('ALL');
                  setStatusFilter('ALL');
                  setActivityFilter('ALL');
                }}
                className="text-xs font-medium text-[#1e40af] hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>

        {/* Companies Table */}
        {displayMode === 'companies' ? (
          <>
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse min-w-[920px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-4">Fleet Customer / Location</th>
                    <th className="py-2.5 px-3">Contact</th>
                    <th className="py-2.5 px-3">Category / Status</th>
                    <th className="py-2.5 px-2.5 text-right">Fleet Size</th>
                    <th className="py-2.5 px-2.5 text-right">Job Cards</th>
                    <th className="py-2.5 px-2.5 text-right">Service Value</th>
                    <th className="py-2.5 px-4 text-right">Last Visit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCompanies.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                        No fleet customers match this filter.
                      </td>
                    </tr>
                  ) : (
                    filteredCompanies.map((c) => (
                      <tr
                        key={c.key}
                        onClick={() => setSelectedCompany(c)}
                        className="hover:bg-blue-50/40 transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-4 max-w-[300px]">
                          <div className="font-semibold text-[#1e40af] truncate">
                            {c.customerName}
                          </div>
                          {c.address && (
                            <div className="text-[11px] text-slate-500 truncate mt-0.5">
                              {c.address}
                            </div>
                          )}
                          {!c.address && c.models.length > 0 && (
                            <div className="text-[11px] text-slate-500 truncate mt-0.5">
                              {c.models.slice(0, 2).map((m) => m.model).join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {c.contactPerson && (
                            <div className="text-slate-800">{c.contactPerson}</div>
                          )}
                          {c.phone ? (
                            <div className="text-[11px] font-mono tabular-nums text-slate-600">
                              {c.phone}
                            </div>
                          ) : (
                            !c.contactPerson && <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="text-slate-700">{c.category || '—'}</div>
                          <div className={`text-[11px] ${getStatusTone(c.status)}`}>
                            {c.status || 'Active'}
                          </div>
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums">
                          <div className="font-semibold text-slate-900">
                            {c.declaredFleetSize}
                          </div>
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums">
                          <div className="font-semibold text-slate-900">{c.totalVisits}</div>
                          {c.openJobCards > 0 ? (
                            <div className="text-[10px] text-amber-700 font-medium">
                              {c.openJobCards} open
                            </div>
                          ) : (
                            <div className="text-[10px] text-slate-400">0 open</div>
                          )}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {c.totalSpendAmt > 0 ? formatMoney(c.totalSpendAmt) : '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {c.lastVisitIso
                            ? formatDisplayDate(c.lastVisitIso)
                            : c.lastVisitDate || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="lg:hidden divide-y divide-slate-100">
              {filteredCompanies.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-500">
                  No fleet customers match this filter.
                </div>
              ) : (
                filteredCompanies.map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setSelectedCompany(c)}
                    className="w-full text-left p-4 hover:bg-slate-50 space-y-1.5 cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#1e40af] truncate">
                          {c.customerName}
                        </div>
                        <div className="text-xs text-slate-600 truncate">
                          {[c.contactPerson, c.phone].filter(Boolean).join(' · ') ||
                            c.address ||
                            '—'}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div className="text-xs font-bold text-slate-900">
                          {c.totalSpendAmt > 0
                            ? formatMoney(c.totalSpendAmt)
                            : `${c.declaredFleetSize} veh`}
                        </div>
                        <div className="text-[11px] text-slate-500">{c.totalVisits} JCs</div>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums flex flex-wrap gap-x-2">
                      <span>{c.declaredFleetSize} vehicles</span>
                      {c.openJobCards > 0 && (
                        <>
                          <span>·</span>
                          <span className="text-amber-700 font-medium">
                            {c.openJobCards} open JC
                          </span>
                        </>
                      )}
                      {c.category && (
                        <>
                          <span>·</span>
                          <span>{c.category}</span>
                        </>
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          </>
        ) : (
          /* Raw Sheet Rows View — shows ALL columns including custom ones from Fleet Customer tab */
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse min-w-[820px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4">#</th>
                  <th className="py-2.5 px-3">Fleet / Customer</th>
                  {fleetReport.hasVehicleColumns && (
                    <>
                      <th className="py-2.5 px-3">Veh. Reg. No</th>
                      <th className="py-2.5 px-3">Model / Chassis</th>
                    </>
                  )}
                  <th className="py-2.5 px-3">Contact / Phone</th>
                  <th className="py-2.5 px-3">Address</th>
                  {activeCustomCols.map((h) => (
                    <th key={h} className="py-2.5 px-3 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                  <th className="py-2.5 px-4 text-right">Workshop</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6 + (fleetReport.hasVehicleColumns ? 2 : 0) + activeCustomCols.length}
                      className="py-10 text-center text-sm text-slate-500"
                    >
                      No fleet rows match this filter.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((r, idx) => {
                    const matchedVehicle = fleetReport.rowToMatchedVehicle.get(r.id);
                    const stats = fleetReport.rowToVehicleStats.get(r.id);
                    const company = fleetReport.companies.find(
                      (c) => c.customerName === fleetReport.rowToFleetName.get(r.id)
                    );
                    const isMultiVehicleRow = Boolean(stats && stats.total > 1);
                    return (
                      <tr
                        key={r.id}
                        onClick={() => {
                          if (isMultiVehicleRow && company) {
                            setSelectedCompany(company);
                          } else if (matchedVehicle) {
                            onSelectVehicle(matchedVehicle);
                          } else if (company) {
                            setSelectedCompany(company);
                          }
                        }}
                        className="hover:bg-blue-50/40 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-400 align-top">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-900 max-w-[240px] truncate align-top">
                          {r.customerName}
                        </td>
                        {fleetReport.hasVehicleColumns && (
                          <>
                            <td className="py-2.5 px-3 font-mono font-semibold text-[#1e40af] max-w-[260px] align-top">
                              {r.vehRegNo ? (
                                <div className="whitespace-pre-line break-words">
                                  {r.vehRegNo}
                                </div>
                              ) : (
                                '—'
                              )}
                              {isMultiVehicleRow && stats && (
                                <div className="text-[10px] font-sans font-medium text-slate-500 mt-0.5">
                                  {stats.total} vehicles in row
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 max-w-[200px] align-top">
                              <div className="text-slate-700 truncate">{r.model || '—'}</div>
                              {r.chassisNo && (
                                <div className="text-[10px] font-mono text-slate-500 truncate">
                                  {r.chassisNo}
                                </div>
                              )}
                            </td>
                          </>
                        )}
                        <td className="py-2.5 px-3 whitespace-nowrap align-top">
                          <div className="text-slate-700">{r.contactPerson || '—'}</div>
                          {r.phone && (
                            <div className="text-[11px] font-mono text-slate-500">{r.phone}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 max-w-[200px] truncate align-top">
                          {r.address || '—'}
                        </td>
                        {activeCustomCols.map((h) => (
                          <td key={h} className="py-2.5 px-3 text-slate-700 max-w-[160px] truncate align-top">
                            {r.extra[h] || '—'}
                          </td>
                        ))}
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap align-top">
                          {isMultiVehicleRow && stats ? (
                            <span className={stats.matched > 0 ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                              {stats.matched}/{stats.total} matched
                            </span>
                          ) : matchedVehicle ? (
                            <span className="text-emerald-700 font-medium">
                              {matchedVehicle.visitCount} JCs
                            </span>
                          ) : (
                            <span className="text-slate-400">No JC</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Fleet Customer Detail Drawer */}
      {selectedCompany && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/35"
          role="dialog"
          aria-modal="true"
          aria-label={`Fleet customer details for ${selectedCompany.customerName}`}
          onClick={() => setSelectedCompany(null)}
        >
          <div
            ref={fleetDrawerRef}
            {...fleetDrawerSwipeHandlers}
            className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header — stacked title & metadata */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 break-words">
                  {selectedCompany.customerName}
                </h3>
                <div className="text-xs text-slate-600 mt-0.5 flex flex-wrap items-center gap-x-2">
                  <span>{selectedCompany.category || 'Fleet Customer'}</span>
                  <span aria-hidden="true">·</span>
                  <span className={getStatusTone(selectedCompany.status)}>
                    {selectedCompany.status || 'Active'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCompany(null)}
                aria-label="Close fleet details"
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Mini KPI Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="border border-slate-200 rounded-lg p-3">
                  <div className="text-[11px] text-slate-500">Fleet Size</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {selectedCompany.declaredFleetSize}
                  </div>
                </div>
                <div className="border border-slate-200 rounded-lg p-3">
                  <div className="text-[11px] text-slate-500">Matched in JCs</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {selectedCompany.matchedVehicles.length}
                  </div>
                </div>
                <div className="border border-slate-200 rounded-lg p-3">
                  <div className="text-[11px] text-slate-500">Job Cards</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                    {selectedCompany.totalVisits}
                    {selectedCompany.openJobCards > 0 && (
                      <span className="text-xs font-medium text-amber-700 ml-1.5">
                        ({selectedCompany.openJobCards} open)
                      </span>
                    )}
                  </div>
                </div>
                <div className="border border-slate-200 rounded-lg p-3">
                  <div className="text-[11px] text-slate-500">Total Spend</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#1e40af] mt-0.5">
                    {formatMoney(selectedCompany.totalSpendAmt)}
                  </div>
                </div>
              </div>

              {/* Contact & Custom Sheet Details */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-2.5 text-xs">
                <div className="font-semibold text-slate-900">Contact &amp; Fleet Details</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {selectedCompany.contactPerson && (
                    <div className="flex items-start gap-2">
                      <User className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                      <div>
                        <div className="text-[11px] text-slate-500">Contact Person</div>
                        <div className="text-slate-900 font-medium">
                          {selectedCompany.contactPerson}
                        </div>
                      </div>
                    </div>
                  )}
                  {selectedCompany.phone && (
                    <div className="flex items-start gap-2">
                      <Phone className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                      <div>
                        <div className="text-[11px] text-slate-500">Phone</div>
                        <div className="flex items-center gap-1 font-mono text-slate-900 font-medium">
                          {selectedCompany.phone}
                          <CopyIconButton value={selectedCompany.phone} label="phone number" />
                        </div>
                      </div>
                    </div>
                  )}
                  {selectedCompany.email && (
                    <div className="flex items-start gap-2">
                      <Mail className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-500">Email</div>
                        <div className="flex items-center gap-1 text-slate-900 break-all">
                          {selectedCompany.email}
                          <CopyIconButton value={selectedCompany.email} label="email" />
                        </div>
                      </div>
                    </div>
                  )}
                  {selectedCompany.address && (
                    <div className="flex items-start gap-2">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                      <div>
                        <div className="text-[11px] text-slate-500">Address</div>
                        <div className="text-slate-900">{selectedCompany.address}</div>
                      </div>
                    </div>
                  )}
                </div>

                {Object.entries(selectedCompany.extra).length > 0 && (
                  <div className="pt-2.5 mt-2.5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {Object.entries(selectedCompany.extra).map(([label, val]) => (
                      <div key={label}>
                        <div className="text-[11px] text-slate-500">{label}</div>
                        <div className="text-slate-800 break-words">{val}</div>
                      </div>
                    ))}
                  </div>
                )}

                {selectedCompany.notes && (
                  <div className="pt-2.5 mt-2.5 border-t border-slate-100">
                    <div className="text-[11px] text-slate-500">Remarks / Notes</div>
                    <div className="text-slate-800 whitespace-pre-wrap">{selectedCompany.notes}</div>
                  </div>
                )}
              </div>

              {/* Unified All Vehicles Table (shows sheet vehicles and workshop-matched vehicles together) */}
              {(() => {
                const combinedVehicles = [
                  ...selectedCompany.vehicleEntries,
                  ...selectedCompany.extraWorkshopVehicles.map((v) => ({
                    id: `jc_${v.vehicleKey}`,
                    rowId: '',
                    vehRegNo: v.vehRegNo || v.chassisNo || 'Unknown Vehicle',
                    chassisNo: v.chassisNo || '',
                    engineNo: v.engineNo || '',
                    model: v.model || '',
                    notes: '',
                    extra: {},
                    matchedVehicle: v,
                    isDuplicateReg: false,
                    fromWorkshopOnly: true,
                  })),
                ];

                return (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h4 className="text-xs font-semibold text-slate-900">
                        All Sheet Vehicles ({combinedVehicles.length})
                      </h4>
                      {combinedVehicles.length > 0 && (
                        <span className="text-[11px] text-slate-500">
                          Click any matched vehicle for history
                        </span>
                      )}
                    </div>

                    {combinedVehicles.length === 0 ? (
                      <div className="border border-slate-200 rounded-lg p-4 text-xs text-slate-500">
                        No vehicles listed in the sheet or matched in All Open JobCard yet.
                      </div>
                    ) : (
                      <div className="border border-slate-200 rounded-xl overflow-x-auto">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-medium text-slate-500">
                              <th className="py-2 px-3 w-8">#</th>
                              <th className="py-2 px-3">Reg. No</th>
                              <th className="py-2 px-3">Model</th>
                              <th className="py-2 px-3">Chassis No</th>
                              <th className="py-2 px-3 text-right">Workshop</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {combinedVehicles.map((entry, idx) => {
                              const v = entry.matchedVehicle;
                              return (
                                <tr
                                  key={entry.id}
                                  onClick={() => {
                                    if (v) {
                                      setSelectedCompany(null);
                                      onSelectVehicle(v);
                                    }
                                  }}
                                  className={
                                    v
                                      ? 'hover:bg-blue-50/50 transition-colors cursor-pointer'
                                      : ''
                                  }
                                >
                                  <td className="py-2 px-3 font-mono tabular-nums text-slate-400">
                                    {idx + 1}
                                  </td>
                                  <td className="py-2 px-3 font-mono whitespace-nowrap">
                                    <div className={v ? 'font-semibold text-[#1e40af]' : 'text-slate-900'}>
                                      {entry.vehRegNo || '—'}
                                    </div>
                                    {entry.isDuplicateReg && (
                                      <div className="text-[10px] font-sans text-amber-700 font-medium">
                                        Duplicate in sheet
                                      </div>
                                    )}
                                    {entry.notes && (
                                      <div className="text-[10px] font-sans text-slate-500 max-w-[180px] truncate">
                                        {entry.notes}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 text-slate-700">{entry.model || '—'}</td>
                                  <td className="py-2 px-3 font-mono text-slate-600">
                                    {entry.chassisNo || '—'}
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                    {v ? (
                                      <div>
                                        <div className="font-semibold text-emerald-700">
                                          {v.visitCount} JCs
                                        </div>
                                        {v.grandTotalAmt > 0 && (
                                          <div className="text-[10px] text-slate-500">
                                            {formatMoney(v.grandTotalAmt)}
                                          </div>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="text-slate-400 font-sans">No JC yet</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
