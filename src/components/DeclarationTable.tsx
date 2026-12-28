import { useState } from 'react';
import { Download, Printer } from 'lucide-react';
import type {
  AceCategory,
  CanonicalItemName,
  ComputedReport,
  DeclarationNotes,
  ServiceBucket,
} from '../types';
import { formatDisplayDate, formatQty } from '../utils/reportEngine';

interface DeclarationTableProps {
  report: ComputedReport;
  workshopName: string;
  startDate: string;
  endDate: string;
  notes: Record<string, DeclarationNotes>;
  onUpdateNote: (rowKey: string, field: keyof DeclarationNotes, value: string) => void;
  onDrillDown: (filter: {
    item: CanonicalItemName | 'ALL';
    bucket: ServiceBucket | 'ALL';
    ace: AceCategory | 'ALL';
  }) => void;
  onExportCsv: () => void;
  onPrint: () => void;
  multiplyOilByPackSize: boolean;
  readOnly?: boolean;
}

export function DeclarationTable({
  report,
  workshopName,
  startDate,
  endDate,
  notes,
  onUpdateNote,
  onDrillDown,
  onExportCsv,
  onPrint,
  multiplyOilByPackSize,
  readOnly = false,
}: DeclarationTableProps) {
  const [mobileView, setMobileView] = useState<'table' | 'cards'>('table');
  const { engineOilAce, engineOilNonAce, airFilterPrimary, airFilterSecondary, fuelFilter, oilFilter } =
    report.rows;

  const filterRows = [airFilterPrimary, airFilterSecondary, fuelFilter, oilFilter];

  const getNote = (rowKey: string): DeclarationNotes =>
    notes[rowKey] ?? { declared: '', remarks: '' };

  const renderClickableCount = (
    display: string,
    hasValue: boolean,
    onClick: () => void,
    title: string
  ) => {
    if (!hasValue) {
      return <span className="text-slate-400 font-mono tabular-nums">{display}</span>;
    }
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        className="font-mono tabular-nums font-medium text-[#1e40af] hover:text-[#1e3a8a] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1e40af] rounded cursor-pointer print:text-black print:no-underline"
      >
        {display}
      </button>
    );
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl print-container">
      {/* Toolbar */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Declaration Report</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Click any figure to inspect its issue records
            <span className="mx-1.5" aria-hidden="true">·</span>
            Oil qty basis: {multiplyOilByPackSize ? 'Qty × Pack Size' : 'Direct Qty'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Mobile layout toggle */}
          <div className="flex md:hidden items-center bg-slate-100 p-0.5 rounded-lg">
            <button
              type="button"
              onClick={() => setMobileView('table')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mobileView === 'table'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Table
            </button>
            <button
              type="button"
              onClick={() => setMobileView('cards')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mobileView === 'cards'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cards
            </button>
          </div>

          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={onPrint}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Print Report
          </button>
        </div>
      </div>

      {/* Official Report Header Block */}
      <div className="px-4 sm:px-6 pt-6 pb-4 text-center">
        <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 print:text-black">
          Nitol Motors Ltd. (Service)
        </h3>
        <p className="text-sm sm:text-base font-semibold text-slate-800 mt-1 print:text-black">
          Monthly Scrap Disposal Management (Approximate Declaration)
        </p>
        <p className="text-xs sm:text-sm text-slate-700 mt-1 font-mono tabular-nums print:text-black">
          Duration: {formatDisplayDate(startDate)} to {formatDisplayDate(endDate)}
        </p>
        <p className="text-sm sm:text-base font-semibold text-slate-900 mt-1.5 print:text-black">
          Name of Workshop: {workshopName || 'PTS Panchagrah'}
        </p>
      </div>

      {/* Official Excel-Faithful Table (Always shown on md+ and on print; toggled on mobile) */}
      <div
        className={`px-4 sm:px-6 pb-6 overflow-x-auto ${
          mobileView === 'cards' ? 'hidden md:block print:block' : 'block'
        }`}
      >
        <table className="declaration-sheet-table min-w-[920px] text-xs sm:text-[13px] text-slate-900">
          <thead className="bg-slate-50 text-slate-900">
            <tr>
              <th rowSpan={2} className="px-2.5 py-2.5 font-semibold text-center w-14">
                Sl. No.
              </th>
              <th rowSpan={2} colSpan={2} className="px-3 py-2.5 font-semibold text-center min-w-[210px]">
                Item Name
              </th>
              <th rowSpan={2} className="px-2.5 py-2.5 font-semibold text-center w-20">
                Measure
              </th>
              <th colSpan={2} className="px-2.5 py-2 font-semibold text-center">
                Free Service (1)
              </th>
              <th colSpan={2} className="px-2.5 py-2 font-semibold text-center">
                Chargeable (2)
              </th>
              <th colSpan={2} className="px-2.5 py-2 font-semibold text-center">
                Grand Total. (1+2)
              </th>
              <th rowSpan={2} className="px-2.5 py-2 font-semibold text-center w-32 leading-tight">
                Declared for Ws disposal goods
              </th>
              <th rowSpan={2} className="px-2.5 py-2 font-semibold text-center w-36">
                Remarks
              </th>
            </tr>
            <tr>
              <th className="px-2.5 py-2 font-semibold text-center w-24">Issued Qty</th>
              <th className="px-2.5 py-2 font-semibold text-center w-24 leading-tight">
                Nos. Job Card
              </th>
              <th className="px-2.5 py-2 font-semibold text-center w-24">Issued Qty</th>
              <th className="px-2.5 py-2 font-semibold text-center w-24 leading-tight">
                Nos. Job Card
              </th>
              <th className="px-2.5 py-2 font-semibold text-center w-28 leading-tight">
                Total Issued Qty
              </th>
              <th className="px-2.5 py-2 font-semibold text-center w-28 leading-tight">
                Total Nos. Job Card
              </th>
            </tr>
          </thead>

          <tbody>
            {/* Row 1a: Engine Oil - ACE */}
            <tr className="hover:bg-slate-50/70 transition-colors">
              <td rowSpan={2} className="px-2.5 py-2 text-center font-mono tabular-nums font-medium">
                1
              </td>
              <td className="px-3 py-2 font-medium text-left whitespace-nowrap">Engine Oil</td>
              <td className="px-3 py-2 text-left whitespace-nowrap text-slate-700">Model: ACE</td>
              <td className="px-2.5 py-2 text-center">Ltr</td>
              <td className="px-2.5 py-2 text-right">
                {renderClickableCount(
                  engineOilAce.free.qty > 0 ? formatQty(engineOilAce.free.qty) : '-',
                  engineOilAce.free.qty > 0,
                  () => onDrillDown({ item: 'Engine Oil', bucket: 'free', ace: 'ACE' }),
                  'View Free Service/Warranty ACE Engine Oil issues'
                )}
              </td>
              <td className="px-2.5 py-2 text-right">
                {renderClickableCount(
                  String(engineOilAce.free.jobCardCount),
                  engineOilAce.free.jobCardCount > 0,
                  () => onDrillDown({ item: 'Engine Oil', bucket: 'free', ace: 'ACE' }),
                  'View Free Service/Warranty ACE Engine Oil job cards'
                )}
              </td>
              <td className="px-2.5 py-2 text-right">
                {renderClickableCount(
                  engineOilAce.chargeable.qty > 0 ? formatQty(engineOilAce.chargeable.qty) : '-',
                  engineOilAce.chargeable.qty > 0,
                  () => onDrillDown({ item: 'Engine Oil', bucket: 'chargeable', ace: 'ACE' }),
                  'View Chargeable ACE Engine Oil issues'
                )}
              </td>
              <td className="px-2.5 py-2 text-right">
                {renderClickableCount(
                  String(engineOilAce.chargeable.jobCardCount),
                  engineOilAce.chargeable.jobCardCount > 0,
                  () => onDrillDown({ item: 'Engine Oil', bucket: 'chargeable', ace: 'ACE' }),
                  'View Chargeable ACE Engine Oil job cards'
                )}
              </td>
              {/* Combined Total Issued Qty spans both ACE and Non ACE rows just like the image */}
              <td
                rowSpan={2}
                className="px-2 py-2 text-center font-mono tabular-nums align-middle bg-slate-50/40"
              >
                {report.rows.engineOilCombinedQty > 0 ? (
                  <div className="flex flex-col items-center justify-center gap-0.5 leading-tight">
                    <div className="text-[9.5px] print:text-[8px] font-normal text-slate-500 whitespace-nowrap leading-none print:text-black">
                      ACE ({formatQty(engineOilAce.totalQty)})
                    </div>
                    <div className="font-mono tabular-nums font-medium text-slate-900 my-0.5 print:text-black">
                      {formatQty(report.rows.engineOilCombinedQty)}
                    </div>
                    <div className="text-[9.5px] print:text-[8px] font-normal text-slate-500 whitespace-nowrap leading-none print:text-black">
                      Non ACE ({formatQty(engineOilNonAce.totalQty)})
                    </div>
                  </div>
                ) : (
                  <span className="text-slate-400 font-semibold">-</span>
                )}
              </td>
              <td className="px-2.5 py-2 text-right font-semibold bg-slate-50/40">
                {renderClickableCount(
                  String(engineOilAce.totalJobCardCount),
                  engineOilAce.totalJobCardCount > 0,
                  () => onDrillDown({ item: 'Engine Oil', bucket: 'ALL', ace: 'ACE' }),
                  'View all ACE Engine Oil job cards'
                )}
              </td>
              <td className="px-2 py-1.5">
                {readOnly ? (
                  <div className="text-xs text-right font-mono tabular-nums text-slate-800">
                    {getNote(engineOilAce.rowKey).declared || '-'}
                  </div>
                ) : (
                  <input
                    type="text"
                    aria-label="Declared disposal goods for Engine Oil ACE"
                    value={getNote(engineOilAce.rowKey).declared}
                    onChange={(e) => onUpdateNote(engineOilAce.rowKey, 'declared', e.target.value)}
                    placeholder="Enter qty"
                    className="print-input w-full px-2 py-1 text-xs text-right font-mono tabular-nums border border-transparent hover:border-slate-300 focus:border-[#1e40af] focus:outline-none rounded bg-transparent"
                  />
                )}
              </td>
              <td className="px-2 py-1.5">
                {readOnly ? (
                  <div className="text-xs text-slate-700">
                    {getNote(engineOilAce.rowKey).remarks || ''}
                  </div>
                ) : (
                  <input
                    type="text"
                    aria-label="Remarks for Engine Oil ACE"
                    value={getNote(engineOilAce.rowKey).remarks}
                    onChange={(e) => onUpdateNote(engineOilAce.rowKey, 'remarks', e.target.value)}
                    placeholder="Add remark"
                    className="print-input w-full px-2 py-1 text-xs border border-transparent hover:border-slate-300 focus:border-[#1e40af] focus:outline-none rounded bg-transparent"
                  />
                )}
              </td>
            </tr>

            {/* Row 1b: Engine Oil - Non ACE */}
            <tr className="hover:bg-slate-50/70 transition-colors">
              <td className="px-3 py-2 font-medium text-left whitespace-nowrap">Engine Oil</td>
              <td className="px-3 py-2 text-left whitespace-nowrap text-slate-700">
                Model: Non ACE
              </td>
              <td className="px-2.5 py-2 text-center">Ltr</td>
              <td className="px-2.5 py-2 text-right">
                {renderClickableCount(
                  engineOilNonAce.free.qty > 0 ? formatQty(engineOilNonAce.free.qty) : '-',
                  engineOilNonAce.free.qty > 0,
                  () => onDrillDown({ item: 'Engine Oil', bucket: 'free', ace: 'Non ACE' }),
                  'View Free Service/Warranty Non ACE Engine Oil issues'
                )}
              </td>
              <td className="px-2.5 py-2 text-right">
                {renderClickableCount(
                  String(engineOilNonAce.free.jobCardCount),
                  engineOilNonAce.free.jobCardCount > 0,
                  () => onDrillDown({ item: 'Engine Oil', bucket: 'free', ace: 'Non ACE' }),
                  'View Free Service/Warranty Non ACE Engine Oil job cards'
                )}
              </td>
              <td className="px-2.5 py-2 text-right">
                {renderClickableCount(
                  engineOilNonAce.chargeable.qty > 0
                    ? formatQty(engineOilNonAce.chargeable.qty)
                    : '-',
                  engineOilNonAce.chargeable.qty > 0,
                  () => onDrillDown({ item: 'Engine Oil', bucket: 'chargeable', ace: 'Non ACE' }),
                  'View Chargeable Non ACE Engine Oil issues'
                )}
              </td>
              <td className="px-2.5 py-2 text-right">
                {renderClickableCount(
                  String(engineOilNonAce.chargeable.jobCardCount),
                  engineOilNonAce.chargeable.jobCardCount > 0,
                  () => onDrillDown({ item: 'Engine Oil', bucket: 'chargeable', ace: 'Non ACE' }),
                  'View Chargeable Non ACE Engine Oil job cards'
                )}
              </td>
              <td className="px-2.5 py-2 text-right font-semibold bg-slate-50/40">
                {renderClickableCount(
                  String(engineOilNonAce.totalJobCardCount),
                  engineOilNonAce.totalJobCardCount > 0,
                  () => onDrillDown({ item: 'Engine Oil', bucket: 'ALL', ace: 'Non ACE' }),
                  'View all Non ACE Engine Oil job cards'
                )}
              </td>
              <td className="px-2 py-1.5">
                {readOnly ? (
                  <div className="text-xs text-right font-mono tabular-nums text-slate-800">
                    {getNote(engineOilNonAce.rowKey).declared || '-'}
                  </div>
                ) : (
                  <input
                    type="text"
                    aria-label="Declared disposal goods for Engine Oil Non ACE"
                    value={getNote(engineOilNonAce.rowKey).declared}
                    onChange={(e) =>
                      onUpdateNote(engineOilNonAce.rowKey, 'declared', e.target.value)
                    }
                    placeholder="Enter qty"
                    className="print-input w-full px-2 py-1 text-xs text-right font-mono tabular-nums border border-transparent hover:border-slate-300 focus:border-[#1e40af] focus:outline-none rounded bg-transparent"
                  />
                )}
              </td>
              <td className="px-2 py-1.5">
                {readOnly ? (
                  <div className="text-xs text-slate-700">
                    {getNote(engineOilNonAce.rowKey).remarks || ''}
                  </div>
                ) : (
                  <input
                    type="text"
                    aria-label="Remarks for Engine Oil Non ACE"
                    value={getNote(engineOilNonAce.rowKey).remarks}
                    onChange={(e) => onUpdateNote(engineOilNonAce.rowKey, 'remarks', e.target.value)}
                    placeholder="Add remark"
                    className="print-input w-full px-2 py-1 text-xs border border-transparent hover:border-slate-300 focus:border-[#1e40af] focus:outline-none rounded bg-transparent"
                  />
                )}
              </td>
            </tr>

            {/* Rows 13–16: Filters */}
            {filterRows.map((row) => (
              <tr key={row.rowKey} className="hover:bg-slate-50/70 transition-colors">
                <td className="px-2.5 py-2 text-center font-mono tabular-nums font-medium">
                  {row.slNo}
                </td>
                <td colSpan={2} className="px-3 py-2 font-medium text-left">
                  {row.itemName}
                </td>
                <td className="px-2.5 py-2 text-center">{row.measure}</td>
                <td className="px-2.5 py-2 text-right">
                  {renderClickableCount(
                    row.free.qty > 0 ? formatQty(row.free.qty) : '-',
                    row.free.qty > 0,
                    () => onDrillDown({ item: row.itemName, bucket: 'free', ace: 'ALL' }),
                    `View Free Service/Warranty ${row.itemName} issues`
                  )}
                </td>
                <td className="px-2.5 py-2 text-right">
                  {renderClickableCount(
                    String(row.free.jobCardCount),
                    row.free.jobCardCount > 0,
                    () => onDrillDown({ item: row.itemName, bucket: 'free', ace: 'ALL' }),
                    `View Free Service/Warranty ${row.itemName} job cards`
                  )}
                </td>
                <td className="px-2.5 py-2 text-right">
                  {renderClickableCount(
                    row.chargeable.qty > 0 ? formatQty(row.chargeable.qty) : '-',
                    row.chargeable.qty > 0,
                    () => onDrillDown({ item: row.itemName, bucket: 'chargeable', ace: 'ALL' }),
                    `View Chargeable ${row.itemName} issues`
                  )}
                </td>
                <td className="px-2.5 py-2 text-right">
                  {renderClickableCount(
                    String(row.chargeable.jobCardCount),
                    row.chargeable.jobCardCount > 0,
                    () => onDrillDown({ item: row.itemName, bucket: 'chargeable', ace: 'ALL' }),
                    `View Chargeable ${row.itemName} job cards`
                  )}
                </td>
                <td className="px-2.5 py-2 text-right font-semibold bg-slate-50/40">
                  {renderClickableCount(
                    row.totalQty > 0 ? formatQty(row.totalQty) : '-',
                    row.totalQty > 0,
                    () => onDrillDown({ item: row.itemName, bucket: 'ALL', ace: 'ALL' }),
                    `View all ${row.itemName} issues`
                  )}
                </td>
                <td className="px-2.5 py-2 text-right font-semibold bg-slate-50/40">
                  {renderClickableCount(
                    String(row.totalJobCardCount),
                    row.totalJobCardCount > 0,
                    () => onDrillDown({ item: row.itemName, bucket: 'ALL', ace: 'ALL' }),
                    `View all ${row.itemName} job cards`
                  )}
                </td>
                <td className="px-2 py-1.5">
                  {readOnly ? (
                    <div className="text-xs text-right font-mono tabular-nums text-slate-800">
                      {getNote(row.rowKey).declared || '-'}
                    </div>
                  ) : (
                    <input
                      type="text"
                      aria-label={`Declared disposal goods for ${row.itemName}`}
                      value={getNote(row.rowKey).declared}
                      onChange={(e) => onUpdateNote(row.rowKey, 'declared', e.target.value)}
                      placeholder="Enter qty"
                      className="print-input w-full px-2 py-1 text-xs text-right font-mono tabular-nums border border-transparent hover:border-slate-300 focus:border-[#1e40af] focus:outline-none rounded bg-transparent"
                    />
                  )}
                </td>
                <td className="px-2 py-1.5">
                  {readOnly ? (
                    <div className="text-xs text-slate-700">
                      {getNote(row.rowKey).remarks || ''}
                    </div>
                  ) : (
                    <input
                      type="text"
                      aria-label={`Remarks for ${row.itemName}`}
                      value={getNote(row.rowKey).remarks}
                      onChange={(e) => onUpdateNote(row.rowKey, 'remarks', e.target.value)}
                      placeholder="Add remark"
                      className="print-input w-full px-2 py-1 text-xs border border-transparent hover:border-slate-300 focus:border-[#1e40af] focus:outline-none rounded bg-transparent"
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Subtle print footer for signatures */}
        <div className="hidden print-only mt-12 pt-4 grid-cols-3 gap-12 text-xs text-black">
          <div className="flex justify-between items-end pt-8">
            <div className="border-t border-black pt-1.5 w-44 text-center">Prepared By</div>
            <div className="border-t border-black pt-1.5 w-44 text-center">Workshop Manager</div>
            <div className="border-t border-black pt-1.5 w-44 text-center">Authorized Signature</div>
          </div>
        </div>
      </div>

      {/* Mobile Cards View */}
      {mobileView === 'cards' && (
        <div className="no-print md:hidden px-4 pb-5 space-y-3">
          {report.orderedRows.map((row) => (
            <div key={row.rowKey} className="border border-slate-200 rounded-lg p-3.5 bg-white">
              <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-100">
                <div>
                  <div className="text-xs text-slate-500 font-mono tabular-nums">
                    Sl. {row.slNo} · {row.measure}
                  </div>
                  <div className="text-sm font-semibold text-slate-900">
                    {row.itemName}
                    {row.subLabel ? ` — ${row.subLabel}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onDrillDown({
                      item: row.itemName,
                      bucket: 'ALL',
                      ace: row.aceCategory ?? 'ALL',
                    })
                  }
                  className="text-right shrink-0"
                >
                  <div className="text-base font-bold font-mono tabular-nums text-[#1e40af]">
                    {formatQty(row.totalQty)}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {row.totalJobCardCount} JC
                  </div>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2.5 text-xs">
                <div>
                  <div className="text-slate-500 mb-0.5">Free / Warranty (1)</div>
                  <div className="font-mono tabular-nums font-medium text-slate-900">
                    {formatQty(row.free.qty)} {row.measure} · {row.free.jobCardCount} JC
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 mb-0.5">Chargeable (2)</div>
                  <div className="font-mono tabular-nums font-medium text-slate-900">
                    {formatQty(row.chargeable.qty)} {row.measure} · {row.chargeable.jobCardCount} JC
                  </div>
                </div>
              </div>

              {readOnly ? (
                (getNote(row.rowKey).declared || getNote(row.rowKey).remarks) && (
                  <div className="grid grid-cols-2 gap-2 pt-3 mt-2.5 border-t border-slate-100 text-xs">
                    <div>
                      <span className="text-slate-500">Declared: </span>
                      <span className="font-mono tabular-nums text-slate-900">
                        {getNote(row.rowKey).declared || '-'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Remarks: </span>
                      <span className="text-slate-800">{getNote(row.rowKey).remarks || '-'}</span>
                    </div>
                  </div>
                )
              ) : (
                <div className="grid grid-cols-2 gap-2 pt-3 mt-2.5 border-t border-slate-100">
                  <input
                    type="text"
                    value={getNote(row.rowKey).declared}
                    onChange={(e) => onUpdateNote(row.rowKey, 'declared', e.target.value)}
                    placeholder="Declared qty"
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:border-[#1e40af] focus:outline-none font-mono tabular-nums"
                  />
                  <input
                    type="text"
                    value={getNote(row.rowKey).remarks}
                    onChange={(e) => onUpdateNote(row.rowKey, 'remarks', e.target.value)}
                    placeholder="Remarks"
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-md focus:border-[#1e40af] focus:outline-none"
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Subtle footer metadata */}
      {engineOilNonAce.unclassifiedAceCount > 0 && (
        <div className="no-print px-4 sm:px-6 pb-4 text-xs text-amber-800">
          Note: {engineOilNonAce.unclassifiedAceCount} Engine Oil row(s) could not be matched to a
          confirmed ACE / Non ACE entry and were grouped under Non ACE. Check Sheet Setup for
          unmatched Job Card or Model details.
        </div>
      )}
    </section>
  );
}
