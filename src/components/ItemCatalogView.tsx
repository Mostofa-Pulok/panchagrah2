import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { ComputedReport, ItemCatalogEntry } from '../types';
import { formatQty } from '../utils/reportEngine';

interface ItemCatalogViewProps {
  entries: ItemCatalogEntry[];
  report: ComputedReport;
}

export function ItemCatalogView({ entries, report }: ItemCatalogViewProps) {
  const [query, setQuery] = useState('');
  const [showUnmappedOnly, setShowUnmappedOnly] = useState(false);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (showUnmappedOnly && e.canonicalName !== null) return false;
      if (q) {
        const hay = `${e.itemCode} ${e.description} ${e.rawItemName} ${e.canonicalName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, query, showUnmappedOnly]);

  const mappedCount = entries.filter((e) => e.canonicalName !== null).length;

  return (
    <div className="space-y-4">
      <section className="bg-white border border-slate-200 rounded-xl">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Item List Catalog</h2>
              <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                {entries.length} total codes · {mappedCount} tracked in scrap report
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showUnmappedOnly}
                onChange={(e) => setShowUnmappedOnly(e.target.checked)}
                className="rounded border-slate-300 text-[#1e40af] focus:ring-[#1e40af]"
              />
              Show untracked item names only
            </label>
          </div>

          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search Item Code, Description, or Item Name..."
              className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-3 font-semibold whitespace-nowrap">SL</th>
                <th className="px-4 py-3 font-semibold whitespace-nowrap">Item Code</th>
                <th className="px-4 py-3 font-semibold">Description</th>
                <th className="px-4 py-3 font-semibold whitespace-nowrap">Item Name (Sheet)</th>
                <th className="px-4 py-3 font-semibold whitespace-nowrap">Mapped Report Item</th>
                <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Pack Size</th>
                <th className="px-4 py-3 font-semibold whitespace-nowrap">Unit</th>
                <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Period Qty</th>
                <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Job Cards</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredEntries.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-500">
                    No catalog entries match your search.
                  </td>
                </tr>
              ) : (
                filteredEntries.map((entry) => {
                  const usage = report.itemCodeUsage[entry.normalizedCode];
                  return (
                    <tr
                      key={`${entry.normalizedCode}_${entry.sl}`}
                      className="hover:bg-slate-50 transition-colors"
                    >
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">
                        {entry.sl}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                        {entry.itemCode}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700 max-w-[260px] truncate">
                        {entry.description || '-'}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                        {entry.rawItemName || '-'}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {entry.canonicalName ? (
                          <span className="font-medium text-[#1e40af]">{entry.canonicalName}</span>
                        ) : (
                          <span className="text-slate-400">Not tracked</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {entry.rawPackSize || '1'}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">{entry.unit || '-'}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                        {usage ? formatQty(usage.qty) : '0'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {usage ? usage.jobCardCount : '0'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {report.unmatchedCodesList.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl">
          <div className="px-4 sm:px-6 py-4 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              Unmatched Issue Report Item Codes
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              These item codes appeared in the selected date range of Issue Report but did not match
              a tracked category in Item List (other spare parts are expected here).
            </p>
          </div>
          <div className="overflow-x-auto max-h-72">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Item Code</th>
                  <th className="px-4 py-2.5 font-semibold">Description</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Issue Lines</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {report.unmatchedCodesList.slice(0, 60).map((u) => (
                  <tr key={u.code}>
                    <td className="px-4 py-2 font-mono tabular-nums text-slate-900">{u.code}</td>
                    <td className="px-4 py-2 text-slate-600 truncate max-w-[320px]">
                      {u.description || '-'}
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700">
                      {u.count}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
