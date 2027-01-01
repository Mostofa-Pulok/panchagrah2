import { useEffect, useRef, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';

type VatOperation = 'exclude' | 'add';

interface VatCalcRow {
  id: string;
  inputAmount: number;
  rate: number;
  operation: VatOperation;
  vatAmount: number;
  resultAmount: number;
}

const STORAGE_KEY = 'pts_daily_vat_rows_v2';
const MAX_ROWS = 50;

function parseNum(raw: string): number {
  const cleaned = raw.replace(/,/g, '').replace(/[^0-9.]/g, '');
  if (!cleaned || cleaned === '.') return NaN;
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

function fmt2(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function loadRows(): VatCalcRow[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is VatCalcRow =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        (item.operation === 'exclude' || item.operation === 'add') &&
        typeof item.inputAmount === 'number' &&
        typeof item.rate === 'number' &&
        typeof item.vatAmount === 'number' &&
        typeof item.resultAmount === 'number'
    );
  } catch {
    return [];
  }
}

export function DailyDashboard() {
  const [amountInput, setAmountInput] = useState<string>('');
  const [operation, setOperation] = useState<VatOperation>('exclude');
  const [rateInput, setRateInput] = useState<string>('10');
  const [rows, setRows] = useState<VatCalcRow[]>(() => loadRows());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    amountRef.current?.focus();
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
    } catch {
      // Ignore storage quota errors
    }
  }, [rows]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCalculate = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const amount = parseNum(amountInput);
    if (!Number.isFinite(amount) || amount <= 0) {
      amountRef.current?.focus();
      return;
    }
    const parsedRate = parseNum(rateInput);
    const rate = Number.isFinite(parsedRate) ? parsedRate : 0;

    let vatAmount = 0;
    let resultAmount = 0;
    if (operation === 'add') {
      vatAmount = amount * (rate / 100);
      resultAmount = amount + vatAmount;
    } else {
      const factor = 1 + rate / 100;
      resultAmount = factor > 0 ? amount / factor : amount;
      vatAmount = amount - resultAmount;
    }

    const nextRow: VatCalcRow = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      inputAmount: amount,
      rate,
      operation,
      vatAmount,
      resultAmount,
    };

    setRows((prev) => [nextRow, ...prev].slice(0, MAX_ROWS));
    setAmountInput('');
    amountRef.current?.focus();
  };

  const handleCopyResult = async (id: string, value: number) => {
    try {
      await navigator.clipboard.writeText(value.toFixed(2));
      setCopiedId(id);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1200);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleRemoveRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      {/* Compact Calculator Box */}
      <form
        onSubmit={handleCalculate}
        className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 sm:gap-3">
          <label
            htmlFor="daily-vat-amount"
            className="text-base sm:text-lg font-bold text-slate-900 whitespace-nowrap"
          >
            Amount:
          </label>
          <input
            ref={amountRef}
            id="daily-vat-amount"
            type="text"
            inputMode="decimal"
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            placeholder="Enter amount"
            autoComplete="off"
            className="w-full sm:w-80 h-11 px-3.5 text-lg font-semibold font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af] focus-visible:ring-2 focus-visible:ring-[#1e40af]/20"
          />
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-3">
          <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer select-none whitespace-nowrap">
            <input
              type="radio"
              name="vat-operation"
              value="exclude"
              checked={operation === 'exclude'}
              onChange={() => setOperation('exclude')}
              className="w-4 h-4 accent-[#1e40af] cursor-pointer"
            />
            exclude VAT
          </label>

          <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 cursor-pointer select-none whitespace-nowrap">
            <input
              type="radio"
              name="vat-operation"
              value="add"
              checked={operation === 'add'}
              onChange={() => setOperation('add')}
              className="w-4 h-4 accent-[#1e40af] cursor-pointer"
            />
            add VAT
          </label>

          <div className="inline-flex items-center gap-1.5">
            <input
              id="daily-vat-rate"
              aria-label="VAT percentage"
              type="text"
              inputMode="decimal"
              value={rateInput}
              onChange={(e) => setRateInput(e.target.value)}
              autoComplete="off"
              className="w-16 h-9 px-2 text-center text-sm font-semibold font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#1e40af]"
            />
            <span className="text-sm font-semibold text-slate-700">%</span>
          </div>

          <button
            type="submit"
            className="h-9 px-5 text-sm font-semibold text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] transition-colors whitespace-nowrap cursor-pointer"
          >
            Calculate
          </button>
        </div>
      </form>

      {/* Stacked Results List */}
      {rows.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-2 border-b border-slate-100 flex items-center justify-between">
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {rows.length} {rows.length === 1 ? 'calculation' : 'calculations'}
            </span>
            <button
              type="button"
              onClick={() => setRows([])}
              className="text-xs font-medium text-slate-500 hover:text-rose-600 transition-colors cursor-pointer"
            >
              Clear all
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {rows.map((row) => {
              const isAdd = row.operation === 'add';
              const isCopied = copiedId === row.id;
              return (
                <div
                  key={row.id}
                  className="group px-4 sm:px-5 py-3.5 flex items-center gap-3 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex-1 grid grid-cols-2 sm:grid-cols-5 gap-x-3 gap-y-2 text-center">
                    <div>
                      <div className="text-[11px] text-slate-500">Amount:</div>
                      <div className="text-sm font-medium font-mono tabular-nums text-slate-900">
                        {fmt2(row.inputAmount)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">VAT, %:</div>
                      <div className="text-sm font-medium font-mono tabular-nums text-slate-900">
                        {fmt2(row.rate)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Operation:</div>
                      <div className="text-sm font-medium text-slate-800">{row.operation}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">
                        {isAdd ? 'VAT added:' : 'VAT excluded:'}
                      </div>
                      <div className="text-sm font-medium font-mono tabular-nums text-slate-900">
                        {fmt2(row.vatAmount)}
                      </div>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <div className="text-[11px] text-slate-500">
                        {isAdd ? 'Gross amount:' : 'Net amount:'}
                      </div>
                      <div className="text-sm font-bold font-mono tabular-nums text-slate-900">
                        {fmt2(row.resultAmount)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyResult(row.id, row.resultAmount)}
                      title={isAdd ? 'Copy gross amount' : 'Copy net amount'}
                      aria-label={isAdd ? 'Copy gross amount' : 'Copy net amount'}
                      className="inline-flex items-center justify-center w-7 h-7 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-md transition-colors cursor-pointer"
                    >
                      {isCopied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveRow(row.id)}
                      title="Remove row"
                      aria-label="Remove row"
                      className="inline-flex items-center justify-center w-7 h-7 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
