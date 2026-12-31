import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useDrawerBackAndSwipe } from '../hooks/useMobileGestures';
import type { CurrentStockEntry } from '../types';
import {
  autoFillSlotsFromProfile,
  buildServicingQuoteCsv,
  classifyServicingItem,
  computeSlotPricing,
  createDefaultServicingSlots,
  createNewSlot,
  SERVICING_CATEGORIES,
  slugifyModelKey,
  type ServicingCategory,
  type ServicingDataset,
  type ServicingDiscountType,
  type ServicingModelKit,
  type ServicingModelProfile,
  type ServicingSlotConfig,
  type ServicingSuggestion,
  type SlotPricingBreakdown,
} from '../utils/servicingEngine';
import { formatMoney } from '../utils/vehicleEngine';
import { formatQty, triggerCsvDownload, type ParsedOpenJobCards } from '../utils/reportEngine';
import {
  ServicingEstimatePrint,
  type ServicingEstimateDetails,
} from './ServicingEstimatePrint';
import { printWithFilename } from '../utils/printHelper';

type ModelListFilter = 'all' | 'saved' | 'with_history';

function formatTodayPrintDate(): string {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${dd}-${months[now.getMonth()]}-${now.getFullYear()}`;
}

interface VehicleRegOption {
  vehRegNo: string;
  compactKey: string;
  customerName: string;
  model: string;
  chassisNo: string;
  lastIsoDate: string;
}

interface ServicingDashboardProps {
  dataset: ServicingDataset;
  savedKits: Record<string, ServicingModelKit>;
  localDrafts: Record<string, ServicingModelKit>;
  includeCounterSales: boolean;
  onToggleIncludeCounterSales: (next: boolean) => void;
  isAdmin: boolean;
  isLoadingKits: boolean;
  onSaveKitCloud: (kit: Omit<ServicingModelKit, 'updatedAt'>) => Promise<void>;
  onDeleteKitCloud: (modelKey: string) => Promise<void>;
  onUpdateLocalDraft: (kit: ServicingModelKit) => void;
  onClearLocalDraft: (modelKey: string) => void;
  onOpenSetup?: () => void;
  openJobCards?: ParsedOpenJobCards | null;
}

function getPriceShort(p: Pick<SlotPricingBreakdown, 'ptsOfferPrice' | 'mrp' | 'otcOfferPrice' | 'costUnitPrice'>): {
  label: string;
  value: number;
  tone: string;
} {
  if (p.ptsOfferPrice > 0) {
    return { label: 'PTS', value: p.ptsOfferPrice, tone: 'text-[#1e40af]' };
  }
  if (p.mrp > 0) {
    return { label: 'MRP', value: p.mrp, tone: 'text-slate-700' };
  }
  if (p.otcOfferPrice > 0) {
    return { label: 'OTC', value: p.otcOfferPrice, tone: 'text-slate-600' };
  }
  if (p.costUnitPrice > 0) {
    return { label: 'Cost', value: p.costUnitPrice, tone: 'text-amber-700' };
  }
  return { label: '—', value: 0, tone: 'text-slate-400' };
}

function buildInitialWorkingState(
  profile: ServicingModelProfile | null,
  savedKit: ServicingModelKit | undefined,
  draftKit: ServicingModelKit | undefined
): { slots: ServicingSlotConfig[]; labourAmt: number; notes: string } {
  if (draftKit) {
    return {
      slots: draftKit.slots.map((s) => ({ ...s })),
      labourAmt: draftKit.labourAmt,
      notes: draftKit.notes,
    };
  }
  if (savedKit) {
    return {
      slots: savedKit.slots.map((s) => ({ ...s })),
      labourAmt: savedKit.labourAmt,
      notes: savedKit.notes,
    };
  }
  if (profile && profile.allSuggestions.length > 0) {
    return {
      slots: autoFillSlotsFromProfile(profile),
      labourAmt: 0,
      notes: '',
    };
  }
  return {
    slots: createDefaultServicingSlots(),
    labourAmt: 0,
    notes: '',
  };
}

export function ServicingDashboard({
  dataset,
  savedKits,
  localDrafts,
  includeCounterSales,
  onToggleIncludeCounterSales,
  isAdmin,
  isLoadingKits,
  onSaveKitCloud,
  onDeleteKitCloud,
  onUpdateLocalDraft,
  onClearLocalDraft,
  onOpenSetup,
  openJobCards,
}: ServicingDashboardProps) {
  const [modelSearch, setModelSearch] = useState('');
  const [modelFilter, setModelFilter] = useState<ModelListFilter>('all');
  const [selectedModelKey, setSelectedModelKey] = useState<string>('');
  const [activeSlotId, setActiveSlotId] = useState<string>('');
  const [expandedSuggestions, setExpandedSuggestions] = useState<Record<string, boolean>>({});
  const [pickerSlotId, setPickerSlotId] = useState<string | null>(null);
  const [pickerCategory, setPickerCategory] = useState<ServicingCategory>('oil_filter');
  const [pickerQuery, setPickerQuery] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedQuote, setCopiedQuote] = useState(false);
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  useDrawerBackAndSwipe(showPrintPreview, () => setShowPrintPreview(false), 'servicing-preview');
  useDrawerBackAndSwipe(Boolean(pickerSlotId), () => setPickerSlotId(null), 'servicing-picker');
  const [regDropdownOpen, setRegDropdownOpen] = useState(false);
  const [estimateDetails, setEstimateDetails] = useState<ServicingEstimateDetails>(() => ({
    vehRegNo: '',
    customerName: '',
    address: '',
    runningKm: '',
    deliveryDate: '',
    printDate: formatTodayPrintDate(),
  }));

  // Deduplicated Vehicle Reg. No. lookup list from All Open JobCard
  const vehicleRegOptions = useMemo<VehicleRegOption[]>(() => {
    const entries = openJobCards?.entries ?? [];
    const byReg = new Map<string, VehicleRegOption>();
    for (const e of entries) {
      const reg = (e.vehRegNo ?? '').trim();
      if (!reg) continue;
      const compactKey = reg.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!compactKey || compactKey === 'NA' || compactKey === 'NIL') continue;
      const iso = e.isoDate ?? '';
      const existing = byReg.get(compactKey);
      if (!existing || (iso && iso > existing.lastIsoDate)) {
        byReg.set(compactKey, {
          vehRegNo: reg,
          compactKey,
          customerName: (e.customerName ?? '').trim() || existing?.customerName || '',
          model: (e.model ?? '').trim() || existing?.model || '',
          chassisNo: (e.chassisNo ?? '').trim() || existing?.chassisNo || '',
          lastIsoDate: iso || existing?.lastIsoDate || '',
        });
      }
    }
    return Array.from(byReg.values()).sort((a, b) =>
      (b.lastIsoDate || '').localeCompare(a.lastIsoDate || '') || a.vehRegNo.localeCompare(b.vehRegNo)
    );
  }, [openJobCards]);

  const matchingRegOptions = useMemo(() => {
    const q = estimateDetails.vehRegNo.trim().toLowerCase();
    if (!q) return vehicleRegOptions.slice(0, 12);
    return vehicleRegOptions
      .filter(
        (v) =>
          v.vehRegNo.toLowerCase().includes(q) ||
          v.customerName.toLowerCase().includes(q) ||
          v.chassisNo.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [vehicleRegOptions, estimateDetails.vehRegNo]);

  // Build unified model list (from Job Card / Issue history + any saved kits not in current sheet)
  const combinedModels = useMemo(() => {
    const byKey = new Map<string, ServicingModelProfile>();
    for (const m of dataset.models) {
      byKey.set(m.modelKey, m);
    }
    for (const kit of Object.values(savedKits)) {
      if (!byKey.has(kit.modelKey)) {
        byKey.set(kit.modelKey, {
          modelKey: kit.modelKey,
          modelName: kit.modelName,
          jobCardCount: 0,
          totalJobCardCount: 0,
          vehicleCount: 0,
          lastVisitIso: null,
          suggestions: {
            engine_oil: [],
            oil_filter: [],
            fuel_filter: [],
            air_filter: [],
            extra: [],
          },
          allSuggestions: [],
          typicalCounts: {
            engine_oil: 1,
            oil_filter: 1,
            fuel_filter: 2,
            air_filter: 2,
          },
        });
      }
    }
    return Array.from(byKey.values()).sort((a, b) => {
      const aSaved = Boolean(savedKits[a.modelKey]) ? 1 : 0;
      const bSaved = Boolean(savedKits[b.modelKey]) ? 1 : 0;
      if (aSaved !== bSaved) return bSaved - aSaved;
      if (b.allSuggestions.length !== a.allSuggestions.length) {
        return b.allSuggestions.length - a.allSuggestions.length;
      }
      if (b.totalJobCardCount !== a.totalJobCardCount) {
        return b.totalJobCardCount - a.totalJobCardCount;
      }
      return a.modelName.localeCompare(b.modelName);
    });
  }, [dataset.models, savedKits]);

  const savedCount = Object.keys(savedKits).length;

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return combinedModels.filter((m) => {
      if (modelFilter === 'saved' && !savedKits[m.modelKey]) return false;
      if (modelFilter === 'with_history' && m.allSuggestions.length === 0) return false;
      if (!q) return true;
      return m.modelName.toLowerCase().includes(q);
    });
  }, [combinedModels, modelSearch, modelFilter, savedKits]);

  // Select first available model automatically
  useEffect(() => {
    if (combinedModels.length === 0) return;
    if (!selectedModelKey || !combinedModels.some((m) => m.modelKey === selectedModelKey)) {
      setSelectedModelKey(combinedModels[0].modelKey);
    }
  }, [combinedModels, selectedModelKey]);

  const selectedProfile = useMemo(
    () => combinedModels.find((m) => m.modelKey === selectedModelKey) ?? null,
    [combinedModels, selectedModelKey]
  );

  const savedKit = selectedProfile ? savedKits[selectedProfile.modelKey] : undefined;
  const draftKit = selectedProfile ? localDrafts[selectedProfile.modelKey] : undefined;

  const workingState = useMemo(
    () => buildInitialWorkingState(selectedProfile, savedKit, draftKit),
    [selectedProfile, savedKit, draftKit]
  );

  const slots = workingState.slots;
  const labourAmt = workingState.labourAmt;
  const notes = workingState.notes;

  // Clear notice when switching models
  useEffect(() => {
    setSaveNotice(null);
    setActiveSlotId('');
  }, [selectedModelKey]);

  // Close modals on Escape
  useEffect(() => {
    if (!pickerSlotId && !showPrintPreview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPickerSlotId(null);
        setShowPrintPreview(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickerSlotId, showPrintPreview]);

  const handleSelectVehicleReg = (opt: VehicleRegOption) => {
    // Populate Veh. Reg. No. and Customer Name from All Open JobCard; keep KM & Address BLANK!
    setEstimateDetails((prev) => ({
      ...prev,
      vehRegNo: opt.vehRegNo,
      customerName: opt.customerName,
      address: '',
      runningKm: '',
    }));
    setRegDropdownOpen(false);
    if (opt.model) {
      const targetKey = slugifyModelKey(opt.model);
      if (combinedModels.some((m) => m.modelKey === targetKey)) {
        setSelectedModelKey(targetKey);
      }
    }
  };

  const handleClearEstimateDetails = () => {
    setEstimateDetails({
      vehRegNo: '',
      customerName: '',
      address: '',
      runningKm: '',
      deliveryDate: '',
      printDate: formatTodayPrintDate(),
    });
    setRegDropdownOpen(false);
  };

  const commitWorking = (
    nextSlots: ServicingSlotConfig[],
    nextLabour = labourAmt,
    nextNotes = notes
  ) => {
    if (!selectedProfile) return;
    onUpdateLocalDraft({
      modelKey: selectedProfile.modelKey,
      modelName: selectedProfile.modelName,
      labourAmt: nextLabour,
      notes: nextNotes,
      slots: nextSlots,
      updatedAt: null,
    });
  };

  // Compute live pricing for every slot
  const slotPricings = useMemo(
    () => slots.map((s) => computeSlotPricing(s, dataset)),
    [slots, dataset]
  );

  const summary = useMemo(() => {
    const byCategory: Record<ServicingCategory, { gross: number; discount: number; net: number; count: number }> = {
      engine_oil: { gross: 0, discount: 0, net: 0, count: 0 },
      oil_filter: { gross: 0, discount: 0, net: 0, count: 0 },
      fuel_filter: { gross: 0, discount: 0, net: 0, count: 0 },
      air_filter: { gross: 0, discount: 0, net: 0, count: 0 },
      extra: { gross: 0, discount: 0, net: 0, count: 0 },
    };

    let grossTotal = 0;
    let discountTotal = 0;
    let netPartsTotal = 0;
    let filledCount = 0;
    let ptsCount = 0;
    let mrpCount = 0;
    let otherCount = 0;

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const p = slotPricings[i];
      if (!p.hasItem) continue;
      filledCount += 1;
      if (p.priceSource === 'pts') ptsCount += 1;
      else if (p.priceSource === 'mrp') mrpCount += 1;
      else otherCount += 1;

      grossTotal += p.grossAmount;
      discountTotal += p.discountAmount;
      netPartsTotal += p.netAmount;

      const cat = byCategory[slot.category];
      cat.gross += p.grossAmount;
      cat.discount += p.discountAmount;
      cat.net += p.netAmount;
      cat.count += 1;
    }

    return {
      byCategory,
      grossTotal,
      discountTotal,
      netPartsTotal,
      grandTotal: netPartsTotal + Math.max(0, labourAmt),
      filledCount,
      emptyCount: Math.max(0, slots.length - filledCount),
      ptsCount,
      mrpCount,
      otherCount,
    };
  }, [slots, slotPricings, labourAmt]);

  const handleAssignSuggestion = (category: ServicingCategory, sugg: ServicingSuggestion) => {
    const catSlots = slots.filter((s) => s.category === category);
    if (catSlots.length === 0) {
      const created = createNewSlot(category, 0);
      created.itemCode = sugg.itemCode;
      created.description = sugg.description;
      created.qty = Math.max(1, Math.round(sugg.avgQtyPerJc));
      commitWorking([...slots, created]);
      return;
    }

    // Target: active slot if inside this category, else first empty slot in category, else first slot in category
    let target =
      catSlots.find((s) => s.id === activeSlotId) ??
      catSlots.find((s) => !s.itemCode.trim()) ??
      catSlots[0];

    const suggestedQty = Math.max(1, Math.round(sugg.avgQtyPerJc));
    const nextSlots = slots.map((s) =>
      s.id === target.id
        ? {
            ...s,
            itemCode: sugg.itemCode,
            description: sugg.description,
            qty: suggestedQty,
            // Reset discount when item changes
            discountValue: 0,
          }
        : s
    );

    // Advance active target smoothly to the next empty slot in the same category (great for 2-filter setups!)
    const nextEmpty = nextSlots.find(
      (s) => s.category === category && s.id !== target.id && !s.itemCode.trim()
    );
    setActiveSlotId(nextEmpty ? nextEmpty.id : target.id);
    commitWorking(nextSlots);
  };

  const handlePickStockEntry = (entry: CurrentStockEntry) => {
    if (!pickerSlotId) return;
    const nextSlots = slots.map((s) =>
      s.id === pickerSlotId
        ? {
            ...s,
            itemCode: entry.itemCode,
            description: entry.description,
            qty: s.qty > 0 ? s.qty : 1,
            discountValue: 0,
          }
        : s
    );
    setPickerSlotId(null);
    setPickerQuery('');
    commitWorking(nextSlots);
  };

  const handleUpdateSlot = (slotId: string, updates: Partial<ServicingSlotConfig>) => {
    const nextSlots = slots.map((s) => (s.id === slotId ? { ...s, ...updates } : s));
    commitWorking(nextSlots);
  };

  const handleAddSlot = (category: ServicingCategory) => {
    const countInCat = slots.filter((s) => s.category === category).length;
    const added = createNewSlot(category, countInCat);
    // Insert at the end of that category group
    let insertIdx = slots.length;
    for (let i = slots.length - 1; i >= 0; i--) {
      if (slots[i].category === category) {
        insertIdx = i + 1;
        break;
      }
    }
    const nextSlots = [...slots.slice(0, insertIdx), added, ...slots.slice(insertIdx)];
    setActiveSlotId(added.id);
    commitWorking(nextSlots);
  };

  const handleClearOrRemoveSlot = (slot: ServicingSlotConfig) => {
    const catCount = slots.filter((s) => s.category === slot.category).length;
    const meta = SERVICING_CATEGORIES.find((c) => c.id === slot.category);
    const minSlots = meta?.defaultSlotCount ?? 0;

    if (slot.itemCode.trim()) {
      // First clear the item
      handleUpdateSlot(slot.id, {
        itemCode: '',
        description: '',
        qty: 1,
        discountValue: 0,
      });
      return;
    }

    if (catCount > minSlots) {
      commitWorking(slots.filter((s) => s.id !== slot.id));
    }
  };

  const handleAutoFill = () => {
    if (!selectedProfile) return;
    commitWorking(autoFillSlotsFromProfile(selectedProfile), labourAmt, notes);
    setSaveNotice({
      type: 'ok',
      text: 'Auto-filled from the most used Engine Oil and Filters in Issue Report history.',
    });
  };

  const handleClearAll = () => {
    commitWorking(createDefaultServicingSlots(), 0, '');
    setSaveNotice(null);
  };

  const handleResetToSaved = () => {
    if (!selectedProfile) return;
    onClearLocalDraft(selectedProfile.modelKey);
    setSaveNotice(null);
  };

  const handleSaveToCloud = async () => {
    if (!selectedProfile || !isAdmin) return;
    setIsSaving(true);
    setSaveNotice(null);
    try {
      await onSaveKitCloud({
        modelKey: selectedProfile.modelKey,
        modelName: selectedProfile.modelName,
        labourAmt,
        notes,
        slots,
      });
      onClearLocalDraft(selectedProfile.modelKey);
      setSaveNotice({
        type: 'ok',
        text: `Saved "${selectedProfile.modelName}" servicing kit in this browser.`,
      });
    } catch (err) {
      setSaveNotice({
        type: 'err',
        text:
          err instanceof Error && !err.message.startsWith('{')
            ? err.message
            : 'Could not save servicing kit in browser storage.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteSaved = async () => {
    if (!selectedProfile || !isAdmin || !savedKit) return;
    setIsSaving(true);
    setSaveNotice(null);
    try {
      await onDeleteKitCloud(selectedProfile.modelKey);
      onClearLocalDraft(selectedProfile.modelKey);
      setSaveNotice({
        type: 'ok',
        text: `Removed saved kit for "${selectedProfile.modelName}".`,
      });
    } catch (err) {
      setSaveNotice({
        type: 'err',
        text:
          err instanceof Error && !err.message.startsWith('{')
            ? err.message
            : 'Could not remove saved kit.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleExportCsv = () => {
    if (!selectedProfile) return;
    const csv = buildServicingQuoteCsv({
      modelName: selectedProfile.modelName,
      slots,
      pricings: slotPricings,
      grossTotal: summary.grossTotal,
      discountTotal: summary.discountTotal,
      netPartsTotal: summary.netPartsTotal,
      labourAmt,
      notes,
    });
    const fileSlug = selectedProfile.modelKey || 'servicing';
    triggerCsvDownload(`servicing-cost-${fileSlug}.csv`, csv);
  };

  const handleCopyQuote = async () => {
    if (!selectedProfile) return;
    const lines: string[] = [
      `General Servicing Spare Parts — ${selectedProfile.modelName}`,
      '',
    ];
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      const p = slotPricings[i];
      if (!p.hasItem) continue;
      const discText =
        p.canDiscount && p.discountAmount > 0
          ? ` (Disc: -${formatMoney(p.discountAmount)})`
          : '';
      lines.push(
        `${s.label}: ${p.itemCode} — ${p.description} | Qty ${formatQty(p.qty)} × ${formatMoney(p.unitPrice)} [${p.priceLabel}]${discText} = ${formatMoney(p.netAmount)}`
      );
    }
    lines.push('');
    if (summary.discountTotal > 0) {
      lines.push(`Gross Parts: ${formatMoney(summary.grossTotal)}`);
      lines.push(`MRP Discount: -${formatMoney(summary.discountTotal)}`);
    }
    lines.push(`Total Spare Parts Cost: ${formatMoney(summary.netPartsTotal)}`);
    if (labourAmt > 0) {
      lines.push(`Labour Charge: ${formatMoney(labourAmt)}`);
      lines.push(`Grand Total: ${formatMoney(summary.grandTotal)}`);
    }
    if (notes.trim()) {
      lines.push(`Note: ${notes.trim()}`);
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedQuote(true);
      setTimeout(() => setCopiedQuote(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  // Filtered Current Stock list for the picker modal
  const pickerResults = useMemo(() => {
    if (!pickerSlotId) return [];
    const q = pickerQuery.trim().toLowerCase();
    const entries = dataset.stockEntries;
    if (q) {
      return entries
        .filter((e) => {
          const hay = `${e.itemCode} ${e.description} ${e.alternatorItemCode} ${e.model} ${e.group}`.toLowerCase();
          return hay.includes(q);
        })
        .slice(0, 60);
    }

    // When search is empty, prioritize matching category items (Engine Oil / Oil Filter / Fuel Filter / Air Filter)
    if (pickerCategory !== 'extra') {
      const matched = entries.filter((e) => {
        const res = classifyServicingItem({
          itemCode: e.itemCode,
          description: e.description,
          group: e.group,
        });
        return res.category === pickerCategory;
      });
      if (matched.length > 0) return matched.slice(0, 60);
    }
    return entries.slice(0, 60);
  }, [pickerSlotId, pickerQuery, pickerCategory, dataset.stockEntries]);

  // Empty state if neither stock nor job card history is loaded yet
  if (combinedModels.length === 0 && dataset.stockEntries.length === 0) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
        <h2 className="text-base font-semibold text-slate-900">No Vehicle or Stock Data Loaded Yet</h2>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Sync your Google Sheet containing All Open JobCard, Issue Report, and Current Stock so
          the Servicing tab can automatically detect oils and filters for every vehicle model.
        </p>
        {onOpenSetup && (
          <button
            type="button"
            onClick={onOpenSetup}
            className="mt-2 px-4 py-2 text-sm font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] cursor-pointer"
          >
            Open Sheet Setup
          </button>
        )}
      </section>
    );
  }

  const hasDraftDiff = Boolean(draftKit);

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="no-print flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            General Servicing Parts & Cost
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5 tabular-nums">
            {combinedModels.length} vehicle models
            <span className="mx-1.5" aria-hidden="true">·</span>
            {savedCount} saved {savedCount === 1 ? 'kit' : 'kits'}
            <span className="mx-1.5" aria-hidden="true">·</span>
            {dataset.totalCatalogStockItems.toLocaleString('en-US')} stock items
            <span className="mx-1.5" aria-hidden="true">·</span>
            Discount applies only to MRP items (not PTS Offer)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleIncludeCounterSales(!includeCounterSales)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              includeCounterSales
                ? 'bg-[#1e40af] text-white border-[#1e40af]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {includeCounterSales ? 'Counter Sale: Included' : 'Include Counter Sale'}
          </button>

          <button
            type="button"
            onClick={() => void handleCopyQuote()}
            disabled={!selectedProfile || summary.filledCount === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedQuote ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {copiedQuote ? 'Copied' : 'Copy Quote'}
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!selectedProfile || summary.filledCount === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            CSV
          </button>

          <button
            type="button"
            onClick={() =>
              printWithFilename(
                `Servicing-Estimate-${selectedProfile?.modelName || 'Model'}${
                  estimateDetails.vehRegNo ? `-${estimateDetails.vehRegNo}` : ''
                }`,
                40
              )
            }
            disabled={!selectedProfile || summary.filledCount === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Print
          </button>
        </div>
      </div>

      {/* Main 2-Column Layout */}
      <div className="no-print grid grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)] gap-5 items-start">
        {/* Left: Searchable Vehicle Model Selector Rail */}
        <aside className="no-print bg-white border border-slate-200 rounded-xl overflow-hidden lg:sticky lg:top-[72px]">
          <div className="p-3 border-b border-slate-200 space-y-2.5">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={modelSearch}
                onChange={(e) => setModelSearch(e.target.value)}
                placeholder="Search vehicle model..."
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1e40af] focus:bg-white transition-colors"
              />
              {modelSearch && (
                <button
                  type="button"
                  onClick={() => setModelSearch('')}
                  aria-label="Clear model search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'saved', label: `Saved (${savedCount})` },
                  { id: 'with_history', label: 'History' },
                ] as { id: ModelListFilter; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setModelFilter(opt.id)}
                  className={`flex-1 py-1 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    modelFilter === opt.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="max-h-[420px] lg:max-h-[calc(100vh-220px)] overflow-y-auto divide-y divide-slate-100">
            {isLoadingKits && combinedModels.length === 0 ? (
              <div className="p-4 text-xs text-slate-500">Loading models...</div>
            ) : filteredModels.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">
                No models match this filter.
              </div>
            ) : (
              filteredModels.map((m) => {
                const isSelected = m.modelKey === selectedModelKey;
                const isSaved = Boolean(savedKits[m.modelKey]);
                const isDraft = Boolean(localDrafts[m.modelKey]);
                return (
                  <button
                    key={m.modelKey}
                    type="button"
                    onClick={() => setSelectedModelKey(m.modelKey)}
                    className={`w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer ${
                      isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`text-xs leading-snug ${
                          isSelected ? 'font-semibold text-[#1e40af]' : 'font-medium text-slate-900'
                        }`}
                      >
                        {m.modelName}
                      </span>
                      {isSaved && (
                        <span className="text-[11px] font-medium text-emerald-700 whitespace-nowrap shrink-0">
                          Saved
                        </span>
                      )}
                      {!isSaved && isDraft && (
                        <span className="text-[11px] font-medium text-amber-700 whitespace-nowrap shrink-0">
                          Draft
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {m.jobCardCount} JCs
                      <span className="mx-1" aria-hidden="true">·</span>
                      {m.allSuggestions.length} oil/filters
                      {isSaved && isDraft && (
                        <>
                          <span className="mx-1" aria-hidden="true">·</span>
                          <span className="text-amber-700">edited</span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right: Servicing Kit Builder & Cost Breakdown */}
        <section className="space-y-4 min-w-0">
          {!selectedProfile ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              Select a vehicle model on the left to build its servicing parts list.
            </div>
          ) : (
            <>
              {/* Selected Model Header & Primary Actions (hidden when printing — dedicated portrait estimate prints instead) */}
              <div className="no-print bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
                <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 pb-4 border-b border-slate-200">
                  <div className="min-w-0">
                    <h2 className="text-lg font-bold text-slate-900 leading-tight">
                      {selectedProfile.modelName}
                    </h2>
                    <p className="text-xs text-slate-500 mt-1 tabular-nums">
                      {selectedProfile.jobCardCount} workshop JCs
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {selectedProfile.vehicleCount} vehicles
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {selectedProfile.allSuggestions.length} suggested oils/filters from Issue Report
                      {savedKit?.updatedAt && (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="text-emerald-700 font-medium">
                            Saved kit
                          </span>
                        </>
                      )}
                      {hasDraftDiff && (
                        <>
                          <span className="mx-1.5" aria-hidden="true">·</span>
                          <span className="text-amber-700 font-medium">
                            {isAdmin ? 'Unsaved changes' : 'Local edit'}
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowPrintPreview(true)}
                      disabled={summary.filledCount === 0}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      Preview Estimate
                    </button>

                    <button
                      type="button"
                      onClick={handleAutoFill}
                      disabled={selectedProfile.allSuggestions.length === 0}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      Auto-fill
                    </button>

                    {hasDraftDiff && (
                      <button
                        type="button"
                        onClick={handleResetToSaved}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        Reset
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleClearAll}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Clear
                    </button>

                    {isAdmin && savedKit && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteSaved()}
                        disabled={isSaving}
                        title="Delete saved kit"
                        aria-label="Delete saved kit"
                        className="inline-flex items-center justify-center p-1.5 text-slate-500 bg-white border border-slate-300 rounded-lg hover:text-red-700 hover:border-red-200 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => void handleSaveToCloud()}
                        disabled={isSaving}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" aria-hidden="true" />
                        {isSaving ? 'Saving...' : 'Save Kit'}
                      </button>
                    )}
                  </div>
                </div>

                {saveNotice && (
                  <div
                    role="status"
                    className={`no-print mt-3 px-3.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2 ${
                      saveNotice.type === 'ok'
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-red-50 text-red-800 border border-red-200'
                    }`}
                  >
                    <span>{saveNotice.text}</span>
                    <button
                      type="button"
                      onClick={() => setSaveNotice(null)}
                      aria-label="Dismiss message"
                      className="text-current opacity-70 hover:opacity-100 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}

                {/* Quick Summary Strip right under model header */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-b border-slate-200">
                  <div>
                    <div className="text-xs text-slate-500">Total Spare Parts Cost</div>
                    <div className="text-2xl font-bold font-mono tabular-nums text-[#1e40af] mt-0.5">
                      {formatMoney(summary.netPartsTotal)}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {summary.filledCount} selected · {summary.emptyCount} empty
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Gross Parts Total</div>
                    <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                      {formatMoney(summary.grossTotal)}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {summary.ptsCount} PTS Offer · {summary.mrpCount} MRP
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">MRP Discount</div>
                    <div
                      className={`text-xl font-semibold font-mono tabular-nums mt-1 ${
                        summary.discountTotal > 0 ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {summary.discountTotal > 0 ? `-${formatMoney(summary.discountTotal)}` : '0'}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Only on MRP items
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">
                      {labourAmt > 0 ? 'Grand Total (+ Labour)' : 'Engine Oil + Filters'}
                    </div>
                    <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                      {labourAmt > 0
                        ? formatMoney(summary.grandTotal)
                        : formatMoney(
                            summary.byCategory.engine_oil.net +
                              summary.byCategory.oil_filter.net +
                              summary.byCategory.fuel_filter.net +
                              summary.byCategory.air_filter.net
                          )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {labourAmt > 0
                        ? `Labour ${formatMoney(labourAmt)}`
                        : `Oil ${formatMoney(summary.byCategory.engine_oil.net)} · Filters ${formatMoney(
                            summary.byCategory.oil_filter.net +
                              summary.byCategory.fuel_filter.net +
                              summary.byCategory.air_filter.net
                          )}`}
                    </div>
                  </div>
                </div>

                {/* Category Sections (Hairline-divided — no nested card boxes) */}
                <div className="divide-y divide-slate-200">
                  {SERVICING_CATEGORIES.map((cat) => {
                    const catSlots = slots
                      .map((slot, index) => ({ slot, pricing: slotPricings[index] }))
                      .filter((x) => x.slot.category === cat.id);
                    const catSuggestions = selectedProfile.suggestions[cat.id];
                    const catSubtotal = summary.byCategory[cat.id].net;
                    const showAllSuggs = Boolean(expandedSuggestions[`${selectedProfile.modelKey}_${cat.id}`]);
                    const visibleSuggs = showAllSuggs ? catSuggestions : catSuggestions.slice(0, 6);
                    const selectedCodesInCat = new Set(
                      catSlots
                        .map((x) => x.pricing.normalizedCode)
                        .filter(Boolean)
                    );

                    // Hide "Other" section in print when empty
                    if (cat.id === 'extra' && catSlots.length === 0) {
                      return (
                        <div key={cat.id} className="no-print py-3.5 flex items-center justify-between gap-3">
                          <div className="text-xs text-slate-500">
                            Need another servicing item (water separator, coolant, drain washer)?
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAddSlot('extra')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            Add Extra Part
                          </button>
                        </div>
                      );
                    }

                    return (
                      <div key={cat.id} className="py-4 space-y-3">
                        {/* Category Header */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-baseline gap-2.5">
                              <h3 className="text-sm font-semibold text-slate-900">
                                {cat.label}
                              </h3>
                              <span className="text-xs font-mono tabular-nums text-slate-500">
                                {formatMoney(catSubtotal)}
                              </span>
                            </div>
                            <p className="no-print text-[11px] text-slate-500 mt-0.5">
                              {cat.hint}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleAddSlot(cat.id)}
                            className="no-print inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            Add Slot
                          </button>
                        </div>

                        {/* Slot Rows Table */}
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs border-collapse min-w-[700px]">
                            <thead>
                              <tr className="text-[11px] text-slate-500 border-b border-slate-200">
                                <th className="text-left font-medium py-1.5 pr-3 w-[138px]">Slot</th>
                                <th className="text-left font-medium py-1.5 px-2">Part Code / Description</th>
                                <th className="text-right font-medium py-1.5 px-2 w-[78px]">Qty</th>
                                <th className="text-right font-medium py-1.5 px-2 w-[112px]">Rate</th>
                                <th className="text-right font-medium py-1.5 px-2 w-[158px]">Discount (MRP only)</th>
                                <th className="text-right font-medium py-1.5 pl-2 w-[100px]">Amount</th>
                                <th className="no-print text-right font-medium py-1.5 pl-2 w-[62px]" aria-label="Actions" />
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {catSlots.map(({ slot, pricing }) => {
                                const isActiveTarget = activeSlotId === slot.id;
                                return (
                                  <tr
                                    key={slot.id}
                                    onClick={() => setActiveSlotId(slot.id)}
                                    className={`transition-colors ${
                                      isActiveTarget
                                        ? 'bg-blue-50/70'
                                        : 'hover:bg-slate-50/80'
                                    }`}
                                  >
                                    {/* Slot Label */}
                                    <td className="py-2.5 pr-3 align-middle">
                                      <button
                                        type="button"
                                        onClick={() => setActiveSlotId(slot.id)}
                                        className={`text-left text-xs whitespace-nowrap cursor-pointer ${
                                          isActiveTarget
                                            ? 'font-semibold text-[#1e40af]'
                                            : 'font-medium text-slate-700'
                                        }`}
                                      >
                                        {slot.label}
                                      </button>
                                      {isActiveTarget && (
                                        <div className="no-print text-[10px] text-[#1e40af]">
                                          Active slot
                                        </div>
                                      )}
                                    </td>

                                    {/* Selected Item */}
                                    <td className="py-2.5 px-2 align-middle">
                                      {pricing.hasItem ? (
                                        <div>
                                          <div className="flex flex-wrap items-baseline gap-x-2">
                                            <span className="font-mono font-semibold text-slate-900">
                                              {pricing.itemCode}
                                            </span>
                                            <span className="text-slate-700">
                                              {pricing.description || '—'}
                                            </span>
                                          </div>
                                          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                            {pricing.itemSourceType ? `${pricing.itemSourceType} Items` : 'Stock item'}
                                            <span className="mx-1.5" aria-hidden="true">·</span>
                                            {pricing.inCurrentStock ? (
                                              <span
                                                className={
                                                  pricing.stockQty > 0
                                                    ? 'text-slate-600'
                                                    : 'text-red-700 font-medium'
                                                }
                                              >
                                                Stock: {formatQty(pricing.stockQty)}
                                              </span>
                                            ) : (
                                              <span className="text-amber-700">Not in Current Stock</span>
                                            )}
                                            {pricing.priceSource === 'pts' && pricing.mrp > 0 && (
                                              <>
                                                <span className="mx-1.5" aria-hidden="true">·</span>
                                                <span>MRP {formatMoney(pricing.mrp)}</span>
                                              </>
                                            )}
                                          </div>
                                        </div>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setActiveSlotId(slot.id);
                                            setPickerSlotId(slot.id);
                                            setPickerCategory(slot.category);
                                            setPickerQuery('');
                                          }}
                                          className="no-print text-xs text-slate-500 hover:text-[#1e40af] underline decoration-slate-300 hover:decoration-[#1e40af] underline-offset-2 cursor-pointer"
                                        >
                                          Click a suggestion below or search Current Stock
                                        </button>
                                      )}
                                    </td>

                                    {/* Qty */}
                                    <td className="py-2.5 px-2 text-right align-middle">
                                      <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        aria-label={`${slot.label} quantity`}
                                        value={slot.qty === 0 ? '' : slot.qty}
                                        onClick={(e) => e.stopPropagation()}
                                        onChange={(e) => {
                                          const raw = e.target.value;
                                          const num = raw === '' ? 0 : Number.parseFloat(raw);
                                          handleUpdateSlot(slot.id, {
                                            qty: Number.isFinite(num) && num >= 0 ? num : 0,
                                          });
                                        }}
                                        className="w-16 px-2 py-1 text-right font-mono tabular-nums text-xs bg-white border border-slate-200 rounded-md text-slate-900 focus:outline-none focus:border-[#1e40af] print-input"
                                      />
                                    </td>

                                    {/* Rate + Price Basis */}
                                    <td className="py-2.5 px-2 text-right align-middle tabular-nums">
                                      {pricing.hasItem ? (
                                        <div>
                                          <div className="font-mono font-medium text-slate-900">
                                            {formatMoney(pricing.unitPrice)}
                                          </div>
                                          <div
                                            className={`text-[11px] font-medium ${
                                              pricing.priceSource === 'pts'
                                                ? 'text-[#1e40af]'
                                                : pricing.priceSource === 'mrp'
                                                ? 'text-slate-600'
                                                : pricing.priceSource === 'cost'
                                                ? 'text-amber-700'
                                                : 'text-slate-500'
                                            }`}
                                          >
                                            {pricing.priceLabel}
                                          </div>
                                        </div>
                                      ) : (
                                        <span className="text-slate-300">—</span>
                                      )}
                                    </td>

                                    {/* Discount — ONLY shown for MRP items! */}
                                    <td
                                      className="py-2.5 px-2 text-right align-middle"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      {!pricing.hasItem ? (
                                        <span className="text-slate-300">—</span>
                                      ) : pricing.canDiscount ? (
                                        <div className="flex flex-col items-end gap-0.5">
                                          <div className="inline-flex items-center border border-slate-200 rounded-md bg-white overflow-hidden">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                const nextType: ServicingDiscountType =
                                                  slot.discountType === 'percent'
                                                    ? 'amount'
                                                    : 'percent';
                                                handleUpdateSlot(slot.id, {
                                                  discountType: nextType,
                                                  discountValue: 0,
                                                });
                                              }}
                                              title="Switch between % and Tk discount"
                                              className="px-1.5 py-1 text-[11px] font-medium text-slate-600 bg-slate-50 border-r border-slate-200 hover:bg-slate-100 cursor-pointer no-print"
                                            >
                                              {slot.discountType === 'percent' ? '%' : 'Tk'}
                                            </button>
                                            <input
                                              type="number"
                                              min="0"
                                              max={slot.discountType === 'percent' ? 100 : undefined}
                                              step="any"
                                              placeholder="0"
                                              aria-label={`${slot.label} MRP discount`}
                                              value={slot.discountValue === 0 ? '' : slot.discountValue}
                                              onChange={(e) => {
                                                const raw = e.target.value;
                                                let num = raw === '' ? 0 : Number.parseFloat(raw);
                                                if (!Number.isFinite(num) || num < 0) num = 0;
                                                if (slot.discountType === 'percent' && num > 100) num = 100;
                                                handleUpdateSlot(slot.id, { discountValue: num });
                                              }}
                                              className="w-16 px-2 py-1 text-right font-mono tabular-nums text-xs text-slate-900 placeholder:text-slate-300 focus:outline-none print-input"
                                            />
                                          </div>
                                          {pricing.discountAmount > 0 && (
                                            <span className="text-[10px] font-mono tabular-nums text-emerald-700">
                                              -{formatMoney(pricing.discountAmount)}
                                            </span>
                                          )}
                                        </div>
                                      ) : (
                                        <span className="text-[11px] text-slate-400">
                                          {pricing.priceSource === 'pts'
                                            ? 'No discount (PTS)'
                                            : pricing.priceSource === 'otc'
                                            ? 'No discount (OTC)'
                                            : '—'}
                                        </span>
                                      )}
                                    </td>

                                    {/* Line Net Amount */}
                                    <td className="py-2.5 pl-2 text-right align-middle font-mono tabular-nums">
                                      {pricing.hasItem ? (
                                        <div>
                                          {pricing.discountAmount > 0 && (
                                            <div className="text-[10px] text-slate-400 line-through">
                                              {formatMoney(pricing.grossAmount)}
                                            </div>
                                          )}
                                          <div className="font-semibold text-slate-900">
                                            {formatMoney(pricing.netAmount)}
                                          </div>
                                        </div>
                                      ) : (
                                        <span className="text-slate-300">—</span>
                                      )}
                                    </td>

                                    {/* Row Actions */}
                                    <td
                                      className="no-print py-2.5 pl-2 text-right align-middle whitespace-nowrap"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActiveSlotId(slot.id);
                                          setPickerSlotId(slot.id);
                                          setPickerCategory(slot.category);
                                          setPickerQuery('');
                                        }}
                                        title="Search Current Stock"
                                        aria-label={`Search stock for ${slot.label}`}
                                        className="p-1 text-slate-400 hover:text-[#1e40af] rounded transition-colors cursor-pointer"
                                      >
                                        <Search className="w-3.5 h-3.5" aria-hidden="true" />
                                      </button>
                                      {(pricing.hasItem || catSlots.length > cat.defaultSlotCount) && (
                                        <button
                                          type="button"
                                          onClick={() => handleClearOrRemoveSlot(slot)}
                                          title={pricing.hasItem ? 'Clear part' : 'Remove slot'}
                                          aria-label={
                                            pricing.hasItem
                                              ? `Clear ${slot.label}`
                                              : `Remove ${slot.label}`
                                          }
                                          className="p-1 text-slate-400 hover:text-red-600 rounded transition-colors cursor-pointer"
                                        >
                                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                                        </button>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>

                        {/* 1-Click Suggestions from Issue Report */}
                        {catSuggestions.length > 0 && (
                          <div className="no-print pt-1">
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-[11px] font-medium text-slate-500">
                                From Issue Report ({catSuggestions.length} {catSuggestions.length === 1 ? 'option' : 'options'} — click to assign)
                              </span>
                              {catSuggestions.length > 6 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedSuggestions((prev) => ({
                                      ...prev,
                                      [`${selectedProfile.modelKey}_${cat.id}`]: !showAllSuggs,
                                    }))
                                  }
                                  className="text-[11px] font-medium text-[#1e40af] hover:underline cursor-pointer"
                                >
                                  {showAllSuggs ? 'Show fewer' : `Show all (${catSuggestions.length})`}
                                </button>
                              )}
                            </div>

                            <div className="flex flex-wrap gap-2">
                              {visibleSuggs.map((sugg) => {
                                const alreadyPicked = selectedCodesInCat.has(sugg.normalizedCode);
                                const priceInfo = getPriceShort(sugg);
                                return (
                                  <button
                                    key={sugg.normalizedCode}
                                    type="button"
                                    onClick={() => handleAssignSuggestion(cat.id, sugg)}
                                    className={`text-left px-2.5 py-1.5 rounded-lg border text-xs transition-colors max-w-[310px] cursor-pointer ${
                                      alreadyPicked
                                        ? 'border-[#1e40af] bg-blue-50/70 text-slate-900'
                                        : 'border-slate-200 bg-slate-50/70 hover:bg-white hover:border-slate-300 text-slate-800'
                                    }`}
                                  >
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      {alreadyPicked && (
                                        <Check className="w-3 h-3 text-[#1e40af] shrink-0" aria-hidden="true" />
                                      )}
                                      <span className="font-mono font-semibold text-slate-900 truncate">
                                        {sugg.itemCode}
                                      </span>
                                      {sugg.subTag && (
                                        <span className="text-[10px] font-medium text-slate-500 whitespace-nowrap shrink-0">
                                          · {sugg.subTag}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11px] text-slate-600 truncate mt-0.5">
                                      {sugg.description || 'Unnamed item'}
                                    </div>
                                    <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums flex items-center gap-1.5 whitespace-nowrap">
                                      <span>{sugg.jobCardCount} JCs</span>
                                      <span aria-hidden="true">·</span>
                                      <span className={`font-medium ${priceInfo.tone}`}>
                                        {priceInfo.label} {priceInfo.value > 0 ? formatMoney(priceInfo.value) : '—'}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span
                                        className={
                                          sugg.inCurrentStock && sugg.currentStockQty <= 0
                                            ? 'text-red-600 font-medium'
                                            : ''
                                        }
                                      >
                                        Stk {sugg.inCurrentStock ? formatQty(sugg.currentStockQty) : '—'}
                                      </span>
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Bottom Notes & Final Cost Summary */}
                <div className="pt-4 border-t border-slate-200 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_320px] gap-5 items-start">
                  <div className="space-y-3">
                    <div>
                      <label
                        htmlFor="servicing-notes"
                        className="block text-xs font-medium text-slate-600 mb-1"
                      >
                        Service Note (optional)
                      </label>
                      <textarea
                        id="servicing-notes"
                        rows={2}
                        value={notes}
                        maxLength={400}
                        onChange={(e) => commitWorking(slots, labourAmt, e.target.value)}
                        placeholder="e.g. 20,000 km general servicing — includes dual fuel filters."
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1e40af] print-input"
                      />
                    </div>

                    <div className="no-print text-[11px] text-slate-500">
                      Tip: Click &ldquo;Save Kit&rdquo; above to save this model’s parts and optional MRP discounts locally in this browser.
                    </div>
                  </div>

                  <div className="bg-slate-50 rounded-xl p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Gross Spare Parts</span>
                      <span className="font-mono tabular-nums font-medium text-slate-900">
                        {formatMoney(summary.grossTotal)}
                      </span>
                    </div>

                    {summary.discountTotal > 0 && (
                      <div className="flex items-center justify-between text-emerald-700">
                        <span>MRP Discount</span>
                        <span className="font-mono tabular-nums font-medium">
                          -{formatMoney(summary.discountTotal)}
                        </span>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                      <span className="font-semibold text-slate-900">Total Spare Parts Cost</span>
                      <span className="font-mono tabular-nums text-base font-bold text-[#1e40af]">
                        {formatMoney(summary.netPartsTotal)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-200/80 gap-3">
                      <label htmlFor="servicing-labour" className="text-slate-600 whitespace-nowrap">
                        Labour Charge (optional)
                      </label>
                      <input
                        id="servicing-labour"
                        type="number"
                        min="0"
                        step="any"
                        placeholder="0"
                        value={labourAmt === 0 ? '' : labourAmt}
                        onChange={(e) => {
                          const raw = e.target.value;
                          const num = raw === '' ? 0 : Number.parseFloat(raw);
                          commitWorking(
                            slots,
                            Number.isFinite(num) && num >= 0 ? num : 0,
                            notes
                          );
                        }}
                        className="w-28 px-2.5 py-1 text-right font-mono tabular-nums text-xs bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-300 focus:outline-none focus:border-[#1e40af] print-input"
                      />
                    </div>

                    {labourAmt > 0 && (
                      <div className="flex items-center justify-between pt-2 border-t border-slate-300">
                        <span className="font-bold text-slate-900">Grand Total (Parts + Labour)</span>
                        <span className="font-mono tabular-nums text-base font-bold text-slate-900">
                          {formatMoney(summary.grandTotal)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Optional Estimate Print Details (Veh. Reg. No. lookup from All Open JobCard) */}
                <div className="no-print mt-4 pt-4 border-t border-slate-200 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-semibold text-slate-900">
                        Print Estimate Details (Optional)
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Pick a Vehicle Reg. No. to fill Customer & Model from All Open JobCard (KM & Address stay blank). Leave empty to print with Model only.
                      </p>
                    </div>
                    {(estimateDetails.vehRegNo ||
                      estimateDetails.customerName ||
                      estimateDetails.address ||
                      estimateDetails.runningKm ||
                      estimateDetails.deliveryDate) && (
                      <button
                        type="button"
                        onClick={handleClearEstimateDetails}
                        className="text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2 whitespace-nowrap cursor-pointer"
                      >
                        Clear Details
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {/* Veh. Reg. No. Searchable Picker */}
                    <div className="relative">
                      <label
                        htmlFor="est-veh-reg"
                        className="block text-[11px] font-medium text-slate-600 mb-1"
                      >
                        Veh. Reg. No.
                      </label>
                      <div className="relative">
                        <input
                          id="est-veh-reg"
                          type="text"
                          value={estimateDetails.vehRegNo}
                          onFocus={() => setRegDropdownOpen(true)}
                          onBlur={() => setTimeout(() => setRegDropdownOpen(false), 160)}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEstimateDetails((prev) => ({ ...prev, vehRegNo: val }));
                            setRegDropdownOpen(true);
                          }}
                          placeholder="Search reg. no. from JobCard..."
                          autoComplete="off"
                          className="w-full px-2.5 pr-7 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1e40af]"
                        />
                        {estimateDetails.vehRegNo && (
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              setEstimateDetails((prev) => ({
                                ...prev,
                                vehRegNo: '',
                                customerName: '',
                              }))
                            }
                            aria-label="Clear vehicle reg no"
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      {regDropdownOpen && matchingRegOptions.length > 0 && (
                        <div className="absolute z-30 left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg divide-y divide-slate-100">
                          {matchingRegOptions.map((opt) => (
                            <button
                              key={opt.compactKey}
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => handleSelectVehicleReg(opt)}
                              className="w-full text-left px-3 py-2 hover:bg-blue-50/70 transition-colors cursor-pointer"
                            >
                              <div className="text-xs font-mono font-semibold text-slate-900">
                                {opt.vehRegNo}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {opt.model || '—'}
                                {opt.customerName ? ` · ${opt.customerName}` : ''}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="est-customer"
                        className="block text-[11px] font-medium text-slate-600 mb-1"
                      >
                        Customer Name (TO)
                      </label>
                      <input
                        id="est-customer"
                        type="text"
                        value={estimateDetails.customerName}
                        onChange={(e) =>
                          setEstimateDetails((prev) => ({ ...prev, customerName: e.target.value }))
                        }
                        placeholder="Auto-filled or leave blank"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1e40af]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="est-address"
                        className="block text-[11px] font-medium text-slate-600 mb-1"
                      >
                        Address (blank by default)
                      </label>
                      <input
                        id="est-address"
                        type="text"
                        value={estimateDetails.address}
                        onChange={(e) =>
                          setEstimateDetails((prev) => ({ ...prev, address: e.target.value }))
                        }
                        placeholder="Leave blank if not needed"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1e40af]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="est-km"
                        className="block text-[11px] font-medium text-slate-600 mb-1"
                      >
                        Running KM (blank by default)
                      </label>
                      <input
                        id="est-km"
                        type="text"
                        value={estimateDetails.runningKm}
                        onChange={(e) =>
                          setEstimateDetails((prev) => ({ ...prev, runningKm: e.target.value }))
                        }
                        placeholder="Leave blank if not needed"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1e40af]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="est-delivery"
                        className="block text-[11px] font-medium text-slate-600 mb-1"
                      >
                        Delivery Date
                      </label>
                      <input
                        id="est-delivery"
                        type="text"
                        value={estimateDetails.deliveryDate}
                        onChange={(e) =>
                          setEstimateDetails((prev) => ({ ...prev, deliveryDate: e.target.value }))
                        }
                        placeholder="Leave blank if not needed"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1e40af]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="est-print-date"
                        className="block text-[11px] font-medium text-slate-600 mb-1"
                      >
                        Estimate Date
                      </label>
                      <input
                        id="est-print-date"
                        type="text"
                        value={estimateDetails.printDate}
                        onChange={(e) =>
                          setEstimateDetails((prev) => ({ ...prev, printDate: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-[#1e40af]"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Dedicated A4 Portrait Print Sheet (outside 2-col grid so it fills 100% page width on print) */}
      {selectedProfile && (
        <ServicingEstimatePrint
          modelName={selectedProfile.modelName}
          details={estimateDetails}
          slots={slots}
          pricings={slotPricings}
          discountTotal={summary.discountTotal}
          netPartsTotal={summary.netPartsTotal}
          labourAmt={labourAmt}
          notes={notes}
        />
      )}

      {/* On-Screen Print Estimate Preview Modal */}
      {showPrintPreview && selectedProfile && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setShowPrintPreview(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Repair Estimate Print Preview"
            className="w-full max-w-[860px] bg-slate-100 rounded-xl shadow-xl max-h-[92vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-white px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Estimate Preview (A4 Portrait)
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedProfile.modelName}
                  {estimateDetails.vehRegNo ? ` · ${estimateDetails.vehRegNo}` : ' · Model only'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    printWithFilename(
                      `Servicing-Estimate-${selectedProfile.modelName}${
                        estimateDetails.vehRegNo ? `-${estimateDetails.vehRegNo}` : ''
                      }`,
                      40
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#1e40af] rounded-lg hover:bg-[#1e3a8a] cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                  Print Portrait
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintPreview(false)}
                  aria-label="Close preview"
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto p-4 sm:p-6 flex-1">
              <ServicingEstimatePrint
                modelName={selectedProfile.modelName}
                details={estimateDetails}
                slots={slots}
                pricings={slotPricings}
                discountTotal={summary.discountTotal}
                netPartsTotal={summary.netPartsTotal}
                labourAmt={labourAmt}
                notes={notes}
                isPreview
              />
            </div>
          </div>
        </div>
      )}

      {/* Current Stock Picker Modal */}
      {pickerSlotId && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
          onClick={() => setPickerSlotId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pick part from Current Stock"
            className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xl max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Pick from Current Stock
                </h3>
                <p className="text-xs text-slate-500">
                  {slots.find((s) => s.id === pickerSlotId)?.label || 'Servicing Slot'}
                  {selectedProfile ? ` · ${selectedProfile.modelName}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerSlotId(null)}
                aria-label="Close picker"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-3 border-b border-slate-200">
              <div className="relative">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  autoFocus
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Search item code, description, model, or alternate code..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#1e40af] focus:bg-white"
                />
              </div>
            </div>

            <div className="overflow-y-auto divide-y divide-slate-100 flex-1">
              {pickerResults.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No matching items in Current Stock.
                </div>
              ) : (
                pickerResults.map((entry) => {
                  const priceLabel =
                    entry.ptsOfferPrice > 0
                      ? `PTS ${formatMoney(entry.ptsOfferPrice)}`
                      : entry.mrp > 0
                      ? `MRP ${formatMoney(entry.mrp)}`
                      : entry.otcOfferPrice > 0
                      ? `OTC ${formatMoney(entry.otcOfferPrice)}`
                      : 'No price';
                  return (
                    <button
                      key={entry.normalizedCode || entry.itemCode}
                      type="button"
                      onClick={() => handlePickStockEntry(entry)}
                      className="w-full text-left px-4 py-2.5 hover:bg-blue-50/60 transition-colors flex items-center justify-between gap-4 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="font-mono text-xs font-semibold text-slate-900">
                            {entry.itemCode}
                          </span>
                          <span className="text-xs text-slate-700">
                            {entry.description || '—'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {entry.fastLocal ? `${entry.fastLocal}` : '—'}
                          {entry.model ? ` · ${entry.model}` : ''}
                          {entry.group ? ` · ${entry.group}` : ''}
                          {` · Stock: ${formatQty(entry.qty)}`}
                        </div>
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums text-xs">
                        <div
                          className={`font-semibold ${
                            entry.ptsOfferPrice > 0 ? 'text-[#1e40af]' : 'text-slate-900'
                          }`}
                        >
                          {priceLabel}
                        </div>
                        {entry.ptsOfferPrice > 0 && entry.mrp > 0 && (
                          <div className="text-[10px] text-slate-500">
                            MRP {formatMoney(entry.mrp)}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
