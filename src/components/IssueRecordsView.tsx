import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import type {
  AceCategory,
  CanonicalItemName,
  IssueRecord,
  ServiceBucket,
} from '../types';
import { CANONICAL_ITEMS, formatAmount, formatDisplayDate, formatQty } from '../utils/reportEngine';

interface IssueRecordsViewProps {
  records: IssueRecord[];
  itemFilter: CanonicalItemName | 'ALL';
  bucketFilter: ServiceBucket | 'ALL';
  aceFilter: AceCategory | 'ALL';
  onChangeItemFilter: (val: CanonicalItemName | 'ALL') => void;
  onChangeBucketFilter: (val: ServiceBucket | 'ALL') => void;
  onChangeAceFilter: (val: AceCategory | 'ALL') => void;
}

export function IssueRecordsView({
  records,
  itemFilter,
  bucketFilter,
  aceFilter,
  onChangeItemFilter,
  onChangeBucketFilter,
  onChangeAceFilter,
}: IssueRecordsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
      if (itemFilter !== 'ALL' && r.canonicalName !== itemFilter) return false;
      if (bucketFilter !== 'ALL' && r.serviceBucket !== bucketFilter) return false;
      if (aceFilter !== 'ALL' && r.aceCategory !== aceFilter) return false;
      if (q) {
        const hay = `${r.jobCardNo} ${r.itemCode} ${r.description} ${r.model} ${r.issueType} ${r.canonicalName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, itemFilter, bucketFilter, aceFilter, searchQuery]);

  const totalQty = useMemo(
    () => filteredRecords.reduce((sum, r) => sum + r.effectiveQty, 0),
    [filteredRecords]
  );

  const uniqueJcCount = useMemo(
    () => new Set(filteredRecords.map((r) => r.normalizedJobCard).filter(Boolean)).size,
    [filteredRecords]
  );

  const hasActiveFilters =
    itemFilter !== 'ALL' || bucketFilter !== 'ALL' || aceFilter !== 'ALL' || searchQuery.trim() !== '';

  const clearFilters = () => {
    onChangeItemFilter('ALL');
    onChangeBucketFilter('ALL');
    onChangeAceFilter('ALL');
    setSearchQuery('');
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl">
      <div className="px-4 sm:px-6 py-4 border-b border-slate-200 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Issue Records</h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              {filteredRecords.length} lines · {uniqueJcCount} unique job cards · Qty total{' '}
              {formatQty(totalQty)}
            </p>
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#1e40af] hover:underline self-start sm:self-auto cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              Clear filters
            </button>
          )}
        </div>

        <div className="flex flex-col lg:flex-row gap-2.5">
          {/* Search */}
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Job Card, Item Code, Model, or Issue Type..."
              className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by item"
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

            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
              {(
                [
                  { id: 'ALL', label: 'All Types' },
                  { id: 'free', label: 'Free/Warranty' },
                  { id: 'chargeable', label: 'Chargeable' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeBucketFilter(opt.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    bucketFilter === opt.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
              {(
                [
                  { id: 'ALL', label: 'All Models' },
                  { id: 'ACE', label: 'ACE' },
                  { id: 'Non ACE', label: 'Non ACE' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeAceFilter(opt.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    aceFilter === opt.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {filteredRecords.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-900">No matching issue records found</p>
          <p className="text-xs text-slate-500 mt-1">
            Try adjusting your date range, search query, or active filters.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Issue Date</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Job Card No</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Item Code</th>
                  <th className="px-4 py-3 font-semibold">Item Name</th>
                  <th className="px-4 py-3 font-semibold">Issue Type</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Model / ACE</th>
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Qty</th>
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredRecords.slice(0, 300).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {r.isoDate ? formatDisplayDate(r.isoDate) : r.rawIssueDate}
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                      {r.jobCardNo || '-'}
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {r.itemCode}
                    </td>
                    <td className="px-4 py-2.5 text-slate-900">
                      <div className="font-medium">{r.canonicalName}</div>
                      {r.description && (
                        <div className="text-[11px] text-slate-500 truncate max-w-[260px]">
                          {r.description}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="text-slate-900">
                        {r.serviceBucket === 'free' ? 'Free / Warranty' : 'Chargeable'}
                      </div>
                      {r.issueType && (
                        <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                          {r.issueType}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div className="text-slate-900">{r.aceCategory ?? '—'}</div>
                      {r.model && <div className="text-[11px] text-slate-500">{r.model}</div>}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                      {formatQty(r.effectiveQty)}{' '}
                      <span className="text-slate-500 font-normal">
                        {r.canonicalName === 'Engine Oil' ? 'Ltr' : 'Nos'}
                      </span>
                      {r.packSizeApplied > 1 && (
                        <div className="text-[10px] text-slate-400">
                          {formatQty(r.rawQty)} × {r.packSizeApplied}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {r.amount > 0 ? formatAmount(r.amount) : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredRecords.length > 300 && (
              <div className="px-4 py-3 text-xs text-slate-500 border-t border-slate-200">
                Showing first 300 of {filteredRecords.length} matching records. Use search or item
                filters to narrow down.
              </div>
            )}
          </div>

          {/* Mobile Card List */}
          <div className="md:hidden divide-y divide-slate-200">
            {filteredRecords.slice(0, 120).map((r) => (
              <div key={r.id} className="px-4 py-3.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{r.canonicalName}</div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums">
                      JC {r.jobCardNo || '-'} · {r.isoDate ? formatDisplayDate(r.isoDate) : r.rawIssueDate}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="text-sm font-bold text-slate-900">
                      {formatQty(r.effectiveQty)} {r.canonicalName === 'Engine Oil' ? 'Ltr' : 'Nos'}
                    </div>
                    {r.amount > 0 && (
                      <div className="text-[11px] text-slate-500">{formatAmount(r.amount)}</div>
                    )}
                  </div>
                </div>
                <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className="font-mono tabular-nums">{r.itemCode}</span>
                  <span aria-hidden="true">·</span>
                  <span>{r.serviceBucket === 'free' ? 'Free/Warranty' : 'Chargeable'}</span>
                  {r.aceCategory && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{r.aceCategory}</span>
                    </>
                  )}
                  {r.model && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{r.model}</span>
                    </>
                  )}
                </div>
              </div>
            ))}
            {filteredRecords.length > 120 && (
              <div className="px-4 py-3 text-xs text-slate-500 text-center">
                Showing first 120 of {filteredRecords.length} records. Filter to view more.
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
