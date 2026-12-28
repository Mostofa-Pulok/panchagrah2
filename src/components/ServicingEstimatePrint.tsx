import { formatQty } from '../utils/reportEngine';
import { formatMoney } from '../utils/vehicleEngine';
import type { ServicingSlotConfig, SlotPricingBreakdown } from '../utils/servicingEngine';

export interface ServicingEstimateDetails {
  vehRegNo: string;
  customerName: string;
  address: string;
  runningKm: string;
  deliveryDate: string;
  printDate: string;
}

interface ServicingEstimatePrintProps {
  modelName: string;
  details: ServicingEstimateDetails;
  slots: ServicingSlotConfig[];
  pricings: SlotPricingBreakdown[];
  discountTotal: number;
  netPartsTotal: number;
  labourAmt: number;
  notes: string;
  isPreview?: boolean;
}

function formatDiscountCell(slot: ServicingSlotConfig, p: SlotPricingBreakdown): string {
  if (!p.canDiscount || p.discountAmount <= 0) return '';
  if (slot.discountType === 'percent' && slot.discountValue > 0) {
    return `${slot.discountValue}% (-${formatMoney(p.discountAmount)})`;
  }
  return `-${formatMoney(p.discountAmount)}`;
}

export function ServicingEstimatePrint({
  modelName,
  details,
  slots,
  pricings,
  discountTotal,
  netPartsTotal,
  labourAmt,
  notes,
  isPreview = false,
}: ServicingEstimatePrintProps) {
  const filledRows = slots
    .map((slot, idx) => ({ slot, p: pricings[idx] }))
    .filter((row) => row.p?.hasItem && row.p.qty > 0);

  const safeLabour = labourAmt > 0 && Number.isFinite(labourAmt) ? labourAmt : 0;
  const grandTotal = netPartsTotal + safeLabour;
  const hasAnyDiscount =
    discountTotal > 0 ||
    filledRows.some((r) => r.p.canDiscount && r.p.discountAmount > 0);
  const totalCols = hasAnyDiscount ? 7 : 6;
  const grandTotalSpan = hasAnyDiscount ? 5 : 4;

  return (
    <div
      className={
        isPreview
          ? 'bg-white text-black p-6 sm:p-8 mx-auto w-full max-w-[794px] border border-slate-300 shadow-sm text-[12px] leading-snug'
          : 'servicing-print-sheet hidden print:block bg-white text-black text-[12px] leading-snug'
      }
      style={{ fontFamily: 'Arial, Helvetica, "Plus Jakarta Sans", sans-serif' }}
    >
      {/* Letterhead matching Nitol Motors Ltd. (Service) official estimate sheet */}
      <div className="flex items-start justify-between gap-4 pb-2">
        {/* Left: Nitol-Niloy Emblem */}
        <div className="flex flex-col items-center shrink-0 w-[86px]">
          <svg
            viewBox="0 0 64 64"
            className="w-11 h-11"
            role="img"
            aria-label="Nitol-Niloy Logo"
          >
            <circle cx="32" cy="32" r="30" fill="#dc2626" />
            <path
              d="M21 47V17h7l12 18V17h6v30h-6.8L27 28.5V47h-6Z"
              fill="#ffffff"
            />
          </svg>
          <span className="text-[7px] font-bold tracking-wider text-[#dc2626] mt-0.5 whitespace-nowrap">
            NITOL·NILOY
          </span>
        </div>

        {/* Center: Workshop Name & Address */}
        <div className="text-center flex-1 pt-0.5">
          <div className="text-[18px] font-bold tracking-tight text-black leading-tight">
            NITOL MOTORS LTD. (SERVICE)
          </div>
          <div className="text-[12px] font-semibold text-black mt-0.5">
            Singpara, Panchagrah Sadar, Panchagrah
          </div>
        </div>

        {/* Right: Tata Motors Lockup */}
        <div className="text-right shrink-0 w-[108px] pt-1">
          <div className="text-[11px] font-extrabold tracking-wide text-black leading-none">
            TATA MOTORS
          </div>
          <div className="text-[8.5px] text-slate-700 mt-0.5 leading-tight">
            Connecting Aspirations
          </div>
        </div>
      </div>

      {/* Date */}
      <div className="text-right text-[11.5px] font-semibold text-black mt-2 mb-1">
        Date: {details.printDate || ''}
      </div>

      {/* Recipient Block */}
      <div className="text-[11.5px] text-black space-y-0.5 mb-4 min-h-[54px]">
        <div>TO,</div>
        <div className="font-medium min-h-[16px]">
          {details.customerName.trim() || '\u00A0'}
        </div>
        <div className="min-h-[16px]">
          {details.address.trim() || '\u00A0'}
        </div>
      </div>

      {/* Subject */}
      <div className="text-center text-[14.5px] font-bold text-black mb-4">
        Subject: Repair Estimate for Service.
      </div>

      {/* 2x2 Vehicle Details Grid */}
      <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-[11.5px] text-black mb-4">
        <div className="flex items-baseline gap-1.5">
          <span className="font-medium whitespace-nowrap">VEH. REG NO:</span>
          <span className="font-semibold flex-1 min-h-[15px]">
            {details.vehRegNo.trim() || '\u00A0'}
          </span>
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className="font-medium whitespace-nowrap">MODEL:</span>
          <span className="font-semibold flex-1">{modelName}</span>
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className="font-medium whitespace-nowrap">RUNNING KM:</span>
          <span className="font-semibold flex-1 min-h-[15px]">
            {details.runningKm.trim() || '\u00A0'}
          </span>
        </div>
        <div className="flex items-baseline gap-1.5">
          <span className="font-medium whitespace-nowrap">DELIVERY DATE:</span>
          <span className="font-semibold flex-1 min-h-[15px]">
            {details.deliveryDate.trim() || '\u00A0'}
          </span>
        </div>
      </div>

      {/* Salutation */}
      <div className="text-[11.5px] text-black mb-3">
        <div>Dear Sir,</div>
        <div>
          As per your recent query, we submit our offer for approximate repair estimate of the above
          vehicle.
        </div>
      </div>

      {/* Estimate Table */}
      <table className="servicing-estimate-table text-[11px] text-black">
        <thead>
          <tr>
            <th
              colSpan={totalCols}
              className="servicing-estimate-section-bar py-1 px-2 text-center font-bold text-[11.5px] tracking-wide"
            >
              ESTIMATE OF SPARE PARTS
            </th>
          </tr>
          <tr className="font-bold text-[10.5px]">
            <th className="py-1 px-1.5 text-center w-[42px]">SL.No</th>
            <th className="py-1 px-2 text-left">PARTS DESCRIPTION</th>
            <th className="py-1 px-2 text-right w-[74px]">UNIT PRICE</th>
            <th className="py-1 px-1.5 text-center w-[58px]">QTY</th>
            {hasAnyDiscount && (
              <th className="py-1 px-2 text-right w-[86px]">DISCOUNT</th>
            )}
            <th className="py-1 px-2 text-right w-[78px]">AMOUNT</th>
            <th className="py-1 px-2 text-left w-[90px]">REMARKS, IF ANY</th>
          </tr>
        </thead>
        <tbody>
          {filledRows.length === 0 ? (
            <tr>
              <td colSpan={totalCols} className="py-4 px-2 text-center text-slate-500">
                No spare parts selected yet.
              </td>
            </tr>
          ) : (
            filledRows.map(({ slot, p }, idx) => (
              <tr key={slot.id}>
                <td className="py-1 px-1.5 text-center tabular-nums">{idx + 1}</td>
                <td className="py-1 px-2">
                  <div className="leading-tight">
                    {p.description || p.itemCode}
                  </div>
                </td>
                <td className="py-1 px-2 text-right tabular-nums">
                  {formatMoney(p.unitPrice)}
                </td>
                <td className="py-1 px-1.5 text-center tabular-nums">
                  {formatQty(p.qty)}
                </td>
                {hasAnyDiscount && (
                  <td className="py-1 px-2 text-right tabular-nums">
                    {formatDiscountCell(slot, p)}
                  </td>
                )}
                <td className="py-1 px-2 text-right tabular-nums">
                  {formatMoney(p.netAmount)}
                </td>
                <td className="py-1 px-2">&nbsp;</td>
              </tr>
            ))
          )}

          {/* Spare Parts Subtotal */}
          <tr className="font-bold">
            <td colSpan={4} className="py-1.5 px-2 text-center">
              SUB TOTAL (SPARE)
            </td>
            {hasAnyDiscount && (
              <td className="py-1.5 px-2 text-right tabular-nums">
                {discountTotal > 0 ? `-${formatMoney(discountTotal)}` : ''}
              </td>
            )}
            <td className="py-1.5 px-2 text-right tabular-nums">
              {formatMoney(netPartsTotal)}
            </td>
            <td className="py-1.5 px-2">&nbsp;</td>
          </tr>

          {/* Optional Labor Charge Section */}
          {safeLabour > 0 && (
            <>
              <tr>
                <th
                  colSpan={totalCols}
                  className="servicing-estimate-section-bar py-1 px-2 text-center font-bold text-[11.5px] tracking-wide"
                >
                  ESTIMATE OF LABOR CHARGE
                </th>
              </tr>
              <tr>
                <td className="py-1 px-1.5 text-center tabular-nums">1</td>
                <td className="py-1 px-2">GENERAL SERVICE LABOR CHARGE</td>
                <td className="py-1 px-2 text-right tabular-nums">
                  {formatMoney(safeLabour)}
                </td>
                <td className="py-1 px-1.5 text-center tabular-nums">1</td>
                {hasAnyDiscount && <td className="py-1 px-2">&nbsp;</td>}
                <td className="py-1 px-2 text-right tabular-nums">
                  {formatMoney(safeLabour)}
                </td>
                <td className="py-1 px-2">&nbsp;</td>
              </tr>
              <tr className="font-bold">
                <td colSpan={4} className="py-1.5 px-2 text-center">
                  SUB TOTAL (LABOR)
                </td>
                {hasAnyDiscount && <td className="py-1.5 px-2">&nbsp;</td>}
                <td className="py-1.5 px-2 text-right tabular-nums">
                  {formatMoney(safeLabour)}
                </td>
                <td className="py-1.5 px-2">&nbsp;</td>
              </tr>
            </>
          )}

          {/* Final Grand Total */}
          <tr className="font-bold text-[11.5px]">
            <td colSpan={grandTotalSpan} className="py-1.5 px-2 text-center">
              {safeLabour > 0
                ? 'TOTAL ESTIMATED SPARE & LABOR AMOUNT'
                : 'TOTAL ESTIMATED AMOUNT'}
            </td>
            <td className="py-1.5 px-2 text-right tabular-nums">
              {formatMoney(grandTotal)}
            </td>
            <td className="py-1.5 px-2">&nbsp;</td>
          </tr>
        </tbody>
      </table>

      {notes.trim() && (
        <div className="mt-3 text-[11px] text-black">
          <span className="font-semibold">Note:</span> {notes.trim()}
        </div>
      )}
    </div>
  );
}
