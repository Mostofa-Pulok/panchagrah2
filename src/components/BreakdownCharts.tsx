import type { ComputedReport } from '../types';
import { formatQty } from '../utils/reportEngine';

interface BreakdownChartsProps {
  report: ComputedReport;
}

export function BreakdownCharts({ report }: BreakdownChartsProps) {
  const {
    engineOilAce,
    engineOilNonAce,
    engineOilCombinedQty,
    airFilterPrimary,
    airFilterSecondary,
    fuelFilter,
    oilFilter,
  } = report.rows;

  const filterSeries = [airFilterPrimary, airFilterSecondary, fuelFilter, oilFilter];
  const maxFilterQty = Math.max(...filterSeries.map((r) => r.totalQty), 1);
  const maxOilQty = Math.max(engineOilCombinedQty, 1);

  const acePct = engineOilCombinedQty > 0 ? (engineOilAce.totalQty / maxOilQty) * 100 : 0;
  const nonAcePct = engineOilCombinedQty > 0 ? (engineOilNonAce.totalQty / maxOilQty) * 100 : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch no-print">
      {/* Left: Filters Free vs Chargeable Breakdown */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
        <div>
          <div className="flex items-baseline justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Filter Issues by Service Type</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Free Service/Warranty vs Chargeable (Nos)
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-600 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#1e40af]" aria-hidden="true" />
                Free
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-400" aria-hidden="true" />
                Chargeable
              </span>
            </div>
          </div>

          <div className="space-y-4">
            {filterSeries.map((row) => {
              const freeWidth = (row.free.qty / maxFilterQty) * 100;
              const chargeableWidth = (row.chargeable.qty / maxFilterQty) * 100;

              return (
                <div key={row.rowKey}>
                  <div className="flex items-baseline justify-between gap-2 text-xs mb-1.5">
                    <span className="font-medium text-slate-800">{row.itemName}</span>
                    <span className="font-mono tabular-nums text-slate-600">
                      Free {formatQty(row.free.qty)} · Chg {formatQty(row.chargeable.qty)} ·{' '}
                      <strong className="text-slate-900">{formatQty(row.totalQty)}</strong>
                    </span>
                  </div>
                  <div className="h-3 w-full bg-slate-100 rounded-sm overflow-hidden flex">
                    {freeWidth > 0 && (
                      <div
                        className="h-full bg-[#1e40af] transition-opacity duration-200"
                        style={{ width: `${freeWidth}%` }}
                        title={`Free/Warranty: ${formatQty(row.free.qty)} Nos`}
                      />
                    )}
                    {chargeableWidth > 0 && (
                      <div
                        className="h-full bg-slate-400 transition-opacity duration-200"
                        style={{ width: `${chargeableWidth}%` }}
                        title={`Chargeable: ${formatQty(row.chargeable.qty)} Nos`}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Right: Engine Oil ACE vs Non ACE Split */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
        <div>
          <div className="flex items-baseline justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Engine Oil Split</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                ACE vs Non ACE issued volume (Ltr)
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-slate-900">
              {formatQty(engineOilCombinedQty)} Ltr Total
            </span>
          </div>

          {/* Stacked share bar */}
          <div className="h-4 w-full bg-slate-100 rounded-sm overflow-hidden flex mb-5">
            {acePct > 0 && (
              <div
                className="h-full bg-[#1e40af]"
                style={{ width: `${acePct}%` }}
                title={`ACE: ${formatQty(engineOilAce.totalQty)} Ltr`}
              />
            )}
            {nonAcePct > 0 && (
              <div
                className="h-full bg-[#0f766e]"
                style={{ width: `${nonAcePct}%` }}
                title={`Non ACE: ${formatQty(engineOilNonAce.totalQty)} Ltr`}
              />
            )}
          </div>

          <div className="divide-y divide-slate-200 border-t border-slate-200">
            {[
              {
                label: 'ACE Models',
                color: 'bg-[#1e40af]',
                row: engineOilAce,
                pct: engineOilCombinedQty > 0 ? (engineOilAce.totalQty / engineOilCombinedQty) * 100 : 0,
              },
              {
                label: 'Non ACE Models',
                color: 'bg-[#0f766e]',
                row: engineOilNonAce,
                pct: engineOilCombinedQty > 0 ? (engineOilNonAce.totalQty / engineOilCombinedQty) * 100 : 0,
              },
            ].map(({ label, color, row, pct }) => (
              <div key={label} className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-xs ${color}`} aria-hidden="true" />
                    <span className="text-sm font-semibold text-slate-900">{label}</span>
                    <span className="text-xs text-slate-500 font-mono tabular-nums">
                      {pct.toFixed(0)}%
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                    Free {formatQty(row.free.qty)} Ltr ({row.free.jobCardCount} JC) · Chargeable{' '}
                    {formatQty(row.chargeable.qty)} Ltr ({row.chargeable.jobCardCount} JC)
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-base font-bold font-mono tabular-nums text-slate-900">
                    {formatQty(row.totalQty)} Ltr
                  </div>
                  <div className="text-xs text-slate-500 font-mono tabular-nums">
                    {row.totalJobCardCount} Job Cards
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
