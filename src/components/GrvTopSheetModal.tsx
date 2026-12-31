import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Printer, X } from 'lucide-react';
import type { GrvDocument } from '../utils/grvEngine';

export interface TopSheetRowDraft {
  id: string;
  date: string;
  grvNo: string;
  grvDate: string;
  voucherNo: string;
  supplierName: string;
  billAmount: string;
  remarks: string;
}

export interface TopSheetHeaderDraft {
  branchName: string;
  periodLabel: string;
  refSerial: string;
  headerDate: string;
}

export interface TopSheetComputedRow extends TopSheetRowDraft {
  bill: number;
  tax: number;
  vat: number;
  total: number;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatGrvShortDate(isoDate: string | null, fallback = ''): string {
  if (!isoDate) return fallback;
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return fallback || isoDate;
  const monthIdx = Number.parseInt(m[2], 10) - 1;
  return `${m[3]}-${SHORT_MONTHS[monthIdx] ?? m[2]}-${m[1].slice(2)}`;
}

export function formatGrvHeaderDate(isoDate: string | null): string {
  if (!isoDate) {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    return `${dd}.${mm}.${now.getFullYear()}`;
  }
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  return `${m[3]}.${m[2]}.${m[1]}`;
}

export function deriveTopSheetPeriodLabel(
  startDate: string,
  endDate: string,
  docs: GrvDocument[]
): string {
  const fromIso =
    startDate ||
    docs
      .map((d) => d.isoDate)
      .filter((x): x is string => Boolean(x))
      .sort()[0] ||
    '';
  const toIso =
    endDate ||
    docs
      .map((d) => d.isoDate)
      .filter((x): x is string => Boolean(x))
      .sort()
      .slice(-1)[0] ||
    '';

  const m1 = fromIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const m2 = toIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);

  if (m1 && m2 && m1[1] === m2[1] && m1[2] === m2[2]) {
    const mon = SHORT_MONTHS[Number.parseInt(m1[2], 10) - 1] ?? m1[2];
    return `${mon}-(${m1[3]}-${m2[3]})'${m1[1]}`;
  }
  if (m1 && m2) {
    const mon1 = SHORT_MONTHS[Number.parseInt(m1[2], 10) - 1] ?? m1[2];
    const mon2 = SHORT_MONTHS[Number.parseInt(m2[2], 10) - 1] ?? m2[2];
    return `${m1[3]} ${mon1} ${m1[1]} - ${m2[3]} ${mon2} ${m2[1]}`;
  }
  return 'Custom Period';
}

export function compareGrvNoAsc(a: string, b: string): number {
  const na = Number.parseFloat(a.replace(/[^0-9.]/g, ''));
  const nb = Number.parseFloat(b.replace(/[^0-9.]/g, ''));
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) {
    return na - nb;
  }
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Forward-calculates Tax (5% on gross-of-tax base) and VAT (10% on gross-of-tax base)
 * from Bill Amount (excluding VAT & TAX):
 *   TAX = ((bill * 100 / 95) * 5%)
 *   VAT = ((bill * 100 / 95) * 10%)
 *   TOTAL = Math.round(bill + TAX + VAT)
 */
export function computeTopSheetRowMath(billAmountRaw: string | number): {
  bill: number;
  tax: number;
  vat: number;
  total: number;
} {
  const num =
    typeof billAmountRaw === 'number'
      ? billAmountRaw
      : Number.parseFloat(String(billAmountRaw).replace(/,/g, '').trim());
  const bill = Number.isFinite(num) && num > 0 ? num : 0;
  const grossForTax = (bill * 100) / 95;
  const tax = grossForTax * 0.05;
  const vat = grossForTax * 0.1;
  const total = Math.round(bill + tax + vat);
  return { bill, tax, vat, total };
}

/**
 * Reverse-calculates Bill Amount (excluding VAT & TAX) from total GRV amount:
 *   total = bill * (1 + 5/95 + 10/95) = bill * (110/95)
 *   => bill = Math.round(total * 95 / 110)
 */
export function deriveBillFromGrvTotal(grvTotal: number): number {
  if (!Number.isFinite(grvTotal) || grvTotal <= 0) return 0;
  return Math.round((grvTotal * 95) / 110);
}

export function buildInitialTopSheetRows(
  docs: GrvDocument[],
  getDocTotal: (doc: GrvDocument) => number
): TopSheetRowDraft[] {
  const sorted = [...docs].sort((a, b) => compareGrvNoAsc(a.grvNo, b.grvNo));
  return sorted.map((doc) => {
    const grvDate = formatGrvShortDate(doc.isoDate, doc.rawDate || '');
    const bill = deriveBillFromGrvTotal(getDocTotal(doc));
    const voucher = (doc.source.refNo || '').trim() || 'N/A';
    return {
      id: doc.grvNo,
      date: grvDate,
      grvNo: doc.grvNo,
      grvDate,
      voucherNo: voucher,
      supplierName: (doc.source.sourceName || doc.source.raw || '').trim() || '—',
      billAmount: bill > 0 ? String(bill) : '0',
      remarks: '',
    };
  });
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o > 0 ? `${TENS[t]} ${ONES[o]}` : TENS[t];
}

function threeDigitsToWords(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h === 0) return twoDigitsToWords(rem);
  if (rem === 0) return `${ONES[h]} Hundred`;
  return `${ONES[h]} Hundred and ${twoDigitsToWords(rem)}`;
}

/** Converts integer BDT amount into Indian/Bangladesh English words ending in "Taka Only". */
export function numberToTakaWords(amount: number): string {
  const n = Math.round(Math.abs(amount));
  if (n === 0) return 'Zero Taka Only';

  const parts: string[] = [];
  let rem = n;

  const crore = Math.floor(rem / 10000000);
  rem %= 10000000;
  const lakh = Math.floor(rem / 100000);
  rem %= 100000;
  const thousand = Math.floor(rem / 1000);
  rem %= 1000;

  if (crore > 0) parts.push(`${numberToTakaWordsCore(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitsToWords(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitsToWords(thousand)} Thousand`);
  if (rem > 0) parts.push(threeDigitsToWords(rem));

  return `${parts.join(' ')} Taka Only`;
}

function numberToTakaWordsCore(n: number): string {
  return numberToTakaWords(n).replace(/ Taka Only$/, '');
}

export function fmtTopInt(val: number): string {
  return Math.round(val).toLocaleString('en-US');
}

export function fmtTopDec(val: number): string {
  return val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function computeTopSheetTotals(rows: TopSheetRowDraft[]): {
  computedRows: TopSheetComputedRow[];
  totalBill: number;
  totalTax: number;
  totalVat: number;
  totalAmount: number;
} {
  let totalBill = 0;
  let totalTax = 0;
  let totalVat = 0;
  let totalAmount = 0;

  const computedRows = rows.map((r) => {
    const math = computeTopSheetRowMath(r.billAmount);
    totalBill += math.bill;
    totalTax += math.tax;
    totalVat += math.vat;
    totalAmount += math.total;
    return {
      ...r,
      ...math,
    };
  });

  return {
    computedRows,
    totalBill: Math.round(totalBill),
    totalTax: Math.round(totalTax),
    totalVat: Math.round(totalVat),
    totalAmount: Math.round(totalAmount),
  };
}

interface GrvTopSheetPrintProps {
  header: TopSheetHeaderDraft;
  rows: TopSheetRowDraft[];
}

/** Dedicated A4 Landscape print view for the Local (LP) GRV Top Sheet. */
export function GrvTopSheetPrint({ header, rows }: GrvTopSheetPrintProps) {
  const { computedRows, totalBill, totalTax, totalVat, totalAmount } = useMemo(
    () => computeTopSheetTotals(rows),
    [rows]
  );

  return (
    <div className="hidden grv-topsheet-print">
      <div className="text-center mb-1">
        <h2 className="text-[15pt] font-bold text-black leading-tight">
          NITOL MOTORS LTD (SERVICE )
        </h2>
        <p className="text-[11.5pt] font-bold text-black leading-tight mt-0.5">
          Branch Name: {header.branchName || 'PTS Panchagarh'}
        </p>
        <p className="text-[11.5pt] font-bold text-black leading-tight mt-0.5">
          Spare Parts Purchase
        </p>
        <p className="text-[11pt] font-bold text-black leading-tight mt-0.5">
          For The Period Of {header.periodLabel || ''}
        </p>
      </div>

      <div className="flex flex-col items-end text-[9.5pt] font-bold leading-snug mb-1.5">
        <div className="text-[#dc2626] min-w-[125px] text-right">
          Ref: Pan - {header.refSerial ? header.refSerial : <span className="inline-block w-8 border-b border-transparent" />}
        </div>
        <div className="text-black min-w-[155px] text-right">
          Date:&nbsp;&nbsp;{header.headerDate}
        </div>
      </div>

      <table className="grv-topsheet-table w-full text-[9pt] text-black">
        <thead>
          <tr>
            <th className="w-[4.5%]">
              SL
              <br />
              NO
            </th>
            <th className="w-[8.8%]">DATE</th>
            <th className="w-[6.2%]">GRV NO</th>
            <th className="w-[8.8%]">GRV DATE</th>
            <th className="w-[8.5%]">
              VOUCHER
              <br />
              NO
            </th>
            <th className="w-[24.2%]">SUPPLIERS NAME</th>
            <th className="w-[10.5%]">
              BILL AMOUNT
              <br />
              (EXCLUDING
              <br />
              VAT &amp; TAX)
            </th>
            <th className="w-[7.2%]">
              ADD:
              <br />
              TAX 5%
            </th>
            <th className="w-[7.2%]">
              ADD:
              <br />
              VAT 10%
            </th>
            <th className="w-[7.6%]">
              TOTAL
              <br />
              AMOUNT
            </th>
            <th className="w-[6.5%]">REMARKS</th>
          </tr>
        </thead>
        <tbody>
          {computedRows.map((row, idx) => (
            <tr key={`${row.id}-${idx}`}>
              <td className="text-center font-mono tabular-nums">{idx + 1}</td>
              <td className="text-center whitespace-nowrap">{row.date}</td>
              <td className="text-center font-mono tabular-nums">{row.grvNo}</td>
              <td className="text-center whitespace-nowrap">{row.grvDate}</td>
              <td className="text-center">{row.voucherNo || 'N/A'}</td>
              <td className="text-left px-1.5">{row.supplierName}</td>
              <td className="text-right font-mono tabular-nums px-1.5">
                {fmtTopInt(row.bill)}
              </td>
              <td className="text-right font-mono tabular-nums px-1.5">
                {fmtTopDec(row.tax)}
              </td>
              <td className="text-right font-mono tabular-nums px-1.5">
                {fmtTopDec(row.vat)}
              </td>
              <td className="text-right font-mono tabular-nums px-1.5">
                {fmtTopInt(row.total)}
              </td>
              <td className="text-left px-1">{row.remarks}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <td colSpan={6} className="text-center py-1">
              TOTAL
            </td>
            <td className="text-right font-mono tabular-nums px-1.5 py-1">
              {fmtTopInt(totalBill)}
            </td>
            <td className="text-right font-mono tabular-nums px-1.5 py-1">
              {fmtTopInt(totalTax)}
            </td>
            <td className="text-right font-mono tabular-nums px-1.5 py-1">
              {fmtTopInt(totalVat)}
            </td>
            <td className="text-right font-mono tabular-nums px-1.5 py-1">
              {fmtTopInt(totalAmount)}
            </td>
            <td className="py-1" />
          </tr>
        </tbody>
      </table>

      <div className="mt-3 text-[9.5pt] font-bold text-black pl-2">
        In Word: {numberToTakaWords(totalBill)}
      </div>

      <div className="mt-12 pt-2 px-4 grid grid-cols-5 gap-4 text-center text-[9.5pt] font-bold text-black break-inside-avoid">
        <div>Prepared By</div>
        <div>Checked By</div>
        <div>Branch Accounts</div>
        <div>Parts Coordinator</div>
        <div>Approved By</div>
      </div>
    </div>
  );
}

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function parseFlexibleDate(value: string): { year: number; month: number; day: number } | null {
  const s = value.trim();
  if (!s) return null;

  // DD-Mon-YY or DD-Mon-YYYY (e.g. 29-Sep-26)
  const monMatch = s.match(/^(\d{1,2})[-/\s]([A-Za-z]{3,})[-/\s](\d{2,4})$/);
  if (monMatch) {
    const day = Number.parseInt(monMatch[1], 10);
    const monStr = monMatch[2].slice(0, 3).toLowerCase();
    const month = SHORT_MONTHS.findIndex((m) => m.toLowerCase() === monStr);
    let year = Number.parseInt(monMatch[3], 10);
    if (year < 100) year += 2000;
    if (month >= 0 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }

  // DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (dmyMatch) {
    const day = Number.parseInt(dmyMatch[1], 10);
    const month = Number.parseInt(dmyMatch[2], 10) - 1;
    let year = Number.parseInt(dmyMatch[3], 10);
    if (year < 100) year += 2000;
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }

  // YYYY-MM-DD
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const year = Number.parseInt(isoMatch[1], 10);
    const month = Number.parseInt(isoMatch[2], 10) - 1;
    const day = Number.parseInt(isoMatch[3], 10);
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }

  return null;
}

function formatDateFromParts(
  year: number,
  month: number,
  day: number,
  format: 'short' | 'dots'
): string {
  const dd = String(day).padStart(2, '0');
  if (format === 'dots') {
    const mm = String(month + 1).padStart(2, '0');
    return `${dd}.${mm}.${year}`;
  }
  return `${dd}-${SHORT_MONTHS[month] ?? 'Jan'}-${String(year).slice(2)}`;
}

interface DatePopupFieldProps {
  value: string;
  onChange: (next: string) => void;
  format: 'short' | 'dots';
  placeholder?: string;
  inputClassName?: string;
}

function DatePopupField({
  value,
  onChange,
  format,
  placeholder,
  inputClassName,
}: DatePopupFieldProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });
  const parsed = useMemo(() => parseFlexibleDate(value), [value]);
  const [viewYear, setViewYear] = useState(() => parsed?.year ?? new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => parsed?.month ?? new Date().getMonth());

  const triggerRef = useRef<HTMLInputElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);

  const openCalendar = () => {
    const now = new Date();
    const p = parseFlexibleDate(value);
    setViewYear(p?.year ?? now.getFullYear());
    setViewMonth(p?.month ?? now.getMonth());

    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const popupW = 264;
      const popupH = 296;
      const openUp =
        window.innerHeight - rect.bottom < popupH + 12 && rect.top > popupH + 12;
      const left = Math.min(
        Math.max(8, rect.left),
        Math.max(8, window.innerWidth - popupW - 8)
      );
      const top = openUp ? Math.max(8, rect.top - popupH - 4) : rect.bottom + 4;
      setCoords({ top, left, openUp });
    }
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popupRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleScrollOrResize = () => {
      setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open]);

  const stepMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const today = new Date();
  const isToday = (d: number) =>
    d === today.getDate() &&
    viewMonth === today.getMonth() &&
    viewYear === today.getFullYear();
  const isSelected = (d: number) =>
    Boolean(parsed && d === parsed.day && viewMonth === parsed.month && viewYear === parsed.year);

  const pickDay = (day: number) => {
    onChange(formatDateFromParts(viewYear, viewMonth, day, format));
    setOpen(false);
  };

  const pickToday = () => {
    const t = new Date();
    onChange(formatDateFromParts(t.getFullYear(), t.getMonth(), t.getDate(), format));
    setOpen(false);
  };

  return (
    <div className="relative flex items-center">
      <input
        ref={triggerRef}
        type="text"
        value={value}
        placeholder={placeholder}
        onClick={openCalendar}
        onFocus={openCalendar}
        onChange={(e) => onChange(e.target.value)}
        className={inputClassName}
      />
      {format === 'dots' && (
        <button
          type="button"
          onClick={() => (open ? setOpen(false) : openCalendar())}
          aria-label="Open calendar"
          className="absolute right-2 text-slate-400 hover:text-[#1e40af] cursor-pointer"
        >
          <Calendar className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
      {open && (
        <div
          ref={popupRef}
          style={{ position: 'fixed', top: coords.top, left: coords.left, width: 264 }}
          className="z-[80] bg-white border border-slate-200 rounded-xl shadow-2xl p-3 select-none"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              aria-label="Previous month"
              className="w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <span className="text-xs font-bold text-slate-900">
              {FULL_MONTHS[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={() => stepMonth(1)}
              aria-label="Next month"
              className="w-7 h-7 inline-flex items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center mb-1">
            {WEEKDAYS.map((w) => (
              <div key={w} className="text-[10px] font-semibold text-slate-400 py-1">
                {w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center">
            {cells.map((day, i) =>
              day === null ? (
                <div key={`empty-${i}`} className="h-7" />
              ) : (
                <button
                  key={`day-${day}`}
                  type="button"
                  onClick={() => pickDay(day)}
                  className={`h-7 w-full text-xs font-mono rounded-md transition-colors cursor-pointer ${
                    isSelected(day)
                      ? 'bg-[#1e40af] text-white font-bold'
                      : isToday(day)
                        ? 'bg-blue-50 text-[#1e40af] font-semibold ring-1 ring-blue-200 hover:bg-blue-100'
                        : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {day}
                </button>
              )
            )}
          </div>

          <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between">
            <button
              type="button"
              onClick={pickToday}
              className="text-[11px] font-semibold text-[#1e40af] hover:underline cursor-pointer"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface GrvTopSheetModalProps {
  header: TopSheetHeaderDraft;
  rows: TopSheetRowDraft[];
  onChangeHeader: (next: TopSheetHeaderDraft) => void;
  onChangeRows: (next: TopSheetRowDraft[]) => void;
  onPrint: () => void;
  onClose: () => void;
}

export function GrvTopSheetModal({
  header,
  rows,
  onChangeHeader,
  onChangeRows,
  onPrint,
  onClose,
}: GrvTopSheetModalProps) {
  const [editingBillNote] = useState(
    'Bill Amount (Excl. VAT & TAX) is calculated from each GRV Total using total × 95 ÷ 110. Edit any cell below before printing.'
  );

  const { computedRows, totalBill, totalTax, totalVat, totalAmount } = useMemo(
    () => computeTopSheetTotals(rows),
    [rows]
  );

  const updateRow = (idx: number, patch: Partial<TopSheetRowDraft>) => {
    const next = rows.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    onChangeRows(next);
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Edit GRV Top Sheet"
        className="w-full max-w-[1180px] max-h-[92vh] bg-white rounded-xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              GRV Top Sheet (Local LP) — Edit &amp; Print
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">{editingBillNote}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onPrint}
              className="inline-flex items-center gap-1.5 h-9 px-4 text-xs sm:text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              Print Top Sheet
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Top Sheet editor"
              className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Editable Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {/* Header Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Branch Name
              </label>
              <input
                type="text"
                value={header.branchName}
                onChange={(e) => onChangeHeader({ ...header, branchName: e.target.value })}
                className="w-full h-9 px-2.5 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1e40af]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                For The Period Of
              </label>
              <input
                type="text"
                value={header.periodLabel}
                onChange={(e) => onChangeHeader({ ...header, periodLabel: e.target.value })}
                placeholder="Sep-(01-30)'2026"
                className="w-full h-9 px-2.5 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1e40af]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-red-700 mb-1">
                Ref: Pan - (Serial No)
              </label>
              <div className="flex items-center">
                <span className="h-9 px-2.5 inline-flex items-center text-xs font-semibold text-red-700 bg-red-50 border border-r-0 border-slate-300 rounded-l-md whitespace-nowrap">
                  Pan -
                </span>
                <input
                  type="text"
                  value={header.refSerial}
                  onChange={(e) => onChangeHeader({ ...header, refSerial: e.target.value })}
                  placeholder="Blank (e.g. 06)"
                  className="w-full h-9 px-2.5 text-sm font-mono bg-white border border-slate-300 rounded-r-md focus:outline-none focus:border-red-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Header Date
              </label>
              <DatePopupField
                value={header.headerDate}
                onChange={(next) => onChangeHeader({ ...header, headerDate: next })}
                format="dots"
                placeholder="30.09.2026"
                inputClassName="w-full h-9 pl-2.5 pr-8 text-sm font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1e40af] cursor-pointer"
              />
            </div>
          </div>

          {/* Editable Rows Table */}
          <div className="overflow-x-auto border border-slate-300 rounded-lg">
            <table className="w-full text-xs border-collapse min-w-[980px]">
              <thead className="bg-slate-100 text-slate-900">
                <tr>
                  <th className="border border-slate-300 px-2 py-2 text-center w-10">SL</th>
                  <th className="border border-slate-300 px-2 py-2 text-center w-24">DATE</th>
                  <th className="border border-slate-300 px-2 py-2 text-center w-16">GRV NO</th>
                  <th className="border border-slate-300 px-2 py-2 text-center w-24">GRV DATE</th>
                  <th className="border border-slate-300 px-2 py-2 text-center w-24">VOUCHER NO</th>
                  <th className="border border-slate-300 px-2 py-2 text-left min-w-[200px]">
                    SUPPLIERS NAME
                  </th>
                  <th className="border border-slate-300 px-2 py-2 text-right w-28">
                    BILL AMOUNT
                    <br />
                    <span className="font-normal text-[10px]">(Excl. VAT &amp; TAX)</span>
                  </th>
                  <th className="border border-slate-300 px-2 py-2 text-right w-20">
                    ADD:
                    <br />
                    TAX 5%
                  </th>
                  <th className="border border-slate-300 px-2 py-2 text-right w-20">
                    ADD:
                    <br />
                    VAT 10%
                  </th>
                  <th className="border border-slate-300 px-2 py-2 text-right w-24">
                    TOTAL
                    <br />
                    AMOUNT
                  </th>
                  <th className="border border-slate-300 px-2 py-2 text-left w-28">REMARKS</th>
                </tr>
              </thead>
              <tbody>
                {computedRows.map((row, idx) => (
                  <tr key={`${row.id}-${idx}`} className="bg-white hover:bg-slate-50/70">
                    <td className="border border-slate-300 px-2 py-1.5 text-center font-mono tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="border border-slate-300 p-1">
                      <DatePopupField
                        value={row.date}
                        onChange={(next) => updateRow(idx, { date: next })}
                        format="short"
                        placeholder="29-Sep-26"
                        inputClassName="w-full px-1.5 py-1 text-xs text-center font-mono border border-transparent hover:border-slate-300 focus:border-[#1e40af] focus:outline-none rounded cursor-pointer"
                      />
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-center font-mono tabular-nums font-semibold bg-slate-50/70 text-slate-800">
                      {row.grvNo}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-center font-mono tabular-nums whitespace-nowrap bg-slate-50/70 text-slate-700">
                      {row.grvDate}
                    </td>
                    <td className="border border-slate-300 p-1">
                      <input
                        type="text"
                        value={row.voucherNo}
                        onChange={(e) => updateRow(idx, { voucherNo: e.target.value })}
                        className="w-full px-1.5 py-1 text-xs text-center border border-transparent hover:border-slate-300 focus:border-[#1e40af] focus:outline-none rounded"
                      />
                    </td>
                    <td className="border border-slate-300 p-1">
                      <input
                        type="text"
                        value={row.supplierName}
                        onChange={(e) => updateRow(idx, { supplierName: e.target.value })}
                        className="w-full px-1.5 py-1 text-xs border border-transparent hover:border-slate-300 focus:border-[#1e40af] focus:outline-none rounded"
                      />
                    </td>
                    <td className="border border-slate-300 p-1">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.billAmount}
                        onChange={(e) => updateRow(idx, { billAmount: e.target.value })}
                        className="w-full px-1.5 py-1 text-xs text-right font-mono tabular-nums font-semibold border border-blue-200 bg-blue-50/40 focus:border-[#1e40af] focus:outline-none rounded"
                      />
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums text-slate-700">
                      {fmtTopDec(row.tax)}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums text-slate-700">
                      {fmtTopDec(row.vat)}
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums font-bold text-slate-900">
                      {fmtTopInt(row.total)}
                    </td>
                    <td className="border border-slate-300 p-1">
                      <input
                        type="text"
                        value={row.remarks}
                        onChange={(e) => updateRow(idx, { remarks: e.target.value })}
                        className="w-full px-1.5 py-1 text-xs border border-transparent hover:border-slate-300 focus:border-[#1e40af] focus:outline-none rounded"
                      />
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-100 font-bold text-slate-900">
                  <td colSpan={6} className="border border-slate-300 px-3 py-2 text-center">
                    TOTAL
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums">
                    {fmtTopInt(totalBill)}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums">
                    {fmtTopInt(totalTax)}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums">
                    {fmtTopInt(totalVat)}
                  </td>
                  <td className="border border-slate-300 px-2 py-2 text-right font-mono tabular-nums">
                    {fmtTopInt(totalAmount)}
                  </td>
                  <td className="border border-slate-300 px-2 py-2" />
                </tr>
              </tbody>
            </table>
          </div>

          <div className="text-xs sm:text-sm font-bold text-slate-900 px-1">
            In Word: <span className="text-[#1e40af]">{numberToTakaWords(totalBill)}</span>
          </div>

          <div className="pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-5 gap-3 text-center text-xs font-semibold text-slate-600">
            <div>Prepared By</div>
            <div>Checked By</div>
            <div>Branch Accounts</div>
            <div>Parts Coordinator</div>
            <div>Approved By</div>
          </div>
        </div>
      </div>
    </div>
  );
}
