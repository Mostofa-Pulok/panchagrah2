import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Eye,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
  Printer,
  ReceiptText,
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
  IN_HOUSE_DEFAULT_ADDRESS,
  IN_HOUSE_DEFAULT_SUBJECT,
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
  getModelMatchSets,
  getTodayIsoDate,
  getVatLabel,
  isValidEstimateChassisNo,
  isValidEstimateVehReg,
  loadEstimateDraft,
  normalizeVehRegSearchKey,
  numberToTakaWords,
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
  type EstimateServiceMode,
  type EstimateUnitType,
  type ParsedAlternativeCode,
  type ParsedBranchEstimateStock,
  type ParsedModelPartsMap,
} from '../utils/estimateEngine';
import {
  PCBU_TIER_SHORT_LABELS,
  getPcbuModelMatch,
  getPcbuRateForTier,
  matchPcbuLabourForPart,
  normalizeLabourKey,
  type ParsedPcbuData,
} from '../utils/pcbuEngine';
import { EstimatePrintSheet } from './EstimatePrintSheet';
import { LabourBillPrintSheet } from './LabourBillPrintSheet';
import { exportEstimateToExcel } from '../utils/estimateExcelExport';

interface EstimateDashboardProps {
  parsedAlternativeCode: ParsedAlternativeCode | null;
  parsedModelParts: ParsedModelPartsMap | null;
  parsedPcbu: ParsedPcbuData | null;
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
  parsedPcbu,
  parsedCurrentStock,
  panchagarhBranchStock,
  tongiBranchStock,
  parsedIssues,
  parsedOpenJobCards,
  tongiOpenJobCards,
  onOpenSetup,
}: EstimateDashboardProps) {
  const [draft, setDraft] = useState<EstimateDraftState>(() => loadEstimateDraft());
  const [viewMode, setViewMode] = useState<'edit' | 'preview' | 'labour_bill'>('edit');
  const [confirmReset, setConfirmReset] = useState(false);
  const [isImportingPdf, setIsImportingPdf] = useState(false);
  const [pdfNotice, setPdfNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  // Vehicle, Chassis & Model lookup autocomplete state
  const [vehicleDropdownOpen, setVehicleDropdownOpen] = useState(false);
  const [chassisDropdownOpen, setChassisDropdownOpen] = useState(false);
  const [modelDropdownOpen, setModelDropdownOpen] = useState(false);
  const [modelSearchActive, setModelSearchActive] = useState(false);
  const vehicleBoxRef = useRef<HTMLDivElement | null>(null);
  const chassisBoxRef = useRef<HTMLDivElement | null>(null);
  const modelBoxRef = useRef<HTMLDivElement | null>(null);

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
  const [autoAddPcbuLabour, setAutoAddPcbuLabour] = useState(true);
  const [pcbuLabourGroupFilter, setPcbuLabourGroupFilter] = useState('ALL');
  const [pcbuLabourQuery, setPcbuLabourQuery] = useState('');
  const [showPcbuGeneralService, setShowPcbuGeneralService] = useState(false);
  const [showPcbuLabourChart, setShowPcbuLabourChart] = useState(false);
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
      if (modelBoxRef.current && !modelBoxRef.current.contains(e.target as Node)) {
        setModelDropdownOpen(false);
        setModelSearchActive(false);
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

  const serviceMode: EstimateServiceMode = draft.serviceMode === 'in_house' ? 'in_house' : 'paid';
  const isInHouse = serviceMode === 'in_house';
  const inHouseFinalAmt = totals.partsInclVat + totals.labourAfterDis;
  const displayFinalAmt = isInHouse ? inHouseFinalAmt : totals.finalQuotationAmt;
  const displayInWords = isInHouse
    ? numberToTakaWords(Math.round(inHouseFinalAmt))
    : totals.inWords;

  const getEffectiveItemPricing = (
    item: AlternativeCodeEntry,
    mode: EstimateServiceMode = serviceMode
  ): { price: number; offerStatus: 'Offer' | 'No Offer' } => {
    if (mode === 'in_house') {
      const pts =
        item.ptsPrice > 0 ? item.ptsPrice : item.mrp > 0 ? item.mrp : item.activePriceInclVat;
      return { price: pts, offerStatus: 'No Offer' };
    }
    return { price: item.activePriceInclVat, offerStatus: item.offerStatus };
  };

  const applyServiceModeToDraft = (
    prev: EstimateDraftState,
    mode: EstimateServiceMode
  ): EstimateDraftState => {
    const nextParts = prev.parts.map((p) => {
      if (mode === 'in_house') {
        const pts = p.ptsPriceInclVat > 0 ? p.ptsPriceInclVat : p.priceInclVat;
        return { ...p, priceInclVat: pts, offerStatus: 'No Offer' as const };
      }
      const restored =
        p.offerPriceInclVat > 0
          ? p.offerPriceInclVat
          : p.ptsPriceInclVat > 0
            ? p.ptsPriceInclVat
            : p.priceInclVat;
      return {
        ...p,
        priceInclVat: restored,
        offerStatus: (p.offerPriceInclVat > 0 ? 'Offer' : 'No Offer') as 'Offer' | 'No Offer',
      };
    });
    const nextLabour = prev.labour.map((l) => ({
      ...l,
      discountPct: mode === 'in_house' ? 40 : 0,
    }));
    const currentAddress = prev.vehicle.address.trim();
    const nextAddress =
      mode === 'in_house'
        ? currentAddress || IN_HOUSE_DEFAULT_ADDRESS
        : currentAddress === IN_HOUSE_DEFAULT_ADDRESS
          ? ''
          : prev.vehicle.address;
    return {
      ...prev,
      serviceMode: mode,
      vehicle: {
        ...prev.vehicle,
        address: nextAddress,
      },
      parts: nextParts,
      labour: nextLabour,
    };
  };

  const handleSetServiceMode = (mode: EstimateServiceMode) => {
    setDraft((prev) => applyServiceModeToDraft(prev, mode));
    if (mode !== 'in_house' && viewMode === 'labour_bill') {
      setViewMode('edit');
    }
  };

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

  const allModelOptions = useMemo(() => {
    const excludedKeys = new Set(['UNSPECIFIED', 'FT45', 'ALT4000']);
    const byKey = new Map<string, string>();
    if (parsedModelParts) {
      for (const m of parsedModelParts.rawModels) {
        if (!excludedKeys.has(m.key) && !byKey.has(m.key)) {
          byKey.set(m.key, m.label);
        }
      }
    }
    if (parsedPcbu) {
      for (const m of parsedPcbu.rawModels) {
        if (!excludedKeys.has(m.key) && !byKey.has(m.key)) {
          byKey.set(m.key, m.label);
        }
      }
    }
    return Array.from(byKey.entries())
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }));
  }, [parsedModelParts, parsedPcbu]);

  const matchingModelOptions = useMemo(() => {
    if (!modelSearchActive) return allModelOptions;
    const raw = draft.vehicle.model.trim().toLowerCase();
    if (!raw) return allModelOptions;
    const compactQ = raw.replace(/[^a-z0-9]+/g, '');
    return allModelOptions.filter((m) => {
      const labelLower = m.label.toLowerCase();
      return labelLower.includes(raw) || (compactQ.length >= 2 && m.key.toLowerCase().includes(compactQ));
    });
  }, [allModelOptions, draft.vehicle.model, modelSearchActive]);

  const handleClearVehicleInfo = () => {
    setDraft((prev) =>
      applyServiceModeToDraft(
        {
          ...prev,
          vehicle: {
            ...prev.vehicle,
            vehRegNo: '',
            customerName: '',
            address: '',
            chassisNo: '',
            runningKm: '',
            model: '',
            subject: '',
            billDate: getTodayIsoDate(),
            jobCardNo: '',
          },
        },
        'paid'
      )
    );
    setVehicleDropdownOpen(false);
    setChassisDropdownOpen(false);
    setModelDropdownOpen(false);
    setModelSearchActive(false);
    setShowPcbuGeneralService(false);
    setShowPcbuLabourChart(false);
  };

  const modelMatchSets = useMemo(
    () => getModelMatchSets(parsedModelParts, draft.vehicle.model),
    [parsedModelParts, draft.vehicle.model]
  );

  const pcbuMatch = useMemo(
    () => getPcbuModelMatch(parsedPcbu, draft.vehicle.model),
    [parsedPcbu, draft.vehicle.model]
  );

  const effectiveExactModelCodes = useMemo(() => {
    if (!pcbuMatch.itemCodes && !modelMatchSets.exactCodes) return null;
    const merged = new Set<string>();
    if (pcbuMatch.itemCodes) {
      for (const c of pcbuMatch.itemCodes) merged.add(c);
    }
    if (modelMatchSets.exactCodes) {
      for (const c of modelMatchSets.exactCodes) merged.add(c);
    }
    return merged.size > 0 ? merged : null;
  }, [pcbuMatch.itemCodes, modelMatchSets.exactCodes]);

  const isPcbuMatchedItem = (item: AlternativeCodeEntry): boolean => {
    if (!pcbuMatch.itemCodes || pcbuMatch.itemCodes.size === 0) return false;
    if (item.normalizedCode && pcbuMatch.itemCodes.has(item.normalizedCode)) return true;
    if (item.normalizedAltCode && pcbuMatch.itemCodes.has(item.normalizedAltCode)) return true;
    return false;
  };

  const getPcbuServiceTag = (item: AlternativeCodeEntry): string => {
    if (!parsedPcbu) return '';
    if (item.normalizedCode && parsedPcbu.serviceTagByCode.has(item.normalizedCode)) {
      return parsedPcbu.serviceTagByCode.get(item.normalizedCode) ?? '';
    }
    if (item.normalizedAltCode && parsedPcbu.serviceTagByCode.has(item.normalizedAltCode)) {
      return parsedPcbu.serviceTagByCode.get(item.normalizedAltCode) ?? '';
    }
    return '';
  };

  const groupedPartMatches = useMemo(() => {
    const raw = searchEstimateCatalogGrouped(
      partQuery,
      activeBranchStock,
      parsedAlternativeCode,
      effectiveExactModelCodes,
      modelMatchSets.similarCodes
    );
    if (!pcbuMatch.itemCodes || pcbuMatch.itemCodes.size === 0) return raw;

    const sortPcbuFirst = (list: AlternativeCodeEntry[]) => {
      const pcbu: AlternativeCodeEntry[] = [];
      const rest: AlternativeCodeEntry[] = [];
      for (const item of list) {
        if (
          (item.normalizedCode && pcbuMatch.itemCodes!.has(item.normalizedCode)) ||
          (item.normalizedAltCode && pcbuMatch.itemCodes!.has(item.normalizedAltCode))
        ) {
          pcbu.push(item);
        } else {
          rest.push(item);
        }
      }
      return [...pcbu, ...rest];
    };

    const modelBranchF = sortPcbuFirst(raw.modelBranchF);
    const modelBranchL = sortPcbuFirst(raw.modelBranchL);
    const modelAlt = sortPcbuFirst(raw.modelAlt);

    return {
      ...raw,
      modelBranchF,
      modelBranchL,
      modelAlt,
      flat: [
        ...modelBranchF,
        ...modelBranchL,
        ...modelAlt,
        ...raw.similarBranchF,
        ...raw.similarBranchL,
        ...raw.similarAlt,
        ...raw.branchF,
        ...raw.branchL,
        ...raw.altMatches,
        ...raw.relatedAltCodes,
      ],
    };
  }, [
    partQuery,
    activeBranchStock,
    parsedAlternativeCode,
    effectiveExactModelCodes,
    modelMatchSets.similarCodes,
    pcbuMatch.itemCodes,
  ]);

  const pcbuGeneralServiceItems = useMemo(() => {
    if (!pcbuMatch.generalServiceCodes || pcbuMatch.generalServiceCodes.size === 0) return [];
    const results: AlternativeCodeEntry[] = [];
    for (const codeNorm of pcbuMatch.generalServiceCodes) {
      const branchHits = activeBranchStock?.byCode.get(codeNorm);
      if (branchHits && branchHits.length > 0) {
        // Prefer F-type row with stock > 0 if both F & L exist
        const sorted = [...branchHits].sort((a, b) => {
          const aStock = (a.stockQty ?? 0) > 0 ? 1 : 0;
          const bStock = (b.stockQty ?? 0) > 0 ? 1 : 0;
          if (aStock !== bStock) return bStock - aStock;
          if (a.flType === 'F' && b.flType !== 'F') return -1;
          if (b.flType === 'F' && a.flType !== 'F') return 1;
          return 0;
        });
        results.push(sorted[0]);
        continue;
      }
      const altHit = parsedAlternativeCode?.byCode.get(codeNorm);
      if (altHit) {
        results.push(altHit);
        continue;
      }
      const pcbuRec = parsedPcbu?.partRecords.find((p) => p.normalizedCode === codeNorm);
      if (pcbuRec) {
        const desc = pcbuRec.description || pcbuRec.itemCode;
        const isLub = detectIsLubricant(pcbuRec.itemCode, '', desc);
        results.push({
          itemCode: pcbuRec.itemCode,
          normalizedCode: pcbuRec.normalizedCode,
          altCode: '',
          normalizedAltCode: '',
          description: desc,
          group: '',
          type: 'FP',
          fastLocal: 'F',
          ptsPrice: 0,
          offerPrice: 0,
          mrp: 0,
          activePriceInclVat: 0,
          offerStatus: 'No Offer',
          source: 'manual',
          isLubricant: isLub,
          vatRate: 0.15,
          unitType: detectEstimateUnitType(pcbuRec.itemCode, desc, isLub),
          itemGroup: classifyEstimateItemGroup(pcbuRec.itemCode, isLub),
        });
      }
    }
    return results;
  }, [pcbuMatch.generalServiceCodes, activeBranchStock, parsedAlternativeCode, parsedPcbu]);

  const existingLabourKeySet = useMemo(() => {
    const set = new Set<string>();
    for (const l of draft.labour) {
      set.add(normalizeLabourKey(l.description));
    }
    return set;
  }, [draft.labour]);

  const filteredPcbuLabour = useMemo(() => {
    if (!parsedPcbu || !pcbuMatch.tier) return [];
    const q = pcbuLabourQuery.trim().toLowerCase();
    return parsedPcbu.labourEntries
      .map((entry) => ({
        entry,
        rate: getPcbuRateForTier(entry, pcbuMatch.tier!),
      }))
      .filter(({ entry, rate }) => {
        if (rate <= 0) return false;
        if (pcbuLabourGroupFilter !== 'ALL' && entry.group !== pcbuLabourGroupFilter) return false;
        if (q) {
          return (
            entry.description.toLowerCase().includes(q) ||
            entry.group.toLowerCase().includes(q)
          );
        }
        return true;
      });
  }, [parsedPcbu, pcbuMatch.tier, pcbuLabourGroupFilter, pcbuLabourQuery]);

  const hasWarehouseData = Boolean(
    (parsedCurrentStock && parsedCurrentStock.entries.length > 0) ||
      activeBranchStock?.entries.some((e) => e.warehouseStock !== undefined)
  );

  const getWarehouseInfo = (
    item: AlternativeCodeEntry
  ): { total: number; label: string; tooltip: string } | null => {
    const formatWh = (spd: number, tr: number, kp: number, total: number) => {
      const activeParts: string[] = [];
      if (spd > 0) activeParts.push(`SPD Gazipur: ${fmtSmartQty(spd)}`);
      if (tr > 0) activeParts.push(`SPD TR VW: ${fmtSmartQty(tr)}`);
      if (kp > 0) activeParts.push(`Kagospukur W/H: ${fmtSmartQty(kp)}`);
      return {
        total,
        label: activeParts.length > 0 ? activeParts.join(' · ') : total > 0 ? `WH: ${fmtSmartQty(total)}` : 'WH: 0',
        tooltip: `Warehouse — SPD Gazipur: ${fmtSmartQty(spd)} · SPD TR VW: ${fmtSmartQty(tr)} · Kagospukur W/H: ${fmtSmartQty(kp)}`,
      };
    };

    if (item.warehouseStock !== undefined) {
      return formatWh(item.spdStock ?? 0, item.spdTr ?? 0, item.kpWh ?? 0, item.warehouseStock);
    }
    const cs =
      (item.normalizedCode && parsedCurrentStock?.byCode.get(item.normalizedCode)) || null;
    if (cs) {
      return formatWh(cs.spdStock, cs.spdTr, cs.kpWh, cs.totalWarehouseStock);
    }
    if (!hasWarehouseData) return null;
    return {
      total: 0,
      label: 'WH: 0',
      tooltip: 'Not in Warehouse stock (0)',
    };
  };

  const handleSelectVehicle = (jc: JobCardLookupEntry) => {
    setDraft((prev) => {
      const nextModel = jc.model || prev.vehicle.model;
      const normKey = (s: string) => s.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '');
      const prevReg = normKey(prev.vehicle.vehRegNo);
      const nextReg = normKey(jc.vehRegNo || prev.vehicle.vehRegNo);
      const prevCh = normKey(prev.vehicle.chassisNo);
      const nextCh = normKey(jc.chassisNo || prev.vehicle.chassisNo);
      const prevModelKey = normKey(prev.vehicle.model);
      const nextModelKey = normKey(nextModel);
      const isDifferentVehicle =
        (Boolean(prevReg) && nextReg !== prevReg) ||
        (Boolean(prevCh) && nextCh !== prevCh) ||
        (Boolean(prevModelKey) && nextModelKey !== prevModelKey);
      const base: EstimateDraftState = {
        ...prev,
        vehicle: {
          ...prev.vehicle,
          vehRegNo: jc.vehRegNo || prev.vehicle.vehRegNo,
          customerName: jc.customerName || prev.vehicle.customerName,
          chassisNo: jc.chassisNo || prev.vehicle.chassisNo,
          model: nextModel,
          // Keep Ref. Job Card No. blank until manually entered; reset only when a different vehicle/model is chosen
          jobCardNo: isDifferentVehicle ? '' : (prev.vehicle.jobCardNo ?? ''),
          // Keep address blank/as manually typed by user
          address: prev.vehicle.address,
        },
      };
      if (jc.model) {
        const nextMode: EstimateServiceMode = getPcbuModelMatch(parsedPcbu, jc.model).isPcbuVehicle
          ? 'in_house'
          : 'paid';
        return applyServiceModeToDraft(base, nextMode);
      }
      return base;
    });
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
    const isLabourBill = viewMode === 'labour_bill' && isInHouse;
    const safeJc = (draft.vehicle.jobCardNo ?? '').trim().replace(/[^a-zA-Z0-9_-]+/g, '');
    const safeReg = draft.vehicle.vehRegNo.trim().replace(/[^a-zA-Z0-9_-]+/g, '');
    const pdfFilename = isLabourBill
      ? `LabourBill_${safeJc || 'Manual'}${safeReg ? `_${safeReg}` : ''}`
      : buildEstimatePdfFilename(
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

  const handleExportExcel = () => {
    try {
      const nextPrintDate = formatEstimatePrintDate(new Date());
      setDraft((prev) => ({
        ...prev,
        vehicle: { ...prev.vehicle, printDate: nextPrintDate },
      }));
      const fileName = exportEstimateToExcel({
        branch: draft.branch,
        vehicle: { ...draft.vehicle, printDate: nextPrintDate },
        totals,
        labour: draft.labour,
        remarks: draft.remarks,
        signatory: draft.signatory,
        serviceMode,
      });
      setPdfNotice({ type: 'ok', text: `Downloaded Excel: ${fileName}` });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not export Excel file.';
      setPdfNotice({ type: 'err', text: `Excel export failed: ${message}` });
    }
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

      const uploadedMode: EstimateServiceMode =
        result.draft.serviceMode === 'in_house' ? 'in_house' : 'paid';
      setDraft((prev) => ({
        branch: result.draft.branch || prev.branch,
        serviceMode: uploadedMode,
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
      const modeLabel = uploadedMode === 'in_house' ? 'In-house' : 'Paid Service';
      setPdfNotice({
        type: 'ok',
        text: `Loaded ${modeLabel} PDF ${result.draft.vehicle.vehRegNo || result.draft.vehicle.refNo || file.name} (${result.partsCount} part${result.partsCount === 1 ? '' : 's'}, ${result.labourCount} labour line${result.labourCount === 1 ? '' : 's'}). You can edit, add/remove items, and save again.`,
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
    const pricing = getEffectiveItemPricing(item);
    const newLine: EstimatePartLine = {
      id: makeId('part'),
      partNo: item.itemCode,
      description: item.description || item.itemCode,
      groupName: item.itemGroup,
      unitType: item.unitType,
      offerStatus: pricing.offerStatus,
      qty: safeQty,
      priceInclVat: pricing.price,
      ptsPriceInclVat: item.ptsPrice,
      offerPriceInclVat: item.offerPrice,
      vatRate: item.vatRate,
      discountPct: 0,
      priceSource: item.source,
      isLubricant: item.isLubricant,
      rawType: item.type || item.fastLocal,
    };

    // Intelligently auto-match PCBU labour when a Passenger Car tier is active
    let autoLabourNote = '';
    const matchedLabour =
      autoAddPcbuLabour && pcbuMatch.tier && parsedPcbu
        ? matchPcbuLabourForPart(
            {
              itemCode: item.itemCode,
              description: item.description || item.itemCode,
              isLubricant: item.isLubricant,
              itemGroup: item.itemGroup,
            },
            parsedPcbu,
            pcbuMatch.tier,
            existingLabourKeySet
          )
        : null;

    setDraft((prev) => {
      const nextParts = [...prev.parts, newLine];
      if (!matchedLabour) return { ...prev, parts: nextParts };
      const dupExists = prev.labour.some(
        (l) => normalizeLabourKey(l.description) === normalizeLabourKey(matchedLabour.entry.description)
      );
      if (dupExists) return { ...prev, parts: nextParts };
      const labDisPct = prev.serviceMode === 'in_house' ? 40 : 0;
      return {
        ...prev,
        parts: nextParts,
        labour: [
          ...prev.labour,
          {
            id: makeId('lab'),
            description: matchedLabour.entry.description,
            price: matchedLabour.rate,
            discountPct: labDisPct,
          },
        ],
      };
    });

    if (matchedLabour) {
      autoLabourNote = ` · Auto-added labour: ${matchedLabour.entry.description} (৳${fmtInt(matchedLabour.rate)}${isInHouse ? ', 40% Dis.' : ''})`;
    }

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
          : item.source === 'manual'
            ? 'PCBU Sheet'
            : 'Current Stock';
    setPartNotice(
      pricing.price > 0
        ? `Added ${item.itemCode} (${sourceLabel}) · ${pricing.offerStatus} · ৳${fmtInt(pricing.price)} (incl. ${item.vatRate === 0.075 ? '7.5%' : '15%'} VAT)${autoLabourNote}`
        : `Added ${item.itemCode} (${sourceLabel}) — price not found in sheet, please type Price below.${autoLabourNote}`
    );
    window.setTimeout(() => partInputRef.current?.focus(), 0);
  };

  const handleAddAllPcbuGeneralService = () => {
    if (pcbuGeneralServiceItems.length === 0) return;
    const addedLabours: string[] = [];

    setDraft((prev) => {
      const mode: EstimateServiceMode = prev.serviceMode === 'in_house' ? 'in_house' : 'paid';
      const labDisPct = mode === 'in_house' ? 40 : 0;
      const existingPartCodes = new Set(prev.parts.map((p) => normalizeCode(p.partNo)));
      const nextParts = [...prev.parts];
      const nextLabour = [...prev.labour];
      const labourKeys = new Set(nextLabour.map((l) => normalizeLabourKey(l.description)));

      for (const item of pcbuGeneralServiceItems) {
        if (existingPartCodes.has(item.normalizedCode)) continue;
        existingPartCodes.add(item.normalizedCode);
        const pricing = getEffectiveItemPricing(item, mode);
        nextParts.push({
          id: makeId('part'),
          partNo: item.itemCode,
          description: item.description || item.itemCode,
          groupName: item.itemGroup,
          unitType: item.unitType,
          offerStatus: pricing.offerStatus,
          qty: 1,
          priceInclVat: pricing.price,
          ptsPriceInclVat: item.ptsPrice,
          offerPriceInclVat: item.offerPrice,
          vatRate: item.vatRate,
          discountPct: 0,
          priceSource: item.source,
          isLubricant: item.isLubricant,
          rawType: item.type || item.fastLocal,
        });

        if (autoAddPcbuLabour && pcbuMatch.tier && parsedPcbu) {
          const m = matchPcbuLabourForPart(
            {
              itemCode: item.itemCode,
              description: item.description || item.itemCode,
              isLubricant: item.isLubricant,
              itemGroup: item.itemGroup,
            },
            parsedPcbu,
            pcbuMatch.tier,
            labourKeys
          );
          if (m) {
            labourKeys.add(normalizeLabourKey(m.entry.description));
            nextLabour.push({
              id: makeId('lab'),
              description: m.entry.description,
              price: m.rate,
              discountPct: labDisPct,
            });
            addedLabours.push(m.entry.description);
          }
        }
      }

      return { ...prev, parts: nextParts, labour: nextLabour };
    });

    setShowPcbuGeneralService(false);
    setPartNotice(
      addedLabours.length > 0
        ? `Added General Service items · Auto-added labour: ${addedLabours.join(', ')}`
        : 'Added General Service items to Estimate.'
    );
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
    const branchAll = [
      ...groupedPartMatches.modelBranchF,
      ...groupedPartMatches.modelBranchL,
      ...groupedPartMatches.similarBranchF,
      ...groupedPartMatches.similarBranchL,
      ...groupedPartMatches.branchF,
      ...groupedPartMatches.branchL,
    ];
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

    if (branchAll.length === 1 && groupedPartMatches.relatedAltCodes.length === 0) {
      appendPartFromCatalog(branchAll[0], qtyNum);
      return;
    }
    if (branchAll.length > 1 || (branchAll.length === 1 && groupedPartMatches.relatedAltCodes.length > 0)) {
      setPartDropdownOpen(true);
      setPartNotice(
        groupedPartMatches.relatedAltCodes.length > 0
          ? `Found item and ${groupedPartMatches.relatedAltCodes.length} Alternative Code${groupedPartMatches.relatedAltCodes.length === 1 ? '' : 's'} — select an item from the list.`
          : `${branchAll.length} matches found in ${activeBranchPreset.stockSourceLabel} — select an item from the list.`
      );
      return;
    }

    // No branch stock matches — fall back to Alternative Code
    const altAll = [
      ...groupedPartMatches.modelAlt,
      ...groupedPartMatches.similarAlt,
      ...groupedPartMatches.altMatches,
    ];
    const exactAlt = altAll.filter(
      (item) => norm && (item.normalizedCode === norm || (item.normalizedAltCode && item.normalizedAltCode === norm))
    );
    if (exactAlt.length === 1 && groupedPartMatches.relatedAltCodes.length === 0) {
      appendPartFromCatalog(exactAlt[0], qtyNum);
      return;
    }
    if (altAll.length === 1 && groupedPartMatches.relatedAltCodes.length === 0) {
      appendPartFromCatalog(altAll[0], qtyNum);
      return;
    }
    if (altAll.length > 0 || groupedPartMatches.relatedAltCodes.length > 0) {
      setPartDropdownOpen(true);
      setPartNotice(
        groupedPartMatches.relatedAltCodes.length > 0
          ? `Found ${altAll.length + groupedPartMatches.relatedAltCodes.length} Alternative Code matches — select an item from the list.`
          : `${altAll.length} matches found in Alternative Code — select an item from the list.`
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
    const groupName = classifyEstimateItemGroup(code, isLub);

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
          discountPct: prev.serviceMode === 'in_house' ? 40 : 0,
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
              {isInHouse && (
                <button
                  type="button"
                  onClick={() => setViewMode('labour_bill')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    viewMode === 'labour_bill'
                      ? 'bg-teal-700 text-white shadow-sm'
                      : 'text-teal-800 hover:text-teal-950'
                  }`}
                >
                  <ReceiptText className="w-3.5 h-3.5" aria-hidden="true" />
                  Labour Bill
                </button>
              )}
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
              onClick={handleExportExcel}
              title="Download this Estimate as an Excel (.xlsx) file"
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              Excel
            </button>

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
          <div className="text-xs font-medium text-slate-500">
            {isInHouse ? 'Labor (After Dis.)' : 'Labour + 10% VAT'}
          </div>
          <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            ৳{fmtInt(isInHouse ? totals.labourAfterDis : totals.labourInclVat)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {isInHouse
              ? totals.labourDisAmt > 0
                ? `Gross ৳${fmtInt(totals.labourTotal)} · Dis -৳${fmtInt(totals.labourDisAmt)}`
                : `Base ৳${fmtInt(totals.labourTotal)} · No separate VAT`
              : totals.labourDisAmt > 0
                ? `After Dis ৳${fmtInt(totals.labourAfterDis)} (-${fmtInt(totals.labourDisAmt)}) · VAT ৳${fmtInt(totals.labourVat)}`
                : `Base ৳${fmtInt(totals.labourTotal)} · VAT ৳${fmtInt(totals.labourVat)}`}
          </div>
        </div>

        <div className="bg-white border border-[#1e40af]/30 rounded-xl p-3.5 sm:p-4">
          <div className="text-xs font-semibold text-[#1e40af]">Final Quotation Amt</div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
            ৳{fmtInt(displayFinalAmt)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 truncate" title={displayInWords}>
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
            serviceMode={serviceMode}
            isPreview
          />
        </section>
      ) : viewMode === 'labour_bill' && isInHouse ? (
        <section className="no-print space-y-3">
          <div className="bg-white border border-teal-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 max-w-xl">
              <label className="block">
                <span className="block text-xs font-medium text-slate-700 mb-1">Bill Date</span>
                <input
                  type="date"
                  value={draft.vehicle.billDate || getTodayIsoDate()}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      vehicle: { ...prev.vehicle, billDate: e.target.value },
                    }))
                  }
                  className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                />
              </label>
              <label className="block">
                <span className="block text-xs font-medium text-slate-700 mb-1">
                  Ref. Job Card No.
                </span>
                <input
                  type="text"
                  value={draft.vehicle.jobCardNo ?? ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      vehicle: { ...prev.vehicle, jobCardNo: e.target.value },
                    }))
                  }
                  placeholder="e.g. 1415"
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className="h-10 px-3.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Back to Build
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 h-10 px-4 text-xs sm:text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                Print Labour Bill
              </button>
            </div>
          </div>
          <div className="bg-slate-100 border border-slate-200 rounded-xl p-3 sm:p-6 overflow-x-auto">
            <LabourBillPrintSheet
              branch={draft.branch}
              vehicle={draft.vehicle}
              totals={totals}
              labour={draft.labour}
              isPreview
            />
          </div>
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
            <div className="flex items-start justify-between gap-3">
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
              <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                <div
                  role="group"
                  aria-label="Service type"
                  className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg"
                >
                  <button
                    type="button"
                    aria-pressed={!isInHouse}
                    onClick={() => handleSetServiceMode('paid')}
                    className={`h-7 px-2.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      !isInHouse
                        ? 'bg-[#1e40af] text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Paid Service
                  </button>
                  <button
                    type="button"
                    aria-pressed={isInHouse}
                    onClick={() => handleSetServiceMode('in_house')}
                    className={`h-7 px-2.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isInHouse
                        ? 'bg-teal-700 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    In-house
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleClearVehicleInfo}
                  disabled={
                    !draft.vehicle.vehRegNo &&
                    !draft.vehicle.customerName &&
                    !draft.vehicle.address &&
                    !draft.vehicle.chassisNo &&
                    !draft.vehicle.runningKm &&
                    !draft.vehicle.model &&
                    !draft.vehicle.subject &&
                    !isInHouse
                  }
                  title="Clear Vehicle Reg. No, Customer Name, Address, Chassis No and Model"
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-red-50 hover:text-red-700 hover:border-red-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  Reset
                </button>
              </div>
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
                  placeholder={
                    isInHouse
                      ? `Default: ${IN_HOUSE_DEFAULT_ADDRESS}`
                      : 'Type customer address...'
                  }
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

              {/* Model Searchable Clickable Dropdown (Shared across all branches from All (Model & Parts) Col B) */}
              <div ref={modelBoxRef} className="relative">
                <label
                  htmlFor="estimate-model"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Model
                </label>
                <div className="relative">
                  <Search
                    className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="estimate-model"
                    type="text"
                    value={draft.vehicle.model}
                    onClick={() => {
                      setModelSearchActive(false);
                      setModelDropdownOpen(true);
                    }}
                    onFocus={() => {
                      setModelSearchActive(false);
                      setModelDropdownOpen(true);
                    }}
                    onChange={(e) => {
                      const nextModel = e.target.value;
                      setDraft((prev) => {
                        const wasPcbu = getPcbuModelMatch(parsedPcbu, prev.vehicle.model).isPcbuVehicle;
                        const nowPcbu = getPcbuModelMatch(parsedPcbu, nextModel).isPcbuVehicle;
                        const base: EstimateDraftState = {
                          ...prev,
                          vehicle: { ...prev.vehicle, model: nextModel },
                        };
                        if (nowPcbu && !wasPcbu) return applyServiceModeToDraft(base, 'in_house');
                        if (!nowPcbu && wasPcbu) return applyServiceModeToDraft(base, 'paid');
                        return base;
                      });
                      setModelSearchActive(true);
                      setModelDropdownOpen(true);
                    }}
                    placeholder={
                      allModelOptions.length > 0
                        ? `Select or search model (${allModelOptions.length})`
                        : 'Auto-filled from JobCard'
                    }
                    autoComplete="off"
                    className="w-full h-11 md:h-10 pl-9 pr-9 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#1e40af]"
                  />
                  <button
                    type="button"
                    aria-label="Toggle model list"
                    onClick={() => {
                      setModelSearchActive(false);
                      setModelDropdownOpen((open) => !open);
                    }}
                    className="w-8 h-8 inline-flex items-center justify-center text-slate-400 hover:text-slate-700 absolute right-1 top-1/2 -translate-y-1/2 rounded cursor-pointer"
                  >
                    <ChevronDown
                      className={`w-4 h-4 transition-transform ${
                        modelDropdownOpen ? 'rotate-180 text-[#1e40af]' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </div>
                {modelDropdownOpen && (
                  <div className="absolute z-30 left-0 right-0 mt-1 max-h-64 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg divide-y divide-slate-100">
                    {allModelOptions.length === 0 ? (
                      <div className="px-3 py-3 text-xs text-slate-500">
                        No models loaded yet from &ldquo;All (Model &amp; Parts)&rdquo; tab (Column B).
                      </div>
                    ) : matchingModelOptions.length === 0 ? (
                      <div className="px-3 py-3 text-xs text-slate-500">
                        No matching model found.
                      </div>
                    ) : (
                      matchingModelOptions.map((m) => {
                        const isCurrent =
                          draft.vehicle.model.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '') ===
                          m.key;
                        return (
                          <button
                            key={m.key}
                            type="button"
                            onClick={() => {
                              setDraft((prev) => {
                                const nextMode: EstimateServiceMode = getPcbuModelMatch(
                                  parsedPcbu,
                                  m.label
                                ).isPcbuVehicle
                                  ? 'in_house'
                                  : 'paid';
                                const prevModelKey = prev.vehicle.model
                                  .trim()
                                  .toUpperCase()
                                  .replace(/[^A-Z0-9]+/g, '');
                                const isDifferentModel =
                                  Boolean(prevModelKey) && prevModelKey !== m.key;
                                return applyServiceModeToDraft(
                                  {
                                    ...prev,
                                    vehicle: {
                                      ...prev.vehicle,
                                      model: m.label,
                                      jobCardNo: isDifferentModel
                                        ? ''
                                        : (prev.vehicle.jobCardNo ?? ''),
                                    },
                                  },
                                  nextMode
                                );
                              });
                              setModelDropdownOpen(false);
                              setModelSearchActive(false);
                            }}
                            className={`w-full text-left px-3 py-2 transition-colors flex items-center gap-2 cursor-pointer ${
                              isCurrent ? 'bg-blue-50 text-[#1e40af]' : 'hover:bg-blue-50/70 text-slate-900'
                            }`}
                          >
                            <span className="text-xs font-medium truncate">{m.label}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* Running KM (after Model — shown for In-house estimate) */}
              {isInHouse && (
                <label className="block">
                  <span className="block text-xs font-medium text-slate-700 mb-1">
                    Running KM
                  </span>
                  <input
                    id="estimate-running-km"
                    type="text"
                    inputMode="numeric"
                    value={draft.vehicle.runningKm ?? ''}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        vehicle: { ...prev.vehicle, runningKm: e.target.value },
                      }))
                    }
                    placeholder="e.g. 77402"
                    className="w-full h-11 md:h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                </label>
              )}

              {isInHouse && (
                <label className="block md:col-span-2 lg:col-span-2">
                  <span className="block text-xs font-medium text-slate-700 mb-1">
                    Subject (Optional)
                  </span>
                  <input
                    id="estimate-subject"
                    type="text"
                    value={draft.vehicle.subject ?? ''}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        vehicle: { ...prev.vehicle, subject: e.target.value },
                      }))
                    }
                    placeholder={`Default: ${IN_HOUSE_DEFAULT_SUBJECT}`}
                    className="w-full h-11 md:h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                </label>
              )}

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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                  2. A. Spare Parts Details
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Searches <strong className="font-medium text-slate-700">{activeBranchPreset.stockSourceLabel}</strong> first (Col G: F/L only · Col E: PTS · Col M: Offer for F only), then falls back to <strong className="font-medium text-slate-700">Alternative Code</strong> (Col B–G codes · Col Q / T price).
                  {draft.vehicle.model.trim() &&
                    (pcbuMatch.itemCodes && pcbuMatch.itemCodes.size > 0 ? (
                      <span className="ml-1.5 text-teal-700 font-medium">
                        · Showing PCBU ({draft.vehicle.model.trim()}) items first
                      </span>
                    ) : modelMatchSets.exactCodes && modelMatchSets.exactCodes.size > 0 ? (
                      <span className="ml-1.5 text-emerald-700 font-medium">
                        · Showing {draft.vehicle.model.trim()} items first
                      </span>
                    ) : modelMatchSets.similarCodes && modelMatchSets.similarCodes.size > 0 ? (
                      <span className="ml-1.5 text-amber-700 font-medium">
                        · Showing Similar Model ({modelMatchSets.familyLabel || draft.vehicle.model.trim()}) items first
                      </span>
                    ) : null)}
                </p>
              </div>
              {pcbuGeneralServiceItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowPcbuGeneralService((v) => !v)}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    showPcbuGeneralService
                      ? 'bg-sky-700 text-white border-sky-700'
                      : 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100'
                  }`}
                >
                  General Service ({pcbuGeneralServiceItems.length})
                </button>
              )}
            </div>

            {showPcbuGeneralService && pcbuGeneralServiceItems.length > 0 && (
              <div className="border border-sky-200 rounded-lg bg-sky-50/40 overflow-hidden">
                <div className="px-3.5 py-2.5 bg-sky-700 text-white flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold">
                    General Service Parts · {draft.vehicle.model.trim()}
                  </span>
                  <button
                    type="button"
                    onClick={handleAddAllPcbuGeneralService}
                    className="h-7 px-3 rounded bg-white text-sky-800 text-[11px] font-semibold hover:bg-sky-50 cursor-pointer"
                  >
                    + Add All General Service
                  </button>
                </div>
                <div className="divide-y divide-sky-100 max-h-72 overflow-y-auto bg-white">
                  {pcbuGeneralServiceItems.map((item, idx) => {
                    const wh = getWarehouseInfo(item);
                    const qty = item.stockQty ?? 0;
                    const gsPricing = getEffectiveItemPricing(item);
                    const alreadyAdded = draft.parts.some(
                      (p) => normalizeCode(p.partNo) === item.normalizedCode
                    );
                    return (
                      <div
                        key={`gs_${item.normalizedCode}_${idx}`}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold font-mono text-slate-900">
                            <span>{item.itemCode}</span>
                            {item.flType && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  item.flType === 'F'
                                    ? 'bg-blue-100 text-[#1e40af]'
                                    : 'bg-amber-100 text-amber-900'
                                }`}
                              >
                                {item.flType}
                              </span>
                            )}
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold font-sans bg-sky-100 text-sky-800">
                              General Service
                            </span>
                            {item.source === 'branch_stock' && (
                              <span
                                className={`text-[10px] font-sans tabular-nums ${
                                  qty > 0
                                    ? 'font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-px rounded'
                                    : 'font-medium text-slate-400'
                                }`}
                              >
                                Stock {fmtSmartQty(qty)}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-600 truncate mt-0.5">
                            {item.description || '—'}
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <div className="text-right">
                            <div className="text-xs font-bold font-mono tabular-nums text-[#1e40af]">
                              {gsPricing.price > 0 ? `৳${fmtInt(gsPricing.price)}` : 'No price'}
                            </div>
                            {wh && (
                              <div
                                title={wh.tooltip}
                                className={`text-[10px] font-mono tabular-nums ${
                                  wh.total > 0 ? 'font-bold text-emerald-700' : 'text-slate-400'
                                }`}
                              >
                                {wh.label}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => appendPartFromCatalog(item, 1)}
                            className={`h-8 px-2.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                              alreadyAdded
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-[#1e40af] text-white hover:bg-[#1e3a8a]'
                            }`}
                          >
                            {alreadyAdded ? 'Added' : '+ Add'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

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

                {partDropdownOpen && groupedPartMatches.flat.length > 0 && (() => {
                  const hasModelHits =
                    groupedPartMatches.modelBranchF.length > 0 ||
                    groupedPartMatches.modelBranchL.length > 0 ||
                    groupedPartMatches.modelAlt.length > 0;
                  const hasSimilarHits =
                    groupedPartMatches.similarBranchF.length > 0 ||
                    groupedPartMatches.similarBranchL.length > 0 ||
                    groupedPartMatches.similarAlt.length > 0;
                  const hasPrioritizedHits = hasModelHits || hasSimilarHits;
                  const modelLabel = draft.vehicle.model.trim() || 'Selected Model';
                  const similarLabel = modelMatchSets.familyLabel
                    ? `Similar Model (${modelMatchSets.familyLabel})`
                    : 'Similar Model';

                  const mbfOffset = 0;
                  const mblOffset = groupedPartMatches.modelBranchF.length;
                  const maOffset = mblOffset + groupedPartMatches.modelBranchL.length;
                  const sbfOffset = maOffset + groupedPartMatches.modelAlt.length;
                  const sblOffset = sbfOffset + groupedPartMatches.similarBranchF.length;
                  const saOffset = sblOffset + groupedPartMatches.similarBranchL.length;
                  const bfOffset = saOffset + groupedPartMatches.similarAlt.length;
                  const blOffset = bfOffset + groupedPartMatches.branchF.length;
                  const altOffset = blOffset + groupedPartMatches.branchL.length;
                  const relAltOffset = altOffset + groupedPartMatches.altMatches.length;

                  return (
                    <div className="absolute z-30 left-0 right-0 mt-1 max-h-96 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg">
                      {/* 1. Selected Model — Active Branch Stock */}
                      {(groupedPartMatches.modelBranchF.length > 0 ||
                        groupedPartMatches.modelBranchL.length > 0) && (
                        <div>
                          <div className="sticky top-0 z-10 px-3 py-2 bg-emerald-800 text-white text-[11px] font-semibold flex items-center justify-between gap-2">
                            <span className="truncate">
                              {modelLabel} · {activeBranchPreset.stockSourceLabel}
                            </span>
                            <span className="font-mono text-emerald-100 font-normal shrink-0">
                              {groupedPartMatches.modelBranchF.length} F · {groupedPartMatches.modelBranchL.length} L
                            </span>
                          </div>

                          {groupedPartMatches.modelBranchF.length > 0 && (
                            <div>
                              <div className="px-3 py-1 bg-blue-50 border-y border-blue-100 text-[11px] font-semibold text-[#1e40af]">
                                F-Type (Col E PTS · Col M Offer)
                              </div>
                              <div className="divide-y divide-slate-100">
                                {groupedPartMatches.modelBranchF.map((item, idx) => (
                                  <PartSearchOptionRow
                                    key={`mbf_${item.normalizedCode}_${item.flType}_${idx}`}
                                    item={item}
                                    active={mbfOffset + idx === activePartIdx}
                                    matchTier={isPcbuMatchedItem(item) ? 'pcbu' : 'model'}
                                    serviceTag={getPcbuServiceTag(item)}
                                    warehouseInfo={getWarehouseInfo(item)}
                                    isInHouse={isInHouse}
                                    onSelect={() =>
                                      appendPartFromCatalog(item, Number.parseFloat(partQty) || 1)
                                    }
                                  />
                                ))}
                              </div>
                            </div>
                          )}

                          {groupedPartMatches.modelBranchL.length > 0 && (
                            <div>
                              <div className="px-3 py-1 bg-amber-50 border-y border-amber-100 text-[11px] font-semibold text-amber-900">
                                L-Type (Col E PTS Only · No Offer)
                              </div>
                              <div className="divide-y divide-slate-100">
                                {groupedPartMatches.modelBranchL.map((item, idx) => (
                                  <PartSearchOptionRow
                                    key={`mbl_${item.normalizedCode}_${item.flType}_${idx}`}
                                    item={item}
                                    active={mblOffset + idx === activePartIdx}
                                    matchTier={isPcbuMatchedItem(item) ? 'pcbu' : 'model'}
                                    serviceTag={getPcbuServiceTag(item)}
                                    warehouseInfo={getWarehouseInfo(item)}
                                    isInHouse={isInHouse}
                                    onSelect={() =>
                                      appendPartFromCatalog(item, Number.parseFloat(partQty) || 1)
                                    }
                                  />
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* 2. Selected Model — Alternative Code */}
                      {groupedPartMatches.modelAlt.length > 0 && (
                        <div>
                          <div className="sticky top-0 z-10 px-3 py-2 bg-emerald-100 border-t border-emerald-200 text-emerald-950 text-[11px] font-semibold flex items-center justify-between gap-2">
                            <span className="truncate">
                              {modelLabel} · Alternative Code (Col Q / T)
                            </span>
                            <span className="font-mono text-emerald-800 font-normal shrink-0">
                              {groupedPartMatches.modelAlt.length}
                            </span>
                          </div>
                          <div className="divide-y divide-slate-100">
                            {groupedPartMatches.modelAlt.map((item, idx) => (
                              <PartSearchOptionRow
                                key={`malt_${item.normalizedCode}_${idx}`}
                                item={item}
                                active={maOffset + idx === activePartIdx}
                                matchTier={isPcbuMatchedItem(item) ? 'pcbu' : 'model'}
                                serviceTag={getPcbuServiceTag(item)}
                                warehouseInfo={getWarehouseInfo(item)}
                                isInHouse={isInHouse}
                                onSelect={() =>
                                  appendPartFromCatalog(item, Number.parseFloat(partQty) || 1)
                                }
                              />
                            ))}
                          </div>
                        </div>
                      )}

                      {/* 3. Similar Model Family — Active Branch Stock */}
                      {(groupedPartMatches.similarBranchF.length > 0 ||
                        groupedPartMatches.similarBranchL.length > 0) && (
                        <div>
                          <div className="sticky top-0 z-10 px-3 py-2 bg-amber-700 text-white text-[11px] font-semibold flex items-center justify-between gap-2">
                            <span className="truncate">
                              {similarLabel} · {activeBranchPreset.stockSourceLabel}
                            </span>
                            <span className="font-mono text-amber-100 font-normal shrink-0">
                              {groupedPartMatches.similarBranchF.length} F · {groupedPartMatches.similarBranchL.length} L
                            </span>
                          </div>

                          {groupedPartMatches.similarBranchF.length > 0 && (
                            <div>
                              <div className="px-3 py-1 bg-blue-50 border-y border-blue-100 text-[11px] font-semibold text-[#1e40af]">
                                F-Type (Col E PTS · Col M Offer)
                              </div>
                              <div className="divide-y divide-slate-100">
                                {groupedPartMatches.similarBranchF.map((item, idx) => (
                                  <PartSearchOptionRow
                                    key={`sbf_${item.normalizedCode}_${item.flType}_${idx}`}
                                    item={item}
                                    active={sbfOffset + idx === activePartIdx}
                                    matchTier="similar"
                                    serviceTag={getPcbuServiceTag(item)}
                                    warehouseInfo={getWarehouseInfo(item)}
                                    isInHouse={isInHouse}
                                    onSelect={() =>
                                      appendPartFromCatalog(item, Number.parseFloat(partQty) || 1)
                                    }
                                  />
                                ))}
                              </div>
                            </div>
                          )}

                          {groupedPartMatches.similarBranchL.length > 0 && (
                            <div>
                              <div className="px-3 py-1 bg-amber-50 border-y border-amber-100 text-[11px] font-semibold text-amber-900">
                                L-Type (Col E PTS Only · No Offer)
                              </div>
                              <div className="divide-y divide-slate-100">
                                {groupedPartMatches.similarBranchL.map((item, idx) => (
                                  <PartSearchOptionRow
                                    key={`sbl_${item.normalizedCode}_${item.flType}_${idx}`}
                                    item={item}
                                    active={sblOffset + idx === activePartIdx}
                                    matchTier="similar"
                                    serviceTag={getPcbuServiceTag(item)}
                                    warehouseInfo={getWarehouseInfo(item)}
                                    isInHouse={isInHouse}
                                    onSelect={() =>
                                      appendPartFromCatalog(item, Number.parseFloat(partQty) || 1)
                                    }
                                  />
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* 4. Similar Model Family — Alternative Code */}
                      {groupedPartMatches.similarAlt.length > 0 && (
                        <div>
                          <div className="sticky top-0 z-10 px-3 py-2 bg-amber-100 border-t border-amber-200 text-amber-950 text-[11px] font-semibold flex items-center justify-between gap-2">
                            <span className="truncate">
                              {similarLabel} · Alternative Code (Col Q / T)
                            </span>
                            <span className="font-mono text-amber-800 font-normal shrink-0">
                              {groupedPartMatches.similarAlt.length}
                            </span>
                          </div>
                          <div className="divide-y divide-slate-100">
                            {groupedPartMatches.similarAlt.map((item, idx) => (
                              <PartSearchOptionRow
                                key={`salt_${item.normalizedCode}_${idx}`}
                                item={item}
                                active={saOffset + idx === activePartIdx}
                                matchTier="similar"
                                serviceTag={getPcbuServiceTag(item)}
                                warehouseInfo={getWarehouseInfo(item)}
                                isInHouse={isInHouse}
                                onSelect={() =>
                                  appendPartFromCatalog(item, Number.parseFloat(partQty) || 1)
                                }
                              />
                            ))}
                          </div>
                        </div>
                      )}

                      {/* 5. Other Items — Active Branch Stock */}
                      {(groupedPartMatches.branchF.length > 0 ||
                        groupedPartMatches.branchL.length > 0) && (
                        <div>
                          <div className="sticky top-0 z-10 px-3 py-2 bg-slate-900 text-white text-[11px] font-semibold flex items-center justify-between gap-2">
                            <span>
                              {hasPrioritizedHits
                                ? `Other Items · ${activeBranchPreset.stockSourceLabel}`
                                : `${activeBranchPreset.label} · ${activeBranchPreset.stockSourceLabel}`}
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
                                {groupedPartMatches.branchF.map((item, idx) => (
                                  <PartSearchOptionRow
                                    key={`bf_${item.normalizedCode}_${item.flType}_${idx}`}
                                    item={item}
                                    active={bfOffset + idx === activePartIdx}
                                    matchTier="none"
                                    serviceTag={getPcbuServiceTag(item)}
                                    warehouseInfo={getWarehouseInfo(item)}
                                    isInHouse={isInHouse}
                                    onSelect={() =>
                                      appendPartFromCatalog(item, Number.parseFloat(partQty) || 1)
                                    }
                                  />
                                ))}
                              </div>
                            </div>
                          )}

                          {groupedPartMatches.branchL.length > 0 && (
                            <div>
                              <div className="px-3 py-1 bg-amber-50 border-y border-amber-100 text-[11px] font-semibold text-amber-900">
                                L-Type (Col E PTS Only · No Offer)
                              </div>
                              <div className="divide-y divide-slate-100">
                                {groupedPartMatches.branchL.map((item, idx) => (
                                  <PartSearchOptionRow
                                    key={`bl_${item.normalizedCode}_${item.flType}_${idx}`}
                                    item={item}
                                    active={blOffset + idx === activePartIdx}
                                    matchTier="none"
                                    serviceTag={getPcbuServiceTag(item)}
                                    warehouseInfo={getWarehouseInfo(item)}
                                    isInHouse={isInHouse}
                                    onSelect={() =>
                                      appendPartFromCatalog(item, Number.parseFloat(partQty) || 1)
                                    }
                                  />
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* 6. Other Items — Alternative Code */}
                      {groupedPartMatches.altMatches.length > 0 && (
                        <div>
                          <div className="sticky top-0 z-10 px-3 py-2 bg-slate-100 border-t border-slate-200 text-slate-800 text-[11px] font-semibold flex items-center justify-between gap-2">
                            <span>
                              {hasPrioritizedHits
                                ? 'Other Items · Alternative Code (Col Q / T)'
                                : groupedPartMatches.branchF.length > 0 ||
                                    groupedPartMatches.branchL.length > 0
                                  ? 'Alternative Code (Fallback · Col Q / T)'
                                  : 'Alternative Code (Not in Branch Stock · Col Q / T)'}
                            </span>
                            <span className="font-mono text-slate-500 font-normal">
                              {groupedPartMatches.altMatches.length}
                            </span>
                          </div>
                          <div className="divide-y divide-slate-100">
                            {groupedPartMatches.altMatches.map((item, idx) => (
                              <PartSearchOptionRow
                                key={`alt_${item.normalizedCode}_${idx}`}
                                item={item}
                                active={altOffset + idx === activePartIdx}
                                matchTier="none"
                                serviceTag={getPcbuServiceTag(item)}
                                warehouseInfo={getWarehouseInfo(item)}
                                isInHouse={isInHouse}
                                onSelect={() =>
                                  appendPartFromCatalog(item, Number.parseFloat(partQty) || 1)
                                }
                              />
                            ))}
                          </div>
                        </div>
                      )}

                      {/* 7. Sibling Alternative Codes from Col B–G of matching Alternative Code row */}
                      {groupedPartMatches.relatedAltCodes.length > 0 && (
                        <div>
                          <div className="sticky top-0 z-10 px-3 py-2 bg-violet-700 text-white text-[11px] font-semibold flex items-center justify-between gap-2">
                            <span className="truncate">
                              Alternative Code
                            </span>
                            <span className="font-mono text-violet-100 font-normal shrink-0">
                              {groupedPartMatches.relatedAltCodes.length}
                            </span>
                          </div>
                          <div className="divide-y divide-slate-100">
                            {groupedPartMatches.relatedAltCodes.map((item, idx) => (
                              <PartSearchOptionRow
                                key={`relalt_${item.normalizedCode}_${item.flType || 'a'}_${idx}`}
                                item={item}
                                active={relAltOffset + idx === activePartIdx}
                                matchTier="alt"
                                serviceTag={getPcbuServiceTag(item)}
                                warehouseInfo={getWarehouseInfo(item)}
                                isInHouse={isInHouse}
                                onSelect={() =>
                                  appendPartFromCatalog(item, Number.parseFloat(partQty) || 1)
                                }
                              />
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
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
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                  3. B. Labour Charge Details
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Enter job description &amp; rate (W/O VAT). Labour VAT 10% is calculated automatically.
                  {pcbuMatch.tier && (
                    <span className="ml-1.5 text-teal-700 font-medium">
                      · PCBU Rate: {PCBU_TIER_SHORT_LABELS[pcbuMatch.tier]}
                    </span>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {isInHouse && (
                  <button
                    type="button"
                    onClick={() => setViewMode('labour_bill')}
                    className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold rounded-lg border border-teal-700 bg-teal-700 text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ReceiptText className="w-3.5 h-3.5" aria-hidden="true" />
                    Labour Bill
                  </button>
                )}
                {pcbuMatch.tier && parsedPcbu && parsedPcbu.labourCount > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowPcbuLabourChart((v) => !v)}
                      aria-expanded={showPcbuLabourChart}
                      className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        showPcbuLabourChart
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-teal-50 text-teal-800 border-teal-200 hover:bg-teal-100'
                      }`}
                    >
                      Labour Chart ({filteredPcbuLabour.length})
                    </button>
                    <label className="inline-flex items-center gap-2 h-8 text-xs font-medium text-teal-900 bg-teal-50 border border-teal-200 px-3 rounded-lg cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoAddPcbuLabour}
                        onChange={(e) => setAutoAddPcbuLabour(e.target.checked)}
                        className="accent-teal-700 w-3.5 h-3.5 cursor-pointer"
                      />
                      Auto-add labour from parts
                    </label>
                  </>
                )}
              </div>
            </div>

            {showPcbuLabourChart && pcbuMatch.tier && parsedPcbu && parsedPcbu.labourCount > 0 && (
              <div className="border border-teal-200 rounded-lg bg-teal-50/30 overflow-hidden">
                <div className="px-3.5 py-2.5 bg-teal-800 text-white flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold">
                    PCBU Labour Rate Chart · {PCBU_TIER_SHORT_LABELS[pcbuMatch.tier]}
                  </span>
                  <span className="text-[11px] font-mono text-teal-100">
                    {filteredPcbuLabour.length} item{filteredPcbuLabour.length === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="p-2.5 bg-teal-50/50 border-b border-teal-100 grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-2">
                  <select
                    value={pcbuLabourGroupFilter}
                    onChange={(e) => setPcbuLabourGroupFilter(e.target.value)}
                    aria-label="Filter PCBU labour group"
                    className="h-9 px-2.5 text-xs bg-white border border-teal-200 rounded-lg focus:outline-none focus:border-teal-700"
                  >
                    <option value="ALL">All Groups ({parsedPcbu.labourGroups.length})</option>
                    {parsedPcbu.labourGroups.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                  <div className="relative">
                    <Search
                      className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={pcbuLabourQuery}
                      onChange={(e) => setPcbuLabourQuery(e.target.value)}
                      placeholder="Search PCBU labour (e.g. engine oil, brake, air filter)..."
                      className="w-full h-9 pl-8 pr-3 text-xs bg-white border border-teal-200 rounded-lg focus:outline-none focus:border-teal-700"
                    />
                  </div>
                </div>
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 bg-white">
                  {filteredPcbuLabour.length === 0 ? (
                    <div className="px-3.5 py-4 text-center text-xs text-slate-500">
                      No PCBU labour items match this filter.
                    </div>
                  ) : (
                    filteredPcbuLabour.map(({ entry, rate }) => {
                      const alreadyAdded = existingLabourKeySet.has(
                        normalizeLabourKey(entry.description)
                      );
                      return (
                        <div
                          key={entry.id}
                          className="px-3.5 py-2 flex items-center justify-between gap-3 hover:bg-teal-50/40"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-slate-900 truncate">
                              {entry.description}
                            </div>
                            <div className="text-[11px] text-teal-700">{entry.group}</div>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            {isInHouse ? (
                              <div className="text-right leading-tight">
                                <span className="text-xs font-bold font-mono tabular-nums text-teal-800">
                                  ৳{fmtInt(rate * 0.6)}
                                </span>
                                <span className="ml-1.5 text-[10px] font-mono line-through text-slate-400">
                                  ৳{fmtInt(rate)}
                                </span>
                                <span className="ml-1 text-[10px] font-semibold text-emerald-700">
                                  40% Dis.
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs font-bold font-mono tabular-nums text-slate-900">
                                ৳{fmtInt(rate)}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                if (alreadyAdded) return;
                                setDraft((prev) => ({
                                  ...prev,
                                  labour: [
                                    ...prev.labour,
                                    {
                                      id: makeId('lab'),
                                      description: entry.description,
                                      price: rate,
                                      discountPct: prev.serviceMode === 'in_house' ? 40 : 0,
                                    },
                                  ],
                                }));
                              }}
                              disabled={alreadyAdded}
                              className={`h-7 px-2.5 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                                alreadyAdded
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                                  : 'bg-teal-700 text-white hover:bg-teal-800'
                              }`}
                            >
                              {alreadyAdded ? 'Added' : '+ Add'}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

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
                {draft.labour.map((l, idx) => {
                  const disPct = Number(l.discountPct) || 0;
                  const netPrice = Math.max(0, l.price * (1 - disPct / 100));
                  return (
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
                        {disPct > 0 && (
                          <div className="text-right min-w-[76px] leading-tight">
                            <div className="text-[10px] font-semibold text-emerald-700">
                              {fmtSmartDis(disPct)}% Dis.
                            </div>
                            <div className="text-xs font-bold font-mono tabular-nums text-slate-900">
                              ৳{fmtInt(netPrice)}
                            </div>
                          </div>
                        )}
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
                  );
                })}
                <div className="px-4 py-2.5 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-800 tabular-nums">
                  <span>Labour Total: ৳{fmtInt(totals.labourTotal)}</span>
                  {totals.labourDisAmt > 0 && (
                    <span className="text-emerald-700">
                      Dis: -৳{fmtInt(totals.labourDisAmt)} (Net ৳{fmtInt(totals.labourAfterDis)})
                    </span>
                  )}
                  {!isInHouse && <span>Labour VAT (10%): ৳{fmtInt(totals.labourVat)}</span>}
                  <span className="text-[#1e40af]">
                    {isInHouse
                      ? `After Dis: ৳${fmtInt(totals.labourAfterDis)}`
                      : `Incl. VAT: ৳${fmtInt(totals.labourInclVat)}`}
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
                  {isInHouse ? (
                    <>
                      <div className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-600">Sub Total (Spare · Incl. VAT)</span>
                        <span className="font-mono font-semibold text-slate-900">
                          ৳{fmtInt(totals.partsInclVat)}
                        </span>
                      </div>
                      <div className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-600">Sub Total (Labor)</span>
                        <span className="font-mono font-semibold text-slate-900">
                          ৳{fmtInt(totals.labourTotal)}
                        </span>
                      </div>
                      {totals.labourDisAmt > 0 && (
                        <div className="py-1.5 flex items-center justify-between gap-2">
                          <span className="text-emerald-700">Labor Discount (40%)</span>
                          <span className="font-mono font-semibold text-emerald-700">
                            -৳{fmtInt(totals.labourDisAmt)}
                          </span>
                        </div>
                      )}
                      <div className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-600">Sub Total (Labor After Dis.)</span>
                        <span className="font-mono font-semibold text-slate-900">
                          ৳{fmtInt(totals.labourAfterDis)}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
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
                    </>
                  )}
                  <div className="pt-2.5 flex items-center justify-between gap-2 text-base font-bold text-slate-900">
                    <span>Final Quotation Amt</span>
                    <span className="font-mono text-[#1e40af]">
                      ৳{fmtInt(displayFinalAmt)}
                    </span>
                  </div>
                </div>
                <div className="pt-2 text-xs text-slate-600 leading-relaxed">
                  <span className="font-semibold text-slate-800">In-Word:</span> {displayInWords}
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
                  onClick={handleExportExcel}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-11 px-4 text-sm font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                  Export Excel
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
            ৳{fmtInt(displayFinalAmt)}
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
      {viewMode === 'labour_bill' && isInHouse ? (
        <LabourBillPrintSheet
          branch={draft.branch}
          vehicle={draft.vehicle}
          totals={totals}
          labour={draft.labour}
        />
      ) : (
        <EstimatePrintSheet
          branch={draft.branch}
          vehicle={draft.vehicle}
          totals={totals}
          labour={draft.labour}
          remarks={draft.remarks}
          signatory={draft.signatory}
          serviceMode={serviceMode}
        />
      )}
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
  matchTier = 'none',
  serviceTag = '',
  warehouseInfo = null,
  isInHouse = false,
  onSelect,
}: {
  item: AlternativeCodeEntry;
  active: boolean;
  matchTier?: 'pcbu' | 'model' | 'similar' | 'alt' | 'none';
  serviceTag?: string;
  warehouseInfo?: { total: number; label: string; tooltip: string } | null;
  isInHouse?: boolean;
  onSelect: () => void;
}) {
  const showAltHint =
    item.altCode &&
    item.altCode !== item.itemCode &&
    item.altCode.trim() !== '0' &&
    item.altCode.trim().toUpperCase() !== '#N/A' &&
    item.altCode.trim().toUpperCase() !== 'N/A';

  const branchQty = item.stockQty ?? 0;
  const hasBranchStock = branchQty > 0;
  const displayPrice = isInHouse
    ? item.ptsPrice > 0
      ? item.ptsPrice
      : item.mrp > 0
        ? item.mrp
        : item.activePriceInclVat
    : item.activePriceInclVat;
  const displayOfferStatus: 'Offer' | 'No Offer' = isInHouse ? 'No Offer' : item.offerStatus;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full text-left px-3 py-2.5 transition-colors cursor-pointer ${
        active
          ? 'bg-blue-50'
          : matchTier === 'pcbu'
            ? 'bg-teal-50/45 hover:bg-teal-50/80'
            : matchTier === 'model'
              ? 'bg-emerald-50/40 hover:bg-emerald-50/70'
              : matchTier === 'similar'
                ? 'bg-amber-50/35 hover:bg-amber-50/70'
                : matchTier === 'alt'
                  ? 'bg-violet-50/40 hover:bg-violet-50/75'
                  : 'hover:bg-slate-50'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-bold font-mono text-slate-900">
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
            {matchTier === 'pcbu' && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold font-sans align-middle bg-teal-100 text-teal-800">
                PCBU
              </span>
            )}
            {matchTier === 'model' && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold font-sans align-middle bg-emerald-100 text-emerald-800">
                Model
              </span>
            )}
            {matchTier === 'similar' && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold font-sans align-middle bg-amber-100 text-amber-900">
                Similar Model
              </span>
            )}
            {matchTier === 'alt' && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold font-sans align-middle bg-violet-100 text-violet-800">
                Alternative Code
              </span>
            )}
            {serviceTag && (
              <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold font-sans align-middle bg-sky-100 text-sky-800 border border-sky-200">
                {serviceTag}
              </span>
            )}
            {showAltHint && (
              <span className="font-normal text-slate-400 ml-1.5">Alt: {item.altCode}</span>
            )}
          </div>
          <div className="text-xs text-slate-700 truncate mt-0.5">{item.description || '—'}</div>
        </div>
        <div className="flex flex-col items-end shrink-0">
          <span className="text-xs font-bold font-mono tabular-nums text-[#1e40af]">
            {displayPrice > 0 ? `৳${fmtInt(displayPrice)}` : 'No price'}
          </span>
          {warehouseInfo !== null && (
            <span
              title={warehouseInfo.tooltip}
              className={`mt-0.5 text-[10px] font-mono tabular-nums leading-snug text-right max-w-[260px] ${
                warehouseInfo.total > 0
                  ? 'font-bold text-emerald-700'
                  : 'font-medium text-slate-400'
              }`}
            >
              {warehouseInfo.label}
            </span>
          )}
        </div>
      </div>
      <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-x-1.5 tabular-nums">
        {item.source === 'branch_stock' && (
          <>
            <span
              className={
                hasBranchStock
                  ? 'font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-px rounded'
                  : 'font-medium text-slate-400'
              }
            >
              Stock {fmtSmartQty(branchQty)}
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
            displayOfferStatus === 'Offer' ? 'font-semibold text-emerald-700' : 'text-slate-600'
          }
        >
          {displayOfferStatus}
        </span>
        <span aria-hidden="true">·</span>
        <span>VAT {item.vatRate === 0.075 ? '7.5%' : '15%'}</span>
        {!isInHouse &&
          item.source === 'branch_stock' &&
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
