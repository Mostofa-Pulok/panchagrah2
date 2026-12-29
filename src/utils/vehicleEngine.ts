import type { CurrentStockEntry, InventoryPriceSegment } from '../types';
import {
  compactJobCardKey,
  escapeCsvCell,
  normalizeCode,
  normalizeJobCard,
  type ParsedIssueReport,
  type ParsedOpenJobCards,
} from './reportEngine';
import type { ParsedCurrentStock } from './inventoryEngine';

export type VehicleItemSourceType = 'FP' | 'LP' | '';

export interface VehicleIssuedItem {
  itemCode: string;
  normalizedCode: string;
  description: string;
  group: string;
  purchaseType: string;
  fastLocalRaw: string;
  itemSourceType: VehicleItemSourceType;
  issueType: string;
  qty: number;
  mrp: number;
  ptsOfferPrice: number;
  otcOfferPrice: number;
  costUnitPrice: number;
  costAmount: number;
  unitPrice: number;
  amount: number;
  priceSource: 'mrp' | 'pts' | 'otc' | 'cost';
  isoDate: string | null;
  jobCardNo: string;
  rawDate: string;
}

export interface VehicleAggregatedPart {
  itemCode: string;
  normalizedCode: string;
  description: string;
  group: string;
  purchaseType: string;
  itemSourceType: VehicleItemSourceType;
  totalQty: number;
  totalAmount: number;
  totalMrpAmount: number;
  totalPtsAmount: number;
  totalOtcAmount: number;
  totalCostAmount: number;
  lineCount: number;
  visitCount: number;
  lastIsoDate: string | null;
}

export function classifyItemSourceType(
  fastLocalRaw: string,
  purchaseType: string
): VehicleItemSourceType {
  const fl = fastLocalRaw.trim().toUpperCase();
  if (fl) {
    if (fl === 'F' || fl.startsWith('FP') || fl.startsWith('F/')) return 'FP';
    if (fl === 'L' || fl.startsWith('LP') || fl.startsWith('L/') || fl.includes('LOCAL')) return 'LP';
    if (fl.startsWith('F')) return 'FP';
    if (fl.startsWith('L')) return 'LP';
  }
  const pt = purchaseType.trim().toUpperCase();
  if (pt.includes('FP') || pt.includes('FOREIGN') || pt.includes('FACTORY')) return 'FP';
  if (pt.includes('LP') || pt.includes('LOCAL')) return 'LP';
  return '';
}

export function getItemPriceForSegment(
  item: Pick<
    VehicleIssuedItem,
    'qty' | 'mrp' | 'ptsOfferPrice' | 'otcOfferPrice' | 'costUnitPrice' | 'costAmount'
  >,
  segment: InventoryPriceSegment
): { rate: number; amount: number; source: 'mrp' | 'pts' | 'otc' | 'cost' } {
  const candidates: { price: number; source: 'mrp' | 'pts' | 'otc' }[] =
    segment === 'pts'
      ? [
          { price: item.ptsOfferPrice, source: 'pts' },
          { price: item.mrp, source: 'mrp' },
          { price: item.otcOfferPrice, source: 'otc' },
        ]
      : segment === 'otc'
      ? [
          { price: item.otcOfferPrice, source: 'otc' },
          { price: item.mrp, source: 'mrp' },
          { price: item.ptsOfferPrice, source: 'pts' },
        ]
      : [
          { price: item.mrp, source: 'mrp' },
          { price: item.ptsOfferPrice, source: 'pts' },
          { price: item.otcOfferPrice, source: 'otc' },
        ];

  for (const c of candidates) {
    if (c.price > 0 && Number.isFinite(c.price)) {
      return {
        rate: c.price,
        amount: c.price * item.qty,
        source: c.source,
      };
    }
  }

  return {
    rate: item.costUnitPrice,
    amount: item.costAmount > 0 ? item.costAmount : item.costUnitPrice * item.qty,
    source: 'cost',
  };
}

export function isOtcVehicle(
  model: string,
  serviceType?: string,
  issueType?: string
): boolean {
  const m = (model ?? '').trim().toUpperCase();
  if (m.includes('OTC')) return true;
  const st = (serviceType ?? '').trim().toUpperCase();
  if (st.includes('COUNTER SALE') || st.includes('OTC')) return true;
  const it = (issueType ?? '').trim().toUpperCase();
  if (it.includes('COUNTER SALE') || it.includes('OTC')) return true;
  return false;
}

export function getDefaultPriceSegmentForModel(
  model: string,
  serviceType?: string,
  issueType?: string
): InventoryPriceSegment {
  return isOtcVehicle(model, serviceType, issueType) ? 'otc' : 'pts';
}

export interface VehicleJobCardRecord {
  id: string;
  sl: string;
  jobCardNo: string;
  normalizedJobCard: string;
  compactJobCard: string;
  serviceType: string;
  jobDate: string;
  isoDate: string | null;
  customerName: string;
  model: string;
  vehRegNo: string;
  rawKm: string;
  km: number;
  engineNo: string;
  chassisNo: string;
  floorGroup: string;
  closeStatus: string;
  billStatus: string;
  labourAmt: number;
  spareAmt: number;
  issuedItems: VehicleIssuedItem[];
  issuedLineCount: number;
  issuedQtyTotal: number;
  issuedAmountTotal: number;
  effectiveSpareAmt: number;
  totalJobAmount: number;
  isClosed: boolean;
  isBilled: boolean;
  vehicleKey: string;
}

export interface VehicleProfile {
  vehicleKey: string;
  vehRegNo: string;
  chassisNo: string;
  engineNo: string;
  model: string;
  customerName: string;
  allCustomerNames: string[];
  floorGroups: string[];
  serviceTypes: string[];
  visitCount: number;
  openCount: number;
  closedCount: number;
  billedCount: number;
  unbilledCount: number;
  firstVisitIso: string | null;
  lastVisitIso: string | null;
  lastVisitDisplay: string;
  latestKm: number;
  maxKm: number;
  totalLabourAmt: number;
  totalSpareAmt: number;
  totalIssuedAmt: number;
  totalIssuedQty: number;
  totalIssuedLines: number;
  grandTotalAmt: number;
  jobCards: VehicleJobCardRecord[];
  allIssuedParts: VehicleAggregatedPart[];
}

export interface FacetItem {
  value: string;
  count: number;
  amount: number;
}

export interface VehicleReport {
  vehicles: VehicleProfile[];
  jobCards: VehicleJobCardRecord[];
  kpis: {
    totalVehicles: number;
    totalJobCards: number;
    matchedJobCards: number;
    repeatVehicles: number;
    openCount: number;
    closedCount: number;
    billedCount: number;
    unbilledCount: number;
    totalLabourAmt: number;
    totalSpareAmt: number;
    totalIssuedAmt: number;
    totalIssuedQty: number;
    grandTotalAmt: number;
    totalIssuedLines: number;
  };
  facets: {
    models: FacetItem[];
    serviceTypes: FacetItem[];
    floorGroups: FacetItem[];
    closeStatuses: FacetItem[];
    billStatuses: FacetItem[];
  };
  dateBounds: { minIso: string | null; maxIso: string | null };
  issueDiagnostics: {
    totalIssueRows: number;
    matchedIssueRows: number;
    unmatchedIssueRows: number;
    skippedZeroQtyRows: number;
    issueMinIso: string | null;
    issueMaxIso: string | null;
    issueTabName: string;
  };
  tabName: string;
}

export function isClosedJobStatus(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  if (!s) return false;
  if (s.includes('open') || s.includes('pending') || s.includes('not close') || s.includes('unclosed')) {
    return false;
  }
  return s.includes('close') || s.includes('done') || s.includes('complete') || s === 'yes' || s === 'c';
}

export function isBilledJobStatus(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  if (!s) return false;
  if (
    s.includes('unbill') ||
    s.includes('not bill') ||
    s.includes('not complete') ||
    s.includes('incomplete') ||
    s.includes('pending') ||
    s.includes('open') ||
    s === 'no' ||
    s === 'n'
  ) {
    return false;
  }
  return (
    s.includes('complete') ||
    s.includes('done') ||
    s.includes('close') ||
    s.includes('bill') ||
    s.includes('invoic') ||
    s.includes('paid') ||
    s === 'yes' ||
    s === 'y' ||
    s === 'b' ||
    s === 'c'
  );
}

function compactIdentityKey(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function cleanJobCardRaw(raw: string): string {
  return raw.replace(/[\u200B-\u200D\uFEFF\u00A0]/g, ' ').trim();
}

export function canonicalJobCardKey(raw: string): string {
  let s = cleanJobCardRaw(raw).toUpperCase();
  if (!s) return '';
  s = s.replace(/\.0+$/, '');
  s = s.replace(/^(?:JOB\s*CARD|JC\s*NO|JOB\s*NO|CARD\s*NO|JOB|JC|NO)[#\-/\s:.]*/i, '');
  s = s.replace(/[^A-Z0-9]/g, '');
  if (!s) return '';
  if (/^\d+$/.test(s)) {
    const stripped = s.replace(/^0+/, '');
    return stripped || '0';
  }
  return s;
}

function deriveVehicleKey(
  vehRegNo: string,
  chassisNo: string,
  engineNo: string,
  normalizedJc: string,
  fallbackIndex: number
): string {
  const reg = compactIdentityKey(vehRegNo);
  if (reg && reg !== 'NA' && reg !== 'NIL' && reg !== 'NONE' && reg !== 'UNREG' && reg !== 'AFR' && reg.length >= 4) {
    return `reg:${reg}`;
  }
  const ch = compactIdentityKey(chassisNo);
  if (ch && ch !== 'NA' && ch !== 'NIL' && ch.length >= 5) {
    return `ch:${ch}`;
  }
  const en = compactIdentityKey(engineNo);
  if (en && en !== 'NA' && en !== 'NIL' && en.length >= 5) {
    return `en:${en}`;
  }
  return normalizedJc ? `jc:${normalizedJc}` : `row:${fallbackIndex}`;
}

function buildFacetList(map: Map<string, { count: number; amount: number }>): FacetItem[] {
  return Array.from(map.entries())
    .map(([value, stats]) => ({ value, count: stats.count, amount: stats.amount }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

export function computeVehicleReport(
  parsedOpenJobCards: ParsedOpenJobCards | null,
  parsedIssues: ParsedIssueReport | null,
  parsedCurrentStock?: ParsedCurrentStock | null
): VehicleReport | null {
  if (!parsedOpenJobCards || parsedOpenJobCards.entries.length === 0) {
    return null;
  }

  const stockByCode: Map<string, CurrentStockEntry> | null = parsedCurrentStock?.byCode ?? null;

  // Index Issue Report rows by normalized, compact, and canonical Job Card keys
  interface IndexedIssueRow {
    rowIndex: number;
    item: VehicleIssuedItem;
  }
  const issuesByNormJc = new Map<string, IndexedIssueRow[]>();
  const issuesByCompactJc = new Map<string, IndexedIssueRow[]>();
  const issuesByCanonJc = new Map<string, IndexedIssueRow[]>();
  const matchedIssueIndices = new Set<number>();

  let totalIssueRows = 0;
  let skippedZeroQtyRows = 0;
  let issueMinIso: string | null = null;
  let issueMaxIso: string | null = null;

  const pushIndexed = (
    map: Map<string, IndexedIssueRow[]>,
    key: string,
    entry: IndexedIssueRow
  ) => {
    if (!key) return;
    const list = map.get(key);
    if (list) list.push(entry);
    else map.set(key, [entry]);
  };

  const rawIssueRows = parsedIssues?.rawRows ?? [];
  for (let rowIdx = 0; rowIdx < rawIssueRows.length; rowIdx++) {
    const r = rawIssueRows[rowIdx];
    totalIssueRows += 1;
    if (r.isoDate) {
      if (!issueMinIso || r.isoDate < issueMinIso) issueMinIso = r.isoDate;
      if (!issueMaxIso || r.isoDate > issueMaxIso) issueMaxIso = r.isoDate;
    }

    const qty = Number.isFinite(r.rawQty) ? r.rawQty : 0;
    // Exclude items with zero or negative qty since they were not issued to the vehicle
    if (qty <= 0) {
      skippedZeroQtyRows += 1;
      continue;
    }

    const jc = cleanJobCardRaw(r.jobCardNo);
    if (!jc) continue;
    const normJc = r.normalizedJobCard ? normalizeJobCard(cleanJobCardRaw(r.normalizedJobCard)) : normalizeJobCard(jc);
    const compJc = compactJobCardKey(jc);
    const canonJc = canonicalJobCardKey(jc);
    const normCode = r.normalizedCode || normalizeCode(r.itemCode);
    const stockMatch = stockByCode && normCode ? stockByCode.get(normCode) : undefined;
    const desc = r.description || stockMatch?.description || '';
    const grp = r.group || stockMatch?.group || '';
    const fastLocalRaw = stockMatch?.fastLocal ?? '';
    const itemSourceType = classifyItemSourceType(fastLocalRaw, r.purchaseType || '');

    const costAmount = Number.isFinite(r.amount) ? r.amount : 0;
    const costUnitPrice =
      r.unitPrice && Number.isFinite(r.unitPrice)
        ? r.unitPrice
        : qty > 0 && costAmount > 0
        ? costAmount / qty
        : 0;

    const mrp = stockMatch && Number.isFinite(stockMatch.mrp) ? stockMatch.mrp : 0;
    const ptsOfferPrice =
      stockMatch && Number.isFinite(stockMatch.ptsOfferPrice) ? stockMatch.ptsOfferPrice : 0;
    const otcOfferPrice =
      stockMatch && Number.isFinite(stockMatch.otcOfferPrice) ? stockMatch.otcOfferPrice : 0;

    const actual = getItemPriceForSegment(
      { qty, mrp, ptsOfferPrice, otcOfferPrice, costUnitPrice, costAmount },
      'pts'
    );

    const indexed: IndexedIssueRow = {
      rowIndex: rowIdx,
      item: {
        itemCode: r.itemCode,
        normalizedCode: normCode,
        description: desc,
        group: grp,
        purchaseType: r.purchaseType || '',
        fastLocalRaw,
        itemSourceType,
        issueType: r.issueType || '',
        qty,
        mrp,
        ptsOfferPrice,
        otcOfferPrice,
        costUnitPrice,
        costAmount,
        unitPrice: actual.rate,
        amount: actual.amount,
        priceSource: actual.source,
        isoDate: r.isoDate,
        jobCardNo: jc,
        rawDate: r.rawIssueDate || r.isoDate || '',
      },
    };

    pushIndexed(issuesByNormJc, normJc, indexed);
    if (compJc && compJc !== normJc) {
      pushIndexed(issuesByCompactJc, compJc, indexed);
    }
    if (canonJc && canonJc !== normJc && canonJc !== compJc) {
      pushIndexed(issuesByCanonJc, canonJc, indexed);
    }
  }

  const jobCards: VehicleJobCardRecord[] = [];
  const vehicleMap = new Map<string, VehicleJobCardRecord[]>();

  const modelFacet = new Map<string, { count: number; amount: number }>();
  const serviceFacet = new Map<string, { count: number; amount: number }>();
  const floorFacet = new Map<string, { count: number; amount: number }>();
  const closeFacet = new Map<string, { count: number; amount: number }>();
  const billFacet = new Map<string, { count: number; amount: number }>();

  let matchedJobCards = 0;
  let openCount = 0;
  let closedCount = 0;
  let billedCount = 0;
  let unbilledCount = 0;
  let totalLabourAmt = 0;
  let totalSpareAmt = 0;
  let totalIssuedAmt = 0;
  let totalIssuedQty = 0;
  let totalIssuedLines = 0;
  let grandTotalAmt = 0;
  let minIso: string | null = null;
  let maxIso: string | null = null;

  const bumpFacet = (map: Map<string, { count: number; amount: number }>, rawKey: string, amt: number) => {
    const key = rawKey.trim() || 'Unspecified';
    const cur = map.get(key);
    if (cur) {
      cur.count += 1;
      cur.amount += amt;
    } else {
      map.set(key, { count: 1, amount: amt });
    }
  };

  for (let i = 0; i < parsedOpenJobCards.entries.length; i++) {
    const e = parsedOpenJobCards.entries[i];
    const cleanJc = cleanJobCardRaw(e.jobCardNo);
    const normJc = e.normalizedJobCard ? normalizeJobCard(cleanJobCardRaw(e.normalizedJobCard)) : normalizeJobCard(cleanJc);
    const compJc = e.compactJobCard || compactJobCardKey(cleanJc);
    const canonJc = canonicalJobCardKey(cleanJc);

    const exactRows = normJc ? issuesByNormJc.get(normJc) : undefined;
    const compactRows = !exactRows && compJc ? issuesByCompactJc.get(compJc) : undefined;
    const canonRows = !exactRows && !compactRows && canonJc ? issuesByCanonJc.get(canonJc) : undefined;
    const matchedRows = exactRows ?? compactRows ?? canonRows ?? [];

    const seenRowIdx = new Set<number>();
    const issuedItems: VehicleIssuedItem[] = [];
    for (const mr of matchedRows) {
      if (seenRowIdx.has(mr.rowIndex)) continue;
      seenRowIdx.add(mr.rowIndex);
      matchedIssueIndices.add(mr.rowIndex);
      const lineSegment = getDefaultPriceSegmentForModel(
        e.model,
        e.serviceType,
        mr.item.issueType
      );
      const priced = getItemPriceForSegment(mr.item, lineSegment);
      issuedItems.push({
        ...mr.item,
        unitPrice: priced.rate,
        amount: priced.amount,
        priceSource: priced.source,
      });
    }

    // Sort issued items cleanly by date then code
    issuedItems.sort((a, b) => {
      const da = a.isoDate ?? '';
      const db = b.isoDate ?? '';
      if (da !== db) return db.localeCompare(da);
      return a.itemCode.localeCompare(b.itemCode);
    });

    let issuedQtyTotal = 0;
    let issuedAmountTotal = 0;
    for (const it of issuedItems) {
      issuedQtyTotal += it.qty;
      issuedAmountTotal += it.amount;
    }

    const labourAmt = Number.isFinite(e.labourAmt ?? 0) ? (e.labourAmt ?? 0) : 0;
    const spareAmt = Number.isFinite(e.spareAmt ?? 0) ? (e.spareAmt ?? 0) : 0;
    const effectiveSpareAmt = spareAmt > 0 ? spareAmt : issuedAmountTotal;
    const totalJobAmount = labourAmt + effectiveSpareAmt;

    const closeStatus = (e.closeStatus ?? '').trim();
    const billStatus = (e.billStatus ?? '').trim();
    const isClosed = isClosedJobStatus(closeStatus);
    const isBilled = isBilledJobStatus(billStatus);

    const vehicleKey = deriveVehicleKey(e.vehRegNo, e.chassisNo ?? '', e.engineNo ?? '', normJc, i);
    const isoDate = e.isoDate ?? null;

    if (isoDate) {
      if (!minIso || isoDate < minIso) minIso = isoDate;
      if (!maxIso || isoDate > maxIso) maxIso = isoDate;
    }

    const rec: VehicleJobCardRecord = {
      id: `${normJc || i}_${i}`,
      sl: e.sl || String(i + 1),
      jobCardNo: e.jobCardNo,
      normalizedJobCard: normJc,
      compactJobCard: compJc,
      serviceType: e.serviceType,
      jobDate: e.jobDate,
      isoDate,
      customerName: e.customerName,
      model: e.model,
      vehRegNo: e.vehRegNo,
      rawKm: e.rawKm ?? '',
      km: Number.isFinite(e.km ?? 0) ? (e.km ?? 0) : 0,
      engineNo: e.engineNo ?? '',
      chassisNo: e.chassisNo ?? '',
      floorGroup: e.floorGroup ?? '',
      closeStatus,
      billStatus,
      labourAmt,
      spareAmt,
      issuedItems,
      issuedLineCount: issuedItems.length,
      issuedQtyTotal,
      issuedAmountTotal,
      effectiveSpareAmt,
      totalJobAmount,
      isClosed,
      isBilled,
      vehicleKey,
    };

    jobCards.push(rec);
    const vList = vehicleMap.get(vehicleKey);
    if (vList) vList.push(rec);
    else vehicleMap.set(vehicleKey, [rec]);

    if (issuedItems.length > 0) matchedJobCards += 1;
    if (isClosed) closedCount += 1;
    else openCount += 1;
    if (isBilled) billedCount += 1;
    else unbilledCount += 1;

    totalLabourAmt += labourAmt;
    totalSpareAmt += effectiveSpareAmt;
    totalIssuedAmt += issuedAmountTotal;
    totalIssuedQty += issuedQtyTotal;
    totalIssuedLines += issuedItems.length;
    grandTotalAmt += totalJobAmount;

    bumpFacet(modelFacet, e.model, totalJobAmount);
    bumpFacet(serviceFacet, e.serviceType, totalJobAmount);
    bumpFacet(floorFacet, e.floorGroup ?? '', totalJobAmount);
    bumpFacet(closeFacet, closeStatus || 'Open', totalJobAmount);
    bumpFacet(billFacet, billStatus || 'Unbilled', totalJobAmount);
  }

  // Sort Job Cards newest-first
  jobCards.sort((a, b) => {
    const da = a.isoDate ?? '';
    const db = b.isoDate ?? '';
    if (da !== db) return db.localeCompare(da);
    return b.jobCardNo.localeCompare(a.jobCardNo);
  });

  // Build grouped Vehicle Profiles
  const vehicles: VehicleProfile[] = [];
  let repeatVehicles = 0;

  for (const [vehicleKey, cards] of vehicleMap.entries()) {
    cards.sort((a, b) => {
      const da = a.isoDate ?? '';
      const db = b.isoDate ?? '';
      if (da !== db) return db.localeCompare(da);
      return b.jobCardNo.localeCompare(a.jobCardNo);
    });

    const latest = cards[0];
    const customerSet = new Set<string>();
    const floorSet = new Set<string>();
    const serviceSet = new Set<string>();
    const partsMap = new Map<
      string,
      {
        itemCode: string;
        normalizedCode: string;
        description: string;
        group: string;
        purchaseType: string;
        itemSourceType: VehicleItemSourceType;
        totalQty: number;
        totalAmount: number;
        totalMrpAmount: number;
        totalPtsAmount: number;
        totalOtcAmount: number;
        totalCostAmount: number;
        lineCount: number;
        visitJcs: Set<string>;
        lastIsoDate: string | null;
      }
    >();

    let vehRegNo = '';
    let chassisNo = '';
    let engineNo = '';
    let model = '';
    let customerName = '';
    let firstVisitIso: string | null = null;
    let lastVisitIso: string | null = null;
    let lastVisitDisplay = '';
    let latestKm = 0;
    let maxKm = 0;
    let vOpen = 0;
    let vClosed = 0;
    let vBilled = 0;
    let vUnbilled = 0;
    let vLabour = 0;
    let vSpare = 0;
    let vIssuedAmt = 0;
    let vIssuedQty = 0;
    let vIssuedLines = 0;
    let vGrand = 0;

    for (const c of cards) {
      if (!vehRegNo && c.vehRegNo) vehRegNo = c.vehRegNo;
      if (!chassisNo && c.chassisNo) chassisNo = c.chassisNo;
      if (!engineNo && c.engineNo) engineNo = c.engineNo;
      if (!model && c.model) model = c.model;
      if (!customerName && c.customerName) customerName = c.customerName;
      if (c.customerName) customerSet.add(c.customerName);
      if (c.floorGroup) floorSet.add(c.floorGroup);
      if (c.serviceType) serviceSet.add(c.serviceType);

      if (c.isoDate) {
        if (!firstVisitIso || c.isoDate < firstVisitIso) firstVisitIso = c.isoDate;
        if (!lastVisitIso || c.isoDate > lastVisitIso) {
          lastVisitIso = c.isoDate;
          lastVisitDisplay = c.jobDate || c.isoDate;
        }
      } else if (!lastVisitDisplay && c.jobDate) {
        lastVisitDisplay = c.jobDate;
      }

      if (!latestKm && c.km > 0) latestKm = c.km;
      if (c.km > maxKm) maxKm = c.km;

      if (c.isClosed) vClosed += 1;
      else vOpen += 1;
      if (c.isBilled) vBilled += 1;
      else vUnbilled += 1;

      vLabour += c.labourAmt;
      vSpare += c.effectiveSpareAmt;
      vIssuedAmt += c.issuedAmountTotal;
      vIssuedQty += c.issuedQtyTotal;
      vIssuedLines += c.issuedLineCount;
      vGrand += c.totalJobAmount;

      for (const it of c.issuedItems) {
        if (it.qty <= 0) continue;
        const key = it.normalizedCode || it.itemCode || it.description;
        if (!key) continue;
        let agg = partsMap.get(key);
        if (!agg) {
          agg = {
            itemCode: it.itemCode,
            normalizedCode: it.normalizedCode,
            description: it.description,
            group: it.group,
            purchaseType: it.purchaseType,
            itemSourceType: it.itemSourceType,
            totalQty: 0,
            totalAmount: 0,
            totalMrpAmount: 0,
            totalPtsAmount: 0,
            totalOtcAmount: 0,
            totalCostAmount: 0,
            lineCount: 0,
            visitJcs: new Set(),
            lastIsoDate: null,
          };
          partsMap.set(key, agg);
        }
        agg.totalQty += it.qty;
        agg.totalAmount += it.amount;
        agg.totalMrpAmount += getItemPriceForSegment(it, 'mrp').amount;
        agg.totalPtsAmount += getItemPriceForSegment(it, 'pts').amount;
        agg.totalOtcAmount += getItemPriceForSegment(it, 'otc').amount;
        agg.totalCostAmount += it.costAmount;
        if (!agg.itemSourceType && it.itemSourceType) {
          agg.itemSourceType = it.itemSourceType;
        }
        agg.lineCount += 1;
        agg.visitJcs.add(c.normalizedJobCard || c.jobCardNo);
        if (it.isoDate && (!agg.lastIsoDate || it.isoDate > agg.lastIsoDate)) {
          agg.lastIsoDate = it.isoDate;
        }
      }
    }

    const allIssuedParts: VehicleAggregatedPart[] = Array.from(partsMap.values())
      .map((p) => ({
        itemCode: p.itemCode,
        normalizedCode: p.normalizedCode,
        description: p.description,
        group: p.group,
        purchaseType: p.purchaseType,
        itemSourceType: p.itemSourceType,
        totalQty: p.totalQty,
        totalAmount: p.totalAmount,
        totalMrpAmount: p.totalMrpAmount,
        totalPtsAmount: p.totalPtsAmount,
        totalOtcAmount: p.totalOtcAmount,
        totalCostAmount: p.totalCostAmount,
        lineCount: p.lineCount,
        visitCount: p.visitJcs.size,
        lastIsoDate: p.lastIsoDate,
      }))
      .sort((a, b) => b.totalAmount - a.totalAmount || b.totalQty - a.totalQty);

    if (cards.length > 1) repeatVehicles += 1;

    vehicles.push({
      vehicleKey,
      vehRegNo: vehRegNo || latest.vehRegNo,
      chassisNo,
      engineNo,
      model,
      customerName,
      allCustomerNames: Array.from(customerSet),
      floorGroups: Array.from(floorSet),
      serviceTypes: Array.from(serviceSet),
      visitCount: cards.length,
      openCount: vOpen,
      closedCount: vClosed,
      billedCount: vBilled,
      unbilledCount: vUnbilled,
      firstVisitIso,
      lastVisitIso,
      lastVisitDisplay: lastVisitDisplay || latest.jobDate,
      latestKm: latestKm || maxKm,
      maxKm,
      totalLabourAmt: vLabour,
      totalSpareAmt: vSpare,
      totalIssuedAmt: vIssuedAmt,
      totalIssuedQty: vIssuedQty,
      totalIssuedLines: vIssuedLines,
      grandTotalAmt: vGrand,
      jobCards: cards,
      allIssuedParts,
    });
  }

  vehicles.sort((a, b) => {
    const da = a.lastVisitIso ?? '';
    const db = b.lastVisitIso ?? '';
    if (da !== db) return db.localeCompare(da);
    return b.visitCount - a.visitCount;
  });

  return {
    vehicles,
    jobCards,
    kpis: {
      totalVehicles: vehicles.length,
      totalJobCards: jobCards.length,
      matchedJobCards,
      repeatVehicles,
      openCount,
      closedCount,
      billedCount,
      unbilledCount,
      totalLabourAmt,
      totalSpareAmt,
      totalIssuedAmt,
      totalIssuedQty,
      grandTotalAmt,
      totalIssuedLines,
    },
    facets: {
      models: buildFacetList(modelFacet),
      serviceTypes: buildFacetList(serviceFacet),
      floorGroups: buildFacetList(floorFacet),
      closeStatuses: buildFacetList(closeFacet),
      billStatuses: buildFacetList(billFacet),
    },
    dateBounds: { minIso, maxIso },
    issueDiagnostics: {
      totalIssueRows,
      matchedIssueRows: matchedIssueIndices.size,
      unmatchedIssueRows: Math.max(0, totalIssueRows - matchedIssueIndices.size - skippedZeroQtyRows),
      skippedZeroQtyRows,
      issueMinIso,
      issueMaxIso,
      issueTabName: parsedIssues?.headerStatus.tabName || 'Issue Report',
    },
    tabName: parsedOpenJobCards.headerStatus.tabName || 'All Open JobCard',
  };
}

export function formatMoney(val: number): string {
  if (!Number.isFinite(val) || val === 0) return '0';
  return val.toLocaleString('en-US', {
    minimumFractionDigits: Math.abs(val) < 100 && val % 1 !== 0 ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

export function formatKm(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '—';
  return `${Math.round(val).toLocaleString('en-US')} km`;
}

export function buildVehiclesCsv(vehicles: VehicleProfile[]): string {
  const header = [
    'Veh. Reg. No',
    'Model',
    'Customer Name',
    'Chassis No',
    'Engine No',
    'Floor Groups',
    'Visits',
    'Open',
    'Closed',
    'Latest KM',
    'Last Visit Date',
    'Issued Part Lines',
    'Issued Qty',
    'Labour Amt',
    'Spare Amt',
    'Total Amt',
  ];
  const rows = vehicles.map((v) => [
    v.vehRegNo,
    v.model,
    v.customerName,
    v.chassisNo,
    v.engineNo,
    v.floorGroups.join(' / '),
    v.visitCount,
    v.openCount,
    v.closedCount,
    v.latestKm || '',
    v.lastVisitDisplay,
    v.totalIssuedLines,
    v.totalIssuedQty,
    v.totalLabourAmt.toFixed(2),
    v.totalSpareAmt.toFixed(2),
    v.grandTotalAmt.toFixed(2),
  ]);
  return [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

export function buildJobCardsWithPartsCsv(jobCards: VehicleJobCardRecord[]): string {
  const header = [
    'Job Card No',
    'Job Date',
    'Veh. Reg. No',
    'Model',
    'Customer Name',
    'Chassis No',
    'Engine No',
    'KM',
    'Service Type',
    'Floor Group',
    'Close Status',
    'Bill Status',
    'Labour Amt',
    'Spare Amt',
    'Item Code',
    'Description',
    'Group',
    'Item Type (FP/LP)',
    'Issue Type',
    'Qty',
    'MRP Rate',
    'PTS Offer Rate',
    'OTC Offer Rate',
    'Cost Rate',
    'Actual Rate (Auto OTC/PTS/MRP)',
    'Actual Amount',
  ];
  const rows: (string | number)[][] = [];
  for (const jc of jobCards) {
    if (jc.issuedItems.length === 0) {
      rows.push([
        jc.jobCardNo,
        jc.jobDate,
        jc.vehRegNo,
        jc.model,
        jc.customerName,
        jc.chassisNo,
        jc.engineNo,
        jc.km || '',
        jc.serviceType,
        jc.floorGroup,
        jc.closeStatus,
        jc.billStatus,
        jc.labourAmt.toFixed(2),
        jc.spareAmt.toFixed(2),
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      ]);
      continue;
    }
    for (const it of jc.issuedItems) {
      rows.push([
        jc.jobCardNo,
        jc.jobDate,
        jc.vehRegNo,
        jc.model,
        jc.customerName,
        jc.chassisNo,
        jc.engineNo,
        jc.km || '',
        jc.serviceType,
        jc.floorGroup,
        jc.closeStatus,
        jc.billStatus,
        jc.labourAmt.toFixed(2),
        jc.spareAmt.toFixed(2),
        it.itemCode,
        it.description,
        it.group,
        it.itemSourceType ? `${it.itemSourceType} Items` : it.purchaseType,
        it.issueType,
        it.qty,
        it.mrp.toFixed(2),
        it.ptsOfferPrice.toFixed(2),
        it.otcOfferPrice.toFixed(2),
        it.costUnitPrice.toFixed(2),
        it.unitPrice.toFixed(2),
        it.amount.toFixed(2),
      ]);
    }
  }
  return [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}
