import {
  fmtInt,
  formatBillDateDisplay,
  formatBranchPrintLine,
  type ComputedEstimateTotals,
  type EstimateBranchInfo,
  type EstimateLabourLine,
  type EstimateVehicleInfo,
} from '../utils/estimateEngine';

interface LabourBillPrintSheetProps {
  branch: EstimateBranchInfo;
  vehicle: EstimateVehicleInfo;
  totals: ComputedEstimateTotals;
  labour: EstimateLabourLine[];
  isPreview?: boolean;
}

export function LabourBillPrintSheet({
  branch,
  vehicle,
  totals,
  labour,
  isPreview = false,
}: LabourBillPrintSheetProps) {
  const billDateText = formatBillDateDisplay(vehicle.billDate);
  const branchLineText = formatBranchPrintLine(branch.branchLine).replace(
    /^Brance\s*Name:/i,
    'Branch Name:'
  );

  const totalStdLabour = totals.labourTotal;
  const totalPayable = totals.labourDisAmt > 0 ? totals.labourAfterDis : totals.labourTotal;
  const effectiveDisPct =
    totalStdLabour > 0
      ? totals.labourDisAmt > 0
        ? Math.round((totals.labourDisAmt / totalStdLabour) * 100)
        : 0
      : 40;
  const payablePct = Math.max(0, 100 - effectiveDisPct);

  return (
    <div
      className={
        isPreview
          ? 'bg-white text-black mx-auto w-full max-w-[794px] min-w-[680px] px-10 py-8 border border-slate-300 shadow-sm text-[12px] leading-[1.35]'
          : 'estimate-print-sheet hidden print:block bg-white text-black px-8 py-6 text-[12px] leading-[1.35]'
      }
      style={{ fontFamily: 'Calibri, Arial, Helvetica, sans-serif' }}
    >
      {/* Top Letterhead */}
      <div className="flex items-center justify-between gap-3">
        {/* Left: Nitol-Niloy Emblem */}
        <div className="w-[100px] shrink-0 flex flex-col items-center justify-center">
          <svg
            viewBox="0 0 80 72"
            className="w-[46px] h-[40px]"
            role="img"
            aria-label="Nitol-Niloy Logo"
          >
            <ellipse cx="40" cy="36" rx="28" ry="33" fill="#dc2626" />
            <ellipse cx="40" cy="36" rx="22.5" ry="27.5" fill="#ffffff" />
            <path
              d="M27.5 55V17h6.8l11.5 22.8V17h6.7v38h-6.8L34.2 32.1V55h-6.7Z"
              fill="#dc2626"
            />
          </svg>
          <span className="text-[7.5px] font-bold tracking-tight text-[#b91c1c] leading-none mt-0.5 whitespace-nowrap">
            NITOL-NILOY
          </span>
        </div>

        {/* Center: Title, Branch & Subtitle */}
        <div className="flex-1 text-center leading-[1.32]">
          <div className="text-[19px] font-normal text-black tracking-tight">
            Nitol Motors Limited (Service Division)
          </div>
          <div className="text-[13.5px] font-normal text-black">
            {branchLineText}
          </div>
          <div className="text-[14px] font-normal text-black">
            Manual Labor Bill
          </div>
        </div>

        {/* Right: Tata Motors Wordmark */}
        <div className="w-[126px] shrink-0 text-right pr-1">
          <div className="text-[13px] font-extrabold tracking-tight leading-none text-black whitespace-nowrap">
            TATA MOTORS
          </div>
          <div className="text-[9px] font-normal mt-0.5 leading-tight text-slate-700 whitespace-nowrap">
            Connecting Aspirations
          </div>
        </div>
      </div>

      {/* Meta Details */}
      <div className="mt-8 space-y-1.5 text-[12.5px] leading-[1.45] text-black">
        <div className="grid grid-cols-[185px_1fr] items-baseline">
          <span>Bill Date :</span>
          <span className="font-bold tabular-nums">{billDateText}</span>
        </div>
        <div className="grid grid-cols-[185px_1fr] items-baseline">
          <span>Ref. Job Card No.:</span>
          <span className="font-bold tabular-nums">{vehicle.jobCardNo?.trim() || ''}</span>
        </div>
        <div className="grid grid-cols-[185px_1fr] items-baseline">
          <span>Customer&apos;s Name:</span>
          <span>{vehicle.customerName || ''}</span>
        </div>
        <div className="grid grid-cols-[185px_1fr] items-baseline">
          <span>Model:</span>
          <span className="font-bold">{vehicle.model || ''}</span>
        </div>
        <div className="grid grid-cols-[185px_1fr] items-baseline">
          <span>Chassis:</span>
          <span className="font-mono text-[11.5px]">{vehicle.chassisNo || ''}</span>
        </div>
        <div className="grid grid-cols-[185px_1fr] items-baseline">
          <span>Vehicle Reg. No.:</span>
          <span>{vehicle.vehRegNo || ''}</span>
        </div>
      </div>

      {/* Manual Labor Table */}
      <table className="estimate-print-table labour-bill-table mt-6 text-[12.5px] leading-[1.4] text-black">
        <colgroup>
          <col style={{ width: '9%' }} />
          <col style={{ width: '66%' }} />
          <col style={{ width: '25%' }} />
        </colgroup>
        <thead>
          <tr className="font-bold text-[12.5px]">
            <th className="py-2 px-1.5 text-center leading-tight">
              SL.
              <br />
              NO.
            </th>
            <th className="py-2 px-2 text-center">DESCRIPTION OF WORK</th>
            <th className="py-2 px-2 text-center leading-tight">
              STANDARD LABOR
              <br />
              AMOUNT
            </th>
          </tr>
        </thead>
        <tbody>
          {labour.length === 0 ? (
            <tr>
              <td className="py-3 px-1.5 text-center tabular-nums">1</td>
              <td className="py-3 px-2.5 text-left text-slate-500">No labour items added.</td>
              <td className="py-3 px-2.5 text-center tabular-nums">0</td>
            </tr>
          ) : (
            labour.map((item, idx) => (
              <tr key={item.id}>
                <td className="py-2 px-1.5 text-center tabular-nums">{idx + 1}</td>
                <td className="py-2 px-2.5 text-left">{item.description}</td>
                <td className="py-2 px-2.5 text-center tabular-nums">{fmtInt(item.price)}</td>
              </tr>
            ))
          )}
          <tr className="font-bold text-[12.5px]">
            <td colSpan={2} className="py-2 px-3 text-right">
              Total Standard Labour Amount
            </td>
            <td className="py-2 px-2.5 text-center tabular-nums">{fmtInt(totalStdLabour)}</td>
          </tr>
          <tr className="font-bold text-[12.5px]">
            <td colSpan={2} className="py-2 px-3 text-right">
              {payablePct}% of Total Standard Labour Charge
            </td>
            <td className="py-2 px-2.5 text-center tabular-nums">{fmtInt(totalPayable)}</td>
          </tr>
        </tbody>
      </table>

      {/* Signatory Footer */}
      <div className="estimate-print-block mt-28 flex items-center justify-between text-[12.5px] font-bold text-black">
        <span>Prepared By</span>
        <span className="pr-16">Checked By</span>
      </div>
    </div>
  );
}
