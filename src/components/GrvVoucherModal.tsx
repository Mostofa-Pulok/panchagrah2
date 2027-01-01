import { useMemo } from 'react';
import { Printer, X } from 'lucide-react';
import type { GrvDocument } from '../utils/grvEngine';
import { formatDisplayDate, formatQty } from '../utils/reportEngine';
import { fmtTopDec, fmtTopInt, numberToTakaWords } from './GrvTopSheetModal';

export interface VoucherItemDraft {
  id: string;
  itemCode: string;
  description: string;
  qty: number;
  grvUnitPrice: number;
  origUnitPrice: number;
}

export interface GrvVoucherDraft {
  grvNo: string;
  dateText: string;
  vendorName: string;
  voucherNo: string;
  workshopName: string;
  items: VoucherItemDraft[];
}

/**
 * Reverse-calculates the Original Unit Price (excluding 5% TAX & 10% VAT) from GRV Purchase Price:
 *   GRV = Orig * 110 / 95  =>  Orig = GRV * 95 / 110
 * Snaps values within 0.05 of a whole Taka so e.g. 34.74 -> 30, 1621.05 -> 1400 cleanly.
 */
export function deriveOriginalUnitPrice(grvPurchasePrice: number): number {
  if (!Number.isFinite(grvPurchasePrice) || grvPurchasePrice <= 0) return 0;
  const raw = (grvPurchasePrice * 95) / 110;
  const nearest = Math.round(raw);
  if (Math.abs(raw - nearest) < 0.05) return nearest;
  return Math.round(raw * 100) / 100;
}

export function buildInitialVoucherDraft(doc: GrvDocument, workshopName: string): GrvVoucherDraft {
  const dateText = doc.isoDate ? formatDisplayDate(doc.isoDate) : doc.rawDate || '';
  const vendorName = (doc.source.sourceName || doc.source.raw || '').trim() || 'Local Vendor';
  const voucherNo = (doc.source.refNo || '').trim() || 'N/A';

  const items: VoucherItemDraft[] = doc.items.map((item) => ({
    id: item.id,
    itemCode: item.itemCode || '—',
    description: item.description || '—',
    qty: item.qty,
    grvUnitPrice: item.purchasePrice,
    origUnitPrice: deriveOriginalUnitPrice(item.purchasePrice),
  }));

  return {
    grvNo: doc.grvNo,
    dateText,
    vendorName,
    voucherNo,
    workshopName: workshopName?.trim() || 'PTS Panchagrah',
    items,
  };
}

function fmtVoucherRate(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const isCleanInt = Math.abs(val - Math.round(val)) < 0.005;
  return val.toLocaleString('en-US', {
    minimumFractionDigits: isCleanInt ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function computeVoucherTotals(items: VoucherItemDraft[]) {
  let totalQty = 0;
  let totalOriginal = 0;
  let totalGrv = 0;

  const computedItems = items.map((item) => {
    const lineOrig = Math.round(item.origUnitPrice * item.qty * 100) / 100;
    const lineGrv = Math.round(item.grvUnitPrice * item.qty * 100) / 100;
    totalQty += item.qty;
    totalOriginal += lineOrig;
    totalGrv += lineGrv;
    return {
      ...item,
      lineOrig,
      lineGrv,
    };
  });

  const grossForTax = (totalOriginal * 100) / 95;
  const tax = grossForTax * 0.05;
  const vat = grossForTax * 0.1;
  const grandWithTaxVat = Math.round(totalOriginal + tax + vat);

  return {
    computedItems,
    totalQty,
    totalOriginal,
    totalGrv,
    tax,
    vat,
    grandWithTaxVat,
  };
}

export function GrvVoucherPrint({ draft }: { draft: GrvVoucherDraft }) {
  const { computedItems, totalQty, totalOriginal } = useMemo(
    () => computeVoucherTotals(draft.items),
    [draft.items]
  );

  return (
    <div className="hidden grv-voucher-print">
      <div className="border-2 border-black p-5">
        {/* Vendor Cash Memo / Voucher Header */}
        <div className="text-center border-b-2 border-black pb-3 mb-3">
          <div className="text-[10pt] font-semibold tracking-[0.14em] uppercase text-black">
            Cash Memo / Local Purchase Voucher
          </div>
          <h2 className="text-[17pt] font-bold text-black leading-tight mt-1">
            {draft.vendorName}
          </h2>
        </div>

        {/* Meta Info Row */}
        <div className="grid grid-cols-2 gap-4 text-[9.5pt] text-black mb-3 pb-2 border-b border-black">
          <div className="space-y-1">
            <div>
              <span className="font-bold">Bill To:</span> NITOL MOTORS LTD. ({draft.workshopName})
            </div>
            <div>
              <span className="font-bold">Voucher / Bill No:</span>{' '}
              <span className="font-mono font-semibold">{draft.voucherNo || 'N/A'}</span>
            </div>
          </div>
          <div className="space-y-1 text-right">
            <div>
              <span className="font-bold">Date:</span>{' '}
              <span className="font-mono">{draft.dateText || '—'}</span>
            </div>
            <div>
              <span className="font-bold">GRV Ref:</span>{' '}
              <span className="font-mono font-semibold">#{draft.grvNo}</span>
            </div>
          </div>
        </div>

        {/* Voucher Items Table */}
        <table className="grv-voucher-table w-full text-[9.2pt] text-black">
          <thead>
            <tr>
              <th className="w-[6%] text-center">SL</th>
              <th className="w-[18%] text-left">Item Code</th>
              <th className="w-[40%] text-left">Particulars / Description</th>
              <th className="w-[9%] text-center">Qty</th>
              <th className="w-[13%] text-right">Rate (Tk.)</th>
              <th className="w-[14%] text-right">Amount (Tk.)</th>
            </tr>
          </thead>
          <tbody>
            {computedItems.map((item, idx) => (
              <tr key={item.id}>
                <td className="text-center font-mono tabular-nums">{idx + 1}</td>
                <td className="font-mono text-[8.5pt]">{item.itemCode}</td>
                <td>{item.description}</td>
                <td className="text-center font-mono tabular-nums">{formatQty(item.qty)}</td>
                <td className="text-right font-mono tabular-nums">
                  {fmtVoucherRate(item.origUnitPrice)}
                </td>
                <td className="text-right font-mono tabular-nums font-semibold">
                  {fmtVoucherRate(item.lineOrig)}
                </td>
              </tr>
            ))}
            <tr className="font-bold">
              <td colSpan={3} className="text-right pr-2 py-1.5">
                TOTAL
              </td>
              <td className="text-center font-mono tabular-nums py-1.5">
                {formatQty(totalQty)}
              </td>
              <td className="py-1.5" />
              <td className="text-right font-mono tabular-nums py-1.5">
                {fmtVoucherRate(totalOriginal)}
              </td>
            </tr>
          </tbody>
        </table>

        <div className="mt-3 text-[9.5pt] text-black">
          <span className="font-bold">In Word:</span> {numberToTakaWords(totalOriginal)}
        </div>

        <div className="mt-16 pt-2 grid grid-cols-3 gap-6 text-center text-[9.2pt] font-bold text-black break-inside-avoid">
          <div>
            <div className="border-t border-black pt-1 mx-4">Prepared By</div>
          </div>
          <div>
            <div className="border-t border-black pt-1 mx-4">Received By</div>
          </div>
          <div>
            <div className="border-t border-black pt-1 mx-4">Supplier / Authorized Signature</div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface GrvVoucherModalProps {
  draft: GrvVoucherDraft;
  onChange: (next: GrvVoucherDraft) => void;
  onPrint: () => void;
  onClose: () => void;
}

export function GrvVoucherModal({
  draft,
  onChange,
  onPrint,
  onClose,
}: GrvVoucherModalProps) {
  const { computedItems, totalQty, totalOriginal, totalGrv, tax, vat, grandWithTaxVat } = useMemo(
    () => computeVoucherTotals(draft.items),
    [draft.items]
  );

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Local Purchase Voucher for GRV ${draft.grvNo}`}
        className="w-full max-w-[920px] max-h-[92vh] bg-white rounded-xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              Local Purchase Voucher — GRV #{draft.grvNo}
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
              Original price calculated from GRV Pur. Price (Pur. Price × 95 ÷ 110, excluding 5% TAX &amp; 10% VAT).
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onPrint}
              className="inline-flex items-center gap-1.5 h-9 px-4 text-xs sm:text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              Print Voucher
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close voucher preview"
              className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Voucher Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {/* Quick editable metadata fields */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Supplier / Vendor Name
              </label>
              <input
                type="text"
                value={draft.vendorName}
                onChange={(e) => onChange({ ...draft, vendorName: e.target.value })}
                className="w-full h-9 px-2.5 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1e40af]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Voucher / Bill No
              </label>
              <input
                type="text"
                value={draft.voucherNo}
                onChange={(e) => onChange({ ...draft, voucherNo: e.target.value })}
                className="w-full h-9 px-2.5 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1e40af]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Date</label>
              <input
                type="text"
                value={draft.dateText}
                onChange={(e) => onChange({ ...draft, dateText: e.target.value })}
                className="w-full h-9 px-2.5 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1e40af]"
              />
            </div>
          </div>

          {/* Authentic Local Voucher Sheet Preview */}
          <div className="border-2 border-slate-800 rounded-sm bg-white p-4 sm:p-6 space-y-4">
            <div className="text-center border-b-2 border-slate-800 pb-3">
              <div className="text-[11px] font-semibold tracking-[0.14em] uppercase text-slate-600">
                Cash Memo / Local Purchase Voucher
              </div>
              <h3 className="text-lg sm:text-xl font-bold text-slate-900 mt-0.5">
                {draft.vendorName || 'Local Vendor'}
              </h3>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 text-xs sm:text-sm text-slate-800 border-b border-slate-300 pb-2.5">
              <div className="space-y-0.5">
                <div>
                  <span className="font-semibold">Bill To:</span> NITOL MOTORS LTD. ({draft.workshopName})
                </div>
                <div>
                  <span className="font-semibold">Voucher / Bill No:</span>{' '}
                  <span className="font-mono font-semibold">{draft.voucherNo || 'N/A'}</span>
                </div>
              </div>
              <div className="space-y-0.5 sm:text-right">
                <div>
                  <span className="font-semibold">Date:</span>{' '}
                  <span className="font-mono">{draft.dateText || '—'}</span>
                </div>
                <div>
                  <span className="font-semibold">GRV Ref:</span>{' '}
                  <span className="font-mono font-semibold">#{draft.grvNo}</span>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse min-w-[600px]">
                <thead className="bg-slate-100 text-slate-900">
                  <tr>
                    <th className="border border-slate-400 px-2 py-2 text-center w-10">SL</th>
                    <th className="border border-slate-400 px-2 py-2 text-left w-28">Item Code</th>
                    <th className="border border-slate-400 px-2 py-2 text-left">
                      Particulars / Description
                    </th>
                    <th className="border border-slate-400 px-2 py-2 text-center w-16">Qty</th>
                    <th className="border border-slate-400 px-2 py-2 text-right w-24 text-slate-500 font-medium">
                      GRV Price
                    </th>
                    <th className="border border-slate-400 px-2 py-2 text-right w-24">
                      Orig. Rate
                    </th>
                    <th className="border border-slate-400 px-2 py-2 text-right w-28">
                      Amount (Tk.)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {computedItems.map((item, idx) => (
                    <tr key={item.id} className="bg-white">
                      <td className="border border-slate-300 px-2 py-1.5 text-center font-mono tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 font-mono text-[11px] text-slate-800">
                        {item.itemCode}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-slate-900">
                        {item.description}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center font-mono tabular-nums">
                        {formatQty(item.qty)}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums text-slate-400">
                        {fmtVoucherRate(item.grvUnitPrice)}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums font-semibold text-[#1e40af]">
                        {fmtVoucherRate(item.origUnitPrice)}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {fmtVoucherRate(item.lineOrig)}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-100 font-bold text-slate-900">
                    <td colSpan={3} className="border border-slate-400 px-2 py-2 text-right">
                      TOTAL (Original Bill)
                    </td>
                    <td className="border border-slate-400 px-2 py-2 text-center font-mono tabular-nums">
                      {formatQty(totalQty)}
                    </td>
                    <td className="border border-slate-400 px-2 py-2 text-right font-mono tabular-nums text-slate-500 font-normal">
                      {fmtTopDec(totalGrv)}
                    </td>
                    <td className="border border-slate-400 px-2 py-2" />
                    <td className="border border-slate-400 px-2 py-2 text-right font-mono tabular-nums text-[#1e40af]">
                      {fmtVoucherRate(totalOriginal)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="text-xs sm:text-sm font-bold text-slate-900">
              In Word: <span className="text-[#1e40af]">{numberToTakaWords(totalOriginal)}</span>
            </div>

            {/* Tax/VAT reconciliation strip (preview only, not printed on clean local voucher) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-xs">
              <div>
                <div className="text-slate-500">Original Total</div>
                <div className="font-mono font-bold text-slate-900">৳{fmtVoucherRate(totalOriginal)}</div>
              </div>
              <div>
                <div className="text-slate-500">Add: TAX 5%</div>
                <div className="font-mono font-semibold text-slate-800">৳{fmtTopDec(tax)}</div>
              </div>
              <div>
                <div className="text-slate-500">Add: VAT 10%</div>
                <div className="font-mono font-semibold text-slate-800">৳{fmtTopDec(vat)}</div>
              </div>
              <div>
                <div className="text-slate-500">GRV Total (Round)</div>
                <div className="font-mono font-bold text-[#1e40af]">৳{fmtTopInt(grandWithTaxVat)}</div>
              </div>
            </div>

            <div className="pt-8 grid grid-cols-3 gap-4 text-center text-xs font-semibold text-slate-700">
              <div className="border-t border-slate-400 pt-1.5 mx-2">Prepared By</div>
              <div className="border-t border-slate-400 pt-1.5 mx-2">Received By</div>
              <div className="border-t border-slate-400 pt-1.5 mx-2">
                Supplier / Authorized Signature
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
