import type { CurrentStockEntry } from '../types';
import {
  ENGINE_OIL_PACK_SIZE_MAP,
  escapeCsvCell,
  normalizeCode,
  normalizeJobCard,
  type ParsedIssueReport,
  type ParsedItemList,
  type ParsedOpenJobCards,
} from './reportEngine';
import type { ParsedCurrentStock } from './inventoryEngine';
import {
  canonicalJobCardKey,
  classifyItemSourceType,
  isOtcVehicle,
  type VehicleItemSourceType,
} from './vehicleEngine';
import { compactJobCardKey } from './reportEngine';

export type ServicingCategory =
  | 'engine_oil'
  | 'oil_filter'
  | 'fuel_filter'
  | 'air_filter'
  | 'extra';

export type ServicingDiscountType = 'percent' | 'amount';

export interface ServicingCategoryMeta {
  id: ServicingCategory;
  label: string;
  shortLabel: string;
  defaultSlotCount: number;
  slotPrefix: string;
  hint: string;
}

export const SERVICING_CATEGORIES: ServicingCategoryMeta[] = [
  {
    id: 'engine_oil',
    label: 'Engine Oil',
    shortLabel: 'Engine Oil',
    defaultSlotCount: 1,
    slotPrefix: 'Engine Oil',
    hint: 'Click a suggested oil pack below or add another pack size if needed.',
  },
  {
    id: 'oil_filter',
    label: 'Oil Filter',
    shortLabel: 'Oil Filter',
    defaultSlotCount: 2,
    slotPrefix: 'Oil Filter',
    hint: 'Supports 1, 2, 3 or more oil filters per vehicle.',
  },
  {
    id: 'fuel_filter',
    label: 'Fuel Filter',
    shortLabel: 'Fuel Filter',
    defaultSlotCount: 2,
    slotPrefix: 'Fuel Filter',
    hint: 'Two filter slots ready by default (Primary / Secondary or dual elements).',
  },
  {
    id: 'air_filter',
    label: 'Air Filter',
    shortLabel: 'Air Filter',
    defaultSlotCount: 2,
    slotPrefix: 'Air Filter',
    hint: 'Primary and Secondary air filter slots ready by default.',
  },
  {
    id: 'extra',
    label: 'Other Service Parts',
    shortLabel: 'Other',
    defaultSlotCount: 0,
    slotPrefix: 'Other Part',
    hint: 'Optional extra parts for general servicing (water separator, washer, coolant).',
  },
];

export interface ServicingSlotConfig {
  id: string;
  category: ServicingCategory;
  label: string;
  itemCode: string;
  description: string;
  qty: number;
  discountType: ServicingDiscountType;
  discountValue: number;
}

export interface ServicingModelKit {
  modelKey: string;
  modelName: string;
  labourAmt: number;
  notes: string;
  slots: ServicingSlotConfig[];
  updatedAt: Date | null;
}

export interface ServicingSuggestion {
  itemCode: string;
  normalizedCode: string;
  description: string;
  group: string;
  category: ServicingCategory;
  subTag: string;
  jobCardCount: number;
  totalQtyIssued: number;
  avgQtyPerJc: number;
  mrp: number;
  ptsOfferPrice: number;
  otcOfferPrice: number;
  costUnitPrice: number;
  currentStockQty: number;
  itemSourceType: VehicleItemSourceType;
  inCurrentStock: boolean;
  lastIsoDate: string | null;
}

export interface ServicingModelProfile {
  modelKey: string;
  modelName: string;
  jobCardCount: number;
  totalJobCardCount: number;
  vehicleCount: number;
  lastVisitIso: string | null;
  suggestions: Record<ServicingCategory, ServicingSuggestion[]>;
  allSuggestions: ServicingSuggestion[];
  typicalCounts: Record<Exclude<ServicingCategory, 'extra'>, number>;
}

export interface SlotPricingBreakdown {
  hasItem: boolean;
  itemCode: string;
  normalizedCode: string;
  description: string;
  itemSourceType: VehicleItemSourceType;
  inCurrentStock: boolean;
  stockQty: number;
  mrp: number;
  ptsOfferPrice: number;
  otcOfferPrice: number;
  costUnitPrice: number;
  priceSource: 'pts' | 'mrp' | 'otc' | 'cost' | 'none';
  priceLabel: string;
  unitPrice: number;
  canDiscount: boolean;
  qty: number;
  grossAmount: number;
  discountAmount: number;
  netAmount: number;
  netUnitRate: number;
}

export interface ServicingDataset {
  models: ServicingModelProfile[];
  totalWorkshopJobCards: number;
  totalCatalogStockItems: number;
  fallbackCostByCode: Map<string, number>;
  stockByCode: Map<string, CurrentStockEntry>;
  stockEntries: CurrentStockEntry[];
}

export function slugifyModelKey(modelName: string): string {
  const cleaned = modelName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const safe = cleaned || 'unnamed_model';
  return safe.slice(0, 110);
}

export function createDefaultServicingSlots(): ServicingSlotConfig[] {
  return [
    {
      id: 'engine_oil_1',
      category: 'engine_oil',
      label: 'Engine Oil',
      itemCode: '',
      description: '',
      qty: 1,
      discountType: 'percent',
      discountValue: 0,
    },
    {
      id: 'oil_filter_1',
      category: 'oil_filter',
      label: 'Oil Filter 1',
      itemCode: '',
      description: '',
      qty: 1,
      discountType: 'percent',
      discountValue: 0,
    },
    {
      id: 'oil_filter_2',
      category: 'oil_filter',
      label: 'Oil Filter 2',
      itemCode: '',
      description: '',
      qty: 1,
      discountType: 'percent',
      discountValue: 0,
    },
    {
      id: 'fuel_filter_1',
      category: 'fuel_filter',
      label: 'Fuel Filter 1',
      itemCode: '',
      description: '',
      qty: 1,
      discountType: 'percent',
      discountValue: 0,
    },
    {
      id: 'fuel_filter_2',
      category: 'fuel_filter',
      label: 'Fuel Filter 2',
      itemCode: '',
      description: '',
      qty: 1,
      discountType: 'percent',
      discountValue: 0,
    },
    {
      id: 'air_filter_1',
      category: 'air_filter',
      label: 'Air Filter 1 (Primary)',
      itemCode: '',
      description: '',
      qty: 1,
      discountType: 'percent',
      discountValue: 0,
    },
    {
      id: 'air_filter_2',
      category: 'air_filter',
      label: 'Air Filter 2 (Secondary)',
      itemCode: '',
      description: '',
      qty: 1,
      discountType: 'percent',
      discountValue: 0,
    },
  ];
}

export function createNewSlot(
  category: ServicingCategory,
  existingCount: number
): ServicingSlotConfig {
  const num = existingCount + 1;
  const meta = SERVICING_CATEGORIES.find((c) => c.id === category);
  const baseLabel = meta?.slotPrefix ?? 'Part';
  const label =
    category === 'air_filter' && num === 1
      ? 'Air Filter 1 (Primary)'
      : category === 'air_filter' && num === 2
      ? 'Air Filter 2 (Secondary)'
      : `${baseLabel} ${num}`;

  return {
    id: `${category}_${Date.now().toString(36)}_${num}`,
    category,
    label,
    itemCode: '',
    description: '',
    qty: 1,
    discountType: 'percent',
    discountValue: 0,
  };
}

export function classifyServicingItem(params: {
  itemCode: string;
  description: string;
  additionalDescription?: string;
  group?: string;
  parsedItems?: ParsedItemList | null;
}): { category: ServicingCategory | null; subTag: string } {
  const normCode = normalizeCode(params.itemCode);
  const catalogMatch = normCode ? params.parsedItems?.lookupByCode.get(normCode) : undefined;

  if (catalogMatch?.canonicalName) {
    switch (catalogMatch.canonicalName) {
      case 'Engine Oil': {
        const pack =
          ENGINE_OIL_PACK_SIZE_MAP[normCode] ??
          (catalogMatch.packSize > 1 ? catalogMatch.packSize : 0);
        return {
          category: 'engine_oil',
          subTag: pack > 0 ? `${pack}L` : '',
        };
      }
      case 'Oil Filter':
        return { category: 'oil_filter', subTag: '' };
      case 'Fuel Filter':
        return { category: 'fuel_filter', subTag: '' };
      case 'Air Filter (Primary)':
        return { category: 'air_filter', subTag: 'Primary' };
      case 'Air Filter (Secondary)':
        return { category: 'air_filter', subTag: 'Secondary' };
    }
  }

  const hay = [
    params.description,
    params.additionalDescription ?? '',
    params.group ?? '',
    normCode,
  ]
    .join(' ')
    .toUpperCase()
    .replace(/\s+/g, ' ');

  // Air Filter detection
  if (
    hay.includes('AIR FILTER') ||
    hay.includes('AIR FLTR') ||
    hay.includes('FILTER AIR') ||
    hay.includes('FILTER, AIR') ||
    hay.includes('FILTER,AIR') ||
    hay.includes('AIR CLEANER ELEMENT') ||
    hay.includes('ELEMENT AIR') ||
    hay.includes('AIR ELEMENT')
  ) {
    const isSec =
      hay.includes('SECONDARY') ||
      hay.includes('SEC.') ||
      hay.includes('INNER') ||
      hay.includes('SAFETY');
    const isPri = hay.includes('PRIMARY') || hay.includes('OUTER') || hay.includes('MAIN');
    return {
      category: 'air_filter',
      subTag: isSec ? 'Secondary' : isPri ? 'Primary' : '',
    };
  }

  // Fuel Filter / Water Separator detection
  if (
    hay.includes('FUEL FILTER') ||
    hay.includes('FUEL FLTR') ||
    hay.includes('DIESEL FILTER') ||
    hay.includes('FILTER FUEL') ||
    hay.includes('FILTER, FUEL') ||
    hay.includes('FILTER,FUEL') ||
    hay.includes('FUEL ELEMENT') ||
    hay.includes('ELEMENT FUEL') ||
    hay.includes('WATER SEPARATOR') ||
    hay.includes('SEDIMENTER') ||
    hay.includes('FILTER ASSY FUEL') ||
    (hay.includes('FILTER') && hay.includes('DIESEL'))
  ) {
    const isSec = hay.includes('SECONDARY') || hay.includes('FINE');
    const isSep = hay.includes('WATER') || hay.includes('SEPARATOR') || hay.includes('SEDIMENTER');
    const isPri = hay.includes('PRIMARY') || hay.includes('PRE ') || hay.includes('PRE-FILTER');
    return {
      category: 'fuel_filter',
      subTag: isSep ? 'Water Sep' : isSec ? 'Secondary' : isPri ? 'Primary' : '',
    };
  }

  // Oil Filter detection (must run before Engine Oil)
  if (
    hay.includes('OIL FILTER') ||
    hay.includes('OIL FLTR') ||
    hay.includes('LUBE FILTER') ||
    hay.includes('FILTER OIL') ||
    hay.includes('FILTER, OIL') ||
    hay.includes('FILTER,OIL') ||
    hay.includes('FILTER ASSY OIL') ||
    hay.includes('BYPASS FILTER') ||
    hay.includes('BY-PASS FILTER') ||
    hay.includes('SPIN ON FILTER') ||
    hay.includes('SPIN-ON FILTER') ||
    (hay.includes('FILTER') && (hay.includes('LUBE') || hay.includes('ENG OIL')))
  ) {
    const isBypass = hay.includes('BYPASS') || hay.includes('BY-PASS');
    return {
      category: 'oil_filter',
      subTag: isBypass ? 'Bypass' : '',
    };
  }

  // Engine Oil detection
  const excludedOilWords = [
    'FILTER',
    'FLTR',
    'SEAL',
    'COOLER',
    'PUMP',
    'PAN',
    'SUMP',
    'GAUGE',
    'CAP',
    'PIPE',
    'HOSE',
    'SENSOR',
    'SWITCH',
    'GASKET',
    'O-RING',
    'O RING',
    'GEAR',
    'HYDRAULIC',
    'BRAKE',
    'STEERING',
    'TRANSMISSION',
    'DIFFERENTIAL',
    'AXLE',
    'COOLANT',
    'GREASE',
  ];
  const hasExcluded = excludedOilWords.some((w) => hay.includes(w));
  if (
    !hasExcluded &&
    (normCode.startsWith('TMGOEO') ||
      hay.includes('ENGINE OIL') ||
      hay.includes('ENG OIL') ||
      hay.includes('LUBE OIL') ||
      hay.includes('15W40') ||
      hay.includes('15W-40') ||
      hay.includes('10W30') ||
      hay.includes('10W-30') ||
      hay.includes('20W50') ||
      hay.includes('20W-50') ||
      hay.includes('CI4+') ||
      hay.includes('CI-4'))
  ) {
    let pack = ENGINE_OIL_PACK_SIZE_MAP[normCode] ?? 0;
    if (!pack) {
      const m = hay.match(/(\d+(?:\.\d+)?)\s*(?:LTR|LITRE|LITER|L)\b/);
      if (m) {
        const parsed = Number.parseFloat(m[1]);
        if (Number.isFinite(parsed) && parsed > 0 && parsed <= 250) {
          pack = parsed;
        }
      }
    }
    return {
      category: 'engine_oil',
      subTag: pack > 0 ? `${pack}L` : '',
    };
  }

  return { category: null, subTag: '' };
}

function cleanJobCardRaw(raw: string): string {
  return raw.replace(/[\u200B-\u200D\uFEFF\u00A0]/g, ' ').trim();
}

export function buildServicingDataset(params: {
  parsedOpenJobCards: ParsedOpenJobCards | null;
  parsedIssues: ParsedIssueReport | null;
  parsedItems: ParsedItemList | null;
  parsedCurrentStock: ParsedCurrentStock | null;
  includeCounterSales?: boolean;
}): ServicingDataset {
  const stockByCode = params.parsedCurrentStock?.byCode ?? new Map<string, CurrentStockEntry>();
  const stockEntries = params.parsedCurrentStock?.entries ?? [];
  const fallbackCostByCode = new Map<string, number>();
  const includeCounterSales = Boolean(params.includeCounterSales);

  // Index Job Cards by norm, compact, and canonical keys -> modelName & isOtc
  interface JcInfo {
    modelName: string;
    vehicleKey: string;
    isOtc: boolean;
    isoDate: string | null;
  }

  const jcByNorm = new Map<string, JcInfo>();
  const jcByComp = new Map<string, JcInfo>();
  const jcByCanon = new Map<string, JcInfo>();

  const modelBaseStats = new Map<
    string,
    {
      modelName: string;
      jcKeys: Set<string>;
      allJcKeys: Set<string>;
      vehicleKeys: Set<string>;
      lastVisitIso: string | null;
    }
  >();

  let totalWorkshopJobCards = 0;

  if (params.parsedOpenJobCards) {
    for (let i = 0; i < params.parsedOpenJobCards.entries.length; i++) {
      const e = params.parsedOpenJobCards.entries[i];
      const modelName = (e.model ?? '').trim();
      if (!modelName) continue;
      const jcRaw = cleanJobCardRaw(e.jobCardNo);
      if (!jcRaw) continue;
      const normJc = normalizeJobCard(jcRaw);
      const compJc = compactJobCardKey(jcRaw);
      const canonJc = canonicalJobCardKey(jcRaw);
      const isOtc = isOtcVehicle(modelName, e.serviceType);
      const vKey =
        (e.vehRegNo || '').trim().toUpperCase() ||
        (e.chassisNo || '').trim().toUpperCase() ||
        `${modelName}_${normJc}`;
      const isoDate = e.isoDate ?? null;

      if (!isOtc) totalWorkshopJobCards += 1;

      const info: JcInfo = { modelName, vehicleKey: vKey, isOtc, isoDate };
      if (normJc) jcByNorm.set(normJc, info);
      if (compJc && compJc !== normJc) jcByComp.set(compJc, info);
      if (canonJc && canonJc !== normJc && canonJc !== compJc) jcByCanon.set(canonJc, info);

      // Skip pure OTC model from list unless explicitly requested
      if (isOtc && !includeCounterSales) continue;

      const mKey = slugifyModelKey(modelName);
      let stat = modelBaseStats.get(mKey);
      if (!stat) {
        stat = {
          modelName,
          jcKeys: new Set(),
          allJcKeys: new Set(),
          vehicleKeys: new Set(),
          lastVisitIso: null,
        };
        modelBaseStats.set(mKey, stat);
      }
      stat.allJcKeys.add(normJc || canonJc);
      if (!isOtc) {
        stat.jcKeys.add(normJc || canonJc);
        stat.vehicleKeys.add(vKey);
      } else if (includeCounterSales) {
        stat.vehicleKeys.add(vKey);
      }
      if (isoDate && (!stat.lastVisitIso || isoDate > stat.lastVisitIso)) {
        stat.lastVisitIso = isoDate;
      }
    }
  }

  // Track model -> itemCode -> stats
  interface ItemAgg {
    itemCode: string;
    normalizedCode: string;
    description: string;
    group: string;
    category: ServicingCategory;
    subTag: string;
    jcSet: Set<string>;
    totalQty: number;
    costSum: number;
    costQty: number;
    purchaseType: string;
    lastIsoDate: string | null;
  }

  const aggByModel = new Map<string, Map<string, ItemAgg>>();
  // Track distinct item count per category per JC for typical counts
  const catCountPerJc = new Map<string, Map<ServicingCategory, Map<string, Set<string>>>>();

  const rawRows = params.parsedIssues?.rawRows ?? [];
  for (let i = 0; i < rawRows.length; i++) {
    const r = rawRows[i];
    const qty = Number.isFinite(r.rawQty) ? r.rawQty : 0;
    if (qty <= 0) continue;

    const normCode = r.normalizedCode || normalizeCode(r.itemCode);
    if (!normCode) continue;

    const costAmt = Number.isFinite(r.amount) ? r.amount : 0;
    const unitCost =
      r.unitPrice && Number.isFinite(r.unitPrice) && r.unitPrice > 0
        ? r.unitPrice
        : qty > 0 && costAmt > 0
        ? costAmt / qty
        : 0;
    if (unitCost > 0 && !fallbackCostByCode.has(normCode)) {
      fallbackCostByCode.set(normCode, unitCost);
    }

    const jcRaw = cleanJobCardRaw(r.jobCardNo);
    const normJc = r.normalizedJobCard
      ? normalizeJobCard(cleanJobCardRaw(r.normalizedJobCard))
      : normalizeJobCard(jcRaw);
    const compJc = compactJobCardKey(jcRaw);
    const canonJc = canonicalJobCardKey(jcRaw);

    const jcInfo =
      (normJc ? jcByNorm.get(normJc) : undefined) ??
      (compJc ? jcByComp.get(compJc) : undefined) ??
      (canonJc ? jcByCanon.get(canonJc) : undefined);

    const modelName = jcInfo?.modelName || (r.model ?? '').trim();
    if (!modelName) continue;

    const rowIsOtc =
      Boolean(jcInfo?.isOtc) || isOtcVehicle(modelName, '', r.issueType || '');
    if (rowIsOtc && !includeCounterSales) continue;

    const stockMatch = stockByCode.get(normCode);
    const desc = r.description || stockMatch?.description || '';
    const group = r.group || stockMatch?.group || '';

    const classified = classifyServicingItem({
      itemCode: r.itemCode || normCode,
      description: desc,
      additionalDescription: r.additionalDescription,
      group,
      parsedItems: params.parsedItems,
    });
    if (!classified.category) continue;

    const mKey = slugifyModelKey(modelName);
    if (!modelBaseStats.has(mKey)) {
      modelBaseStats.set(mKey, {
        modelName,
        jcKeys: new Set(),
        allJcKeys: new Set(),
        vehicleKeys: new Set(),
        lastVisitIso: null,
      });
    }
    const base = modelBaseStats.get(mKey)!;
    const jcKey = normJc || canonJc || `row_${i}`;
    base.allJcKeys.add(jcKey);
    if (!rowIsOtc) base.jcKeys.add(jcKey);
    if (r.isoDate && (!base.lastVisitIso || r.isoDate > base.lastVisitIso)) {
      base.lastVisitIso = r.isoDate;
    }

    let modelItems = aggByModel.get(mKey);
    if (!modelItems) {
      modelItems = new Map();
      aggByModel.set(mKey, modelItems);
    }

    let itemAgg = modelItems.get(normCode);
    if (!itemAgg) {
      itemAgg = {
        itemCode: r.itemCode || stockMatch?.itemCode || normCode,
        normalizedCode: normCode,
        description: desc,
        group,
        category: classified.category,
        subTag: classified.subTag,
        jcSet: new Set(),
        totalQty: 0,
        costSum: 0,
        costQty: 0,
        purchaseType: r.purchaseType || '',
        lastIsoDate: null,
      };
      modelItems.set(normCode, itemAgg);
    }

    itemAgg.jcSet.add(jcKey);
    itemAgg.totalQty += qty;
    if (unitCost > 0) {
      itemAgg.costSum += unitCost * qty;
      itemAgg.costQty += qty;
    }
    if (!itemAgg.subTag && classified.subTag) {
      itemAgg.subTag = classified.subTag;
    }
    if (r.isoDate && (!itemAgg.lastIsoDate || r.isoDate > itemAgg.lastIsoDate)) {
      itemAgg.lastIsoDate = r.isoDate;
    }

    let catMap = catCountPerJc.get(mKey);
    if (!catMap) {
      catMap = new Map();
      catCountPerJc.set(mKey, catMap);
    }
    let jcCodeMap = catMap.get(classified.category);
    if (!jcCodeMap) {
      jcCodeMap = new Map();
      catMap.set(classified.category, jcCodeMap);
    }
    let codeSet = jcCodeMap.get(jcKey);
    if (!codeSet) {
      codeSet = new Set();
      jcCodeMap.set(jcKey, codeSet);
    }
    codeSet.add(normCode);
  }

  const models: ServicingModelProfile[] = [];
  for (const [mKey, stat] of modelBaseStats.entries()) {
    const modelItems = aggByModel.get(mKey);
    const suggestions: Record<ServicingCategory, ServicingSuggestion[]> = {
      engine_oil: [],
      oil_filter: [],
      fuel_filter: [],
      air_filter: [],
      extra: [],
    };
    const allSuggestions: ServicingSuggestion[] = [];

    if (modelItems) {
      for (const agg of modelItems.values()) {
        const stockMatch = stockByCode.get(agg.normalizedCode);
        const itemSourceType = classifyItemSourceType(
          stockMatch?.fastLocal ?? '',
          agg.purchaseType
        );
        const jcCount = agg.jcSet.size;
        const sugg: ServicingSuggestion = {
          itemCode: agg.itemCode,
          normalizedCode: agg.normalizedCode,
          description: stockMatch?.description || agg.description,
          group: agg.group || stockMatch?.group || '',
          category: agg.category,
          subTag: agg.subTag,
          jobCardCount: jcCount,
          totalQtyIssued: agg.totalQty,
          avgQtyPerJc: jcCount > 0 ? Math.max(1, Math.round((agg.totalQty / jcCount) * 10) / 10) : 1,
          mrp: stockMatch && Number.isFinite(stockMatch.mrp) ? stockMatch.mrp : 0,
          ptsOfferPrice:
            stockMatch && Number.isFinite(stockMatch.ptsOfferPrice) ? stockMatch.ptsOfferPrice : 0,
          otcOfferPrice:
            stockMatch && Number.isFinite(stockMatch.otcOfferPrice) ? stockMatch.otcOfferPrice : 0,
          costUnitPrice:
            agg.costQty > 0
              ? agg.costSum / agg.costQty
              : fallbackCostByCode.get(agg.normalizedCode) ?? 0,
          currentStockQty: stockMatch ? stockMatch.qty : 0,
          itemSourceType,
          inCurrentStock: Boolean(stockMatch),
          lastIsoDate: agg.lastIsoDate,
        };
        suggestions[agg.category].push(sugg);
        allSuggestions.push(sugg);
      }
    }

    for (const cat of Object.keys(suggestions) as ServicingCategory[]) {
      suggestions[cat].sort(
        (a, b) =>
          b.jobCardCount - a.jobCardCount ||
          b.totalQtyIssued - a.totalQtyIssued ||
          a.itemCode.localeCompare(b.itemCode)
      );
    }

    allSuggestions.sort(
      (a, b) => b.jobCardCount - a.jobCardCount || a.itemCode.localeCompare(b.itemCode)
    );

    const catMap = catCountPerJc.get(mKey);
    const getMaxTypical = (cat: Exclude<ServicingCategory, 'extra'>, fallback: number) => {
      const m = catMap?.get(cat);
      if (!m || m.size === 0) return fallback;
      let multi = 0;
      for (const s of m.values()) {
        if (s.size >= 2) multi += 1;
      }
      return multi >= Math.max(1, Math.floor(m.size * 0.25)) ? 2 : 1;
    };

    models.push({
      modelKey: mKey,
      modelName: stat.modelName,
      jobCardCount: stat.jcKeys.size,
      totalJobCardCount: stat.allJcKeys.size,
      vehicleCount: stat.vehicleKeys.size,
      lastVisitIso: stat.lastVisitIso,
      suggestions,
      allSuggestions,
      typicalCounts: {
        engine_oil: getMaxTypical('engine_oil', 1),
        oil_filter: getMaxTypical('oil_filter', 1),
        fuel_filter: getMaxTypical('fuel_filter', 2),
        air_filter: getMaxTypical('air_filter', 2),
      },
    });
  }

  models.sort(
    (a, b) =>
      b.allSuggestions.length - a.allSuggestions.length ||
      b.totalJobCardCount - a.totalJobCardCount ||
      a.modelName.localeCompare(b.modelName)
  );

  return {
    models,
    totalWorkshopJobCards,
    totalCatalogStockItems: stockEntries.length,
    fallbackCostByCode,
    stockByCode,
    stockEntries,
  };
}

export function autoFillSlotsFromProfile(
  profile: ServicingModelProfile
): ServicingSlotConfig[] {
  const slots = createDefaultServicingSlots();

  // Engine Oil: pick top 1 most frequently issued oil
  const oil = profile.suggestions.engine_oil[0];
  if (oil) {
    const slot = slots.find((s) => s.id === 'engine_oil_1');
    if (slot) {
      slot.itemCode = oil.itemCode;
      slot.description = oil.description;
      slot.qty = Math.max(1, Math.round(oil.avgQtyPerJc));
    }
  }

  // Oil Filter: pick top 1, plus 2nd if issued meaningfully (>= 20% of top count or >= 2 JCs)
  const ofList = profile.suggestions.oil_filter;
  if (ofList[0]) {
    const s1 = slots.find((s) => s.id === 'oil_filter_1');
    if (s1) {
      s1.itemCode = ofList[0].itemCode;
      s1.description = ofList[0].description;
      s1.qty = Math.max(1, Math.round(ofList[0].avgQtyPerJc));
    }
  }
  if (ofList[1] && (ofList[1].jobCardCount >= 2 || ofList[1].jobCardCount >= (ofList[0]?.jobCardCount ?? 1) * 0.25)) {
    const s2 = slots.find((s) => s.id === 'oil_filter_2');
    if (s2) {
      s2.itemCode = ofList[1].itemCode;
      s2.description = ofList[1].description;
      s2.qty = Math.max(1, Math.round(ofList[1].avgQtyPerJc));
    }
  }

  // Fuel Filter: pick top 2 (prefer distinct subTag if available)
  const ffList = profile.suggestions.fuel_filter;
  if (ffList[0]) {
    const s1 = slots.find((s) => s.id === 'fuel_filter_1');
    if (s1) {
      s1.itemCode = ffList[0].itemCode;
      s1.description = ffList[0].description;
      s1.qty = Math.max(1, Math.round(ffList[0].avgQtyPerJc));
    }
  }
  if (ffList[1]) {
    const s2 = slots.find((s) => s.id === 'fuel_filter_2');
    if (s2) {
      s2.itemCode = ffList[1].itemCode;
      s2.description = ffList[1].description;
      s2.qty = Math.max(1, Math.round(ffList[1].avgQtyPerJc));
    }
  }

  // Air Filter: prefer Primary in slot 1, Secondary in slot 2
  const afList = profile.suggestions.air_filter;
  const priAf = afList.find((a) => a.subTag === 'Primary') ?? afList[0];
  const secAf =
    afList.find((a) => a.subTag === 'Secondary' && a.normalizedCode !== priAf?.normalizedCode) ??
    afList.find((a) => a.normalizedCode !== priAf?.normalizedCode);

  if (priAf) {
    const s1 = slots.find((s) => s.id === 'air_filter_1');
    if (s1) {
      s1.itemCode = priAf.itemCode;
      s1.description = priAf.description;
      s1.qty = Math.max(1, Math.round(priAf.avgQtyPerJc));
    }
  }
  if (secAf) {
    const s2 = slots.find((s) => s.id === 'air_filter_2');
    if (s2) {
      s2.itemCode = secAf.itemCode;
      s2.description = secAf.description;
      s2.qty = Math.max(1, Math.round(secAf.avgQtyPerJc));
    }
  }

  return slots;
}

/**
 * Exact pricing rule requested by user:
 * - If PTS Offer Price exists (> 0): show PTS Offer Price, NO discount allowed (canDiscount = false).
 * - Else if MRP exists (> 0): show MRP Price, optional discount allowed (canDiscount = true).
 * - Else if OTC Offer Price exists (> 0): show OTC Offer Price, NO discount allowed (canDiscount = false).
 * - Else fallback to Issue Report cost rate, NO discount allowed.
 */
export function computeSlotPricing(
  slot: ServicingSlotConfig,
  dataset: ServicingDataset
): SlotPricingBreakdown {
  const normCode = normalizeCode(slot.itemCode);
  if (!normCode) {
    return {
      hasItem: false,
      itemCode: '',
      normalizedCode: '',
      description: '',
      itemSourceType: '',
      inCurrentStock: false,
      stockQty: 0,
      mrp: 0,
      ptsOfferPrice: 0,
      otcOfferPrice: 0,
      costUnitPrice: 0,
      priceSource: 'none',
      priceLabel: '—',
      unitPrice: 0,
      canDiscount: false,
      qty: Math.max(0, Number(slot.qty) || 0),
      grossAmount: 0,
      discountAmount: 0,
      netAmount: 0,
      netUnitRate: 0,
    };
  }

  const stock = dataset.stockByCode.get(normCode);
  const mrp = stock && Number.isFinite(stock.mrp) ? stock.mrp : 0;
  const ptsOfferPrice = stock && Number.isFinite(stock.ptsOfferPrice) ? stock.ptsOfferPrice : 0;
  const otcOfferPrice = stock && Number.isFinite(stock.otcOfferPrice) ? stock.otcOfferPrice : 0;
  const costUnitPrice = dataset.fallbackCostByCode.get(normCode) ?? 0;

  let priceSource: SlotPricingBreakdown['priceSource'] = 'none';
  let priceLabel = 'No price';
  let unitPrice = 0;
  let canDiscount = false;

  if (ptsOfferPrice > 0) {
    priceSource = 'pts';
    priceLabel = 'PTS Offer';
    unitPrice = ptsOfferPrice;
    canDiscount = false;
  } else if (mrp > 0) {
    priceSource = 'mrp';
    priceLabel = 'MRP';
    unitPrice = mrp;
    canDiscount = true;
  } else if (otcOfferPrice > 0) {
    priceSource = 'otc';
    priceLabel = 'OTC Offer';
    unitPrice = otcOfferPrice;
    canDiscount = false;
  } else if (costUnitPrice > 0) {
    priceSource = 'cost';
    priceLabel = 'Cost';
    unitPrice = costUnitPrice;
    canDiscount = false;
  }

  const qty = Math.max(0, Number(slot.qty) || 0);
  const grossAmount = unitPrice * qty;

  let discountAmount = 0;
  if (canDiscount && slot.discountValue > 0 && grossAmount > 0) {
    if (slot.discountType === 'percent') {
      const pct = Math.min(100, Math.max(0, Number(slot.discountValue) || 0));
      discountAmount = grossAmount * (pct / 100);
    } else {
      const amt = Math.max(0, Number(slot.discountValue) || 0);
      discountAmount = Math.min(grossAmount, amt);
    }
  }

  const netAmount = Math.max(0, grossAmount - discountAmount);
  const netUnitRate = qty > 0 ? netAmount / qty : 0;

  return {
    hasItem: true,
    itemCode: stock?.itemCode || slot.itemCode,
    normalizedCode: normCode,
    description: stock?.description || slot.description || '',
    itemSourceType: classifyItemSourceType(stock?.fastLocal ?? '', ''),
    inCurrentStock: Boolean(stock),
    stockQty: stock ? stock.qty : 0,
    mrp,
    ptsOfferPrice,
    otcOfferPrice,
    costUnitPrice,
    priceSource,
    priceLabel,
    unitPrice,
    canDiscount,
    qty,
    grossAmount,
    discountAmount,
    netAmount,
    netUnitRate,
  };
}

export function buildServicingQuoteCsv(params: {
  modelName: string;
  slots: ServicingSlotConfig[];
  pricings: SlotPricingBreakdown[];
  grossTotal: number;
  discountTotal: number;
  netPartsTotal: number;
  labourAmt: number;
  notes: string;
}): string {
  const header = [
    'Model',
    'Category / Slot',
    'Item Code',
    'Description',
    'FP/LP',
    'Price Basis',
    'MRP',
    'PTS Offer',
    'Rate Used',
    'Qty',
    'Gross Amount',
    'Discount Type',
    'Discount Input',
    'Discount Amount',
    'Net Amount',
    'Current Stock',
  ];

  const rows: (string | number)[][] = [];
  for (let i = 0; i < params.slots.length; i++) {
    const slot = params.slots[i];
    const p = params.pricings[i];
    if (!p?.hasItem) continue;
    rows.push([
      params.modelName,
      slot.label,
      p.itemCode,
      p.description,
      p.itemSourceType ? `${p.itemSourceType} Items` : '',
      p.priceLabel,
      p.mrp > 0 ? p.mrp.toFixed(2) : '',
      p.ptsOfferPrice > 0 ? p.ptsOfferPrice.toFixed(2) : '',
      p.unitPrice.toFixed(2),
      p.qty,
      p.grossAmount.toFixed(2),
      p.canDiscount && p.discountAmount > 0 ? (slot.discountType === 'percent' ? '%' : 'Tk') : '',
      p.canDiscount && slot.discountValue > 0 ? slot.discountValue : '',
      p.discountAmount.toFixed(2),
      p.netAmount.toFixed(2),
      p.inCurrentStock ? p.stockQty : '',
    ]);
  }

  rows.push([
    params.modelName,
    'TOTAL SPARE PARTS',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    params.grossTotal.toFixed(2),
    '',
    '',
    params.discountTotal.toFixed(2),
    params.netPartsTotal.toFixed(2),
    '',
  ]);

  if (params.labourAmt > 0) {
    rows.push([
      params.modelName,
      'LABOUR CHARGE (Optional)',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      params.labourAmt.toFixed(2),
      '',
      '',
      '0.00',
      params.labourAmt.toFixed(2),
      '',
    ]);
    rows.push([
      params.modelName,
      'GRAND TOTAL (Parts + Labour)',
      '',
      params.notes,
      '',
      '',
      '',
      '',
      '',
      '',
      (params.grossTotal + params.labourAmt).toFixed(2),
      '',
      '',
      params.discountTotal.toFixed(2),
      (params.netPartsTotal + params.labourAmt).toFixed(2),
      '',
    ]);
  }

  return [header, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\n');
}
