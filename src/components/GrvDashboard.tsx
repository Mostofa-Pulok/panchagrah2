import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Lock,
  MapPin,
  Package,
  Printer,
  ReceiptText,
  Search,
  Square,
  X,
} from 'lucide-react';
import type { ParsedCurrentStock } from '../utils/inventoryEngine';
import { formatDisplayDate, formatQty, type ParsedIssueReport } from '../utils/reportEngine';
import { getMonthDateBounds, shiftMonthStr } from '../utils/goodwillEngine';
import {
  buildGrvReport,
  type GrvDocument,
  type GrvPurchaseTypeFilter,
  type GrvSourceCategory,
  type ParsedGrvReceipt,
} from '../utils/grvEngine';
import { printWithFilename } from '../utils/printHelper';
import {
  buildInitialTopSheetRows,
  deriveTopSheetPeriodLabel,
  formatGrvHeaderDate,
  GrvTopSheetModal,
  GrvTopSheetPrint,
  type TopSheetHeaderDraft,
  type TopSheetRowDraft,
} from './GrvTopSheetModal';
import {
  buildInitialVoucherDraft,
  GrvVoucherModal,
  GrvVoucherPrint,
  type GrvVoucherDraft,
} from './GrvVoucherModal';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatMonthChip(yyyyMm: string): string {
  const m = yyyyMm.match(/^(\d{4})-(\d{2})$/);
  if (!m) return yyyyMm;
  const idx = Number.parseInt(m[2], 10) - 1;
  return `${SHORT_MONTHS[idx] ?? m[2]} ${m[1].slice(2)}`;
}

type GrvPeriodMode = 'all' | 'month' | 'range';

interface GrvDashboardProps {
  workshopName: string;
  parsedGrv: ParsedGrvReceipt | null;
  parsedCurrentStock: ParsedCurrentStock | null;
  parsedIssues: ParsedIssueReport | null;
  isLoading: boolean;
  onOpenSetup: () => void;
}

type SourceTab = 'ALL' | GrvSourceCategory;

function fmtBdtExact(value: number): string {
  if (!Number.isFinite(value)) return '৳0.00';
  return `৳${value.toLocaleString('en-US', {
    minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function fmtUnit(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '—';
  const rounded = Math.round(value * 100) / 100;
  return rounded.toLocaleString('en-US', {
    minimumFractionDigits: rounded % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function filterLabel(filter: GrvPurchaseTypeFilter): string {
  if (filter === 'FP') return 'FP Items';
  if (filter === 'LP') return 'LP Items';
  return 'All Items';
}

function sourceCategoryStyle(category: GrvSourceCategory): string {
  switch (category) {
    case 'warehouse':
      return 'bg-blue-50 text-[#1e40af] border-blue-200';
    case 'service_center':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'supplier':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'local_vendor':
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function formatSourceSummary(doc: GrvDocument): string {
  const { source } = doc;
  if (source.hasRef) {
    return `${source.sourceName} · ${source.refLabel}: ${source.refNo}`;
  }
  if (source.category === 'local_vendor') {
    return `${source.sourceName} · No bill/challan no`;
  }
  if (source.category === 'supplier') {
    return `${source.sourceName} · No doc ref`;
  }
  return `${source.sourceName} · No job card no`;
}

const EXPECTED_GRV_HASH =
  'adaec15ef2e59c8ee294b926aec163e678b950a4807d5cf94b6e16c42079f0d7';
const GRV_SESSION_KEY = 'nitol_grv_tab_unlock_v1';
const GRV_IDLE_TIMEOUT_MS = 60 * 60 * 1000; // 60 minutes idle

interface GrvSessionRecord {
  token: string;
  lastActiveAt: number;
}

function clearGrvSessionUnlock(): void {
  try {
    sessionStorage.removeItem(GRV_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

export function isGrvSessionUnlocked(): boolean {
  try {
    const raw = sessionStorage.getItem(GRV_SESSION_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<GrvSessionRecord>;
    if (
      parsed &&
      parsed.token === EXPECTED_GRV_HASH &&
      typeof parsed.lastActiveAt === 'number' &&
      Date.now() - parsed.lastActiveAt < GRV_IDLE_TIMEOUT_MS
    ) {
      return true;
    }
    clearGrvSessionUnlock();
    return false;
  } catch {
    clearGrvSessionUnlock();
    return false;
  }
}

function saveGrvSessionUnlock(): void {
  try {
    const payload: GrvSessionRecord = {
      token: EXPECTED_GRV_HASH,
      lastActiveAt: Date.now(),
    };
    sessionStorage.setItem(GRV_SESSION_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

let lastGrvTouchAt = 0;

/** Refreshes GRV idle timer if currently unlocked and not yet expired (throttled to 15s). */
export function touchGrvSessionActivity(): void {
  const now = Date.now();
  if (now - lastGrvTouchAt < 15_000) return;
  lastGrvTouchAt = now;
  if (!isGrvSessionUnlocked()) return;
  saveGrvSessionUnlock();
}

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function GrvLockGate({ onUnlocked }: { onUnlocked: () => void }) {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const verifyPin = async (value: string) => {
    try {
      const hashed = await sha256Hex(value);
      if (hashed === EXPECTED_GRV_HASH) {
        setError(null);
        saveGrvSessionUnlock();
        onUnlocked();
        return;
      }
      setError('Incorrect password. Please try again.');
      setPin('');
    } catch {
      setError('Could not verify password in this browser.');
    }
  };

  const handleChange = (raw: string) => {
    const next = raw.replace(/\s+/g, '');
    setPin(next);
    if (error) setError(null);
    if (next.length === 4) {
      void verifyPin(next);
    }
  };

  return (
    <section className="no-print min-h-[52vh] flex items-center justify-center px-3 py-10">
      <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl p-6 sm:p-7 space-y-5 shadow-xs">
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-[#1e40af]">
            <Lock className="w-5 h-5" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-bold tracking-tight text-slate-900">GRV Tab Locked</h2>
          <p className="text-xs text-slate-500">
            Enter the password to open GRV Receipts. It opens automatically once entered.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (pin.trim()) void verifyPin(pin.trim());
          }}
          className="space-y-3"
        >
          <div className="relative">
            <input
              id="grv-lock-pin"
              type={showPin ? 'text' : 'password'}
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              maxLength={4}
              value={pin}
              onChange={(e) => handleChange(e.target.value)}
              placeholder="••••"
              aria-label="GRV password"
              className="w-full h-12 pl-4 pr-11 text-center text-xl font-mono tracking-[0.45em] bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
            />
            <button
              type="button"
              onClick={() => setShowPin((prev) => !prev)}
              aria-label={showPin ? 'Hide password' : 'Show password'}
              className="w-9 h-9 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-md absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              {showPin ? (
                <EyeOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Eye className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 text-center"
            >
              {error}
            </div>
          )}
        </form>

        <p className="text-[11px] text-slate-400 text-center">
          Locks after 60 min idle or when the browser is closed.
        </p>
      </div>
    </section>
  );
}

export function GrvDashboard(props: GrvDashboardProps) {
  const [isUnlocked, setIsUnlocked] = useState<boolean>(() => isGrvSessionUnlocked());

  useEffect(() => {
    if (!isUnlocked) return;

    const checkExpiry = () => {
      if (!isGrvSessionUnlocked()) {
        setIsUnlocked(false);
      }
    };

    const intervalId = window.setInterval(checkExpiry, 30_000);
    window.addEventListener('focus', checkExpiry);
    document.addEventListener('visibilitychange', checkExpiry);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', checkExpiry);
      document.removeEventListener('visibilitychange', checkExpiry);
    };
  }, [isUnlocked]);

  if (!isUnlocked) {
    return <GrvLockGate onUnlocked={() => setIsUnlocked(true)} />;
  }

  return <GrvDashboardContent {...props} />;
}

function GrvDashboardContent({
  workshopName,
  parsedGrv,
  parsedCurrentStock,
  parsedIssues,
  isLoading,
  onOpenSetup,
}: GrvDashboardProps) {
  // Default to ALL GRVs of the current month upon opening (user can switch to All Dates / other months / Custom Range)
  const [purchaseTypeFilter, setPurchaseTypeFilter] = useState<GrvPurchaseTypeFilter>('ALL');
  const [sourceTab, setSourceTab] = useState<SourceTab>('ALL');
  const [sourceNameFilter, setSourceNameFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [periodMode, setPeriodMode] = useState<GrvPeriodMode>('month');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [monthInitialized, setMonthInitialized] = useState(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [expandedGrvs, setExpandedGrvs] = useState<Set<string>>(() => new Set());
  const [selectedGrvs, setSelectedGrvs] = useState<Set<string>>(() => new Set());
  const [printOverrideGrvNos, setPrintOverrideGrvNos] = useState<string[] | null>(null);
  const [printHint, setPrintHint] = useState<string | null>(null);
  const [printMode, setPrintMode] = useState<'receipts' | 'topsheet' | 'voucher'>('receipts');
  const [topSheetOpen, setTopSheetOpen] = useState(false);
  const [topSheetHeader, setTopSheetHeader] = useState<TopSheetHeaderDraft>({
    branchName: 'PTS Panchagarh',
    periodLabel: '',
    refSerial: '',
    headerDate: '',
  });
  const [topSheetRows, setTopSheetRows] = useState<TopSheetRowDraft[]>([]);
  const [voucherDraft, setVoucherDraft] = useState<GrvVoucherDraft | null>(null);

  useEffect(() => {
    const resetPrintMode = () => setPrintMode('receipts');
    window.addEventListener('afterprint', resetPrintMode);
    return () => window.removeEventListener('afterprint', resetPrintMode);
  }, []);

  const report = useMemo(
    () => buildGrvReport(parsedGrv, parsedCurrentStock, parsedIssues, purchaseTypeFilter),
    [parsedGrv, parsedCurrentStock, parsedIssues, purchaseTypeFilter]
  );

  // Collect all distinct YYYY-MM months present in the GRV sheet (newest first)
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const doc of report.documents) {
      if (doc.isoDate && doc.isoDate.length >= 7) {
        set.add(doc.isoDate.slice(0, 7));
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [report.documents]);

  // Snap the Month picker once to the current month (if available in sheet) or latest month present
  useEffect(() => {
    if (monthInitialized || availableMonths.length === 0) return;
    const now = new Date();
    const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const initial = availableMonths.includes(currentMonthKey)
      ? currentMonthKey
      : availableMonths[0];
    setSelectedMonth(initial);
    const bounds = getMonthDateBounds(initial);
    setFromDate(bounds.startDate);
    setToDate(bounds.endDate);
    setMonthInitialized(true);
  }, [availableMonths, monthInitialized]);

  const activeDateBounds = useMemo(() => {
    if (periodMode === 'month') {
      return getMonthDateBounds(selectedMonth);
    }
    if (periodMode === 'range') {
      return { startDate: fromDate, endDate: toDate };
    }
    return { startDate: '', endDate: '' };
  }, [periodMode, selectedMonth, fromDate, toDate]);

  const periodSummaryLabel = useMemo(() => {
    if (periodMode === 'month') {
      const b = getMonthDateBounds(selectedMonth);
      return b.startDate && b.endDate
        ? `${formatDisplayDate(b.startDate)} – ${formatDisplayDate(b.endDate)}`
        : selectedMonth;
    }
    if (periodMode === 'range') {
      if (fromDate && toDate) return `${formatDisplayDate(fromDate)} – ${formatDisplayDate(toDate)}`;
      if (fromDate) return `From ${formatDisplayDate(fromDate)}`;
      if (toDate) return `Up to ${formatDisplayDate(toDate)}`;
      return 'Custom Range';
    }
    return 'All Dates';
  }, [periodMode, selectedMonth, fromDate, toDate]);

  const handleSelectPeriodMode = (mode: GrvPeriodMode) => {
    setPeriodMode(mode);
    if (mode === 'range' && !fromDate && !toDate) {
      const b = getMonthDateBounds(selectedMonth);
      setFromDate(b.startDate);
      setToDate(b.endDate);
    }
  };

  const handleStepMonth = (delta: number) => {
    const next = shiftMonthStr(selectedMonth, delta);
    setSelectedMonth(next);
    setPeriodMode('month');
  };

  // Auto-expand the newest GRV once loaded so items + locations are immediately visible
  useEffect(() => {
    if (report.documents.length > 0 && expandedGrvs.size === 0) {
      setExpandedGrvs(new Set([report.documents[0].grvNo]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report.documents.length]);

  useEffect(() => {
    const handleAfterPrint = () => {
      setPrintOverrideGrvNos(null);
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  const getDisplayDocTotals = (doc: GrvDocument) => {
    const isFullView =
      purchaseTypeFilter === 'ALL' && doc.items.length === doc.sheetItemCount;
    const qty = isFullView && doc.sheetTotalQty !== null ? doc.sheetTotalQty : doc.totalQty;
    const purchase =
      isFullView && doc.sheetTotalAmt !== null ? doc.sheetTotalAmt : doc.totalPurchaseAmt;
    return { qty, purchase };
  };

  const filteredDocuments = useMemo<GrvDocument[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    const { startDate, endDate } = activeDateBounds;
    return report.documents.filter((doc) => {
      if (sourceTab !== 'ALL' && doc.source.category !== sourceTab) return false;
      if (sourceNameFilter !== 'ALL' && doc.source.sourceName !== sourceNameFilter) return false;
      if (startDate && (!doc.isoDate || doc.isoDate < startDate)) return false;
      if (endDate && (!doc.isoDate || doc.isoDate > endDate)) return false;
      if (!q) return true;
      if (doc.grvNo.toLowerCase().includes(q)) return true;
      if (doc.dcNo.toLowerCase().includes(q)) return true;
      if (doc.source.sourceName.toLowerCase().includes(q)) return true;
      if (doc.source.refNo.toLowerCase().includes(q)) return true;
      if (doc.rawDate.toLowerCase().includes(q)) return true;
      return doc.items.some(
        (item) =>
          item.itemCode.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          item.location.toLowerCase().includes(q)
      );
    });
  }, [report.documents, sourceTab, sourceNameFilter, searchQuery, activeDateBounds]);

  const visibleTotals = useMemo(() => {
    let lines = 0;
    let qty = 0;
    let purchase = 0;
    let sales = 0;
    for (const doc of filteredDocuments) {
      lines += doc.items.length;
      const t = getDisplayDocTotals(doc);
      qty += t.qty;
      purchase += t.purchase;
      sales += doc.totalSalesAmt;
    }
    return { grvs: filteredDocuments.length, lines, qty, purchase, sales };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredDocuments, purchaseTypeFilter]);

  const availableSourceNames = useMemo(() => {
    if (sourceTab === 'ALL') return report.sourceNames;
    return report.sourceNames.filter((s) => s.category === sourceTab);
  }, [report.sourceNames, sourceTab]);

  const toggleExpand = (grvNo: string) => {
    setExpandedGrvs((prev) => {
      const next = new Set(prev);
      if (next.has(grvNo)) next.delete(grvNo);
      else next.add(grvNo);
      return next;
    });
  };

  const toggleSelect = (grvNo: string) => {
    setPrintHint(null);
    setSelectedGrvs((prev) => {
      const next = new Set(prev);
      if (next.has(grvNo)) next.delete(grvNo);
      else next.add(grvNo);
      return next;
    });
  };

  const allVisibleSelected =
    filteredDocuments.length > 0 && filteredDocuments.every((d) => selectedGrvs.has(d.grvNo));

  const toggleSelectAllVisible = () => {
    setPrintHint(null);
    setSelectedGrvs((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const d of filteredDocuments) next.delete(d.grvNo);
      } else {
        for (const d of filteredDocuments) next.add(d.grvNo);
      }
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedGrvs(new Set());
    setPrintHint(null);
  };

  const handlePrintSelected = () => {
    const selectedDocs = filteredDocuments.filter((d) => selectedGrvs.has(d.grvNo));
    if (selectedDocs.length === 0) {
      setPrintHint('Select one or more GRV checkboxes first, then click Print Selected.');
      return;
    }
    setPrintHint(null);
    setPrintMode('receipts');
    setPrintOverrideGrvNos(null);
    const singleDate = selectedDocs[0].isoDate || selectedDocs[0].rawDate;
    const filename =
      selectedDocs.length === 1
        ? `GRV-${selectedDocs[0].grvNo}${singleDate ? `-${singleDate}` : ''}`
        : `GRV-Receipts-${selectedDocs.length}-Docs`;
    printWithFilename(filename, 60);
  };

  const handleOpenTopSheet = () => {
    const selectedDocs = filteredDocuments.filter((d) => selectedGrvs.has(d.grvNo));
    if (selectedDocs.length === 0) {
      setPrintHint('Select one or more Local (LP) GRV checkboxes first, then click GRV Top Sheet.');
      return;
    }
    setPrintHint(null);
    const rows = buildInitialTopSheetRows(selectedDocs, (d) => getDisplayDocTotals(d).purchase);
    const latestIso =
      selectedDocs
        .map((d) => d.isoDate)
        .filter((x): x is string => Boolean(x))
        .sort()
        .slice(-1)[0] ?? null;
    setTopSheetHeader({
      branchName: workshopName?.trim() || 'PTS Panchagarh',
      periodLabel: deriveTopSheetPeriodLabel(
        activeDateBounds.startDate,
        activeDateBounds.endDate,
        selectedDocs
      ),
      refSerial: '',
      headerDate: formatGrvHeaderDate(latestIso),
    });
    setTopSheetRows(rows);
    setTopSheetOpen(true);
  };

  const handlePrintTopSheet = () => {
    setPrintMode('topsheet');
    const safeBranch = (topSheetHeader.branchName || 'PTS-Panchagarh').replace(/[^a-zA-Z0-9_-]+/g, '-');
    const safePeriod = (topSheetHeader.periodLabel || 'LP').replace(/[^a-zA-Z0-9_-]+/g, '-');
    printWithFilename(`GRV-Top-Sheet-${safeBranch}-${safePeriod}`, 80);
  };

  const handleOpenVoucher = (doc: GrvDocument) => {
    setPrintHint(null);
    setVoucherDraft(buildInitialVoucherDraft(doc, workshopName));
  };

  const handlePrintVoucher = () => {
    if (!voucherDraft) return;
    setPrintMode('voucher');
    const safeGrv = voucherDraft.grvNo.replace(/[^a-zA-Z0-9_-]+/g, '-');
    printWithFilename(`Local-Voucher-GRV-${safeGrv}`, 80);
  };

  const handlePrintSingle = (grvNo: string) => {
    setPrintHint(null);
    setPrintMode('receipts');
    setPrintOverrideGrvNos([grvNo]);
    const doc = report.documents.find((d) => d.grvNo === grvNo);
    const docDate = doc?.isoDate || doc?.rawDate;
    const filename = `GRV-${grvNo}${docDate ? `-${docDate}` : ''}`;
    printWithFilename(filename, 60);
  };

  const printDocuments = useMemo(() => {
    if (printOverrideGrvNos && printOverrideGrvNos.length > 0) {
      const set = new Set(printOverrideGrvNos);
      return report.documents.filter((d) => set.has(d.grvNo));
    }
    return filteredDocuments.filter((d) => selectedGrvs.has(d.grvNo));
  }, [printOverrideGrvNos, report.documents, filteredDocuments, selectedGrvs]);

  const printGrandTotals = useMemo(() => {
    let lines = 0;
    let qty = 0;
    let purchase = 0;
    let sales = 0;
    for (const d of printDocuments) {
      lines += d.items.length;
      const t = getDisplayDocTotals(d);
      qty += t.qty;
      purchase += t.purchase;
      sales += d.totalSalesAmt;
    }
    return { lines, qty, purchase, sales };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printDocuments, purchaseTypeFilter]);

  const selectedVisibleCount = filteredDocuments.filter((d) => selectedGrvs.has(d.grvNo)).length;
  const hasFilters = Boolean(
    sourceTab !== 'ALL' || sourceNameFilter !== 'ALL' || searchQuery.trim() || periodMode !== 'all'
  );

  if (!parsedGrv && !isLoading) {
    return (
      <section className="no-print bg-white border border-slate-200 rounded-xl p-8 text-center">
        <div className="mx-auto w-11 h-11 rounded-xl bg-blue-50 text-[#1e40af] flex items-center justify-center mb-3">
          <Package className="w-5 h-5" aria-hidden="true" />
        </div>
        <h2 className="text-base font-semibold text-slate-900">GRV_Receipt_Data Not Found Yet</h2>
        <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
          Add the <strong className="font-mono text-slate-800">GRV_Receipt_Data</strong> tab to your
          Google Sheet (Columns A–I), or open Sheet Setup to map it manually.
        </p>
        <button
          type="button"
          onClick={onOpenSetup}
          className="mt-5 px-4 py-2 text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] cursor-pointer"
        >
          Open Sheet Setup
        </button>
      </section>
    );
  }

  const sourceTabItems: { id: SourceTab; label: string; count: number }[] = [
    { id: 'ALL', label: 'All GRVs', count: report.sourceCounts.all },
    { id: 'warehouse', label: 'Warehouse', count: report.sourceCounts.warehouse },
    { id: 'service_center', label: 'CSD', count: report.sourceCounts.service_center },
    { id: 'supplier', label: 'Chemlube', count: report.sourceCounts.supplier },
    { id: 'local_vendor', label: 'Local (LP)', count: report.sourceCounts.local_vendor },
  ];

  return (
    <>
      <div className="no-print space-y-5">
        {/* Header & Item Type Toggle (Default: All GRVs) */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3.5">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div>
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                GRV Receipts
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                {workshopName} · Newest GRV first · Warehouse, CSD, Chemlube &amp; Local Vendors
                (LP) with Current Stock location
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="tablist"
                aria-label="Item purchase type filter"
                className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg"
              >
                {(['ALL', 'FP', 'LP'] as GrvPurchaseTypeFilter[]).map((key) => {
                  const active = purchaseTypeFilter === key;
                  const label =
                    key === 'ALL'
                      ? `All (${parsedGrv?.rows.length ?? 0})`
                      : key === 'FP'
                        ? `FP Items (${report.fpTotalLines})`
                        : `LP Items (${report.lpTotalLines})`;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setPurchaseTypeFilter(key);
                        setExpandedGrvs(new Set());
                        setPrintHint(null);
                      }}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-white text-[#1e40af] shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handlePrintSelected}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs sm:text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                Print Selected{selectedVisibleCount > 0 ? ` (${selectedVisibleCount})` : ''}
              </button>
            </div>
          </div>

          {/* Source Category Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-100">
            {sourceTabItems.map((tab) => {
              const active = sourceTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSourceTab(tab.id);
                    setSourceNameFilter('ALL');
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#1e40af] text-white border-[#1e40af]'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {tab.label}{' '}
                  <span
                    className={`font-mono tabular-nums ml-0.5 ${
                      active ? 'text-blue-100' : 'text-slate-400'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {printHint && (
            <div
              role="status"
              className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex items-center justify-between gap-2"
            >
              <span>{printHint}</span>
              <button
                type="button"
                onClick={() => setPrintHint(null)}
                className="text-amber-800 hover:text-amber-950 cursor-pointer"
                aria-label="Dismiss message"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </section>

        {/* KPI Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Total GRVs</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {visibleTotals.grvs.toLocaleString('en-US')}
            </div>
            <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
              {visibleTotals.lines.toLocaleString('en-US')} item lines
              {parsedGrv?.totalGrvBlocks && visibleTotals.grvs !== parsedGrv.totalGrvBlocks
                ? ` of ${parsedGrv.totalGrvBlocks}`
                : ''}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Received QTY</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {formatQty(visibleTotals.qty)}
            </div>
            <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
              {report.matchedInStockCount} matched in stock
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Total Purchase</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {fmtBdtExact(visibleTotals.purchase)}
            </div>
            <div className="text-xs text-slate-500 mt-1">From Column I Total</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Total Sales Value</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
              {fmtBdtExact(visibleTotals.sales)}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              {visibleTotals.sales >= visibleTotals.purchase && visibleTotals.purchase > 0
                ? `Diff ${fmtBdtExact(visibleTotals.sales - visibleTotals.purchase)}`
                : 'QTY × Sales Price'}
            </div>
          </div>
        </section>

        {/* Period / Date Range Bar (same style as Sales GoodWill, defaulting to All Dates) */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:px-5 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <Calendar className="w-3.5 h-3.5 text-[#1e40af]" aria-hidden="true" />
                <span>Report Period</span>
              </div>

              <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg">
                <button
                  type="button"
                  onClick={() => handleSelectPeriodMode('all')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    periodMode === 'all'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All Dates
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectPeriodMode('month')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    periodMode === 'month'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectPeriodMode('range')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    periodMode === 'range'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Custom Range
                </button>
              </div>

              {periodMode === 'month' && (
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleStepMonth(-1)}
                    aria-label="Previous month"
                    className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <input
                    type="month"
                    aria-label="Select month"
                    value={selectedMonth}
                    onChange={(e) => {
                      if (e.target.value) setSelectedMonth(e.target.value);
                    }}
                    className="h-9 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  />
                  <button
                    type="button"
                    onClick={() => handleStepMonth(1)}
                    aria-label="Next month"
                    className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}

              {periodMode === 'range' && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                    <span className="font-medium">From</span>
                    <input
                      type="date"
                      value={fromDate}
                      max={toDate || undefined}
                      onChange={(e) => setFromDate(e.target.value)}
                      className="h-9 px-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                    <span className="font-medium">To</span>
                    <input
                      type="date"
                      value={toDate}
                      min={fromDate || undefined}
                      onChange={(e) => setToDate(e.target.value)}
                      className="h-9 px-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                    />
                  </label>
                </div>
              )}
            </div>

            {availableMonths.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {availableMonths.slice(0, 6).map((m) => {
                  const active = periodMode === 'month' && selectedMonth === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setSelectedMonth(m);
                        setPeriodMode('month');
                      }}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[#1e40af] text-white'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {formatMonthChip(m)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 pt-2.5 border-t border-slate-100">
            <div className="md:col-span-8 relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search GRV no, warehouse, job card, vendor, bill no, item code, location..."
                className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
              />
            </div>

            <div className="md:col-span-4">
              <select
                value={sourceNameFilter}
                onChange={(e) => setSourceNameFilter(e.target.value)}
                aria-label="Filter by warehouse, service center, supplier, or vendor"
                className="w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
              >
                <option value="ALL">All Sources ({availableSourceNames.length})</option>
                {availableSourceNames.map((src) => (
                  <option key={`${src.category}-${src.name}`} value={src.name}>
                    {src.name} ({src.count})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleSelectAllVisible}
                disabled={filteredDocuments.length === 0}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md disabled:opacity-50 cursor-pointer"
              >
                {allVisibleSelected ? (
                  <CheckSquare className="w-3.5 h-3.5 text-[#1e40af]" aria-hidden="true" />
                ) : (
                  <Square className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {allVisibleSelected ? 'Unselect All' : 'Select All Visible'}
              </button>

              {selectedGrvs.size > 0 && (
                <button
                  type="button"
                  onClick={clearSelection}
                  className="px-2.5 py-1 font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer"
                >
                  Clear ({selectedGrvs.size})
                </button>
              )}

              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSourceTab('ALL');
                    setSourceNameFilter('ALL');
                    setSearchQuery('');
                    setPeriodMode('all');
                  }}
                  className="px-2.5 py-1 font-medium text-[#1e40af] bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer"
                >
                  Reset Filters
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-slate-500">
              {(purchaseTypeFilter === 'LP' || sourceTab === 'local_vendor') && (
                <button
                  type="button"
                  onClick={handleOpenTopSheet}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#0e7490] bg-cyan-50 border border-cyan-200 rounded-md hover:bg-cyan-100 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                  GRV Top Sheet{selectedVisibleCount > 0 ? ` (${selectedVisibleCount})` : ''}
                </button>
              )}
              {filteredDocuments.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setExpandedGrvs(new Set(filteredDocuments.map((d) => d.grvNo)))}
                    className="hover:text-slate-900 cursor-pointer"
                  >
                    Expand All
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpandedGrvs(new Set())}
                    className="hover:text-slate-900 cursor-pointer"
                  >
                    Collapse All
                  </button>
                </>
              )}
              {!parsedCurrentStock && (
                <span className="text-amber-700 font-medium">Current Stock tab not loaded</span>
              )}
            </div>
          </div>
        </section>

        {/* GRV Documents List (Newest First -> GRV 1 at the Bottom) */}
        {filteredDocuments.length === 0 ? (
          <section className="bg-white border border-slate-200 rounded-xl p-8 text-center">
            <p className="text-sm font-medium text-slate-700">
              No GRVs match your current filter.
            </p>
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setSourceTab('ALL');
                  setSourceNameFilter('ALL');
                  setSearchQuery('');
                  setPeriodMode('all');
                }}
                className="mt-3 px-3.5 py-1.5 text-xs font-medium text-[#1e40af] bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
              >
                Show All GRVs
              </button>
            )}
          </section>
        ) : (
          <section className="space-y-3">
            {filteredDocuments.map((doc) => {
              const isExpanded = expandedGrvs.has(doc.grvNo);
              const isSelected = selectedGrvs.has(doc.grvNo);
              const dateText = doc.isoDate ? formatDisplayDate(doc.isoDate) : doc.rawDate || '—';
              const totals = getDisplayDocTotals(doc);
              const isFilteredSubset = doc.sheetItemCount > 0 && doc.items.length < doc.sheetItemCount;

              return (
                <article
                  key={doc.grvNo}
                  className={`bg-white border rounded-xl overflow-hidden transition-colors ${
                    isSelected ? 'border-[#1e40af] ring-1 ring-[#1e40af]/20' : 'border-slate-200'
                  }`}
                >
                  {/* GRV Summary Header Row — clicking anywhere expands/collapses */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    onClick={() => toggleExpand(doc.grvNo)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleExpand(doc.grvNo);
                      }
                    }}
                    className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors cursor-pointer select-none"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelect(doc.grvNo);
                        }}
                        aria-label={`Select GRV ${doc.grvNo} for printing`}
                        className="mt-0.5 sm:mt-0 text-slate-400 hover:text-[#1e40af] shrink-0 cursor-pointer"
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-[#1e40af]" aria-hidden="true" />
                        ) : (
                          <Square className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>

                      <div className="flex items-start sm:items-center gap-2 min-w-0 text-left flex-1">
                        {isExpanded ? (
                          <ChevronDown
                            className="w-4 h-4 text-slate-500 mt-0.5 sm:mt-0 shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <ChevronRight
                            className="w-4 h-4 text-slate-400 mt-0.5 sm:mt-0 shrink-0"
                            aria-hidden="true"
                          />
                        )}

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono font-bold text-sm text-slate-900">
                              GRV #{doc.grvNo}
                            </span>
                            <span className="text-xs font-mono tabular-nums text-slate-500">
                              {dateText}
                            </span>
                            <span className="text-xs text-slate-500">
                              · {doc.items.length}
                              {isFilteredSubset ? `/${doc.sheetItemCount}` : ''} item
                              {doc.items.length === 1 ? '' : 's'}
                            </span>
                            <span
                              className={`text-[11px] font-medium px-1.5 py-0.5 rounded border ${sourceCategoryStyle(
                                doc.source.category
                              )}`}
                            >
                              {doc.source.categoryLabel}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs mt-1">
                            <span className="font-semibold text-slate-800">
                              {doc.source.sourceName}
                            </span>
                            {doc.source.hasRef ? (
                              <span className="font-mono text-slate-600">
                                · {doc.source.refLabel}:{' '}
                                <span className="text-slate-900 font-medium">
                                  {doc.source.refNo}
                                </span>
                              </span>
                            ) : (
                              <span className="text-slate-400 italic">
                                ·{' '}
                                {doc.source.category === 'local_vendor'
                                  ? 'No bill/challan no'
                                  : doc.source.category === 'supplier'
                                    ? 'No doc ref'
                                    : 'No job card no'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-4 pl-7 sm:pl-0 shrink-0">
                      <div className="flex items-center gap-4 text-right font-mono tabular-nums">
                        <div>
                          <div className="text-[11px] text-slate-500 font-sans">QTY</div>
                          <div className="text-xs sm:text-sm font-semibold text-slate-900">
                            {formatQty(totals.qty)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 font-sans">GRV Total</div>
                          <div className="text-xs sm:text-sm font-semibold text-slate-900">
                            {fmtBdtExact(totals.purchase)}
                          </div>
                        </div>
                        <div className="hidden md:block">
                          <div className="text-[11px] text-slate-500 font-sans">Sales Val</div>
                          <div className="text-xs sm:text-sm font-medium text-slate-700">
                            {fmtBdtExact(doc.totalSalesAmt)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {(doc.source.category === 'local_vendor' || purchaseTypeFilter === 'LP') && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenVoucher(doc);
                            }}
                            title={`View Local Purchase Voucher (Original Price) for GRV #${doc.grvNo}`}
                            aria-label={`View Local Purchase Voucher for GRV #${doc.grvNo}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#0e7490] bg-cyan-50 border border-cyan-200 rounded-lg hover:bg-cyan-100 cursor-pointer shrink-0"
                          >
                            <ReceiptText className="w-3.5 h-3.5" aria-hidden="true" />
                            <span className="hidden sm:inline">Voucher</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePrintSingle(doc.grvNo);
                          }}
                          title={`Print GRV #${doc.grvNo}`}
                          aria-label={`Print GRV #${doc.grvNo}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-[#1e40af] hover:border-blue-200 cursor-pointer shrink-0"
                        >
                          <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                          <span className="hidden sm:inline">Print</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Item Table */}
                  {isExpanded && (
                    <div className="border-t border-slate-200 overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 text-slate-600 border-b border-slate-200">
                            <th className="py-2 px-2.5 font-semibold whitespace-nowrap">GRV No</th>
                            <th className="py-2 px-2.5 font-semibold whitespace-nowrap">GRV Date</th>
                            <th className="py-2 px-2.5 font-semibold whitespace-nowrap">
                              {doc.source.category === 'local_vendor'
                                ? 'Vendor / Bill No'
                                : doc.source.category === 'supplier'
                                  ? 'Supplier / Ref'
                                  : 'WH / Job Card'}
                            </th>
                            <th className="py-2 px-2.5 font-semibold whitespace-nowrap">
                              Item Code
                            </th>
                            <th className="py-2 px-2.5 font-semibold">Description</th>
                            <th className="py-2 px-2.5 font-semibold text-right whitespace-nowrap">
                              QTY
                            </th>
                            <th className="py-2 px-2.5 font-semibold text-right whitespace-nowrap">
                              Sales Price
                            </th>
                            <th className="py-2 px-2.5 font-semibold text-right whitespace-nowrap">
                              Pur. Price
                            </th>
                            <th className="py-2 px-2.5 font-semibold text-right whitespace-nowrap">
                              Total
                            </th>
                            <th className="py-2 px-2.5 font-semibold whitespace-nowrap">Location</th>
                            <th className="py-2 px-2.5 font-semibold text-right whitespace-nowrap">
                              Curr. Stk
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {doc.items.map((item) => {
                            const itemDate = item.isoDate
                              ? formatDisplayDate(item.isoDate)
                              : item.rawDate || '—';
                            return (
                              <tr key={item.id} className="hover:bg-slate-50/60">
                                <td className="py-2 px-2.5 font-mono font-semibold text-slate-700 whitespace-nowrap">
                                  {item.grvNo}
                                </td>
                                <td className="py-2 px-2.5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                                  {itemDate}
                                </td>
                                <td className="py-2 px-2.5 font-mono text-slate-600 whitespace-nowrap">
                                  {item.dcNo || '—'}
                                </td>
                                <td className="py-2 px-2.5 font-mono font-medium text-slate-900 whitespace-nowrap">
                                  {item.itemCode || '—'}
                                </td>
                                <td className="py-2 px-2.5 text-slate-700 min-w-[200px]">
                                  <div>{item.description || '—'}</div>
                                  {purchaseTypeFilter === 'ALL' && item.purchaseTypeLabel && (
                                    <span className="text-[11px] font-mono text-slate-500">
                                      {item.purchaseTypeLabel}
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                                  {formatQty(item.qty)}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                  {fmtUnit(item.salesPrice)}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                  {fmtUnit(item.purchasePrice)}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                                  {fmtUnit(item.linePurchaseTotal)}
                                </td>
                                <td className="py-2 px-2.5 whitespace-nowrap">
                                  {item.location ? (
                                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-[#1e40af]">
                                      <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                                      {item.location}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                  {item.currentStock !== null ? (
                                    <span
                                      className={
                                        item.currentStock <= 0
                                          ? 'font-semibold text-red-600'
                                          : 'font-medium text-slate-900'
                                      }
                                    >
                                      {formatQty(item.currentStock)}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">N/A</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-900">
                            <td colSpan={5} className="py-2 px-2.5 text-xs">
                              GRV Total:
                              {isFilteredSubset && doc.sheetTotalAmt !== null && (
                                <span className="ml-2 font-normal text-slate-500 font-mono">
                                  (Full sheet GRV Total: {formatQty(doc.sheetTotalQty ?? 0)} qty ·{' '}
                                  {fmtBdtExact(doc.sheetTotalAmt)})
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono tabular-nums">
                              {formatQty(totals.qty)}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-400">
                              —
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-400">
                              —
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono tabular-nums">
                              {fmtUnit(totals.purchase)}
                            </td>
                            <td colSpan={2} className="py-2 px-2.5" />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        )}
      </div>

      {/* Editable GRV Top Sheet Modal (Local LP only) */}
      {topSheetOpen && (
        <GrvTopSheetModal
          header={topSheetHeader}
          rows={topSheetRows}
          onChangeHeader={setTopSheetHeader}
          onChangeRows={setTopSheetRows}
          onPrint={handlePrintTopSheet}
          onClose={() => {
            setTopSheetOpen(false);
            setPrintMode('receipts');
          }}
        />
      )}

      {voucherDraft && (
        <GrvVoucherModal
          draft={voucherDraft}
          onChange={setVoucherDraft}
          onPrint={handlePrintVoucher}
          onClose={() => {
            setVoucherDraft(null);
            setPrintMode('receipts');
          }}
        />
      )}

      {/* Dedicated A4 Landscape Top Sheet / Local Voucher / Normal Portrait Receipts Print View */}
      {printMode === 'topsheet' ? (
        <GrvTopSheetPrint header={topSheetHeader} rows={topSheetRows} />
      ) : printMode === 'voucher' && voucherDraft ? (
        <GrvVoucherPrint draft={voucherDraft} />
      ) : (
      <div className="hidden grv-print-sheet">
        <div className="mb-3 pb-2 border-b border-black flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-black">
              {workshopName} — GRV Receipt &amp; Bin Location Sheet
            </h2>
            <p className="text-xs text-black mt-0.5">
              Period: {periodSummaryLabel} · Items: {filterLabel(purchaseTypeFilter)} · Selected
              GRVs: {printDocuments.length} · Total Items: {printGrandTotals.lines}
            </p>
          </div>
          <div className="text-right text-[11px] font-mono text-black">
            <div>Printed: {formatDisplayDate(new Date().toISOString().slice(0, 10))}</div>
            <div>Total QTY: {formatQty(printGrandTotals.qty)}</div>
          </div>
        </div>

        <div className="space-y-4">
          {printDocuments.map((doc) => {
            const dateText = doc.isoDate ? formatDisplayDate(doc.isoDate) : doc.rawDate || '—';
            const totals = getDisplayDocTotals(doc);
            return (
              <div key={doc.grvNo} className="grv-print-block">
                <div className="flex items-center justify-between text-xs font-bold mb-1 gap-2">
                  <span>
                    GRV #{doc.grvNo} &nbsp;|&nbsp; {dateText} &nbsp;|&nbsp;{' '}
                    {formatSourceSummary(doc)}
                  </span>
                  <span className="font-mono shrink-0">
                    QTY: {formatQty(totals.qty)} &nbsp;|&nbsp; Total:{' '}
                    {fmtBdtExact(totals.purchase)}
                  </span>
                </div>
                <table className="grv-print-table text-[9.5px]">
                  <thead>
                    <tr>
                      <th className="py-1 px-1 w-9 text-center">GRV</th>
                      <th className="py-1 px-1 text-left w-24">Item Code</th>
                      <th className="py-1 px-1 text-left">Description</th>
                      <th className="py-1 px-1 text-right whitespace-nowrap">QTY</th>
                      <th className="py-1 px-1 text-right whitespace-nowrap">Sales</th>
                      <th className="py-1 px-1 text-right whitespace-nowrap">Pur. Price</th>
                      <th className="py-1 px-1 text-right whitespace-nowrap">Total</th>
                      <th className="py-1 px-1.5 text-left whitespace-nowrap">Location</th>
                      <th className="py-1 px-1 text-right whitespace-nowrap">Stk</th>
                    </tr>
                  </thead>
                  <tbody>
                    {doc.items.map((item) => (
                      <tr key={item.id}>
                        <td className="py-1 px-1 text-center font-mono whitespace-nowrap">
                          {item.grvNo}
                        </td>
                        <td className="py-1 px-1 font-mono font-semibold whitespace-nowrap">
                          {item.itemCode || '—'}
                        </td>
                        <td className="py-1 px-1">{item.description || '—'}</td>
                        <td className="py-1 px-1 text-right font-mono font-semibold whitespace-nowrap">
                          {formatQty(item.qty)}
                        </td>
                        <td className="py-1 px-1 text-right font-mono whitespace-nowrap">
                          {fmtUnit(item.salesPrice)}
                        </td>
                        <td className="py-1 px-1 text-right font-mono whitespace-nowrap">
                          {fmtUnit(item.purchasePrice)}
                        </td>
                        <td className="py-1 px-1 text-right font-mono font-semibold whitespace-nowrap">
                          {fmtUnit(item.linePurchaseTotal)}
                        </td>
                        <td className="py-1 px-1.5 font-mono font-semibold whitespace-nowrap">
                          {item.location || '—'}
                        </td>
                        <td className="py-1 px-1 text-right font-mono whitespace-nowrap">
                          {item.currentStock !== null ? formatQty(item.currentStock) : 'N/A'}
                        </td>
                      </tr>
                    ))}
                    <tr className="font-bold">
                      <td colSpan={3} className="py-1 px-1">
                        GRV Total:
                      </td>
                      <td className="py-1 px-1 text-right font-mono whitespace-nowrap">
                        {formatQty(totals.qty)}
                      </td>
                      <td colSpan={2} className="py-1 px-1" />
                      <td className="py-1 px-1 text-right font-mono whitespace-nowrap">
                        {fmtUnit(totals.purchase)}
                      </td>
                      <td colSpan={2} className="py-1 px-1" />
                    </tr>
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>

        {printDocuments.length > 1 && (
          <div className="mt-4 pt-2 border-t border-black flex items-center justify-between text-xs font-bold font-mono">
            <span>
              Grand Total ({printDocuments.length} GRVs · {printGrandTotals.lines} items)
            </span>
            <span>
              QTY: {formatQty(printGrandTotals.qty)} &nbsp;|&nbsp; Total:{' '}
              {fmtBdtExact(printGrandTotals.purchase)}
            </span>
          </div>
        )}
      </div>
      )}
    </>
  );
}
