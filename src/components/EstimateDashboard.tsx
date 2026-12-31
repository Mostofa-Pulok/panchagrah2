import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Eye,
  Loader2,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { JobCardLookupEntry } from '../types';
import { normalizeCode, type ParsedIssueReport, type ParsedOpenJobCards } from '../utils/reportEngine';
import type { ParsedCurrentStock } from '../utils/inventoryEngine';
import {
  DEFAULT_BRANCH_INFO,
  ESTIMATE_BRANCH_PRESETS,
  ESTIMATE_ITEM_GROUPS,
  ESTIMATE_UNIT_TYPES,
  buildEstimateCatalog,
  buildEstimatePdfFilename,
  buildVehicleLookupList,
  classifyEstimateItemGroup,
  computeEstimateTotals,
  createEmptyDraft,
  detectBranchPresetKey,
  detectEstimateUnitType,
  detectIsLubricant,
  fmtDec2,
  fmtInt,
  fmtSmartDis,
  fmtSmartQty,
  formatEstimatePrintDate,
  generateEstimateRef,
  getModelItemCodes,
  getVatLabel,
  isModelMatchedItem,
  isValidEstimateChassisNo,
  isValidEstimateVehReg,
  loadEstimateDraft,
  normalizeVehRegSearchKey,
  saveBranchInfo,
  saveEstimateDraft,
  searchEstimateCatalogGrouped,
  stripMobilePrefix,
  syncRefNoForBranch,
  type AlternativeCodeEntry,
  type EstimateBranchPresetKey,
  type EstimateDraftState,
  type EstimateItemGroup,
  type EstimatePartLine,
  type EstimateUnitType,
  type ParsedAlternativeCode,
  type ParsedBranchEstimateStock,
  type ParsedModelPartsMap,
} from '../utils/estimateEngine';
import { EstimatePrintSheet } from './EstimatePrintSheet';

interface EstimateDashboardProps {
  parsedAlternativeCode: ParsedAlternativeCode | null;
  parsedModelParts: ParsedModelPartsMap | null;
  parsedCurrentStock: ParsedCurrentStock | null;
  panchagarhBranchStock: ParsedBranchEstimateStock | null;
  tongiBranchStock: ParsedBranchEstimateStock | null;
  parsedIssues: ParsedIssueReport | null;
  parsedOpenJobCards: ParsedOpenJobCards | null;
  tongiOpenJobCards: ParsedOpenJobCards | null;
  onOpenSetup: () => void;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function EstimateDashboard({
  parsedAlternativeCode,
  parsedModelParts,
  parsedCurrentStock,
  panchagarhBranchStock,
  tongiBranchStock,
  parsedIssues,
  parsedOpenJobCards,
  tongiOpenJobCards,
  onOpenSetup,
}: EstimateDashboardProps) {
  const [draft, setDraft] = useState<EstimateDraftState>(() => loadEstimateDraft());
  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit');
  const [confirmReset, setConfirmReset] = useState(false);
  const [isImportingPdf, setIsImportingPdf] = useState(false);
  const [pdfNotice, setPdfNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  // Vehicle & Chassis lookup autocomplete state
  const [vehicleDropdownOpen, setVehicleDropdownOpen] = useState(false);
  const [chassisDropdownOpen, setChassisDropdownOpen] = useState(false);
  const vehicleBoxRef = useRef<HTMLDivElement | null>(null);
  const chassisBoxRef = useRef<HTMLDivElement | null>(null);

  // Part quick-add state
  const [partQuery, setPartQuery] = useState('');
  const [partQty, setPartQty] = useState('1');
  const [partDropdownOpen, setPartDropdownOpen] = useState(false);
  const [activePartIdx, setActivePartIdx] = useState(0);
  const [userNavigatedParts, setUserNavigatedParts] = useState(false);
  const [selectedCatalogItem, setSelectedCatalogItem] = useState<AlternativeCodeEntry | null>(null);
  const [partNotice, setPartNotice] = useState<string | null>(null);
  const [showManualPart, setShowManualPart] = useState(false);
  const [manualDesc, setManualDesc] = useState('');
  const [manualPrice, setManualPrice] = useState('');
  const [manualType, setManualType] = useState<'F' | 'L' | 'LUB'>('F');
  const partInputRef = useRef<HTMLInputElement | null>(null);
  const partBoxRef = useRef<HTMLDivElement | null>(null);

  // Labour quick-add state
  const [labourDesc, setLabourDesc] = useState('');
  const [labourRate, setLabourRate] = useState('');
  const labourDescRef = useRef<HTMLInputElement | null>(null);

  // Persist draft automatically
  useEffect(() => {
    saveEstimateDraft(draft);
  }, [draft]);

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (vehicleBoxRef.current && !vehicleBoxRef.current.contains(e.target as Node)) {
        setVehicleDropdownOpen(false);
      }
      if (chassisBoxRef.current && !chassisBoxRef.current.contains(e.target as Node)) {
        setChassisDropdownOpen(false);
      }
      if (partBoxRef.current && !partBoxRef.current.contains(e.target as Node)) {
        setPartDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const activeBranchKey: EstimateBranchPresetKey = useMemo(
    () => detectBranchPresetKey(draft.branch.branchLine),
    [draft.branch.branchLine]
  );

  const activeBranchPreset = ESTIMATE_BRANCH_PRESETS[activeBranchKey];

  const activeBranchStock: ParsedBranchEstimateStock | null =
    activeBranchKey === 'tongi' ? tongiBranchStock : panchagarhBranchStock;

  const catalog = useMemo(
    () => buildEstimateCatalog(parsedAlternativeCode, parsedCurrentStock, parsedIssues),
    [parsedAlternativeCode, parsedCurrentStock, parsedIssues]
  );

  const pdfLookupByCode = useMemo(() => {
    const map = new Map(catalog.byCode);
    if (activeBranchStock) {
      for (const e of activeBranchStock.entries) {
        if (e.normalizedCode && !map.has(e.normalizedCode)) {
          map.set(e.normalizedCode, e);
        }
        if (e.normalizedAltCode && !map.has(e.normalizedAltCode)) {
          map.set(e.normalizedAltCode, e);
        }
      }
    }
    return map;
  }, [catalog.byCode, activeBranchStock]);

  const activeOpenJobCards: ParsedOpenJobCards | null =
    activeBranchKey === 'tongi' ? tongiOpenJobCards : parsedOpenJobCards;

  const vehicles = useMemo(
    () => buildVehicleLookupList(activeOpenJobCards),
    [activeOpenJobCards]
  );

  const totals = useMemo(
    () => computeEstimateTotals(draft.parts, draft.labour),
    [draft.parts, draft.labour]
  );

  const matchingVehicles = useMemo(() => {
    const q = draft.vehicle.vehRegNo.trim().toLowerCase();
    if (!q) {
      return vehicles
        .filter((v) => isValidEstimateVehReg(v.vehRegNo))
        .slice(0, 10);
    }
    const compactQ = q.replace(/[^a-z0-9]+/g, '');
    const metroKeyQ = normalizeVehRegSearchKey(draft.vehicle.vehRegNo);
    return vehicles
      .filter((v) => {
        const reg = v.vehRegNo.toLowerCase();
        const regCompact = reg.replace(/[^a-z0-9]+/g, '');
        const regMetroKey = normalizeVehRegSearchKey(v.vehRegNo);
        const cust = v.customerName.toLowerCase();
        const ch = (v.chassisNo ?? '').toLowerCase();
        const chCompact = ch.replace(/[^a-z0-9]+/g, '');
        const mod = v.model.toLowerCase();
        return (
          reg.includes(q) ||
          (metroKeyQ.length >= 2 && regMetroKey.includes(metroKeyQ)) ||
          (compactQ.length >= 2 && (regCompact.includes(compactQ) || chCompact.includes(compactQ))) ||
          cust.includes(q) ||
          ch.includes(q) ||
          mod.includes(q)
        );
      })
      .slice(0, 12);
  }, [vehicles, draft.vehicle.vehRegNo]);

  const matchingChassisVehicles = useMemo(() => {
    const q = draft.vehicle.chassisNo.trim().toLowerCase();
    if (!q) {
      return vehicles
        .filter((v) => isValidEstimateChassisNo(v.chassisNo))
        .slice(0, 10);
    }
    const compactQ = q.replace(/[^a-z0-9]+/g, '');
    const metroKeyQ = normalizeVehRegSearchKey(draft.vehicle.chassisNo);
    return vehicles
      .filter((v) => {
        const ch = (v.chassisNo ?? '').toLowerCase();
        const chCompact = ch.replace(/[^a-z0-9]+/g, '');
        const reg = v.vehRegNo.toLowerCase();
        const regCompact = reg.replace(/[^a-z0-9]+/g, '');
        const regMetroKey = normalizeVehRegSearchKey(v.vehRegNo);
        const cust = v.customerName.toLowerCase();
        const mod = v.model.toLowerCase();
        return (
          ch.includes(q) ||
          (compactQ.length >= 2 && (chCompact.includes(compactQ) || regCompact.includes(compactQ))) ||
          (metroKeyQ.length >= 2 && regMetroKey.includes(metroKeyQ)) ||
          reg.includes(q) ||
          cust.includes(q) ||
          mod.includes(q)
        );
      })
      .slice(0, 12);
  }, [vehicles, draft.vehicle.chassisNo]);

  const activeModelItemCodes = useMemo(
    () => getModelItemCodes(parsedModelParts, draft.vehicle.model),
    [parsedModelParts, draft.vehicle.model]
  );

  const groupedPartMatches = useMemo(
    () =>
      searchEstimateCatalogGrouped(
        partQuery,
        activeBranchStock,
        parsedAlternativeCode,
        activeModelItemCodes
      ),
    [partQuery, activeBranchStock, parsedAlternativeCode, activeModelItemCodes]
  );

  const handleSelectVehicle = (jc: JobCardLookupEntry) => {
    setDraft((prev) => ({
      ...prev,
      vehicle: {
        ...prev.vehicle,
        vehRegNo: jc.vehRegNo || prev.vehicle.vehRegNo,
        customerName: jc.customerName || prev.vehicle.customerName,
        chassisNo: jc.chassisNo || prev.vehicle.chassisNo,
        model: jc.model || prev.vehicle.model,
        // Keep address blank/as manually typed by user
        address: prev.vehicle.address,
      },
    }));
    setVehicleDropdownOpen(false);
    setChassisDropdownOpen(false);
  };

  const handleRefreshRefDate = () => {
    const now = new Date();
    setDraft((prev) => ({
      ...prev,
      vehicle: {
        ...prev.vehicle,
        refNo: generateEstimateRef(now, activeBranchKey),
        printDate: formatEstimatePrintDate(now),
      },
    }));
  };

  const handlePrint = () => {
    const now = new Date();
    const nextPrintDate = formatEstimatePrintDate(now);
    const originalTitle = document.title;
    const pdfFilename = buildEstimatePdfFilename(
      draft.vehicle.refNo,
      draft.vehicle.model,
      draft.vehicle.vehRegNo
    );

    setDraft((prev) => ({
      ...prev,
      vehicle: {
        ...prev.vehicle,
        printDate: nextPrintDate,
      },
    }));

    document.title = pdfFilename;

    let restored = false;
    const restoreTitle = () => {
      if (restored) return;
      restored = true;
      document.title = originalTitle;
      window.removeEventListener('afterprint', restoreTitle);
    };
    window.addEventListener('afterprint', restoreTitle);

    window.setTimeout(() => {
      window.print();
      // Fallback restore in case a mobile browser skips afterprint
      window.setTimeout(restoreTitle, 1500);
    }, 60);
  };

  const handleUploadPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.type && file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setPdfNotice({ type: 'err', text: 'Please select a valid PDF file.' });
      return;
    }

    setIsImportingPdf(true);
    setPdfNotice(null);
    try {
      const { parseEstimatePdfFile } = await import('../utils/estimatePdfParser');
      const result = await parseEstimatePdfFile(file, pdfLookupByCode, draft.branch);

      if (result.warnings.length > 0 && result.partsCount === 0 && result.labourCount === 0) {
        setPdfNotice({ type: 'err', text: result.warnings[0] });
        return;
      }

      setDraft((prev) => ({
        branch: result.draft.branch || prev.branch,
        vehicle: {
          ...prev.vehicle,
          ...result.draft.vehicle,
          refNo: result.draft.vehicle.refNo || prev.vehicle.refNo,
          printDate: result.draft.vehicle.printDate || formatEstimatePrintDate(new Date()),
        },
        parts: result.draft.parts,
        labour: result.draft.labour,
        remarks: result.draft.remarks,
        signatory: result.draft.signatory,
      }));
      setViewMode('edit');
      setPartNotice(null);
      setConfirmReset(false);
      setPdfNotice({
        type: 'ok',
        text: `Loaded ${result.draft.vehicle.refNo || file.name} (${result.partsCount} part${result.partsCount === 1 ? '' : 's'}, ${result.labourCount} labour line${result.labourCount === 1 ? '' : 's'}). You can edit, add/remove items, and save again.`,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not read this PDF file.';
      setPdfNotice({ type: 'err', text: `Failed to read PDF: ${message}` });
    } finally {
      setIsImportingPdf(false);
    }
  };

  const handleResetDraft = () => {
    const fresh = createEmptyDraft();
    setDraft(fresh);
    setPartQuery('');
    setPartQty('1');
    setSelectedCatalogItem(null);
    setShowManualPart(false);
    setLabourDesc('');
    setLabourRate('');
    setConfirmReset(false);
    setPartNotice(null);
    setPdfNotice(null);
    setViewMode('edit');
  };

  const appendPartFromCatalog = (item: AlternativeCodeEntry, qtyNum: number) => {
    const safeQty = Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 1;
    const newLine: EstimatePartLine = {
      id: makeId('part'),
      partNo: item.itemCode,
      description: item.description || item.itemCode,
      groupName: item.itemGroup,
      unitType: item.unitType,
      offerStatus: item.offerStatus,
      qty: safeQty,
      priceInclVat: item.activePriceInclVat,
      ptsPriceInclVat: item.ptsPrice,
      offerPriceInclVat: item.offerPrice,
      vatRate: item.vatRate,
      discountPct: 0,
      priceSource: item.source,
      isLubricant: item.isLubricant,
      rawType: item.type || item.fastLocal,
    };

    setDraft((prev) => ({
      ...prev,
      parts: [...prev.parts, newLine],
    }));

    setPartQuery('');
    setPartQty('1');
    setSelectedCatalogItem(null);
    setPartDropdownOpen(false);
    setUserNavigatedParts(false);
    setShowManualPart(false);
    const sourceLabel =
      item.source === 'branch_stock'
        ? `${item.sourceTab || activeBranchPreset.stockSourceLabel}${item.flType ? ` · ${item.flType}-Type` : ''}`
        : item.source === 'alternative_code'
          ? 'Alternative Code'
          : 'Current Stock';
    setPartNotice(
      item.activePriceInclVat > 0
        ? `Added ${item.itemCode} (${sourceLabel}) · ${item.offerStatus} · ৳${fmtInt(item.activePriceInclVat)} (incl. ${item.vatRate === 0.075 ? '7.5%' : '15%'} VAT)`
        : `Added ${item.itemCode} (${sourceLabel}) — price not found in sheet, please type Price below.`
    );
    window.setTimeout(() => partInputRef.current?.focus(), 0);
  };

  const handleQuickAddPart = () => {
    const qtyNum = Number.parseFloat(partQty) || 1;

    if (selectedCatalogItem && normalizeCode(selectedCatalogItem.itemCode) === normalizeCode(partQuery)) {
      appendPartFromCatalog(selectedCatalogItem, qtyNum);
      return;
    }

    const raw = partQuery.trim();
    if (!raw) return;

    const norm = normalizeCode(raw);
    const branchAll = [...groupedPartMatches.branchF, ...groupedPartMatches.branchL];
    const exactBranch = branchAll.filter(
      (item) => norm && (item.normalizedCode === norm || (item.normalizedAltCode && item.normalizedAltCode === norm))
    );

    if (exactBranch.length === 1) {
      appendPartFromCatalog(exactBranch[0], qtyNum);
      return;
    }
    if (exactBranch.length > 1) {
      // Both F and L exist for this code — keep dropdown open so user picks explicitly
      setPartDropdownOpen(true);
      setActivePartIdx(0);
      setUserNavigatedParts(false);
      setPartNotice(
        `Found both F-Type and L-Type in ${activeBranchPreset.stockSourceLabel} — please click which one to add.`
      );
      return;
    }

    if (branchAll.length === 1) {
      appendPartFromCatalog(branchAll[0], qtyNum);
      return;
    }
    if (branchAll.length > 1) {
      setPartDropdownOpen(true);
      setPartNotice(
        `${branchAll.length} matches found in ${activeBranchPreset.stockSourceLabel} — select an item from the list.`
      );
      return;
    }

    // No branch stock matches — fall back to Alternative Code
    const exactAlt = groupedPartMatches.altMatches.filter(
      (item) => norm && (item.normalizedCode === norm || (item.normalizedAltCode && item.normalizedAltCode === norm))
    );
    if (exactAlt.length === 1) {
      appendPartFromCatalog(exactAlt[0], qtyNum);
      return;
    }
    if (groupedPartMatches.altMatches.length === 1) {
      appendPartFromCatalog(groupedPartMatches.altMatches[0], qtyNum);
      return;
    }
    if (groupedPartMatches.altMatches.length > 1) {
      setPartDropdownOpen(true);
      setPartNotice(
        `${groupedPartMatches.altMatches.length} matches found in Alternative Code — select an item from the list.`
      );
      return;
    }

    // Not found anywhere — open compact inline manual entry right below
    setShowManualPart(true);
    setPartDropdownOpen(false);
    setPartNotice(
      `"${raw}" not found in ${activeBranchPreset.stockSourceLabel} or Alternative Code — enter Description & Price below.`
    );
  };

  const handleAddManualPart = () => {
    const code = partQuery.trim();
    if (!code) return;
    const qtyNum = Number.parseFloat(partQty) || 1;
    const priceNum = Number.parseFloat(manualPrice) || 0;
    const desc = manualDesc.trim() || code;
    const isLub = manualType === 'LUB' || detectIsLubricant(code, '', desc);
    const vatRate = manualType === 'L' && !isLub ? 0.075 : 0.15;
    const unitType = detectEstimateUnitType(code, desc, isLub);
    const groupName = classifyEstimateItemGroup(code);

    const newLine: EstimatePartLine = {
      id: makeId('part'),
      partNo: code,
      description: desc,
      groupName,
      unitType,
      offerStatus: 'No Offer',
      qty: qtyNum > 0 ? qtyNum : 1,
      priceInclVat: priceNum > 0 ? priceNum : 0,
      ptsPriceInclVat: priceNum > 0 ? priceNum : 0,
      offerPriceInclVat: 0,
      vatRate,
      discountPct: 0,
      priceSource: 'manual',
      isLubricant: isLub,
      rawType: manualType,
    };

    setDraft((prev) => ({ ...prev, parts: [...prev.parts, newLine] }));
    setPartQuery('');
    setPartQty('1');
    setManualDesc('');
    setManualPrice('');
    setShowManualPart(false);
    setPartNotice(`Added manual item ${code}.`);
    window.setTimeout(() => partInputRef.current?.focus(), 0);
  };

  const updatePartLine = (id: string, updates: Partial<EstimatePartLine>) => {
    setDraft((prev) => ({
      ...prev,
      parts: prev.parts.map((line) => (line.id === id ? { ...line, ...updates } : line)),
    }));
  };

  const removePartLine = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      parts: prev.parts.filter((line) => line.id !== id),
    }));
  };

  const handleAddLabour = () => {
    const desc = labourDesc.trim();
    const rate = Number.parseFloat(labourRate) || 0;
    if (!desc && rate <= 0) return;

    setDraft((prev) => ({
      ...prev,
      labour: [
        ...prev.labour,
        {
          id: makeId('lab'),
          description: desc || 'Labour Charge',
          price: rate > 0 ? rate : 0,
        },
      ],
    }));
    setLabourDesc('');
    setLabourRate('');
    window.setTimeout(() => labourDescRef.current?.focus(), 0);
  };

  const updateLabourLine = (id: string, updates: Partial<{ description: string; price: number }>) => {
    setDraft((prev) => ({
      ...prev,
      labour: prev.labour.map((l) => (l.id === id ? { ...l, ...updates } : l)),
    }));
  };

  const removeLabourLine = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      labour: prev.labour.filter((l) => l.id !== id),
    }));
  };

  const handleUpdateBranch = (updates: Partial<EstimateDraftState['branch']>) => {
    setDraft((prev) => {
      const nextBranch = { ...prev.branch, ...updates };
      saveBranchInfo(nextBranch);
      return { ...prev, branch: nextBranch };
    });
  };

  const handleSelectBranchPreset = (key: EstimateBranchPresetKey) => {
    const preset = ESTIMATE_BRANCH_PRESETS[key];
    const nextBranch = {
      companyTitle: preset.companyTitle,
      branchLine: preset.branchLine,
      addressLine: preset.addressLine,
      mobileLine: preset.mobileLine,
    };
    saveBranchInfo(nextBranch);
    setDraft((prev) => ({
      ...prev,
      branch: nextBranch,
      vehicle: {
        ...prev.vehicle,
        refNo: syncRefNoForBranch(prev.vehicle.refNo, key),
      },
    }));
    setActivePartIdx(0);
    setUserNavigatedParts(false);
    setSelectedCatalogItem(null);
    setPartNotice(null);
  };

  const handleResetBranch = () => {
    saveBranchInfo(DEFAULT_BRANCH_INFO);
    setDraft((prev) => ({
      ...prev,
      branch: DEFAULT_BRANCH_INFO,
      vehicle: {
        ...prev.vehicle,
        refNo: syncRefNoForBranch(prev.vehicle.refNo, 'panchagarh'),
      },
    }));
  };

  const branchStockCount = activeBranchStock?.entries.length ?? 0;
  const altCount = parsedAlternativeCode?.entries.length ?? 0;
  const missingBranchTab = branchStockCount === 0;

  return (
    <div className="space-y-4 pb-20 md:pb-6">
      {/* Top Toolbar */}
      <section className="no-print bg-white border border-slate-200 rounded-xl p-4 sm:px-5 sm:py-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
              Vehicle Repair Estimate
            </h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              <span className="tabular-nums font-medium text-slate-700">
                {activeBranchPreset.label}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {branchStockCount > 0
                  ? `${branchStockCount.toLocaleString('en-US')} ${activeBranchPreset.stockSourceLabel} F/L rows`
                  : `${activeBranchPreset.stockSourceLabel} not mapped`}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {altCount > 0
                  ? `${altCount.toLocaleString('en-US')} Alt. Code prices`
                  : 'Alt. Code not mapped'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {vehicles.length > 0
                  ? `${vehicles.length.toLocaleString('en-US')} vehicles (${activeBranchPreset.jobCardSourceLabel})`
                  : `${activeBranchPreset.jobCardSourceLabel} not mapped`}
              </span>
              {(missingBranchTab || altCount === 0 || vehicles.length === 0) && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={onOpenSetup}
                    className="text-[#1e40af] font-medium hover:underline cursor-pointer"
                  >
                    Map tabs in Sheet Setup
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'edit'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                Build
              </button>
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === 'preview'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                A4 Preview
              </button>
            </div>

            <input
              ref={pdfInputRef}
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => void handleUploadPdf(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => pdfInputRef.current?.click()}
              disabled={isImportingPdf}
              title="Upload a saved Estimate PDF to edit and re-save"
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[#1e40af] bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isImportingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {isImportingPdf ? 'Reading...' : 'Upload PDF'}
            </button>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                New
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 h-9 px-2.5 bg-red-50 border border-red-200 rounded-lg text-xs">
                <span className="text-red-800 font-medium">Clear?</span>
                <button
                  type="button"
                  onClick={handleResetDraft}
                  className="font-semibold text-red-700 underline cursor-pointer"
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  No
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 h-9 px-4 text-xs sm:text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              Print A4
            </button>
          </div>
        </div>

        {pdfNotice && (
          <div
            role="status"
            className={`mt-3 rounded-lg border px-3.5 py-2.5 text-xs flex items-center justify-between gap-3 ${
              pdfNotice.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            <span>{pdfNotice.text}</span>
            <button
              type="button"
              onClick={() => setPdfNotice(null)}
              className="font-semibold underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
      </section>

      {/* Live Summary KPI Strip */}
      <section className="no-print grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500">Parts W/O VAT</div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            ৳{fmtInt(totals.partsAfterDis)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {draft.parts.length} line{draft.parts.length === 1 ? '' : 's'} · Qty {fmtSmartQty(totals.totalPartsQty)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500">Parts VAT</div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            ৳{fmtInt(totals.partsVat)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            F/Lub 15% · L 7.5%
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500">Labour + 10% VAT</div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            ৳{fmtInt(totals.labourInclVat)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            Base ৳{fmtInt(totals.labourTotal)} · VAT ৳{fmtInt(totals.labourVat)}
          </div>
        </div>

        <div className="bg-white border border-[#1e40af]/30 rounded-xl p-3.5 sm:p-4">
          <div className="text-xs font-semibold text-[#1e40af]">Final Quotation Amt</div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
            ৳{fmtInt(totals.finalQuotationAmt)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 truncate" title={totals.inWords}>
            Dis ৳{fmtInt(totals.grandTotalDiscount)} · Incl. VAT
          </div>
        </div>
      </section>

      {/* Preview Mode */}
      {viewMode === 'preview' ? (
        <section className="no-print bg-slate-100 border border-slate-200 rounded-xl p-3 sm:p-6 overflow-x-auto">
          <EstimatePrintSheet
            branch={draft.branch}
            vehicle={draft.vehicle}
            totals={totals}
            labour={draft.labour}
            remarks={draft.remarks}
            signatory={draft.signatory}
            isPreview
          />
        </section>
      ) : (
        <div className="no-print space-y-4">
          {/* Branch Header Info (fixed presets: PTS-A Panchagarh / PTS-A Tongi, auto-switches stock tab) */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                  Branch Header (Quotation Top &amp; Stock Source)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Selecting a branch updates Ref No (<strong className="font-medium text-slate-700">Quat./Panchagarh/</strong> or <strong className="font-medium text-slate-700">Quat./Tongi/</strong>), stock tab (<strong className="font-medium text-slate-700">Current Stock</strong> / <strong className="font-medium text-slate-700">Tongi_Stock</strong>), and JobCard lookup tab.
                </p>
              </div>
              <button
                type="button"
                onClick={handleResetBranch}
                className="text-xs font-medium text-[#1e40af] hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                Reset default
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <label className="block">
                <span className="block text-xs font-medium text-slate-700 mb-1">Brance Name:</span>
                <select
                  value={activeBranchKey}
                  onChange={(e) =>
                    handleSelectBranchPreset(e.target.value as EstimateBranchPresetKey)
                  }
                  className="w-full h-11 md:h-10 px-3 text-sm font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af] cursor-pointer"
                >
                  <option value="panchagarh">{ESTIMATE_BRANCH_PRESETS.panchagarh.label}</option>
                  <option value="tongi">{ESTIMATE_BRANCH_PRESETS.tongi.label}</option>
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-700 mb-1">Address:</span>
                <input
                  type="text"
                  value={draft.branch.addressLine}
                  onChange={(e) => handleUpdateBranch({ addressLine: e.target.value })}
                  placeholder={activeBranchPreset.addressLine}
                  className="w-full h-11 md:h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-700 mb-1">MOBILE:</span>
                <input
                  type="text"
                  inputMode="tel"
                  value={stripMobilePrefix(draft.branch.mobileLine)}
                  onChange={(e) => {
                    const val = e.target.value;
                    handleUpdateBranch({
                      mobileLine: val.trim() ? `MOBILE: ${stripMobilePrefix(val)}` : '',
                    });
                  }}
                  placeholder={stripMobilePrefix(activeBranchPreset.mobileLine)}
                  className="w-full h-11 md:h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                />
              </label>
            </div>
          </section>

          {/* Step 1: Vehicle & Customer */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                1. Vehicle &amp; Customer Info
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Search by Vehicle Reg. No or Chassis No to auto-fill details from{' '}
                <strong className="font-medium text-slate-700">
                  {activeBranchPreset.jobCardSourceLabel}
                </strong>
                .
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {/* Vehicle Reg No with Live Autocomplete */}
              <div ref={vehicleBoxRef} className="relative">
                <label
                  htmlFor="estimate-veh-reg"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Vehicle Reg. No (Auto-lookup)
                </label>
                <div className="relative">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="estimate-veh-reg"
                    type="text"
                    value={draft.vehicle.vehRegNo}
                    onFocus={() => setVehicleDropdownOpen(true)}
                    onChange={(e) => {
                      setDraft((prev) => ({
                        ...prev,
                        vehicle: { ...prev.vehicle, vehRegNo: e.target.value },
                      }));
                      setVehicleDropdownOpen(true);
                    }}
                    placeholder="e.g. DM-U-11-5714, DHAKA METRO-GA-37-9912..."
                    autoComplete="off"
                    className="w-full h-11 md:h-10 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  />
                </div>
                {vehicleDropdownOpen && matchingVehicles.length > 0 && (
                  <div className="absolute z-30 left-0 right-0 mt-1 max-h-64 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg divide-y divide-slate-100">
                    {matchingVehicles.map((v) => (
                      <button
                        key={`${v.vehRegNo}_${v.jobCardNo}`}
                        type="button"
                        onClick={() => handleSelectVehicle(v)}
                        className="w-full text-left px-3 py-2.5 hover:bg-blue-50 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold font-mono text-slate-900">
                            {v.vehRegNo}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400 shrink-0">
                            {v.jobCardNo}
                          </span>
                        </div>
                        <div className="text-xs text-slate-700 truncate mt-0.5">
                          {v.customerName || '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {v.model || '—'}
                          {v.chassisNo ? ` · ${v.chassisNo}` : ''}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <label className="block">
                <span className="block text-xs font-medium text-slate-700 mb-1">Customer Name</span>
                <input
                  type="text"
                  value={draft.vehicle.customerName}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      vehicle: { ...prev.vehicle, customerName: e.target.value },
                    }))
                  }
                  placeholder="Auto-filled or type customer name"
                  className="w-full h-11 md:h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-700 mb-1">
                  Address (Manual)
                </span>
                <input
                  type="text"
                  value={draft.vehicle.address}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      vehicle: { ...prev.vehicle, address: e.target.value },
                    }))
                  }
                  placeholder="Type customer address..."
                  className="w-full h-11 md:h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                />
              </label>

              {/* Chassis No with Live Autocomplete */}
              <div ref={chassisBoxRef} className="relative">
                <label
                  htmlFor="estimate-chassis-no"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Chassis No (Auto-lookup)
                </label>
                <div className="relative">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="estimate-chassis-no"
                    type="text"
                    value={draft.vehicle.chassisNo}
                    onFocus={() => setChassisDropdownOpen(true)}
                    onChange={(e) => {
                      setDraft((prev) => ({
                        ...prev,
                        vehicle: { ...prev.vehicle, chassisNo: e.target.value },
                      }));
                      setChassisDropdownOpen(true);
                    }}
                    placeholder="Type Chassis No e.g. MAT466... or last digits"
                    autoComplete="off"
                    className="w-full h-11 md:h-10 pl-9 pr-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  />
                </div>
                {chassisDropdownOpen && matchingChassisVehicles.length > 0 && (
                  <div className="absolute z-30 left-0 right-0 mt-1 max-h-64 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg divide-y divide-slate-100">
                    {matchingChassisVehicles.map((v) => (
                      <button
                        key={`ch_${v.chassisNo}_${v.vehRegNo}_${v.jobCardNo}`}
                        type="button"
                        onClick={() => handleSelectVehicle(v)}
                        className="w-full text-left px-3 py-2.5 hover:bg-blue-50 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold font-mono text-slate-900 truncate">
                            {v.chassisNo || '—'}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400 shrink-0">
                            {v.jobCardNo}
                          </span>
                        </div>
                        <div className="text-xs text-slate-700 truncate mt-0.5">
                          {v.customerName || '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {v.vehRegNo ? `${v.vehRegNo} · ` : ''}
                          {v.model || '—'}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <label className="block">
                <span className="block text-xs font-medium text-slate-700 mb-1">Model</span>
                <input
                  type="text"
                  value={draft.vehicle.model}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      vehicle: { ...prev.vehicle, model: e.target.value },
                    }))
                  }
                  placeholder="Auto-filled from JobCard"
                  className="w-full h-11 md:h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                />
              </label>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-medium text-slate-700">Ref No (Auto Date/Time)</span>
                  <button
                    type="button"
                    onClick={handleRefreshRefDate}
                    title="Update Ref & Print Date to current time"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1e40af] hover:underline cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    Now
                  </button>
                </div>
                <input
                  type="text"
                  value={draft.vehicle.refNo}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      vehicle: { ...prev.vehicle, refNo: e.target.value },
                    }))
                  }
                  className="w-full h-11 md:h-10 px-3 text-xs sm:text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                />
              </div>
            </div>
          </section>

          {/* Step 2: Spare Parts Details */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                  2. A. Spare Parts Details
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Searches <strong className="font-medium text-slate-700">{activeBranchPreset.stockSourceLabel}</strong> first (Col G: F/L only · Col E: PTS · Col M: Offer for F only), then falls back to <strong className="font-medium text-slate-700">Alternative Code</strong> (Col Q / T).
                  {activeModelItemCodes && activeModelItemCodes.size > 0 && draft.vehicle.model.trim() && (
                    <span className="ml-1.5 text-emerald-700 font-medium">
                      · Showing {draft.vehicle.model.trim()} items first
                    </span>
                  )}
                </p>
              </div>
            </div>

            {/* Fast Add Bar */}
            <div className="grid grid-cols-1 md:grid-cols-[1fr_110px_auto] gap-2.5 items-end">
              <div ref={partBoxRef} className="relative">
                <label
                  htmlFor="estimate-part-search"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Item Code or Description
                </label>
                <div className="relative">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    ref={partInputRef}
                    id="estimate-part-search"
                    type="text"
                    value={partQuery}
                    onFocus={() => {
                      if (partQuery.trim()) setPartDropdownOpen(true);
                    }}
                    onChange={(e) => {
                      setPartQuery(e.target.value);
                      setSelectedCatalogItem(null);
                      setActivePartIdx(0);
                      setUserNavigatedParts(false);
                      setShowManualPart(false);
                      setPartDropdownOpen(Boolean(e.target.value.trim()));
                      if (partNotice) setPartNotice(null);
                    }}
                    onKeyDown={(e) => {
                      if (partDropdownOpen && groupedPartMatches.flat.length > 0) {
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          setUserNavigatedParts(true);
                          setActivePartIdx((i) =>
                            Math.min(i + 1, groupedPartMatches.flat.length - 1)
                          );
                          return;
                        }
                        if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          setUserNavigatedParts(true);
                          setActivePartIdx((i) => Math.max(i - 1, 0));
                          return;
                        }
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (userNavigatedParts) {
                            const pick =
                              groupedPartMatches.flat[activePartIdx] ?? groupedPartMatches.flat[0];
                            if (pick) {
                              appendPartFromCatalog(pick, Number.parseFloat(partQty) || 1);
                            }
                          } else {
                            handleQuickAddPart();
                          }
                          return;
                        }
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                        handleQuickAddPart();
                      }
                    }}
                    placeholder="Type Item Code (e.g. 269126205451, TMGO...) or name"
                    autoComplete="off"
                    className="w-full h-11 md:h-10 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  />
                </div>

                {partDropdownOpen && groupedPartMatches.flat.length > 0 && (
                  <div className="absolute z-30 left-0 right-0 mt-1 max-h-96 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg">
                    {(groupedPartMatches.branchF.length > 0 ||
                      groupedPartMatches.branchL.length > 0) && (
                      <div>
                        <div className="sticky top-0 z-10 px-3 py-2 bg-slate-900 text-white text-[11px] font-semibold flex items-center justify-between gap-2">
                          <span>
                            {activeBranchPreset.label} · {activeBranchPreset.stockSourceLabel}
                          </span>
                          <span className="font-mono text-slate-300 font-normal">
                            {groupedPartMatches.branchF.length} F · {groupedPartMatches.branchL.length} L
                          </span>
                        </div>

                        {groupedPartMatches.branchF.length > 0 && (
                          <div>
                            <div className="px-3 py-1 bg-blue-50 border-y border-blue-100 text-[11px] font-semibold text-[#1e40af]">
                              F-Type (Col E PTS · Col M Offer)
                            </div>
                            <div className="divide-y divide-slate-100">
                              {groupedPartMatches.branchF.map((item, idx) => {
                                const flatIdx = idx;
                                return (
                                  <PartSearchOptionRow
                                    key={`bf_${item.normalizedCode}_${item.flType}_${idx}`}
                                    item={item}
                                    active={flatIdx === activePartIdx}
                                    modelMatch={isModelMatchedItem(item, activeModelItemCodes)}
                                    onSelect={() =>
                                      appendPartFromCatalog(item, Number.parseFloat(partQty) || 1)
                                    }
                                  />
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {groupedPartMatches.branchL.length > 0 && (
                          <div>
                            <div className="px-3 py-1 bg-amber-50 border-y border-amber-100 text-[11px] font-semibold text-amber-900">
                              L-Type (Col E PTS Only · No Offer)
                            </div>
                            <div className="divide-y divide-slate-100">
                              {groupedPartMatches.branchL.map((item, idx) => {
                                const flatIdx = groupedPartMatches.branchF.length + idx;
                                return (
                                  <PartSearchOptionRow
                                    key={`bl_${item.normalizedCode}_${item.flType}_${idx}`}
                                    item={item}
                                    active={flatIdx === activePartIdx}
                                    modelMatch={isModelMatchedItem(item, activeModelItemCodes)}
                                    onSelect={() =>
                                      appendPartFromCatalog(item, Number.parseFloat(partQty) || 1)
                                    }
                                  />
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {groupedPartMatches.altMatches.length > 0 && (
                      <div>
                        <div className="sticky top-0 z-10 px-3 py-2 bg-slate-100 border-t border-slate-200 text-slate-800 text-[11px] font-semibold flex items-center justify-between gap-2">
                          <span>
                            {groupedPartMatches.branchF.length > 0 ||
                            groupedPartMatches.branchL.length > 0
                              ? 'Alternative Code (Fallback · Col Q / T)'
                              : 'Alternative Code (Not in Branch Stock · Col Q / T)'}
                          </span>
                          <span className="font-mono text-slate-500 font-normal">
                            {groupedPartMatches.altMatches.length}
                          </span>
                        </div>
                        <div className="divide-y divide-slate-100">
                          {groupedPartMatches.altMatches.map((item, idx) => {
                            const flatIdx =
                              groupedPartMatches.branchF.length +
                              groupedPartMatches.branchL.length +
                              idx;
                            return (
                              <PartSearchOptionRow
                                key={`alt_${item.normalizedCode}_${idx}`}
                                item={item}
                                active={flatIdx === activePartIdx}
                                modelMatch={isModelMatchedItem(item, activeModelItemCodes)}
                                onSelect={() =>
                                  appendPartFromCatalog(item, Number.parseFloat(partQty) || 1)
                                }
                              />
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <label className="block">
                <span className="block text-xs font-medium text-slate-700 mb-1">Qty</span>
                <input
                  type="number"
                  min={0.1}
                  step="any"
                  inputMode="decimal"
                  value={partQty}
                  onChange={(e) => setPartQty(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleQuickAddPart();
                    }
                  }}
                  className="w-full h-11 md:h-10 px-3 text-sm font-mono tabular-nums text-center bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                />
              </label>

              <button
                type="button"
                onClick={handleQuickAddPart}
                className="inline-flex items-center justify-center gap-1.5 h-11 md:h-10 px-5 text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add Part
              </button>
            </div>

            {partNotice && (
              <div className="text-xs text-slate-600">{partNotice}</div>
            )}

            {/* Inline Manual Part Fallback */}
            {showManualPart && (
              <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-lg space-y-3">
                <div className="text-xs font-semibold text-amber-900">
                  Manual Item Entry for <span className="font-mono">{partQuery.trim()}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <input
                    type="text"
                    value={manualDesc}
                    onChange={(e) => setManualDesc(e.target.value)}
                    placeholder="Description"
                    className="sm:col-span-2 h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  />
                  <input
                    type="number"
                    min={0}
                    step="any"
                    inputMode="decimal"
                    value={manualPrice}
                    onChange={(e) => setManualPrice(e.target.value)}
                    placeholder="Price (Incl. VAT)"
                    className="h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  />
                  <select
                    value={manualType}
                    onChange={(e) => setManualType(e.target.value as 'F' | 'L' | 'LUB')}
                    className="h-10 px-2.5 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  >
                    <option value="F">F-Type (15% VAT)</option>
                    <option value="L">L-Type (7.5% VAT)</option>
                    <option value="LUB">Lubricant (15% VAT)</option>
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleAddManualPart}
                    className="h-9 px-4 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] cursor-pointer"
                  >
                    Add Manual Item
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowManualPart(false)}
                    className="h-9 px-3 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Empty State */}
            {totals.groupedParts.length === 0 ? (
              <div className="py-8 px-4 text-center border border-dashed border-slate-200 rounded-lg text-xs sm:text-sm text-slate-500">
                No spare parts added yet. Type an Item Code above and press Enter to add your first item.
              </div>
            ) : (
              <>
                {/* Desktop Editable Grouped Table */}
                <div className="hidden lg:block overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                        <th className="py-2.5 px-2 text-center w-9">SL</th>
                        <th className="py-2.5 px-2 text-left w-32">Part No</th>
                        <th className="py-2.5 px-2 text-left">Description &amp; Group</th>
                        <th className="py-2.5 px-2 text-center w-20">Unit</th>
                        <th className="py-2.5 px-2 text-center w-20">Status</th>
                        <th className="py-2.5 px-2 text-center w-16">Qty</th>
                        <th className="py-2.5 px-2 text-right w-24">Price (Incl.)</th>
                        <th className="py-2.5 px-2 text-center w-24">VAT Rate</th>
                        <th className="py-2.5 px-2 text-right w-20">W/O VAT</th>
                        <th className="py-2.5 px-2 text-center w-16">Dis %</th>
                        <th className="py-2.5 px-2 text-right w-18">VAT Amt</th>
                        <th className="py-2.5 px-2 text-right w-24">Total (Incl.)</th>
                        <th className="py-2.5 px-1.5 w-9" aria-label="Remove" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {totals.groupedParts.map((group) => (
                        <EditableGroupRows
                          key={group.groupName}
                          group={group}
                          onUpdate={updatePartLine}
                          onRemove={removePartLine}
                        />
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50 border-t-2 border-slate-200 font-bold text-slate-900 tabular-nums">
                        <td colSpan={5} className="py-2.5 px-3 text-right">
                          Parts Total
                        </td>
                        <td className="py-2.5 px-2 text-center">{fmtSmartQty(totals.totalPartsQty)}</td>
                        <td className="py-2.5 px-2 text-right">&nbsp;</td>
                        <td className="py-2.5 px-2 text-center">&nbsp;</td>
                        <td className="py-2.5 px-2 text-right">{fmtInt(totals.partsWoVat)}</td>
                        <td className="py-2.5 px-2 text-right text-slate-600">
                          {totals.partsDisAmt > 0 ? `-${fmtSmartDis(totals.partsDisAmt)}` : '0'}
                        </td>
                        <td className="py-2.5 px-2 text-right">{fmtInt(totals.partsVat)}</td>
                        <td className="py-2.5 px-2 text-right text-[#1e40af]">
                          ৳{fmtDec2(totals.partsInclVat)}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Mobile Touch-Friendly Grouped Cards */}
                <div className="lg:hidden space-y-4">
                  {totals.groupedParts.map((group) => (
                    <div key={group.groupName} className="space-y-2">
                      <div className="flex items-baseline justify-between px-1">
                        <span className="text-xs font-bold text-slate-900">{group.groupName}</span>
                        <span className="text-xs font-mono tabular-nums text-slate-600">
                          Sub: ৳{fmtDec2(group.amountInclVat)}
                        </span>
                      </div>
                      <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white overflow-hidden">
                        {group.lines.map((line) => (
                          <div key={line.id} className="p-3.5 space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-bold font-mono text-slate-900">
                                  #{line.sl} · {line.partNo}
                                </div>
                                <div className="text-xs text-slate-700 mt-0.5 leading-snug">
                                  {line.description}
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap gap-x-1.5 tabular-nums">
                                  <span
                                    className={
                                      line.offerStatus === 'Offer'
                                        ? 'font-semibold text-emerald-700'
                                        : 'text-slate-600'
                                    }
                                  >
                                    {line.offerStatus}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>W/O VAT ৳{fmtInt(line.unitPriceWoVat)}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>VAT ৳{fmtInt(line.totalVat)}</span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => removePartLine(line.id)}
                                aria-label={`Remove ${line.partNo}`}
                                className="w-9 h-9 inline-flex items-center justify-center text-slate-400 hover:text-red-600 rounded-lg shrink-0 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </div>

                            <div className="grid grid-cols-3 gap-2">
                              <label className="block">
                                <span className="text-[10px] font-medium text-slate-500">Qty</span>
                                <input
                                  type="number"
                                  min={0.1}
                                  step="any"
                                  inputMode="decimal"
                                  value={line.qty}
                                  onChange={(e) =>
                                    updatePartLine(line.id, {
                                      qty: Math.max(0, Number.parseFloat(e.target.value) || 0),
                                    })
                                  }
                                  className="w-full h-10 px-2 text-sm font-mono tabular-nums text-center border border-slate-300 rounded-lg"
                                />
                              </label>
                              <label className="block">
                                <span className="text-[10px] font-medium text-slate-500">Price (Incl.)</span>
                                <input
                                  type="number"
                                  min={0}
                                  step="any"
                                  inputMode="decimal"
                                  value={line.priceInclVat}
                                  onChange={(e) =>
                                    updatePartLine(line.id, {
                                      priceInclVat: Math.max(0, Number.parseFloat(e.target.value) || 0),
                                    })
                                  }
                                  className="w-full h-10 px-2 text-sm font-mono tabular-nums text-right border border-slate-300 rounded-lg"
                                />
                              </label>
                              <label className="block">
                                <span className="text-[10px] font-medium text-slate-500">Dis %</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  step="any"
                                  inputMode="decimal"
                                  value={line.discountPct}
                                  onChange={(e) =>
                                    updatePartLine(line.id, {
                                      discountPct: Math.min(
                                        100,
                                        Math.max(0, Number.parseFloat(e.target.value) || 0)
                                      ),
                                    })
                                  }
                                  className="w-full h-10 px-2 text-sm font-mono tabular-nums text-center border border-slate-300 rounded-lg"
                                />
                              </label>
                            </div>

                            <div className="grid grid-cols-3 gap-2 items-end">
                              <select
                                value={line.unitType}
                                onChange={(e) =>
                                  updatePartLine(line.id, {
                                    unitType: e.target.value as EstimateUnitType,
                                  })
                                }
                                aria-label="Unit Type"
                                className="h-9 px-2 text-xs bg-white border border-slate-200 rounded-lg"
                              >
                                {ESTIMATE_UNIT_TYPES.map((u) => (
                                  <option key={u} value={u}>
                                    {u}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={String(line.vatRate)}
                                onChange={(e) =>
                                  updatePartLine(line.id, {
                                    vatRate: Number.parseFloat(e.target.value),
                                  })
                                }
                                aria-label="VAT Rate"
                                className="h-9 px-2 text-xs bg-white border border-slate-200 rounded-lg"
                              >
                                <option value="0.15">15% (F/Lub)</option>
                                <option value="0.075">7.5% (L)</option>
                              </select>
                              <div className="text-right font-mono tabular-nums text-sm font-bold text-[#1e40af] pb-1">
                                ৳{fmtDec2(line.amountInclVat)}
                              </div>
                            </div>

                            <select
                              value={line.groupName}
                              onChange={(e) =>
                                updatePartLine(line.id, {
                                  groupName: e.target.value as EstimateItemGroup,
                                })
                              }
                              aria-label="Item Group"
                              className="w-full h-9 px-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                            >
                              {ESTIMATE_ITEM_GROUPS.map((g) => (
                                <option key={g} value={g}>
                                  {g}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

          {/* Step 3: Labour Charge Details */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                3. B. Labour Charge Details
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Enter job description &amp; rate (W/O VAT). Labour VAT 10% is calculated automatically.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[1fr_160px_auto] gap-2.5 items-end">
              <label className="block">
                <span className="block text-xs font-medium text-slate-700 mb-1">Job Description</span>
                <input
                  ref={labourDescRef}
                  type="text"
                  value={labourDesc}
                  onChange={(e) => setLabourDesc(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddLabour();
                    }
                  }}
                  placeholder="e.g. Dismantling and reassembling gear box..."
                  className="w-full h-11 md:h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-700 mb-1">
                  Rate (W/O VAT)
                </span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  inputMode="decimal"
                  value={labourRate}
                  onChange={(e) => setLabourRate(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddLabour();
                    }
                  }}
                  placeholder="0"
                  className="w-full h-11 md:h-10 px-3 text-sm font-mono tabular-nums text-right bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                />
              </label>

              <button
                type="button"
                onClick={handleAddLabour}
                className="inline-flex items-center justify-center gap-1.5 h-11 md:h-10 px-5 text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add Labour
              </button>
            </div>

            {draft.labour.length > 0 && (
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 overflow-hidden">
                {draft.labour.map((l, idx) => (
                  <div
                    key={l.id}
                    className="p-3 flex flex-col sm:flex-row sm:items-center gap-2.5 bg-white"
                  >
                    <span className="text-xs font-mono text-slate-500 w-6 shrink-0">
                      {idx + 1}.
                    </span>
                    <input
                      type="text"
                      value={l.description}
                      onChange={(e) => updateLabourLine(l.id, { description: e.target.value })}
                      className="flex-1 h-10 px-2.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1e40af]"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        inputMode="decimal"
                        value={l.price}
                        onChange={(e) =>
                          updateLabourLine(l.id, {
                            price: Math.max(0, Number.parseFloat(e.target.value) || 0),
                          })
                        }
                        aria-label="Labour rate"
                        className="w-28 h-10 px-2.5 text-sm font-mono tabular-nums text-right bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#1e40af]"
                      />
                      <button
                        type="button"
                        onClick={() => removeLabourLine(l.id)}
                        aria-label="Remove labour line"
                        className="w-9 h-9 inline-flex items-center justify-center text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
                <div className="px-4 py-2.5 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-800 tabular-nums">
                  <span>Labour Total: ৳{fmtInt(totals.labourTotal)}</span>
                  <span>Labour VAT (10%): ৳{fmtInt(totals.labourVat)}</span>
                  <span className="text-[#1e40af]">
                    Incl. VAT: ৳{fmtInt(totals.labourInclVat)}
                  </span>
                </div>
              </div>
            )}
          </section>

          {/* Step 4: Remarks, Optional Signatory & Final Summary */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                  4. Remarks &amp; Signatory (Optional)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Name, ID &amp; Desig start blank — fill them only if you want them printed.
                </p>
              </div>

              <label className="block">
                <span className="block text-xs font-medium text-slate-700 mb-1">Remarks</span>
                <textarea
                  rows={2}
                  value={draft.remarks}
                  onChange={(e) => setDraft((prev) => ({ ...prev, remarks: e.target.value }))}
                  placeholder="Optional note on the quotation..."
                  className="w-full p-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className="block text-xs font-medium text-slate-700 mb-1">Name</span>
                  <input
                    type="text"
                    value={draft.signatory.name}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        signatory: { ...prev.signatory, name: e.target.value },
                      }))
                    }
                    placeholder="Blank"
                    className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  />
                </label>
                <label className="block">
                  <span className="block text-xs font-medium text-slate-700 mb-1">ID</span>
                  <input
                    type="text"
                    value={draft.signatory.id}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        signatory: { ...prev.signatory, id: e.target.value },
                      }))
                    }
                    placeholder="Blank"
                    className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  />
                </label>
                <label className="block">
                  <span className="block text-xs font-medium text-slate-700 mb-1">Desig</span>
                  <input
                    type="text"
                    value={draft.signatory.desig}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        signatory: { ...prev.signatory, desig: e.target.value },
                      }))
                    }
                    placeholder="Blank"
                    className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  />
                </label>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2.5 text-sm">
                <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                  Quotation Summary
                </h2>
                <div className="divide-y divide-slate-100 text-xs sm:text-sm tabular-nums">
                  <div className="py-1.5 flex items-center justify-between gap-2">
                    <span className="text-slate-600">Total W/O VAT (Parts, Labour, Lub)</span>
                    <span className="font-mono font-semibold text-slate-900">
                      ৳{fmtInt(totals.grandTotalWoVat)}
                    </span>
                  </div>
                  <div className="py-1.5 flex items-center justify-between gap-2">
                    <span className="text-slate-600">Total Discount</span>
                    <span className="font-mono font-semibold text-slate-900">
                      ৳{fmtInt(totals.grandTotalDiscount)}
                    </span>
                  </div>
                  <div className="py-1.5 flex items-center justify-between gap-2">
                    <span className="text-slate-600">Parts VAT (F/Lub 15% · L 7.5%)</span>
                    <span className="font-mono font-semibold text-slate-900">
                      ৳{fmtInt(totals.partsVat)}
                    </span>
                  </div>
                  <div className="py-1.5 flex items-center justify-between gap-2">
                    <span className="text-slate-600">Labour VAT (10%)</span>
                    <span className="font-mono font-semibold text-slate-900">
                      ৳{fmtInt(totals.labourVat)}
                    </span>
                  </div>
                  <div className="pt-2.5 flex items-center justify-between gap-2 text-base font-bold text-slate-900">
                    <span>Final Quotation Amt</span>
                    <span className="font-mono text-[#1e40af]">
                      ৳{fmtInt(totals.finalQuotationAmt)}
                    </span>
                  </div>
                </div>
                <div className="pt-2 text-xs text-slate-600 leading-relaxed">
                  <span className="font-semibold text-slate-800">In-Word:</span> {totals.inWords}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setViewMode('preview')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-11 px-4 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  <Eye className="w-4 h-4" aria-hidden="true" />
                  Preview A4
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-11 px-4 text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] cursor-pointer"
                >
                  <Printer className="w-4 h-4" aria-hidden="true" />
                  Print A4
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Mobile Compact Bottom Bar (<= 60px) */}
      <div className="no-print md:hidden fixed bottom-0 inset-x-0 z-20 bg-white border-t border-slate-200 px-4 py-2 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] font-medium text-slate-500">Final Quotation</div>
          <div className="text-base font-bold font-mono tabular-nums text-slate-900 leading-tight">
            ৳{fmtInt(totals.finalQuotationAmt)}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setViewMode((m) => (m === 'preview' ? 'edit' : 'preview'))}
            className="h-9 px-3 text-xs font-medium text-slate-800 bg-slate-100 rounded-lg cursor-pointer"
          >
            {viewMode === 'preview' ? 'Edit' : 'Preview'}
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-white bg-[#1e40af] rounded-lg cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Print A4
          </button>
        </div>
      </div>

      {/* Dedicated Hidden A4 Print Layer (always active on window.print()) */}
      <EstimatePrintSheet
        branch={draft.branch}
        vehicle={draft.vehicle}
        totals={totals}
        labour={draft.labour}
        remarks={draft.remarks}
        signatory={draft.signatory}
      />
    </div>
  );
}

function EditableGroupRows({
  group,
  onUpdate,
  onRemove,
}: {
  group: ReturnType<typeof computeEstimateTotals>['groupedParts'][number];
  onUpdate: (id: string, updates: Partial<EstimatePartLine>) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <>
      <tr className="bg-slate-50/80">
        <td colSpan={13} className="py-1.5 px-3 text-xs font-bold text-slate-800">
          {group.groupName}
        </td>
      </tr>
      {group.lines.map((line) => (
        <tr key={line.id} className="hover:bg-slate-50/60">
          <td className="py-2 px-2 text-center font-mono tabular-nums text-slate-500">
            {line.sl}
          </td>
          <td className="py-2 px-2 font-mono text-[11px] font-semibold text-slate-900">
            {line.partNo}
          </td>
          <td className="py-2 px-2 space-y-1">
            <input
              type="text"
              value={line.description}
              onChange={(e) => onUpdate(line.id, { description: e.target.value })}
              aria-label="Description"
              className="w-full h-7 px-1.5 text-xs bg-transparent border border-transparent hover:border-slate-300 focus:border-[#1e40af] focus:bg-white rounded focus:outline-none"
            />
            <select
              value={line.groupName}
              onChange={(e) =>
                onUpdate(line.id, { groupName: e.target.value as EstimateItemGroup })
              }
              aria-label="Group"
              className="h-6 px-1 text-[11px] text-slate-500 bg-transparent border border-transparent hover:border-slate-200 rounded focus:outline-none"
            >
              {ESTIMATE_ITEM_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </td>
          <td className="py-2 px-1 text-center">
            <select
              value={line.unitType}
              onChange={(e) =>
                onUpdate(line.id, { unitType: e.target.value as EstimateUnitType })
              }
              aria-label="Unit Type"
              className="h-7 px-1 text-xs bg-white border border-slate-200 rounded focus:outline-none focus:border-[#1e40af]"
            >
              {ESTIMATE_UNIT_TYPES.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </td>
          <td className="py-2 px-1 text-center">
            <span
              className={`text-[11px] font-semibold ${
                line.offerStatus === 'Offer' ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              {line.offerStatus}
            </span>
          </td>
          <td className="py-2 px-1 text-center">
            <input
              type="number"
              min={0.1}
              step="any"
              value={line.qty}
              onChange={(e) =>
                onUpdate(line.id, {
                  qty: Math.max(0, Number.parseFloat(e.target.value) || 0),
                })
              }
              aria-label="Quantity"
              className="w-14 h-7 px-1 text-xs font-mono tabular-nums text-center bg-white border border-slate-200 rounded focus:outline-none focus:border-[#1e40af]"
            />
          </td>
          <td className="py-2 px-1 text-right">
            <input
              type="number"
              min={0}
              step="any"
              value={line.priceInclVat}
              onChange={(e) =>
                onUpdate(line.id, {
                  priceInclVat: Math.max(0, Number.parseFloat(e.target.value) || 0),
                })
              }
              aria-label="Unit Price Incl VAT"
              className="w-20 h-7 px-1.5 text-xs font-mono tabular-nums text-right bg-white border border-slate-200 rounded focus:outline-none focus:border-[#1e40af]"
            />
          </td>
          <td className="py-2 px-1 text-center">
            <select
              value={String(line.vatRate)}
              onChange={(e) =>
                onUpdate(line.id, { vatRate: Number.parseFloat(e.target.value) })
              }
              title={getVatLabel(line.vatRate)}
              aria-label="VAT Rate"
              className="h-7 px-1 text-[11px] bg-white border border-slate-200 rounded focus:outline-none focus:border-[#1e40af]"
            >
              <option value="0.15">15%</option>
              <option value="0.075">7.5%</option>
            </select>
          </td>
          <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-700">
            {fmtInt(line.totalPriceWoVat)}
          </td>
          <td className="py-2 px-1 text-center">
            <input
              type="number"
              min={0}
              max={100}
              step="any"
              value={line.discountPct}
              onChange={(e) =>
                onUpdate(line.id, {
                  discountPct: Math.min(100, Math.max(0, Number.parseFloat(e.target.value) || 0)),
                })
              }
              aria-label="Discount percent"
              className="w-12 h-7 px-1 text-xs font-mono tabular-nums text-center bg-white border border-slate-200 rounded focus:outline-none focus:border-[#1e40af]"
            />
          </td>
          <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-700">
            {fmtInt(line.totalVat)}
          </td>
          <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-slate-900">
            {fmtDec2(line.amountInclVat)}
          </td>
          <td className="py-2 px-1 text-center">
            <button
              type="button"
              onClick={() => onRemove(line.id)}
              aria-label={`Remove ${line.partNo}`}
              className="w-7 h-7 inline-flex items-center justify-center text-slate-400 hover:text-red-600 rounded cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </td>
        </tr>
      ))}
      <tr className="bg-slate-50/40 text-xs font-semibold text-slate-700 tabular-nums">
        <td colSpan={5} className="py-1.5 px-3 text-right">
          Sub Total ({group.groupName})
        </td>
        <td className="py-1.5 px-2 text-center">{fmtSmartQty(group.qty)}</td>
        <td colSpan={2} />
        <td className="py-1.5 px-2 text-right">{fmtInt(group.totalPriceWoVat)}</td>
        <td className="py-1.5 px-2 text-right text-slate-500">
          {group.totalDisAmt > 0 ? `-${fmtSmartDis(group.totalDisAmt)}` : '0'}
        </td>
        <td className="py-1.5 px-2 text-right">{fmtInt(group.totalVat)}</td>
        <td className="py-1.5 px-2 text-right text-slate-900">{fmtDec2(group.amountInclVat)}</td>
        <td />
      </tr>
    </>
  );
}

function PartSearchOptionRow({
  item,
  active,
  modelMatch,
  onSelect,
}: {
  item: AlternativeCodeEntry;
  active: boolean;
  modelMatch?: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full text-left px-3 py-2.5 transition-colors cursor-pointer ${
        active ? 'bg-blue-50' : modelMatch ? 'bg-emerald-50/40 hover:bg-emerald-50/70' : 'hover:bg-slate-50'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold font-mono text-slate-900">
          {item.itemCode}
          {item.flType && (
            <span
              className={`ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold align-middle ${
                item.flType === 'F'
                  ? 'bg-blue-100 text-[#1e40af]'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {item.flType}
            </span>
          )}
          {modelMatch && (
            <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold font-sans align-middle bg-emerald-100 text-emerald-800">
              Model
            </span>
          )}
          {item.altCode && item.altCode !== item.itemCode && (
            <span className="font-normal text-slate-400 ml-1.5">Alt: {item.altCode}</span>
          )}
        </span>
        <span className="text-xs font-bold font-mono tabular-nums text-[#1e40af] shrink-0">
          {item.activePriceInclVat > 0 ? `৳${fmtInt(item.activePriceInclVat)}` : 'No price'}
        </span>
      </div>
      <div className="text-xs text-slate-700 truncate mt-0.5">{item.description || '—'}</div>
      <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5 tabular-nums">
        {item.source === 'branch_stock' && (
          <>
            <span className="font-medium text-slate-700">
              Stock {fmtSmartQty(item.stockQty ?? 0)}
            </span>
            <span aria-hidden="true">·</span>
          </>
        )}
        <span>{item.itemGroup}</span>
        <span aria-hidden="true">·</span>
        <span>{item.unitType}</span>
        <span aria-hidden="true">·</span>
        <span
          className={
            item.offerStatus === 'Offer' ? 'font-semibold text-emerald-700' : 'text-slate-600'
          }
        >
          {item.offerStatus}
        </span>
        <span aria-hidden="true">·</span>
        <span>VAT {item.vatRate === 0.075 ? '7.5%' : '15%'}</span>
        {item.source === 'branch_stock' &&
          item.offerStatus === 'Offer' &&
          item.ptsPrice > 0 &&
          item.ptsPrice !== item.activePriceInclVat && (
            <>
              <span aria-hidden="true">·</span>
              <span className="line-through text-slate-400">PTS ৳{fmtInt(item.ptsPrice)}</span>
            </>
          )}
      </div>
    </button>
  );
}
