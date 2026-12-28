import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import type { JobCardSummary } from '../types';
import { formatAmount, formatDisplayDate, formatQty } from '../utils/reportEngine';

interface JobCardsViewProps {
  jobCards: JobCardSummary[];
}

export function JobCardsView({ jobCards }: JobCardsViewProps) {
  const [query, setQuery] = useState('');
  const [serviceFilter, setServiceFilter] = useState<'ALL' | 'free' | 'chargeable'>('ALL');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return jobCards.filter((jc) => {
      if (serviceFilter === 'free' && !jc.hasFree) return false;
      if (serviceFilter === 'chargeable' && !jc.hasChargeable) return false;
      if (q) {
        const hay = `${jc.jobCardNo} ${jc.models.join(' ')} ${jc.issueTypes.join(' ')} ${jc.items
          .map((i) => `${i.itemCode} ${i.canonicalName ?? ''}`)
          .join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [jobCards, query, serviceFilter]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl">
      <div className="px-4 sm:px-6 py-4 border-b border-slate-200 space-y-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Job Card Breakdown</h2>
          <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
            {filtered.length} unique job cards — tap any row to see all issued items
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Job Card No, Model, or Item Code..."
              className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
            />
          </div>

          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg self-start">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'free', label: 'Free/Warranty' },
                { id: 'chargeable', label: 'Chargeable' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setServiceFilter(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  serviceFilter === opt.id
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

      {filtered.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-900">No job cards match this filter</p>
          <p className="text-xs text-slate-500 mt-1">
            Adjust the date range or search query to inspect workshop job cards.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200">
          {filtered.slice(0, 200).map((jc) => {
            const isOpen = expandedKey === jc.normalizedJobCard;
            const dateLabel =
              jc.issueDates.length > 0
                ? jc.issueDates.map(formatDisplayDate).join(', ')
                : 'Unknown date';
            const serviceLabel =
              jc.hasFree && jc.hasChargeable
                ? 'Free/Warranty & Chargeable'
                : jc.hasFree
                ? 'Free/Warranty'
                : 'Chargeable';

            return (
              <div key={jc.normalizedJobCard}>
                <button
                  type="button"
                  onClick={() => setExpandedKey(isOpen ? null : jc.normalizedJobCard)}
                  className="w-full px-4 sm:px-6 py-3.5 text-left hover:bg-slate-50 transition-colors flex items-start sm:items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {isOpen ? (
                      <ChevronDown className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                        {jc.jobCardNo}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="font-mono tabular-nums">{dateLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>{serviceLabel}</span>
                        {jc.aceCategories.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{jc.aceCategories.join(' / ')}</span>
                          </>
                        )}
                        {jc.models.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[180px]">{jc.models.join(', ')}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0 font-mono tabular-nums text-xs">
                    <div className="text-slate-900 font-semibold">
                      {jc.totalOilLiters > 0 ? `${formatQty(jc.totalOilLiters)} Ltr oil` : ''}
                      {jc.totalOilLiters > 0 && jc.totalFilterPieces > 0 ? ' · ' : ''}
                      {jc.totalFilterPieces > 0 ? `${formatQty(jc.totalFilterPieces)} Nos filters` : ''}
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {jc.items.length} line{jc.items.length === 1 ? '' : 's'}
                      {jc.totalAmount > 0 ? ` · ${formatAmount(jc.totalAmount)}` : ''}
                    </div>
                  </div>
                </button>

                {isOpen && (
                  <div className="bg-slate-50/70 border-t border-slate-200 px-4 sm:px-10 py-3">
                    <div className="divide-y divide-slate-200">
                      {jc.items.map((item) => (
                        <div
                          key={item.id}
                          className="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs"
                        >
                          <div>
                            <div className="font-medium text-slate-900">
                              {item.canonicalName}{' '}
                              <span className="font-mono text-slate-500 font-normal">
                                ({item.itemCode})
                              </span>
                            </div>
                            <div className="text-slate-500 mt-0.5">
                              {item.isoDate ? formatDisplayDate(item.isoDate) : item.rawIssueDate}
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              {item.issueType || (item.serviceBucket === 'free' ? 'Free/Warranty' : 'Chargeable')}
                              {item.aceCategory && (
                                <>
                                  <span className="mx-1.5" aria-hidden="true">·</span>
                                  {item.aceCategory}
                                </>
                              )}
                              {item.model && (
                                <>
                                  <span className="mx-1.5" aria-hidden="true">·</span>
                                  {item.model}
                                </>
                              )}
                            </div>
                          </div>
                          <div className="font-mono tabular-nums font-semibold text-slate-900 sm:text-right shrink-0">
                            {formatQty(item.effectiveQty)}{' '}
                            {item.canonicalName === 'Engine Oil' ? 'Ltr' : 'Nos'}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {filtered.length > 200 && (
            <div className="px-4 py-3 text-xs text-slate-500 text-center">
              Showing first 200 of {filtered.length} job cards. Use search to find a specific card.
            </div>
          )}
        </div>
      )}
    </section>
  );
}
