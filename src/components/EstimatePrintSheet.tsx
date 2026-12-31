import {
  DEFAULT_TERMS,
  fmtDec2,
  fmtInt,
  fmtSmartDis,
  fmtSmartQty,
  formatBranchPrintLine,
  formatMobilePrintLine,
  type ComputedEstimateTotals,
  type EstimateBranchInfo,
  type EstimateLabourLine,
  type EstimateSignatory,
  type EstimateVehicleInfo,
} from '../utils/estimateEngine';

interface EstimatePrintSheetProps {
  branch: EstimateBranchInfo;
  vehicle: EstimateVehicleInfo;
  totals: ComputedEstimateTotals;
  labour: EstimateLabourLine[];
  remarks: string;
  signatory: EstimateSignatory;
  isPreview?: boolean;
}

export function EstimatePrintSheet({
  branch,
  vehicle,
  totals,
  labour,
  remarks,
  signatory,
  isPreview = false,
}: EstimatePrintSheetProps) {
  const subjectText = vehicle.vehRegNo.trim()
    ? `Estimated cost of vehicle repair works ${vehicle.vehRegNo.trim()}`
    : 'Estimated cost of vehicle repair works';

  const hasSignatory = Boolean(
    signatory.name.trim() || signatory.id.trim() || signatory.desig.trim()
  );

  return (
    <div
      className={
        isPreview
          ? 'bg-white text-black mx-auto w-full max-w-[794px] min-w-[720px] p-5 border border-slate-300 shadow-sm text-[10px] leading-[1.24]'
          : 'estimate-print-sheet hidden print:block bg-white text-black'
      }
      style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}
    >
      {/* Top Letterhead Box */}
      <div className="estimate-print-box px-3 py-2 flex items-center justify-between gap-2">
        {/* Left: Nitol-Niloy Emblem */}
        <div className="w-[104px] shrink-0 flex flex-col items-center justify-center">
          <svg
            viewBox="0 0 80 72"
            className="w-[54px] h-[48px]"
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
          <span className="text-[8.5px] font-bold tracking-tight text-[#b91c1c] leading-none mt-0.5 whitespace-nowrap">
            NITO-NILOY
          </span>
        </div>

        {/* Center: Branch Header */}
        <div className="flex-1 text-center leading-[1.3]">
          <div className="text-[13px] font-bold text-black">
            {branch.companyTitle || 'Nitol Motors Limited(Service)'}
          </div>
          <div className="text-[11px] font-bold text-black">
            {formatBranchPrintLine(branch.branchLine)}
          </div>
          <div className="text-[10.5px] font-bold text-black">
            {branch.addressLine.trim() || 'Singpara, Panchagar Sadar, Panchagar'}
          </div>
          <div className="text-[10.5px] font-bold text-black">
            {formatMobilePrintLine(branch.mobileLine)}
          </div>
        </div>

        {/* Right: Tata Motors Wordmark */}
        <div className="w-[132px] shrink-0 text-right pr-1">
          <div
            className="text-[13px] font-extrabold tracking-tight leading-none whitespace-nowrap"
            style={{ color: '#2563eb' }}
          >
            TATA MOTORS
          </div>
          <div
            className="text-[9.5px] font-normal mt-0.5 leading-tight whitespace-nowrap"
            style={{ color: '#3b82f6' }}
          >
            Connecting Aspirations
          </div>
        </div>
      </div>

      {/* Customer & Vehicle Meta Box */}
      <div className="estimate-print-box border-t-0 px-2 py-1.5 text-[8.8px] leading-[1.38] font-bold text-black">
        <div className="flex items-start justify-between gap-2">
          <div className="tabular-nums">Ref: {vehicle.refNo || ''}</div>
          <div className="text-right tabular-nums whitespace-nowrap">
            Print Date: {vehicle.printDate || ''}
          </div>
        </div>
        <div>To,</div>
        <div>Customer: {vehicle.customerName || ''}</div>
        <div>Adress: {vehicle.address || ''}</div>
        <div>Subject: {subjectText}</div>
        <div>Chassis No: {vehicle.chassisNo || ''}</div>
        <div>Model: {vehicle.model || ''}</div>
      </div>

      {/* Salutation Box */}
      <div className="estimate-print-box border-t-0 px-2 py-1 text-[8.6px] leading-[1.32] font-bold text-black">
        <div>Dear Sir,</div>
        <div>As Per your requirement we have prepared below the estimated cost of vehicle repair works.</div>
      </div>

      {/* Section Title Box */}
      <div className="estimate-print-box border-t-0 py-1 text-center text-[11.5px] font-bold text-black tracking-tight">
        Estimate Details
      </div>

      {/* A. Spare Parts Details */}
      <div className="mt-1.5 mb-1 text-[10.5px] font-bold text-black">A.Spare Parts Details</div>
      <table className="estimate-print-table text-[8.3px]">
        <colgroup>
          <col style={{ width: '3.2%' }} />
          <col style={{ width: '11.4%' }} />
          <col style={{ width: '21.8%' }} />
          <col style={{ width: '4.6%' }} />
          <col style={{ width: '6.4%' }} />
          <col style={{ width: '3.8%' }} />
          <col style={{ width: '7.0%' }} />
          <col style={{ width: '7.6%' }} />
          <col style={{ width: '4.6%' }} />
          <col style={{ width: '6.4%' }} />
          <col style={{ width: '7.6%' }} />
          <col style={{ width: '6.4%' }} />
          <col style={{ width: '9.2%' }} />
        </colgroup>
        <thead>
          <tr className="font-bold text-[7.8px] leading-[1.16]">
            <th className="py-1.5 px-0.5 text-center">SL</th>
            <th className="py-1.5 px-1 text-center">Part No</th>
            <th className="py-1.5 px-1 text-center">Description</th>
            <th className="py-1.5 px-0.5 text-center">Unit<br />Type</th>
            <th className="py-1.5 px-0.5 text-center">Offer<br />Status</th>
            <th className="py-1.5 px-0.5 text-center">Qty</th>
            <th className="py-1.5 px-0.5 text-center">Per Unit Price<br />W/O Vat</th>
            <th className="py-1.5 px-0.5 text-center">Total Price<br />W/O Vat</th>
            <th className="py-1.5 px-0.5 text-center">Dis(%)</th>
            <th className="py-1.5 px-0.5 text-center">Total Dis<br />Amt</th>
            <th className="py-1.5 px-0.5 text-center">Total Price After<br />Dis.</th>
            <th className="py-1.5 px-0.5 text-center">Total<br />VAT</th>
            <th className="py-1.5 px-0.5 text-center">Amount (Including<br />VAT)</th>
          </tr>
        </thead>
        <tbody>
          {totals.groupedParts.length === 0 ? (
            <tr>
              <td colSpan={13} className="py-3 text-center text-[8.5px]">
                No spare parts added.
              </td>
            </tr>
          ) : (
            totals.groupedParts.map((group) => (
              <GroupRows key={group.groupName} group={group} />
            ))
          )}

          {/* Grand Total Row (Spare Parts) */}
          <tr className="font-bold text-[8.3px]">
            <td colSpan={5} className="py-1 px-1 text-right">
              Total
            </td>
            <td className="py-1 px-0.5 text-center tabular-nums">
              {fmtSmartQty(totals.totalPartsQty)}
            </td>
            <td className="py-1 px-0.5 text-right tabular-nums">&nbsp;</td>
            <td className="py-1 px-0.5 text-right tabular-nums">{fmtInt(totals.partsWoVat)}</td>
            <td className="py-1 px-0.5 text-center">&nbsp;</td>
            <td className="py-1 px-0.5 text-right tabular-nums">
              {fmtSmartDis(totals.partsDisAmt)}
            </td>
            <td className="py-1 px-0.5 text-right tabular-nums">
              {fmtDec2(totals.partsAfterDis)}
            </td>
            <td className="py-1 px-0.5 text-right tabular-nums">{fmtInt(totals.partsVat)}</td>
            <td className="py-1 px-0.5 text-right tabular-nums">
              {fmtDec2(totals.partsInclVat)}
            </td>
          </tr>
        </tbody>
      </table>

      {/* B. Labour Charge Details */}
      <div className="estimate-print-block mt-2">
        <div className="mb-1 text-[10.5px] font-bold text-black">B.Labour Charge Details</div>
        <table className="estimate-print-table text-[8.3px]">
          <colgroup>
            <col style={{ width: '3.2%' }} />
            <col style={{ width: '71.4%' }} />
            <col style={{ width: '10.6%' }} />
            <col style={{ width: '14.8%' }} />
          </colgroup>
          <thead>
            <tr className="font-bold text-[8px]">
              <th className="py-1 px-0.5 text-center">SL</th>
              <th className="py-1 px-1 text-center">Job Description</th>
              <th className="py-1 px-1 text-center">Price</th>
              <th className="py-1 px-1 text-center">Total Price After Dis.</th>
            </tr>
          </thead>
          <tbody>
            {labour.length === 0 ? (
              <tr>
                <td className="py-1 px-0.5 text-center tabular-nums">1</td>
                <td className="py-1 px-1.5 text-left">&nbsp;</td>
                <td className="py-1 px-1 text-right tabular-nums">0</td>
                <td className="py-1 px-1 text-right tabular-nums">0</td>
              </tr>
            ) : (
              labour.map((item, idx) => (
                <tr key={item.id}>
                  <td className="py-1 px-0.5 text-center tabular-nums">{idx + 1}</td>
                  <td className="py-1 px-1.5 text-left">{item.description}</td>
                  <td className="py-1 px-1 text-right tabular-nums">{fmtInt(item.price)}</td>
                  <td className="py-1 px-1 text-right tabular-nums">{fmtInt(item.price)}</td>
                </tr>
              ))
            )}
            <tr className="font-bold">
              <td colSpan={2} className="py-1 px-1 text-right">
                Total
              </td>
              <td className="py-1 px-1 text-right tabular-nums">{fmtInt(totals.labourTotal)}</td>
              <td className="py-1 px-1 text-right tabular-nums">{fmtInt(totals.labourTotal)}</td>
            </tr>
            <tr className="font-bold">
              <td colSpan={3} className="py-1 px-1 text-right">
                Labour VAT 10%
              </td>
              <td className="py-1 px-1 text-right tabular-nums">{fmtInt(totals.labourVat)}</td>
            </tr>
            <tr className="font-bold">
              <td colSpan={3} className="py-1 px-1 text-right">
                Grand Total(A+B)
              </td>
              <td className="py-1 px-1 text-right tabular-nums">
                {fmtInt(totals.finalQuotationAmt)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Bottom Summary Block */}
      <div className="estimate-print-block mt-2.5 text-[9.5px] font-bold text-black space-y-1.5">
        <div>In-Word: {totals.inWords}</div>
        <div>
          Remarks:{remarks.trim() ? <span className="font-normal ml-1">{remarks.trim()}</span> : ''}
        </div>
        <div className="pt-2 space-y-1 text-[9.8px] tabular-nums">
          <div>Total Quotation W/O Vat Amt : {fmtInt(totals.grandTotalWoVat)} (Parts,Labour,Lub).</div>
          <div>Total Discount: {fmtInt(totals.grandTotalDiscount)} (Parts,Labour,Lub).</div>
          <div>Parts VAT: {fmtInt(totals.partsVat)}</div>
          <div>Labour VAT: {fmtInt(totals.labourVat)}</div>
          <div>Final Quotation Amt: {fmtInt(totals.finalQuotationAmt)}</div>
        </div>
      </div>

      {/* Terms & Conditions + Signatory Box */}
      <div className="estimate-print-block estimate-print-box mt-4 px-2 py-1.5 text-[8.2px] leading-[1.35] font-bold text-black">
        <div className="underline mb-0.5">Terms &amp; Conditons</div>
        <div className="space-y-0.5">
          {DEFAULT_TERMS.map((term, idx) => (
            <div key={idx}>{term}</div>
          ))}
        </div>

        <div className="mt-2 pt-0.5 space-y-0.5">
          <div>Best Regards</div>
          {hasSignatory ? (
            <>
              <div>Name: {signatory.name.trim()}</div>
              <div>ID: {signatory.id.trim()}</div>
              <div>Desig: {signatory.desig.trim()}</div>
            </>
          ) : (
            <>
              <div>Name:</div>
              <div>ID:</div>
              <div>Desig:</div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function GroupRows({
  group,
}: {
  group: ComputedEstimateTotals['groupedParts'][number];
}) {
  return (
    <>
      <tr className="font-bold text-[8.2px]">
        <td colSpan={13} className="py-1 px-1.5 text-left">
          {group.groupName}
        </td>
      </tr>
      {group.lines.map((line) => (
        <tr key={line.id} className="text-[8.1px] leading-[1.2]">
          <td className="py-1 px-0.5 text-center tabular-nums">{line.sl}</td>
          <td className="py-1 px-1 text-left font-mono text-[7.6px]">{line.partNo}</td>
          <td className="py-1 px-1 text-left">{line.description}</td>
          <td className="py-1 px-0.5 text-center">{line.unitType}</td>
          <td className="py-1 px-0.5 text-center">{line.offerStatus}</td>
          <td className="py-1 px-0.5 text-center tabular-nums">{fmtSmartQty(line.qty)}</td>
          <td className="py-1 px-0.5 text-right tabular-nums">{fmtInt(line.unitPriceWoVat)}</td>
          <td className="py-1 px-0.5 text-right tabular-nums">{fmtInt(line.totalPriceWoVat)}</td>
          <td className="py-1 px-0.5 text-center tabular-nums">
            {fmtSmartDis(line.discountPct)}
          </td>
          <td className="py-1 px-0.5 text-right tabular-nums">
            {fmtSmartDis(line.totalDisAmt)}
          </td>
          <td className="py-1 px-0.5 text-right tabular-nums">
            {fmtDec2(line.totalPriceAfterDis)}
          </td>
          <td className="py-1 px-0.5 text-right tabular-nums">{fmtInt(line.totalVat)}</td>
          <td className="py-1 px-0.5 text-right tabular-nums">{fmtDec2(line.amountInclVat)}</td>
        </tr>
      ))}
      <tr className="font-bold text-[8.2px]">
        <td colSpan={5} className="py-1 px-1 text-right">
          Sub Total ({group.groupName})
        </td>
        <td className="py-1 px-0.5 text-center tabular-nums">{fmtSmartQty(group.qty)}</td>
        <td className="py-1 px-0.5 text-right">&nbsp;</td>
        <td className="py-1 px-0.5 text-right tabular-nums">{fmtInt(group.totalPriceWoVat)}</td>
        <td className="py-1 px-0.5 text-center">&nbsp;</td>
        <td className="py-1 px-0.5 text-right tabular-nums">
          {fmtSmartDis(group.totalDisAmt)}
        </td>
        <td className="py-1 px-0.5 text-right tabular-nums">
          {fmtDec2(group.totalPriceAfterDis)}
        </td>
        <td className="py-1 px-0.5 text-right tabular-nums">{fmtInt(group.totalVat)}</td>
        <td className="py-1 px-0.5 text-right tabular-nums">{fmtDec2(group.amountInclVat)}</td>
      </tr>
    </>
  );
}
